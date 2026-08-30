package com.shashidev.deeply;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Keeps a counselling session alive while the phone is locked or the app is in the
 * background.
 *
 * Android suspends an ordinary app once the screen goes off: timers stop, the socket
 * is dropped and the microphone is taken away. A foreground service is the only way
 * to stay running, and it has to declare what it is doing, so this one declares both
 * playback and microphone. The notification is not decoration; the system requires
 * one, and it doubles as the way back into the conversation.
 *
 * A partial wake lock keeps the CPU up with the screen dark, which is the whole point:
 * the client can lock the phone, put it in their pocket and keep talking.
 */
public class SessionService extends Service {
  private static final String CHANNEL = "session";
  private static final int ID = 4102;
  private PowerManager.WakeLock wakeLock;

  @Override
  public void onCreate() {
    super.onCreate();
    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Session in progress", NotificationManager.IMPORTANCE_LOW);
      ch.setDescription("Shown while you are in a session, so it keeps running with the screen off.");
      ch.setShowBadge(false);
      ch.setSound(null, null);
      nm.createNotificationChannel(ch);
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    Intent open = new Intent(this, MainActivity.class);
    open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent tap = PendingIntent.getActivity(
        this, 0, open,
        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0));

    Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ? new Notification.Builder(this, CHANNEL)
        : new Notification.Builder(this);

    Notification n = b
        .setContentTitle("Session in progress")
        .setContentText("Dr. Elena is still with you. Tap to return.")
        .setSmallIcon(android.R.drawable.ic_btn_speak_now)
        .setContentIntent(tap)
        .setOngoing(true)
        .build();

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(ID, n,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
    } else {
      startForeground(ID, n);
    }

    if (wakeLock == null) {
      PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deeply:session");
      wakeLock.setReferenceCounted(false);
    }
    if (!wakeLock.isHeld()) wakeLock.acquire(4 * 60 * 60 * 1000L); // a long session, with a hard ceiling

    // if the system kills us for memory, come back: the session is still open
    return START_STICKY;
  }

  @Override
  public void onDestroy() {
    if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    wakeLock = null;
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
