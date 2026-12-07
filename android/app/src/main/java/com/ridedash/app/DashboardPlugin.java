package com.ridedash.app;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

/**
 * Mode « tableau de bord » : RideDash comme écran d'accueil du téléphone,
 * orientation fixe, accès au lanceur habituel et aux réglages Android.
 */
@CapacitorPlugin(name = "Dashboard")
public class DashboardPlugin extends Plugin {

    private Intent homeIntent() {
        Intent intent = new Intent(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_HOME);
        return intent;
    }

    /** RideDash est-il l'écran d'accueil par défaut ? */
    @PluginMethod
    public void status(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        ResolveInfo info = pm.resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
        boolean isHome = info != null && info.activityInfo != null
            && getContext().getPackageName().equals(info.activityInfo.packageName);
        JSObject ret = new JSObject();
        ret.put("isDefaultHome", isHome);
        ret.put("otherLauncher", findOtherLauncher() != null);
        call.resolve(ret);
    }

    /** Ouvre le choix de l'écran d'accueil (Réglages Android). */
    @PluginMethod
    public void openHomeSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_HOME_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception e) {
            Intent intent = new Intent(Settings.ACTION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    /** Ouvre les Réglages Android. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Ouvre le lanceur d'applications habituel (celui d'avant RideDash). */
    @PluginMethod
    public void openOtherLauncher(PluginCall call) {
        ComponentName other = findOtherLauncher();
        if (other == null) {
            call.reject("Aucun autre écran d'accueil installé");
            return;
        }
        Intent intent = homeIntent();
        intent.setComponent(other);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Orientation de l'écran : "auto", "portrait" ou "landscape". */
    @PluginMethod
    public void setOrientation(PluginCall call) {
        String value = call.getString("orientation", "auto");
        int orientation;
        if ("portrait".equals(value)) orientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
        else if ("landscape".equals(value)) orientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        else orientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        getActivity().runOnUiThread(() -> getActivity().setRequestedOrientation(orientation));
        call.resolve();
    }

    private ComponentName findOtherLauncher() {
        PackageManager pm = getContext().getPackageManager();
        List<ResolveInfo> list = pm.queryIntentActivities(homeIntent(), 0);
        String self = getContext().getPackageName();
        for (ResolveInfo info : list) {
            if (info.activityInfo == null) continue;
            String pkg = info.activityInfo.packageName;
            // Ignore RideDash et l'écran « Paramètres de secours » d'Android
            if (self.equals(pkg) || "com.android.settings".equals(pkg)) continue;
            return new ComponentName(pkg, info.activityInfo.name);
        }
        return null;
    }
}
