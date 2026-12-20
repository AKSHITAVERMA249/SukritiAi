// No login-less demo identifier is trusted. The RPC resolves a one-use code or
// hashed 256-bit device credential, rechecking membership and consent per call.
const headers = {
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Cache-Control":"no-store"
};
const answer=(body:unknown,status=200)=>Response.json(body,{headers,status});
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const base=Deno.env.get("SUPABASE_URL")!;
const actions=["status","pair","consent","unpair","append","lookup"];
const tags: [RegExp,string][]=[
 [/दवाइ|दवा|दवाई|dawai|medicine|tablet/i,"medication"],
 [/पसंद|pasand|favou?rite|likes?/i,"favorite preference"],
 [/फूल|phool|flower/i,"flowers"],[/नींद|सोना|sleep|neend/i,"sleep"],
 [/चलने|सैर|walk|टहल/i,"walking"],[/बेटी|बेटा|परिवार|family|daughter|son\b/i,"family"],
 [/खान|भोजन|food|meal/i,"meals"],[/गाना|गीत|संगीत|music|song/i,"music"]
];
Deno.serve(async request=>{
  if(request.method==="OPTIONS") return new Response("ok",{headers});
  if(request.method!=="POST") return answer({},405);
  try{
    const payload=await request.text();
    if(payload.length>18000) return answer({},413);
    const {op,credential,body={}}=JSON.parse(payload);
    if(!actions.includes(op) || typeof credential!=="string" ||
       !(op==="pair"?/^[a-f0-9]{24}$/:/^[a-f0-9]{64}$/).test(credential)) return answer({},401);
    async function call(action:string,data:unknown){
      const r=await fetch(base+"/rest/v1/rpc/sukriti_device",{
        method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},
        body:JSON.stringify({op:action,credential,body:data})
      });
      if(!r.ok) {
        const error=await r.json();
        if(error.message==="Device not paired" || error.message==="Invalid code") return null;
        throw Error("Memory request failed");
      }
      return r.json();
    }
    delete body.vector;
    if(op==="lookup" || op==="append"){
      const rights=await call("status",{});
      if(!rights) return answer({},401);
      if(!rights.enabled || rights.consent!==body.consent) return answer({enabled:false});
      const text=String(op==="lookup"?body.query:body.fact).slice(0,500);
      if(text && (op==="lookup" || body.kind==="turn")){
        const cues=tags.filter(([test])=>test.test(text)).map(([,tag])=>tag).join(" ");
        try{
          const model=new Supabase.ai.Session("gte-small");
          const result=await Promise.race([model.run(text+" "+cues,{mean_pool:true,normalize:true}),
            new Promise<null>(resolve=>setTimeout(()=>resolve(null),1600))]);
          if(result && result.length===384) body.vector=Array.from(result);
        }catch{ /* Lexical matching and recency remain available. */ }
      }
    }
    const result=await call(op,body);
    if(!result) return answer({},401);
    return answer({...result,indexed:!!body.vector});
  }catch{return answer({error:"Memory unavailable"},503);}
});
