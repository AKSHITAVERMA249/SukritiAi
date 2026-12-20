package com.smriti.elder;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.audiofx.AcousticEchoCanceler;
import android.net.Uri;
import android.os.*;
import android.util.Base64;
import java.io.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.*;
import org.vosk.Model;
import org.vosk.Recognizer;

public final class HandsFree extends Service {
    static volatile HandsFree live;
    static volatile String status="off";
    static volatile boolean medicine;
    static void alarm(){ HandsFree s=live; if(s!=null) s.interruptTurn(); }
    static final String STOP="com.smriti.elder.STOP";
    private final VoiceApi api=new VoiceApi(this);
    private final String id=UUID.randomUUID().toString();
    private volatile boolean stopped,manual;
    private volatile String requested="",confirmed="";
    private volatile long requestedAt;
    static void requestReport(String dose){
        HandsFree service=live;
        if(service==null) return;
        service.requestedAt=SystemClock.elapsedRealtime();
        service.requested=dose;
    }
    static String takeReport(){
        HandsFree service=live;
        if(service==null) return "";
        String dose=service.confirmed;
        service.confirmed="";
        return dose;
    }
    private volatile int generation;
    private Thread worker;
    private AudioRecord mic;
    private PowerManager.WakeLock lock;
    private int turn;
    private Recognizer keyword;
    private volatile boolean aecActive;
    private final ArrayDeque<String> history=new ArrayDeque<>();
    private final short[] frame=new short[800];
    private final AudioAttributes speech=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();

    @Override public IBinder onBind(Intent i){return null;}
    static void pauseForMedicine(boolean pause){
        medicine=pause;
        HandsFree s=live;
        if(pause && s!=null){s.requested="";s.interruptTurn();}
    }
    private void interruptTurn(){
        generation++;
        manual=false;
        new Thread(api::cancel).start();
    }
    private boolean paused(){
        return medicine || Alarms.prefs(this).getLong("until",0)>System.currentTimeMillis()
            && Alarms.prefs(this).contains("ringing");
    }
    private void check() throws InterruptedException {
        if(stopped || generation!=turn || paused()) throw new InterruptedException();
    }
    private Notification notification(String text){
        PendingIntent off=PendingIntent.getService(this,8,new Intent(this,HandsFree.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open=PendingIntent.getActivity(this,9,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,"handsfree").setSmallIcon(android.R.drawable.ic_btn_speak_now)
          .setContentTitle("Sukriti AI • Hands-free").setContentText(text).setOngoing(true)
          .setOnlyAlertOnce(true).setContentIntent(open)
          .addAction(new Notification.Action.Builder(null,"बंद करें / Stop",off).build()).build();
    }
    private void state(String text){
        if(stopped || live!=this) return;
        if(text.equals(status)) return;
        status=text;
        getSystemService(NotificationManager.class).notify(61,notification(text));
    }
    private void emergencyNotice(){
        if(Build.VERSION.SDK_INT>=26) getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("emergency","Emergency help",NotificationManager.IMPORTANCE_HIGH));
        Intent dial=new Intent(Intent.ACTION_DIAL,Uri.parse("tel:112")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent call=PendingIntent.getActivity(this,112,dial,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification note=new Notification.Builder(this,"emergency")
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("आपात मदद चाहिए")
            .setContentText("112 डायल करने के लिए यहाँ दबाएँ")
            .setCategory(Notification.CATEGORY_ALARM).setPriority(Notification.PRIORITY_MAX)
            .setAutoCancel(true).addAction(new Notification.Action.Builder(null,"112 डायल करें",call).build()).build();
        getSystemService(NotificationManager.class).notify(62,note);
    }
    @Override public int onStartCommand(Intent i,int flags,int startId){
        if(i==null || STOP.equals(i.getAction())) {
            stopped=true; interruptTurn(); stopSelf(); return START_NOT_STICKY;
        }
        if(worker!=null) return START_NOT_STICKY;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("handsfree","Hands-free microphone",NotificationManager.IMPORTANCE_LOW));
        status="तैयार हो रही हूँ…";
        startForeground(61,notification(status));
        live=this;
        lock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Sukriti:Speech");
        lock.acquire();
        worker=new Thread(this::loop,"SukritiSpeech");
        worker.start();
        return START_NOT_STICKY;
    }
    @Override public void onDestroy(){
        stopped=true;
        interruptTurn();
        if(live==this){live=null;status="off";}
        if(worker!=null) worker.interrupt();
        if(lock!=null && lock.isHeld()) lock.release();
        super.onDestroy();
    }
    static void talk(){
        HandsFree s=live;
        if(s!=null){s.generation++;s.manual=true;}
    }
    private void loop(){
        AcousticEchoCanceler aec=null;
        try(Model model=HindiModel.load(this);
            Recognizer wake=new Recognizer(model,16000,"[\"सुकृति बेटा\",\"सु कृति बेटा\",\"बेटा\",\"[unk]\"]")){
            keyword=wake;
            int buffer=Math.max(16000,AudioRecord.getMinBufferSize(16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT));
            mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION,16000,
                AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,buffer);
            if(AcousticEchoCanceler.isAvailable()){
                aec=AcousticEchoCanceler.create(mic.getAudioSessionId());
                if(aec!=null){
                    aec.setEnabled(true);
                    aecActive=aec.getEnabled();
                }
            }
            while(!stopped){
                turn=generation;
                if(paused()){
                    stopMic();
                    state("दवाई की जाँच • माइक रुका है");
                    Thread.sleep(200);continue;
                }
                try{
                    String dose=requested;
                    requested="";
                    if(!dose.isEmpty() && SystemClock.elapsedRealtime()-requestedAt<8000){
                        history.clear();
                        checkReport(model,dose);
                        continue;
                    }
                    startMic();
                    keyword.reset();
                    state("तैयार हूँ • सुकृति बेटा बोलिए");
                    while(!manual && requested.isEmpty()){
                        int n=read();
                        if(heardWake(n)) break;
                    }
                    if(!requested.isEmpty()) continue;
                    boolean wasManual=manual;
                    manual=false;
                    check();
                    if(!wasManual){
                        history.clear();
                        play(R.raw.hello,null,false);
                    }
                    converse();
                }catch(InterruptedException ignored){
                    if(stopped) break;
                }catch(Exception ex){
                    if(!stopped && !paused() && generation==turn){
                        state("आवाज़ की सेवा उपलब्ध नहीं है");
                        try{play(R.raw.offline,null);}catch(Exception ignored){}
                        Thread.sleep(900);
                    }
                }finally{stopMic();}
            }
        }catch(Exception | LinkageError error){
            if(!stopped) {
                getSharedPreferences("voice",0).edit().putBoolean("failed",true).apply();
                stopSelf();
            }
        }finally{
            if(aec!=null) aec.release();
            if(mic!=null) mic.release();
        }
    }
    private void startMic(){
        if(mic.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING) mic.startRecording();
        if(mic.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException();
    }
    private void stopMic(){
        if(mic!=null && mic.getRecordingState()==AudioRecord.RECORDSTATE_RECORDING) mic.stop();
    }
    private int read() throws Exception {
        check();
        int n=mic.read(frame,0,frame.length);
        if(n<=0) throw new IOException();
        return n;
    }
    private boolean heardWake(int n) throws Exception {
        boolean end=keyword.acceptWaveForm(frame,n);
        String words=new JSONObject(end?keyword.getResult():keyword.getPartialResult())
            .optString(end?"text":"partial").replace(" ","");
        return words.endsWith("सुकृतिबेटा");
    }
    private byte[] listen() throws Exception {
        state("सुन रही हूँ • बोलिए");
        startMic();
        ByteArrayOutputStream pcm=new ByteArrayOutputStream();
        int voiced=0,quiet=0;
        double floor=80;
        try{
            for(int count=0;count<500;count++){
                int n=read();
                double power=0;
                for(int j=0;j<n;j++){
                    power+=(double)frame[j]*frame[j];
                    pcm.write(frame[j]&255);pcm.write(frame[j]>>8);
                }
                double rms=Math.sqrt(power/n);
                double threshold=Math.max(150,Math.min(floor,350)*2.2);
                if(rms>threshold){voiced++;quiet=0;}
                else {quiet++; if(voiced<3) floor=.95*floor+.05*rms;}
                if(voiced>=4 && quiet>=20) break;
                if(voiced<3 && count>=299) return null;
                if(voiced==0 && count%10==9){
                    byte[] tail=pcm.toByteArray();pcm.reset();
                    pcm.write(tail,Math.max(0,tail.length-16000),Math.min(tail.length,16000));
                }
            }
        }finally{
            stopMic();
        }
        return voiced<3?null:pcm.toByteArray();
    }
    private void checkReport(Model model,String dose) throws Exception {
        play(R.raw.confirm,null);
        byte[] pcm=listen();
        if(pcm==null) return;
        check();
        try(Recognizer report=new Recognizer(model,16000)){
            report.setWords(true);
            report.acceptWaveForm(pcm,pcm.length);
            JSONObject result=new JSONObject(report.getFinalResult());
            String text=result.optString("text").toLowerCase(Locale.ROOT)
                .replaceAll("[।!,.?]","").trim();
            if(!text.matches("(मैंने (दवाई|दवा) ले ली है|हाँ मैंने (दवाई|दवा) ले ली है|हां मैंने (दवाई|दवा) ले ली है|maine (dawai|dava|dawa) le li hai|haan maine (dawai|dava|dawa) le li hai)")) return;
            JSONArray words=result.getJSONArray("result");
            if(words.length()<5 || words.length()>7) return;
            for(int i=0;i<words.length();i++)
                if(words.getJSONObject(i).optDouble("conf",0)<.70) return;
            check();
            confirmed=dose;
        }
    }
    private void converse() throws Exception {
        boolean asked=false,usedRecall=false;
        while(!stopped){
            byte[] pcm=listen();
            check();
            String text="";
            if(pcm!=null){
                state("आपकी बात समझ रही हूँ…");
                text=api.transcribe(pcm);
                check();
            }
            if(text.isEmpty()){
                if(asked) return;
                asked=true;play(pcm==null?R.raw.again:R.raw.silence,null);continue;
            }
            asked=false;
            String words=text.toLowerCase(Locale.ROOT).replaceAll("[।!,.?]","").trim();
            if(words.matches("(बस बेटा|बस सुकृति|बाद में बात करते हैं|गुड नाइट|good night|stop|बस करो|बंद करो)")){
                play(R.raw.bye,null);return;
            }
            boolean unlocked=PrivateMemory.open(this);
            if(!unlocked && usedRecall) history.clear();
            usedRecall=unlocked;
            JSONArray guardians;
            try { guardians=new JSONArray(PrivateMemory.read(this,"emergency_contacts")); }
            catch(Exception ignored) { guardians=new JSONArray(); }
            JSONObject result=api.post("orchestrate",new JSONObject().put("elder_id",id)
                .put("trigger","elder_utterance").put("text",text).put("include_tts",true)
                .put("guardian_contacts",guardians)
                .put("routine_now",new JSONObject().put("recent_dialogue",new JSONArray(history))));
            check();
            if(unlocked && !PrivateMemory.open(this)) return;
            String reply=result.optString("reply_text","").trim();
            if(reply.isEmpty()){
                reply="जी, मैं सुन रही हूँ। इस बारे में और क्या बात करना चाहते हैं?";
            }
            JSONObject safety=result.optJSONObject("safety_verdict");
            String level=safety==null?"":safety.optString("severity");
            if(result.optBoolean("interrupted_by_safety") && ("S4".equals(level)||"S3".equals(level))){
                getSharedPreferences("voice",0).edit().putString("alert",level).apply();
                if("S4".equals(level)) emergencyNotice();
            }
            history.add("Elder: "+text);
            history.add("Sukriti: "+reply);
            while(history.size()>10) history.remove();
            String audioB64="";
            String mimeType="audio/mpeg";
            JSONObject routineNow=result.optJSONObject("routine_now");
            JSONObject inlineTts=routineNow==null?null:routineNow.optJSONObject("tts");
            if(inlineTts!=null){
                audioB64=inlineTts.optString("audio_base64","");
                mimeType=inlineTts.optString("mime_type","audio/mpeg");
            }
            if(audioB64.isEmpty()){
                state("जवाब तैयार है…");
                JSONObject tts=api.post("tts",new JSONObject().put("text",reply));
                check();
                if(unlocked && !PrivateMemory.open(this)) return;
                audioB64=tts.optString("audio_base64","");
                mimeType=tts.optString("mime_type","audio/mpeg");
            }
            if(audioB64.isEmpty()) throw new IOException("Empty TTS audio");
            play(0,Base64.decode(audioB64,Base64.DEFAULT),true,mimeType);
        }
    }
    private void play(int resource,byte[] audio) throws Exception {
        play(resource,audio,false,"audio/wav");
    }
    private void play(int resource,byte[] audio,boolean allowBargeIn) throws Exception {
        play(resource,audio,allowBargeIn,"audio/wav");
    }
    private void play(int resource,byte[] audio,boolean allowBargeIn,String mimeType) throws Exception {
        check();
        state(allowBargeIn && aecActive
            ?"बोल रही हूँ • रोकने के लिए सुकृति बेटा कहें"
            :"जवाब सुना रही हूँ…");
        MediaPlayer p=new MediaPlayer();
        File temp=null;
        boolean listeningForWake=false;
        try{
            p.setAudioAttributes(speech);
            final AtomicBoolean finished=new AtomicBoolean(false);
            p.setOnCompletionListener(mp->finished.set(true));
            p.setOnErrorListener((mp,what,extra)->{finished.set(true);return true;});
            if(audio==null){
                try(android.content.res.AssetFileDescriptor fd=getResources().openRawResourceFd(resource)){
                    p.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength());
                }
            }else{
                String ext=(mimeType!=null && (mimeType.contains("mpeg") || mimeType.contains("mp3")))?".mp3":".wav";
                temp=File.createTempFile("sukriti-tts-",ext,getCacheDir());
                try(FileOutputStream out=new FileOutputStream(temp)){
                    out.write(audio);
                }
                p.setDataSource(temp.getAbsolutePath());
            }
            p.prepare();check();
            int duration=p.getDuration();
            long deadline=SystemClock.elapsedRealtime()+Math.max(4000,duration>0?duration+2500L:30000L);
            if(allowBargeIn && aecActive){
                try{
                    startMic();
                    keyword.reset();
                    listeningForWake=true;
                }catch(Exception ignored){
                    stopMic();
                }
            }
            p.start();
            while(!finished.get() && SystemClock.elapsedRealtime()<deadline){
                check();
                if(listeningForWake){
                    try{
                        int n=mic.read(frame,0,frame.length);
                        if(n>0 && heardWake(n)) break;
                    }catch(Exception ignored){
                        listeningForWake=false;
                        stopMic();
                    }
                }else{
                    Thread.sleep(60);
                }
            }
            if(!finished.get() && p.isPlaying()) p.stop();
        }finally{
            p.release();
            if(listeningForWake) stopMic();
            if(temp!=null && temp.exists()) temp.delete();
        }
        Thread.sleep(80);
    }
}
