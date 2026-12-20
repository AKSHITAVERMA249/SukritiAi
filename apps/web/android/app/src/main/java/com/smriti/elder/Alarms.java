package com.smriti.elder;

import android.app.*;
import android.content.*;
import android.os.Build;
import java.time.*;
import java.util.*;

public class Alarms extends BroadcastReceiver {
    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("alarms", Context.MODE_PRIVATE);
    }
    static boolean ready(Context c) {
        AlarmManager manager = c.getSystemService(AlarmManager.class);
        return (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms())
            && c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }
    static PendingIntent operation(Context c, String key) {
        Intent intent = new Intent(c, Alarms.class).setAction(key);
        return PendingIntent.getBroadcast(c, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }
    static void schedule(Context c, String key, long when) {
        if (!ready(c)) return;
        AlarmManager alarm = c.getSystemService(AlarmManager.class);
        PendingIntent show = PendingIntent.getActivity(c, 0,
            new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        alarm.setAlarmClock(new AlarmManager.AlarmClockInfo(when, show), operation(c,key));
    }
    static void daily(Context c, String key) {
        ZonedDateTime now = ZonedDateTime.now(ZoneId.of("Asia/Kolkata"));
        ZonedDateTime next = now.with(LocalTime.parse(key.substring(4)));
        if (!next.isAfter(now)) next = next.plusDays(1);
        schedule(c, key, next.toInstant().toEpochMilli());
    }
    static void restore(Context c) {
        for (String key : prefs(c).getAll().keySet()) {
            if (key.startsWith("day:")) daily(c,key);
        }
        long test = prefs(c).getLong("testTime",0);
        if (test > System.currentTimeMillis()) schedule(c,"test",test);
    }
    @Override public void onReceive(Context c, Intent intent) {
        String key = intent.getAction();
        if (key == null) return;
        if (!key.equals("test") && !key.startsWith("day:")) {
            restore(c);
            return;
        }
        if (!prefs(c).contains(key)) return;
        String label = prefs(c).getString(key,"");
        if (key.startsWith("day:")) daily(c,key);
        else prefs(c).edit().remove("test").remove("testTime").apply();
        c.startForegroundService(new Intent(c,Ringer.class).putExtra("label",label));
    }
}
