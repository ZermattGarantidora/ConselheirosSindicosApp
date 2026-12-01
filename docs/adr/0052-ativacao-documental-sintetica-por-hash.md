# ADR 0052 — Ativação documental por hashes fictícios aprovados

**Status:** aceito para implementação; configuração e ativação remotas pendentes  
**Data:** 2026-11-30

## Contexto e decisão

O usuário pediu continuar as pendências e iniciar pelos digitalizados e fotos. As Specs
071/079 prepararam leitura durável; a conversa OpenAI já foi publicada. A política permite
somente dados sintéticos. Uma conta autorizada pode enviar bytes arbitrários; isso não
comprova que o conteúdo pode sair para IA. O manifesto documental privado aprova arquivos
exatos por hash, mídia, condomínio e remetente; o worker revalida original, job e membership.
Nome de arquivo, flag ou declaração do navegador não concede classificação.

Reutilizar OCR OpenAI e conversão documental, inicialmente para até duas páginas e 4 MiB.
A conversa conserva Sol 6.1; OCR usa `gpt-6-luna`, modelo já previsto na integração OpenAI,
sem troca automática de provedor/modelo. Reduzir a saída a 4.000 tokens, esforço low e
`service_tier:default` explícito. O prompt existente e a validação completa permanecem.
Fotos são documentos de uma página; fotografias gerais e novos embeddings ficam separados.

O hash do manifesto documental protege seu ledger. A revisão do orçamento operacional pai
é passada separadamente, sem rehash. Corrige a composição que, com uma revisão já calculada,
produziria outro digest e seria recusada pela política PostgreSQL compartilhada. Compatibilidade
dos testes/contratos antigos é mantida pelo default anterior quando a revisão explícita falta.

O plano manual autenticado de manutenção também admite `operationPolicyRevision` opcional na
decisão de reconciliação: confere a revisão pai do recibo e a revisão documental do ledger
separadamente. Campo ausente mantém a derivação histórica; não inferir equivalência de revisões.

Pool dedicado reutiliza a conexão de serviço revisada, com TLS verificado e SET LOCAL ROLE
app_ai_executor. Não conceder esse papel a app_runtime/app_worker nem criar login/admin.
Concessão específica ao login de serviço e migration 045 são passos operacionais concretos
a revisar/confirmar antes do uso; não são executados no startup ou pela suíte comum. O orçamento
autoritativo continua protegido pelas funções existentes e pelo mesmo teto BRL100/dia UTC.

## Limite conservador de consumo

Reservar R$5 por leitura no orçamento compartilhado, sem outra despesa pelo espelho do ledger.
A política curta desta rodada limita o transporte a Standard e 4.000 tokens de saída. Para
o limite superior, considerar até 1.050.000 tokens de entrada, preço de entrada US$0,20 e saída
US$1,00 por milhão (tetos acima dos valores Standard curtos), adicional conservador de 10%
e fator de segurança de R$10 por US$1. Esse fator é um teto de planejamento, não cotação.
O limite calculado é R$2,354, inferior à reserva de R$5. Não reduzir reserva após falha/envio
incerto, somar moedas ou declarar esses compromissos como fatura efetiva.

Preços e capacidades consultados em 30/11: a página do
[GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) informa contexto de
1.050.000, imagens, saídas estruturadas, esforço low e Standard US$0,10/US$0,50 por milhão,
com multiplicadores de contexto longo e residência. Os tetos acima são inferência conservadora
desses valores. [Preços](https://developers.openai.com/api/docs/pricing) e
[entrada de PDF](https://developers.openai.com/api/docs/guides/file-inputs) devem ser revistos
antes de nova validade, modelo ou ampliação; o PDF inclui texto e imagens no contexto.

## Alinhamento e consequências

Briefing §§4–8 e 12 autoriza a leitura documental e provedor substituível; §§9–10 exige fonte,
isolamento e autorização. Spec 081 reduz a primeira liberação aos arquivos fictícios conhecidos.
Sem provedor, dependência, serviço ou tela novos. A operação é reversível por pausa documental
ou do orçamento, preservando originais/recibos. Acurácia exige baseline e revisão humana; foto
ilegível, finanças sem conferência e conjunto incompleto permanecem revisão. Não aprova dados
reais, prorrogação do piloto, retenção ou backup efetivo.
