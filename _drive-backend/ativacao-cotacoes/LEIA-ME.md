# Pacote de ativação — Cotações UJN

## 1. Painel existente (privado)
No projeto Apps Script que já atende a área administrativa, faça backup dos arquivos existentes. Use **Code.gs**, **Admin.html** e **appsscript.json** desta pasta de ativação, que já incluem o módulo de cotações e QR. Não duplique Quotes.gs, QuoteQr.gs, QuotesAdmin.html nem QuoteVerify.html; se já os adicionou conforme o primeiro guia, remova essas cópias duplicadas antes de usar o pacote consolidado. Preserve os demais arquivos existentes e as propriedades do projeto. Se Submissions.gs e Submit.html ainda não existem, adicione as versões originais da pasta _drive-backend; não ative a implantação pública para submissões neste procedimento. No manifesto, os serviços avançados são Sheets v4 e Drive v3. Autorize Google Docs, Drive e requisições externas. Em Implantar > Gerenciar implantações, edite a implantação privada atual e escolha Nova versão. Execute como proprietário e acesso Somente eu; mantenha o URL existente.

## 2. Verificador público separado
Crie um NOVO projeto Apps Script chamado Editora UJN - Validação de orçamentos. Copie **Verificador.gs** desta pasta para o arquivo Code.gs desse novo projeto (não para o painel administrativo). Em Configurações > Propriedades do script, configure EDITORIAL_SPREADSHEET_ID com o mesmo valor privado do painel administrativo. O código deste novo projeto só consulta o registro e não oferece operações administrativas. No manifesto, opcionalmente use Verificador-manifesto.json para fixar acesso de leitura à planilha. Implante como Aplicativo da Web, Executar como eu, acesso Qualquer pessoa (inclusive sem login), autorize a consulta à planilha. Copie o URL público terminado em /exec.

## 3. Configuração final
Registre o URL público na chave quoteVerificationScriptUrl de editora/config.json, sem alterar appsScriptUrl nem submissionScriptUrl. A emissão continua bloqueada até essa configuração. Teste anonimamente o verificador, emita uma cotação fictícia no painel privado, escaneie o QR, compare o PDF original e um PDF alterado e revogue o teste. Os anexos e PDFs permanecem privados. Não compartilhe credenciais nem o ID da planilha publicamente. A assinatura é institucional, não ICP-Brasil.

A implementação inicial utiliza extração/OCR e regras de tarifação, com confirmação manual antes da assinatura. Não é IA generativa.
