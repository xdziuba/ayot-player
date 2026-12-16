package io.github.xdziuba.tvplayer;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** Plain-JVM tests of Updater's checks (no network); run by scripts/test-java.sh. */
public final class UpdaterTest {
    private static int checks;

    public static void main(String[] args) throws Exception {
        String p = Updater.PREFIX;
        check(Updater.allowedUrl(p + "v1.2.0/ayot-player-1.2.0.apk"), "a release APK of this repo is allowed");
        check(!Updater.allowedUrl("https://github.com/other/repo/releases/download/v1.2.0/a.apk"), "another repo is refused");
        check(!Updater.allowedUrl("http://github.com/xdziuba/ayot-player/releases/download/v1.2.0/a.apk"), "plain HTTP is refused");
        check(!Updater.allowedUrl(p + "v1.2.0/../../x/a.apk"), "a path that climbs out is refused");
        check(!Updater.allowedUrl(p + "v1.2.0/a.apk?x=1.apk"), "a query is refused");
        check(!Updater.allowedUrl(p + "v1.2.0/a.zip"), "only APK files");
        check(!Updater.allowedUrl(null), "null is refused");

        check(Updater.allowedRedirect("https://release-assets.githubusercontent.com/x?sig=1"), "GitHub's file host is allowed");
        check(Updater.allowedRedirect("https://github.com/xdziuba/ayot-player/releases/download/v1/a.apk"), "github.com is allowed");
        check(!Updater.allowedRedirect("http://objects.githubusercontent.com/x"), "an HTTP redirect is refused");
        check(!Updater.allowedRedirect("https://githubusercontent.com.evil.example/x"), "a look-alike host is refused");
        check(!Updater.allowedRedirect("https://evilgithubusercontent.com/x"), "a suffix without the dot is refused");
        check(!Updater.allowedRedirect("not a url"), "garbage is refused");

        List<Integer> seen = new ArrayList<Integer>();
        Seen progress = new Seen(seen);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Updater.copy(new ByteArrayInputStream(new byte[200000]), out, 200000, progress);
        check(out.size() == 200000, "copies every byte");
        check(seen.get(seen.size() - 1) == 100 && seen.size() <= 101, "reports whole percents up to 100");
        check(fails(new byte[10], 11), "fewer bytes than announced fail");
        check(fails(new byte[12], 11), "more bytes than announced fail");

        File file = File.createTempFile("update", ".apk");
        try {
            Updater.download("https://evil.example/a.apk", 10, file, progress);
            check(false, "download refuses a foreign address");
        } catch (IOException e) {
            check(true, "download refuses a foreign address");
        }
        try {
            Updater.download(p + "v1.2.0/a.apk", Updater.MAX_BYTES + 1, file, progress);
            check(false, "download refuses an oversized file");
        } catch (IOException e) {
            check(true, "download refuses an oversized file");
        }
        file.delete();
        System.out.println("UpdaterTest: " + checks + " checks passed");
    }

    private static boolean fails(byte[] data, long size) {
        try {
            Updater.copy(new ByteArrayInputStream(data), new ByteArrayOutputStream(), size, new Seen(new ArrayList<Integer>()));
            return false;
        } catch (IOException e) {
            return true;
        }
    }

    static void check(boolean ok, String what) {
        if (!ok) {
            throw new AssertionError(what);
        }
        checks++;
    }

    static final class Seen implements Updater.Progress {
        private final List<Integer> seen;

        Seen(List<Integer> seen) {
            this.seen = seen;
        }

        @Override
        public void percent(int percent) {
            seen.add(percent);
        }
    }
}
