const ROOT="https://jufnkfyvqgkrxsbctqqk.supabase.co",KEY="sb_publishable_Gw7GOqQKaGan1a-RnvHDhw_ePj9JLYY",CALLBACK='https://publisherujn.com/editora/login/',PKCE='ujn-editora-pkce-v1';
const e=id=>document.getElementById(id),status=t=>e('status').textContent=t;
let access='',factor='',records=[],moduleRecords=[],activeModule='quotes',busy=false,timer=null,sessionEpoch=0,receiptAvailable=true;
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
function wipe(){document.getElementById('doi-dialog')?.remove();sessionEpoch++;access='';factor='';records=[];moduleRecords=[];activeModule='quotes';clearTimeout(timer);e('module-rows').replaceChildren();e('private-code').textContent='';e('private-code-panel').hidden=true;e('dashboard').hidden=true;e('mfa-panel').hidden=true;e('login-panel').hidden=false;e('logout').hidden=true;clearQr();e('otp').value='';e('search').value='';e('rows').replaceChildren();}
async function logout(){try{if(access)await auth('/logout?scope=local','POST');}catch{}finally{wipe();status('Sessão desta central encerrada.');}}
function acceptSession(v){if(typeof v.access_token!=='string')throw Error('Sessão inválida.');access=v.access_token;clearTimeout(timer);timer=setTimeout(()=>{void logout();},Math.min(900,Number(v.expires_in)||900)*1000);}
async function load(){
 const v=await adminRequest({action:'overview'});if(v.readOnly!==true||!Array.isArray(v.records))throw Error('Resposta inválida.');receiptAvailable=v.receiptAvailable!==false;
 for(const k of ['issued','review','contacts','unconfirmedEmail'])e(k).textContent=v[k]??'—';
 records=v.records;e('dashboard').hidden=false;e('mfa-panel').hidden=true;e('login-panel').hidden=true;e('logout').hidden=false;clearQr();
 await showModule(activeModule);status('Sessão máster autenticada. Consulta protegida por segundo fator. '+(v.total>records.length?'Exibindo os '+records.length+' registros mais recentes.':''));
}

async function adminRequest(payload,pdf=false){
 const epoch=sessionEpoch;
 const r=await fetch(ROOT+'/functions/v1/ujn-editora-native-admin',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+access,apikey:KEY},body:JSON.stringify(payload),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
 if(epoch!==sessionEpoch||!access)throw Error('Sessão encerrada.');
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error(v.error||'Operação indisponível ('+r.status+').');}
 if(pdf){if(!r.headers.get('content-type')?.startsWith('application/pdf'))throw Error('Documento inválido.');const b=await r.blob();if(epoch!==sessionEpoch||!access)throw Error('Sessão encerrada.');return b;}
 const v=await r.json();if(epoch!==sessionEpoch||!access)throw Error('Sessão encerrada.');return v;
}
const money=c=>Number.isSafeInteger(c)?(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'—';
const localDate=s=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
const state=n=>n.read_at?'Lida':n.delivered_at?'Entregue':n.failed_at?'Falha de entrega':n.sent_at?'Enviada':n.state==='ACCEPTED'?'Aceita pela Meta':n.state==='PROCESSING'?'Processando':n.state==='REJECTED'?'Rejeitada':'Não confirmada';
function noticeText(r){return (r.notices||[]).map(n=>(n.event_kind==='ISSUED'?'Emissão':n.event_kind==='DOWNLOAD_READY'?'Código':n.event_kind==='RECEIVED'?'Solicitação':n.event_kind.startsWith('REMINDER_')?'Lembrete':n.event_kind)+': '+state(n)+' '+localDate(n.read_at||n.delivered_at||n.failed_at||n.sent_at||n.accepted_at)).join('\n')||[r.wa==='ACCEPTED'?'Aceita pela Meta (registro anterior)':r.wa,r.downloadNotice].filter(Boolean).join(' · ')||'Não conferido';}
function cell(tr,value){const td=document.createElement('td');td.textContent=value||'—';const headers=activeModule==='quotes'?e('quote-table').querySelectorAll('thead th'):e('module-head').children;td.dataset.label=headers[tr.children.length]?.textContent||'';tr.append(td);return td;}
function link(parent,label,url){if(!url)return;try{const u=new URL(url,location.origin);if(u.protocol!=='https:'||u.username||u.password)return;const a=document.createElement('a');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;parent.append(a);}catch{}}
function action(parent,label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy;b.onclick=async()=>{if(busy||!access)return;setBusy(true);try{await fn();}catch(err){status(err.message);}finally{setBusy(false);}};parent.append(b);}
function saveBlob(blob,name){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),10000);}
function filtered(rows){const q=e('search').value.trim().toLocaleLowerCase('pt-BR');return rows.filter(r=>Object.values(r).filter(x=>typeof x==='string').join(' ').toLocaleLowerCase('pt-BR').includes(q));}
function csvCell(v){let s=String(v??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function contactRows(){const m=new Map();for(const r of records){const key=[r.name?.trim().toLowerCase(),r.email?.trim().toLowerCase(),r.phone?.replace(/\D/g,'')].join('|');if(!r.name&&!r.email&&!r.phone)continue;const old=m.get(key);if(old){old.count++;continue;}m.set(key,{name:r.name,email:r.email,phone:r.phone,protocol:r.protocol,count:1});}return [...m.values()];}
function selected(){return filtered(activeModule==='quotes'?records:activeModule==='contacts'?contactRows():moduleRecords);}
function render(){
 const rows=selected();e('count').textContent=rows.length+' registros encontrados.';e('private-code-panel').hidden=true;e('private-code').textContent='';
 const body=e('rows'),mod=e('module-rows');body.replaceChildren();mod.replaceChildren();
 if(activeModule==='quotes'){
  for(const r of rows){const tr=document.createElement('tr');for(const value of [r.protocol+'\n'+(r.subject||''),r.name,[r.email,r.phone].filter(Boolean).join('\n'),money(r.total),r.status+'\n'+(r.origin||'')+'\nValidade: '+(r.expiry||'—'),noticeText(r),r.mail||'Não conferido',r.weekly?'Programados':'Não programados'])cell(tr,value);
   const ops=cell(tr,'');ops.textContent='';ops.className='ops';
   if(r.hasPdf)action(ops,'Baixar PDF original',async()=>{const b=await adminRequest({action:'pdf',protocol:r.protocol},true);saveBlob(b,r.protocol+'.pdf');status('PDF original conferido pelo SHA-256.');});
   if(r.hasCode&&r.status==='Emitido')action(ops,'Consultar código privado',async()=>{const v=await adminRequest({action:'download_code',protocol:r.protocol});e('private-code').textContent=v.code;e('private-code-panel').hidden=false;e('private-code-panel').scrollIntoView({block:'nearest'});});
   link(ops,'Verificar autenticidade',r.verification);(r.attachments||[]).forEach((u,i)=>link(ops,'Anexo '+(i+1),u));body.append(tr);
  }
 }else{
  const cols=activeModule==='contacts'?['Nome','E-mail','WhatsApp','Último protocolo','Orçamentos']:activeModule==='books'?['ISBN','Obra','Autoria','Categoria','Ano','Situação','Arquivos / registros']:['Protocolo','Recebido','Nome','E-mail / WhatsApp','Título','Situação','Custeio','Arquivos'];
  e('module-head').replaceChildren();for(const x of cols){const th=document.createElement('th');th.textContent=x;e('module-head').append(th);}
  for(const r of rows){const tr=document.createElement('tr');
   if(activeModule==='contacts'){[r.name,r.email,r.phone,r.protocol,String(r.count)].forEach(x=>cell(tr,x));}
   else if(activeModule==='books'){[r.isbn,r.title,r.authors,r.category,r.year,r.status].forEach(x=>cell(tr,x));const ops=cell(tr,'');ops.textContent='';ops.className='ops';link(ops,'PDF',r.document);link(ops,'Capa',r.cover);link(ops,'Página',r.page);for(const z of r.records||[]){link(ops,z.label+' '+z.code,z.url||z.document);}if(r.isbn)action(ops,(r.records||[]).some(z=>/\bdoi\b/i.test(z.label||''))?'Consultar DOI':'Gerar / consultar DOI',()=>openDoi(r));}
   else{[r.protocol,r.date,r.name,[r.email,r.phone].filter(Boolean).join('\n'),r.title,r.status,r.amount].forEach(x=>cell(tr,x));const ops=cell(tr,'');ops.textContent='';ops.className='ops';link(ops,'Documento original',r.document);link(ops,'QR Pix',r.pix);}
   mod.append(tr);
  }
 }
}
async function showModule(kind){
 if(!['quotes','contacts','books','submissions'].includes(kind))return;
 activeModule=kind;moduleRecords=[];e('search').value='';e('quote-table').hidden=kind!=='quotes';e('module-table').hidden=kind==='quotes';e('receipt-warning').hidden=kind!=='quotes'||receiptAvailable;e('module-title').textContent=({quotes:'Orçamentos',contacts:'Contatos de orçamentos',books:'Catálogo de obras',submissions:'Submissões de livros'})[kind];
 document.querySelectorAll('[data-module]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.module===kind)));
 render();
 if(kind==='books'||kind==='submissions'){const v=await adminRequest({action:kind});if(!Array.isArray(v.records))throw Error('Resposta inválida.');moduleRecords=v.records;render();if(v.total>v.records.length)status('Exibindo os '+v.records.length+' registros mais recentes.');}
}
document.querySelectorAll('[data-module]').forEach(b=>b.onclick=async()=>{if(busy||!access)return;setBusy(true);try{await showModule(b.dataset.module);}catch(err){status(err.message);}finally{setBusy(false);}});
e('export').onclick=()=>{if(!access)return;const rows=selected(),keys=activeModule==='quotes'?['protocol','name','email','phone','total','status','origin','date','expiry','wa','mail','weekly']:activeModule==='contacts'?['name','email','phone','protocol','count']:activeModule==='books'?['isbn','title','authors','category','year','status']:['protocol','date','name','email','phone','title','status','amount'];const csv=[keys.map(csvCell).join(';'),...rows.map(r=>keys.map(k=>csvCell(r[k])).join(';'))].join('\r\n');saveBlob(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}),'ujn-'+activeModule+'.csv');};
e('hide-code').onclick=()=>{e('private-code-panel').hidden=true;e('private-code').textContent='';};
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

async function doiRequest(payload){
 const epoch=sessionEpoch;
 const r=await fetch(ROOT+'/functions/v1/ujn-editora-book-doi',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+access,apikey:KEY},body:JSON.stringify(payload),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(65000)});
 if(epoch!==sessionEpoch||!access)throw Error('Sessão encerrada.');
 const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Serviço DOI indisponível ('+r.status+').');return v;
}
async function openDoi(record){
 const isbn=String(record.isbn||'').replace(/[\s-]/g,'');
 const d=document.createElement('dialog');d.id='doi-dialog';d.className='doi-dialog';d.setAttribute('aria-labelledby','doi-heading');
 document.getElementById('doi-dialog')?.remove();document.querySelector('.native-admin').append(d);
 const make=(tag,text='',cls='')=>{const x=document.createElement(tag);x.textContent=text;if(cls)x.className=cls;return x;};
 const h=make('h2','Gerenciar DOI do livro');h.id='doi-heading';const top=make('div','','doi-top'),close=make('button','Fechar');close.type='button';close.onclick=()=>d.close();top.append(h,close);d.append(top);
 const info=make('div','','doi-summary'),notice=make('p','Consultando cadastro editorial…','doi-notice');notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');d.append(info,notice);
 d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
 let data;try{data=await doiRequest({action:'inspect',isbn});}catch(err){notice.textContent=err.message;return;}if(!d.isConnected)return;
 const {book,doi,current,config}=data;
 const detail=(label,value)=>{const x=make('p');x.append(make('strong',label+': '),document.createTextNode(value||'—'));info.append(x);};
 detail('Obra',book.title);detail('ISBN',book.isbn);detail('Autoria cadastrada',book.authors);detail('Ano',book.year);detail('Situação editorial',book.status);detail('Ambiente',config.mode==='production'?'Produção — registro oficial':'Teste — não gera DOI ativo');detail(current?'DOI reservado':'DOI sugerido',doi);
 link(info,'Abrir página pública do livro ↗',book.url);
 const panel=make('div','','doi-fields');d.append(panel);
 let working=false;
 const run=async fn=>{if(working||!access||!d.isConnected)return;working=true;panel.querySelectorAll('button,input,textarea,select').forEach(x=>x.disabled=true);try{await fn();}catch(err){if(d.isConnected)notice.textContent=err.message;}finally{working=false;panel.querySelectorAll('button,input,textarea,select').forEach(x=>x.disabled=false);}};
 const btn=(label,fn,cls='')=>{const b=make('button',label,cls);b.type='button';b.onclick=()=>run(fn);return b;};
 const displayCurrent=(v,note='')=>{
  panel.replaceChildren();
  const names={sending:'Envio iniciado — não repetir',submitted:'Recebido — aguardando processamento',unknown:'Resultado não confirmado — revisar log',registered:'Registrado na Crossref'};
  const p=make('p','Situação: '+(names[v.state]||v.state),'doi-state');panel.append(p,make('p','Lote: '+v.batch_id),make('p',v.detail||''));notice.textContent=note||'O registro só é ativo após confirmação na Crossref.';
  if(v.state==='registered'){link(panel,'https://doi.org/'+v.doi,'https://doi.org/'+v.doi);panel.append(make('p','O DOI confirmado é disponibilizado automaticamente na página pública do livro. A planilha permanece como fonte original do catálogo.'));const copy=btn('Copiar DOI',async()=>{await navigator.clipboard.writeText(v.doi);notice.textContent='DOI copiado.';});panel.append(copy);}
  else panel.append(btn('Consultar situação na Crossref',async()=>{const x=await doiRequest({action:'check',isbn});if(d.isConnected)displayCurrent(x.current,x.note);}));
 };
 if(current){displayCurrent(current);return;}
 if(book.existing.length){notice.textContent='DOI já cadastrado. Não será gerado outro identificador.';for(const x of book.existing){panel.append(make('p',x.code));link(panel,'Consultar registro ↗',x.url);}return;}
 if(!/^publicad[oa]$/i.test(book.status)){notice.textContent='O DOI só pode ser registrado após a publicação da obra no catálogo.';return;}
 notice.textContent=config.enabled?'Revise os metadados antes de depositar.':'Depósito bloqueado até configurar as credenciais Crossref no servidor. A revisão do XML já está disponível.';
 const fields=make('div','','doi-grid');panel.append(fields);
 const selectField=(label,values)=>{const l=make('label',label),s=document.createElement('select');for(const [v,t] of values){const o=make('option',t);o.value=v;s.append(o);}l.append(s);fields.append(l);return s;};
 const type=selectField('Tipo de obra',[['monograph','Monografia / livro autoral'],['edited_book','Coletânea / livro organizado']]);
 const language=selectField('Idioma',[['pt','Português'],['en','Inglês'],['es','Espanhol']]);
 const media=selectField('Formato do ISBN',[['','Selecione o formato'],['electronic','Eletrônico'],['print','Impresso']]);
 const section=make('section','','doi-contributors');section.append(make('h3','Autores e organizadores'),make('p','Confira os nomes com o cadastro acima. Separe nomes e sobrenomes; não inclua titulações acadêmicas.'));
 const people=make('div','','doi-people');section.append(people);panel.append(section);
 const addPerson=(suggestion='')=>{
  if(people.children.length>=50)return;
  const row=make('div','','doi-person');
  const field=(label,max)=>{const l=make('label',label),i=document.createElement('input');i.maxLength=max;i.autocomplete='off';l.append(i);row.append(l);return i;};
  const given=field('Nome(s)',150),surname=field('Sobrenome',150),roleLabel=make('label','Função'),role=document.createElement('select');
  for(const [v,t] of [['author','Autor(a)'],['editor','Organizador(a)']]){const o=make('option',t);o.value=v;role.append(o);}
  roleLabel.append(role);row.append(roleLabel);const orcid=field('ORCID (opcional)',45);
  const remove=make('button','Remover');remove.type='button';remove.onclick=()=>{row.remove();invalidate();};row.append(remove);row.read=()=>({given:given.value.trim(),surname:surname.value.trim(),role:role.value,orcid:orcid.value.trim()});people.append(row);
  const words=suggestion.trim().split(/\s+/);
  if(words.length>=2&&!suggestion.includes(',')){surname.value=words.pop();given.value=words.join(' ');}
 };
 const add=make('button','+ Adicionar pessoa');add.type='button';add.onclick=()=>{addPerson();invalidate();};section.append(add);
 const review=make('div','','doi-review');review.hidden=true;panel.append(review);
 let approved=null;
 function invalidate(){approved=null;review.hidden=true;review.replaceChildren();}
 panel.addEventListener('input',invalidate);panel.addEventListener('change',invalidate);
 const suggestions=book.authors.split(/;|\n/).map(x=>x.trim()).filter(Boolean);
 if(suggestions.length>0&&suggestions.length<=50&&suggestions.every(x=>!x.includes(',')&&x.split(/\s+/).length>=2)){
  suggestions.forEach(addPerson);section.append(make('p','Os nomes foram separados automaticamente como sugestão. Confirme sobrenomes compostos e a função de cada pessoa antes de depositar.'));
 }else addPerson();
 const payload=()=>({isbn,expectedTitle:book.title,bookType:type.value,language:language.value,media:media.value,contributors:Array.from(people.children,x=>x.read())});
 const preview=btn('Revisar e gerar XML',async()=>{
  invalidate();const p=payload();if(!p.media||!p.contributors.length||p.contributors.some(x=>!x.surname)){notice.textContent='Preencha formato, nome e sobrenome dos responsáveis.';return;}
  const v=await doiRequest({...p,action:'preview'});if(!d.isConnected)return;
  approved={...p,reviewHash:v.reviewHash};review.hidden=false;review.append(make('h3','Revisão do depósito'),make('p','DOI: '+v.doi),make('p','Prévia XML: conferência de campos e duplicidades. A validação definitiva ocorre no processamento Crossref.'));
  const pre=make('pre',v.xml,'doi-xml');review.append(pre);
  review.append(btn('Baixar XML de revisão',async()=>saveBlob(new Blob([v.xml],{type:'application/xml'}),'crossref-'+isbn+'.xml')));
  if(v.config.enabled){review.append(btn(v.config.mode==='production'?'Confirmar depósito oficial':'Confirmar depósito de teste',async()=>{
   if(!approved)return;
   if(!window.confirm(v.config.mode==='production'?'Confirmar registro oficial deste livro? A Crossref poderá cobrar pelo registro.':'Enviar somente ao ambiente de testes da Crossref?'))return;
   const result=await doiRequest({...approved,action:'deposit',confirm:true});if(d.isConnected)displayCurrent(result.current,result.note);
  },'primary'));}
  notice.textContent=v.config.enabled?'Metadados conferidos. Confirme somente após revisar.':'XML preparado. O depósito automático ainda está desabilitado.';
 },'primary');
 panel.insertBefore(preview,review);
}
