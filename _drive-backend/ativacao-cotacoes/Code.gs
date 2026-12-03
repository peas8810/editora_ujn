const BOOK_FOLDER_ID = '1Oz-bisW47wXBGkmEkR5zeJ1AfPTk0BzY';
const BOOK_TAB = 'Cadastro de livros';
const RECORD_TAB = 'Registros complementares';
const BOOK_FIELDS = ['isbn', 'title', 'authors', 'edition', 'format', 'category', 'year', 'pages', 'description', 'documentUrl', 'coverUrl', 'isbnUrl', 'pageUrl', 'status'];
const BOOK_HEADERS = ['ISBN', 'Título', 'Autoria ou organização', 'Edição', 'Formato', 'Categoria', 'Ano', 'Páginas', 'Sinopse', 'Link do PDF', 'Link da capa', 'Link oficial do ISBN', 'Página do livro no site', 'Situação editorial'];
const RECORD_FIELDS = ['isbn', 'label', 'code', 'url', 'documentUrl'];
const RECORD_HEADERS = ['ISBN do livro', 'Tipo de registro', 'Código', 'Link oficial do registro', 'Link de documento público'];
const MIB = 1024 * 1024;

function doGet(event) {
  const requested = event?.parameter?.lang;
  const language = ['pt', 'en', 'es'].includes(requested) ? requested : '';
  if (event?.parameter?.view === 'submit') return publicSubmissionPage_(language);
  authorize_();
  const page = HtmlService.createTemplateFromFile('Admin');
  page.language = language;
  return page.evaluate()
    .setTitle('Painel editorial | Editora UJN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function listBooks() {
  authorize_();
  return catalog_().books.reverse();
}

function saveBook(form) {
  authorize_();
  const book = validatedBook_(form);
  const pdf = upload_(form.documentFile, 'PDF', 20 * MIB, ['application/pdf']);
  const cover = upload_(form.coverFile, 'capa', 4 * MIB, ['image/jpeg', 'image/png', 'image/webp']);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('O painel está ocupado. Tente novamente em instantes.');

  try {
    const catalog = catalog_();
    const matches = catalog.books.filter(entry => entry.isbn === book.isbn);
    const previous = matches[0];
    if (matches.length > 1 || (previous?.revision || '') !== form.revision) {
      throw new Error('ISBN já cadastrado ou ficha modificada. Atualize a lista antes de editar.');
    }
    if (!previous && catalog.linkedRecords.has(book.isbn)) {
      throw new Error('Já existem registros complementares para este ISBN sem uma ficha de livro. Vincule-os na planilha antes de editar a obra pelo painel.');
    }
    const published = book.status === 'Publicado';
    if (!pdf && !previous?.documentUrl && published) throw new Error('Envie o PDF para publicar a obra.');

    const staged = [];
    const moves = [];
    let writeStarted = false;
    try {
      const folder = DriveApp.getFolderById(BOOK_FOLDER_ID);
      if (published && ![DriveApp.Access.ANYONE, DriveApp.Access.ANYONE_WITH_LINK].includes(folder.getSharingAccess())) {
        throw new Error('A pasta de livros precisa permitir leitura pública por link.');
      }
      const draft = draftFolder_();
      const destination = published ? folder : draft;
      book.documentUrl = saveMedia_(pdf, previous?.documentUrl, draft, folder, destination, book.isbn, 'livro', staged, moves);
      book.coverUrl = saveMedia_(cover, previous?.coverUrl, draft, folder, destination, book.isbn, 'capa', staged, moves);
      if (published && (!driveId_(book.documentUrl) || (book.coverUrl && !driveId_(book.coverUrl)))) {
        throw new Error('Envie arquivos válidos do Drive para publicar a obra.');
      }

      const changes = [];
      const bookRow = previous?.row ?? catalog.nextBookRow;
      if (bookRow > catalog.bookSheet.getMaxRows()) changes.push(extend_(catalog.bookSheet, 1));
      changes.push(cells_(catalog.bookSheet, bookRow, BOOK_FIELDS.map(key => book[key])));

      const existing = previous?.records || [];
      const added = Math.max(0, book.records.length - existing.length);
      const needed = added ? catalog.nextRecordRow + added - 1 - catalog.recordSheet.getMaxRows() : 0;
      if (needed > 0) changes.push(extend_(catalog.recordSheet, needed));
      let nextRecordRow = catalog.nextRecordRow;
      for (let i = 0; i < Math.max(existing.length, book.records.length); i++) {
        const record = book.records[i];
        const row = existing[i]?.row ?? nextRecordRow++;
        changes.push(cells_(catalog.recordSheet, row, RECORD_FIELDS.map(key => record?.[key] ?? '')));
      }

      writeStarted = true;
      Sheets.Spreadsheets.batchUpdate({ requests: changes }, catalog.id);
    } catch (error) {
      // A timeout may arrive after Sheets has committed. Keep files if the write cannot be verified.
      let committed = false;
      let canRollback = !writeStarted;
      if (writeStarted) {
        try {
          const current = catalog_().books.find(entry => entry.isbn === book.isbn);
          committed = current?.revision === revision_(book);
          canRollback = !committed && (current?.revision || '') === (previous?.revision || '');
        } catch (verificationError) {
          console.error(verificationError);
        }
      }
      if (canRollback) {
        moves.reverse().forEach(({ file, parent }) => cleanup_(() => file.moveTo(parent)));
        staged.forEach(file => cleanup_(() => file.setTrashed(true)));
      }
      if (!committed) throw error;
    }
    return listBooks();
  } finally {
    lock.releaseLock();
  }
}

const ADMIN_MASTER_EMAIL_ = 'peas8810@gmail.com';
const ADMIN_PANEL_RELEASE_ = 'Gestão editorial • 2026-12-03 • ADM 6';

function authorize_() {
  const active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const owner = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (active !== ADMIN_MASTER_EMAIL_ || owner !== ADMIN_MASTER_EMAIL_) {
    throw new Error('Acesso restrito ao administrador máster. Entre com a conta Google autorizada e confira a conta proprietária da implantação.');
  }
}
function adminPanelStatus(){
  authorize_();
  return {email:ADMIN_MASTER_EMAIL_,role:'Administrador máster',release:ADMIN_PANEL_RELEASE_};
}

function catalog_() {
  const id = PropertiesService.getScriptProperties().getProperty('EDITORIAL_SPREADSHEET_ID');
  if (!id) throw new Error('A planilha editorial precisa ser configurada.');
  const spreadsheet = SpreadsheetApp.openById(id);
  const bookSheet = spreadsheet.getSheetByName(BOOK_TAB);
  const recordSheet = spreadsheet.getSheetByName(RECORD_TAB);
  const bookRows = rows_(bookSheet, 5, BOOK_HEADERS, BOOK_FIELDS);
  const recordRows = rows_(recordSheet, 4, RECORD_HEADERS, RECORD_FIELDS);
  const byIsbn = new Map();
  for (const record of recordRows) {
    const key = normalizeIsbn_(record.isbn);
    if (!byIsbn.has(key)) byIsbn.set(key, []);
    byIsbn.get(key).push(record);
  }
  const books = bookRows.filter(row => row.isbn || row.title).map(row => {
    const isbn = normalizeIsbn_(row.isbn);
    const entry = { ...row, isbn, records: isbn ? byIsbn.get(isbn) || [] : [] };
    return { ...entry, revision: revision_(entry) };
  });
  return { id, bookSheet, recordSheet, books, linkedRecords: byIsbn, nextBookRow: bookSheet.getLastRow() + 1, nextRecordRow: recordSheet.getLastRow() + 1 };
}

function rows_(sheet, headerRow, headers, keys) {
  if (!sheet) throw new Error('Uma das abas editoriais está ausente.');
  const grid = sheet.getRange(headerRow, 1, Math.max(1, sheet.getLastRow() - headerRow + 1), keys.length).getDisplayValues();
  if (headers.some((header, i) => grid[0][i] !== header)) throw new Error('Os cabeçalhos editoriais foram alterados.');
  return grid.slice(1).map((values, i) => ({
    row: headerRow + i + 1,
    ...Object.fromEntries(keys.map((key, column) => [key, values[column]]))
  })).filter(item => keys.some(key => item[key]));
}

function revision_(book) {
  const serialized = JSON.stringify([
    BOOK_FIELDS.map(key => book[key]),
    book.records.map(record => RECORD_FIELDS.map(key => record[key]))
  ]);
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, serialized, Utilities.Charset.UTF_8));
}

function cells_(sheet, row, values) {
  return { updateCells: {
    start: { sheetId: sheet.getSheetId(), rowIndex: row - 1, columnIndex: 0 },
    rows: [{ values: values.map(value => value === '' ? {} : { userEnteredValue: { stringValue: value } }) }],
    fields: 'userEnteredValue'
  } };
}

function extend_(sheet, length) {
  return { appendDimension: { sheetId: sheet.getSheetId(), dimension: 'ROWS', length } };
}

function validatedBook_(form) {
  const isbn = normalizeIsbn_(form.isbn);
  if (!isbn) throw new Error('Informe um ISBN válido.');
  if (!['Rascunho', 'Publicado'].includes(form.status)) throw new Error('Selecione a situação editorial.');
  if (form.status === 'Publicado' && form.publicationConsent !== 'yes') throw new Error('Confirme a autorização de publicação.');
  let records;
  try { records = JSON.parse(form.records || '[]'); } catch { throw new Error('Registros inválidos.'); }
  if (!Array.isArray(records)) throw new Error('Registros inválidos.');

  return {
    isbn,
    title: field_(form.title, 250, 'o título', true),
    authors: field_(form.authors, 1000, 'a autoria ou organização'),
    edition: field_(form.edition, 80, 'a edição'),
    format: field_(form.format, 80, 'o formato'),
    category: field_(form.category, 120, 'a categoria'),
    year: integer_(form.year, 1000, 9999, 'ano'),
    pages: integer_(form.pages, 1, 99999, 'número de páginas'),
    description: field_(form.description, 10000, 'a sinopse'),
    isbnUrl: https_(form.isbnUrl),
    pageUrl: 'https://publisherujn.com/editora/livro/?isbn=' + isbn,
    status: form.status,
    records: records.filter(record => record && [record.label, record.code, record.url, record.documentUrl].some(Boolean)).map(record => {
      const label = field_(record.label, 100, 'o tipo de registro', true);
      const code = field_(record.code, 250, 'o código');
      const url = https_(record.url);
      const documentUrl = https_(record.documentUrl);
      if (!code && !url && !documentUrl) throw new Error('Informe um código ou link em cada registro complementar.');
      return { isbn, label, code, url, documentUrl };
    })
  };
}

function field_(input, limit, label, required = false) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (required && !value) throw new Error('Preencha ' + label + '.');
  if (value.length > limit) throw new Error('Confira o tamanho do campo ' + label + '.');
  return value;
}

function integer_(input, min, max, label) {
  const value = field_(input, 10, label);
  if (value && (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)) throw new Error('Confira o campo ' + label + '.');
  return value;
}

function https_(input) {
  const value = field_(input, 2048, 'link');
  if (value && !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s\\]*)?$/i.test(value)) throw new Error('Informe links HTTPS válidos.');
  return value;
}

function driveId_(url) {
  return (url || '').match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)(?:\/|$)/)?.[1]
    || (url || '').match(/^https:\/\/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)(?:[&#]|$)/)?.[1]
    || '';
}

function draftFolder_() {
  const properties = PropertiesService.getScriptProperties();
  const id = properties.getProperty('DRAFT_FOLDER_ID');
  const folder = id ? DriveApp.getFolderById(id) : DriveApp.createFolder('Editora UJN - Rascunhos privados');
  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) throw new Error('A pasta de rascunhos precisa estar privada.');
  if (!id) properties.setProperty('DRAFT_FOLDER_ID', folder.getId());
  return folder;
}

function upload_(blob, label, maximum, types) {
  if (!blob || typeof blob.getBytes !== 'function' || !blob.getName()) return null;
  const type = String(blob.getContentType()).toLowerCase();
  const bytes = blob.getBytes();
  const chars = bytes.slice(0, 12).map(byte => String.fromCharCode(byte & 255)).join('');
  const signature = {
    'application/pdf': chars.startsWith('%PDF-'),
    'image/jpeg': chars.startsWith('\xff\xd8\xff'),
    'image/png': chars.startsWith('\x89PNG\r\n\x1a\n'),
    'image/webp': chars.startsWith('RIFF') && chars.slice(8) === 'WEBP'
  };
  if (bytes.length > maximum || !types.includes(type) || !signature[type]) throw new Error('Formato ou tamanho inválido para ' + label + '.');
  return { blob, type };
}

function saveMedia_(input, existing, draft, publicFolder, destination, isbn, label, staged, moves) {
  const marker = 'Editora UJN | ' + isbn + ' | ' + label;
  let file;
  let parent = draft;
  if (input) {
    const extension = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[input.type];
    file = draft.createFile(input.blob.setName(isbn + '-' + label + '.' + extension));
    staged.push(file);
    file.setDescription(marker);
  } else {
    const id = driveId_(existing);
    if (!id) return existing || '';
    const key = existing.match(/[?&]resourcekey=([\w-]+)/i)?.[1];
    file = key ? DriveApp.getFileByIdAndResourceKey(id, key) : DriveApp.getFileById(id);
    if (file.getDescription() !== marker) return existing;
    const parents = file.getParents();
    parent = parents.hasNext() ? parents.next() : null;
    if (!parent || ![draft.getId(), publicFolder.getId()].includes(parent.getId())) throw new Error('O arquivo foi movido no Drive. Envie um novo arquivo.');
  }
  if (parent.getId() !== destination.getId()) {
    file.moveTo(destination);
    moves.push({ file, parent });
  }
  const key = file.getResourceKey();
  return 'https://drive.google.com/file/d/' + file.getId() + '/view' + (key ? '?resourcekey=' + encodeURIComponent(key) : '');
}

function cleanup_(operation) {
  try { operation(); } catch (error) { console.error(error); }
}
function normalizeIsbn_(value) {
  const code = String(value ?? "").replace(/[\s-]/g, "").toUpperCase();
  const digit13 = (body) => String((10 - [...body].reduce(
    (sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0
  ) % 10) % 10);

  if (/^97[89]\d{10}$/.test(code) && digit13(code.slice(0, 12)) === code[12]) {
    return code;
  }

  if (/^\d{9}[\dX]$/.test(code)) {
    const check = [...code].reduce((sum, digit, index) =>
      sum + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0);
    if (check % 11 === 0) {
      const body = "978" + code.slice(0, 9);
      return body + digit13(body);
    }
  }

  return "";
}

// Cotações e orçamentos: emissão exclusiva pelo proprietário, consulta pública por código.
const QUOTE_TAB = 'Cotações e orçamentos';
const QUOTE_SIGNER = 'Pedro Emílio Amador Salomão';
const QUOTE_HEADERS = ['Código','Protocolo','Emissão','Validade','Situação','SHA-256','PDF privado','Dados privados'];
const QUOTE_PLANS = [['Essencial',50],['Standard',100],['Profissional',150],['Avançado',200],['Premium',300],['Especial',400]];
const QUOTE_EXTRA = ['ISBN adicional','Ficha catalográfica avulsa','Código de barras adicional','DOI por livro','DOI por capítulo','Capa exclusiva','Relatório de similaridade textual','Conversão para EPUB','Certificado individual de autoria','Declaração individual adicional','Publicação prioritária','Renovação anual da hospedagem'];
function quoteNorm_(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function quotePrices(){
  authorize_();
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
  if(!s&&create){s=ss.insertSheet(QUOTE_TAB);s.getRange(1,1,1,QUOTE_HEADERS.length).setValues([QUOTE_HEADERS]);s.setFrozenRows(1);}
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
function analyzeQuote(form){
  authorize_();
  const description=field_(form.request,25000,'a solicitação');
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
  const prices=Object.fromEntries(quotePrices().map(p=>[p.name,p.cents])), items=[];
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
function quoteRow_(code){
  if(!/^[a-f0-9]{32}$/.test(code))return null;
  const s=quoteSheet_(false);if(!s||s.getLastRow()<2)return null;
  const found=s.getRange(2,1,s.getLastRow()-1,1).createTextFinder(code).matchEntireCell(true).matchCase(true).findNext();
  if(!found)return null;
  return {sheet:s,row:found.getRow(),v:s.getRange(found.getRow(),1,1,8).getDisplayValues()[0]};
}
function issueQuote(form){
  authorize_();
  if(form.confirmIssue!=='yes')throw new Error('Confirme a revisão e a autorização de assinatura.');
  const cfg=JSON.parse(UrlFetchApp.fetch('https://publisherujn.com/editora/config.json',{muteHttpExceptions:false}).getContentText());
  if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.quoteVerificationScriptUrl||''))throw new Error('Validação pública ainda não configurada. Nenhum orçamento foi emitido.');
  const requester=field_(form.requester,250,'o solicitante',true), subject=field_(form.subject,250,'o objeto',true);
  const conditions=field_(form.conditions,4000,'as condições',true), request=field_(form.request,25000,'a solicitação');
  const email=field_(form.email,200,'o e-mail');
  if(email&&!quoteEmailAddress_(email))throw new Error('E-mail inválido.');
  const whatsapp=form.whatsapp?normalizeQuoteWhatsApp_(form.whatsapp):'';
  const whatsappOptIn=Boolean(whatsapp&&email&&form.whatsappNoticeConsent==='yes');
  const days=Number(form.validDays);if(!Number.isInteger(days)||days<1||days>365)throw new Error('Validade de 1 a 365 dias.');
  let items;try{items=JSON.parse(form.quoteItems);}catch(e){throw new Error('Itens inválidos.');}
  if(!Array.isArray(items)||!items.length||items.length>40)throw new Error('Informe de 1 a 40 itens.');
  items=items.map(i=>{
    const name=field_(i.name,300,'o serviço',true),qty=Number(i.qty),cents=Number(i.cents);
    if(!Number.isSafeInteger(qty)||qty<1||qty>10000||!Number.isSafeInteger(cents)||cents<0||cents>100000000)throw new Error('Quantidade ou preço inválido.');
    return {name,qty,cents};
  });
  const total=items.reduce((a,b)=>a+b.qty*b.cents,0);
  if(total<=0||total>1000000000)throw new Error('Valor total inválido.');
  const files=quoteFiles_(form), lock=LockService.getScriptLock();lock.waitLock(15000);
  let docId='',pdf=null,stored=[],writeStarted=false;
  try{
    const sheet=quoteSheet_(true),folder=quoteFolder_(), code=Utilities.getUuid().replace(/-/g,'').toLowerCase();
    const now=new Date(),date=quoteDay_(now),expiry=quoteDay_(new Date(now.getTime()+days*86400000));
    const protocol='UJN-ORC-'+date.replace(/-/g,'')+'-'+code.slice(0,12).toUpperCase();
    const url='https://publisherujn.com/editora/validar/?c='+code;
    const doc=DocumentApp.create(protocol);docId=doc.getId();
    const body=doc.getBody();body.setMarginTop(36).setMarginBottom(36).setMarginLeft(42).setMarginRight(42);
    try{const logo=UrlFetchApp.fetch('https://publisherujn.com/assets/ujn-logo.png').getBlob();const img=body.appendImage(logo);img.setWidth(54).setHeight(54);}catch(e){console.warn('Logo indisponível');}
    body.appendParagraph('EDITORA UJN LTDA | UNIFIED JOURNALS NETWORK').editAsText().setBold(true).setForegroundColor('#123a66');
    body.appendParagraph('COTAÇÃO / PROPOSTA COMERCIAL').setHeading(DocumentApp.ParagraphHeading.TITLE);
    body.appendParagraph(protocol+'   |   Emissão: '+quoteDisplayDay_(date)+'   |   Validade: '+quoteDisplayDay_(expiry));
    body.appendParagraph('Solicitante: '+requester).editAsText().setBold(true);
    body.appendParagraph('Objeto: '+subject);
    const table=body.appendTable([['Serviço / descrição','Qtd.','Valor unitário','Subtotal'],...items.map(i=>[i.name,String(i.qty),quoteMoney_(i.cents),quoteMoney_(i.qty*i.cents)])]);
    for(let j=0;j<4;j++){const cell=table.getRow(0).getCell(j);cell.setBackgroundColor('#123a66');cell.getChild(0).asParagraph().editAsText().setForegroundColor('#ffffff').setBold(true);}
    body.appendParagraph('VALOR TOTAL: '+quoteMoney_(total)).setHeading(DocumentApp.ParagraphHeading.HEADING2).editAsText().setForegroundColor('#123a66');
    body.appendParagraph('Condições comerciais').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph(conditions);
    body.appendParagraph('Assinatura eletrônica institucional').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph(QUOTE_SIGNER).editAsText().setBold(true);
    body.appendParagraph('Responsável institucional | Editora UJN LTDA');
    body.appendParagraph('Documento emitido mediante autorização no painel administrativo. Não constitui assinatura qualificada ICP-Brasil.');
    const qr=body.appendImage(quoteQrPng_(url));qr.setWidth(125).setHeight(125);
    body.appendParagraph('Autenticidade: escaneie o QR Code e compare o PDF original na página de validação.');
    body.appendParagraph(url).editAsText().setFontSize(8).setLinkUrl(url);
    body.appendParagraph('Contato: contato@ujn.ojsbr.com | publisherujn.com/editora/').editAsText().setFontSize(9);
    doc.saveAndClose();
    const blob=DriveApp.getFileById(docId).getAs(MimeType.PDF).setName(protocol+'.pdf');
    pdf=folder.createFile(blob);const nativePdfAccess=grantNativeQuoteRead_(pdf);const hash=quoteHash_(pdf.getBlob().getBytes());
    for(let i=0;i<files.length;i++)stored.push(folder.createFile(files[i].setName(protocol+'-fonte-'+(i+1)+'-'+files[i].getName())));
    const record={nativePdfAccess,downloadCode:newQuoteDownloadCode_(),requester,email,whatsapp,whatsappOptIn,weeklyReminderOptIn:whatsappOptIn&&form.weeklyReminderConsent==='yes',protocol,subject,conditions,request,items,total,sourceIds:stored.map(f=>f.getId()),signer:QUOTE_SIGNER,issuer:Session.getActiveUser().getEmail(),timestamp:now.toISOString()};
    const data=JSON.stringify(record);
    if(data.length>49000)throw new Error('Dados muito extensos. Reduza a descrição.');
    writeStarted=true;
    Sheets.Spreadsheets.Values.append({values:[[code,protocol,date,expiry,'Emitido',hash,pdf.getId(),data]]},sheet.getParent().getId(),"'"+QUOTE_TAB+"'!A:H",{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'});
    const emailState=sendQuotePdfEmail_(record,blob,url,expiry);record.emailState=emailState;
    try{saveQuoteNoticeState_(sheet,code,record);}catch(e){console.warn('Estado e-mail não gravado.');}
    const waState=email&&whatsapp?quoteNotice_(code,record,'ISSUED'):'Sem contato completo';
    record.whatsappState=waState;
    try{saveQuoteNoticeState_(sheet,code,record);}catch(e){console.warn('Estado WhatsApp não gravado.');}
    return {protocol,url,pdfUrl:pdf.getUrl(),total,expiry,emailState,waState,downloadCode:quoteDownloadCodeText_(record.downloadCode)};
  }catch(e){
    if(!writeStarted){if(pdf)cleanup_(()=>pdf.setTrashed(true));stored.forEach(f=>cleanup_(()=>f.setTrashed(true)));}
    throw e;
  }finally{if(docId)cleanup_(()=>DriveApp.getFileById(docId).setTrashed(true));lock.releaseLock();}
}
function listQuotes(){
  authorize_();
  const s=quoteSheet_(false);if(!s||s.getLastRow()<2)return [];
  return s.getRange(2,1,s.getLastRow()-1,8).getDisplayValues().reverse().filter(v=>v[0]).map(v=>{
    const d=JSON.parse(v[7]);return {code:v[0],protocol:v[1],date:v[2],expiry:v[3],status:v[4],requester:d.requester,subject:d.subject,total:d.total,email:d.email||'',whatsapp:d.whatsapp||'',optIn:d.whatsappOptIn===true,weeklyOptIn:d.weeklyReminderOptIn===true,remindersStopped:d.remindersStopped===true,reminderCompatible:quoteBookScope_(d.items||[]),lastReminderDay:d.lastReminderDay||'',lastReminderState:d.lastReminderState||'',reminderHistory:d.reminderHistory||[],waState:d.whatsappState||'Não conferido',emailState:d.emailState||'Não conferido',downloadNoticeState:d.downloadNoticeState||'',hasDownloadCode:validQuoteDownloadCode_(d.downloadCode),origin:d.issuer==='portal-publico'?'Portal público':'Administrativo',pdfUrl:v[6]?'https://drive.google.com/file/d/'+v[6]+'/view':'',url:v[5]?'https://publisherujn.com/editora/validar/?c='+v[0]:'',attachments:(d.sourceIds||[]).map(id=>'https://drive.google.com/file/d/'+id+'/view')};
  });
}
function retryQuoteNotice(code){
  authorize_();const r=quoteRow_(String(code));if(!r)throw new Error('Orçamento não encontrado.');
  const d=JSON.parse(r.v[7]);d.protocol=r.v[1];d.whatsappState=quoteNotice_(code,d,r.v[4]==='Revogado'?'REVOKED':r.v[4]==='Em análise'?'RECEIVED':'ISSUED');saveQuoteNoticeState_(r.sheet,code,d);return d.whatsappState;
}
function revokeQuote(code){
  authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{const r=quoteRow_(String(code));if(!r)throw new Error('Orçamento não encontrado.');r.sheet.getRange(r.row,5).setValue('Revogado');const d=JSON.parse(r.v[7]);d.protocol=r.v[1];d.whatsappState=quoteNotice_(code,d,'REVOKED');saveQuoteNoticeState_(r.sheet,code,d);return listQuotes();}finally{lock.releaseLock();}
}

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

function initializeQuoteRegistry(){authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);try{const s=quoteSheet_(true);quoteFolder_();return 'Registro de cotações pronto: '+s.getName();}finally{lock.releaseLock();}}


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
      payload:JSON.stringify({code,protocol:data.protocol,received_at:data.timestamp,name:data.requester,email:data.email,whatsapp:data.whatsapp,download_code:(event==='ISSUED'||event==='DOWNLOAD_READY'||String(event).startsWith('REMINDER_'))&&validQuoteDownloadCode_(data.downloadCode)?data.downloadCode:undefined,opt_in:data.whatsappOptIn===true&&(!String(event).startsWith('REMINDER_')||(data.weeklyReminderOptIn===true&&data.remindersStopped!==true)),book_scope:quoteBookScope_(data.items||[])||(event==='RECEIVED'&&/\bpublicacao\s+(?:de|do|de um)\s+livro\b/.test(quoteNorm_(data.request))),event})
    });
    const body=JSON.parse(r.getContentText());
    if(r.getResponseCode()!==200||!body.ok)return 'Pendente — integração HTTP '+r.getResponseCode();
    return String(body.state||'Registrado').slice(0,120);
  }catch(e){return 'Pendente — falha de integração';}
}

function saveQuoteNoticeState_(sheet,code,record){
  const found=sheet.getRange(2,1,sheet.getLastRow()-1,1).createTextFinder(code).matchEntireCell(true).matchCase(true).findNext();
  if(found)sheet.getRange(found.getRow(),8).setValue(JSON.stringify(record));
}


// Somente no projeto privado. Nunca expor o agendador no projeto público.
function quoteReminderDue_(v,d,today){
  if(v[4]!=='Emitido'||!v[5]||!v[3]||v[3]<today||d.whatsappOptIn!==true||d.weeklyReminderOptIn!==true||d.remindersStopped===true||!d.whatsapp||!d.email||!quoteBookScope_(d.items||[]))return null;
  const day=x=>Date.parse(x+'T00:00:00Z')/86400000;
  const age=day(today)-day(v[2]),last=d.lastReminderDay?day(today)-day(d.lastReminderDay):age;
  if(!Number.isFinite(age)||age<7||last<7)return null;
  const slot=Math.floor(age/7);if(slot<1||slot>52||slot<=Number(d.lastReminderSlot||0))return null;
  return slot;
}
function runQuoteReminders_(){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('QUOTE_REMINDERS_ENABLED')!=='true')return;
  const now=new Date(),hour=Number(Utilities.formatDate(now,'America/Sao_Paulo','HH'));if(hour<9||hour>=18)return;
  const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
  try{
    const s=quoteSheet_(false);if(!s||s.getLastRow()<2)return;
    const today=quoteDay_(now),rows=s.getRange(2,1,s.getLastRow()-1,8).getDisplayValues();
    let attempts=0;
    for(const v of rows){
      if(attempts>=8)break;
      let d;try{d=JSON.parse(v[7]);}catch(e){continue;}
      const slot=quoteReminderDue_(v,d,today);if(!slot)continue;
      // Releitura imediatamente antes do envio: revogação ou cancelamento interrompem a fila.
      const r=quoteRow_(v[0]);if(!r)continue;
      d=JSON.parse(r.v[7]);if(quoteReminderDue_(r.v,d,today)!==slot)continue;
      if(d.lastReminderAttemptDay===today)continue;
      d.protocol=r.v[1];d.lastReminderAttemptDay=today;
      saveQuoteNoticeState_(r.sheet,v[0],d);attempts++;
      if(!validQuoteDownloadCode_(d.downloadCode)){d.downloadCode=newQuoteDownloadCode_();saveQuoteNoticeState_(r.sheet,v[0],d);}
      const state=quoteNotice_(v[0],d,'REMINDER_'+slot);
      d.lastReminderState=state;
      // Falhas pré-envio podem ser retomadas no dia seguinte; resultado incerto não é reenviado.
      if(!String(state).startsWith('Pendente')){
        d.lastReminderDay=today;d.lastReminderSlot=slot;
        d.reminderHistory=(Array.isArray(d.reminderHistory)?d.reminderHistory:[]).concat([{date:today,slot,state}]).slice(-52);
      }
      saveQuoteNoticeState_(r.sheet,v[0],d);
    }
  }finally{lock.releaseLock();}
}
function installQuoteReminderTrigger(){
  authorize_();
  if(!PropertiesService.getScriptProperties().getProperty('BRAIN_BOOK_SUBMISSION_TOKEN'))throw new Error('Configure a credencial privada do Brain antes de ativar.');
  const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='runQuoteReminders_'))ScriptApp.newTrigger('runQuoteReminders_').timeBased().everyHours(1).create();
    PropertiesService.getScriptProperties().setProperty('QUOTE_REMINDERS_ENABLED','true');
    return 'Agendamento de lembretes ativo: conferência horária, envio em horário comercial, intervalo mínimo de sete dias.';
  }finally{lock.releaseLock();}
}
function stopQuoteReminders(code){
  authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    const r=quoteRow_(String(code));if(!r)throw new Error('Orçamento não encontrado.');
    const d=JSON.parse(r.v[7]);d.remindersStopped=true;d.remindersStoppedAt=new Date().toISOString();
    saveQuoteNoticeState_(r.sheet,code,d);return listQuotes();
  }finally{lock.releaseLock();}
}
function stopQuoteWhatsApp(code){
  authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    const r=quoteRow_(String(code));if(!r)throw new Error('Orçamento não encontrado.');
    const d=JSON.parse(r.v[7]);d.whatsappOptIn=false;d.weeklyReminderOptIn=false;d.remindersStopped=true;d.whatsappOptOutAt=new Date().toISOString();
    saveQuoteNoticeState_(r.sheet,code,d);return listQuotes();
  }finally{lock.releaseLock();}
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


function prepareQuoteDownload(code){
  authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    const r=quoteRow_(String(code));if(!r||r.v[4]!=='Emitido')throw new Error('Orçamento emitido não localizado.');
    const d=JSON.parse(r.v[7]);quoteOriginalBlob_(r.v);
    if(!validQuoteDownloadCode_(d.downloadCode)){d.downloadCode=newQuoteDownloadCode_();saveQuoteNoticeState_(r.sheet,code,d);}
    return quoteDownloadCodeText_(d.downloadCode);
  }finally{lock.releaseLock();}
}
function resendQuoteDocument(input){
  authorize_();const lock=LockService.getScriptLock();lock.waitLock(15000);
  try{
    const code=String(input?.code||''),channel=String(input?.channel||''),r=quoteRow_(code);
    if(!r||r.v[4]!=='Emitido'||input.confirm!==true||!['email','whatsapp'].includes(channel))throw new Error('Confira a solicitação de envio.');
    const d=JSON.parse(r.v[7]),blob=quoteOriginalBlob_(r.v);
    if(!validQuoteDownloadCode_(d.downloadCode)){d.downloadCode=newQuoteDownloadCode_();saveQuoteNoticeState_(r.sheet,code,d);}
    d.protocol=r.v[1];
    if(channel==='email'){
      d.emailState=sendQuotePdfEmail_(d,blob,'https://publisherujn.com/editora/validar/?c='+code,r.v[3]);
      d.emailRetriedAt=new Date().toISOString();
    }else{
      if(d.whatsappOptIn!==true)throw new Error('Cliente não autorizou avisos pelo WhatsApp.');
      d.downloadNoticeState=quoteNotice_(code,d,'DOWNLOAD_READY');
      d.downloadNoticeAt=new Date().toISOString();
    }
    saveQuoteNoticeState_(r.sheet,code,d);
    return {code:quoteDownloadCodeText_(d.downloadCode),state:channel==='email'?d.emailState:d.downloadNoticeState};
  }finally{lock.releaseLock();}
}


// Private, read-only contact directory derived from existing quotation records.
function quoteContactRows_(values){
  const rows=[];let skipped=0;
  for(const v of values){
    if(!v[0])continue;
    let d;try{d=JSON.parse(v[7]);if(!d||typeof d!=='object')throw Error('invalid');}catch(e){skipped++;continue;}
    const str=x=>typeof x==='string'?x:'';
    const name=str(d.requester),email=str(d.email),phone=str(d.whatsapp);
    if(!name&&!email&&!phone){skipped++;continue;}
    rows.push({name,email,phone,protocol:str(v[1]),date:str(v[2]),status:str(v[4]),origin:d.issuer==='portal-publico'?'Portal público':'Administrativo',timestamp:str(d.timestamp),optIn:d.whatsappOptIn===true,weekly:d.whatsappOptIn===true&&d.weeklyReminderOptIn===true&&d.remindersStopped!==true,notice:str(d.whatsappState),emailState:str(d.emailState)});
  }
  rows.sort((a,b)=>(b.timestamp||b.date).localeCompare(a.timestamp||a.date)||b.protocol.localeCompare(a.protocol));
  return {rows,skipped};
}
function listQuoteContacts(){
  authorize_();
  const s=quoteSheet_(false);
  if(!s||s.getLastRow()<2)return {rows:[],skipped:0};
  return quoteContactRows_(s.getRange(2,1,s.getLastRow()-1,8).getDisplayValues());
}


function adminOverview(){
  authorize_();
  const result={issued:null,review:null,contacts:null,bookCount:null,submissions:null,accepted:null,eligible:null,unconfirmedEmail:null,noticeRows:[],errors:[]};
  try{
    const rows=listQuotes(),today=quoteDay_(new Date());
    result.issued=rows.filter(r=>r.status==='Emitido').length;result.review=rows.filter(r=>r.status==='Em análise').length;
    const norm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
    const keys=new Set(rows.filter(r=>r.requester||r.email||r.whatsapp).map(r=>{const n=norm(r.requester),m=norm(r.email),p=String(r.whatsapp||'').replace(/\D/g,'');return n&&m&&p?JSON.stringify([n,m,p]):r.protocol;}));result.contacts=keys.size;
    result.accepted=rows.filter(r=>r.waState==='ACCEPTED'||r.downloadNoticeState==='ACCEPTED').length;
    result.eligible=rows.filter(r=>r.status==='Emitido'&&r.expiry>=today&&r.optIn&&r.weeklyOptIn&&!r.remindersStopped&&r.reminderCompatible).length;
    result.unconfirmedEmail=rows.filter(r=>r.status==='Emitido'&&r.email&&r.emailState!=='E-mail enviado').length;
    result.noticeRows=rows.slice(0,100).map(r=>({protocol:r.protocol,email:r.emailState,whatsapp:r.waState,downloadNotice:r.downloadNoticeState,last:r.lastReminderDay,reminder:r.remindersStopped?'Encerrados':!r.optIn||!r.weeklyOptIn?'Sem autorização':!r.reminderCompatible?'Modelo incompatível':r.status!=='Emitido'||r.expiry<today?'Inativos':'Elegíveis'}));
  }catch(e){result.errors.push('Orçamentos indisponíveis');}
  try{result.bookCount=catalog_().books.length;}catch(e){result.errors.push('Catálogo indisponível');}
  try{const s=listBookProposals();if(s.configured)result.submissions=s.items.length;else result.errors.push('Submissões não configuradas');}catch(e){result.errors.push('Submissões indisponíveis');}
  return result;
}


function grantNativeQuoteRead_(pdf){
  try{
    Drive.Permissions.create({type:'user',role:'reader',emailAddress:'editora-ujn-documentos@editora-ujn.iam.gserviceaccount.com'},pdf.getId(),{sendNotificationEmail:false});
    return true;
  }catch(e){console.warn('Permissão de leitura do PDF para consulta nativa não concedida. Emissão preservada.');return false;}
}
