// UJN DL 1 — projeto independente, somente recuperação de PDFs.
// Não contém administração, emissão, envio de avisos ou credenciais do Brain.
const DOWNLOAD_HEADERS_=['Código','Protocolo','Emissão','Validade','Situação','SHA-256','PDF privado','Dados privados'];
function doGet(){return HtmlService.createHtmlOutput(DOWNLOAD_HTML_).setTitle('Recuperar PDF | Editora UJN').addMetaTag('viewport','width=device-width,initial-scale=1');}
function downloadSheet_(){
  const id=PropertiesService.getScriptProperties().getProperty('EDITORIAL_SPREADSHEET_ID');
  if(!id)throw Error('Serviço de recuperação ainda não configurado.');
  const s=SpreadsheetApp.openById(id).getSheetByName('Cotações e orçamentos');
  if(!s||DOWNLOAD_HEADERS_.some((x,i)=>s.getRange(1,1,1,8).getDisplayValues()[0][i]!==x))throw Error('Registro editorial indisponível.');
  return s;
}
function limitDownload_(){
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{const p=PropertiesService.getScriptProperties(),key='UJN_DL_DAILY',day=Utilities.formatDate(new Date(),'America/Sao_Paulo','yyyy-MM-dd');let v={day,count:0};try{const old=JSON.parse(p.getProperty(key)||'null');if(old?.day===day)v=old;}catch(e){}if(v.count>=500)throw Error('Limite diário atingido. Contate a Editora.');v.count++;p.setProperty(key,JSON.stringify(v));}finally{lock.releaseLock();}
}
function normalizeDownload_(input){return String(input?.code||'').trim().toUpperCase().replace(/[\s-]/g,'');}
function downloadIssuedQuote(input){
  const code=normalizeDownload_(input);
  const unavailable='Código inválido, documento revogado ou indisponível.';
  if(!/^[A-F0-9]{32}$/.test(code))throw Error(unavailable);
  limitDownload_();
  const sheet=downloadSheet_();if(sheet.getLastRow()<2)throw Error(unavailable);
  const matches=sheet.getRange(2,8,sheet.getLastRow()-1,1).createTextFinder('"downloadCode":"'+code+'"').matchCase(true).matchEntireCell(false).findAll();
  if(matches.length!==1)throw Error(unavailable);
  try{
    const v=sheet.getRange(matches[0].getRow(),1,1,8).getDisplayValues()[0],d=JSON.parse(v[7]);
    if(d.downloadCode!==code||v[4]!=='Emitido'||!v[6]||!/^[a-f0-9]{64}$/.test(v[5])||!/^UJN-ORC-(?:AUTO-)?\d{8}-[A-F0-9]{12}$/.test(v[1]))throw Error('Registro inválido');
    const f=DriveApp.getFileById(v[6]);if(f.isTrashed()||f.getMimeType()!=='application/pdf')throw Error('Arquivo indisponível');
    const bytes=f.getBlob().getBytes();
    if(bytes.length<5||bytes.length>10*1024*1024)throw Error('Tamanho inválido');
    const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(b=>(b&255).toString(16).padStart(2,'0')).join('');
    if(hash!==v[5])throw Error('Integridade divergente');
    // Recheck status and token after reading original bytes, so a revocation or rotation is respected.
    const current=sheet.getRange(matches[0].getRow(),1,1,8).getDisplayValues()[0];
    if(current[4]!=='Emitido'||current[5]!==v[5]||current[6]!==v[6]||JSON.parse(current[7]).downloadCode!==code)throw Error('Registro alterado');
    return {protocol:v[1],expiry:v[3],pdfBase64:Utilities.base64Encode(bytes)};
  }catch(e){console.warn('Consulta de PDF não concluída; detalhe: '+e.name);throw Error(unavailable);}
}

const DOWNLOAD_HTML_="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><base target=\"_top\"><title>Baixar orçamento | Editora UJN</title><style>body{margin:0;background:#f8f6ef;color:#1a2a3b;font:16px/1.6 system-ui}main{max-width:650px;margin:24px auto;padding:24px;background:#fff;border:1px solid #d8d9d4;border-radius:12px}h1{color:#123a66}input,button,a.btn{font:inherit;padding:12px;border-radius:6px}input{display:block;width:100%;box-sizing:border-box;border:1px solid #aab5c0;margin:8px 0 12px}button,a.btn{background:#123a66;color:white;border:0;cursor:pointer;font-weight:650;text-decoration:none}button:disabled{opacity:.6}a{color:#123a66}#status{overflow-wrap:anywhere}[hidden]{display:none!important}@media(max-width:700px){main{margin:12px}}</style></head><body><main><img src=\"https://publisherujn.com/assets/ujn-logo.png\" width=\"54\" alt=\"Editora UJN\"><h1>Baixar orçamento emitido</h1><p>Informe o código privado recebido no WhatsApp ou no e-mail. O arquivo será o PDF original registrado pela Editora, sem senha de edição.</p><form id=\"lookup\"><label for=\"code\">Código de download</label><input id=\"code\" name=\"code\" required maxlength=\"45\" autocomplete=\"off\" autocapitalize=\"characters\" spellcheck=\"false\" placeholder=\"XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX\"><button id=\"find\" type=\"submit\">Localizar orçamento</button></form><p id=\"status\" role=\"status\" aria-live=\"polite\"></p><a id=\"pdf\" class=\"btn\" hidden download>Baixar PDF original</a><p>Não compartilhe o código com terceiros. O código de download é diferente do código de autenticidade do documento.</p><p><a href=\"https://publisherujn.com/editora/orcamento/\" target=\"_top\">Voltar à Central de Orçamentos</a> · <a href=\"mailto:contato@ujn.ojsbr.com\">Atendimento</a></p><p style=\"font-size:.8rem;color:#526174\">Recuperação independente · UJN DL 1</p></main><script>(()=>{const el=id=>document.getElementById(id);let objectUrl='';function clear(){if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl='';el('pdf').hidden=true;el('pdf').removeAttribute('href');}el('code').oninput=clear;el('lookup').onsubmit=e=>{e.preventDefault();clear();const code=el('code').value.trim().toUpperCase().replace(/[\\s-]/g,'');if(!/^[A-F0-9]{32}$/.test(code)){el('status').textContent='Confira o código de download recebido.';return;}el('find').disabled=true;el('code').disabled=true;el('status').textContent='Conferindo o código e a integridade do documento…';const finish=()=>{el('find').disabled=false;el('code').disabled=false;};google.script.run.withSuccessHandler(v=>{finish();try{const bytes=Uint8Array.from(atob(v.pdfBase64),c=>c.charCodeAt(0));objectUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=el('pdf');a.href=objectUrl;a.download=v.protocol+'.pdf';a.target='_self';a.hidden=false;el('status').textContent='Orçamento localizado: '+v.protocol+' · validade comercial '+v.expiry;}catch(err){el('status').textContent='Não foi possível preparar o download.';}}).withFailureHandler(err=>{finish();el('status').textContent=err.message||'Documento indisponível.';}).downloadIssuedQuote({code});};if(typeof google.script.url?.getLocation==='function'){google.script.url.getLocation(location=>{const initial=String(location.hash||'').replace(/^#/,'').toUpperCase();if(/^[A-F0-9]{32}$/.test(initial)&&!el('code').value){el('code').value=initial;el('lookup').requestSubmit();}});}})();</script></body></html>";
