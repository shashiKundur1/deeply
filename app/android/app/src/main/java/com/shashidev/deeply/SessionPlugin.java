package com.shashidev.deeply;

import android.content.Intent;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web layer hold the session open while the phone is locked. */
@CapacitorPlugin(name = "SessionKeepAlive")
public class SessionPlugin extends Plugin {

  @PluginMethod
  public void start(PluginCall call) {
    Intent i = new Intent(getContext(), SessionService.class);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getContext().startForegroundService(i);
    } else {
      getContext().startService(i);
    }
    call.resolve();
  }

  @PluginMethod
  public void stop(PluginCall call) {
    getContext().stopService(new Intent(getContext(), SessionService.class));
    call.resolve();
  }
}
