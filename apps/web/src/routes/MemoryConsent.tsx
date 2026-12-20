import {useEffect,useState} from "react";
import {android} from "../lib/android";
import {device,paired,setPair,syncEvents,type Pair} from "../lib/memory";
import {forgetFace} from "../lib/faceCheck";
import {syncDaily} from "../lib/android";

export function MemoryConsent(){
  const [pair,update]=useState(paired);
  const [code,setCode]=useState("");
  const [share,setShare]=useState(pair?.sharing??false);
  const [raw,setRaw]=useState(pair?.raw??false);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const changed=()=>update(paired());
    window.addEventListener("memorychange",changed);
    void syncEvents();
    return ()=>window.removeEventListener("memorychange",changed);
  },[]);
  async function save(op:"pair"|"unpair"|"consent",enabled=true){
    setBusy(true);setNotice("");
    try{
      const result=await device(op,pair?.token??code.trim().toLowerCase(),{recall:enabled,share,raw});
      const next:Pair|null=op==="unpair" ? null : op==="pair" ?
        {name:result.name,id:result.id,token:result.token,consent:result.consent,enabled:false,sharing:false,raw:false}
        : {...pair!,...result};
      if(op!=="consent"){
        android?.voice(false);
        await forgetFace().catch(()=>{});
        setCode("");
      }
      setPair(next);
      if(op==="pair"){
        const profile=result.profile;
        const medicines=(profile?.medicines??[]).map((m:{name?:string;strength?:string;times?:string[]})=>({label:[m.name,m.strength].filter(Boolean).join(" "),times:m.times??[]}));
        localStorage.setItem("sukriti.completedSetup",JSON.stringify({name:result.name,face:profile?.consents?.faceRecognition===true,camera:profile?.consents?.cameraVerification!==false,medicines}));
        syncDaily(medicines);
        location.replace("/elder");
        return;
      }
      if(op==="unpair") { localStorage.removeItem("sukriti.completedSetup"); android?.daily("{}"); }
      if(op==="consent" && !enabled) { android?.voice(false); await forgetFace().catch(()=>{}); }
      setShare(next?.sharing??false);setRaw(next?.raw??false);
      setNotice("सेव हो गया।");
    }catch(error){setNotice(error instanceof Error ? error.message : "फिर से कोशिश करें।");}
    finally{setBusy(false);}
  }
  return <details className="my-3 p-4 bg-white border rounded-2xl space-y-3 text-lg">
    <summary className="cursor-pointer font-bold py-2 text-teal-900">मेरी यादें • {pair?.enabled?"Memory on":"Memory settings"}</summary>
    {!pair ? <>
      <label className="block">परिवार से मिला कोड डालें
        <input className="block border rounded-lg w-full p-3" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)} placeholder="Pairing code"/>
      </label>
      <p>नया फ़ोन जोड़ने पर पुराने चेहरे का कोड हटेगा।</p>
      <button disabled={busy||code.trim().length!==24} onClick={()=>void save("pair")} className="p-3 rounded-lg bg-teal-800 text-white disabled:opacity-50">फ़ोन जोड़ें • Pair</button>
    </> : <>
      <p className="font-bold">{pair.name} · {pair.enabled?"चालू":"बंद"}</p>
      <p>अनुमति देने पर बातचीत का सार और देखभाल की घटनाएँ 90 दिन तक ऑनलाइन रहेंगी। आवाज़ सेव नहीं होगी। बिना यादों के भी बात कर सकते हैं।</p>
      <label className="block"><input type="checkbox" className="size-5" checked={share} onChange={e=>setShare(e.target.checked)}/> परिवार के मालिक को सार और घटनाएँ दिखाएँ</label>
      <label className="block"><input type="checkbox" className="size-5" checked={raw} onChange={e=>setRaw(e.target.checked)}/> बातचीत का पूरा लिखित रूप 7 दिन रखें</label>
      <button disabled={busy} className="block bg-teal-800 text-white p-3 rounded-xl" onClick={()=>void save("consent")}>{pair.enabled?"बदलाव सेव करें":"याद रखने की अनुमति दें"}</button>
      {pair.enabled && android && <button className="block underline min-h-12" onClick={()=>android?.unlockMemory()}>निजी यादें खोलें • Unlock recall</button>}
      {pair.enabled && <button disabled={busy} className="block text-red-800 underline min-h-12" onClick={()=>{if(window.confirm("सभी यादें और सार मिटाएँ? प्रोफ़ाइल रहेगी।")) void save("consent",false);}}>यादें मिटाएँ और बंद करें</button>}
      <button disabled={busy} className="block underline min-h-12" onClick={()=>void save("unpair")}>फ़ोन अलग करें • Unpair</button>
    </>}
    <p role="status">{notice}</p>
  </details>;
}
