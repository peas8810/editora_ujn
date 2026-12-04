# UJN Security 1.0 — implantação progressiva

Baseline: backup/antes-ujn-security-20261203. Domínio GitHub Pages preservado. Não mover DNS nem desativar Apps Script antes de homologar.

## Primeiras rotas nativas
- /editora/orcamento/consulta/ — recuperação privada de PDF.
- /editora/validar/consulta/ — consulta de registro e comparação local SHA-256.
- URLs anteriores mantidas; editora/config.json nativeDocumentsEnabled=false é a chave reversível de migração.
- API ujn-editora-native-documents no projeto Supabase Protocolo Academy, sem alterar outras funções. Role de serviço exclusivamente no servidor. RLS e RPC restrita de rate limit global 20/minuto, 500/dia; não equivale a WAF.
- Limita tamanho, valida código de 128 bits, não lista clientes, confere SHA-256 e revalida registro após leitura. Sem gravação no Drive.

## Ativação
1. Criar conta de serviço Google Cloud exclusiva de leitura, habilitar Google Sheets e Drive APIs, sem delegação de domínio. Compartilhar como leitor apenas a planilha editorial e as pastas privadas de PDFs de orçamento, verificando herança de permissões.
2. Configurar JSON da conta em Supabase Edge Function Secrets: UJN_EDITORA_GOOGLE_SERVICE_ACCOUNT. Nunca enviar chave por chat ou publicar no GitHub. Rotacionar e restringir a conta.
3. UJN_EDITORA_SPREADSHEET_ID = ID da planilha existente; UJN_EDITORA_NATIVE_ENABLED=true somente após configurar acesso. Validar código autorizado, inválido, registro revogado fictício, hash e ausência de dados privados.
4. Só após homologação, nativeDocumentsEnabled=true no site. Reverter a false restaura navegação anterior.

## Nove fases e critérios
1. Backup: snapshot de código criado; backup privado dos dados e teste de restauração pendentes.
2. Homologação: API de leitura e rotas nativas preparadas; acesso Google e testes reais pendentes. Vercel Hobby, sem contratação ou transferência.
3. Google e TOTP: conta dedicada, permissões no servidor, AAL2, revogação de sessão. Pendente.
4. Domínio: recuperação e validação preparadas; emissão, submissão e administração ainda no fluxo legado.
5. Migração administrativa: preservar contatos, documentos, eventos WhatsApp, operações e auditoria. Pendente.
6. Segurança: RLS e limites iniciais, CSP das novas páginas. WAF, CAPTCHA, limites por cliente, cabeçalhos de hospedagem, quarentena, CSRF e monitoramento completo pendentes.
7. Security Center: usar métricas reais, sem inventar telemetria. Pendente.
8. Testes: autorização, XSS, abuso de upload, revogação, limitação, integridade, OAuth/MFA e restauração. Pendente.
9. Produção: homologar paridade de funções, reversão e monitoramento antes de retirar sistema antigo. Pendente.

Sem contratação ou pagamentos. PDFs permanecem editáveis e privados. Não transferir hospedagem comercial para Hobby.

## Teste real — 03/12/2026
API ativa e credenciais Google reconhecidas (HTTP 200); verificação de registro emitido retornou 200 e SHA-256 válido; código inexistente retornou 404; origem não permitida retornou 403. Ativada chave separada nativeVerificationEnabled para a página de validação; nativeDocumentsEnabled permanece false para preservar o download anterior até teste real de PDF no navegador. Os scripts de emissão foram preparados para conceder leitor apenas no PDF criado à conta de serviço, sem conceder acesso aos anexos ou falhar a emissão; publicar nova versão dos projetos de emissão público e privado para efetivar. Sem alteração no manifesto. O compartilhamento de arquivos futuros ainda precisa ser homologado. Não desativar o fluxo legado até os testes.

## Ativação da recuperação — 03/12/2026
O responsável confirmou o teste do download no navegador. nativeDocumentsEnabled=true: consulta principal em domínio oficial. A recuperação anterior fica como contingência explícita em caso de erro, sem repassar o código. Os PDFs já existentes foram autorizados; os arquivos futuros dependem da publicação do código de concessão individual de leitura nos dois projetos de emissão. Não retirar a contingência até homologar nova emissão e recuperação.

## Emissão nativa — homologação
API ujn-editora-native-quotes implantada, página /editora/orcamento/solicitar/ preparada. Mantém o processamento existente via doPost assinado HMAC, com timestamp, nonce, lista de operações e limites de requisições. Não expõe segredo no navegador. O portal antigo permanece em produção até o teste real; a nova interface aceita 3 arquivos até 8 MB cada e 12 MB no total. Configurar a mesma chave aleatória de 64 dígitos hexadecimais na propriedade de script UJN_EDITORA_QUOTE_BRIDGE_SECRET do projeto público e no secret Supabase de mesmo nome. Republicar PortalPublico.gs no /exec existente. Testar catálogo, análise e emissão consentida, download, hash, e-mail e WhatsApp antes de mudar nativeQuoteIssuanceEnabled para true. Não alterar a implantação administrativa ou a de recuperação. Não compartilhar chave em chat. Sem retries automáticos em emissão. A limitação global é defesa inicial, não substitui CAPTCHA/WAF ou idempotência durável. 

## Ativação do portal nativo
Implantação pública versão 3 de 03/12/2026 21:05; gateway Supabase versão 3 com novo upstream. Testes HTTP: catálogo autenticado 200, 27 serviços; análise textual 200, plan2 e extra3; emissão sem confirmação 400; origem externa 403. nativeQuoteIssuanceEnabled=true. Mantidos URLs legados e contingência no caso de falha de catálogo. Ainda falta teste de emissão completa no navegador, hash/recuperação de novo PDF, e entrega de mensagens e e-mail, sem simular contatos de terceiros. Nenhum orçamento real foi criado nestes testes.

## Administração nativa — expansão 04/12/2026
API v4: consultas de catálogo e submissões, registros complementares, confirmação real da Meta, PDF original com SHA-256 e consulta de código existente. Interface por módulos, CSV local com proteção contra fórmulas. A conta de serviço é leitora: nenhuma permissão ampliada. Operações mutáveis permanecem na implantação privada até integração autenticada e homologada, preservando cron e dados existentes. Nova cotação tabelada usa portal público existente. MFA mantido. Não desativar painel anterior.
