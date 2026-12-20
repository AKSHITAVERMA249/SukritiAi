package com.smriti.elder;
import android.content.Context;
import java.io.*;
import java.util.zip.*;
import org.vosk.Model;

final class HindiModel {
    static synchronized Model load(Context ctx) throws IOException {
        File dir=new File(ctx.getNoBackupFilesDir(),"vosk-model-small-hi-0.22");
        File ready=new File(dir,".ready");
        if(!ready.exists()){
            try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(ctx.getAssets().open("hi.zip")))){
                byte[] block=new byte[65536];
                for(ZipEntry entry;(entry=zip.getNextEntry())!=null;){
                    if(entry.isDirectory()) continue;
                    File file=new File(ctx.getNoBackupFilesDir(),entry.getName());
                    if(!file.getCanonicalPath().startsWith(dir.getCanonicalPath()+"/")) throw new IOException();
                    file.getParentFile().mkdirs();
                    try(FileOutputStream out=new FileOutputStream(file)){
                        for(int n;(n=zip.read(block))!=-1;) out.write(block,0,n);
                    }
                }
            }
            ready.createNewFile();
        }
        return new Model(dir.getAbsolutePath());
    }
}
