// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.player;

import android.app.Activity;
import android.opengl.GLSurfaceView;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Display;
import android.view.Surface;

/** App-local refresh hint and system thermal signal. Neither changes device-wide settings. */
final class PlayerAdaptiveDisplay {
    private final Activity activity;
    private final GLSurfaceView view;
    private final PlayerFramePacer pacer;
    private Thermal29 thermal;
    private boolean running;
    private int hint=-1;
    private boolean hintAccepted;
    private long nextRefreshNs, nextThermalPollNs;

    PlayerAdaptiveDisplay(Activity activity, GLSurfaceView view, PlayerFramePacer pacer){
        this.activity=activity;this.view=view;this.pacer=pacer;
    }
    void start(){
        if(running)return;
        running=true;nextRefreshNs=nextThermalPollNs=0;hint=-1;
        if(Build.VERSION.SDK_INT>=29){
            // Register first so that a change during the initial sample is not lost.
            try{thermal=new Thermal29(activity,this);thermal.start();}
            catch(RuntimeException denied){stopThermal();}
        }
        update();
    }
    void stop(){
        if(!running)return;
        running=false;
        stopThermal();
        if(pacer.isAdaptive())request(0);
        hint=-1;
    }
    private void stopThermal(){
        if(thermal!=null){
            try{thermal.stop();}catch(RuntimeException ignored){}
            thermal=null;
        }
    }
    private void thermal(int status){
        if(running){pacer.thermalStatus(status);apply();}
    }
    void surfaceReady(){
        if(running){hint=-1;nextRefreshNs=0;update();}
    }
    void update(){
        if(!running)return;
        long now=SystemClock.elapsedRealtimeNanos();
        if(now>=nextRefreshNs){
            nextRefreshNs=now+1_000_000_000L;
            // Poll at most once per second if the listener or initial read failed.
            if(Build.VERSION.SDK_INT>=29&&now>=nextThermalPollNs&&
                (nextThermalPollNs==0||thermal==null||pacer.thermalStatus()<0)){
                nextThermalPollNs=nextRefreshNs;
                pacer.thermalStatus(Thermal29.read(activity));
            }
            Display display=view.getDisplay();
            if(display==null)pacer.displayRate(0);
            else{
                int rates=PlayerFramePacer.RATE_60;
                Display.Mode active=display.getMode();
                // Prefer modes at the same physical resolution. A cadence hint must
                // never deliberately switch the window to a different resolution.
                for(Display.Mode mode:display.getSupportedModes()){
                    if(mode.getPhysicalWidth()!=active.getPhysicalWidth()||mode.getPhysicalHeight()!=active.getPhysicalHeight())continue;
                    float hz=mode.getRefreshRate();
                    if(Math.abs(hz-90)<2)rates|=PlayerFramePacer.RATE_90;
                    if(Math.abs(hz-120)<2)rates|=PlayerFramePacer.RATE_120;
                }
                if(pacer.isAdaptive())pacer.displayRates(rates,active.getRefreshRate());
                else pacer.displayRate(display.getRefreshRate(),rates);
            }
        }
        apply();
    }
    private void apply(){
        if(running&&pacer.isAdaptive()&&hint!=pacer.targetRate())request(pacer.targetRate());
    }
    private void request(int rate){
        Surface surface=view.getHolder().getSurface();
        if(Build.VERSION.SDK_INT<30||surface==null||!surface.isValid())return;
        hint=rate;hintAccepted=false;
        try{
            if(Build.VERSION.SDK_INT>=31)surface.setFrameRate(rate,Surface.FRAME_RATE_COMPATIBILITY_DEFAULT,
                Surface.CHANGE_FRAME_RATE_ONLY_IF_SEAMLESS);
            else surface.setFrameRate(rate,Surface.FRAME_RATE_COMPATIBILITY_DEFAULT);
            // This acknowledges the hint API only; Android may select another refresh rate.
            hintAccepted=true;
        }catch(IllegalArgumentException|IllegalStateException unavailable){}
    }
    int hint(){return hint;}
    boolean hintAccepted(){return hintAccepted;}

    // Keep API 29-only references out of the older Android class load path.
    private static final class Thermal29 {
        private final PowerManager manager;
        private final PowerManager.OnThermalStatusChangedListener listener;
        private PlayerAdaptiveDisplay owner;
        static int read(Activity activity){
            try{return manager(activity).getCurrentThermalStatus();}
            catch(RuntimeException unavailable){return -1;}
        }
        private static PowerManager manager(Activity activity){
            PowerManager manager=(PowerManager)activity.getApplicationContext().getSystemService(Activity.POWER_SERVICE);
            if(manager==null)throw new IllegalStateException("Thermal service unavailable");
            return manager;
        }
        Thermal29(Activity activity,PlayerAdaptiveDisplay owner){
            this.owner=owner;
            manager=manager(activity);
            listener=status->{
                if(this.owner!=null&&this.owner.thermal==this)this.owner.thermal(status);
            };
        }
        void start(){manager.addThermalStatusListener(listener);}
        void stop(){
            // Main-thread callbacks queued before stop cannot reach a resumed player.
            owner=null;
            manager.removeThermalStatusListener(listener);
        }
    }
}
