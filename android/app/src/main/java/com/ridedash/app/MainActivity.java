package com.ridedash.app;

import android.os.Bundle;
import android.view.KeyEvent;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Module natif propre à RideDash (mode tableau de bord)
        registerPlugin(DashboardPlugin.class);
        super.onCreate(savedInstanceState);
    }

    /** Touches volume et télécommandes Bluetooth : transmises à RideDash quand l'option est active. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        DashboardPlugin plugin = DashboardPlugin.instance;
        if (plugin != null && plugin.handleKey(event)) return true;
        return super.dispatchKeyEvent(event);
    }
}
