package com.smriti.elder;

import android.util.Base64;
import java.net.*;
import java.io.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

final class VoiceApi {
    private final android.content.Context context;
    VoiceApi(android.content.Context context){this.context=context;}
    private volatile HttpURLConnection active;
    void cancel() {
        HttpURLConnection connection=active;
        if (connection!=null) connection.disconnect();
    }
    JSONObject post(String route,JSONObject data) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL("https://sukritiai.vercel.app/api/"+route).openConnection();
        active=c;
        try {
            c.setConnectTimeout(7000);
            c.setReadTimeout(24000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            if(route.equals("orchestrate")) PrivateMemory.attach(context,c);
            c.setRequestProperty("Content-Type","application/json");
            c.setRequestProperty("Accept","application/json");
            try(OutputStream out=c.getOutputStream()){out.write(data.put("locale","hi").toString().getBytes(StandardCharsets.UTF_8));}
            if(c.getResponseCode()!=200) throw new IOException("Voice service unavailable");
            try(BufferedReader in=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))){
                StringBuilder body=new StringBuilder();
                for(String line;(line=in.readLine())!=null;) body.append(line);
                return new JSONObject(body.toString());
            }
        } finally {active=null;c.disconnect();}
    }
    String transcribe(byte[] pcm) throws Exception {
        ByteBuffer wav=ByteBuffer.allocate(44+pcm.length).order(ByteOrder.LITTLE_ENDIAN);
        wav.putInt(0x46464952).putInt(36+pcm.length).putInt(0x45564157).putInt(0x20746d66)
           .putInt(16).putShort((short)1).putShort((short)1).putInt(16000).putInt(32000)
           .putShort((short)2).putShort((short)16).putInt(0x61746164).putInt(pcm.length).put(pcm);
        JSONObject result=post("stt",new JSONObject().put("mime_type","audio/wav")
            .put("audio_base64",Base64.encodeToString(wav.array(),Base64.NO_WRAP)));
        if("mock".equals(result.optString("provider"))) throw new IOException("STT unavailable");
        return result.optString("transcript","").trim();
    }
}
