package io.github.xdziuba.tvplayer;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads an update APK from the project's GitHub releases (plain Java, no Android, so it is tested on the desktop).
 * Only this repository's release files over HTTPS, only GitHub's own hosts on redirects, exactly the announced size.
 */
final class Updater {
    static final String PREFIX = "https://github.com/xdziuba/ayot-player/releases/download/";
    static final long MAX_BYTES = 100L * 1024 * 1024; // the page enforces the same limit
    static final int TIMEOUT_MS = 15000;
    private static final int MAX_REDIRECTS = 5;

    interface Progress {
        void percent(int percent);
    }

    private Updater() {
    }

    /** A release file of this repository: the page checks the same, but the shell does not trust the page. */
    static boolean allowedUrl(String url) {
        if (url == null || !url.startsWith(PREFIX) || !url.endsWith(".apk")) {
            return false;
        }
        String rest = url.substring(PREFIX.length());
        return rest.matches("v\\d+\\.\\d+\\.\\d+/[A-Za-z0-9._-]+\\.apk") && !rest.contains("..");
    }

    /** Where GitHub may send the download: itself or its file hosts, over HTTPS only. */
    static boolean allowedRedirect(String location) {
        try {
            URL u = new URL(location);
            String host = u.getHost().toLowerCase();
            return "https".equals(u.getProtocol())
                    && ("github.com".equals(host) || host.endsWith(".githubusercontent.com"));
        } catch (IOException e) {
            return false;
        }
    }

    /** Downloads url to file; throws (and leaves no file) on anything unexpected. */
    static void download(String url, long size, File file, Progress progress) throws IOException {
        if (!allowedUrl(url) || size <= 0 || size > MAX_BYTES) {
            throw new IOException("not an update of this app");
        }
        HttpURLConnection conn = open(url);
        try {
            InputStream in = conn.getInputStream();
            OutputStream out = new FileOutputStream(file);
            try {
                copy(in, out, size, progress);
            } finally {
                out.close();
                in.close();
            }
        } catch (IOException e) {
            file.delete();
            throw e;
        } finally {
            conn.disconnect();
        }
    }

    private static HttpURLConnection open(String url) throws IOException {
        String next = url;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(next).openConnection();
            conn.setInstanceFollowRedirects(false); // each hop is checked
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            int code = conn.getResponseCode();
            if (code == 200) {
                return conn;
            }
            String location = conn.getHeaderField("Location");
            conn.disconnect();
            if (code < 300 || code > 308 || location == null) {
                throw new IOException("HTTP " + code);
            }
            next = new URL(new URL(next), location).toString();
            if (!allowedRedirect(next)) {
                throw new IOException("redirect off GitHub");
            }
        }
        throw new IOException("too many redirects");
    }

    /** Copies exactly size bytes, reporting each new whole percent; more or fewer bytes is an error. */
    static void copy(InputStream in, OutputStream out, long size, Progress progress) throws IOException {
        byte[] buf = new byte[64 * 1024];
        long done = 0;
        int shown = -1;
        int n;
        while ((n = in.read(buf)) != -1) {
            done += n;
            if (done > size) {
                throw new IOException("larger than announced");
            }
            out.write(buf, 0, n);
            int percent = (int) (done * 100 / size);
            if (percent != shown) {
                shown = percent;
                progress.percent(percent);
            }
        }
        if (done != size) {
            throw new IOException("shorter than announced");
        }
    }
}
