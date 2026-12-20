package com.smriti.elder;

import android.app.*;
import android.content.*;
import android.media.*;
import android.os.*;
import java.util.UUID;

public class Ringer extends Service {
    private MediaPlayer player;
    private final Handler handler = new Handler(Looper.getMainLooper());
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        String token = UUID.randomUUID().toString();
        Alarms.prefs(this).edit().putString("ringing",token)
            .putString("current",intent.getStringExtra("label"))
            .putLong("until", System.currentTimeMillis()+1800000).apply();
        HandsFree.alarm();
        NotificationChannel channel = new NotificationChannel("medicine","Medicine alarms",NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(null,null);
        channel.enableVibration(true);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        Intent ok = new Intent(this,MainActivity.class).setAction(token);
        PendingIntent tap = PendingIntent.getActivity(this,1,ok,PendingIntent.FLAG_IMMUTABLE);
        Notification note = new Notification.Builder(this,"medicine")
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("अम्मा, दवाई का समय हो गया है")
            .setContentText("बोलें: “हाँ, मैं दवाई ले रही हूँ” या OK दबाएँ")
            .setContentIntent(tap).setCategory(Notification.CATEGORY_ALARM)
            .addAction(new Notification.Action.Builder(null,"ठीक है / OK",tap).build())
            .setOngoing(true).build();
        startForeground(41,note);
        if (player != null) player.release();
        AudioAttributes attr = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        player = MediaPlayer.create(this,R.raw.dawai,attr,AudioManager.AUDIO_SESSION_ID_GENERATE);
        if (player != null) {
            player.setWakeMode(this,PowerManager.PARTIAL_WAKE_LOCK);
            player.setLooping(true);
            player.start();
        }
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(() -> stopSelf(),1800000);
        sendBroadcast(new Intent("com.smriti.elder.RING").setPackage(getPackageName()));
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (player != null) player.release();
        Alarms.prefs(this).edit().remove("ringing").remove("current").apply();
        super.onDestroy();
    }
}
