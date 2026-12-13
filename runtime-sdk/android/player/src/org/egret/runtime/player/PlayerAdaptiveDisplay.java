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
    private long nextRefreshNs;

    PlayerAdaptiveDisplay(Activity activity, GLSurfaceView view, PlayerFramePacer pacer){
        this.activity=activity;this.view=view;this.pacer=pacer;
    }
    void start(){
        if(running)return;
        running=true;nextRefreshNs=0;hint=-1;
        if(Build.VERSION.SDK_INT>=29){
            try{thermal=new Thermal29(activity,this);thermal.start();}
            catch(RuntimeException denied){thermal=null;pacer.thermalStatus(-1);}
        }
        update();
    }
    void stop(){
        if(!running)return;
        running=false;
        if(thermal!=null){
            try{thermal.stop();}catch(RuntimeException ignored){}
            thermal=null;
        }
        request(0);hint=-1;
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
            Display display=view.getDisplay();
            if(display!=null){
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
                pacer.displayRates(rates,active.getRefreshRate());
            }
        }
        apply();
    }
    private void apply(){
        if(running&&hint!=pacer.targetRate())request(pacer.targetRate());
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

    // Fixed and display-paced sessions have no adaptive listener. Only an
    // active automatic World3D session requests this occasional reading.
    static int readThermalStatus(Activity activity){
        if(Build.VERSION.SDK_INT>=29){
            try{return Thermal29.read(activity);}catch(RuntimeException unavailable){}
        }
        return -1;
    }

    // Keep API 29-only references out of the older Android class load path.
    private static final class Thermal29 {
        final PowerManager manager;
        final PowerManager.OnThermalStatusChangedListener listener;
        final Activity activity;
        final PlayerAdaptiveDisplay owner;
        static int read(Activity activity){
            PowerManager manager=(PowerManager)activity.getSystemService(Activity.POWER_SERVICE);
            return manager==null?-1:manager.getCurrentThermalStatus();
        }
        Thermal29(Activity activity,PlayerAdaptiveDisplay owner){
            this.activity=activity;this.owner=owner;
            manager=(PowerManager)activity.getSystemService(Activity.POWER_SERVICE);
            if(manager==null)throw new IllegalStateException("Thermal service unavailable");
            listener=status->{if(owner.thermal==this)owner.thermal(status);};
        }
        void start(){
            owner.thermal(manager.getCurrentThermalStatus());
            manager.addThermalStatusListener(activity.getMainExecutor(),listener);
        }
        void stop(){manager.removeThermalStatusListener(listener);}
    }
}
