// UJN native document gateway, read-only. No Apps Script redirects.
const ORIGIN="https://publisherujn.com", U=Deno.env.get("SUPABASE_URL")!, K=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const enc=new TextEncoder(), headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type,authorization,apikey","Vary":"Origin","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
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
async function rows(token:string,range="A1:H10001",tab="Cotações e orçamentos"){
 const id=Deno.env.get("UJN_EDITORA_SPREADSHEET_ID")||"";
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(id))throw Error("config");
 const r=await fetch("https://sheets.googleapis.com/v4/spreadsheets/"+id+"/values/"+encodeURIComponent("'"+tab+"'!"+range)+"?valueRenderOption=FORMATTED_VALUE",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(10000),redirect:"error"});
 const v=JSON.parse(new TextDecoder().decode(await readBounded(r,8*1024*1024))).values;
 if(!Array.isArray(v))return [];
 return v;
}

const master="82c6ff31-990b-4c0a-8b11-4cd875a6cda0";
const expected=["Código","Protocolo","Emissão","Validade","Situação","SHA-256","PDF privado","Dados privados"];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function claimsOf(token:string){const parts=token.split(".");if(parts.length!==3)throw Error("token");const p=parts[1].replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p.padEnd(Math.ceil(p.length/4)*4,"=")),c=>c.charCodeAt(0))));}
async function authorized(req:Request){
 const h=req.headers.get("authorization")||"";
 if(!/^Bearer [A-Za-z0-9_.-]{50,10000}$/.test(h))return 401;
 const token=h.slice(7);
 let c;try{c=claimsOf(token);}catch{return 401;}
 // Unverified claims only reject requests, never authorize them.
 const now=Math.floor(Date.now()/1000);
 if(c.sub!==master||c.aal!=="aal2"||!uuid.test(c.session_id||"")||typeof c.iat!=="number"||typeof c.exp!=="number"||c.exp<=now||c.iat>now+30||now-c.iat>900)return 403;
 const r=await fetch(U+"/auth/v1/user",{headers:{apikey:K,authorization:h},signal:AbortSignal.timeout(6000),redirect:"error"});
 if(!r.ok)return 401;
 const u=await r.json();
 if(u.id!==master||String(u.email).toLowerCase()!=="peas8810@gmail.com"||!u.email_confirmed_at)return 403;
 const s=await fetch(U+"/rest/v1/rpc/ujn_editora_master_session",{method:"POST",headers:{apikey:K,authorization:"Bearer "+K,"content-type":"application/json"},body:JSON.stringify({p_session:c.session_id}),signal:AbortSignal.timeout(5000),redirect:"error"});
 if(!s.ok||await s.json()!==true)return 403;
 return 200;
}
const str=(x:unknown,n=250)=>typeof x==="string"?x.slice(0,n):"";

const protocolPattern=/^UJN-ORC-(?:AUTO-|SOL-)?\d{8}-[A-F0-9]{12}$/;
const driveId=/^[A-Za-z0-9_-]{15,150}$/;
const bookHeaders=["ISBN","Título","Autoria ou organização","Edição","Formato","Categoria","Ano","Páginas","Sinopse","Link do PDF","Link da capa","Link oficial do ISBN","Página do livro no site","Situação editorial"];
const submissionHeaders=["Protocolo","Recebido em","Nome","E-mail","Título","Arquivo no Drive","Aviso à editora","Situação","Custeio","QR Pix no Drive","Aceito em","WhatsApp","Registrado no Brain UJN"];
const recordHeaders=["ISBN do livro","Tipo de registro","Código","Link oficial do registro","Link de documento público"];
function checkedRows(data:any[],head:string[]){if(!data.length||head.some((x,i)=>data[0]?.[i]!==x)||data.length>=10001)throw Error("schema");return data.slice(1).filter(r=>Array.isArray(r)&&r.some(x=>String(x||"").trim()));}
const driveUrl=(id:unknown)=>typeof id==="string"&&driveId.test(id)?"https://drive.google.com/file/d/"+id+"/view":"";
function safeUrl(v:unknown){if(typeof v!=="string"||v.length>2048)return "";try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password?u.href:"";}catch{return "";}}
async function moduleRows(token:string,kind:string){
 if(kind==="books"){
  const [b,r]=await Promise.all([rows(token,"A5:N10005","Cadastro de livros"),rows(token,"A4:E10004","Registros complementares")]);
  const extra=checkedRows(r,recordHeaders).map(x=>({isbn:str(x[0]),label:str(x[1]),code:str(x[2]),url:safeUrl(x[3]),document:safeUrl(x[4])}));
  const books=checkedRows(b,bookHeaders).filter(x=>x[0]||x[1]).map(x=>({isbn:str(x[0]),title:str(x[1],500),authors:str(x[2],500),edition:str(x[3]),format:str(x[4]),category:str(x[5]),year:str(x[6]),pages:str(x[7]),status:str(x[13]),document:safeUrl(x[9]),cover:safeUrl(x[10]),page:safeUrl(x[12]),records:extra.filter(z=>z.isbn.replace(/\W/g,"")===String(x[0]||"").replace(/\W/g,"")&&z.isbn)}));
  return {records:books.slice(-500).reverse(),total:books.length,readOnly:true};
 }
 const s=checkedRows(await rows(token,"A1:N10001","Submissões de livros"),submissionHeaders);
 const proposals=s.map(x=>({protocol:str(x[0]),date:str(x[1]),name:str(x[2]),email:str(x[3]),title:str(x[4],500),document:driveUrl(x[5]),notification:str(x[6]),status:str(x[7]),amount:str(x[8]),pix:driveUrl(x[9]),accepted:str(x[10]),phone:str(x[11]),brain:str(x[12]),consent:str(x[13])}));
 return {records:proposals.slice(-500).reverse(),total:proposals.length,readOnly:true};
}
async function readQuotePdf(token:string,row:any[]){
 if(row[4]!=="Emitido"||!driveId.test(row[6]||"")||!/^[a-f0-9]{64}$/.test(row[5]||""))throw Error("unavailable");
 const url="https://www.googleapis.com/drive/v3/files/"+row[6];
 const meta=await fetch(url+"?fields=mimeType,trashed,size&supportsAllDrives=true",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(10000),redirect:"error"});
 if(!meta.ok)throw Error("file permission");
 const m=await meta.json();if(m.trashed||m.mimeType!=="application/pdf"||Number(m.size)>12*1024*1024)throw Error("file type");
 const r=await fetch(url+"?alt=media&supportsAllDrives=true",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(15000),redirect:"error"});
 const bytes=await readBounded(r,12*1024*1024);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 if(hash!==row[5])throw Error("integrity");
 const current=checkedRows(await rows(token),expected).filter(x=>x[1]===row[1]);
 if(current.length!==1||current[0][4]!=="Emitido"||current[0][5]!==row[5]||current[0][6]!==row[6])throw Error("changed");
 return new Response(bytes,{status:200,headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+row[1]+'.pdf"'}});
}
async function quoteReceipts(codes:string[]){
 const output=new Map<string,any[]>();
 for(let i=0;i<codes.length;i+=60){
  const list=codes.slice(i,i+60);
  const r=await fetch(U+"/rest/v1/ujn_quote_notice_deliveries?select=code,event_kind,state,updated_at,accepted_at,sent_at,delivered_at,read_at,failed_at&code=in.("+list.join(",")+")&order=updated_at.desc&limit=4000",{headers:{apikey:K,authorization:"Bearer "+K},signal:AbortSignal.timeout(8000),redirect:"error"});
  if(!r.ok)throw Error("receipts");
  const data=await r.json();for(const item of data){if(!output.has(item.code))output.set(item.code,[]);output.get(item.code)!.push(item);}
 }
 return output;
}

Deno.serve(async req=>{
 if(req.headers.get("origin")!==ORIGIN)return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return out(405,{error:"Método inválido."});
 try{
 const auth=await authorized(req);
 if(auth!==200)return out(auth,{error:"Acesso restrito. Entre com a conta máster e confirme o segundo fator."});
 const b=JSON.parse(new TextDecoder().decode(await readBounded(new Response(req.body,{headers:{"content-length":req.headers.get("content-length")||"0"}}),1024)));
 if(!["overview","books","submissions","pdf","download_code"].includes(b.action))return out(400,{error:"Operação não disponível."});
 if(["pdf","download_code"].includes(b.action)&&!protocolPattern.test(b.protocol||""))return out(422,{error:"Protocolo inválido."});
 const token=await googleToken();
 if(b.action==="books"||b.action==="submissions")return out(200,await moduleRows(token,b.action));
 const data=await rows(token);
 if(!data.length||expected.some((v,i)=>data[0]?.[i]!==v)||data.length>=10001)throw Error("registry");
 if(b.action==="pdf"||b.action==="download_code"){
  const match=data.slice(1).filter(x=>x[1]===b.protocol);
  if(match.length!==1||match[0][4]!=="Emitido")return out(404,{error:"Orçamento emitido não localizado."});
  if(b.action==="pdf")return await readQuotePdf(token,match[0]);
  const d=JSON.parse(match[0][7]);
  if(typeof d.downloadCode!=="string"||!/^[A-F0-9]{32}$/.test(d.downloadCode))return out(409,{error:"Este orçamento ainda não possui código de download. Utilize o procedimento anterior para gerar o código."});
  return out(200,{code:d.downloadCode.match(/.{8}/g).join("-")});
 }
 const recentCodes=data.slice(1).filter(x=>/^[a-f0-9]{32}$/.test(x[0]||"")).slice(-500).map(x=>x[0]);
 let receipts=new Map<string,any[]>(),receiptAvailable=true;
 try{receipts=await quoteReceipts(recentCodes);}catch{receiptAvailable=false;}
 let skipped=0;const records=[];
 for(const r of data.slice(1)){
 if(!r[0])continue;
 try{const d=JSON.parse(r[7]);records.push({protocol:str(r[1]),date:str(r[2]),expiry:str(r[3]),status:str(r[4]),name:str(d.requester),email:str(d.email),phone:str(d.whatsapp,40),total:Number.isSafeInteger(d.total)?d.total:null,wa:str(d.whatsappState),mail:str(d.emailState),downloadNotice:str(d.downloadNoticeState),subject:str(d.subject,500),origin:d.issuer==="portal-publico"?"Portal público":"Administrativo",hasPdf:r[4]==="Emitido"&&driveId.test(r[6]||""),hasCode:typeof d.downloadCode==="string"&&/^[A-F0-9]{32}$/.test(d.downloadCode),verification:/^[a-f0-9]{64}$/.test(r[5]||"")&&/^[a-f0-9]{32}$/.test(r[0]||"")?"https://publisherujn.com/editora/validar/?c="+r[0]:"",attachments:(Array.isArray(d.sourceIds)?d.sourceIds:[]).slice(0,3).map(driveUrl).filter(Boolean),notices:(receipts.get(r[0])||[]).map(({code,...item}:any)=>item),weekly:d.weeklyReminderOptIn===true&&d.whatsappOptIn===true&&!d.remindersStopped});}catch{skipped++;}
 }
 records.reverse();const contacts=new Set(records.map(r=>r.name&&r.email&&r.phone?JSON.stringify([r.name.trim().toLowerCase(),r.email.trim().toLowerCase(),r.phone.replace(/\D/g,"")]):r.protocol));
 return out(200,{role:"Administrador máster",issued:records.filter(r=>r.status==="Emitido").length,review:records.filter(r=>r.status==="Em análise").length,contacts:contacts.size,unconfirmedEmail:records.filter(r=>r.status==="Emitido"&&r.mail!=="E-mail enviado").length,records:records.slice(0,500),total:records.length,skipped,receiptAvailable,readOnly:true});
 }catch{console.warn("UJN admin read-only operation failed");return out(503,{error:"Consulta administrativa indisponível."});}
});