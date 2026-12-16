package io.github.xdziuba.tvplayer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Serves the phone login page on the local network while the TV shows its login screen, and hands each sealed login
 * (nonce.cipher, base64url) to the TV page. It never sees a password: only the TV page holds the key.
 * Plain Java (no Android classes), so test/java runs it on a desktop JVM. Logs nothing.
 */
final class LoginServer implements Runnable {
    /** Reads a file of web/ by its path there, e.g. "phone/index.html". */
    interface Assets {
        byte[] read(String path) throws IOException;
    }

    /** Gets each well-formed login submission; called on the server thread. */
    interface Listener {
        void onSubmit(String nonce, String cipher);
    }

    static final String[] STATES = {"waiting", "pending", "ok", "wrong", "blocked", "offline", "busy", "stale"};
    static final int MAX_HEAD = 4096;
    static final int MAX_BODY = 4096;
    static final int READ_TIMEOUT_MS = 5000;
    static final int ACCEPT_POLL_MS = 250;
    static final int DRAIN_MS = 1000;
    static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
            + "img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    static final Pattern SUBMISSION = Pattern.compile("^[A-Za-z0-9_-]{32}\\.[A-Za-z0-9_-]{16,1400}$");

    /** The only files served: name under /s/<session>/ to path in web/. */
    static final Map<String, String> FILES;

    static {
        Map<String, String> files = new HashMap<String, String>();
        files.put("", "phone/index.html");
        files.put("phone.js", "phone/phone.js");
        files.put("phone.css", "phone/phone.css");
        files.put("phonelink.js", "js/phonelink.js");
        files.put("nacl.js", "vendor/nacl.js");
        FILES = Collections.unmodifiableMap(files);
    }

    private final Assets assets;
    private final Listener listener;
    private final SecureRandom random = new SecureRandom();
    private ServerSocket socket; // null while stopped
    private String session; // null until newSession()
    private String state = "waiting";
    private boolean closing; // a graceful stop is in progress
    private long closeAt; // when it closes the socket (System.nanoTime(), an elapsed-time clock)

    LoginServer(Assets assets, Listener listener) {
        this.assets = assets;
        this.listener = listener;
    }

    /** Listens on all interfaces, on a free port; returns the port. Cancels a graceful stop in progress. */
    synchronized int start() throws IOException {
        closing = false;
        if (socket == null) {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(0));
            s.setSoTimeout(ACCEPT_POLL_MS);
            socket = s;
            Thread thread = new Thread(this, "phone-login");
            thread.setDaemon(true);
            thread.start();
        }
        return socket.getLocalPort();
    }

    /** A new random session id (128 bits, hex); the previous one stops working and the state is waiting again. */
    synchronized String newSession() {
        byte[] bytes = new byte[16];
        random.nextBytes(bytes);
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) {
            hex.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        }
        session = hex.toString();
        state = "waiting";
        return session;
    }

    /** The state the phone reads; values outside STATES are ignored. */
    synchronized void setState(String value) {
        for (String s : STATES) {
            if (s.equals(value)) {
                state = s;
                return;
            }
        }
    }

    /** 0: closes now. Otherwise refuses logins (410) but answers the status for graceMs, then closes. */
    synchronized void stop(long graceMs) {
        if (socket == null) {
            return;
        }
        if (graceMs <= 0) {
            closeNow();
        } else {
            closing = true;
            closeAt = System.nanoTime() + graceMs * 1000000L;
        }
    }

    /** Called with the lock held. */
    private void closeNow() {
        try {
            socket.close();
        } catch (IOException ignored) {
            // closing anyway
        }
        socket = null;
        session = null;
        closing = false;
    }

    @Override
    public void run() {
        ServerSocket mine;
        synchronized (this) {
            mine = socket;
        }
        while (true) {
            synchronized (this) {
                if (socket != mine) {
                    return; // stopped, or started again with a new socket
                }
                if (closing && System.nanoTime() - closeAt >= 0) {
                    closeNow();
                    return;
                }
            }
            Socket client;
            try {
                client = mine.accept();
            } catch (SocketTimeoutException e) {
                continue;
            } catch (IOException e) {
                synchronized (this) {
                    if (socket == mine) {
                        closeNow();
                    }
                }
                return;
            }
            handle(client);
        }
    }

    /** Limits the next read of the connection to what is left of its deadline (System.nanoTime()). */
    static void limit(Socket client, long deadline) throws IOException {
        long left = (deadline - System.nanoTime()) / 1000000L;
        if (left <= 0) {
            throw new SocketTimeoutException("connection time is up");
        }
        client.setSoTimeout((int) left);
    }

    private void handle(Socket client) {
        long deadline = System.nanoTime() + READ_TIMEOUT_MS * 1000000L; // the whole request, not each read
        try {
            InputStream in = client.getInputStream();
            OutputStream out = client.getOutputStream();
            Response response;
            boolean unread = false;
            try {
                response = respond(Request.read(client, in, deadline));
            } catch (HttpError e) {
                response = Response.status(e.code);
                unread = true;
            }
            response.write(out);
            out.flush();
            if (unread) {
                // Read what the client still sends, so closing does not reset the connection before it reads the answer.
                client.shutdownOutput();
                long drainEnd = System.nanoTime() + DRAIN_MS * 1000000L;
                byte[] skip = new byte[4096];
                int total = 0;
                int n;
                while (total < 65536) {
                    limit(client, drainEnd);
                    n = in.read(skip);
                    if (n < 0) {
                        break;
                    }
                    total += n;
                }
            }
        } catch (IOException ignored) {
            // the phone went away or was too slow: nothing to answer
        } catch (RuntimeException ignored) {
            // a request we did not foresee must not stop the server (nor, on Android, the app); nothing is logged
        } finally {
            try {
                client.close();
            } catch (IOException ignored) {
                // closed anyway
            }
        }
    }

    Response respond(Request request) {
        String current;
        synchronized (this) {
            current = session;
        }
        if (current == null || !request.path.startsWith("/s/" + current + "/")) {
            return Response.status(404);
        }
        String name = request.path.substring(current.length() + 4);
        if (name.equals("status")) {
            if (!request.method.equals("GET")) {
                return Response.status(405);
            }
            synchronized (this) {
                return Response.json(200, "{\"state\":\"" + state + "\"}");
            }
        }
        if (name.equals("login")) {
            return submit(request, current);
        }
        String file = FILES.get(name);
        if (file == null) {
            return Response.status(404);
        }
        if (!request.method.equals("GET")) {
            return Response.status(405);
        }
        try {
            return new Response(200, mimeType(file), assets.read(file));
        } catch (IOException e) {
            return Response.status(404);
        }
    }

    private Response submit(Request request, String current) {
        if (!request.method.equals("POST")) {
            return Response.status(405);
        }
        if (request.body == null || !SUBMISSION.matcher(request.body).matches()) {
            return Response.status(400);
        }
        synchronized (this) {
            if (!current.equals(session)) {
                return Response.status(404);
            }
            if (closing) {
                return Response.status(410);
            }
            if (state.equals("pending")) {
                return Response.status(409);
            }
            state = "pending";
        }
        int dot = request.body.indexOf('.');
        listener.onSubmit(request.body.substring(0, dot), request.body.substring(dot + 1));
        return Response.json(202, "{\"state\":\"pending\"}");
    }

    static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        return "text/javascript; charset=utf-8";
    }

    /**
     * The box's address for the phone: a private IPv4 (10/8, 172.16/12, 192.168/16) of the given interfaces,
     * wired (eth*) before Wi-Fi (wlan*) before others, the first of each kind; null if none.
     * pairs: {interface name, IPv4 address text}.
     */
    static String pickLanAddress(List<String[]> pairs) {
        String best = null;
        int bestRank = Integer.MAX_VALUE;
        for (String[] pair : pairs) {
            if (!isPrivateIpv4(pair[1])) {
                continue;
            }
            int rank = pair[0].startsWith("eth") ? 0 : pair[0].startsWith("wlan") ? 1 : 2;
            if (rank < bestRank) {
                best = pair[1];
                bestRank = rank;
            }
        }
        return best;
    }

    static boolean isPrivateIpv4(String address) {
        String[] parts = address.split("\\.");
        if (parts.length != 4) {
            return false;
        }
        int[] octets = new int[4];
        for (int i = 0; i < 4; i++) {
            try {
                octets[i] = Integer.parseInt(parts[i]);
            } catch (NumberFormatException e) {
                return false;
            }
            if (octets[i] < 0 || octets[i] > 255) {
                return false;
            }
        }
        return octets[0] == 10
                || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
                || (octets[0] == 192 && octets[1] == 168);
    }

    /** One parsed request: GET or POST, the path without its query, the body of a POST (ASCII). */
    static final class Request {
        final String method;
        final String path;
        final String body;

        Request(String method, String path, String body) {
            this.method = method;
            this.path = path;
            this.body = body;
        }

        static Request read(Socket client, InputStream in, long deadline) throws IOException, HttpError {
            ByteArrayOutputStream head = new ByteArrayOutputStream();
            int last = 0; // the last four bytes read
            while (last != 0x0d0a0d0a) {
                limit(client, deadline);
                int b = in.read();
                if (b < 0) {
                    throw new IOException("closed before the end of the headers");
                }
                if (head.size() >= MAX_HEAD) {
                    throw new HttpError(413);
                }
                head.write(b);
                last = (last << 8) | b;
            }
            String[] lines = new String(head.toByteArray(), StandardCharsets.ISO_8859_1).split("\r\n");
            if (lines.length == 0) {
                throw new HttpError(400);
            }
            String[] first = lines[0].split(" ");
            if (first.length != 3 || !first[2].startsWith("HTTP/")) {
                throw new HttpError(400);
            }
            String method = first[0];
            if (!method.equals("GET") && !method.equals("POST")) {
                throw new HttpError(405);
            }
            int length = -1;
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon > 0 && lines[i].substring(0, colon).trim().equalsIgnoreCase("Content-Length")) {
                    try {
                        length = Integer.parseInt(lines[i].substring(colon + 1).trim());
                    } catch (NumberFormatException e) {
                        throw new HttpError(400);
                    }
                }
            }
            String path = first[1];
            int query = path.indexOf('?');
            if (query >= 0) {
                path = path.substring(0, query);
            }
            if (!method.equals("POST")) {
                return new Request(method, path, null);
            }
            if (length < 0) {
                throw new HttpError(411);
            }
            if (length > MAX_BODY) {
                throw new HttpError(413);
            }
            byte[] body = new byte[length];
            int off = 0;
            while (off < length) {
                limit(client, deadline);
                int n = in.read(body, off, length - off);
                if (n < 0) {
                    throw new IOException("closed before the end of the body");
                }
                off += n;
            }
            return new Request(method, path, new String(body, StandardCharsets.US_ASCII));
        }
    }

    static final class Response {
        final int code;
        final String type;
        final byte[] body;

        Response(int code, String type, byte[] body) {
            this.code = code;
            this.type = type;
            this.body = body;
        }

        static Response status(int code) {
            return new Response(code, "text/plain; charset=utf-8", reason(code).getBytes(StandardCharsets.UTF_8));
        }

        static Response json(int code, String json) {
            return new Response(code, "application/json", json.getBytes(StandardCharsets.UTF_8));
        }

        void write(OutputStream out) throws IOException {
            String head = "HTTP/1.1 " + code + " " + reason(code) + "\r\n"
                    + "Content-Type: " + type + "\r\n"
                    + "Content-Length: " + body.length + "\r\n"
                    + "Connection: close\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "X-Content-Type-Options: nosniff\r\n"
                    + "Referrer-Policy: no-referrer\r\n"
                    + "Content-Security-Policy: " + CSP + "\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.US_ASCII));
            out.write(body);
        }

        static String reason(int code) {
            switch (code) {
                case 200: return "OK";
                case 202: return "Accepted";
                case 400: return "Bad Request";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 409: return "Conflict";
                case 410: return "Gone";
                case 411: return "Length Required";
                case 413: return "Payload Too Large";
                default: return "Error";
            }
        }
    }

    static final class HttpError extends Exception {
        final int code;

        HttpError(int code) {
            super("HTTP " + code);
            this.code = code;
        }
    }
}
