// SPDX-License-Identifier: Apache-2.0
package org.egret.example;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.FileDescriptor;
import java.io.PrintWriter;
import org.egret.runtime.player.EgretPlayerView;

/** The game owns the whole content area of this standalone app. */
public final class GameActivity extends Activity implements EgretPlayerView.StandaloneWindowOwner {
    private EgretPlayerView player;
    private boolean reopening;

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

            @Override public void onError(String message) {
                if (loading.getVisibility() != View.GONE) {
                    loading.setText("Unable to open game / 游戏加载失败");
                }
                Toast.makeText(GameActivity.this, message, Toast.LENGTH_LONG).show();
            }
            @Override public void onClosed(){
                if(reopening&&!isFinishing()&&!isDestroyed()){reopening=false;recreate();}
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

    @Override public void requestGameReopen(){
        if(reopening||isFinishing()||isDestroyed())return;
        reopening=true;player.close();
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
