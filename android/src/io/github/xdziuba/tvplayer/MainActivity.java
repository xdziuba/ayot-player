package io.github.xdziuba.tvplayer;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;

import org.json.JSONException;
import org.json.JSONObject;

/** Full-screen WebView shell that serves the TV interface from assets on the service's own origin. */
public class MainActivity extends Activity {
    /** Hands Back to the page; answers "true" only when the page took it. */
    static final String BACK_JS =
            "(function(){if(window.tv&&window.tv.onBack){window.tv.onBack();return true}return false})()";

    private WebView web;
    private String originPrefix;

    /** How long the phone can still read the result after the login screen closed. */
    static final long PHONE_GRACE_MS = 15000;

    private boolean foreground; // guarded by the activity monitor, like phoneServer
    private LoginServer phoneServer; // created on first use; runs only while the login screen shows

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        originPrefix = readOriginPrefix(getAssets());
        try {
            // Only a development build can be inspected over adb: in a release the page's tokens stay private.
            WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
            web = new WebView(this);
        } catch (RuntimeException e) {
            // No usable WebView package (missing, disabled or updating): say so instead of crashing.
            showMessage("Ta aplikacja wymaga Android System WebView. Włącz lub zainstaluj go w Sklepie Google Play"
                    + " i uruchom aplikację ponownie.");
            return;
        }
        web.setBackgroundColor(0xFF000000);
        WebSettings settings = web.getSettings();
        // index.html fixes the layout width at 960 CSS px; these scale it to the screen at any density.
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Shell(this), "TvShell");
        web.setWebChromeClient(new DrmOnlyChromeClient());
        web.setWebViewClient(new AssetClient(this, originPrefix));
        setContentView(web);
        keepLaunch(getIntent());
        web.loadUrl(originPrefix + "index.html");
    }

    private void showMessage(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(22);
        view.setTextColor(0xFFF2F2F2);
        view.setBackgroundColor(0xFF0D1018);
        view.setPadding(96, 96, 96, 96);
        setContentView(view);
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int n;
        while ((n = in.read(buffer)) != -1) {
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }

    /** The page origin comes from web/provider.json, the only file that names the service's hosts. */
    static String readOriginPrefix(AssetManager assets) {
        try {
            InputStream in = assets.open("web/provider.json");
            try {
                return new JSONObject(new String(readAll(in), "UTF-8")).getString("siteOrigin") + "/__tv/";
            } finally {
                in.close();
            }
        } catch (IOException | JSONException e) {
            throw new IllegalStateException("web/provider.json is missing or invalid", e);
        }
    }

    private String launch; // a home screen tile's request (JSON) until the page takes it

    synchronized String takeLaunch() {
        String l = launch == null ? "" : launch;
        launch = null;
        return l;
    }

    private synchronized void keepLaunch(Intent intent) {
        String l = intent == null ? null : intent.getStringExtra(HomeScreen.EXTRA_LAUNCH);
        if (l != null) launch = l;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        keepLaunch(intent);
        callJs("tv.onLaunch && tv.onLaunch()"); // before onResume's tv.onResume()
    }

    // `web` is null once the renderer died (onRendererGone); lifecycle calls then skip it.

    @Override
    protected void onResume() {
        super.onResume();
        setForeground(true);
        resumed = true;
        if (confirming) {
            // Back from the installer without an answer: some TV installers close themselves after the
            // "allow from this source" screen. The page offers Zainstaluj again (a new session).
            confirming = false;
            callJs("tv.onUpdateResult && tv.onUpdateResult('cancelled')");
        }
        if (pendingConfirm != null) {
            showUpdateConfirm();
        }
        if (web == null) {
            return;
        }
        web.onResume();
        callJs("tv.onResume()");
    }

    @Override
    protected void onPause() {
        if (web != null) {
            callJs("tv.onPause()");
            web.onPause();
        }
        resumed = false;
        setForeground(false);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (updateReceiver != null) {
            unregisterReceiver(updateReceiver);
            updateReceiver = null;
        }
        if (web != null) {
            web.destroy();
            web = null;
        }
        setForeground(false);
        super.onDestroy();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (web == null) {
            return super.dispatchKeyEvent(event);
        }
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK) {
            // Back never reaches the page as a key event: one path only, so one press is one tv.onBack().
            // If the page is not there to take it (not loaded, script failed), Back closes the app.
            if (event.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript(BACK_JS, new BackFallback<String>(this));
            }
            return true;
        }
        String name = pageKey(code);
        if (name != null) {
            // Remote keys without a DOM key value: the page gets them by name, once per press.
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                callJs("tv.onKey && tv.onKey('" + name + "')");
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_CHANNEL_UP || code == KeyEvent.KEYCODE_PAGE_UP) {
            return web.dispatchKeyEvent(new KeyEvent(event.getAction(), KeyEvent.KEYCODE_DPAD_UP));
        }
        if (code == KeyEvent.KEYCODE_CHANNEL_DOWN || code == KeyEvent.KEYCODE_PAGE_DOWN) {
            return web.dispatchKeyEvent(new KeyEvent(event.getAction(), KeyEvent.KEYCODE_DPAD_DOWN));
        }
        return super.dispatchKeyEvent(event);
    }

    /** The name the page knows a remote key by, or null for keys the WebView passes on itself. */
    static String pageKey(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_MENU:
                return "menu";
            case KeyEvent.KEYCODE_GUIDE:
                return "guide";
            case KeyEvent.KEYCODE_INFO:
                return "info";
            case KeyEvent.KEYCODE_LAST_CHANNEL:
                return "last";
            case KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK:
                return "audio";
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                return "dayBack";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                return "dayForward";
            default:
                return null;
        }
    }

    static final String UPDATE_STATUS = "io.github.xdziuba.tvplayer.UPDATE_STATUS";
    static final String UPDATE_TOKEN = "token";
    // UI thread only:
    private boolean downloading; // one download at a time
    private boolean resumed;
    private String updateToken; // a random secret in our PendingIntent: other apps cannot fake the installer's answer
    private UpdateStatusReceiver updateReceiver;
    private Intent pendingConfirm; // the installer's confirmation, held while the app is not in front
    private boolean confirming; // the confirmation was shown and has not answered yet

    /** For TvShell, on the UI thread: downloads the update in the background, then hands it to the system installer. */
    void installUpdate(String url, long size) {
        if (downloading) {
            return; // the running download keeps reporting its progress to the page
        }
        if (!Updater.allowedUrl(url) || size <= 0 || size > Updater.MAX_BYTES) {
            onUpdateEnded("error");
            return;
        }
        if (updateReceiver == null) {
            byte[] random = new byte[16];
            new SecureRandom().nextBytes(random);
            StringBuilder token = new StringBuilder();
            for (byte b : random) {
                token.append(Integer.toHexString((b & 0xFF) | 0x100).substring(1));
            }
            updateToken = token.toString();
            updateReceiver = new UpdateStatusReceiver(this);
            IntentFilter filter = new IntentFilter(UPDATE_STATUS);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(updateReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(updateReceiver, filter); // exported before Android 13: the token keeps others out
            }
        }
        downloading = true;
        new Thread(new UpdateDownload(this, url, size, updateToken), "update").start();
    }

    /** Background thread: the file is complete and the announced size; Android checks the signature on install. */
    void onUpdateDownloaded(File apk, String token) {
        PackageInstaller installer = getPackageManager().getPackageInstaller();
        int id = -1;
        try {
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(getPackageName());
            id = installer.createSession(params);
            PackageInstaller.Session session = installer.openSession(id);
            try {
                InputStream in = new FileInputStream(apk);
                OutputStream out = session.openWrite("update.apk", 0, apk.length());
                try {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                    }
                    session.fsync(out);
                } finally {
                    out.close();
                    in.close();
                }
                Intent status = new Intent(UPDATE_STATUS).setPackage(getPackageName()).putExtra(UPDATE_TOKEN, token);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                session.commit(PendingIntent.getBroadcast(this, id, status, flags).getIntentSender());
                id = -1; // committed: the installer owns it now
            } finally {
                session.close();
            }
            runOnUiThread(new UpdateFailed(this, null)); // handed over: a new Install may start a new download
        } catch (IOException | RuntimeException e) {
            if (id != -1) {
                try {
                    installer.abandonSession(id); // no staged copy left behind
                } catch (RuntimeException ignored) {
                    // already gone
                }
            }
            runOnUiThread(new UpdateFailed(this, "error"));
        } finally {
            apk.delete();
        }
    }

    /** UI thread: the installer's answer, only with our token. */
    void onUpdateStatus(Intent intent) {
        if (updateToken == null || !updateToken.equals(intent.getStringExtra(UPDATE_TOKEN))) {
            return;
        }
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                pendingConfirm = confirm;
                if (resumed) {
                    showUpdateConfirm();
                }
                return;
            }
        }
        if (status != PackageInstaller.STATUS_SUCCESS) {
            onUpdateEnded(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "error");
        }
    }

    /** The system's "install this update?" (and, the first time, "allow from this app"). */
    private void showUpdateConfirm() {
        Intent confirm = pendingConfirm;
        pendingConfirm = null;
        try {
            startActivity(confirm);
            confirming = true;
        } catch (RuntimeException e) {
            onUpdateEnded("error"); // a box without a usable installer screen
        }
    }

    /** UI thread only; result null only ends the download, 'error' or 'cancelled' also tells the page. */
    void onUpdateEnded(String result) {
        downloading = false;
        confirming = false;
        if (result != null) {
            callJs("tv.onUpdateResult && tv.onUpdateResult('" + result + "')");
        }
    }

    /** UI thread only. */
    void callJs(String call) {
        if (web != null) {
            web.evaluateJavascript("window.tv && " + call, null);
        }
    }

    /** For TvShell: starts the phone login server if needed, with a new session; "" when there is no LAN address. */
    String phoneLoginStart() {
        String host = lanAddress(); // outside the lock: onPause must not wait on interface enumeration
        synchronized (this) {
            if (!foreground) {
                return "";
            }
            if (host == null) {
                if (phoneServer != null) {
                    phoneServer.stop(0); // the old session must not keep answering
                }
                return "";
            }
            try {
                if (phoneServer == null) {
                    phoneServer = new LoginServer(new AssetFiles(getAssets()), new PhoneSubmissions(this));
                }
                int port = phoneServer.start();
                String session = phoneServer.newSession();
                return "{\"host\":\"" + host + "\",\"port\":" + port + ",\"session\":\"" + session + "\"}";
            } catch (IOException e) {
                return "";
            }
        }
    }

    /** The server runs only while the app is in the foreground; leaving it stops the server at once. */
    synchronized void setForeground(boolean value) {
        foreground = value;
        if (!value && phoneServer != null) {
            phoneServer.stop(0);
        }
    }

    synchronized void phoneLoginResult(String state) {
        if (phoneServer != null) {
            phoneServer.setState(state);
        }
    }

    synchronized void phoneLoginStop(boolean graceful) {
        if (phoneServer != null) {
            phoneServer.stop(graceful ? PHONE_GRACE_MS : 0);
        }
    }

    /** The box's private IPv4 on the local network (wired first), or null. */
    static String lanAddress() {
        List<String[]> pairs = new ArrayList<String[]>();
        Enumeration<NetworkInterface> interfaces;
        try {
            interfaces = NetworkInterface.getNetworkInterfaces();
        } catch (SocketException e) {
            return null;
        }
        if (interfaces == null) {
            return null;
        }
        while (interfaces.hasMoreElements()) {
            NetworkInterface iface = interfaces.nextElement();
            try {
                if (!iface.isUp() || iface.isLoopback()) {
                    continue;
                }
            } catch (SocketException e) {
                continue; // one failing interface is skipped, not the whole lookup
            }
            Enumeration<InetAddress> addresses = iface.getInetAddresses();
            while (addresses.hasMoreElements()) {
                InetAddress address = addresses.nextElement();
                if (address instanceof Inet4Address) {
                    pairs.add(new String[] {iface.getName(), address.getHostAddress()});
                }
            }
        }
        return LoginServer.pickLanAddress(pairs);
    }

    /** The renderer died: the WebView can't be used again, so drop it and start the activity over. */
    void onRendererGone(WebView view) {
        if (web == null || view != web) {
            return;
        }
        ViewParent parent = web.getParent();
        if (parent instanceof ViewGroup) {
            ((ViewGroup) parent).removeView(web);
        }
        web.destroy();
        web = null;
        recreate();
    }

    /** JS bridge: closes the app after the double-back confirmation; tells the app version; runs the phone login server. */
    static final class Shell implements Runnable {
        private final MainActivity activity;

        Shell(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void exit() {
            activity.runOnUiThread(this);
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                String name = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
                return name == null ? "" : name;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void installUpdate(String url, double size) {
            activity.runOnUiThread(new UpdateStart(activity, url, (long) size));
        }

        @JavascriptInterface
        public String phoneLoginStart() {
            return activity.phoneLoginStart();
        }

        @JavascriptInterface
        public void phoneLoginResult(String state) {
            activity.phoneLoginResult(state);
        }

        @JavascriptInterface
        public void phoneLoginStop(boolean graceful) {
            activity.phoneLoginStop(graceful);
        }

        /** What a home screen tile asked to open (JSON), once; "" otherwise. */
        @JavascriptInterface
        public String takeLaunch() {
            return activity.takeLaunch();
        }

        @JavascriptInterface
        public void homeChannels(String json) {
            HomeScreen.channels(activity, json);
        }

        @JavascriptInterface
        public void watchNext(String json) {
            HomeScreen.watchNext(activity, json);
        }

        @Override
        public void run() {
            activity.finish();
        }
    }

    /** LoginServer's files: web/ in the APK's assets. */
    static final class AssetFiles implements LoginServer.Assets {
        private final AssetManager assets;

        AssetFiles(AssetManager assets) {
            this.assets = assets;
        }

        @Override
        public byte[] read(String path) throws IOException {
            InputStream in = assets.open("web/" + path);
            try {
                return readAll(in);
            } finally {
                in.close();
            }
        }
    }

    /** Hands a phone's sealed login to the page on the UI thread. */
    static final class PhoneSubmissions implements LoginServer.Listener {
        private final MainActivity activity;

        PhoneSubmissions(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void onSubmit(String nonce, String cipher) {
            // Re-checked here: only base64url characters may reach the JS string literals.
            if (!LoginServer.SUBMISSION.matcher(nonce + "." + cipher).matches()) {
                return;
            }
            activity.runOnUiThread(new PageCall(activity, "tv.onPhoneLogin && tv.onPhoneLogin('" + nonce + "','" + cipher + "')"));
        }
    }

    /** The installer's answers (a code-registered receiver, so nothing in the manifest is exported for it). */
    static final class UpdateStatusReceiver extends BroadcastReceiver {
        private final MainActivity activity;

        UpdateStatusReceiver(MainActivity activity) {
            this.activity = activity;
        }

        @Override
        public void onReceive(Context context, Intent intent) {
            activity.onUpdateStatus(intent);
        }
    }

    /** Hands the page's install request to the UI thread. */
    static final class UpdateStart implements Runnable {
        private final MainActivity activity;
        private final String url;
        private final long size;

        UpdateStart(MainActivity activity, String url, long size) {
            this.activity = activity;
            this.url = url;
            this.size = size;
        }

        @Override
        public void run() {
            activity.installUpdate(url, size);
        }
    }

    /** Downloads the update off the UI thread, passing whole percents to the page. */
    static final class UpdateDownload implements Runnable, Updater.Progress {
        private final MainActivity activity;
        private final String url;
        private final long size;
        private final String token;

        UpdateDownload(MainActivity activity, String url, long size, String token) {
            this.activity = activity;
            this.url = url;
            this.size = size;
            this.token = token;
        }

        @Override
        public void run() {
            File apk = new File(activity.getCacheDir(), "update.apk");
            try {
                Updater.download(url, size, apk, this);
            } catch (IOException | RuntimeException e) {
                apk.delete();
                activity.runOnUiThread(new UpdateFailed(activity, "error"));
                return;
            }
            activity.onUpdateDownloaded(apk, token);
        }

        @Override
        public void percent(int percent) {
            activity.runOnUiThread(new PageCall(activity, "tv.onUpdateProgress && tv.onUpdateProgress(" + percent + ")"));
        }
    }

    /** Ends a download on the UI thread; with 'error' or 'cancelled' the page hears it. */
    static final class UpdateFailed implements Runnable {
        private final MainActivity activity;
        private final String result;

        UpdateFailed(MainActivity activity, String result) {
            this.activity = activity;
            this.result = result;
        }

        @Override
        public void run() {
            activity.onUpdateEnded(result);
        }
    }

    /** One call into the page, run on the UI thread. */
    static final class PageCall implements Runnable {
        private final MainActivity activity;
        private final String call;

        PageCall(MainActivity activity, String call) {
            this.activity = activity;
            this.call = call;
        }

        @Override
        public void run() {
            activity.callJs(call);
        }
    }

    /**
     * Closes the app when the page did not handle Back. Generic on purpose: implementing
     * ValueCallback<String> directly makes javac emit a bridge method, and d8 crashes on it.
     */
    static final class BackFallback<T> implements ValueCallback<T> {
        private final Activity activity;

        BackFallback(Activity activity) {
            this.activity = activity;
        }

        @Override
        public void onReceiveValue(T value) {
            if (!"true".equals(value)) {
                activity.finish();
            }
        }
    }

    /** Grants protected media (Widevine) and nothing else; no grey play-button poster on a stopped video. */
    static final class DrmOnlyChromeClient extends WebChromeClient {
        private Bitmap poster;

        DrmOnlyChromeClient() {
        }

        /** A 1×1 transparent poster, so a video without a picture shows the page's black background. */
        @Override
        public Bitmap getDefaultVideoPoster() {
            if (poster == null) {
                poster = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                poster.eraseColor(Color.TRANSPARENT);
            }
            return poster;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(resource)) {
                    request.grant(new String[] {resource});
                    return;
                }
            }
            request.deny();
        }
    }

    /**
     * Serves web/ assets under the origin prefix and blocks navigation anywhere else.
     * Restarts the activity (and so the page) when the WebView renderer dies.
     */
    static final class AssetClient extends WebViewClient {
        private final MainActivity activity;
        private final AssetManager assets;
        private final String originPrefix;

        AssetClient(MainActivity activity, String originPrefix) {
            this.activity = activity;
            this.originPrefix = originPrefix;
            this.assets = activity.getAssets();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            activity.onRendererGone(view);
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.getUrl().toString().startsWith(originPrefix);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (!url.startsWith(originPrefix)) {
                return null;
            }
            String path = url.substring(originPrefix.length()).split("[?#]", 2)[0];
            if (path.isEmpty()) {
                path = "index.html";
            }
            if (path.contains("..")) {
                return notFound();
            }
            try {
                InputStream in = assets.open("web/" + path);
                WebResourceResponse response = new WebResourceResponse(mimeType(path), "utf-8", in);
                response.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-store"));
                return response;
            } catch (IOException e) {
                return notFound();
            }
        }

        static String mimeType(String path) {
            if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
            if (path.endsWith(".json")) return "application/json";
            if (path.endsWith(".css")) return "text/css";
            if (path.endsWith(".png")) return "image/png";
            if (path.endsWith(".svg")) return "image/svg+xml";
            return "text/html";
        }

        static WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    Collections.<String, String>emptyMap(), null);
        }
    }
}
