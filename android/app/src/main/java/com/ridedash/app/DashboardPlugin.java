package com.ridedash.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.KeyEvent;
import android.view.WindowManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Locale;

/**
 * Mode « tableau de bord » et kiosque : RideDash comme écran d'accueil du téléphone,
 * orientation fixe, téléphone bloqué sur l'appli (épinglage), réveil au branchement,
 * affichage par-dessus l'écran de verrouillage, luminosité, voix et volume de l'alarme.
 */
@CapacitorPlugin(name = "Dashboard")
public class DashboardPlugin extends Plugin {

    private BroadcastReceiver powerReceiver;
    private boolean wakeOnPower = false;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String ttsPending;
    private int savedVolume = -1;
    private volatile boolean keysEnabled = false;
    private SensorManager sensorManager;
    private SensorEventListener lightListener;
    private long lastLightAt = 0;

    /** Instance active, pour que MainActivity lui transmette les touches. */
    static volatile DashboardPlugin instance;

    @Override
    public void load() {
        instance = this;
        powerReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                boolean plugged = Intent.ACTION_POWER_CONNECTED.equals(intent.getAction());
                if (plugged && wakeOnPower) {
                    wakeScreen();
                    bringToFront();
                }
                JSObject data = new JSObject();
                data.put("plugged", plugged);
                notifyListeners("power", data);
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_POWER_CONNECTED);
        filter.addAction(Intent.ACTION_POWER_DISCONNECTED);
        ContextCompat.registerReceiver(getContext(), powerReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        try {
            getContext().unregisterReceiver(powerReceiver);
        } catch (Exception ignored) {
            // déjà retiré
        }
        if (tts != null) tts.shutdown();
        stopLight();
        if (instance == this) instance = null;
    }

    // ------------------------------------------------------------ Boutons physiques

    /** Active l'interception des touches (volume, télécommandes) pour piloter RideDash. */
    @PluginMethod
    public void setKeys(PluginCall call) {
        keysEnabled = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    private static String keyName(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_VOLUME_UP:
            case KeyEvent.KEYCODE_PAGE_UP:
                return "up";
            case KeyEvent.KEYCODE_VOLUME_DOWN:
            case KeyEvent.KEYCODE_PAGE_DOWN:
                return "down";
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                return "next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                return "prev";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                return "play";
            default:
                return null;
        }
    }

    /** Appelé par MainActivity : true si la touche est utilisée par RideDash (le volume ne bouge pas). */
    boolean handleKey(KeyEvent event) {
        if (!keysEnabled) return false;
        String key = keyName(event.getKeyCode());
        if (key == null) return false;
        int action = event.getAction();
        if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            JSObject data = new JSObject();
            data.put("key", key);
            data.put("action", "down");
            notifyListeners("key", data);
        } else if (action == KeyEvent.ACTION_UP) {
            JSObject data = new JSObject();
            data.put("key", key);
            data.put("action", "up");
            notifyListeners("key", data);
        }
        return true;
    }

    // ------------------------------------------------------------ Capteur de lumière

    /** Lumière ambiante (lux), pour le thème automatique et le mode plein soleil. */
    @PluginMethod
    public void light(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        if (!on) {
            stopLight();
            call.resolve();
            return;
        }
        if (sensorManager == null) sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        Sensor sensor = sensorManager == null ? null : sensorManager.getDefaultSensor(Sensor.TYPE_LIGHT);
        JSObject ret = new JSObject();
        ret.put("available", sensor != null);
        if (sensor != null && lightListener == null) {
            lightListener = new SensorEventListener() {
                @Override
                public void onSensorChanged(SensorEvent e) {
                    long now = System.currentTimeMillis();
                    if (now - lastLightAt < 700) return;
                    lastLightAt = now;
                    JSObject data = new JSObject();
                    data.put("lux", e.values[0]);
                    notifyListeners("light", data);
                }

                @Override
                public void onAccuracyChanged(Sensor s, int accuracy) { }
            };
            sensorManager.registerListener(lightListener, sensor, SensorManager.SENSOR_DELAY_NORMAL);
        }
        call.resolve(ret);
    }

    private void stopLight() {
        if (sensorManager != null && lightListener != null) sensorManager.unregisterListener(lightListener);
        lightListener = null;
    }

    private Intent homeIntent() {
        Intent intent = new Intent(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_HOME);
        return intent;
    }

    // ------------------------------------------------------------ Module Magisk « RideDash Système »

    /**
     * Dossier d'échange avec le module : l'appli crée les fichiers (ils lui appartiennent),
     * le module (root) lit « config » et remplit « etat.json » et « rapport.txt ».
     */
    private File systemeDir() throws Exception {
        File dir = new File(getContext().getFilesDir(), "systeme");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("dossier systeme");
        for (String name : new String[] { "etat.json", "rapport.txt", "config" }) {
            File f = new File(dir, name);
            if (!f.exists()) f.createNewFile();
        }
        return dir;
    }

    private static String readText(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) > 0 && buf.size() < 512 * 1024) buf.write(chunk, 0, n);
            return new String(buf.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }

    /** État envoyé par le module (vide s'il n'est pas installé). */
    @PluginMethod
    public void systeme(PluginCall call) {
        try {
            File dir = systemeDir();
            JSObject ret = new JSObject();
            ret.put("etat", readText(new File(dir, "etat.json")));
            ret.put("rapport", readText(new File(dir, "rapport.txt")));
            ret.put("config", readText(new File(dir, "config")));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    /** Réglages du module (texte « clé=valeur »), lus par son gardien toutes les 30 s. */
    @PluginMethod
    public void systemeConfig(PluginCall call) {
        try {
            File f = new File(systemeDir(), "config");
            try (FileOutputStream out = new FileOutputStream(f, false)) {
                out.write(call.getString("config", "").getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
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

    // ------------------------------------------------------------ Kiosque

    /** Réveil au branchement et affichage par-dessus l'écran de verrouillage. */
    @PluginMethod
    public void setKiosk(PluginCall call) {
        boolean show = Boolean.TRUE.equals(call.getBoolean("showWhenLocked", false));
        wakeOnPower = Boolean.TRUE.equals(call.getBoolean("wakeOnPower", false));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 27) {
                activity.setShowWhenLocked(show);
                activity.setTurnScreenOn(wakeOnPower);
            } else {
                int flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
                if (show) activity.getWindow().addFlags(flags);
                else activity.getWindow().clearFlags(flags);
            }
        });
        call.resolve();
    }

    /** État du kiosque : téléphone bloqué sur l'appli, en charge, niveau de batterie du téléphone. */
    @PluginMethod
    public void kioskStatus(PluginCall call) {
        Intent battery = getContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int plugged = battery == null ? 0 : battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
        int level = battery == null ? -1 : battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = battery == null ? 100 : battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        JSObject ret = new JSObject();
        ret.put("lockTask", isLockTask());
        ret.put("plugged", plugged != 0);
        ret.put("battery", level < 0 || scale <= 0 ? null : Math.round(level * 100f / scale));
        call.resolve(ret);
    }

    /** Bloque (épinglage d'Android) ou libère le téléphone sur RideDash. */
    @PluginMethod
    public void lockTask(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                if (on) activity.startLockTask();
                else activity.stopLockTask();
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
            // L'épinglage peut prendre un instant (confirmation d'Android)
            activity.getWindow().getDecorView().postDelayed(() -> {
                JSObject ret = new JSObject();
                ret.put("active", isLockTask());
                call.resolve(ret);
            }, 600);
        });
    }

    /** Luminosité de l'écran pour RideDash : 1 à 100 %, ou -1 pour le réglage d'Android. */
    @PluginMethod
    public void setBrightness(PluginCall call) {
        double level = call.getDouble("level", -1.0);
        float value = level < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : (float) Math.max(0.01, Math.min(1.0, level / 100.0));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            WindowManager.LayoutParams lp = activity.getWindow().getAttributes();
            lp.screenBrightness = value;
            activity.getWindow().setAttributes(lp);
        });
        call.resolve();
    }

    /** Allume l'écran (alarme). */
    @PluginMethod
    public void wake(PluginCall call) {
        wakeScreen();
        call.resolve();
    }

    /** Volume média au maximum pendant l'alarme, puis volume d'avant. */
    @PluginMethod
    public void alarmVolume(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        try {
            if (on) {
                if (savedVolume < 0) savedVolume = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                am.setStreamVolume(AudioManager.STREAM_MUSIC, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0);
            } else if (savedVolume >= 0) {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, savedVolume, 0);
                savedVolume = -1;
            }
        } catch (Exception ignored) {
            // mode Ne pas déranger : volume non modifiable
        }
        call.resolve();
    }

    /** Annonce vocale (synthèse vocale d'Android, en français). */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        boolean flush = Boolean.TRUE.equals(call.getBoolean("flush", false));
        if (text == null || text.isEmpty()) {
            call.resolve();
            return;
        }
        if (tts == null) {
            ttsPending = text;
            tts = new TextToSpeech(getContext(), status -> {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (ttsReady) {
                    tts.setLanguage(Locale.FRANCE);
                    if (ttsPending != null) tts.speak(ttsPending, TextToSpeech.QUEUE_ADD, null, "ridedash");
                }
                ttsPending = null;
            });
        } else if (ttsReady) {
            tts.speak(text, flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "ridedash");
        }
        call.resolve();
    }

    private boolean isLockTask() {
        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        return am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    @SuppressWarnings("deprecation")
    private void wakeScreen() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        PowerManager.WakeLock wl = pm.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
            "RideDash:reveil");
        wl.acquire(5000);
    }

    private void bringToFront() {
        try {
            Intent intent = new Intent(getContext(), MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            // démarrage en arrière-plan refusé par Android : l'écran s'allume quand même
        }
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
