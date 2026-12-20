package com.smriti.elder;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.*;
import org.json.*;

public class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private WebView web;
    private PermissionRequest pending;
    private boolean loaded;
    private boolean visible, resumeVoice;
    private String lastToken = "";
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        public void onReceive(Context context, Intent intent) { deliver(); }
    };

    private void deliver() {
        if (!visible) return;
        SharedPreferences prefs = Alarms.prefs(this);
        String token = prefs.getString("ringing","");
        if (token.isEmpty() || prefs.getLong("until",0) <= System.currentTimeMillis()) return;
        boolean tapped = token.equals(getIntent().getAction());
        if (!loaded) {
            if (tapped && web.getUrl() != null && !web.getUrl().startsWith(ORIGIN+"/elder"))
                web.loadUrl(ORIGIN+"/elder");
            return;
        }
        if (token.equals(lastToken) && !tapped) return;
        lastToken = token;
        String label = JSONObject.quote(prefs.getString("current",""));
        if (tapped) {
            setIntent(new Intent());
            stopService(new Intent(this,Ringer.class));
        }
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('nativeAlarm',{detail:{label:"
                +label+",ok:"+tapped+"}}))",null);
    }
    private void enableVoice(){
        if(!visible) return;
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=0){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},4);return;
        }
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=0){
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},4);return;
        }
        getSharedPreferences("voice",0).edit().putBoolean("failed",false).apply();
        startForegroundService(new Intent(this,HandsFree.class));
    }
    @Override protected void onActivityResult(int request,int result,Intent intent){
        super.onActivityResult(request,result,intent);
        if(request==41 && result==RESULT_OK){
            PrivateMemory.unlock();
            android.widget.Toast.makeText(this,"Private recall open for 5 minutes",android.widget.Toast.LENGTH_LONG).show();
        }
    }
    public final class Bridge {
        @JavascriptInterface public boolean setMemory(String s){
            PrivateMemory.close();
            return PrivateMemory.write(MainActivity.this,"device",s);
        }
        @JavascriptInterface public String memory(){return PrivateMemory.read(MainActivity.this,"device");}
        @JavascriptInterface public boolean memoryOpen(){return PrivateMemory.open(MainActivity.this);}
        @JavascriptInterface public String pendingMemory(){return PrivateMemory.read(MainActivity.this,"pending");}
        @JavascriptInterface public void setPendingMemory(String s){PrivateMemory.write(MainActivity.this,"pending",s);}
        @JavascriptInterface public void emergencyContacts(String json){PrivateMemory.write(MainActivity.this,"emergency_contacts",json);}
        @JavascriptInterface public void unlockMemory(){
            runOnUiThread(()->{
                if(!visible)return;
                Intent prompt=getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent("Sukriti AI","Open private recall for five minutes");
                if(prompt!=null)startActivityForResult(prompt,41);
                else android.widget.Toast.makeText(MainActivity.this,"Set a secure screen lock first",android.widget.Toast.LENGTH_LONG).show();
            });
        }
        @JavascriptInterface public void voice(boolean enabled){
            runOnUiThread(()->{
                if(!enabled){
                    stopService(new Intent(MainActivity.this,HandsFree.class));return;
                }
                if(!visible) return;
                new AlertDialog.Builder(MainActivity.this).setTitle("सुकृति बेटा • Hands-free")
                   .setMessage("फ़ोन लॉक होने पर भी माइक चालू रहेगा। सुकृति बेटा इसी फ़ोन पर सुना जाएगा। बुलाने के बाद बातचीत ऑनलाइन भेजी जाएगी। माइक रोकने के लिए नोटिफिकेशन में Stop दबाएँ।\n\nThe microphone stays on while locked. Wake detection is local. After activation, speech goes online for transcription and replies. Anyone nearby can activate it. Battery use increases.")
                   .setPositiveButton("चालू करें / Enable",(dialog,which)->enableVoice())
                   .setNegativeButton("Cancel",null).show();
            });
        }
        @JavascriptInterface public String voiceState(){
            if(HandsFree.live==null && getSharedPreferences("voice",0).getBoolean("failed",false)) return "error";
            return HandsFree.status;
        }
        @JavascriptInterface public void medicine(boolean active){ HandsFree.pauseForMedicine(active); }
        @JavascriptInterface public void requestReport(String dose){ HandsFree.requestReport(dose); }
        @JavascriptInterface public String takeReport(){ return HandsFree.takeReport(); }
        @JavascriptInterface public void talk(){ HandsFree.talk(); }
        @JavascriptInterface public String pendingAlert(){
            SharedPreferences prefs=getSharedPreferences("voice",0);
            String level=prefs.getString("alert","");
            if(!level.isEmpty()) prefs.edit().remove("alert").apply();
            return level;
        }
        @JavascriptInterface public void ready() {
            runOnUiThread(() -> { loaded=true; deliver(); });
        }
        @JavascriptInterface public void leave() {
            runOnUiThread(() -> { loaded=false; lastToken=""; });
        }
        @JavascriptInterface public boolean enabled() { return Alarms.ready(MainActivity.this); }
        @JavascriptInterface public void permissions() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=0) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},2);
                } else if (Build.VERSION.SDK_INT>=31 && !getSystemService(AlarmManager.class).canScheduleExactAlarms()) {
                    startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:"+getPackageName())));
                } else {
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));
                }
            });
        }
        @JavascriptInterface public void stop() {
            Alarms.prefs(MainActivity.this).edit().remove("ringing").apply();
            stopService(new Intent(MainActivity.this,Ringer.class));
        }
        @JavascriptInterface public boolean test(int seconds,String label) {
            if (!enabled()) return false;
            long time=System.currentTimeMillis()+1000L*Math.max(1,Math.min(300,seconds));
            Alarms.prefs(MainActivity.this).edit().putString("test",label).putLong("testTime",time).apply();
            try { Alarms.schedule(MainActivity.this,"test",time); return true; }
            catch(SecurityException e) { return false; }
        }
        @JavascriptInterface public void daily(String json) throws JSONException {
            JSONObject times = new JSONObject(json);
            SharedPreferences prefs = Alarms.prefs(MainActivity.this);
            SharedPreferences.Editor edit = prefs.edit();
            for(String key:prefs.getAll().keySet()) {
                if (key.startsWith("day:")) {
                    getSystemService(AlarmManager.class).cancel(Alarms.operation(MainActivity.this,key));
                    edit.remove(key);
                }
            }
            Iterator<String> keys=times.keys();
            while(keys.hasNext()) {
                String time=keys.next();
                if(time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
                    edit.putString("day:"+time,times.getString(time));
            }
            edit.apply();
            Alarms.restore(MainActivity.this);
        }
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        web=new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((v,insets)->{
            v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(),"SaathiAndroid");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request) {
                Uri uri=request.getUrl();
                if ("tel:112".equals(uri.toString())) startActivity(new Intent(Intent.ACTION_DIAL,uri));
                return !uri.toString().startsWith(ORIGIN+"/");
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request) {
                Uri uri=request.getUrl();
                if (!uri.toString().startsWith(ORIGIN+"/")) return null;
                String path=uri.getPath().substring(1);
                if (request.isForMainFrame()) path="index.html";
                String ext=MimeTypeMap.getFileExtensionFromUrl(path);
                String mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if ("js".equals(ext)) mime="application/javascript";
                if ("wasm".equals(ext)) mime="application/wasm";
                if (mime==null) mime="application/octet-stream";
                try {
                    return new WebResourceResponse(mime,null,getAssets().open(path));
                } catch(IOException e) {
                    return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,null);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest req) {
                if(!visible || pending!=null || !ORIGIN.equals(req.getOrigin().toString().replaceAll("/$",""))) {
                    req.deny(); return;
                }
                List<String> permissions=new ArrayList<>();
                for(String resource:req.getResources()) {
                    if(resource.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) permissions.add(Manifest.permission.CAMERA);
                    else if(resource.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) permissions.add(Manifest.permission.RECORD_AUDIO);
                    else { req.deny(); return; }
                }
                permissions.removeIf(p -> checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED);
                if(permissions.isEmpty()) req.grant(req.getResources());
                else { pending=req; requestPermissions(permissions.toArray(new String[0]),1); }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req){
                if(pending==req) pending=null;
            }
        });
        IntentFilter filter=new IntentFilter("com.smriti.elder.RING");
        if(Build.VERSION.SDK_INT>=33) registerReceiver(receiver,filter,Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(receiver,filter);
        web.loadUrl(ORIGIN+"/elder");
    }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] results) {
        if(code==4){
            if(results.length>0 && results[0]==0) {
                // Permission UI can finish before onResume.
                resumeVoice=true;
                if(visible){resumeVoice=false;enableVoice();}
            } else getSharedPreferences("voice",0).edit().putBoolean("failed",true).apply();
        }
        if(code==1 && pending!=null) {
            boolean ok=results.length>0;
            for(int result:results) ok &= result==PackageManager.PERMISSION_GRANTED;
            if(ok) pending.grant(pending.getResources()); else pending.deny();
            pending=null;
        }
        if(code==2) web.evaluateJavascript("window.dispatchEvent(new Event('focus'))",null);
    }
    @Override protected void onResume(){
        super.onResume();
        visible=true;
        if(resumeVoice){resumeVoice=false;enableVoice();}
        web.onResume();
        if (loaded) web.evaluateJavascript("window.dispatchEvent(new Event('focus'))",null);
        if (Alarms.ready(this)) Alarms.restore(this);
        deliver();
    }
    @Override protected void onPause(){
        PrivateMemory.close();
        visible=false;
        web.onPause();
        super.onPause();
    }
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        deliver();
    }
    @Override protected void onDestroy(){
        HandsFree.pauseForMedicine(false);
        unregisterReceiver(receiver);
        web.destroy();
        super.onDestroy();
    }
    @Override public void onBackPressed(){
        if(web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
