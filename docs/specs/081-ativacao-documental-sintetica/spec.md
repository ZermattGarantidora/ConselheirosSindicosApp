# Spec 081 — Digitalizados e fotos documentais no piloto sintético

**Status:** ativação sintética publicada e verificada; revisão humana representativa pendente  
**Responsável:** engenharia e responsável pelo piloto  
**Atualizado em:** 2026-12-01

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Permite consultar material que chegou como imagem sem inventar texto ilegível. |
| Público | §3 | Prepara o material documental dos síndicos com a equipe interna e arquivos fictícios. |
| Proposta de valor | §§5–6 | Mantém envio, leitura, pergunta e fonte na conversa existente. |
| Prioridades do MVP | §7, blocos 6/7; §8 | Liga os adaptadores e a memória paginada já preparados, preservando original e versão. |
| Segurança e confiança | §§8–10 | Revalida autor, membership, job e hashes; dados reais não ganham autorização por upload. |
| Validação e métricas | §§12–14 | Mede leitura completa, citação, reuso, negativas e reserva sob o teto global. |

### Limites respeitados

- O usuário pediu em 30/11 seguir com as pendências, começando por digitalizados e fotos. Esta ativação continua interna e somente sintética, com a vigência existente. O planejamento do piloto real na Spec 011 não amplia este manifesto.
- A fatia inicial cobre PDF digitalizado e foto JPEG/PNG de documento, até duas páginas, com bytes fictícios aprovados no manifesto privado. Não promete interpretar qualquer fotografia ou manuscrito.
- Não muda o prompt da conversa nem adiciona síntese, áudio, criação documental, provedor, storage, tela ou dependência. Gemini permanece retirada.
- O teto global continua R$100/dia UTC; a validade documental não ultrapassa o manifesto persistente atual. Nenhuma instalação, chave ou flag antiga libera transporte.

### Divergências da visão

Nenhuma. Reduz a primeira ativação a arquivos fictícios revisáveis antes da liberação geral. Não confunde a existência da capacidade com aprovação de dados reais.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Receber um PDF digitalizado ou foto documental fictícios pelo chat, ler integralmente suas páginas e consultar a fonte privada correta, com reuso durável e consumo compartilhado com a conversa.

## 2. Promessa testada

> O arquivo autorizado vira texto consultável com página e original conferíveis; falta de permissão, qualidade ou orçamento mantém a leitura indisponível ou em revisão.

## 3. Usuário primário

Equipe interna preparando a experiência documental dos síndicos, nas contas e condomínios sintéticos já autorizados.

## 4. Escopo

Manifesto privado documental estrito; API aceita fotos sob configuração válida; worker separado liga OCR OpenAI por job atual; ledger PostgreSQL e reserva BRL compartilhada; fixtures legíveis de PDF/JPEG/PNG; testes de regra, fluxo, RLS, retomada e jornada sintética no destino após revisão e configuração.

## 5. Fora do escopo

Dados reais, autorização pelo navegador, uploads arbitrários para IA, fotografias gerais sem finalidade documental, novos embeddings externos, retry após envio incerto, reconciliação automática, nova validade, novos usuários, aumento do teto e liberação dos demais gates do piloto.

## 6. Pré-condições

Specs 071/072/078/079/080, ADRs 0043/0050/0051 e ADR 0052. Migration 045 e acesso mínimo ao ledger devem preceder seu uso positivo. Sem manifesto, preservar os defaults negativos existentes. Configuração e eventual concessão de acesso no destino são etapas operacionais explícitas depois da candidata revisada; os testes locais não as executam.

## 7. Requisitos funcionais

### RQ-8101 — Manifesto documental restrito

`ALVITRA_HOSTED_DOCUMENT_POLICY` declara versão, referência de aprovação, política `synthetic-only`, expiração UTC, revisão do orçamento persistente, modelo `gpt-6-luna` e lista de arquivos aprovados por condomínio, usuário remetente, hash SHA-256, mídia, páginas e tamanho máximo. Validar campos exatos, UUIDs, duplicatas, limites e datas antes de abrir pools/listener. Expiração não ultrapassa a do manifesto pai; usuários são subconjunto da allowlist pai. Recusar demo, Gemini, moedas/modelos alternativos e configuração documental sem manifesto persistente válido.

### RQ-8102 — Autorização atual por job e original

O worker confirma condomínio e documento ativos, versão/hash/mídia/tamanho do original, uploader, job em execução, ID, tentativa e lease válidos. Resolve membership e usuário ativos com o papel runtime e contexto privado; exige manager e permissão atual. Confere a política de orçamento corrente pela função restrita existente. Revalidar em reserva, dispatch, replay e antes de entregar resultado. Revogação, arquivo não aprovado ou alteração de bytes impede transporte; nomes ou declarações do cliente não classificam conteúdo como sintético.

### RQ-8103 — OCR completo e delimitado

Reutilizar o OCR e conversor JPEG/PNG da Spec 071 em modo documental. PDFs textuais continuam locais. Limitar esta configuração a duas páginas, 4 MiB de payload e 4.000 tokens de saída, dentro dos limites existentes de imagem/conversão. Usar OpenAI Responses, `store:false`, processamento Standard explícito e esforço low, uma tentativa, sem fallback. Manter o prompt OCR existente, o resultado completed, conjunto exato de páginas, confiança e estados de revisão. Vetorização continua no perfil local sintético já usado na publicação; não misturar perfis nem ativar embeddings externos.

### RQ-8104 — Reserva BRL autoritativa e revisão separada

Cada leitura reserva R$5 no mesmo orçamento global R$100/dia UTC da conversa. O ledger documental é espelho de recuperação; não soma outra despesa. A revisão do manifesto documental identifica seus recibos duráveis; a revisão operacional pai é passada explicitamente ao controlador, sem aplicar um segundo hash que a torne incompatível com a política corrente. O default histórico desse controlador permanece compatível quando não houver a nova opção explícita.

### RQ-8105 — Persistência, preflight e recuperação

Usar pool dedicado do ledger com TLS verificado e papel app_ai_executor sem login, superuser, BYPASSRLS ou herança administrativa. O login do serviço recebe somente a associação específica revisada; runtime/worker não herdam esse papel. Preflight positivo verifica papel, schema BRL/RLS e funções, sem migrations automáticas. Configuração documental com processamento embutido na API é recusada; somente o worker separado efetua transporte. Fechar pools inclusive em falha de configuração/preflight. Resultado concluído pode ser retomado após falha de persistência, sem outra leitura; estado enviado/incerto permanece bloqueado. Preservar recibos, teto, histórico e tombstones.

Reconciliação manual em plano sintético autenticado declara opcionalmente `operationPolicyRevision`
para conferir a revisão pai exata, além de `policyRevision` documental. Sem o novo campo, manter
o contrato legado de hash derivado. Campo inválido ou divergência de qualquer revisão nega a
reconciliação; resultado incerto não libera reenvio nem restitui consumo automaticamente.

### RQ-8106 — Evidência e qualidade

O conjunto fictício contém PDF apenas com imagens e fotos documentais JPEG/PNG legíveis, com gabarito externo ao OCR. Confirmar texto além de 250 caracteres, fatos centrais, página, original/hash e citação literal. Campos financeiros continuam sujeitos à conferência independente existente. Saída incompleta/ilegível permanece revisão. Testes de autorização, orçamento, mudança de membership, encerramento/lease, conteúdo, duplicata, preflight e moeda não chamam IA. A jornada de qualidade no destino só ocorre após configuração revisada, dentro do teto, e não substitui revisão humana representativa.

## 8. Contratos

Reutilizar HostedDocumentTransferRequest, OcrAdapter, ProcessingJob, HostedCallLedger e OperationBudgetStore. A seleção do job vem da fila privada; nenhum campo HTTP seleciona modelo, hash de política, gasto ou destino. O manifesto documental é configuração do operador, nunca um upload. As flags sintéticas antigas continuam negando ativação. Incluir a versão dos controles do transporte no fingerprint para não reutilizar resultado sob contrato anterior.

## 9. Requisitos não funcionais

RLS/FORCE, TLS, isolamento, cobertura >=80% nos quatro indicadores e logs sem conteúdo/segredo permanecem obrigatórios. Sem dependência nova. Preço/limite superior documentados no ADR 0052; reservas são conservadoras, não fatura observada. Testes unitários e PostgreSQL descartável não carregam .env ou credenciais remotas.

## 10. Critérios de sucesso

PDF digitalizado e foto documental aprovados chegam ao estado correto e podem fundamentar pergunta com fonte verificável. Arquivos e escopos desconhecidos não chegam à OpenAI. Repetição confirmada não gera nova reserva/transporte; falha incerta não reenvia. O mesmo teto autoritativo contabiliza OCR e conversa. Publicação só é declarada após prova no destino; demais fases e aprovação de dados reais ficam explícitas.

## 11. Questões em aberto

Revisão humana representativa e eventual ampliação de corpus/formatos. A candidata foi aprovada,
a 045 e o acesso específico foram confirmados/aplicados, a chave e os manifestos foram salvos
e a jornada sintética no destino passou em 01/12. A autorização expira em 02/12/2026 às
20h59min59s de Brasília; extensão depende de nova decisão. Fotografias gerais e dados reais
seguem gates próprios. Evidências em `docs/reviews/2026-12-01-hosted-document-reading.md`.

## Gate competitivo

Mantém o chat e os blocos autorizados; transforma leitura de imagem em memória por versão/página e consulta posterior; preserva revisão, isolamento e consumo. As negativas e a jornada por arquivo/hash demonstram o benefício. Reutiliza o processamento, banco e provedor existentes.

## Gate para mudar o status

Exige alinhamento e aceitação rastreáveis, revisão do diff completo, gates no commit efetivo e evidências específicas de configuração, RLS/consumo e jornada no destino. Preparação não equivale a ativação; ativação sintética não libera dados reais ou conclui todas as fases.
