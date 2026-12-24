// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.hardware.SensorManager;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Window;
import android.view.WindowManager;
import java.util.Arrays;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The vibration, the motion and the place of the phone, for a game whose project names them and whose app declares their
 * permissions, and for every game a screen that stays awake. Everything here is on the main thread.
 */
final class ProjectSenses {
    private static final int MAX_PATTERN = 100;
    private static final AudioAttributes GAME = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();

    private static final int AWAKE = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;

    private final Window window;
    /** Whether the game wants its screen awake, and whether its window is kept so for that. */
    private boolean wantsAwake, keepsAwake;
    private final Vibrator vibrator;
    private final ProjectMotion motion;
    private final ProjectLocation location;
    /** What this game has of `vibrate`, `motion`, `location` and `keepAwake`, with a space between. The script reads it. */
    final String names;

    ProjectSenses(Activity activity, Set<String> named) {
        window = activity.getWindow();
        vibrator = named.contains("vibrate") && declares(activity, Manifest.permission.VIBRATE)
            ? (Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE) : null;
        ProjectMotion moved = named.contains("motion")
            ? new ProjectMotion((SensorManager) activity.getSystemService(Context.SENSOR_SERVICE)) : null;
        motion = moved != null && moved.isAvailable() ? moved : null;
        LocationManager places = named.contains("location") && declares(activity, Manifest.permission.ACCESS_COARSE_LOCATION)
            ? (LocationManager) activity.getSystemService(Context.LOCATION_SERVICE) : null;
        if (places == null) location = null;
        else {
            PhoneLocation phone = new PhoneLocation(activity, places);
            location = new ProjectLocation(phone);
            phone.tell(location);
        }
        names = (vibrator == null ? "" : "vibrate ") + (motion == null ? "" : "motion ")
            + (location == null ? "" : "location ") + "keepAwake";
    }

    /** An app that embeds the player writes its own manifest. */
    private static boolean declares(Activity activity, String permission) {
        try {
            PackageInfo app = activity.getPackageManager()
                .getPackageInfo(activity.getPackageName(), PackageManager.GET_PERMISSIONS);
            return app.requestedPermissions != null && Arrays.asList(app.requestedPermissions).contains(permission);
        } catch (PackageManager.NameNotFoundException impossible) { return false; }
    }

    void setForeground(boolean foreground) {
        if (!foreground) {
            if (vibrator != null) vibrator.cancel();
            if (motion != null) motion.stop();
        }
        if (location != null) location.setForeground(foreground);
        hold(wantsAwake && foreground);
    }

    void close() { setForeground(false); }

    /** An app that keeps its own window awake has it so before and after the game. */
    private void hold(boolean on) {
        if (on == keepsAwake || on && (window.getAttributes().flags & AWAKE) != 0) return;
        keepsAwake = on;
        if (on) window.addFlags(AWAKE);
        else window.clearFlags(AWAKE);
    }

    Runnable keepAwake(String json, ProjectHostServices.Reply reply) {
        wantsAwake = fields(json).optBoolean("on");
        hold(wantsAwake);
        reply.resolve("true");
        return null;
    }

    /** The times of a page: on, off, on and so on, in milliseconds. None stops the vibration. */
    @SuppressWarnings("deprecation") // The attributes that replace these are of Android 13.
    Runnable vibrate(String json, ProjectHostServices.Reply reply) {
        if (vibrator == null) throw new IllegalStateException("This game has no vibration");
        JSONArray pattern = fields(json).optJSONArray("pattern");
        if (pattern == null || pattern.length() > MAX_PATTERN) throw new IllegalArgumentException("Invalid vibration");
        // Android begins with a pause.
        long[] times = new long[pattern.length() + 1];
        long on = 0;
        for (int i = 0; i < pattern.length(); i++) {
            times[i + 1] = Math.max(0, pattern.optLong(i));
            if (i % 2 == 0) on += times[i + 1];
        }
        if (on == 0) vibrator.cancel();
        else vibrator.vibrate(VibrationEffect.createWaveform(times, -1), GAME);
        reply.resolve("true");
        return null;
    }

    Runnable motion(String json, ProjectHostServices.Reply reply) {
        if (motion == null) throw new IllegalStateException("This game has no motion");
        JSONObject question = fields(json);
        if (!question.optBoolean("stop"))
            return motion.read(question.optBoolean("orientation"), question.optBoolean("motion"), question.optInt("after"), reply);
        motion.stop();
        reply.resolve("true");
        return null;
    }

    Runnable location(String json, ProjectHostServices.Reply reply) {
        if (location == null) throw new IllegalStateException("This game has no location");
        JSONObject question = fields(json);
        if (question.optBoolean("permission")) return location.permission(reply);
        if (!question.optBoolean("stop"))
            return location.read(question.optBoolean("highAccuracy"), question.optInt("after"), reply);
        location.stop();
        reply.resolve("true");
        return null;
    }

    private static JSONObject fields(String json) {
        try { return new JSONObject(json); }
        catch (JSONException e) { throw new IllegalArgumentException("Invalid question to a sense", e); }
    }
}
