// SPDX-License-Identifier: Apache-2.0
package org.egret.example;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.FileDescriptor;
import java.io.PrintWriter;
import org.egret.runtime.player.EgretPlayerView;

/** The game owns the whole content area of this standalone app. */
public final class GameActivity extends Activity implements EgretPlayerView.StandaloneWindowOwner {
    private EgretPlayerView player;
    private boolean reopening;
    private boolean failed, closed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout content = new FrameLayout(this);
        TextView loading = new TextView(this);
        loading.setText("Loading game… / 游戏加载中…");
        loading.setTextColor(Color.WHITE);
        loading.setBackgroundColor(0xff27394c);
        loading.setGravity(Gravity.CENTER);
        float density = getResources().getDisplayMetrics().density;
        loading.setPadding(Math.round(16 * density), Math.round(12 * density),
                Math.round(16 * density), Math.round(12 * density));
        loading.setClickable(false);
        loading.setFocusable(false);
        player = new EgretPlayerView(this, "game", new EgretPlayerView.Listener() {
            @Override public void onReady() {
                // The readiness callback follows the first successful native draw, not script evaluation.
                loading.setVisibility(View.GONE);
            }

            // The message is for a developer, and a debug build has the whole error in its log. A player reads a sentence.
            @Override public void onError(String message) {
                failed = true;
                if (loading.getVisibility() != View.GONE)
                    tell(loading, "This game cannot open.\n游戏打不开。");
            }
            @Override public void onClosed(){
                if(reopening&&!isFinishing()&&!isDestroyed()){reopening=false;recreate();return;}
                closed = true;
                // A notice while the game goes on never gets here. A failure ends it.
                if (failed && loading.getVisibility() == View.GONE)
                    tell(loading, "The game has stopped. Close it and open it again.\n游戏已停止，请关闭后重新打开。");
            }
        });
        content.addView(player, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        content.addView(loading, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        GameInsets.apply(content);
        setContentView(content);
    }

    private void tell(TextView label, String sentence) {
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        label.setText(debug ? sentence + "\n\nThe log of this app says why, under the tag Egret.\n原因写在本应用的日志里，标签是 Egret。" : sentence);
        label.setVisibility(View.VISIBLE);
    }

    @Override public void requestGameReopen(){
        if(reopening||isFinishing()||isDestroyed())return;
        reopening=true;player.close();
    }

    /** From Android 12 on, Back only puts the app away. A game that has ended opens anew when its player returns. */
    @Override protected void onRestart() {
        super.onRestart();
        if (closed) recreate();
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (!GameBack.consume(player)) super.onBackPressed();
    }

    @Override protected void onResume() {
        super.onResume();
        player.onResume();
    }

    @Override protected void onPause() {
        player.onPause();
        super.onPause();
    }

    @Override public void dump(String prefix, FileDescriptor fd, PrintWriter writer, String[] args) {
        super.dump(prefix, fd, writer, args);
        writer.println(prefix + "Egret player: " + player.getDiagnostics());
    }

    @Override protected void onDestroy() {
        player.close();
        super.onDestroy();
    }
}
