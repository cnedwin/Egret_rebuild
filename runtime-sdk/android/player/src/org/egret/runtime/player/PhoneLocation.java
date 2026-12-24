// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.List;

/** The place that Android tells, without the services of any store: many phones have none. */
final class PhoneLocation implements ProjectLocation.Source, LocationListener {
    private static final String NEAR = Manifest.permission.ACCESS_COARSE_LOCATION;
    private static final String EXACT = Manifest.permission.ACCESS_FINE_LOCATION;
    /** Any number does. The answer is read when the game is seen again, and not from this request. */
    private static final int REQUEST = 0x6567;
    private static final long INTERVAL_MS = 1000;
    /** The question of the system covers the game long before this. */
    private static final long COVER_MS = 3000;

    private final Activity activity;
    private final LocationManager manager;
    private final List<String> finders = new ArrayList<>();
    private ProjectLocation game;

    PhoneLocation(Activity activity, LocationManager manager) {
        this.activity = activity;
        this.manager = manager;
    }

    void tell(ProjectLocation game) { this.game = game; }

    private boolean has(String permission) {
        return activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public boolean isAllowed() { return has(NEAR) || has(EXACT); }

    /** The user chooses between the exact place and one nearby, for which Android wants to be asked for both. */
    @Override public void askUser() {
        activity.requestPermissions(new String[] {NEAR, EXACT}, REQUEST);
        new Handler(Looper.getMainLooper()).postDelayed(game::answered, COVER_MS);
    }

    @Override public boolean start(boolean exact) {
        List<String> known = manager.getAllProviders();
        if (Build.VERSION.SDK_INT >= 31 && known.contains(LocationManager.FUSED_PROVIDER)) finders.add(LocationManager.FUSED_PROVIDER);
        if (known.contains(LocationManager.NETWORK_PROVIDER)) finders.add(LocationManager.NETWORK_PROVIDER);
        // The satellites cost the most power. They are for a game that wants the exact place, or for a phone with no other way.
        if ((exact || !isOn()) && has(EXACT) && known.contains(LocationManager.GPS_PROVIDER))
            finders.add(LocationManager.GPS_PROVIDER);
        for (String finder : finders) manager.requestLocationUpdates(finder, INTERVAL_MS, 0, this, Looper.getMainLooper());
        return isOn();
    }

    @Override public void stop() {
        manager.removeUpdates(this);
        finders.clear();
    }

    private boolean isOn() {
        for (String finder : finders) if (manager.isProviderEnabled(finder)) return true;
        return false;
    }

    @Override public void onLocationChanged(Location place) {
        // The system gives one with every place that it finds itself.
        if (!place.hasAccuracy()) return;
        float accuracy = place.getAccuracy();
        StringBuilder fields = new StringBuilder();
        put(fields, "latitude", place.getLatitude());
        put(fields, "longitude", place.getLongitude());
        put(fields, "accuracy", accuracy);
        fields.append(",\"timestamp\":").append(place.getTime());
        if (place.hasAltitude()) {
            put(fields, "altitude", place.getAltitude());
            if (place.hasVerticalAccuracy()) put(fields, "altitudeAccuracy", place.getVerticalAccuracyMeters());
        }
        if (place.hasSpeed()) put(fields, "speed", place.getSpeed());
        // A phone that stands still goes nowhere.
        if (place.hasBearing() && place.hasSpeed() && place.getSpeed() > 0) put(fields, "heading", place.getBearing());
        game.found(place.getProvider(), SystemClock.elapsedRealtime(), accuracy, fields.toString());
    }

    private static void put(StringBuilder fields, String name, double value) {
        if (!Double.isNaN(value) && !Double.isInfinite(value)) fields.append(",\"").append(name).append("\":").append(value);
    }

    @Override public void onProviderDisabled(String finder) { if (!isOn()) game.off(); }
    // Phones before Android 11 call these, and have no answer of their own to them.
    @Override public void onProviderEnabled(String finder) {}
    @SuppressWarnings("deprecation") @Override public void onStatusChanged(String finder, int status, Bundle extras) {}
}
