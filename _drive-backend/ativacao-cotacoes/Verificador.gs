// Projeto Apps Script independente: somente verificação pública, sem emissão ou edição.
function doGet(event){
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
          p.record={protocol:v[0],date:v[1],expiry:v[2],status:v[3]==='Revogado'?'Revogado':v[2]<today?'Autêntico — validade comercial expirada':'Autêntico — dentro da validade',hash:v[4],signer:'Pedro Emílio Amador Salomão'};
        }
      }
    }
  }
  return p.evaluate().setTitle('Verificação de orçamento | Editora UJN').addMetaTag('viewport','width=device-width, initial-scale=1');
}

const VERIFY_HTML_ = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>Autenticidade | Editora UJN</title><style>body{margin:0;background:#f8f6ef;color:#1a2a3b;font:16px/1.6 system-ui,sans-serif}main{max-width:650px;margin:32px auto;padding:24px;background:white;border:1px solid #d8d9d4;border-radius:12px}h1{color:#123a66;font-size:1.6rem}code{overflow-wrap:anywhere}label{display:block;margin:20px 0}a{color:#123a66}img{width:55px}#result{font-weight:700}@media(max-width:700px){main{margin:12px}}</style></head><body><main><img src=\"https://publisherujn.com/assets/ujn-logo.png\" alt=\"Editora UJN\"><h1>Verificação de documento institucional</h1><? if(record){ ?><h2><?= record.status ?></h2><p>Protocolo: <strong><?= record.protocol ?></strong><br>Emissão: <?= record.date ?><br>Validade comercial: <?= record.expiry ?><br>Signatário: <?= record.signer ?><br>Emitente: Editora UJN LTDA</p><p>SHA-256 do PDF original: <code id=\"hash\"><?= record.hash ?></code></p><p>O código confirma o registro de emissão. Para verificar se o PDF não foi modificado, selecione o arquivo original abaixo. O arquivo é processado apenas neste navegador, sem envio à editora.</p><label>Comparar PDF <input id=\"file\" type=\"file\" accept=\"application/pdf,.pdf\"></label><p id=\"result\" role=\"status\"></p><script>document.getElementById('file').onchange=async e=>{const r=document.getElementById('result'),f=e.target.files[0];if(!f)return;try{if(f.size>30*1024*1024)throw new Error('Arquivo maior que 30 MB.');const bytes=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());const hex=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');r.textContent=hex===document.getElementById('hash').textContent.trim()?'PDF idêntico ao original registrado. Confira também a situação acima.':'PDF diferente do original registrado. Não confie nesta cópia.';}catch(err){r.textContent='Não foi possível comparar: '+err.message;}};</script><? }else{ ?><h2>Documento não localizado</h2><p>O código não corresponde a um documento registrado. Entre em contato com a Editora UJN.</p><? } ?><p>Esta verificação é institucional e não equivale a certificado ICP-Brasil.</p><a href=\"https://publisherujn.com/editora/\" target=\"_top\">Site oficial da Editora UJN</a></main></body></html>";
