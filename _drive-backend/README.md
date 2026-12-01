# Painel editorial da Editora UJN

O painel do Apps Script cadastra as obras na planilha editorial privada. A sincronização existente gera `editora/obras.json` a partir dessa planilha. Os arquivos enviados pelo painel ficam em uma pasta privada enquanto a obra é rascunho. Quando a obra é marcada como publicada, o painel move o PDF e a capa para a pasta de livros da Editora UJN e grava os links na ficha. O endereço público é gerado pelo ISBN.

## Implantação

1. Em [Apps Script](https://script.google.com/), use a conta Google responsável, com permissão de edição na planilha editorial e na pasta de livros. Crie um projeto independente e copie `Code.gs`, `Admin.html` (arquivo HTML chamado `Admin`) e `appsscript.json`. O manifesto habilita o serviço avançado Google Sheets.
2. Em **Configurações do projeto → Propriedades do script**, adicione `EDITORIAL_SPREADSHEET_ID` com o ID da planilha privada que já alimenta o catálogo.
3. Em **Implantar → Nova implantação → Aplicativo da Web**, selecione **Executar como eu** e restrinja o acesso a **Somente eu**. Autorize o Drive e o Google Sheets com a conta responsável.
4. Salve o URL da implantação terminado em `/exec` na chave `appsScriptUrl` de `editora/config.json`. O URL do painel pode ser publicado. A conta, o ID da planilha e as permissões são administrados no Google.
5. Abra a [área administrativa](https://publisherujn.com/editora/administracao/). Teste um rascunho com um PDF e confira a ficha e o arquivo no Drive. Confira o acesso à página por ISBN após a sincronização de uma obra autorizada.

## Limites e operação

- O formulário aceita PDF de até 20 MB e capa opcional de até 4 MB. O PDF é obrigatório para publicar.
- Selecione **Publicado** e confirme a autorização para incluir a obra no catálogo. A página fica disponível depois da próxima sincronização.
- Ao passar uma obra para **Rascunho**, o painel devolve os arquivos atuais gerenciados por ele à pasta privada. Para arquivos cadastrados fora do painel, o acesso direto segue as permissões do Drive. A troca de um arquivo mantém a versão anterior no Drive.
- Para atualizar o painel, publique uma nova versão dentro da implantação existente, preservando seu URL.

## Ativar submissões de livros

1. Abra o projeto Apps Script que atende o painel existente. Atualize `Code.gs`, `Admin.html` e `appsscript.json`. Adicione o arquivo de script `Submissions.gs` e o HTML `Submit.html` (arquivo HTML chamado `Submit`).
2. No editor do Apps Script, execute `initializeBookBrainConnection` com a conta proprietária. A função guarda a chave nas propriedades privadas do script e mostra somente o identificador SHA-256 no registro de execução. No projeto Supabase do Brain UJN, registre esse identificador em `ujn_book_submission_intake_key`, na coluna `sha256`, com `singleton = true`. A função `ujn-book-submission-contact` confere o identificador antes de gravar os contatos.
3. Atualize a implantação privada existente com uma versão nova. Mantenha **Executar como eu** e **Somente eu**. Autorize o envio de e-mails e as requisições externas. No painel, clique em **Consultar submissões** e **Preparar submissões**. Isso cria uma pasta privada no Drive e a aba **Submissões de livros** na planilha editorial.
4. Crie uma segunda implantação do mesmo projeto com **Executar como eu** e acesso **Qualquer pessoa**. Preserve as permissões da implantação administrativa. Copie apenas o URL da nova implantação, terminado em `/exec` e sem parâmetros, para a propriedade `submissionScriptUrl` de `editora/config.json`. O site adiciona `view=submit` e o idioma selecionado ao link que abre o formulário. Sem URL configurado, a página mostra o contato da editora.
5. Teste o formulário em uma janela anônima com um PDF e contatos de teste sob seu controle. Confira o protocolo, o PDF na pasta privada, o aviso em `contato@ujn.ojsbr.com` e o WhatsApp em **Brain UJN → WhatsApp OJS → Cadastros & envios → Propostas de livros · Editora UJN** com acesso de superadministrador. Confirme que a implantação privada exige login e que o usuário anônimo tem acesso somente ao formulário.
6. No painel, clique em **Preparar aceite**, informe o valor aprovado e anexe a imagem do QR Code Pix emitido pelo banco para aquela cobrança. Confira o recebedor e o valor antes de escolher **Aceitar e enviar e-mail com Pix**. O autor recebe o aceite e a imagem em anexo. O aceite é separado da publicação do livro no catálogo.

Cada proposta registra o WhatsApp no Brain UJN com o protocolo, o nome, o título e a data de recebimento. Se a sincronização falhar, a proposta e o PDF ficam salvos no Drive. O autor pode tentar novamente na mesma página e a equipe pode usar **Registrar WhatsApp no Brain UJN** no painel editorial. Os registros anteriores continuam disponíveis. A integração é para acompanhamento editorial.

Se o aviso à editora ficar pendente, use **Reenviar aviso à editora**. Se uma proposta ficar em **Envio a conferir**, confira o registro de execução do Apps Script e se o autor recebeu o aceite. Depois da conferência, corrija a situação na planilha editorial para **Aceito** se houve envio ou para **Em análise** para liberar uma nova tentativa confirmada.


## Avisos de movimentação por WhatsApp

A função do Brain UJN verifica o modelo Utility `ujn_editora_movimentacao_ptbr` a cada três minutos. Somente propostas novas com autorização opcional explícita recebem avisos de recebimento e aceite. O aceite continua a enviar o QR Pix por e-mail. O painel administrativo permite revogar a autorização de uma proposta; faça isso quando solicitado pelo autor. Para ativar essa versão, atualize `Submissions.gs`, `Submit.html` e `Admin.html` no Apps Script e publique novas versões das implantações pública e privada existentes, preservando suas permissões e URLs. Confirme que `submissionScriptUrl` aponta para a implantação pública de submissão em `editora/config.json`. Não autorize registros antigos automaticamente. Teste com uma proposta fictícia e um telefone próprio após a aprovação Meta.
