package io.github.xdziuba.tvplayer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Plain-JVM tests of LoginServer over real sockets; run by scripts/test-java.sh. */
public final class LoginServerTest {
    private static int checks;

    public static void main(String[] args) throws Exception {
        choosesTheLanAddress();
        Path web = fakeWeb();
        Submissions seen = new Submissions();
        LoginServer server = new LoginServer(new DirAssets(web), seen);
        int port = server.start();
        String s = server.newSession();
        check(s.matches("[0-9a-f]{32}"), "session id is 32 hex chars");
        servesOnlyTheListedFilesOfTheSession(port, s);
        reportsTheState(server, port, s);
        relaysWellFormedLogins(server, port, s, seen);
        refusesOtherMethodsAndOversizedRequests(port, s);
        String s2 = server.newSession();
        check(code(get(port, "/s/" + s + "/")) == 404, "old session is gone after newSession");
        check(code(get(port, "/s/" + s2 + "/")) == 200, "new session serves the page");
        check(body(get(port, "/s/" + s2 + "/status")).equals("{\"state\":\"waiting\"}"), "new session starts waiting");
        survivesAnEmptyRequest(port, s2);
        errorsCarryTheSecurityHeaders(port, s2);
        closesASilentConnection(port);
        cutsOffASlowClient(port, s2);
        stopsGracefully(server, port, s2);
        restartsAndCancelsAGracefulStop();
        System.out.println("LoginServerTest: " + checks + " checks passed");
    }

    static void check(boolean ok, String what) {
        if (!ok) {
            throw new AssertionError(what);
        }
        checks++;
        System.out.println("ok - " + what);
    }

    static void choosesTheLanAddress() {
        check("10.0.0.5".equals(LoginServer.pickLanAddress(pairs("wlan0", "192.168.1.30", "eth0", "10.0.0.5"))), "wired before Wi-Fi");
        check("192.168.1.30".equals(LoginServer.pickLanAddress(pairs("rmnet0", "100.64.1.2", "wlan0", "192.168.1.30"))), "only private IPv4");
        check("192.168.1.30".equals(LoginServer.pickLanAddress(pairs("wlan0", "192.168.1.30", "wlan1", "192.168.2.1"))), "first of a kind");
        check("172.16.0.1".equals(LoginServer.pickLanAddress(pairs("p2p0", "172.16.0.1"))), "other interfaces count too");
        check(LoginServer.pickLanAddress(pairs("tun0", "8.8.8.8")) == null, "no private address: null");
        check(LoginServer.pickLanAddress(new ArrayList<String[]>()) == null, "no interface: null");
        check(LoginServer.isPrivateIpv4("172.31.255.255") && !LoginServer.isPrivateIpv4("172.32.0.1"), "172.16/12 bounds");
        check(!LoginServer.isPrivateIpv4("192.169.0.1") && !LoginServer.isPrivateIpv4("10.0.0") && !LoginServer.isPrivateIpv4("10.0.0.256"), "malformed or public");
    }

    static void servesOnlyTheListedFilesOfTheSession(int port, String s) throws IOException {
        String base = "/s/" + s + "/";
        check(code(get(port, "/")) == 404, "root is 404");
        check(code(get(port, "/s/" + "0".repeat(32) + "/")) == 404, "wrong session is 404");
        String page = get(port, base);
        check(code(page) == 200 && body(page).equals("<p>phone</p>"), "page of the session");
        check(header(page, "Content-Type: text/html; charset=utf-8"), "html type");
        check(header(page, "Content-Security-Policy: " + LoginServer.CSP), "CSP header");
        check(header(page, "Cache-Control: no-store"), "no-store");
        check(header(page, "X-Content-Type-Options: nosniff"), "nosniff");
        check(header(page, "Referrer-Policy: no-referrer"), "no referrer");
        check(header(page, "Connection: close"), "connection close");
        check(header(get(port, base + "phone.js"), "Content-Type: text/javascript; charset=utf-8"), "phone.js");
        check(header(get(port, base + "phone.css"), "Content-Type: text/css; charset=utf-8"), "phone.css");
        check(body(get(port, base + "phonelink.js")).equals("// link"), "phonelink.js from js/");
        check(body(get(port, base + "nacl.js")).equals("// nacl"), "nacl.js from vendor/");
        check(code(get(port, base + "phone.js?v=1")) == 200, "query is ignored");
        check(code(get(port, base + "provider.json")) == 404, "provider.json is not served");
        check(code(get(port, base + "../provider.json")) == 404, "no path tricks");
        check(code(get(port, base + "index.html")) == 404, "only the listed names");
    }

    static void reportsTheState(LoginServer server, int port, String s) throws IOException {
        String status = get(port, "/s/" + s + "/status");
        check(code(status) == 200 && body(status).equals("{\"state\":\"waiting\"}"), "waiting at first");
        check(header(status, "Content-Type: application/json"), "status is json");
        server.setState("wrong");
        check(body(get(port, "/s/" + s + "/status")).equals("{\"state\":\"wrong\"}"), "state set by the TV");
        server.setState("nonsense");
        check(body(get(port, "/s/" + s + "/status")).equals("{\"state\":\"wrong\"}"), "unknown state ignored");
    }

    static void relaysWellFormedLogins(LoginServer server, int port, String s, Submissions seen) throws IOException {
        String login = "/s/" + s + "/login";
        String nonce = "A".repeat(32);
        String cipher = "b-_".repeat(10);
        check(code(post(port, login, "abc")) == 400, "malformed body is 400");
        check(code(post(port, login, "A".repeat(31) + "." + cipher)) == 400, "short nonce is 400");
        check(code(post(port, login, nonce + "." + "c".repeat(15))) == 400, "short cipher is 400");
        check(code(post(port, login, nonce + "." + "c".repeat(1401))) == 400, "long cipher is 400");
        check(code(post(port, login, nonce + ".a+b/c=dddddddddddd")) == 400, "only base64url");
        check(seen.all().isEmpty(), "nothing relayed for malformed bodies");
        String accepted = post(port, login, nonce + "." + cipher);
        check(code(accepted) == 202 && body(accepted).equals("{\"state\":\"pending\"}"), "well-formed body is 202");
        check(seen.all().equals(Arrays.asList(nonce + "|" + cipher)), "relayed to the listener as nonce and cipher");
        check(body(get(port, "/s/" + s + "/status")).equals("{\"state\":\"pending\"}"), "pending after a submission");
        check(code(post(port, login, nonce + "." + cipher)) == 409, "second submission while pending is 409");
        server.setState("wrong");
        check(code(post(port, login, nonce + "." + cipher)) == 202, "after a result the phone may try again");
        check(seen.all().size() == 2, "two relayed");
        server.setState("wrong");
        check(code(post(port, login, nonce + "." + "c".repeat(1387))) == 202, "the longest cipher seal() produces (1387 chars) is 202");
    }

    static void refusesOtherMethodsAndOversizedRequests(int port, String s) throws IOException {
        String base = "/s/" + s + "/";
        check(code(raw(port, "PUT " + base + " HTTP/1.1\r\nHost: x\r\n\r\n")) == 405, "PUT is 405");
        check(code(get(port, base + "login")) == 405, "GET login is 405");
        check(code(post(port, base + "status", "x")) == 405, "POST status is 405");
        check(code(post(port, base, "x")) == 405, "POST to a file is 405");
        check(code(raw(port, "POST " + base + "login HTTP/1.1\r\nHost: x\r\n\r\n")) == 411, "POST without length is 411");
        check(code(raw(port, "POST " + base + "login HTTP/1.1\r\nContent-Length: 4097\r\n\r\n")) == 413, "body over 4 KB is 413");
        check(code(raw(port, "GET " + base + " HTTP/1.1\r\nX-Big: " + "x".repeat(5000) + "\r\n\r\n")) == 413, "head over 4 KB is 413");
        check(code(raw(port, "nonsense\r\n\r\n")) == 400, "bad request line is 400");
    }

    static void survivesAnEmptyRequest(int port, String s) throws IOException {
        String answer = raw(port, "\r\n\r\n");
        check(answer != null && (answer.isEmpty() || code(answer) == 400), "a bare blank line is 400 or closed");
        check(code(get(port, "/s/" + s + "/")) == 200, "the server still serves after it");
    }

    static void errorsCarryTheSecurityHeaders(int port, String s) throws IOException {
        String missing = get(port, "/s/" + s + "/nope");
        check(code(missing) == 404, "unknown name is 404");
        check(header(missing, "Cache-Control: no-store") && header(missing, "X-Content-Type-Options: nosniff")
                && header(missing, "Referrer-Policy: no-referrer") && header(missing, "Connection: close")
                && header(missing, "Content-Security-Policy: " + LoginServer.CSP), "errors carry the security headers");
    }

    static void cutsOffASlowClient(int port, String s) throws Exception {
        final int p = port;
        long t0 = System.currentTimeMillis();
        Thread trickler = new Thread(new Runnable() {
            @Override
            public void run() {
                try (Socket socket = new Socket("127.0.0.1", p)) {
                    OutputStream out = socket.getOutputStream();
                    for (int i = 0; i < 12; i++) {
                        out.write('G');
                        out.flush();
                        Thread.sleep(1000);
                    }
                } catch (Exception e) {
                    // cut off by the server: expected
                }
            }
        });
        trickler.start();
        Thread.sleep(300);
        String answer = get(port, "/s/" + s + "/status");
        long ms = System.currentTimeMillis() - t0;
        trickler.join();
        check(code(answer) == 200 && ms < 7000, "a trickling client is cut off at its 5 s deadline");
    }

    static void closesASilentConnection(int port) throws IOException {
        long t0 = System.currentTimeMillis();
        String answer = raw(port, "");
        long ms = System.currentTimeMillis() - t0;
        check(answer != null && answer.isEmpty() && ms >= 4500 && ms < 8000, "silent connection closed after ~5 s without an answer");
    }

    static void stopsGracefully(LoginServer server, int port, String s) throws Exception {
        server.stop(1000);
        check(code(post(port, "/s/" + s + "/login", "A".repeat(32) + "." + "c".repeat(16))) == 410, "no logins during the grace period");
        check(code(get(port, "/s/" + s + "/status")) == 200, "status still answers during the grace period");
        Thread.sleep(2500);
        check(get(port, "/s/" + s + "/status") == null, "closed after the grace period");
    }

    static void restartsAndCancelsAGracefulStop() throws Exception {
        LoginServer server = new LoginServer(new DirAssets(fakeWeb()), new Submissions());
        server.start();
        server.stop(0);
        int port = server.start();
        String s = server.newSession();
        check(code(get(port, "/s/" + s + "/status")) == 200, "starts again after stop(0)");
        server.stop(1000);
        check(server.start() == port, "start during the grace period keeps the port");
        Thread.sleep(2500);
        check(code(get(port, "/s/" + s + "/status")) == 200, "start cancelled the graceful stop");
        server.stop(0);
        check(get(port, "/s/" + s + "/status") == null, "stop(0) closes at once");
    }

    // --- helpers ---

    static List<String[]> pairs(String... values) {
        List<String[]> out = new ArrayList<String[]>();
        for (int i = 0; i < values.length; i += 2) {
            out.add(new String[] {values[i], values[i + 1]});
        }
        return out;
    }

    static Path fakeWeb() throws IOException {
        Path web = Files.createTempDirectory("login-server-test");
        Files.createDirectories(web.resolve("phone"));
        Files.createDirectories(web.resolve("js"));
        Files.createDirectories(web.resolve("vendor"));
        Files.writeString(web.resolve("phone/index.html"), "<p>phone</p>");
        Files.writeString(web.resolve("phone/phone.js"), "// phone");
        Files.writeString(web.resolve("phone/phone.css"), "/* css */");
        Files.writeString(web.resolve("js/phonelink.js"), "// link");
        Files.writeString(web.resolve("vendor/nacl.js"), "// nacl");
        Files.writeString(web.resolve("provider.json"), "{}");
        Files.writeString(web.resolve("index.html"), "<p>tv</p>");
        return web;
    }

    static final class DirAssets implements LoginServer.Assets {
        private final Path root;

        DirAssets(Path root) {
            this.root = root;
        }

        @Override
        public byte[] read(String path) throws IOException {
            return Files.readAllBytes(root.resolve(path));
        }
    }

    static final class Submissions implements LoginServer.Listener {
        private final List<String> seen = new ArrayList<String>();

        @Override
        public synchronized void onSubmit(String nonce, String cipher) {
            seen.add(nonce + "|" + cipher);
        }

        synchronized List<String> all() {
            return new ArrayList<String>(seen);
        }
    }

    /** Sends raw bytes and returns the whole answer (the server closes the connection), or null if refused. */
    static String raw(int port, String request) throws IOException {
        Socket socket;
        try {
            socket = new Socket("127.0.0.1", port);
        } catch (ConnectException e) {
            return null;
        }
        try {
            socket.setSoTimeout(10000);
            OutputStream out = socket.getOutputStream();
            out.write(request.getBytes(StandardCharsets.ISO_8859_1));
            out.flush();
            InputStream in = socket.getInputStream();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int n;
            while ((n = in.read(buffer)) >= 0) {
                all.write(buffer, 0, n);
            }
            return new String(all.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            socket.close();
        }
    }

    static String get(int port, String path) throws IOException {
        return raw(port, "GET " + path + " HTTP/1.1\r\nHost: x\r\n\r\n");
    }

    static String post(int port, String path, String body) throws IOException {
        return raw(port, "POST " + path + " HTTP/1.1\r\nHost: x\r\nContent-Type: text/plain\r\nContent-Length: "
                + body.length() + "\r\n\r\n" + body);
    }

    static int code(String answer) {
        return answer == null || answer.length() < 12 ? -1 : Integer.parseInt(answer.substring(9, 12));
    }

    static String body(String answer) {
        return answer.substring(answer.indexOf("\r\n\r\n") + 4);
    }

    static boolean header(String answer, String line) {
        return answer.substring(0, answer.indexOf("\r\n\r\n") + 2).contains("\r\n" + line + "\r\n");
    }
}
