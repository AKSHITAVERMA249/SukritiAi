import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {OnboardingDraftSchema,type OnboardingDraft} from "@smriti/shared";
import {getSupabaseClient} from "../lib/supabase";
import {OnboardingWizard} from "./OnboardingWizard";

interface Entry {id:string; kind:string; fact:string; at:string; approved:boolean; source_id?:string; outcome?:string}
interface Digest {period:string; start_date:string; updated:string; version:number;
  details:{conversations:number; incidents:number; falseAlarms:number; days?:number; highlights:string[]; reviews:string[]; sources:string[]}}
interface View {id:string;profile:OnboardingDraft;paired:boolean;enabled:boolean;sharing:boolean;revision:number;
  items:Entry[];digests:Digest[];error?:string;synced?:string}
const button="rounded-xl px-4 py-3 min-h-12 bg-teal-800 text-white font-semibold disabled:opacity-50";
const input="min-w-0 border border-stone-300 rounded-xl bg-white p-3";
const card="p-5 bg-white border rounded-2xl space-y-3";
export function MemoryPanel(){
  const client=getSupabaseClient();
  const [user,setUser]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [people,setPeople]=useState<{id:string;name:string}[]>([]);
  const [view,setView]=useState<View|null>(null);
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [editing,edit]=useState<"create"|"update"|null>(null);
  const [period,setPeriod]=useState("day");
  const [reason,setReason]=useState("");
  const [outcome,setOutcome]=useState("unresolved");
  const [selected,select]=useState("");
  const [tab,setTab]=useState("Summary");
  useEffect(()=>{
    const listener=client?.auth.onAuthStateChange((_,session)=>{
      setUser(session?.user.id??"");
      if(!session){setView(null);setPeople([]);setCode("");edit(null);}
    });
    return ()=>listener?.data.subscription.unsubscribe();
  },[client]);
  async function run(task:()=>Promise<void>){
    setBusy(true);setNotice("");
    try{await task();}catch(err){setNotice(err instanceof Error ? err.message : "Unable to save. Please retry.");}
    finally{setBusy(false);}
  }
  async function rpc(op:string,id:string|null=null,body:object={}){
    if(!client) throw Error("Database unavailable");
    const {data,error}=await client.rpc("sukriti_owner",{op,elder_id_arg:id,body});
    if(error) throw Error(error.message);
    return data;
  }
  async function load(id?:string){
    const list=await rpc("list");
    const next=id??list[0]?.id;
    setPeople(list);
    setView(next?await rpc("view",next):null);
  }
  useEffect(()=>{if(user) void run(()=>load());},[user]);
  useEffect(()=>{
    if(!view || busy || editing || selected) return;
    let cancelled=false;
    const timer=setInterval(async()=>{
      try{
        const data=await rpc("view",view.id);
        if(!cancelled)setView(data);
      }catch{if(!cancelled){setView(null);setNotice("Session expired. Sign in again.");}}
    },30000);
    return ()=>{cancelled=true;clearInterval(timer);};
  },[view?.id,busy,editing,selected]);
  function commit(profile:OnboardingDraft,mode:"create"|"update"){
    void run(async()=>{
      const result=await rpc(mode,mode==="update"?view!.id:null,{profile});
      setCode("");edit(null);
      await load(result.id??view?.id);
      setNotice("Profile saved. Pair the elder’s phone to enable private memory.");
    });
  }
  function action(op:string,body:object={}){
    if(!view)return;
    void run(async()=>{
      const result=await rpc(op,view.id,body);
      setCode(result.code??"");select("");setReason("");setOutcome("unresolved");
      await load(view.id);setNotice("Saved.");
    });
  }
  const recent=view?.items.filter(i=>["sos","emergency","urgent"].includes(i.kind))??[];
  const digests=view?.digests.filter(d=>d.period===period)??[];
  if(!client)return <p>Private memory needs a configured Supabase connection.</p>;
  return <div className="space-y-4 text-stone-900">
    <div className="flex justify-between items-center gap-3 flex-wrap">
      <h2 className="text-2xl font-bold text-teal-950">Private care memory</h2>
      {user && <button className="underline p-2" onClick={()=>void client.auth.signOut({scope:"local"})}>Sign out of memory</button>}
    </div>
    {notice && <p role="status" className="p-3 rounded-lg bg-amber-50">{notice}</p>}
    {!user?<form className={card} onSubmit={e=>{e.preventDefault();void run(async()=>{
      const {error}=await client.auth.signInWithPassword({email,password});
      if(error) throw error;setPassword("");
    });}}>
      <p>Sign in with your guardian account. Demo roles cannot access private records.</p>
      <label className="block">Email<input required type="email" className={input+" block w-full"} value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label className="block">Password<input required minLength={8} type="password" className={input+" block w-full"} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <button disabled={busy} className={button}>Sign in</button>
      <button disabled={busy||!email||password.length<8} type="button" className="p-3 underline" onClick={()=>void run(async()=>{
        const {error,data}=await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+"/guardian/memory"}});
        if(error)throw error;setPassword("");
        if(!data.session)setNotice("Check your email to confirm your account, then sign in here.");
      })}>Create account</button>
    </form>:editing?<div className={card}>
      <button onClick={()=>edit(null)} className="underline p-2">Cancel</button>
      <OnboardingWizard key={editing} persist={false} initial={editing==="update"?view?.profile:undefined}
        onPrivateSave={draft=>{if(!busy)commit(draft,editing);}}/>
    </div>:<>
      <div className="flex flex-wrap gap-3">
        {people.length>0 && <select className={input} aria-label="Choose elder" disabled={busy} value={view?.id??""} onChange={e=>{
          const id=e.target.value;setCode("");select("");setReason("");setView(null);void run(()=>load(id));}}>
          {people.map(p=><option value={p.id} key={p.id}>{p.name} · {p.id.slice(0,6)}</option>)}
        </select>}
        <button className={button} disabled={busy} onClick={()=>edit("create")}>Add elder</button>
        <button disabled={busy} className={input} onClick={()=>void run(async()=>{
          const draft=OnboardingDraftSchema.parse(JSON.parse(localStorage.getItem("smriti_onboarding_draft_v1")??"null"));
          if(!draft.completedAt)throw Error("Complete onboarding first.");
          if(window.confirm("Create a private profile from the completed local setup for "+draft.elder.displayName+"?"))commit(draft,"create");
        })}>Import completed setup</button>
        <button className="underline p-2" onClick={()=>void run(()=>load(view?.id))}>Refresh</button>
      </div>
      {!view?<p>Add an elder, or import the completed <Link className="underline" to="/guardian/onboarding">onboarding form</Link>.</p>:<>
        <section className={card}>
          <h3 className="text-xl font-bold">{view.profile.elder.displayName}</h3>
          <p>{view.paired?"Phone paired":"Phone not paired"} · {view.enabled?"Recall enabled":"Recall off"} · {view.sharing?"Summaries shared":"Summaries private"}</p>
          <p>{view.sharing?recent.filter(i=>!i.outcome||i.outcome==="unresolved").length+" incidents awaiting review":"Ask the elder to enable sharing in मेरी यादें."}</p>
          <div className="flex flex-wrap gap-3">
            <button className={button} disabled={busy} onClick={()=>action("pair")}>Generate pairing code</button>
            <button className={input} onClick={()=>edit("update")}>Edit profile · v{view.revision}</button>
            {view.paired && <button className={input} onClick={()=>action("revoke")}>Revoke phone</button>}
          </div>
          {code && <label className="block">Enter on the elder phone under मेरी यादें within 10 minutes. Pairing replaces the previous phone.
            <input className={input+" block w-full font-mono"} readOnly value={code} onFocus={e=>e.target.select()}/></label>}
          {view.error && <p role="alert">Summary refresh delayed. The scheduler will retry.</p>}
        </section>
        {view.sharing && <>
          <div className="flex flex-wrap gap-2">{["Summary","Incidents","Preferences","Sources"].map(t=>
            <button key={t} className={tab===t?button:input} onClick={()=>{setTab(t);select("");setReason("");}}>{t}</button>)}</div>
          {tab==="Summary"?<section className={card}>
            <select aria-label="Summary period" className={input} value={period} onChange={e=>setPeriod(e.target.value)}><option value="day">Daily</option><option value="week">Weekly</option></select>
            {!digests.length && <p>No recorded activity yet. Missing days do not mean everything was fine.</p>}
            {digests.map(d=><article key={d.start_date} className="border-t py-4 space-y-2">
              <h3 className="text-lg font-bold">{period==="week"?"Week of ":""}{d.start_date} · {d.details.days??1} day(s) recorded</h3>
              <p>{d.details.conversations} exchanges · {d.details.incidents} incidents · {d.details.falseAlarms} false alarms</p>
              <ul className="list-disc pl-5">{[...d.details.highlights,...d.details.reviews].map((x,i)=><li key={i}>{x}</li>)}</ul>
              <details><summary>Sources · updated {new Date(d.updated).toLocaleString()}</summary><p className="break-words">{d.details.sources.join(", ")}</p></details>
            </article>)}
          </section>:<section className={card}>
            {view.items.filter(i=>tab==="Incidents"?recent.includes(i):tab==="Preferences"?i.kind==="preference":true).map(i=>
              <article key={i.id} className="border-b py-3 space-y-2">
                <p className="font-bold">{i.kind} · {new Date(i.at).toLocaleString()} {i.outcome?.replaceAll("_"," ")}</p>
                <p>{i.fact}</p><p className="text-sm break-words">ID {i.id}{i.source_id?" · from "+i.source_id:""}</p>
                {i.kind==="preference"?<button disabled={busy} className={input} onClick={()=>action(i.approved?"undo":"approve",{id:i.id})}>{i.approved?"Approved · Undo":"Approve suggestion"}</button>:
                  (recent.includes(i)||["turn","correction"].includes(i.kind))&&<button className="underline p-2" onClick={()=>{select(i.id);setReason("");setOutcome("unresolved");}}>{recent.includes(i)?"Review outcome":"Correct or remove"}</button>}
                {selected===i.id&&<div className="flex flex-wrap gap-2">
                  {recent.includes(i)&&<select className={input} value={outcome} onChange={e=>setOutcome(e.target.value)}>{["unresolved","confirmed","false_alarm","test"].map(o=><option key={o} value={o}>{o.replaceAll("_"," ")}</option>)}</select>}
                  <input className={input+" flex-1"} maxLength={400} placeholder={recent.includes(i)?"Reason for review":"Corrected fact"} value={reason} onChange={e=>setReason(e.target.value)}/>
                  <button className={button} disabled={busy||reason.trim().length<3} onClick={()=>action(recent.includes(i)?"review":"correct",{id:i.id,outcome,reason})}>Save</button>
                  {!recent.includes(i)&&<button className={input} onClick={()=>action("remove",{id:i.id})}>Remove</button>}
                </div>}
              </article>)}
            {!view.items.length&&<p>No records yet.</p>}
          </section>}
        </>}
        <button className="p-3 text-red-800 underline" disabled={busy} onClick={()=>{if(window.confirm("Erase this elder’s memories, digests and reviews and unpair the phone? The care profile remains."))action("erase");}}>Erase memory</button>
      </>}
    </>}
  </div>;
}
