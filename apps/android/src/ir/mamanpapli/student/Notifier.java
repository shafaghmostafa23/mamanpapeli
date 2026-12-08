package ir.mamanpapli.student;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Notifications without Google services: every ~15 minutes (JobScheduler) the app asks the
 * signed-in user's notification list and shows what is new and unread.
 * The web page tells the app who is signed in through the MamanApp bridge (see MainActivity).
 */
final class Notifier {
    static final String PREFS = "mp_notify";
    private static final int JOB_ID = 4100;
    private static final String CHANNEL = "mp";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void schedule(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(c, NotifJob.class))
            .setPeriodic(15 * 60 * 1000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build();
        js.schedule(job);
    }

    /** one extra check about a minute from now (after the app is closed), besides the 15-minute one */
    static void soon(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null || !prefs(c).getBoolean("on", false)) return;
        js.schedule(new JobInfo.Builder(JOB_ID + 1, new ComponentName(c, NotifJob.class))
            .setMinimumLatency(60 * 1000L)
            .setOverrideDeadline(3 * 60 * 1000L)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .build());
    }

    /** remembers the newest notification right now, so the next check shows only what comes after */
    static void baseline(final Context c) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                check(c, true);
            }
        }).start();
    }

    static void cancel(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js != null) js.cancel(JOB_ID);
    }

    /** Asks the server once; shows new unread notifications. Runs off the main thread. */
    static void check(Context c) {
        check(c, false);
    }

    /** quiet: only remember the newest id (the app is open: the person sees them there) */
    static void check(Context c, boolean quiet) {
        SharedPreferences p = prefs(c);
        String base = p.getString("base", null), path = p.getString("path", null), token = p.getString("token", null), kind = p.getString("kind", "student");
        if (!p.getBoolean("on", false) || base == null || path == null || token == null) return;
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(base + path).openConnection();
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            h.setRequestProperty("Authorization", "Bearer " + token);
            h.setRequestProperty("Accept", "application/json");
            int code = h.getResponseCode();
            if (code == 401) {
                p.edit().remove("token").apply();
                return;
            }
            if (code != 200) return;
            StringBuilder sb = new StringBuilder();
            BufferedReader r = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8"));
            for (String line; (line = r.readLine()) != null; ) sb.append(line);
            r.close();
            String body = sb.toString().trim();
            JSONArray items = body.startsWith("[") ? new JSONArray(body) : new JSONObject(body).optJSONArray("items");
            if (items == null) return;
            long last = p.getLong("last_" + kind, -1), max = last;
            int shown = 0;
            for (int i = 0; i < items.length(); i++) {
                JSONObject n = items.getJSONObject(i);
                long id = n.optLong("id");
                if (id > max) max = id;
                // the first check only remembers where we are: no flood of old notifications
                if (quiet || last < 0 || id <= last || n.optBoolean("read") || shown >= 5) continue;
                String link = "staff".equals(kind)
                    ? base + "/admin/#/" + n.optString("link", "dash")
                    : base + ("message".equals(n.optString("kind")) ? "/?open=mentor" : "/?open=notifs");
                show(c, (int) id, n.optString("title"), n.optString("body"), link);
                shown++;
            }
            p.edit().putLong("last_" + kind, max).apply();
        } catch (Exception e) {
            // offline or server down: try again next time
        }
    }

    static void show(Context c, int id, String title, String text, String url) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        Notification.Builder b = new Notification.Builder(c);
        if (Build.VERSION.SDK_INT >= 26) {
            // NotificationChannel is newer than the SDK this app is compiled with: made by reflection
            try {
                Class<?> ch = Class.forName("android.app.NotificationChannel");
                Object channel = ch.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "اعلان‌ها", 4);
                NotificationManager.class.getMethod("createNotificationChannel", ch).invoke(nm, channel);
                Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, CHANNEL);
            } catch (Exception e) {
                // fall back to the default channel
            }
        }
        Intent open = new Intent(c, MainActivity.class).setData(Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = c.getResources().getIdentifier("ic_notif", "drawable", c.getPackageName());
        b.setSmallIcon(icon != 0 ? icon : android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setColor(0xFFC23174)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(Notification.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_ALL);
        nm.notify(id, b.build());
    }
}
