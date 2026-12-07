package com.ridedash.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Module natif propre à RideDash (mode tableau de bord)
        registerPlugin(DashboardPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
