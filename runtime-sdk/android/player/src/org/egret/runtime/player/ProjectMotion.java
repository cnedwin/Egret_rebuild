// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

/**
 * How the phone is turned and moved, in the axes and signs of a page: x to the right of the screen, y to its top edge
 * and z out of it. Android tells all of them this way. The sensors work from the first question to the last.
 */
final class ProjectMotion implements SensorEventListener {
    /** The time between two events, as the browsers of phones have it: a sixtieth of a second. */
    private static final int MICROSECONDS = 16667;
    private static final int MILLISECONDS = 16;

    /** One field of an answer, and the newest that its sensor told. */
    static final class Reading {
        final String name;
        final float[] values;
        private final Sensor sensor;
        boolean isKnown;

        Reading(String name, int size, Sensor sensor) {
            this.name = name;
            this.values = new float[size];
            this.sensor = sensor;
        }
    }

    private final SensorManager sensors;
    private final SenseFeed feed = new SenseFeed();
    private final List<Reading> readings = new ArrayList<>();
    private final Supplier<String> newest = () -> fields(readings);

    ProjectMotion(SensorManager sensors) { this.sensors = sensors; }

    boolean isAvailable() { return sensors != null && sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null; }

    /** `after` 0 begins anew: with the sensors that this question needs, and nothing of before. */
    Runnable read(boolean orientation, boolean motion, int after, ProjectHostServices.Reply reply) {
        if (after == 0) {
            stop();
            // Each new value of the first one is an answer. The others are in it with the newest that they have.
            if (motion) follow("gravity", 3, Sensor.TYPE_ACCELEROMETER);
            // The first of these has no compass in it, which a magnet or a car would turn. A page gets the same.
            if (orientation) follow("turned", 4, Sensor.TYPE_GAME_ROTATION_VECTOR, Sensor.TYPE_ROTATION_VECTOR,
                Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
            if (motion) {
                follow("acceleration", 3, Sensor.TYPE_LINEAR_ACCELERATION);
                follow("spin", 3, Sensor.TYPE_GYROSCOPE);
            }
        }
        return feed.read(after, reply);
    }

    void stop() {
        if (!readings.isEmpty()) sensors.unregisterListener(this);
        readings.clear();
        feed.clear();
    }

    /** The first of these that the phone has. */
    private void follow(String name, int size, int... types) {
        for (int type : types) {
            Sensor sensor = sensors.getDefaultSensor(type);
            if (sensor == null || !sensors.registerListener(this, sensor, MICROSECONDS)) continue;
            readings.add(new Reading(name, size, sensor));
            return;
        }
    }

    @Override public void onSensorChanged(SensorEvent event) {
        for (int i = 0; i < readings.size(); i++) {
            Reading reading = readings.get(i);
            if (reading.sensor.getType() != event.sensor.getType()) continue;
            if (event.values.length < reading.values.length) return;
            // Android uses the event again for the next one.
            System.arraycopy(event.values, 0, reading.values, 0, reading.values.length);
            reading.isKnown = true;
            if (i == 0) feed.publish(newest);
            return;
        }
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    static String fields(List<Reading> readings) {
        StringBuilder text = new StringBuilder();
        for (Reading reading : readings) {
            if (!reading.isKnown) continue;
            text.append(",\"").append(reading.name).append("\":[");
            for (int i = 0; i < reading.values.length; i++) {
                float value = reading.values[i];
                text.append(i == 0 ? "" : ",").append(Float.isFinite(value) ? value : 0f);
            }
            text.append(']');
        }
        return text.append(",\"interval\":").append(MILLISECONDS).toString();
    }
}
