package com.cardmajlis.app;

import android.graphics.Color;
import android.content.pm.ActivityInfo;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(InAppReviewPlugin.class);
        super.onCreate(savedInstanceState);
        // Stage 51.9: the app is always dark (Midnight navy behind the bars), so the system
        // bars keep LIGHT icons whatever the phone's light/dark setting. Insets unchanged.
        // Stage 52.1: phones stay portrait; tablets (smallest width >= 600dp) follow the sensor.
        if (getResources().getConfiguration().smallestScreenWidthDp < 600) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );
    }
}
