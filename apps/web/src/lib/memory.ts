import { android } from "./android";

export interface Pair {
  id:string; token:string; name:string; consent:number;
  enabled:boolean; sharing:boolean; raw:boolean;
}
const sessionKey="sukriti.memory.session.v1";
const endpoint=(import.meta.env.VITE_SUPABASE_URL || "https://vwplohdktlmwbcfdofkl.supabase.co")+"/functions/v1/elder-memory";
export function paired():Pair|null {
  try {
    return JSON.parse((android ? android.memory() : sessionStorage.getItem(sessionKey)) || "null");
  } catch { return null; }
}
export function setPair(value:Pair|null) {
  if(android) android.setMemory(value ? JSON.stringify(value) : "");
  else if(value) sessionStorage.setItem(sessionKey,JSON.stringify(value));
  else sessionStorage.removeItem(sessionKey);
  window.dispatchEvent(new Event("memorychange"));
}
export async function device(op:string,credential:string,body:object={}) {
  const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({op,credential,body}),signal:AbortSignal.timeout(12000)});
  if(res.status===401) {
    if(paired()?.token===credential) setPair(null);
    throw Error("Pairing expired. Ask for a new code.");
  }
  if(!res.ok) throw Error("Connection failed. Please retry.");
  return res.json();
}
export function memoryHeaders():Record<string,string> {
  const p=paired();
  if(!p?.enabled) return {};
  return {"X-Memory-Token":p.token,"X-Memory-Consent":String(p.consent),
    "X-Memory-Event":crypto.randomUUID(),"X-Memory-Recall":android && !android.memoryOpen() ? "no" : "yes"};
}

const events:Record<string,[string,string]>={
  sos:["sos","SOS pressed · delivery unconfirmed"],
  symptom:["emergency","Emergency symptom · delivery unconfirmed"],
  urgent:["urgent","Urgent wellbeing concern · delivery unconfirmed"],
  spoken_report:["medicine","Elder verbally reported intake. Swallowing unverified."],
  camera_verified:["medicine","Camera-assisted dose completion after elder face, package label and hand-to-mouth movement checks. Swallowing unverified."],
  report:["medicine","Elder reported intake. Swallowing unverified."],
  motion_seen:["medicine","Motion observed. Intake unconfirmed."],
  package_conflict:["medicine","Package conflict. Check with guardian."]
};
// Queue only enumerated outcomes, never audio, free text or bearer credentials.
interface Pending {id:string; at:string; code:string; consent:number; elder:string}
const queueKey="sukriti.pending.v1";
function pending():Pending[] {
  try { return JSON.parse(android ? android.pendingMemory() || "[]" : sessionStorage.getItem(queueKey) || "[]"); }
  catch { return []; }
}
function queue(records:Pending[]) {
  if(android) android.setPendingMemory(JSON.stringify(records));
  else sessionStorage.setItem(queueKey,JSON.stringify(records));
}
let syncing=false;
export async function syncEvents(){
  if(syncing || typeof navigator==="undefined" || !navigator.onLine) return;
  syncing=true;
  try{
    for(const event of pending()){
      const pair=paired();
      const detail=events[event.code];
      if(pair?.enabled && pair.id===event.elder && pair.consent===event.consent && detail &&
        Date.now()-Date.parse(event.at)<604800000){
        await device("append",pair.token,{id:event.id,at:event.at,consent:event.consent,kind:detail[0],fact:detail[1]});
      }
      queue(pending().filter(row=>row.id!==event.id));
    }
  }catch { /* Retry at next reconnect or launch. */ }
  finally {syncing=false;}
}
export function recordCare(code:string,id:string){
  if(!events[code]) return;
  const pair=paired();
  if(!pair?.enabled) return;
  queue([...pending(),{code,id,at:new Date().toISOString(),elder:pair.id,consent:pair.consent}].slice(-100));
  void syncEvents();
}
window.addEventListener("online",()=>void syncEvents());
window.addEventListener("memorychange",()=>queue([]));
