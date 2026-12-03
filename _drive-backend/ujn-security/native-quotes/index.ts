const ORIGIN="https://publisherujn.com",ROOT=Deno.env.get("SUPABASE_URL")!,KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const UPSTREAM="https://script.google.com/macros/s/AKfycbx-obmVer7OVyGdRtZGqhDMrK7zI8SvtSHlIsXqZP_XSN1hh_QDSRAjx644kFBo0cWVlQ/exec";
const H={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"content-type","Vary":"Origin","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const out=(status:number,data:unknown)=>Response.json(data,{status,headers:H});
const enc=new TextEncoder(),hex=(a:Uint8Array)=>Array.from(a,x=>x.toString(16).padStart(2,"0")).join("");
async function bounded(r:Response,max:number){if(!r.body||Number(r.headers.get("content-length")||0)>max)throw Error("size");const reader=r.body.getReader(),parts:Uint8Array[]=[];let n=0;try{while(true){const v=await reader.read();if(v.done)break;n+=v.value.length;if(n>max)throw Error("size");parts.push(v.value);}}finally{await reader.cancel().catch(()=>{});}const bytes=new Uint8Array(n);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length;}return new TextDecoder().decode(bytes);}
async function limit(){const r=await fetch(ROOT+"/rest/v1/rpc/ujn_editora_quote_gateway_limit",{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+KEY,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(5000),redirect:"error"});return r.ok&&await r.json()===true;}
Deno.serve(async req=>{
 if(req.headers.get("origin")!==ORIGIN)return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:H});
 const secret=Deno.env.get("UJN_EDITORA_QUOTE_BRIDGE_SECRET")||"";
 const ready=/^[a-fA-F0-9]{64}$/.test(secret);
 if(req.method==="GET")return out(200,{configured:ready,version:"UJN-quote-native-1"});
 if(req.method!=="POST")return out(405,{error:"Método inválido."});
 if(!ready)return out(503,{error:"Emissão nativa em homologação."});
 try{
 if(!await limit())return out(429,{error:"Limite temporário de solicitações. Tente novamente mais tarde."});
 if(!(req.headers.get("content-type")||"").startsWith("application/json"))return out(415,{error:"Formato inválido."});
 const raw=await bounded(new Response(req.body,{headers:{"content-length":req.headers.get("content-length")||"0"}}),17*1024*1024),b=JSON.parse(raw);
 if(!["catalog","analyze","issue","review"].includes(b.action))return out(400,{error:"Operação inválida."});
 const payload=JSON.stringify({action:b.action,form:b.action==="catalog"?undefined:b.form});
 const ts=String(Date.now()),nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(ts+"\n"+nonce+"\n"+payload))));
 const signal=AbortSignal.timeout(110000);
 let r=await fetch(UPSTREAM,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ts,nonce,payload,signature}),redirect:"manual",signal});
 if([301,302,303].includes(r.status)){const u=new URL(r.headers.get("location")||"");if(u.protocol!=="https:"||u.hostname!=="script.googleusercontent.com"||u.username||u.password||u.port)throw Error("redirect");r=await fetch(u,{method:"GET",redirect:"error",signal});}
 if(!r.ok)throw Error("upstream");
 const result=JSON.parse(await bounded(r,15*1024*1024));if(result.ok!==true)return out(400,{error:typeof result.error==="string"?result.error.slice(0,300):"Solicitação não concluída."});
 return out(200,{data:result.data});
 }catch{console.warn("UJN quote bridge unavailable");return out(503,{error:"Não foi possível confirmar a operação. Se solicitou emissão, consulte a Editora antes de repetir."});}
});