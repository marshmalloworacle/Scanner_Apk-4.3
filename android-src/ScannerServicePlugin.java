package com.alphascanner.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** JS bridge: window.Capacitor.Plugins.ScannerService.{start,stop,status,requestBatteryExemption} */
@CapacitorPlugin(name = "ScannerService")
public class ScannerServicePlugin extends Plugin {
    private boolean ignoringBattery() {
        if (Build.VERSION.SDK_INT < 23) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    @PluginMethod public void start(PluginCall call) {
        try {
            Intent i = new Intent(getContext(), ScannerForegroundService.class);
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            call.resolve(state());
        } catch (Exception e) { call.reject("Could not start background service: " + e.getMessage()); }
    }

    @PluginMethod public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ScannerForegroundService.class));
        call.resolve(state());
    }

    @PluginMethod public void status(PluginCall call) { call.resolve(state()); }

    @PluginMethod public void requestBatteryExemption(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 23 && !ignoringBattery()) {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
            call.resolve(state());
        } catch (Exception e) { call.reject("Could not open battery settings: " + e.getMessage()); }
    }

    private JSObject state() {
        JSObject o = new JSObject();
        o.put("running", ScannerForegroundService.running);
        o.put("ignoringBatteryOptimizations", ignoringBattery());
        return o;
    }
}
