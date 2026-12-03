const API="https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-editora-native-documents";
const e=id=>document.getElementById(id),mode=document.body.dataset.mode;
let objectURL='',digest='',busy=false;
function status(t){e('message').textContent=t;}
function clear(){if(e('legacy-help'))e('legacy-help').hidden=true;if(objectURL)URL.revokeObjectURL(objectURL);objectURL='';digest='';e('result').hidden=true;e('download').hidden=true;e('download').removeAttribute('href');e('compare').hidden=true;e('details').replaceChildren();e('compare-status').textContent='';}
function detail(k,v){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=k;dd.textContent=v||'—';e('details').append(dt,dd);}
e('code').addEventListener('input',clear);
e('lookup').addEventListener('submit',async event=>{
 event.preventDefault();if(busy)return;clear();const code=e('code').value.trim().replace(/[\s-]/g,'');
 if(!/^[a-fA-F0-9]{32}$/.test(code)){status('Confira o código de 32 caracteres.');return;}
 busy=true;e('submit').disabled=true;e('code').disabled=true;status('Consultando o registro seguro…');
 try{
 const r=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:mode,code}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(35000)});
 if(!r.ok){const b=await r.json().catch(()=>({}));throw Error(b.error||'Consulta indisponível.');}
 if(mode==='download'){
 if(!r.headers.get('content-type')?.startsWith('application/pdf'))throw Error('Resposta inválida.');
 const blob=await r.blob();if(blob.size<5||blob.size>10*1024*1024)throw Error('Arquivo inválido.');
 const name=r.headers.get('content-disposition')?.match(/filename="(UJN-ORC-(?:AUTO-)?\d{8}-[A-F0-9]{12}\.pdf)"/)?.[1]||'orcamento-ujn.pdf';
 objectURL=URL.createObjectURL(blob);e('download').href=objectURL;e('download').download=name;e('download').hidden=false;e('result').hidden=false;status('PDF original localizado e integridade conferida.');
 }else{
 const v=await r.json();detail('Protocolo',v.protocol);detail('Emissão',v.issued);detail('Validade comercial',v.validity);detail('Situação',v.status);detail('SHA-256',v.sha256);digest=v.sha256;e('compare').hidden=false;e('result').hidden=false;status('Registro localizado. Compare o PDF para verificar sua integridade.');
 }
 }catch(err){status(err.message||'Consulta indisponível.');if(mode==='download'&&e('legacy-download')?.href)e('legacy-help').hidden=false;}finally{busy=false;e('submit').disabled=false;e('code').disabled=false;}
});
e('compare-button').onclick=async()=>{const f=e('file').files[0];if(!f||!digest||f.size>10*1024*1024){e('compare-status').textContent='Selecione um PDF de até 10 MB.';return;}try{const h=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');e('compare-status').textContent=h===digest?'O arquivo corresponde ao original registrado.':'O arquivo não corresponde ao original registrado.';}catch{e('compare-status').textContent='Não foi possível conferir o arquivo.';}};
if(mode==='download'){const initial=location.hash.slice(1);if(/^[a-fA-F0-9]{32}$/.test(initial)){e('code').value=initial;history.replaceState(null,'',location.pathname);}}
if(mode==='verify'){const code=new URLSearchParams(location.search).get('c');if(code&&/^[a-fA-F0-9]{32}$/.test(code))e('code').value=code;}
if(mode==='download'){try{const r=await fetch('/editora/config.json',{cache:'no-store'});const c=await r.json();if(/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(c.quoteDownloadScriptUrl||''))e('legacy-download').href=c.quoteDownloadScriptUrl;}catch{}}
try{const r=await fetch(API,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});const v=await r.json();if(!r.ok||v.enabled!==true)throw Error();e('submit').disabled=false;status('Serviço disponível.');if(e('code').value)e('lookup').requestSubmit();}catch{status('Consulta temporariamente indisponível.');if(mode==='download'&&e('legacy-download')?.href)e('legacy-help').hidden=false;}
