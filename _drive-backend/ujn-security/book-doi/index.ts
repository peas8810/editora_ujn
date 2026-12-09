// UJN DOI registration gateway; reuses the established master/AAL2/session verification.
const ORIGIN="https://publisherujn.com", U=Deno.env.get("SUPABASE_URL")!, K=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const enc=new TextEncoder(), headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"content-type,authorization,apikey","Vary":"Origin","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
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

const prefix="10.61164";
const mode=()=>Deno.env.get("UJN_CROSSREF_MODE")==="production"?"production":"test";
const config=()=>({enabled:Deno.env.get("UJN_CROSSREF_ENABLED")==="true"&&!!Deno.env.get("UJN_CROSSREF_LOGIN")&&!!Deno.env.get("UJN_CROSSREF_PASSWORD")&&!!Deno.env.get("UJN_CROSSREF_EMAIL")&&["test","production"].includes(Deno.env.get("UJN_CROSSREF_MODE")||""),mode:mode()});
const fail=(message:string)=>{throw new Error(message);};
const clean=(v:unknown)=>String(v??"").trim();
const norm=(s:unknown)=>clean(s).replace(/[\s-]/g,"");
const isbnValid=(s:string)=>/^97[89]\d{10}$/.test(s)&&[...s].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10===0;
const doiPattern=/^10\.\d{4,9}\/[^\s<>"?#]+$/i;
const canonical=(isbn:string)=>ORIGIN+"/editora/livro/?isbn="+isbn;
const xmlEscape=(s:unknown)=>clean(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const tag=(t:string,v:unknown)=>"<"+t+">"+xmlEscape(v)+"</"+t+">";
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
async function catalogBook(isbn:string){
 const token=await googleToken();
 const [a,b]=await Promise.all([rows(token,"A5:N10005","Cadastro de livros"),rows(token,"A4:E10004","Registros complementares")]);
 const heads=["ISBN","Título","Autoria ou organização","Edição","Formato","Categoria","Ano","Páginas","Sinopse","Link do PDF","Link da capa","Link oficial do ISBN","Página do livro no site","Situação editorial"];
 const recHeads=["ISBN do livro","Tipo de registro","Código","Link oficial do registro","Link de documento público"];
 if(heads.some((v,i)=>a[0]?.[i]!==v)||recHeads.some((v,i)=>b[0]?.[i]!==v)||a.length>=10001||b.length>=10001)fail("Cadastro editorial indisponível ou cabeçalhos alterados.");
 const found=a.slice(1).filter(r=>norm(r[0])===isbn);
 if(found.length!==1)fail("ISBN não localizado ou duplicado no cadastro.");
 const r=found[0], registered=b.slice(1).filter(r=>norm(r[0])===isbn&&/\bdoi\b/i.test(clean(r[1]))&&!/cap[ií]tulo/i.test(clean(r[1]))).map(r=>({code:clean(r[2]),url:clean(r[3])}));
 return {isbn,title:clean(r[1]),authors:clean(r[2]),edition:clean(r[3]),format:clean(r[4]),year:clean(r[6]),status:clean(r[13]),url:canonical(isbn),existing:registered};
}
const dbHeaders={apikey:K,authorization:"Bearer "+K,"content-type":"application/json",Prefer:"return=representation"};
async function db(isbn:string,method="GET",body?:unknown){
 const qs=new URLSearchParams({isbn:"eq."+isbn,mode:"eq."+mode(),select:"isbn,doi,state,batch_id,title,url,mode,created_at,updated_at,detail"});
 if(method==="POST"){qs.delete("isbn");qs.delete("mode");}
 const r=await fetch(U+"/rest/v1/ujn_editora_book_doi?"+qs,{method,headers:dbHeaders,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(6000),redirect:"error"});
 if(r.status===409)fail("Já existe um depósito para este ISBN. Consulte o andamento antes de qualquer nova tentativa.");
 if(!r.ok)throw Error("database");
 return (await r.json())[0]||null;
}
async function cr(path:string){
 const url=new URL("https://api.crossref.org/"+path);
 const mail=Deno.env.get("UJN_CROSSREF_EMAIL");if(mail)url.searchParams.set("mailto",mail);
 const r=await fetch(url,{headers:{"User-Agent":"UJN-Editora-DOI/1.0",Accept:"application/json"},signal:AbortSignal.timeout(10000),redirect:"error"});
 if(r.status===404)return null;
 if(!r.ok)fail("Crossref indisponível ("+r.status+"). Nenhum depósito foi iniciado nesta verificação.");
 return (await r.json()).message;
}
const bookTypes=new Set(["book","monograph","edited-book","reference-book","book-set","book-series","book-track"]);
async function duplicates(isbn:string,doi:string){
 const [byIsbn,byDoi]=await Promise.all([cr("works?"+new URLSearchParams({filter:"isbn:"+isbn,rows:"100",select:"DOI,type,title,ISBN"})),cr("works/"+encodeURIComponent(doi))]);
 if(!byIsbn||!Array.isArray(byIsbn.items)||byIsbn["total-results"]>100)fail("Não foi possível excluir duplicidades de ISBN. Verifique na Crossref antes de depositar.");
 const matches=byIsbn.items.filter((x:any)=>bookTypes.has(x.type)).map((x:any)=>({doi:x.DOI,title:x.title?.[0]}));
 if(byDoi)matches.push({doi:byDoi.DOI,title:byDoi.title?.[0]});
 return matches;
}
async function published(book:any){
 if(!/^publicad[oa]$/i.test(book.status)||!book.title||!/^\d{4}$/.test(book.year)||Number(book.year)<1000||Number(book.year)>new Date().getFullYear())fail("Publique a obra e confira título e ano antes de gerar o DOI.");
 const r=await fetch(ORIGIN+"/editora/obras.json?doi="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(8000),redirect:"error"});
 if(!r.ok)fail("Catálogo público indisponível.");
 const v=JSON.parse(new TextDecoder().decode(await readBounded(r,8*1024*1024)));
 const publicBook=v.books?.find((x:any)=>x.isbn===book.isbn&&x.title===book.title&&x.documentUrl);
 if(!publicBook)fail("A obra ainda não está no catálogo público. Aguarde a sincronização do catálogo.");
 if(publicBook.records?.some((x:any)=>/\bdoi\b/i.test(x.label||"")&&!/cap[ií]tulo/i.test(x.label||"")))fail("Já há um registro DOI no catálogo público.");
}
function metadata(b:any,book:any,doi:string,batch:string){
 const people=b.contributors;
 if(!Array.isArray(people)||people.length<1||people.length>50)fail("Informe autores ou organizadores individualmente (até 50).");
 const type=b.bookType;
 if(!["monograph","edited_book"].includes(type)||!["pt","en","es"].includes(b.language)||!["electronic","print"].includes(b.media))fail("Selecione tipo de livro, idioma e formato do ISBN.");
 const contrib=people.map((p:any,i:number)=>{
  if(!p||typeof p.given!=="string"||typeof p.surname!=="string"||p.given.length>150||!p.surname.trim()||p.surname.length>150||!["author","editor"].includes(p.role))fail("Confira nome, sobrenome e função de cada pessoa.");
  const orcid=clean(p.orcid).replace(/^https:\/\/orcid\.org\//,"");
  if(orcid&&!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid))fail("ORCID inválido.");
  if(orcid){const digits=orcid.replace(/-/g,"");let sum=0;for(const d of digits.slice(0,15))sum=(sum+Number(d))*2;const check=(12-sum%11)%11;if(digits[15]!== (check===10?"X":String(check)))fail("Dígito verificador ORCID inválido.");}
  return '<person_name sequence="'+(i===0?"first":"additional")+'" contributor_role="'+p.role+'">'+(p.given.trim()?tag("given_name",p.given):"")+tag("surname",p.surname)+(orcid?tag("ORCID","https://orcid.org/"+orcid):"")+"</person_name>";
 }).join("");
 if(type==="monograph"&&!people.some((p:any)=>p.role==="author"))fail("Uma monografia deve ter pelo menos um autor.");
 if(type==="edited_book"&&!people.some((p:any)=>p.role==="editor"))fail("Uma coletânea deve ter pelo menos um organizador.");
 const email=Deno.env.get("UJN_CROSSREF_EMAIL")||"contato@ujn.ojsbr.com";
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail("E-mail de depósito inválido.");
 const edition=book.edition.match(/^\s*(\d{1,3})(?:[ªºa°.]|\s*edi[cç][aã]o)?\s*$/i)?.[1]||"";
 const version="4.8.0", ns="http://www.crossref.org/schema/"+version;
 return '<?xml version="1.0" encoding="UTF-8"?>\n<doi_batch xmlns="'+ns+'" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="'+version+'" xsi:schemaLocation="'+ns+' https://www.crossref.org/schemas/crossref'+version+'.xsd"><head>'+tag("doi_batch_id",batch)+tag("timestamp",Date.now())+"<depositor>"+tag("depositor_name","Editora UJN")+tag("email_address",email)+"</depositor>"+tag("registrant","Editora UJN")+"</head><body><book book_type=\""+type+'"><book_metadata language="'+b.language+'"><contributors>'+contrib+"</contributors><titles>"+tag("title",book.title)+"</titles>"+(edition?tag("edition_number",edition):"")+"<publication_date media_type=\""+b.media+"\">"+tag("year",book.year)+"</publication_date><isbn media_type=\""+b.media+'">'+book.isbn+"</isbn><publisher>"+tag("publisher_name","Editora UJN")+"</publisher><doi_data>"+tag("doi",doi)+tag("resource",book.url)+"</doi_data></book_metadata></book></body></doi_batch>";
}
Deno.serve(async req=>{
 if(req.headers.get("origin")!==ORIGIN)return new Response(null,{status:403,headers:{"Cache-Control":"no-store"}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method==="GET"){
  // Public lookup exposes only the confirmed, production DOI for a single ISBN.
  const isbn=new URL(req.url).searchParams.get("isbn")||"";
  if(!isbnValid(isbn))return out(422,{error:"ISBN inválido."});
  try{
   const qs=new URLSearchParams({isbn:"eq."+isbn,mode:"eq.production",state:"eq.registered",select:"doi",limit:"1"});
   const r=await fetch(U+"/rest/v1/ujn_editora_book_doi?"+qs,{headers:{apikey:K,authorization:"Bearer "+K},signal:AbortSignal.timeout(5000),redirect:"error"});
   if(!r.ok)return out(503,{error:"Registro indisponível."});
   const v=(await r.json())[0];
   return Response.json({doi:v?.doi||null},{headers:{...headers,"Cache-Control":"public, max-age=300"}});
  }catch{return out(503,{error:"Registro indisponível."});}
 }
 if(req.method!=="POST")return out(405,{error:"Método inválido."});
 try{
  const auth=await authorized(req);if(auth!==200)return out(auth,{error:"Acesso restrito à administração máster com segundo fator."});
  const b=JSON.parse(new TextDecoder().decode(await readBounded(new Response(req.body,{headers:{"content-length":req.headers.get("content-length")||"0"}}),32768)));
  if(!["inspect","preview","deposit","check"].includes(b.action)||typeof b.isbn!=="string"||!isbnValid(b.isbn))return out(422,{error:"Informe um ISBN-13 válido."});
  const book=await catalogBook(b.isbn), current=await db(b.isbn);
  const doi=prefix+"/ujn.b."+ (await hash("ujn-book-v1:"+b.isbn)).slice(0,24);
  const cfg=config();
  if(b.action==="inspect")return out(200,{book,doi:current?.doi||doi,current,config:cfg});
  if(b.action==="check"){
   if(!current)return out(404,{error:"Nenhum depósito local neste ambiente."});
   if(current.mode==="test")return out(200,{current,note:"Depósito de teste: confira o log do ambiente test.crossref.org. Não é um DOI ativo."});
   if(current.state==="registered")return out(200,{current});
   const work=await cr("works/"+encodeURIComponent(current.doi));
   if(!work)return out(200,{current,note:"Registro ainda não encontrado na API pública. Confira também o e-mail de processamento da Crossref."});
   const same=clean(work.DOI).toLowerCase()===current.doi.toLowerCase()&&bookTypes.has(work.type)&&work.ISBN?.some((x:any)=>norm(x)===b.isbn)&&clean(work.title?.[0])===current.title&&clean(work.URL||"")!==""&&(work.resource?.primary?.URL||"")===current.url;
   if(!same)return out(409,{error:"DOI encontrado, mas os metadados divergem. Confira o log oficial antes de qualquer ação."});
   const updated=await db(b.isbn,"PATCH",{state:"registered",updated_at:new Date().toISOString(),detail:"Metadados conferidos na Crossref REST API."});
   return out(200,{current:updated,note:"Registro localizado e metadados conferidos. O DOI confirmado fica disponível para a página pública do livro."});
  }
  if(current)return out(409,{error:"Já existe um depósito para este ISBN neste ambiente. Use Consultar situação."});
  if(book.existing.length)return out(409,{error:"Já há DOI cadastrado na planilha. Preserve o registro existente."});
  await published(book);
  if(b.expectedTitle!==book.title)return out(409,{error:"O título mudou. Reabra o livro e revise os dados."});
  const matches=await duplicates(book.isbn,doi);
  if(matches.length)return out(409,{error:"Possível DOI existente: "+matches.slice(0,5).map((x:any)=>x.doi).join(", ")+". Confira antes de gerar outro."});
  const batch="ujn-book-"+crypto.randomUUID(), xml=metadata(b,book,doi,batch);
  const reviewHash=await hash(JSON.stringify([book,b.contributors,b.bookType,b.language,b.media,cfg.mode,doi]));
  if(b.action==="preview")return out(200,{doi,xml,reviewHash,config:cfg});
  if(!cfg.enabled)return out(409,{error:"Depósito desabilitado: configure as credenciais e o ambiente Crossref no servidor."});
  if(b.confirm!==true||b.reviewHash!==reviewHash)return out(409,{error:"Revise novamente o XML antes de confirmar."});
  const rec=await db(b.isbn,"POST",{isbn:b.isbn,doi,state:"sending",batch_id:batch,xml,title:book.title,url:book.url,mode:cfg.mode});
  if(!rec)throw Error("database");
  let state="unknown",detail="Resposta não confirmada. Não repita o depósito; confira o log oficial.";
  try{
   const form=new FormData();form.set("operation","doMDUpload");form.set("login_id",Deno.env.get("UJN_CROSSREF_LOGIN")!);form.set("login_passwd",Deno.env.get("UJN_CROSSREF_PASSWORD")!);form.set("fname",new Blob([xml],{type:"application/xml"}),batch+".xml");
   const endpoint=cfg.mode==="production"?"https://doi.crossref.org/servlet/deposit":"https://test.crossref.org/servlet/deposit";
   const r=await fetch(endpoint,{method:"POST",body:form,signal:AbortSignal.timeout(20000),redirect:"error"});
   if(r.ok){state="submitted";detail="HTTP "+r.status+": recebido pelo endpoint; aguarde confirmação do processamento.";}else detail="HTTP "+r.status+": confira o log oficial; depósito não confirmado.";
   await r.body?.cancel();
  }catch{/* Never auto-retry a deposit with unknown outcome. */}
  const updated=await db(b.isbn,"PATCH",{state,detail,updated_at:new Date().toISOString()});
  return out(200,{current:updated,note:detail});
 }catch(err){const msg=err instanceof Error?err.message:"";const allowed=/^(Cadastro editorial|ISBN não|Publique a obra|Catálogo público|A obra ainda|Já há|Crossref indisponível|Não foi possível excluir|Informe autores|Selecione tipo|Confira nome|ORCID inválido|Dígito verificador|Uma monografia|Uma coletânea|E-mail de depósito|Já existe um depósito)/.test(msg);return out(allowed?422:503,{error:allowed?msg:"Operação DOI indisponível. Nenhum novo envio deve ser repetido sem conferir o histórico."});}
});
