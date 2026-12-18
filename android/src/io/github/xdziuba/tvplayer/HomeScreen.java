package io.github.xdziuba.tvplayer;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.tv.TvContract;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The launcher's home screen (Android 8+ with the system TV provider): a row of the favourite channels and the
 * archived programme left unfinished in "Watch next". Launchers without these rows ignore them; any failure is
 * logged and dropped, the app works the same without them.
 */
final class HomeScreen {
    static final String EXTRA_LAUNCH = "launch";
    private static final String TAG = "AyotHome";
    private static final String ROW_ID = "favourites";
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();

    private HomeScreen() {}

    static boolean supported(Context context) {
        return Build.VERSION.SDK_INT >= 26
                && context.getPackageManager().resolveContentProvider(TvContract.AUTHORITY, 0) != null;
    }

    /** JSON array [{ id, name, icon, now }]; an empty array empties the row (after a logout). */
    static void channels(final Context context, final String json) {
        if (!supported(context)) return;
        WORKER.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    writeChannels(context.getApplicationContext(), new JSONArray(json));
                } catch (JSONException | RuntimeException e) {
                    Log.w(TAG, "favourites row", e);
                }
            }
        });
    }

    /** JSON { channelId, id, title, start, end, channelName, icon, pos, duration }, or "" to remove the entry. */
    static void watchNext(final Context context, final String json) {
        if (!supported(context)) return;
        WORKER.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    writeWatchNext(context.getApplicationContext(), json.isEmpty() ? null : new JSONObject(json));
                } catch (JSONException | RuntimeException e) {
                    Log.w(TAG, "watch next", e);
                }
            }
        });
    }

    private static String launchUri(Context context, String launch) {
        return new Intent(context, MainActivity.class).putExtra(EXTRA_LAUNCH, launch).toUri(Intent.URI_INTENT_SCHEME);
    }

    private static void writeChannels(Context context, JSONArray items) throws JSONException {
        ContentResolver cr = context.getContentResolver();
        long row = findRow(cr);
        if (row < 0) {
            if (items.length() == 0) return;
            row = createRow(context, cr); // kept from then on: a launcher hides it while it is empty
        }
        // The app sees only its own programmes: drop this row's and write the list again.
        Cursor c = cr.query(TvContract.PreviewPrograms.CONTENT_URI, new String[] {TvContract.PreviewPrograms._ID,
                TvContract.PreviewPrograms.COLUMN_CHANNEL_ID}, null, null, null);
        if (c != null) {
            try {
                while (c.moveToNext()) {
                    if (c.getLong(1) == row) cr.delete(TvContract.buildPreviewProgramUri(c.getLong(0)), null, null);
                }
            } finally {
                c.close();
            }
        }
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            ContentValues v = new ContentValues();
            v.put(TvContract.PreviewPrograms.COLUMN_CHANNEL_ID, row);
            v.put(TvContract.PreviewPrograms.COLUMN_TYPE, TvContract.PreviewPrograms.TYPE_CHANNEL);
            v.put(TvContract.PreviewPrograms.COLUMN_TITLE, item.optString("name"));
            v.put(TvContract.PreviewPrograms.COLUMN_SHORT_DESCRIPTION, item.optString("now"));
            v.put(TvContract.PreviewPrograms.COLUMN_POSTER_ART_URI, item.optString("icon"));
            v.put(TvContract.PreviewPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, TvContract.PreviewPrograms.ASPECT_RATIO_16_9);
            v.put(TvContract.PreviewPrograms.COLUMN_WEIGHT, items.length() - i);
            v.put(TvContract.PreviewPrograms.COLUMN_INTERNAL_PROVIDER_ID, item.optString("id"));
            v.put(TvContract.PreviewPrograms.COLUMN_INTENT_URI,
                    launchUri(context, new JSONObject().put("channel", item.optString("id")).toString()));
            cr.insert(TvContract.PreviewPrograms.CONTENT_URI, v);
        }
        Log.i(TAG, "row " + row + ": " + items.length() + " tiles");
    }

    private static long findRow(ContentResolver cr) {
        Cursor c = cr.query(TvContract.Channels.CONTENT_URI, new String[] {TvContract.Channels._ID,
                TvContract.Channels.COLUMN_INTERNAL_PROVIDER_ID}, null, null, null);
        if (c == null) return -1;
        try {
            while (c.moveToNext()) {
                if (ROW_ID.equals(c.getString(1))) return c.getLong(0);
            }
            return -1;
        } finally {
            c.close();
        }
    }

    private static long createRow(Context context, ContentResolver cr) {
        ContentValues v = new ContentValues();
        v.put(TvContract.Channels.COLUMN_TYPE, TvContract.Channels.TYPE_PREVIEW);
        v.put(TvContract.Channels.COLUMN_DISPLAY_NAME, "Ulubione kanały");
        v.put(TvContract.Channels.COLUMN_INTERNAL_PROVIDER_ID, ROW_ID);
        v.put(TvContract.Channels.COLUMN_APP_LINK_INTENT_URI, launchUri(context, "{}"));
        long row = ContentUris.parseId(cr.insert(TvContract.Channels.CONTENT_URI, v));
        writeLogo(context, cr, row);
        TvContract.requestChannelBrowsable(context, row); // the first row of an app is shown without asking
        return row;
    }

    private static void writeLogo(Context context, ContentResolver cr, long row) {
        try {
            Drawable icon = context.getPackageManager().getApplicationIcon(context.getPackageName());
            Bitmap bitmap = Bitmap.createBitmap(320, 320, Bitmap.Config.ARGB_8888);
            icon.setBounds(0, 0, 320, 320);
            icon.draw(new Canvas(bitmap));
            OutputStream out = cr.openOutputStream(TvContract.buildChannelLogoUri(row));
            try {
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
            } finally {
                out.close();
            }
        } catch (Exception e) {
            Log.w(TAG, "row logo", e); // the row shows without it
        }
    }

    private static void writeWatchNext(Context context, JSONObject item) throws JSONException {
        ContentResolver cr = context.getContentResolver();
        // One entry: the last programme left unfinished.
        Cursor c = cr.query(TvContract.WatchNextPrograms.CONTENT_URI, new String[] {TvContract.WatchNextPrograms._ID},
                null, null, null);
        if (c != null) {
            try {
                while (c.moveToNext()) cr.delete(TvContract.buildWatchNextProgramUri(c.getLong(0)), null, null);
            } finally {
                c.close();
            }
        }
        if (item == null) {
            Log.i(TAG, "watch next: cleared");
            return;
        }
        JSONObject launch = new JSONObject().put("archive", item);
        ContentValues v = new ContentValues();
        v.put(TvContract.WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, TvContract.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE);
        v.put(TvContract.WatchNextPrograms.COLUMN_TYPE, TvContract.WatchNextPrograms.TYPE_TV_EPISODE);
        v.put(TvContract.WatchNextPrograms.COLUMN_TITLE, item.optString("title"));
        v.put(TvContract.WatchNextPrograms.COLUMN_SHORT_DESCRIPTION, item.optString("channelName"));
        v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_URI, item.optString("icon"));
        v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, TvContract.WatchNextPrograms.ASPECT_RATIO_16_9);
        v.put(TvContract.WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (int) (item.optDouble("pos") * 1000));
        v.put(TvContract.WatchNextPrograms.COLUMN_DURATION_MILLIS, (int) (item.optDouble("duration") * 1000));
        v.put(TvContract.WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, System.currentTimeMillis());
        v.put(TvContract.WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, item.optString("id"));
        v.put(TvContract.WatchNextPrograms.COLUMN_INTENT_URI, launchUri(context, launch.toString()));
        Log.i(TAG, "watch next: " + cr.insert(TvContract.WatchNextPrograms.CONTENT_URI, v));
    }
}
