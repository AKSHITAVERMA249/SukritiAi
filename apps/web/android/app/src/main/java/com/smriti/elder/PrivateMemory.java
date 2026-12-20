package com.smriti.elder;

import android.app.KeyguardManager;
import android.content.Context;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Device bearer and pending event queue, sealed with a non-exportable key. */
final class PrivateMemory {
    private static final String ALIAS="sukriti.memory.v1";
    private static volatile long until;
    static void close(){until=0;}
    static void unlock(){until=SystemClock.elapsedRealtime()+300000;}
    static boolean open(Context c){
        if(c.getSystemService(KeyguardManager.class).isDeviceLocked()) close();
        return SystemClock.elapsedRealtime()<until;
    }
    private static SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS,null);
        KeyGenerator g=KeyGenerator.getInstance("AES","AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    static synchronized boolean write(Context c,String name,String data){
        try{
            android.content.SharedPreferences.Editor edit=c.getSharedPreferences(ALIAS,0).edit();
            if(data.isEmpty()) return edit.remove(name).commit();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key());
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            String value=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+
                Base64.encodeToString(cipher.doFinal(data.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
            return edit.putString(name,value).commit();
        }catch(Exception ex){return false;}
    }
    static synchronized String read(Context c,String name){
        try{
            String value=c.getSharedPreferences(ALIAS,0).getString(name,"");
            if(value.isEmpty())return "";
            String[] pieces=value.split(":");
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(pieces[0],Base64.NO_WRAP)));
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(Base64.decode(pieces[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
        }catch(Exception ex){return "";}
    }
    static void attach(Context c,HttpURLConnection connection){
        try{
            JSONObject p=new JSONObject(read(c,"device"));
            if(!p.optBoolean("enabled"))return;
            connection.setRequestProperty("X-Memory-Consent",String.valueOf(p.getInt("consent")));
            connection.setRequestProperty("X-Memory-Token",p.getString("token"));
            connection.setRequestProperty("X-Memory-Event",UUID.randomUUID().toString());
            connection.setRequestProperty("X-Memory-Recall",open(c)?"yes":"no");
        }catch(Exception ignored){ /* Continue conversation without memory. */ }
    }
}
