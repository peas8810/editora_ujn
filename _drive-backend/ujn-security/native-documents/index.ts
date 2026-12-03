// UJN native document gateway, read-only. No Apps Script redirects.
const ORIGIN="https://publisherujn.com", U=Deno.env.get("SUPABASE_URL")!, K=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const enc=new TextEncoder(), headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS, GET","Access-Control-Allow-Headers":"content-type","Vary":"Origin","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const out=(status:number,data:unknown)=>Response.json(data,{status,headers});
const b64=(a:Uint8Array)=>{let s="";for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");};
const b64str=(s:string)=>b64(enc.encode(s));
let cached:{token:string,until:number}|null=null;
async function googleToken(){
 if(cached&&cached.until>Date.now())return cached.token;
 const cfg=JSON.parse(Deno.env.get("UJN_EDITORA_GOOGLE_SERVICE_ACCOUNT")||"{}");
 if(!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.iam\.gserviceaccount\.com$/.test(cfg.client_email||"")||typeof cfg.private_key!=="string")throw Error("config");
 const pem=cfg.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const now=Math.floor(Date.now()/1000), assertion=b64str(JSON.stringify({alg:"RS256",typ:"JWT"}))+"."+b64str(JSON.stringify({iss:cfg.client_email,scope:"https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.readonly",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+300}));
 const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,enc.encode(assertion)));
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertion+"."+b64(sig)}),signal:AbortSignal.timeout(8000),redirect:"error"});
 if(!r.ok)throw Error("google auth");
 const v=await r.json();if(typeof v.access_token!=="string")throw Error("google token");
 cached={token:v.access_token,until:Date.now()+Math.min(240,Number(v.expires_in)||240)*1000};return cached.token;
}
async function limit(){
 const r=await fetch(U+"/rest/v1/rpc/ujn_editora_native_limit",{method:"POST",headers:{apikey:K,authorization:"Bearer "+K,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(5000),redirect:"error"});
 if(!r.ok)throw Error("limit");return await r.json()===true;
}
async function readBounded(r:Response,max:number){
 if(!r.ok||!r.body||Number(r.headers.get("content-length")||0)>max)throw Error("upstream");
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{while(true){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>max)throw Error("size");chunks.push(x.value);}}finally{await reader.cancel().catch(()=>{});}
 const buf=new Uint8Array(n);let i=0;for(const x of chunks){buf.set(x,i);i+=x.length;}return buf;
}
async function rows(token:string,range="A1:H10001"){
 const id=Deno.env.get("UJN_EDITORA_SPREADSHEET_ID")||"";
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(id))throw Error("config");
 const r=await fetch("https://sheets.googleapis.com/v4/spreadsheets/"+id+"/values/"+encodeURIComponent("'Cotações e orçamentos'!"+range)+"?valueRenderOption=FORMATTED_VALUE",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(10000),redirect:"error"});
 const v=JSON.parse(new TextDecoder().decode(await readBounded(r,8*1024*1024))).values;
 if(!Array.isArray(v))return [];
 return v;
}
const expected=["Código","Protocolo","Emissão","Validade","Situação","SHA-256","PDF privado","Dados privados"];
const norm=(v:unknown)=>typeof v==="string"?v.trim().replace(/[\s-]/g,""):"";
function matches(v:any[],code:string,mode:string){
 if(mode==="verify")return v[0]===code;
 try{return JSON.parse(v[7]).downloadCode===code;}catch{return false;}
}
function validRecord(v:any[]){return /^UJN-ORC-(?:AUTO-)?\d{8}-[A-F0-9]{12}$/.test(v[1])&&/^[a-f0-9]{64}$/.test(v[5])&&["Emitido","Revogado"].includes(v[4]);}
Deno.serve(async req=>{
 const origin=req.headers.get("origin");
 if(origin!==ORIGIN)return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 const ready=Deno.env.get("UJN_EDITORA_NATIVE_ENABLED")==="true"&&!!Deno.env.get("UJN_EDITORA_GOOGLE_SERVICE_ACCOUNT")&&!!Deno.env.get("UJN_EDITORA_SPREADSHEET_ID");
 if(req.method==="GET")return out(200,{enabled:ready,version:"UJN-native-1"});
 if(req.method!=="POST")return out(405,{error:"Método inválido."});
 if(!ready)return out(503,{error:"Módulo em homologação. Utilize o acesso atual da Editora."});
 try{
 const raw=new TextDecoder().decode(await readBounded(new Response(req.body,{headers:{"content-length":req.headers.get("content-length")||"0"}}),1024));
 const b=JSON.parse(raw),mode=b.action;
 if(!["download","verify"].includes(mode))return out(400,{error:"Consulta inválida."});
 const code=mode==="verify"?norm(b.code).toLowerCase():norm(b.code).toUpperCase();
 if(!/^[a-fA-F0-9]{32}$/.test(code))return out(400,{error:"Confira o código."});
 if(!await limit())return out(429,{error:"Limite temporário de consultas. Tente mais tarde."});
 const token=await googleToken(), data=await rows(token);
 if(!data.length||expected.some((x,i)=>data[0]?.[i]!==x)||data.length>=10001)throw Error("registry");
 const found=data.slice(1).map((v:any[],i:number)=>({v,i:i+2})).filter((x:any)=>matches(x.v,code,mode));
 if(found.length!==1||!validRecord(found[0].v))return out(404,{error:"Código inválido ou documento indisponível."});
 const {v,i}=found[0];
 if(mode==="verify")return out(200,{protocol:v[1],issued:v[2],validity:v[3],status:v[4],sha256:v[5]});
 if(v[4]!=="Emitido"||! /^[A-Za-z0-9_-]{10,120}$/.test(v[6]))return out(404,{error:"Código inválido ou documento indisponível."});
 const file=await fetch("https://www.googleapis.com/drive/v3/files/"+v[6]+"?alt=media",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(12000),redirect:"error"});
 const bytes=await readBounded(file,10*1024*1024);
 if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw Error("type");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 if(hash!==v[5])throw Error("integrity");
 const latest=(await rows(token,"A"+i+":H"+i))[0];
 if(!latest||latest[0]!==v[0]||latest[4]!=="Emitido"||latest[5]!==hash||latest[6]!==v[6]||!matches(latest,code,"download"))return out(404,{error:"Documento indisponível."});
 return new Response(bytes,{status:200,headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+v[1]+'.pdf"',"Access-Control-Expose-Headers":"Content-Disposition"}});
 }catch{console.warn("UJN native document operation failed");return out(503,{error:"Consulta indisponível. Contate a Editora."});}
});