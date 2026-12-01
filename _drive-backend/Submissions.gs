const SUBMISSION_TAB = 'Submissões de livros';
const EDITORIAL_EMAIL = 'contato@ujn.ojsbr.com';
const SUBMISSION_FIELDS = ['id', 'received', 'name', 'email', 'title', 'fileId', 'notification', 'status', 'amount', 'qrId', 'accepted', 'whatsapp', 'brainSynced', 'whatsappNoticeConsent'];
const SUBMISSION_HEADERS = ['Protocolo', 'Recebido em', 'Nome', 'E-mail', 'Título', 'Arquivo no Drive', 'Aviso à editora', 'Situação', 'Custeio', 'QR Pix no Drive', 'Aceito em', 'WhatsApp', 'Registrado no Brain UJN', 'Autorização de avisos WhatsApp'];
const BRAIN_BOOK_INTAKE = 'https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-book-submission-contact';
const PIX_TYPES = ['image/png', 'image/jpeg'];
const SUBMISSION_PENDING = 'Em análise';
const SUBMISSION_SENDING = 'Envio a conferir';
const SUBMISSION_ACCEPTED = 'Aceito';

function initializeBookBrainConnection() {
  authorize_();
  const props = PropertiesService.getScriptProperties();
  const existing = props.getProperty('BRAIN_BOOK_SUBMISSION_TOKEN');
  const secret = existing || (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  if (!existing) props.setProperty('BRAIN_BOOK_SUBMISSION_TOKEN', secret);
  const fingerprint = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
  console.log('Identificador público da conexão Brain UJN: ' + fingerprint);
}

function setupBookSubmissions() {
  authorize_();
  return withSubmissionLock_(() => {
    const props = PropertiesService.getScriptProperties();
    const spreadsheet = submissionSpreadsheet_();
    let sheet = spreadsheet.getSheetByName(SUBMISSION_TAB);
    if (!sheet) {
      sheet = spreadsheet.insertSheet(SUBMISSION_TAB);
      sheet.getRange(1, 1, 1, SUBMISSION_HEADERS.length).setValues([SUBMISSION_HEADERS]);
      sheet.setFrozenRows(1);
      SpreadsheetApp.flush();
    }
    submissionRecords_();
    if (!props.getProperty('SUBMISSION_FOLDER_ID')) {
      const folder = DriveApp.createFolder('Editora UJN - Submissões privadas de livros');
      props.setProperty('SUBMISSION_FOLDER_ID', folder.getId());
    }
    submissionFolder_();
    if (!props.getProperty('SUBMISSION_TOKEN_SECRET')) {
      props.setProperty('SUBMISSION_TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
    }
    return true;
  });
}

function publicSubmissionPage_(language) {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('SUBMISSION_TOKEN_SECRET');
  const page = HtmlService.createTemplateFromFile('Submit');
  page.language = language;
  const token = Utilities.getUuid() + '.' + Date.now();
  page.token = secret && props.getProperty('BRAIN_BOOK_SUBMISSION_TOKEN')
    ? token + '.' + signSubmissionToken_(token, secret) : '';
  return page.evaluate()
    .setTitle('Quero publicar meu livro | Editora UJN')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function submitBookProposal(form) {
  const id = submissionTokenId_(form?.token);
  if (field_(form.website, 120, 'site')) throw new Error('Não foi possível registrar a proposta.');
  const name = field_(form.authorName, 150, 'o nome', true);
  const email = field_(form.email, 254, 'o e-mail', true);
  const whatsapp = normalizeBookWhatsApp_(form.whatsapp);
  const title = field_(form.title, 250, 'o título', true);
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new Error('Informe um e-mail válido.');
  const document = upload_(form.documentFile, 'o manuscrito em PDF (até 20 MB)', 20 * MIB, ['application/pdf']);
  if (!document) throw new Error('Anexe o manuscrito em PDF.');

  return withSubmissionLock_(() => {
    const { spreadsheet, sheet, items } = submissionRecords_();
    const existing = items.find(item => item.id === id);
    if (existing) {
      completeBookSubmission_(sheet, existing);
      return { id };
    }
    const since = new Date(Date.now() - 3600000).toISOString();
    const recentByAuthor = items.filter(item => item.received >= since && item.email.toLowerCase() === email.toLowerCase());
    if (recentByAuthor.length >= 5) throw new Error('Você atingiu o limite de cinco propostas por hora. Tente novamente mais tarde.');
    const folder = submissionFolder_();
    const previous = folder.getFilesByName(id + '.pdf');
    const file = previous.hasNext() ? previous.next() : folder.createFile(document.blob.setName(id + '.pdf'));
    const item = { id, received: new Date().toISOString(), name, email, title, fileId: file.getId(), notification: 'Pendente', status: SUBMISSION_PENDING, whatsapp, whatsappNoticeConsent: form.whatsappNoticeConsent === 'yes' ? 'Sim' : 'Não' };
    try {
      const result = Sheets.Spreadsheets.Values.append(
        { values: [SUBMISSION_FIELDS.map(key => item[key] || '')] },
        spreadsheet.getId(),
        "'" + SUBMISSION_TAB + "'!A:N",
        { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' }
      );
      item.row = Number(result.updates.updatedRange.match(/!A(\d+):/)[1]);
    } catch (error) {
      console.error('Registro da proposta ' + id, error);
      throw new Error('Não foi possível confirmar o registro. Tente novamente nesta página.');
    }
    completeBookSubmission_(sheet, item);
    return { id };
  });
}

function listBookProposals() {
  authorize_();
  const configured = Boolean(PropertiesService.getScriptProperties().getProperty('SUBMISSION_TOKEN_SECRET'));
  if (!configured) return { configured: false, items: [] };
  return { configured, items: submissionRecords_().items.reverse() };
}

function retryBookProposalNotice(id) {
  authorize_();
  return withSubmissionLock_(() => {
    const { sheet, items } = submissionRecords_();
    const item = items.find(record => record.id === id);
    if (!item) throw new Error('Proposta não encontrada.');
    syncBookSubmissionContact_(sheet, item);
    sendSubmissionNotice_(sheet, item);
    return true;
  });
}

function retryBookProposalContact(id) {
  authorize_();
  return withSubmissionLock_(() => {
    const { sheet, items } = submissionRecords_();
    const item = items.find(record => record.id === id);
    if (!item) throw new Error('Proposta não encontrada.');
    completeBookSubmission_(sheet, item);
    return true;
  });
}

function normalizeBookWhatsApp_(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  const error = 'Informe um WhatsApp válido com DDD ou código do país.';
  if (value.length > 32 || !/^(?:\+[0-9]|[0-9(])[0-9 ().-]*$/.test(value)) throw new Error(error);
  const digits = value.replace(/\D/g, '');
  const number = value.startsWith('+') ? digits : '55' + digits;
  if ((!value.startsWith('+') && !/^[1-9][0-9]{9,10}$/.test(digits)) ||
      !/^[1-9][0-9]{7,14}$/.test(number) ||
      (number.startsWith('55') && !/^55[1-9][0-9]{9,10}$/.test(number))) {
    throw new Error(error);
  }
  return '+' + number;
}

function completeBookSubmission_(sheet, item) {
  syncBookSubmissionContact_(sheet, item);
  try { sendSubmissionNotice_(sheet, item); } catch (error) { console.error('Aviso da proposta ' + item.id, error); }
}

function syncBookSubmissionContact_(sheet, item) {
  const accepted = item.status === SUBMISSION_ACCEPTED && item.accepted ? new Date(item.accepted).toISOString() : null;
  if (!item.whatsapp || (item.brainSynced && (!accepted || Date.parse(item.brainSynced) >= Date.parse(accepted)))) return;
  const secret = PropertiesService.getScriptProperties().getProperty('BRAIN_BOOK_SUBMISSION_TOKEN');
  const message = 'O manuscrito foi salvo, mas o WhatsApp ainda não foi registrado. Tente novamente nesta página.';
  try {
    if (!secret) throw new Error('Integração não configurada.');
    const response = UrlFetchApp.fetch(BRAIN_BOOK_INTAKE, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-ujn-book-token': secret },
      payload: JSON.stringify({
        protocol: item.id, received_at: item.received, author_name: item.name,
        book_title: item.title, whatsapp: item.whatsapp, email: item.email, accepted_at: accepted, whatsapp_opt_in: item.whatsappNoticeConsent === 'Sim'
      }),
      followRedirects: false,
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200 || JSON.parse(response.getContentText()).ok !== true) {
      throw new Error('HTTP ' + response.getResponseCode());
    }
    const synced = new Date().toISOString();
    sheet.getRange(item.row, 13).setValue(synced);
    SpreadsheetApp.flush();
    item.brainSynced = synced;
  } catch (error) {
    console.error('Falha ao sincronizar a proposta ' + item.id + ': ' + error.name);
    throw new Error(message);
  }
}

function acceptBookProposal(form) {
  authorize_();
  const id = field_(form?.proposalId, 36, 'o protocolo', true);
  const amount = field_(form.amount, 18, 'o valor do custeio', true);
  if (!/^[0-9]{1,8}(?:[,.][0-9]{1,2})?$/.test(amount) || Number(amount.replace(',', '.')) <= 0) {
    throw new Error('Informe o valor do custeio em reais, por exemplo 1300,00.');
  }
  const total = Number(amount.replace(',', '.')).toFixed(2).replace('.', ',');
  const qr = upload_(form.qrFile, 'o QR Code Pix (PNG ou JPG, até 2 MB)', 2 * MIB, PIX_TYPES);
  if (!qr || form.confirmPix !== 'yes') throw new Error('Anexe e confirme o QR Code Pix do valor informado.');

  return withSubmissionLock_(() => {
    const { sheet, items } = submissionRecords_();
    const item = items.find(record => record.id === id);
    if (!item) throw new Error('Proposta não encontrada.');
    if (item.status === SUBMISSION_ACCEPTED) {
      syncBookSubmissionContact_(sheet, item);
      return true;
    }
    if (item.status !== SUBMISSION_PENDING) throw new Error('Confira o envio anterior antes de aceitar novamente.');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('A cota diária de e-mails foi atingida. Tente novamente mais tarde.');

    const qrName = id + '-pix.' + (qr.type === 'image/png' ? 'png' : 'jpg');
    const attachment = qr.blob.setName(qrName);
    const file = submissionFolder_().createFile(attachment);
    const state = sheet.getRange(item.row, 8, 1, 4);
    state.setValues([[SUBMISSION_SENDING, 'R$ ' + total, file.getId(), '']]);
    SpreadsheetApp.flush();
    try {
      MailApp.sendEmail({
        to: item.email,
        replyTo: EDITORIAL_EMAIL,
        name: 'Editora UJN',
        subject: 'Aceite editorial do seu livro | Editora UJN',
        body: 'Olá, ' + item.name + '!\n\nRecebemos e aceitamos sua proposta de publicação.\n\n' +
          'Título: ' + item.title + '\nProtocolo: ' + id + '\nCusteio: R$ ' + total +
          '\n\nUse o QR Code Pix em anexo para pagar o custeio. Em caso de dúvida, responda a este e-mail.\n\nEditora UJN',
        attachments: [attachment]
      });
    } catch (error) {
      console.error('Aceite da proposta ' + id, error);
      throw new Error('O envio do aceite precisa ser conferido. Consulte a atividade de e-mail antes de tentar novamente.');
    }
    item.accepted = new Date().toISOString();
    item.status = SUBMISSION_ACCEPTED;
    state.setValues([[item.status, 'R$ ' + total, file.getId(), item.accepted]]);
    SpreadsheetApp.flush();
    item.brainSynced = '';
    syncBookSubmissionContact_(sheet, item);
    return true;
  });
}

function sendSubmissionNotice_(sheet, item) {
  if (item.notification === 'Enviado') return;
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('A cota diária de e-mails foi atingida.');
  MailApp.sendEmail({
    to: EDITORIAL_EMAIL,
    name: 'Editora UJN',
    replyTo: item.email,
    subject: 'Novo livro submetido | Editora UJN',
    body: 'Uma proposta de livro foi registrada.\n\nProtocolo: ' + item.id +
      '\nAutor(a): ' + item.name + '\nE-mail: ' + item.email +
      (item.whatsapp ? '\nWhatsApp: ' + item.whatsapp : '') + '\nTítulo: ' + item.title +
      '\n\nAbra o painel editorial para consultar o manuscrito e avaliar a proposta.'
  });
  sheet.getRange(item.row, 7).setValue('Enviado');
  SpreadsheetApp.flush();
}

function submissionSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('EDITORIAL_SPREADSHEET_ID');
  if (!id) throw new Error('Configure a planilha editorial no Apps Script.');
  return SpreadsheetApp.openById(id);
}

function submissionRecords_() {
  const spreadsheet = submissionSpreadsheet_();
  const sheet = spreadsheet.getSheetByName(SUBMISSION_TAB);
  if (sheet) {
    const headers = sheet.getRange(1, 12, 1, 2);
    if (headers.getDisplayValues()[0].every(value => !value)) {
      headers.setValues([SUBMISSION_HEADERS.slice(11, 13)]);
      SpreadsheetApp.flush();
    }
  }
  if (sheet && !sheet.getRange(1, 14).getDisplayValue()) {
    sheet.getRange(1, 14).setValue(SUBMISSION_HEADERS[13]);
    SpreadsheetApp.flush();
  }
  const items = rows_(sheet, 1, SUBMISSION_HEADERS, SUBMISSION_FIELDS);
  return { spreadsheet, sheet, items };
}

function submissionFolder_() {
  const id = PropertiesService.getScriptProperties().getProperty('SUBMISSION_FOLDER_ID');
  if (!id) throw new Error('As submissões ainda não foram ativadas.');
  const folder = DriveApp.getFolderById(id);
  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) throw new Error('A pasta de submissões precisa estar privada.');
  return folder;
}

function withSubmissionLock_(operation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('O sistema está ocupado. Tente novamente em instantes.');
  try { return operation(); } finally { lock.releaseLock(); }
}

function signSubmissionToken_(data, secret) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(data, secret));
}

function submissionTokenId_(token) {
  const secret = PropertiesService.getScriptProperties().getProperty('SUBMISSION_TOKEN_SECRET');
  if (!secret) throw new Error('As submissões ainda não foram ativadas.');
  const match = typeof token === 'string' && token.match(/^([0-9a-f-]{36})\.(\d{13})\.([A-Za-z0-9_-]{43}=)$/);
  if (!match || Date.now() - Number(match[2]) >= 7200000 ||
      signSubmissionToken_(match[1] + '.' + match[2], secret) !== match[3]) {
    throw new Error('A sessão do formulário venceu. Recarregue a página e tente novamente.');
  }
  return match[1];
}

function revokeBookWhatsappNotices(id) {
  authorize_();
  return withSubmissionLock_(() => {
    const { sheet, items } = submissionRecords_();
    const item = items.find(record => record.id === id);
    if (!item) throw new Error('Proposta não encontrada.');
    const secret = PropertiesService.getScriptProperties().getProperty('BRAIN_BOOK_SUBMISSION_TOKEN');
    if (!secret) throw new Error('Integração não configurada.');
    const response = UrlFetchApp.fetch(BRAIN_BOOK_INTAKE, {
      method: 'post', contentType: 'application/json',
      headers: { 'x-ujn-book-token': secret },
      payload: JSON.stringify({ action: 'revoke_notices', protocol: item.id }),
      followRedirects: false, muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200 || JSON.parse(response.getContentText()).ok !== true) throw new Error('Não foi possível cancelar os avisos. Tente novamente.');
    sheet.getRange(item.row, 14).setValue('Revogado');
    SpreadsheetApp.flush();
    return true;
  });
}

/** Importação de contatos anteriores: somente administrador, não envia avisos nem altera autorizações. */
function syncExistingBookEditorialContacts() {
  authorize_();
  return withSubmissionLock_(() => {
    const {items} = submissionRecords_();
    const props = PropertiesService.getScriptProperties();
    const secret = props.getProperty('BRAIN_BOOK_SUBMISSION_TOKEN');
    if (!secret) throw new Error('Integração não configurada.');
    let synced = 0, failed = 0;
    for (const item of items) {
      if (!item.whatsapp || !item.email) continue;
      try {
        const response = UrlFetchApp.fetch(BRAIN_BOOK_INTAKE, {
          method: 'post', contentType: 'application/json',
          headers: {'x-ujn-book-token': secret},
          payload: JSON.stringify({protocol: item.id,received_at: new Date(item.received).toISOString(),author_name: item.name,book_title: item.title,whatsapp: normalizeBookWhatsApp_(item.whatsapp),email: item.email,whatsapp_opt_in: false}),
          followRedirects: false,muteHttpExceptions: true
        });
        if (response.getResponseCode() === 200 && JSON.parse(response.getContentText()).ok === true) synced++; else failed++;
      } catch (_) { failed++; }
    }
    return {synced,failed};
  });
}
