const ROOT="https://jufnkfyvqgkrxsbctqqk.supabase.co",KEY="sb_publishable_Gw7GOqQKaGan1a-RnvHDhw_ePj9JLYY",CALLBACK='https://publisherujn.com/editora/login/',PKCE='ujn-editora-pkce-v1';
const e=id=>document.getElementById(id),status=t=>e('status').textContent=t;
let access='',factor='',records=[],busy=false,timer=null;
// Render the Supabase enrollment QR only as an isolated SVG image.
function qrImage(value){
 if(typeof value!=='string'||value.length>250000)throw Error('QR Code indisponível.');
 let svg=value;
 const prefix=/^data:image\/svg\+xml(?:;charset=utf-8|;utf-8)?(?:;base64)?,/i;
 if(prefix.test(value)){
  const head=value.slice(0,value.indexOf(','));
  svg=value.slice(head.length+1);
  if(/;base64$/i.test(head))svg=atob(svg);
  else if(!svg.trimStart().startsWith('<'))svg=decodeURIComponent(svg);
 }
 if(!/^\s*(?:<\?xml[^?]*\?>\s*)?<svg(?:\s|>)/i.test(svg)||svg.length>250000)throw Error('QR Code indisponível.');
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
function clearQr(){e('mfa-qr').removeAttribute('src');e('secret-panel').hidden=true;}
e('mfa-qr').onerror=()=>{clearQr();status('Não foi possível exibir o QR Code. Encerre a sessão e tente novamente.');};

const b64=a=>btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
const validId=v=>typeof v==='string'&&/^[0-9a-f-]{36}$/i.test(v);
function setBusy(v){busy=v;document.querySelectorAll('button').forEach(b=>b.disabled=v);}
async function auth(path,method='GET',body){
 const h={apikey:KEY};if(access)h.Authorization='Bearer '+access;if(body!==undefined)h['Content-Type']='application/json';
 const r=await fetch(ROOT+'/auth/v1'+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error(r.status===429?'Muitas tentativas. Tente novamente mais tarde.':'Não foi possível concluir a autenticação ('+r.status+').');
 return r.status===204?{}:await r.json();
}
function wipe(){access='';factor='';records=[];clearTimeout(timer);e('dashboard').hidden=true;e('mfa-panel').hidden=true;e('login-panel').hidden=false;e('logout').hidden=true;clearQr();e('otp').value='';e('search').value='';e('rows').replaceChildren();}
async function logout(){try{if(access)await auth('/logout?scope=local','POST');}catch{}finally{wipe();status('Sessão desta central encerrada.');}}
function acceptSession(v){if(typeof v.access_token!=='string')throw Error('Sessão inválida.');access=v.access_token;clearTimeout(timer);timer=setTimeout(()=>{void logout();},Math.min(900,Number(v.expires_in)||900)*1000);}
async function load(){
 const r=await fetch(ROOT+'/functions/v1/ujn-editora-native-admin',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+access,apikey:KEY},body:JSON.stringify({action:'overview'}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('Acesso administrativo não autorizado ou temporariamente indisponível ('+r.status+').');
 const v=await r.json();if(v.readOnly!==true||!Array.isArray(v.records))throw Error('Resposta inválida.');
 for(const k of ['issued','review','contacts','unconfirmedEmail'])e(k).textContent=v[k]??'—';
 records=v.records;e('dashboard').hidden=false;e('mfa-panel').hidden=true;e('login-panel').hidden=true;e('logout').hidden=false;clearQr();
 render();status('Sessão máster autenticada. Consulta protegida por segundo fator. '+(v.total>records.length?'Exibindo os '+records.length+' registros mais recentes.':''));
}
function render(){
 const q=e('search').value.trim().toLowerCase(),rows=records.filter(r=>[r.protocol,r.name,r.email,r.phone].join(' ').toLowerCase().includes(q));const b=e('rows');b.replaceChildren();
 for(const r of rows){const tr=document.createElement('tr');const values=[r.protocol,r.name,[r.email,r.phone].filter(Boolean).join(' · '),Number.isSafeInteger(r.total)?(r.total/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'—',r.status,[r.wa,r.downloadNotice].filter(Boolean).join(' · '),r.mail||'Não conferido'];for(const value of values){const td=document.createElement('td');td.textContent=value||'—';tr.append(td);}b.append(tr);}
 e('count').textContent=rows.length+' registros encontrados.';
}
e('login').onclick=async()=>{if(busy)return;setBusy(true);try{const verifier=b64(crypto.getRandomValues(new Uint8Array(48))),challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));sessionStorage.setItem(PKCE,JSON.stringify({verifier,at:Date.now()}));const u=new URL(ROOT+'/auth/v1/authorize');u.search=new URLSearchParams({provider:'google',redirect_to:CALLBACK,code_challenge:challenge,code_challenge_method:'s256',prompt:'select_account'});location.assign(u.href);}catch{status('Não foi possível iniciar o login seguro.');setBusy(false);}};
async function prepare(){
 const u=await auth('/user');if(String(u.email).toLowerCase()!=='peas8810@gmail.com'||!u.email_confirmed_at){await logout();throw Error('Conta não autorizada para a Editora.');}
 e('login-panel').hidden=true;e('mfa-panel').hidden=false;e('logout').hidden=false;
 const f=(u.factors||[]).find(x=>x.factor_type==='totp'&&x.status==='verified'&&validId(x.id));
 factor=f?.id||'';e('enroll').hidden=!!factor;e('mfa-form').hidden=!factor;
 e('mfa-info').textContent=factor?'Informe o código do autenticador já cadastrado.':'Primeiro acesso: configure um aplicativo autenticador para sua conta.';
 status('Google autenticado. O segundo fator é obrigatório para consultar os dados.');if(factor)e('otp').focus();
}
e('enroll').onclick=async()=>{if(busy||!access)return;setBusy(true);try{const v=await auth('/factors','POST',{factor_type:'totp',friendly_name:'Editora UJN '+Date.now()});if(!validId(v.id))throw Error('Configuração indisponível.');const src=qrImage(v.totp?.qr_code);factor=v.id;e('mfa-qr').src=src;e('secret-panel').hidden=false;e('enroll').hidden=true;e('mfa-form').hidden=false;e('otp').focus();status('Escaneie o QR Code e confirme com o código temporário.');}catch(err){status(err.message);}finally{setBusy(false);}};
e('mfa-form').onsubmit=async ev=>{ev.preventDefault();if(busy||!access||!validId(factor))return;const code=e('otp').value.trim();if(!/^\d{6}$/.test(code))return;setBusy(true);try{const c=await auth('/factors/'+factor+'/challenge','POST',{});if(!validId(c.id))throw Error('Desafio indisponível.');const v=await auth('/factors/'+factor+'/verify','POST',{challenge_id:c.id,code});acceptSession(v);e('otp').value='';clearQr();await load();}catch(err){status(err.message);}finally{e('otp').value='';setBusy(false);}};
e('logout').onclick=logout;e('refresh').onclick=async()=>{if(busy)return;setBusy(true);try{await load();}catch(err){await logout();status(err.message);}finally{setBusy(false);}};e('search').oninput=render;
const query=new URLSearchParams(location.search),code=query.get('code');
if(code||query.has('error')||location.hash){history.replaceState(null,'',location.pathname);const saved=sessionStorage.getItem(PKCE);sessionStorage.removeItem(PKCE);if(code&&saved){setBusy(true);try{const p=JSON.parse(saved);if(typeof p.verifier!=='string'||Date.now()-p.at>600000||Date.now()<p.at)throw Error('Login expirado. Entre novamente.');acceptSession(await auth('/token?grant_type=pkce','POST',{auth_code:code,code_verifier:p.verifier}));await prepare();}catch(err){await logout();status(err.message);}finally{setBusy(false);}}else status('Login não concluído. Confira a configuração do endereço de retorno e entre novamente.');}
