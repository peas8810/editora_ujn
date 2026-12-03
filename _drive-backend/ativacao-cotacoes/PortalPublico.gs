// Projeto Apps Script público: emissão de orçamento em PDF e verificação, sem administração.
function verifyPage_(event){
  const p=HtmlService.createTemplate(VERIFY_HTML_);
  p.record=null;
  const code=String(event?.parameter?.code||'').toLowerCase();
  if(event?.parameter?.view==='quote-verify'&&/^[a-f0-9]{32}$/.test(code)){
    const id=PropertiesService.getScriptProperties().getProperty('EDITORIAL_SPREADSHEET_ID');
    if(!id)throw new Error('Verificador institucional não configurado.');
    const s=SpreadsheetApp.openById(id).getSheetByName('Cotações e orçamentos');
    if(s&&s.getLastRow()>1){
      const match=s.getRange(2,1,s.getLastRow()-1,1).createTextFinder(code).matchEntireCell(true).matchCase(true).findNext();
      if(match){
        // Não ler as colunas privadas de arquivo, dados pessoais ou valores.
        const v=s.getRange(match.getRow(),2,1,5).getDisplayValues()[0];
        const today=Utilities.formatDate(new Date(),'America/Sao_Paulo','yyyy-MM-dd');
        if(['Emitido','Revogado'].includes(v[3])&&/^[a-f0-9]{64}$/.test(v[4])){
          p.record={protocol:v[0],date:v[1],expiry:v[2],status:v[3]==='Revogado'?'Revogado':v[2]<today?'Autêntico — validade comercial expirada':'Autêntico — dentro da validade',hash:v[4],signer:v[0].startsWith('UJN-ORC-AUTO-')?'Editora UJN LTDA — emissão automática':'Pedro Emílio Amador Salomão'};
        }
      }
    }
  }
  return p.evaluate().setTitle('Verificação de orçamento | Editora UJN').addMetaTag('viewport','width=device-width, initial-scale=1');
}

const VERIFY_HTML_ = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Autenticidade | Editora UJN</title><style>body{margin:0;background:#f8f6ef;color:#1a2a3b;font:16px/1.6 system-ui,sans-serif}main{max-width:650px;margin:32px auto;padding:24px;background:white;border:1px solid #d8d9d4;border-radius:12px}h1{color:#123a66;font-size:1.6rem}code{overflow-wrap:anywhere}label{display:block;margin:20px 0}a{color:#123a66}img{width:55px}#result{font-weight:700}@media(max-width:700px){main{margin:12px}}</style></head><body><main><img src=\"https://publisherujn.com/assets/ujn-logo.png\" alt=\"Editora UJN\"><h1>Verificação de documento institucional</h1><? if(record){ ?><h2><?= record.status ?></h2><p>Protocolo: <strong><?= record.protocol ?></strong><br>Emissão: <?= record.date ?><br>Validade comercial: <?= record.expiry ?><br>Signatário: <?= record.signer ?><br>Emitente: Editora UJN LTDA</p><p>SHA-256 do PDF original: <code id=\"hash\"><?= record.hash ?></code></p><p>O código confirma o registro de emissão. Para verificar se o PDF não foi modificado, selecione o arquivo original abaixo. O arquivo é processado apenas neste navegador, sem envio à editora.</p><label>Comparar PDF <input id=\"file\" type=\"file\" accept=\"application/pdf,.pdf\"></label><p id=\"result\" role=\"status\"></p><script>document.getElementById('file').onchange=async e=>{const r=document.getElementById('result'),f=e.target.files[0];if(!f)return;try{if(f.size>30*1024*1024)throw new Error('Arquivo maior que 30 MB.');const bytes=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());const hex=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');r.textContent=hex===document.getElementById('hash').textContent.trim()?'PDF idêntico ao original registrado. Confira também a situação acima.':'PDF diferente do original registrado. Não confie nesta cópia.';}catch(err){r.textContent='Não foi possível comparar: '+err.message;}};</script><? }else{ ?><h2>Documento não localizado</h2><p>O código não corresponde a um documento registrado. Entre em contato com a Editora UJN.</p><? } ?><p>Esta verificação é institucional e não equivale a certificado ICP-Brasil.</p><a href=\"https://publisherujn.com/editora/\" target=\"_top\">Site oficial da Editora UJN</a></main></body></html>";

const QUOTE_TAB = 'Cotações e orçamentos';
const QUOTE_SIGNER = 'Pedro Emílio Amador Salomão';
const QUOTE_HEADERS = ['Código','Protocolo','Emissão','Validade','Situação','SHA-256','PDF privado','Dados privados'];
const QUOTE_PLANS = [['Essencial',50],['Standard',100],['Profissional',150],['Avançado',200],['Premium',300],['Especial',400]];
const QUOTE_EXTRA = ['ISBN adicional','Ficha catalográfica avulsa','Código de barras adicional','DOI por livro','DOI por capítulo','Capa exclusiva','Relatório de similaridade textual','Conversão para EPUB','Certificado individual de autoria','Declaração individual adicional','Publicação prioritária','Renovação anual da hospedagem'];
function quoteNorm_(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function publicPrices_(){
  const html=UrlFetchApp.fetch('https://publisherujn.com/editora/planos/',{muteHttpExceptions:false}).getContentText();
  const prices={};
  for(const m of html.matchAll(/<tr>\s*<th[^>]*>([^<]+)<\/th>\s*(.*?)<\/tr>/gs)){
    const p=m[2].match(/R\$\s*([\d.]+,\d{2})/);
    if(p) prices[m[1].trim()]=Math.round(Number(p[1].replace(/\./g,'').replace(',','.'))*100);
  }
  const names=QUOTE_PLANS.map(p=>p[0]).concat(QUOTE_EXTRA);
  if(names.some(n=>!Number.isSafeInteger(prices[n])||prices[n]<=0))throw new Error('Tabela pública alterada ou indisponível. Confira os preços antes de emitir.');
  return names.map(n=>({name:n,cents:prices[n]}));
}
function quoteFolder_(){
  const p=PropertiesService.getScriptProperties(), id=p.getProperty('QUOTE_PRIVATE_FOLDER_ID');
  const f=id?DriveApp.getFolderById(id):DriveApp.createFolder('Editora UJN - Cotações privadas');
  if(f.getSharingAccess()!==DriveApp.Access.PRIVATE || f.getEditors().some(u=>u.getEmail()!==Session.getEffectiveUser().getEmail()) || f.getViewers().length)throw new Error('A pasta de cotações deve ser privada.');
  if(!id)p.setProperty('QUOTE_PRIVATE_FOLDER_ID',f.getId());
  return f;
}
function quoteSheet_(create){
  const id=PropertiesService.getScriptProperties().getProperty('EDITORIAL_SPREADSHEET_ID');
  if(!id)throw new Error('Planilha editorial não configurada.');
  const ss=SpreadsheetApp.openById(id);
  let s=ss.getSheetByName(QUOTE_TAB);
  if(!s&&create)throw new Error('Atendimento automático ainda não configurado pela Editora.');
  if(s&&QUOTE_HEADERS.some((v,i)=>s.getRange(1,1,1,QUOTE_HEADERS.length).getDisplayValues()[0][i]!==v))throw new Error('Cabeçalhos de cotações inválidos.');
  return s;
}
function quoteFiles_(form){
  return ['source1','source2','source3'].map(k=>form[k]).filter(b=>b&&typeof b.getBytes==='function'&&b.getName()).map(b=>{
    const t=String(b.getContentType()).toLowerCase(), a=b.getBytes();
    const s=a.slice(0,12).map(v=>String.fromCharCode(v&255)).join('');
    const ok=(t==='application/pdf'&&s.startsWith('%PDF-'))||
      (t==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'&&s.startsWith('PK'))||
      (t==='image/png'&&s.startsWith('\x89PNG\r\n\x1a\n'))||
      (t==='image/jpeg'&&s.startsWith('\xff\xd8\xff'))||
      (t==='text/plain'&&!a.slice(0,4096).includes(0));
    if(!ok||a.length>8*1024*1024||!a.length)throw new Error('Use PDF, DOCX, PNG, JPG ou TXT de até 8 MB por arquivo.');
    return b;
  });
}
function publicAnalyze_(form){
  const description=field_(form.request,12000,'a solicitação');
  const files=quoteFiles_(form), warnings=[], extracted=[];
  if(!description&&!files.length)throw new Error('Descreva a solicitação ou anexe documentos.');
  for(const b of files){
    let id;
    try{
      if(b.getContentType()==='text/plain')extracted.push(b.getDataAsString('UTF-8').slice(0,25000));
      else{
        const created=Drive.Files.create({name:'UJN - leitura temporária '+Utilities.getUuid(),mimeType:'application/vnd.google-apps.document'},b,{fields:'id',ocrLanguage:'pt'});
        id=created.id;
        const t=DocumentApp.openById(id).getBody().getText().trim();
        if(!t)warnings.push('Sem texto extraído: '+b.getName());
        extracted.push(t.slice(0,25000));
      }
    }catch(e){warnings.push('Falha de leitura: '+b.getName()+'. Transcreva a solicitação manualmente.');}
    finally{if(id)cleanup_(()=>DriveApp.getFileById(id).setTrashed(true));}
  }
  const source=[description,...extracted].filter(Boolean).join('\n\n').slice(0,40000), norm=quoteNorm_(source);
  const prices=Object.fromEntries(publicPrices_().map(p=>[p.name,p.cents])), items=[];
  const pages=[...norm.matchAll(/\b(\d{1,4})\s*(?:paginas?|pags?\.?)\b/g)].map(m=>Number(m[1])).filter(n=>n>0);
  const distinct=[...new Set(pages)];
  if(distinct.length===1 && /\b(livro|obra|publicacao|ebook|e-book)\b/.test(norm)){
    const plan=QUOTE_PLANS.find(p=>p[1]>=distinct[0]);
    if(plan)items.push({name:'Publicação digital — '+plan[0]+' ('+distinct[0]+' páginas)',qty:1,cents:prices[plan[0]]});
    else warnings.push('Obra acima de 400 páginas: preço sob consulta.');
  }else if(distinct.length>1)warnings.push('Múltiplas contagens de páginas: escolha os planos manualmente.');
  else if(/\b(livro|obra|publicacao|ebook|e-book)\b/.test(norm))warnings.push('Informe o número de páginas para selecionar o plano.');
  const rules=[
    ['DOI por capítulo',/\bdoi\s+(?:por|de|para cada)\s+capitulo\b/],
    ['DOI por livro',/\bdoi\s+(?:por|do|de|para o)\s+livro\b/],
    ['ISBN adicional',/\bisbn\s+adicional\b/],
    ['Ficha catalográfica avulsa',/\bficha\s+catalografica\s+avulsa\b/],
    ['Código de barras adicional',/\bcodigo\s+de\s+barras\s+adicional\b/],
    ['Capa exclusiva',/\bcapa\s+(?:exclusiva|personalizada)\b/],
    ['Relatório de similaridade textual',/\brelatorio\s+de\s+similaridade\b/],
    ['Conversão para EPUB',/\bepub\b/],
    ['Certificado individual de autoria',/\bcertificado\s+individual\b/],
    ['Declaração individual adicional',/\bdeclaracao\s+individual\s+adicional\b/],
    ['Publicação prioritária',/\bpublicacao\s+prioritaria\b/],
    ['Renovação anual da hospedagem',/\brenovacao\s+(?:anual\s+)?da\s+hospedagem\b/]
  ];
  for(const [name,re] of rules)if(re.test(norm))items.push({name,qty:1,cents:prices[name]});
  if(/\b(colecao|colecoes|volumes|capitulos|impressao|traducao|revisao|normalizacao|diagramacao)\b/.test(norm))warnings.push('Há possíveis volumes, quantidades ou serviços personalizados. Confira inclusões, quantidades e preços; não foram presumidos.');
  if(!items.length)warnings.push('Nenhum item tarifado identificado com segurança. Adicione itens e valores manualmente.');
  warnings.push('Sugestão por regras, não interpretação integral por IA. Revise o texto extraído, quantidades, itens inclusos e condições antes de assinar.');
  return {source,items,warnings};
}
function quoteHash_(bytes){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(b=>(b&255).toString(16).padStart(2,'0')).join('');}
function quoteMoney_(c){return 'R$ '+(c/100).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
function quoteDay_(d){return Utilities.formatDate(d,'America/Sao_Paulo','yyyy-MM-dd');}
function quoteDisplayDay_(d){return d.split('-').reverse().join('/');}

// QR Code Model 2, versão 5-L, byte mode, máscara 0, PNG local sem serviço externo.
function quoteQrMatrix_(value){
  const bytes=Array.from(value).map(c=>c.charCodeAt(0));
  if(bytes.length>106||bytes.some(c=>c>127))throw new Error('URL de validação excede a capacidade do QR.');
  const bits=[],push=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);};
  push(4,4);push(bytes.length,8);bytes.forEach(b=>push(b,8));push(0,Math.min(4,864-bits.length));
  while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>a*2+b,0));
  for(let i=0;data.length<108;i++)data.push(i%2?17:236);
  const mul=(x,y)=>{let z=0;while(y){if(y&1)z^=x;y>>>=1;x<<=1;if(x&256)x^=285;}return z;};
  let gen=[1],root=1;
  for(let i=0;i<26;i++){let next=Array(gen.length+1).fill(0);gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=mul(g,root);});gen=next;root=mul(root,2);}
  const remainder=data.concat(Array(26).fill(0));
  for(let i=0;i<data.length;i++){const factor=remainder[i];for(let j=0;j<gen.length;j++)remainder[i+j]^=mul(gen[j],factor);}
  const stream=data.concat(remainder.slice(108)).flatMap(b=>Array.from({length:8},(_,j)=>(b>>>(7-j))&1));
  const n=37,m=Array.from({length:n},()=>Array(n).fill(null));
  const set=(x,y,v)=>{if(x>=0&&y>=0&&x<n&&y<n)m[y][x]=!!v;};
  for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);}
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(30+dx,30+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
  const format=0x77c4,bit=i=>(format>>>i)&1;
  for(let i=0;i<=5;i++)set(8,i,bit(i));
  set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
  for(let i=9;i<15;i++)set(14-i,8,bit(i));
  for(let i=0;i<8;i++)set(n-1-i,8,bit(i));
  for(let i=8;i<15;i++)set(8,n-15+i,bit(i));
  set(8,n-8,true);
  let k=0,up=true;
  for(let right=n-1;right>=1;right-=2){if(right===6)right=5;
    for(let v=0;v<n;v++){const y=up?n-1-v:v;
      for(let j=0;j<2;j++){const x=right-j;if(m[y][x]===null){const b=k<stream.length?stream[k]:0;k++;m[y][x]=!!(b^((x+y)%2===0?1:0));}}
    }up=!up;
  }
  if(k!==1079)throw new Error('Falha interna na matriz QR.');
  return m;
}
function quoteQrPng_(value){
  const m=quoteQrMatrix_(value),scale=4,side=(m.length+8)*scale,raw=[];
  for(let y=0;y<side;y++){raw.push(0);for(let x=0;x<side;x++){const r=Math.floor(y/scale)-4,c=Math.floor(x/scale)-4;raw.push(r>=0&&c>=0&&r<m.length&&c<m.length&&m[r][c]?0:255);}}
  const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
  const crc=a=>{let c=0xffffffff;for(const b of a){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
  const chunk=(name,a)=>{const t=Array.from(name).map(c=>c.charCodeAt(0)).concat(a);return u32(a.length).concat(t,u32(crc(t)));};
  const z=[0x78,0x01];let a=1,b=0;for(const v of raw){a=(a+v)%65521;b=(b+a)%65521;}
  for(let p=0;p<raw.length;p+=65535){const block=raw.slice(p,p+65535),n=block.length;z.push(p+n===raw.length?1:0,n&255,n>>>8,(~n)&255,((~n)>>>8)&255,...block);}
  z.push(...u32((b<<16)|a));
  const png=[137,80,78,71,13,10,26,10].concat(chunk('IHDR',u32(side).concat(u32(side),[8,0,0,0,0])),chunk('IDAT',z),chunk('IEND',[]));
  return Utilities.newBlob(png.map(v=>v>127?v-256:v),'image/png','validacao.png');
}


const PUBLIC_CONDITIONS_='Proposta automática para os serviços expressamente discriminados. Publicação digital, sujeita à aprovação editorial, recebimento dos materiais e confirmação do pagamento. O prazo depende dos registros externos e conferência final. Impressão, revisão, tradução, normalização completa e diagramação complexa não estão incluídas. DOI sujeito à disponibilidade de registro. Proposta não representa aceite de manuscrito ou compromisso de execução de serviços não especificados. Pagamento por Pix conforme orientação da Editora. Validade comercial: 30 dias.';
function field_(input,limit,label,required=false){
  const v=typeof input==='string'?input.trim():'';
  if((required&&!v)||v.length>limit)throw new Error('Confira '+label+'.');
  return v;
}
function cleanup_(f){try{f();}catch(e){console.warn('Falha de limpeza de arquivo temporário.');}}
function publicEnabled_(){
  if(PropertiesService.getScriptProperties().getProperty('PUBLIC_QUOTES_ENABLED')!=='true')throw new Error('Emissão automática temporariamente indisponível. Contate a Editora UJN.');
}
function publicLimit_(type,max){
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const p=PropertiesService.getScriptProperties(),key='PUBLIC_QUOTE_LIMIT_'+type,day=quoteDay_(new Date());
    let value={day,count:0};try{const a=JSON.parse(p.getProperty(key)||'null');if(a&&a.day===day)value=a;}catch(e){}
    if(value.count>=max)throw new Error('Limite diário do atendimento automático atingido. Contate a Editora UJN.');
    value.count++;p.setProperty(key,JSON.stringify(value));
  }finally{lock.releaseLock();}
}
function publicCatalog_(){
  const base=publicPrices_(), prices=Object.fromEntries(base.map(x=>[x.name,x.cents]));
  const rows=QUOTE_PLANS.map((x,i)=>({id:'plan'+i,name:'Publicação digital — '+x[0]+' ('+(i===0?'até 50':(QUOTE_PLANS[i-1][1]+1)+' a '+x[1])+' páginas)',cents:prices[x[0]],max:1}));
  QUOTE_EXTRA.forEach((n,i)=>rows.push({id:'extra'+i,name:n,cents:prices[n],max:100}));
  // Coleções devem respeitar os valores por volume publicados.
  const html=UrlFetchApp.fetch('https://publisherujn.com/editora/planos/').getContentText();
  const section=html.match(/<section[^>]*aria-labelledby="colecoes"[^>]*>([\s\S]*?)<\/section>/i);
  if(section){
    for(const m of section[1].matchAll(/<tr>\s*<th[^>]*>(\d+)<\/th>\s*<td>R\$\s*([\d.]+,\d{2})<\/td>\s*<td>R\$\s*([\d.]+,\d{2})<\/td>\s*<\/tr>/g)){
      const n=Number(m[1]),unit=Math.round(Number(m[2].replace(/\./g,'').replace(',','.'))*100),total=Math.round(Number(m[3].replace(/\./g,'').replace(',','.'))*100);
      if(n>=2&&n<=10&&unit>0&&total===unit*n)rows.push({id:'collection'+n,name:'Coleção — '+n+' volumes (até 100 páginas por volume)',cents:total,max:1});
    }
  }
  return rows;
}
function getPublicQuoteCatalog(){
  publicEnabled_();publicLimit_('catalog',500);
  return publicCatalog_();
}
function suggestPublicQuote(form){
  if(form.consent!=='yes')throw new Error('Autorize o tratamento dos documentos.');
  publicEnabled_();publicLimit_('analysis',100);
  const a=publicAnalyze_(form),catalog=publicCatalog_();
  const suggestions=a.items.map(item=>{
    const row=catalog.find(r=>r.name===item.name)||catalog.find(r=>r.id.startsWith('plan')&&item.name.startsWith(r.name.split(' (')[0]+' ('));
    return row?{id:row.id,qty:item.qty}:null;
  }).filter(Boolean);
  return {suggestions,source:a.source.slice(0,20000),warnings:a.warnings};
}
function publicItems_(raw,catalog){
  let picked;try{picked=JSON.parse(raw);}catch(e){throw new Error('Seleção inválida.');}
  if(!Array.isArray(picked)||!picked.length||picked.length>19)throw new Error('Selecione pelo menos um serviço tabelado.');
  const seen=new Set();
  let primary=0;
  const items=picked.map(x=>{
    const c=catalog.find(y=>y.id===x.id),qty=Number(x.qty);
    if(!c||seen.has(c.id)||!Number.isSafeInteger(qty)||qty<1||qty>c.max)throw new Error('Serviço ou quantidade inválida.');
    // A tabela vigente no servidor prevalece. Exige nova revisão se mudou desde a seleção.
    if(Number(x.cents)!==c.cents)throw new Error('A tabela de preços foi atualizada. Recarregue a página e confira os novos valores.');
    seen.add(c.id);if(!c.id.startsWith('extra'))primary++;
    return {name:c.name,qty,cents:c.cents};
  });
  if(primary>1)throw new Error('Selecione apenas um plano de livro ou uma coleção por orçamento.');
  const total=items.reduce((sum,x)=>sum+x.cents*x.qty,0);
  if(total<=0||total>5000000)throw new Error('Valor acima do limite automático. Solicite orçamento personalizado.');
  return {items,total};
}
function issuePublicQuote(form){
  publicEnabled_();
  if(form.confirmScope!=='yes'||form.consent!=='yes')throw new Error('Confirme o escopo e o tratamento dos dados.');
  if(form.website)throw new Error('Solicitação inválida.');
  const requester=field_(form.requester,120,'o nome ou instituição',true);
  if(/[\r\n\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(requester))throw new Error('Nome inválido.');
  const email=field_(form.email,200,'o e-mail',true);
  if(!quoteEmailAddress_(email))throw new Error('E-mail inválido.');
  const whatsapp=normalizeQuoteWhatsApp_(form.whatsapp);
  const whatsappOptIn=form.whatsappNoticeConsent==='yes';
  const request=field_(form.request,12000,'a solicitação'),files=quoteFiles_(form);
  const checked=publicItems_(form.quoteItems,publicCatalog_()),items=checked.items,total=checked.total;
  const catalogConfig=JSON.parse(UrlFetchApp.fetch('https://publisherujn.com/editora/config.json').getContentText());
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(catalogConfig.quoteVerificationScriptUrl||'')||catalogConfig.quoteVerificationScriptUrl!==catalogConfig.publicQuoteScriptUrl)throw new Error('Validação pública ainda não configurada. Nenhum PDF emitido.');
  // Cap resource usage even when a visitor abandons a request or retries.
  publicLimit_('issue',60);
  const sheet=quoteSheet_(true),folder=quoteFolder_(),code=Utilities.getUuid().replace(/-/g,'').toLowerCase();
  const now=new Date(),date=quoteDay_(now),expiry=quoteDay_(new Date(now.getTime()+30*86400000));
  const protocol='UJN-ORC-AUTO-'+date.replace(/-/g,'')+'-'+code.slice(0,12).toUpperCase();
  const url='https://publisherujn.com/editora/validar/?c='+code;
  let docId='',pdf=null,stored=[],writeStarted=false,stage='documento';
  try{
    const doc=DocumentApp.create(protocol);docId=doc.getId();
    const body=doc.getBody();body.setMarginTop(36).setMarginBottom(36).setMarginLeft(42).setMarginRight(42);
    try{const logo=UrlFetchApp.fetch('https://publisherujn.com/assets/ujn-logo.png').getBlob();body.appendImage(logo).setWidth(54).setHeight(54);}catch(e){}
    body.appendParagraph('EDITORA UJN LTDA | UNIFIED JOURNALS NETWORK').editAsText().setBold(true).setForegroundColor('#123a66');
    body.appendParagraph('COTAÇÃO COMERCIAL AUTOMÁTICA').setHeading(DocumentApp.ParagraphHeading.TITLE);
    body.appendParagraph(protocol+' | Emissão: '+quoteDisplayDay_(date)+' | Validade: '+quoteDisplayDay_(expiry));
    body.appendParagraph('Solicitante (informado pelo cliente): '+requester).editAsText().setBold(true);
    body.appendParagraph('Objeto: Serviços editoriais selecionados');
    stage='tabela';const table=body.appendTable([['Serviço','Qtd.','Valor unitário','Subtotal'],...items.map(i=>[i.name,String(i.qty),quoteMoney_(i.cents),quoteMoney_(i.qty*i.cents)])]);
    for(let j=0;j<4;j++){const cell=table.getRow(0).getCell(j);cell.setBackgroundColor('#123a66');cell.getChild(0).asParagraph().editAsText().setForegroundColor('#ffffff').setBold(true);}
    body.appendParagraph('VALOR TOTAL: '+quoteMoney_(total)).setHeading(DocumentApp.ParagraphHeading.HEADING2).editAsText().setForegroundColor('#123a66');
    body.appendParagraph('Condições comerciais').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph(PUBLIC_CONDITIONS_);
    body.appendParagraph('Assinatura eletrônica institucional').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('Editora UJN LTDA — emissão automática autorizada').editAsText().setBold(true);
    body.appendParagraph('Responsável institucional: Pedro Emílio Amador Salomão. Registro eletrônico da Editora; não corresponde a assinatura pessoal ou qualificada ICP-Brasil.');
    stage='QR de autenticidade';body.appendImage(quoteQrPng_(url)).setWidth(125).setHeight(125);
    body.appendParagraph('Valide pelo QR Code. Alterações no PDF não são bloqueadas, mas invalidam a verificação de integridade do original.');
    body.appendParagraph(url).editAsText().setFontSize(8).setLinkUrl(url);
    body.appendParagraph('Contato: contato@ujn.ojsbr.com | publisherujn.com/editora/').editAsText().setFontSize(9);
    stage='conversão em PDF';doc.saveAndClose();
    const blob=DriveApp.getFileById(docId).getAs(MimeType.PDF).setName(protocol+'.pdf');
    const bytes=blob.getBytes();pdf=folder.createFile(blob);const nativePdfAccess=grantNativeQuoteRead_(pdf);
    const hash=quoteHash_(bytes);
    for(let i=0;i<files.length;i++)stored.push(folder.createFile(files[i].setName(protocol+'-fonte-'+(i+1)+'-'+files[i].getName())));
    const record={nativePdfAccess,downloadCode:newQuoteDownloadCode_(),requester,email,whatsapp,whatsappOptIn,weeklyReminderOptIn:whatsappOptIn&&form.weeklyReminderConsent==='yes',protocol,subject:'Serviços editoriais selecionados — emissão automática',conditions:PUBLIC_CONDITIONS_,request,items,total,sourceIds:stored.map(f=>f.getId()),signer:'Editora UJN LTDA',issuer:'portal-publico',timestamp:now.toISOString()};
    const data=JSON.stringify(record);
    if(data.length>49000)throw new Error('Dados muito extensos.');
    stage='registro na planilha';writeStarted=true;
    Sheets.Spreadsheets.Values.append({values:[[code,protocol,date,expiry,'Emitido',hash,pdf.getId(),data]]},sheet.getParent().getId(),"'"+QUOTE_TAB+"'!A:H",{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'});
    const emailState=sendQuotePdfEmail_(record,blob,url,expiry);
    record.emailState=emailState;
    try{saveQuoteNoticeState_(sheet,code,record);}catch(e){console.warn('Estado e-mail não gravado.');}
    const waState=quoteNotice_(code,record,'ISSUED');
    record.whatsappState=waState;
    try{saveQuoteNoticeState_(sheet,code,record);}catch(e){console.warn('Estado WhatsApp não gravado.');}
    return {protocol,url,total,expiry,emailState,waState,downloadCode:quoteDownloadCodeText_(record.downloadCode),pdfBase64:Utilities.base64Encode(bytes)};
  }catch(e){
    if(!writeStarted){if(pdf)cleanup_(()=>pdf.setTrashed(true));stored.forEach(f=>cleanup_(()=>f.setTrashed(true)));}
    console.error('Falha de emissão: '+protocol+'; etapa: '+stage+'; '+e.name+': '+e.message);throw new Error('Falha na etapa '+stage+'. Contate a Editora e informe '+protocol+'.');
  }finally{if(docId)cleanup_(()=>DriveApp.getFileById(docId).setTrashed(true));}
}

function doGet(e){const view=String(e?.parameter?.view||'quote-public');if(view==='quote-verify')return verifyPage_(e);if(view==='quote-download')return HtmlService.createHtmlOutput(DOWNLOAD_HTML_).setTitle('Baixar orçamento | Editora UJN').addMetaTag('viewport','width=device-width,initial-scale=1');if(view==='quote-public')return HtmlService.createHtmlOutput(PUBLIC_HTML_).setTitle('Orçamento automático | Editora UJN').addMetaTag('viewport','width=device-width, initial-scale=1');return HtmlService.createHtmlOutput('<h1>Página não localizada</h1><p>Retorne à Central de Orçamentos da Editora UJN.</p><a href="https://publisherujn.com/editora/orcamento/" target="_top">Abrir Central</a>');}

function normalizeQuoteWhatsApp_(input){
  const v=String(input||'').trim(),d=v.replace(/\D/g,'');
  const n=v.startsWith('+')?d:'55'+d;
  if(v.length>32||!/^\+?[0-9(). -]+$/.test(v)||(!v.startsWith('+')&&!/^[1-9]\d{9,10}$/.test(d))||!/^[1-9]\d{7,14}$/.test(n)||(n.startsWith('55')&&!/^55[1-9]\d{9,10}$/.test(n)))throw new Error('Informe WhatsApp com DDD ou código internacional.');
  return '+'+n;
}
function quoteBookScope_(items){return items.some(i=>/^Publicação digital — |^Coleção — /.test(i.name));}
function quoteNotice_(code,data,event){
  if(!data.whatsapp)return 'Sem WhatsApp';
  const token=PropertiesService.getScriptProperties().getProperty('BRAIN_BOOK_SUBMISSION_TOKEN');
  if(!token)return 'Pendente — configurar integração';
  try{
    const r=UrlFetchApp.fetch('https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-quote-contact-notice',{
      method:'post',contentType:'application/json',headers:{'x-ujn-book-token':token},followRedirects:false,muteHttpExceptions:true,
      payload:JSON.stringify({code,protocol:data.protocol,received_at:data.timestamp,name:data.requester,email:data.email,whatsapp:data.whatsapp,download_code:(event==='ISSUED'||event==='DOWNLOAD_READY'||String(event).startsWith('REMINDER_'))&&validQuoteDownloadCode_(data.downloadCode)?data.downloadCode:undefined,opt_in:data.whatsappOptIn===true,book_scope:quoteBookScope_(data.items||[])||(event==='RECEIVED'&&/\bpublicacao\s+(?:de|do|de um)\s+livro\b/.test(quoteNorm_(data.request))),event})
    });
    const body=JSON.parse(r.getContentText());
    if(r.getResponseCode()!==200||!body.ok)return 'Pendente — integração HTTP '+r.getResponseCode();
    return String(body.state||'Registrado').slice(0,120);
  }catch(e){return 'Pendente — falha de integração';}
}


function submitPublicQuoteForReview(form){
  publicEnabled_();
  if(form.consent!=='yes'||form.website)throw new Error('Autorize o tratamento dos dados.');
  const requester=field_(form.requester,120,'o nome ou instituição',true);
  const email=field_(form.email,200,'o e-mail',true);
  if(!quoteEmailAddress_(email))throw new Error('E-mail inválido.');
  const whatsapp=normalizeQuoteWhatsApp_(form.whatsapp),request=field_(form.request,12000,'a solicitação'),files=quoteFiles_(form);
  if(!request&&!files.length)throw new Error('Descreva a solicitação ou anexe documentos.');
  publicLimit_('review',60);
  const now=new Date(),date=quoteDay_(now),code=Utilities.getUuid().replace(/-/g,'').toLowerCase();
  const protocol='UJN-ORC-SOL-'+date.replace(/-/g,'')+'-'+code.slice(0,12).toUpperCase();
  const sheet=quoteSheet_(true),folder=quoteFolder_(),stored=[];
  let writeStarted=false;
  try{
    for(let i=0;i<files.length;i++)stored.push(folder.createFile(files[i].setName(protocol+'-fonte-'+(i+1)+'-'+files[i].getName())));
    const record={requester,email,whatsapp,whatsappOptIn:form.whatsappNoticeConsent==='yes',weeklyReminderOptIn:form.whatsappNoticeConsent==='yes'&&form.weeklyReminderConsent==='yes',protocol,subject:'Solicitação de cotação personalizada',request,items:[],total:0,sourceIds:stored.map(f=>f.getId()),issuer:'portal-publico',timestamp:now.toISOString(),whatsappState:'Pendente'};
    writeStarted=true;
    Sheets.Spreadsheets.Values.append({values:[[code,protocol,date,'','Em análise','','',JSON.stringify(record)]]},sheet.getParent().getId(),"'"+QUOTE_TAB+"'!A:H",{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'});
    // The fixed book template is only appropriate when the request explicitly identifies publication of a book.
    record.whatsappState=quoteNotice_(code,record,'RECEIVED');
    try{saveQuoteNoticeState_(sheet,code,record);}catch(e){}
    return {protocol,waState:record.whatsappState};
  }catch(e){if(!writeStarted)stored.forEach(f=>cleanup_(()=>f.setTrashed(true)));throw new Error('Não foi possível confirmar a solicitação. Contate a Editora e informe '+protocol+'.');}
}

const PUBLIC_HTML_="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><base target=\"_top\"><title>Orçamento automático | Editora UJN</title><style>\n*{box-sizing:border-box}body{margin:0;background:#f8f6ef;color:#1a2a3b;font:16px/1.55 system-ui,sans-serif}header,main{max-width:850px;margin:auto;padding:20px}header{display:flex;align-items:center;gap:14px}header img{width:48px}header strong{font-size:20px;color:#123a66}h1,h2{color:#123a66}h1{font-size:clamp(26px,5vw,42px);margin:0 0 8px}section{background:#fff;border:1px solid #d8d9d4;border-radius:12px;padding:20px;margin:16px 0}label{display:block;font-weight:600;margin:10px 0}input,textarea,select,button{font:inherit}input:not([type=checkbox]),textarea,select{display:block;width:100%;padding:10px;border:1px solid #aab5c0;border-radius:6px;background:white}textarea{resize:vertical}button,a.btn{display:inline-block;background:#123a66;color:white;padding:10px 16px;border:0;border-radius:6px;text-decoration:none;cursor:pointer;font-weight:650;margin:5px 0}button.secondary{background:white;color:#123a66;border:1px solid #123a66}button:disabled{opacity:.55;cursor:wait}a{color:#123a66}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.line{display:grid;grid-template-columns:1fr 85px 120px 75px;gap:8px;align-items:center;border-bottom:1px solid #eee;padding:8px 0}.line label{margin:0}.line input{min-width:0}#total{font-size:23px;font-weight:bold;color:#123a66}#message{white-space:pre-wrap;font-weight:600;overflow-wrap:anywhere}#source{width:100%}.trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}[hidden]{display:none!important}@media(max-width:600px){.grid{grid-template-columns:1fr}.line{grid-template-columns:1fr 75px}.line span{grid-column:1}.line button{grid-column:2}section{padding:14px}}\n</style></head><body><header><img src=\"https://publisherujn.com/assets/ujn-logo.png\" alt=\"\"><strong>Editora UJN</strong></header><main><h1>Solicite seu orçamento</h1><p>Receba uma cotação em PDF para os serviços editoriais tabelados, com assinatura eletrônica institucional e QR Code de verificação. Sem pagamento para emitir.</p><p><a href=\"https://publisherujn.com/editora/planos/\" target=\"_blank\" rel=\"noopener\">Consultar tabela oficial</a> · <a href=\"https://publisherujn.com/editora/\" target=\"_top\">Voltar à Editora</a></p><section aria-labelledby=\"recover-title\"><h2 id=\"recover-title\">Já possui um orçamento? Baixe aqui</h2><p>Informe o código privado recebido pelo WhatsApp ou e-mail.</p><form id=\"recover-form\"><label>Código do orçamento<input id=\"recover-code\" required maxlength=\"64\" autocomplete=\"off\" autocapitalize=\"characters\" spellcheck=\"false\" placeholder=\"XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX\"></label><button id=\"recover-button\" type=\"submit\">Localizar orçamento</button></form><p id=\"recover-status\" role=\"status\" aria-live=\"polite\"></p><a id=\"recover-pdf\" class=\"btn\" hidden download>Baixar PDF original</a><p>Não compartilhe o código privado. Ele é diferente do protocolo e do QR de autenticidade.</p></section><p id=\"message\" role=\"status\" aria-live=\"polite\">Carregando tabela vigente…</p><form id=\"form\" hidden>\n<section><h2>1. Seus dados e solicitação</h2><div class=\"grid\"><label>Nome ou instituição<input name=\"requester\" maxlength=\"120\" required autocomplete=\"organization\"></label><label>E-mail<input name=\"email\" type=\"email\" required maxlength=\"200\" autocomplete=\"email\"></label><label>WhatsApp com DDD ou código do país<input name=\"whatsapp\" type=\"tel\" required maxlength=\"32\" autocomplete=\"tel\" placeholder=\"(31) 99999-9999\"></label></div><label>Descreva o que precisa<textarea name=\"request\" rows=\"5\" maxlength=\"12000\" placeholder=\"Ex.: publicação de um livro de 120 páginas, DOI por livro e capa exclusiva.\"></textarea></label><p>Você pode anexar até três arquivos de 8 MB cada (PDF, DOCX, PNG, JPG ou TXT). Não envie senhas, dados bancários ou documentos pessoais desnecessários.</p><div class=\"grid\"><label>Documento 1<input name=\"source1\" type=\"file\" accept=\".pdf,.docx,.png,.jpg,.jpeg,.txt\"></label><label>Documento 2<input name=\"source2\" type=\"file\" accept=\".pdf,.docx,.png,.jpg,.jpeg,.txt\"></label><label>Documento 3<input name=\"source3\" type=\"file\" accept=\".pdf,.docx,.png,.jpg,.jpeg,.txt\"></label></div><label><input type=\"checkbox\" name=\"consent\" value=\"yes\" required> Autorizo o tratamento dos dados e documentos para a elaboração e registro privado desta cotação. Contato: contato@ujn.ojsbr.com.</label><label><input type=\"checkbox\" name=\"whatsappNoticeConsent\" value=\"yes\"> Autorizo avisos de movimentação deste orçamento pelo WhatsApp. Não é autorização de marketing; posso cancelar pelo atendimento da Editora.</label><label><input type=\"checkbox\" name=\"weeklyReminderConsent\" value=\"yes\"> Autorizo também lembretes deste orçamento pelo WhatsApp a cada sete dias, enquanto estiver válido. Posso cancelar pelo atendimento da Editora. Marque também a autorização de avisos acima.</label><button type=\"button\" id=\"analyze\">Ler solicitação e sugerir serviços</button><details id=\"review\" hidden><summary>Texto extraído e observações da análise</summary><p id=\"warnings\" style=\"white-space:pre-wrap\"></p><textarea readonly id=\"source\" rows=\"6\"></textarea></details></section>\n<section><h2>2. Confira os serviços e valores</h2><p>Os preços vêm da tabela da Editora. Você pode ajustar quantidades ou selecionar os serviços diretamente. Itens não reconhecidos ou fora da tabela precisam de cotação personalizada.</p><label>Adicionar serviço<select id=\"catalog\"></select></label><button type=\"button\" class=\"secondary\" id=\"add\">Adicionar</button><div id=\"items\"></div><p id=\"total\">Total: R$ 0,00</p><p>Validade: 30 dias. A cotação não equivale a aceite editorial. Serviços especiais: <a href=\"mailto:contato@ujn.ojsbr.com\">solicitar atendimento</a>.</p><label><input name=\"confirmScope\" type=\"checkbox\" value=\"yes\" required> Conferi os itens e quantidades. Entendo que o PDF abrange somente os serviços listados, e que serviços não tabelados exigem avaliação da Editora.</label><label class=\"trap\" aria-hidden=\"true\">Site<input tabindex=\"-1\" autocomplete=\"off\" name=\"website\"></label><input type=\"hidden\" name=\"quoteItems\"><p id=\"issue-status\" role=\"status\" aria-live=\"polite\" style=\"white-space:pre-wrap;font-weight:600;color:#123a66\"></p><button type=\"submit\" id=\"issue\">Gerar orçamento em PDF</button> <button type=\"button\" class=\"secondary\" id=\"send-review\">Solicitar orçamento personalizado</button></section></form><section id=\"result\" hidden><h2>Orçamento emitido</h2><p id=\"resulttext\"></p><p>Seu código privado de download: <strong id=\"download-code\" style=\"overflow-wrap:anywhere\"></strong></p><p>Guarde esse código para baixar novamente o PDF na Central de Orçamentos. Não o compartilhe com terceiros.</p><a class=\"btn\" id=\"download\" download>Baixar PDF editável</a> <a id=\"verify\" target=\"_blank\" rel=\"noopener\">Validar autenticidade</a><p>O arquivo não possui senha ou restrição de edição. Qualquer modificação será detectada na comparação com o original. Guarde o PDF original.</p><button type=\"button\" class=\"secondary\" id=\"again\">Nova cotação</button></section><p style=\"font-size:.8rem;color:#526174\">Central de Orçamentos UJN · Versão PUB 5 · 03/12/2026</p></main><script>\n(()=>{const el=x=>document.getElementById(x),form=el('form'),list=el('items'),sel=el('catalog'),status=el('message');let catalog=[],busy=false,objectUrl='';\nlet recoverUrl='';const recoverStatus=el('recover-status'),recoverPdf=el('recover-pdf');function clearRecover(){if(recoverUrl)URL.revokeObjectURL(recoverUrl);recoverUrl='';recoverPdf.hidden=true;recoverPdf.removeAttribute('href');}\nel('recover-code').addEventListener('input',()=>{clearRecover();recoverStatus.textContent='';});\nel('recover-form').addEventListener('submit',e=>{e.preventDefault();if(busy)return;clearRecover();const code=el('recover-code').value.trim().toUpperCase().replace(/[\\s-]/g,'');if(!/^[A-F0-9]{32}$/.test(code)){recoverStatus.textContent='Confira o código privado de 32 caracteres.';return;}busy=true;el('recover-code').disabled=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);recoverStatus.textContent='Localizando PDF original…';const finish=()=>{busy=false;el('recover-code').disabled=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);};google.script.run.withSuccessHandler(v=>{finish();try{const bytes=Uint8Array.from(atob(v.pdfBase64),c=>c.charCodeAt(0));recoverUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));recoverPdf.href=recoverUrl;recoverPdf.download=v.protocol+'.pdf';recoverPdf.target='_self';recoverPdf.hidden=false;recoverStatus.textContent='Orçamento localizado: '+v.protocol+' · validade comercial '+v.expiry;}catch(e){recoverStatus.textContent='Não foi possível preparar o PDF.';}}).withFailureHandler(e=>{finish();recoverStatus.textContent=e.message||'Código inválido ou documento indisponível.';}).downloadIssuedQuote({code});});\nconst money=c=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(c/100);\nconst say=t=>{status.textContent=t;el('issue-status').textContent=t;};\nform.addEventListener('invalid',e=>{say('Confira os campos obrigatórios e a autorização de dados.');e.target.scrollIntoView({block:'center'});},true);\nfunction rpc(method,arg,done){if(busy)return;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);const finish=()=>{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);};const r=google.script.run.withSuccessHandler(v=>{finish();try{done(v);}catch(e){say(e.message);}}).withFailureHandler(e=>{finish();say(e.message||'Não foi possível concluir.');});if(arg===undefined)r[method]();else r[method](arg);}\nfunction picks(){return Array.from(list.children).map(row=>{const c=catalog.find(x=>x.id===row.dataset.id);return {id:c.id,cents:c.cents,qty:Number(row.querySelector('input').value)};});}\nfunction total(){el('total').textContent='Total: '+money(picks().reduce((a,b)=>a+b.qty*b.cents,0));form.elements.confirmScope.checked=false;}\nfunction add(id,qty=1){const c=catalog.find(x=>x.id===id);if(!c||Array.from(list.children).some(r=>r.dataset.id===id))return;const row=document.createElement('div');row.dataset.id=id;row.className='line';const title=document.createElement('strong');title.textContent=c.name;const n=document.createElement('input');n.type='number';n.min=1;n.max=c.max;n.step=1;n.required=true;n.value=qty;n.setAttribute('aria-label','Quantidade de '+c.name);const price=document.createElement('span');price.textContent=money(c.cents);const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='Remover';b.onclick=()=>{row.remove();total();};n.oninput=total;row.append(title,n,price,b);list.append(row);total();}\nfunction init(){rpc('getPublicQuoteCatalog',undefined,v=>{catalog=v;sel.replaceChildren(new Option('Selecione…',''));v.forEach(x=>sel.add(new Option(x.name+' — '+money(x.cents),x.id)));form.hidden=false;say('Tabela vigente carregada.');});}\nel('add').onclick=()=>add(sel.value);\nel('analyze').onclick=()=>{if(!form.elements.consent.checked){say('Autorize o tratamento dos documentos antes da análise.');return;}if(list.children.length&&!confirm('Substituir a seleção pelas sugestões?'))return;say('Analisando os documentos…');rpc('suggestPublicQuote',form,v=>{list.replaceChildren();v.suggestions.forEach(i=>add(i.id,i.qty));el('source').value=v.source;el('warnings').textContent=v.warnings.join('\\n');el('review').hidden=false;total();say(v.suggestions.length?'Confira as sugestões e o escopo antes de emitir.':'Nenhum serviço identificado com segurança. Selecione serviços conhecidos ou solicite atendimento personalizado.');});};\nform.addEventListener('input',e=>{if(e.target.name!=='confirmScope')form.elements.confirmScope.checked=false;});\nform.onsubmit=e=>{e.preventDefault();if(!form.reportValidity()||!list.children.length){say('Selecione os serviços e preencha os dados.');return;}form.elements.quoteItems.value=JSON.stringify(picks());say('Gerando o PDF institucional…');rpc('issuePublicQuote',form,v=>{const bytes=Uint8Array.from(atob(v.pdfBase64),c=>c.charCodeAt(0));if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=el('download');a.href=objectUrl;a.download=v.protocol+'.pdf';a.target='_self';el('verify').href=v.url;el('download-code').textContent=v.downloadCode||'';el('resulttext').textContent=v.protocol+' · '+money(v.total)+' · validade '+v.expiry+' · '+(v.emailState||'')+' · WhatsApp: '+(v.waState||'');form.hidden=true;el('result').hidden=false;say('PDF emitido e registrado. '+(v.emailState||'')+' · WhatsApp: '+(v.waState||''));el('result').scrollIntoView({behavior:'smooth',block:'start'});form.reset();list.replaceChildren();el('source').value='';el('warnings').textContent='';el('review').hidden=true;});};\nel('send-review').onclick=()=>{if(!form.elements.requester.reportValidity()||!form.elements.email.reportValidity()||!form.elements.whatsapp.reportValidity()||!form.elements.consent.checked){say('Preencha nome, e-mail, WhatsApp e autorização de dados.');return;}if(!confirm('Enviar a solicitação para análise da Editora, sem emitir PDF automático?'))return;say('Registrando solicitação…');rpc('submitPublicQuoteForReview',form,v=>{say('Solicitação registrada: '+v.protocol+' · '+v.waState);form.reset();list.replaceChildren();total();el('review').hidden=true;el('source').value='';el('warnings').textContent='';});};\nel('again').onclick=()=>{if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl='';}el('result').hidden=true;form.hidden=false;total();say('Preencha a nova cotação.');};init();\n})();\n</script></body></html>";

function saveQuoteNoticeState_(sheet,code,record){
  const found=sheet.getRange(2,1,sheet.getLastRow()-1,1).createTextFinder(code).matchEntireCell(true).matchCase(true).findNext();
  if(found)sheet.getRange(found.getRow(),8).setValue(JSON.stringify(record));
}


function quoteEmailAddress_(v){return /^[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(v)&&v.length<=200;}
function sendQuotePdfEmail_(record,blob,url,expiry){
  if(!record.email)return 'Sem e-mail';
  if(!quoteEmailAddress_(record.email))return 'E-mail inválido';
  try{
    if(MailApp.getRemainingDailyQuota()<1)return 'Pendente — limite de e-mail atingido';
    const access=validQuoteDownloadCode_(record.downloadCode)?'\n\nBaixe novamente em https://publisherujn.com/editora/orcamento/ usando o código privado '+quoteDownloadCodeText_(record.downloadCode)+'. Não compartilhe esse código.':'';
    const msg='Seu orçamento foi emitido pela Editora UJN.\n\nProtocolo: '+record.protocol+'\nValor: '+quoteMoney_(record.total)+'\nValidade: '+quoteDisplayDay_(expiry)+'\n\nO PDF original está em anexo. Verifique a autenticidade em '+url+access+'\n\nEm caso de dúvidas, entre em contato com contato@ujn.ojsbr.com.\n\nEditora UJN';
    MailApp.sendEmail({to:record.email,subject:'Orçamento emitido | Editora UJN | '+record.protocol,body:msg,name:'Editora UJN',replyTo:'contato@ujn.ojsbr.com',attachments:[blob.setName(record.protocol+'.pdf')]});
    return 'E-mail enviado';
  }catch(e){console.warn('Falha de e-mail para '+record.protocol+': '+e.name);return 'E-mail pendente — envio não confirmado';}
}


// Código de acesso privado, independente do protocolo e do QR público.
function newQuoteDownloadCode_(){return Utilities.getUuid().replace(/-/g,'').toUpperCase();}
function validQuoteDownloadCode_(v){return typeof v==='string'&&/^[A-F0-9]{32}$/.test(v);}
function quoteDownloadCodeText_(v){return validQuoteDownloadCode_(v)?v.match(/.{8}/g).join('-'):'';}
function quoteOriginalBlob_(v){
  if(v[4]!=='Emitido'||!/^[a-f0-9]{64}$/.test(v[5]||'')||!v[6])throw new Error('Documento indisponível.');
  const file=DriveApp.getFileById(v[6]);if(file.isTrashed())throw new Error('Documento indisponível.');
  const blob=file.getBlob();if(blob.getContentType()!=='application/pdf'||quoteHash_(blob.getBytes())!==v[5])throw new Error('Integridade do PDF não confirmada.');
  return blob.setName(v[1]+'.pdf');
}


function downloadIssuedQuote(input){
  const code=String(input?.code||'').trim().toUpperCase().replace(/[\s-]/g,'');
  if(!validQuoteDownloadCode_(code))throw new Error('Código inválido ou documento indisponível.');
  publicLimit_('download',500);
  const sheet=quoteSheet_(false);if(!sheet||sheet.getLastRow()<2)throw new Error('Código inválido ou documento indisponível.');
  const matches=sheet.getRange(2,8,sheet.getLastRow()-1,1).createTextFinder('"downloadCode":"'+code+'"').matchCase(true).matchEntireCell(false).findAll();
  if(matches.length!==1)throw new Error('Código inválido ou documento indisponível.');
  const v=sheet.getRange(matches[0].getRow(),1,1,8).getDisplayValues()[0];
  try{
    const d=JSON.parse(v[7]);if(d.downloadCode!==code)throw new Error('Invalid');
    const blob=quoteOriginalBlob_(v),bytes=blob.getBytes();
    return {protocol:v[1],expiry:v[3],pdfBase64:Utilities.base64Encode(bytes)};
  }catch(e){throw new Error('Código inválido ou documento indisponível.');}
}

const DOWNLOAD_HTML_="<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><base target=\"_top\"><title>Baixar orçamento | Editora UJN</title><style>body{margin:0;background:#f8f6ef;color:#1a2a3b;font:16px/1.6 system-ui}main{max-width:650px;margin:24px auto;padding:24px;background:#fff;border:1px solid #d8d9d4;border-radius:12px}h1{color:#123a66}input,button,a.btn{font:inherit;padding:12px;border-radius:6px}input{display:block;width:100%;box-sizing:border-box;border:1px solid #aab5c0;margin:8px 0 12px}button,a.btn{background:#123a66;color:white;border:0;cursor:pointer;font-weight:650;text-decoration:none}button:disabled{opacity:.6}a{color:#123a66}#status{overflow-wrap:anywhere}[hidden]{display:none!important}@media(max-width:700px){main{margin:12px}}</style></head><body><main><img src=\"https://publisherujn.com/assets/ujn-logo.png\" width=\"54\" alt=\"Editora UJN\"><h1>Baixar orçamento emitido</h1><p>Informe o código privado recebido no WhatsApp ou no e-mail. O arquivo será o PDF original registrado pela Editora, sem senha de edição.</p><form id=\"lookup\"><label for=\"code\">Código de download</label><input id=\"code\" name=\"code\" required maxlength=\"45\" autocomplete=\"off\" autocapitalize=\"characters\" spellcheck=\"false\" placeholder=\"XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX\"><button id=\"find\" type=\"submit\">Localizar orçamento</button></form><p id=\"status\" role=\"status\" aria-live=\"polite\"></p><a id=\"pdf\" class=\"btn\" hidden download>Baixar PDF original</a><p>Não compartilhe o código com terceiros. O código de download é diferente do código de autenticidade do documento.</p><p><a href=\"https://publisherujn.com/editora/orcamento/\" target=\"_top\">Voltar à Central de Orçamentos</a> · <a href=\"mailto:contato@ujn.ojsbr.com\">Atendimento</a></p><p style=\"font-size:.8rem;color:#526174\">Central de Orçamentos UJN · Versão PUB 5 · 03/12/2026</p></main><script>(()=>{const el=id=>document.getElementById(id);let objectUrl='';function clear(){if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl='';el('pdf').hidden=true;el('pdf').removeAttribute('href');}el('code').oninput=clear;el('lookup').onsubmit=e=>{e.preventDefault();clear();const code=el('code').value.trim().toUpperCase().replace(/[\\s-]/g,'');if(!/^[A-F0-9]{32}$/.test(code)){el('status').textContent='Confira o código de download recebido.';return;}el('find').disabled=true;el('code').disabled=true;el('status').textContent='Localizando o documento original…';const finish=()=>{el('find').disabled=false;el('code').disabled=false;};google.script.run.withSuccessHandler(v=>{finish();try{const bytes=Uint8Array.from(atob(v.pdfBase64),c=>c.charCodeAt(0));objectUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=el('pdf');a.href=objectUrl;a.download=v.protocol+'.pdf';a.target='_self';a.hidden=false;el('status').textContent='Orçamento localizado: '+v.protocol+' · validade comercial '+v.expiry;}catch(err){el('status').textContent='Não foi possível preparar o download.';}}).withFailureHandler(err=>{finish();el('status').textContent=err.message||'Documento indisponível.';}).downloadIssuedQuote({code});};if(typeof google.script.url?.getLocation==='function'){google.script.url.getLocation(location=>{const initial=String(location.hash||'').replace(/^#/,'').toUpperCase();if(/^[A-F0-9]{32}$/.test(initial)&&!el('code').value){el('code').value=initial;el('lookup').requestSubmit();}});}})();</script></body></html>";


function grantNativeQuoteRead_(pdf){
  try{
    Drive.Permissions.create({type:'user',role:'reader',emailAddress:'editora-ujn-documentos@editora-ujn.iam.gserviceaccount.com'},pdf.getId(),{sendNotificationEmail:false});
    return true;
  }catch(e){console.warn('Permissão de leitura do PDF para consulta nativa não concedida. Emissão preservada.');return false;}
}


// Native quotation bridge. Only authenticated server-to-server calls, no admin methods.
function doPost(e){
  const reply=x=>ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
  const raw=e&&e.postData&&e.postData.contents||'';
  if(!raw||raw.length>17*1024*1024)return reply({ok:false,error:'Solicitação inválida.'});
  try{
    const secret=PropertiesService.getScriptProperties().getProperty('UJN_EDITORA_QUOTE_BRIDGE_SECRET')||'';
    if(!/^[a-fA-F0-9]{64}$/.test(secret))return reply({ok:false,error:'Integração ainda não configurada.'});
    const envelope=JSON.parse(raw),ts=String(envelope.ts||''),nonce=String(envelope.nonce||''),payload=envelope.payload,sig=String(envelope.signature||'');
    if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>180000||!/^[a-f0-9]{32}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(sig)||typeof payload!=='string')throw Error('auth');
    const expected=Utilities.computeHmacSha256Signature(ts+'\n'+nonce+'\n'+payload,secret,Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,'0')).join('');
    let diff=0;for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^sig.charCodeAt(i);if(diff)throw Error('auth');
    const lock=LockService.getScriptLock();lock.waitLock(5000);
    try{const cache=CacheService.getScriptCache(),key='quote_bridge_'+nonce;if(cache.get(key))throw Error('replay');cache.put(key,'1',600);}finally{lock.releaseLock();}
    const b=JSON.parse(payload),action=b.action;
    if(action==='catalog')return reply({ok:true,data:getPublicQuoteCatalog()});
    if(!['analyze','issue','review'].includes(action)||!b.form||typeof b.form!=='object')throw Error('action');
    const f={},limits={requester:120,email:200,whatsapp:32,request:12000,consent:3,whatsappNoticeConsent:3,weeklyReminderConsent:3,confirmScope:3,website:200,quoteItems:12000};
    Object.keys(limits).forEach(k=>{const v=b.form[k];if(v!==undefined){if(typeof v!=='string'||v.length>limits[k])throw Error('field');f[k]=v;}});
    if(f.website||f.consent!=='yes')throw Error('consent');
    const types=['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','text/plain'];
    let total=0;
    ['source1','source2','source3'].forEach(k=>{const x=b.form[k];if(!x)return;if(typeof x.name!=='string'||x.name.length>160||!types.includes(x.type)||typeof x.base64!=='string'||x.base64.length>11184812)throw Error('file');const bytes=Utilities.base64Decode(x.base64);total+=bytes.length;if(bytes.length>8*1024*1024||total>12*1024*1024)throw Error('size');f[k]=Utilities.newBlob(bytes,x.type,x.name.replace(/[\x00-\x1f\/\\]/g,'_'));});
    try{const data=action==='analyze'?suggestPublicQuote(f):action==='issue'?issuePublicQuote(f):submitPublicQuoteForReview(f);return reply({ok:true,data});}
    catch(err){const msg=String(err.message||'').slice(0,300);return reply({ok:false,error:/^(Informe|Preencha|Confirme|Selecione|Use PDF|Autorize|Descreva|Serviço|Valor|A tabela|Limite diário|Falha na etapa|Não foi possível confirmar|E-mail|Nome|Dados muito)/.test(msg)?msg:'Não foi possível concluir. Consulte a Editora antes de repetir a emissão.'});}
  }catch(err){return reply({ok:false,error:'Solicitação não autorizada ou inválida.'});}
}
