# Spec 086 - Originais grandes com leitura limitada e retomada

**Status:** implementação local parcial, sem ativação publicada  
**Responsável:** produto e engenharia  
**Atualizado em:** 2026-12-03

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§1, 2 e 4 | Evita perder a memória de um original extenso ou prometer leitura que não ocorreu. |
| Público | §3 | Atende o síndico que possui um PDF financeiro misto de 399 páginas. |
| Proposta de valor | §§5, 6.6 e 8 | Preserva bytes, versão, páginas e fontes recuperáveis do original privado. |
| Prioridades do MVP | §7, Bloco 6; §12 | Detalha admissão e processamento documental já autorizados. |
| Segurança e confiança | §§8, 9 e 10 | Limita recursos, revalida escopo, conserva revisão e não envia dados sem autorização. |
| Validação e métricas | §13 | Mede memória, integridade e completude separando extração mecânica de OCR real. |

### Limites respeitados

Mantém chat, documentos e consulta com fontes; não introduz contabilidade, auditoria, painel,
provedor ou dependência. O gate competitivo mantém os blocos autorizados e testa memória
persistente verificável, benefício central diante de um chat genérico. A decisão do usuário de
03/12 autoriza avançar no original pesado; não renova manifesto nem aprova dados reais.
Esta fatia local não adia nenhuma capacidade do piloto nem a declara entregue.

### Divergências da visão

Nenhuma. A publicação depende das partes explicitamente pendentes abaixo.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema descrito no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Segurança, custo, isolamento e confirmação humana foram preservados.
- [x] Os critérios contribuem para completude e fontes verificáveis.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Receber e processar o original sintético de 130.158.750 bytes sem exigir cópias integrais em
memória na admissão ou interface de leitura. Páginas sem texto continuam em revisão até OCR
autorizado e conferido; o original nunca é substituído por uma versão reduzida.

## 2. Promessa testada

> O original permanece íntegro e privado; retomada não repete uma leitura externa incerta nem muda o número da página citada.

## 3. Usuário primário

Síndico enviando PDF longo e equipe preparando a capacidade publicada.

## 4. Escopo

Primeira fatia: migration aditiva preparada com política desabilitada, sem execução SQL;
admissão assíncrona por blocos com backpressure, hash incremental e falha
atômica; adaptador privado local de teste; extração PDF por intervalos; máquina de retomada
por página com repositório atômico injetável, adapter OCR existente e autorização negativa por
padrão. A demonstração usa os cinco fictícios de 02/12, incluindo o original de 399 páginas.

A continuação da seção 12 conecta a admissão à API, ao recibo e ao cliente por opção
injetada do servidor. Não registra essa opção no startup publicado. O default de 25 MiB e
os caminhos pequenos existentes continuam. Preparação local de código não é ativação.

## 5. Fora do escopo

Ligar o adaptador local efêmero no ambiente publicado, elevar o limite público de 25 MiB,
substituir PostgreSQL bytea silenciosamente, dados reais, renovação de manifesto, chamadas
pagas, novo provedor e afirmar qualidade OCR por simulação.

## 6. Pré-condições

Specs 013/067/071/077/079/081, ADRs 0017/0048/0052/0059. Raiz privada controlada pelo
operador, espaço/quota previamente provisionados e contexto atual autorizado. O adaptador
local é preparação; o destino ainda requer storage durável, quotas, limpeza e backup revisados.

## 7. Requisitos funcionais

### RQ-8601 - Admissão limitada e atômica

No núcleo inicial, preservar a rota Buffer existente; a opção controlada da seção 12 usa
pré-parser em fluxo e mantém a rota não configurada. O núcleo novo exige política explícita, autorização de
upload atual e tamanho/hash esperados. Aceitar no máximo 160 MiB, blocos até 1 MiB, um
upload ativo por instância e nenhuma fila em memória. Conferir assinatura PDF, tamanho e hash
incrementais antes de publicar a referência. Em limite, cancelamento, divergência ou revogação,
remover somente o temporário próprio. Nunca sobrescrever original existente.

### RQ-8602 - Original privado e leitura por intervalos

Identificador opaco gerado no servidor; caminho e URL não são entradas do usuário. Toda
abertura/leitura revalida usuário e condomínio. Leitura retorna no máximo 1 MiB e verifica limites,
tamanho atual e hash dos blocos tocados; alteração depois da abertura também deve ser negada.
Extração utiliza essa capacidade sem receber Buffer integral na fronteira de armazenamento,
proíbe auto-fetch e não aceita URL arbitrária. O parser pode requisitar todos os intervalos e
retê-los internamente; a medição local confirmou esse caso no financeiro. Conserva hashes,
textos e índices compatíveis com a extração atual. Mede RSS real; limitar buffers de entrada
não garante limite do heap interno do parser nem satisfaz sozinho a meta de 512 MiB.

### RQ-8603 - Retomada por página e consumo

Checkpoint vincula condomínio, uploader, versão e SHA do original; contém números de páginas
originais e revisão monotônica. Reserva atômica antes de chamar adapter; somente uma página
por execução, payload máximo 4 MiB e no máximo uma execução ativa por checkpoint. O adapter
continua sujeito aos controles duráveis de autorização e orçamento das Specs 079/081. Não há
default positivo, tarifa ou teto financeiro inventado. Autorizar antes de renderizar, antes de OCR
e antes de persistir/reutilizar resultado. O repositório deve rejeitar revisão concorrente. Revalidar autorização e sinal depois de load, depois do CAS reserved antes do renderer e depois de persistir completed/needs_review antes de devolver resultado. Checkpoint completo não dispensa a autorização atual; revogação durante persistência impede retorno positivo, sem apagar recibo confirmado ou reenviar OCR.

Persistir `dispatched` antes de invocar OCR. Queda nesse ponto ou falha após envio mantém
estado bloqueado: não reenviar automaticamente. Resultado confirmado pode ser retomado sem
novo OCR. Resultado baixo, incompleto ou financeiro ainda não conferido permanece revisão.
Mapear a página zero do payload de uma página ao índice original; não renumerar fontes.
Depois do await do CAS de `dispatched`, revalidar permissão, cancelamento e fingerprint antes
do adapter. Revogação/cancelamento nesse intervalo conserva estado incerto e não ganha retry
nem devolução automática de reserva, mesmo quando nenhuma chamada chegou a ser feita.

### RQ-8604 - Completude e indexação

Retomar não publica `ready` nem embeddings parciais. A composição posterior deve reutilizar
`document-processing`, verificação financeira, embeddings e persistência por página existentes.
Todas as páginas precisam estar completas e conferidas antes da publicação. Teste local separa
112 páginas textuais e 287 sem texto do arquivo financeiro; mocks não suprem esse bloqueio.

### RQ-8605 - Composição mínima compatível e publicação

Preservar bytea PostgreSQL e URLs existentes. Comparar Buffer e intervalos no mesmo Node
compilado/heap antes de propor arquitetura maior. A composição local injetada não demonstrou
necessidade de trocar persistência. A continuação controlada liga admissão global estrita antes do
parser, autorização atual, limite de bytes e tempo, descarte de incompletos e worker com um job,
na API/cliente somente por opção injetada. O CHECK de 25 MiB da migration 021 também continua em vigor.
Qualquer mudança exige testes SQL locais guardados, RLS, backup/restore e medição HTTP real;
nenhuma é executada implicitamente nesta preparação. Partes/object storage são alternativas
condicionais, não decisão pendente que impeça avançar com bytea. Um eventual transporte em
partes deve manter limite por requisição e retomada por hash, sem
aceitar path, bucket, modelo, política, tarifa ou orçamento escolhidos pelo navegador.

A migration preparada 051 conserva o máximo absoluto de 160 MiB e nega acima de 25 MiB
por trigger invoker com RLS, salvo política global habilitada e autorização privada exata por
condomínio, remetente, hash SHA-256, bytes e validade. Runtime não grava essas autorizações;
nenhum registro positivo é criado pela migration. Isso não autoriza OCR, novo manifesto ou
dados reais. Desabilitar a política bloqueia novos originais grandes e conserva leitura dos já
gravados. Não restaurar CHECK 25 MiB apagando ou invalidando originais existentes. A API
permanece 25 MiB; ligação pré-parser/cliente e prova SQL real precedem configuração positiva.

Quando a mesma candidata inclui o consumo observável da 052, exigir um ensaio conjunto
próprio: PostgreSQL 17 efêmero novo, migrations 001–050, 051 preparada e seus casos, 052
preparada e seus casos, seguidos da repetição dos casos da 051 após a 052. Registrar hashes,
ordem e fases. Ensaios isolados não demonstram essa composição. O comando conjunto exige
confirmações explícitas, cria o banco e seu marcador sem reutilizar destino existente e não
carrega .env, ativa startup, chama IA ou aprova configuração operacional.

## 8. Contratos

`admit(context, expectedBytes, expectedSha256, AsyncIterable<Uint8Array>)` retorna referência
opaca; `open(context, reference)` retorna fonte fechável por intervalos. Erros genéricos não
contêm paths ou conteúdo. `OcrPageCheckpoint` e CAS do repositório são internos do worker,
nunca autorização recebida do cliente. Nenhum adaptador novo é registrado no startup.

## 9. Requisitos não funcionais

Sem credenciais, banco remoto ou IA na suíte; sem texto em logs; isolamento e revogação
testados. Medir RSS, bytes lidos, maior bloco e duração em processo separado e sequencial.
Cobertura global mantém quatro indicadores >=80%; foco não substitui gate global.

## 10. Critérios de sucesso

AC-8601 a AC-8609 passam com evidências locais, hashes antes/depois e limitações explícitas.
Nenhum teste mockado certifica qualidade do modelo, PostgreSQL ou ambiente publicado.

## 11. Questões em aberto

CHECK SQL/RLS/backup com original grande; socket HTTP e capacidade do destino;
quota operacional e limpeza de staging abandonado (a opção local deixa órfãos em quarentena);
composição
de worker e page renderer sob sandbox; limite de heap do
parser; manifesto de OCR por payload derivado/página, tarifa e orçamento atual aprovados;
qualidade OCR real e conferência financeira. A expiração de 02/12 continua válida.

## 12. Integração vertical controlada — contrato de 03/12/2026

Esta continuação usa a árvore da PR 37, equivalente ao merge
`720b93222ee64365a2081c88e1bda869516f5d8c`, mais o núcleo documental revisado. Mantém
bytea, o mesmo POST binário e a serialização de lote/pergunta da Spec 020. Não libera
perguntas concorrentes durante upload, não altera os estados transitórios de troca de visita,
não promete preservar rascunho ainda não confirmado através de reload e não cria protocolo de
storage, serviço, provedor ou lease distribuída. Histórico/anexo confirmado continuam duráveis
pelos mecanismos existentes; nenhuma mensagem pareada pode ser enviada sem os anexos prontos.

A 051 fica em `infrastructure/database/prepared/051_controlled_large_originals.sql`, fora
da descoberta automática dos migradores. Somente o roteiro/gate explícito pode copiá-la ou
aplicá-la no destino sintético guardado após revisão. A mudança de caminho conserva os bytes
do SQL aprovado como preparação; não é autorização de execução ou rollout.

### RQ-8606 — Capacidade autenticada e negativa por padrão

GET `/v1/condominiums/:condominiumId/documents/upload-capabilities`, sem efeitos de domínio,
autentica e resolve membership atual. Responde `version: 1`, `scope: { userId, condominiumId }`,
`maximumPdfBytes`, `maximumImageBytes: 10485760`, `maximumDocxBytes: 10485760`,
`expiresAt` UTC e `largePdf`. A capacidade expira em no máximo 30 segundos.

Por default, `maximumPdfBytes: 26214400` e `largePdf: { status: "disabled" }`.
Somente configuração injetada do servidor, política SQL habilitada, autorizações privadas
atuais do ator/tenant e controles de recibo compatíveis podem produzir máximo maior, até
167772160, e `largePdf: { status: "available", transport: "binary-stream", timeoutMs: 120000,
maximumActiveUploads: 1 }`. Não retornar hashes, referências de aprovação ou políticas ao cliente.
Falha/ausência/expiração/troca de escopo da capacidade nunca eleva o limite local. A capacidade
permite tentar o envio para validação; não autoriza o conteúdo por nome ou tamanho.

### RQ-8607 — Corpo grande em fluxo antes do parser de domínio

Preservar POST `/v1/condominiums/:condominiumId/documents`, `Content-Type: application/pdf`,
File/Blob como binário direto. Grandes exigem `x-document-size` decimal, `x-chat-id` da origem
e `x-conversation-request-id` estável. Conservar título/tipo/vigência existentes; não aceitar
política, aprovação, destino ou máximo selecionados pelo cliente. Não introduzir JSON/base64
para arquivos. `/questions` e os demais JSONs existentes continuam inalterados.

Antes de consumir o corpo: autenticar sessão, resolver manager/membership e chat atual,
validar tamanho declarado e obter candidatos de SHA privados por ator/tenant/bytes. Apenas
metadados não autorizam o arquivo: contar bytes reais, verificar assinatura, EOF e SHA em
staging privado. Havendo mais de um candidato do mesmo tamanho, comparar o SHA real contra
o conjunto privado limitado; o navegador não escolhe uma autorização. Limite absoluto 160 MiB,
blocos de escrita até 1 MiB, prazo total 120 s e uma admissão ativa compartilhada entre tenants
no processo, sem fila de corpos em memória. Descartar staging próprio em falha/cancelamento.

Configuração positiva exige limite de RSS revisado, controles de replay existentes e destino
de instância única confirmado ou exclusão equivalente; o semáforo de processo não comprova
coordenação entre réplicas. Não criar lease distribuída sem necessidade demonstrada. Provar o
corpo/bytea/processor e medir RSS antes de qualquer configuração positiva no destino.

Depois de EOF e antes do bytea: resolver novamente sessão/membership/revisão e aprovação
exata por SHA/bytes, verificar cancelamento e os bytes privados. Publicar 202 somente pelo
upload/recibo existente depois da persistência. O worker contínuo conserva um job ativo por
processo; não ligar processamento embutido na API persistente. Em fixture local, conservar
admissão até concluir o processamento de fundo. Originais, perfis e fontes existentes não mudam.

### RQ-8608 — Identidade, reconciliação e cancelamento

O wrapper da conversa não chama `Blob.arrayBuffer`, FileReader ou hash integral para grandes.
A identidade pertence à operação capturada (ator/tenant/chat/arquivo/título), permanece a mesma
em 401→contexto→POST, perda de ACK, erro no JSON, retry e reseleção enquanto indeterminada.
Nome/tamanho/data podem localizar uma operação pendente, nunca comprovar equivalência de bytes.
Na seleção assíncrona, a intenção mais recente por chave prevalece: A seguido de B com a mesma
chave deve conservar B mesmo se a resposta da capacidade de A chegar depois. Resultado antigo,
inclusive erro, não substitui File, mensagem ou erro de B. Seleções com chaves distintas continuam
se fundindo e não são descartadas por uma geração global de seleção mais recente.
O servidor mantém SHA real no fingerprint do journal e recusa mesmo ID com bytes/metadados
diferentes. Nenhuma resposta perdida cria automaticamente uma chave nova.

GET `/v1/condominiums/:condominiumId/documents/uploads/:requestId/receipt?chatId=...`
consulta o journal existente com sessão, membership, chat e usuário atuais. Somente registro
de upload e replay ainda autorizado retorna 200 `{ status: "confirmed", requestId, scope:
{ userId, condominiumId, chatId }, upload: <mesmo DTO do POST 202> }`. Sem confirmação, retornar
202 `{ status: "unconfirmed", requestId, scope }`; isso não afirma ausência de recebimento.
Não criar registro, liberar consumo ou reenviar nesse GET. Outra pessoa/tenant/chat não recebe
o recibo. Revogação e replay inválido negam; não reabrir original para este GET.
Depois da validação assíncrona do replay, confirmar também que o chat continua autorizado;
removê-lo durante esse await impede retornar confirmed, mesmo com membership ainda válida.

Antes de outra tentativa indeterminada, consultar o recibo e manter o ID. GET confirmado prova
a operação anterior, não os bytes de um novo File. Novo File com possível correspondência
precisa de POST com o mesmo ID para validar o fingerprint real ou deve permanecer bloqueado
para reconciliação; nunca converter metadata igual em sucesso do arquivo novo. Só confirmação
válida permite encerrar o recibo; outra operação exige ação explícita posterior do usuário.

Cancelar interrompe transmissão/acompanhamento local, sem prometer desfazer commit já ocorrido.
Resultado ambíguo mantém identidade e pode ser reconciliado; não declarar original apagado ou
arquivo recebido apenas pelo cabeçalho 202. Mensagem capturada e anexos pertencem à origem;
revisão/falha devolve o texto como hoje e nunca dispara pergunta oculta em outro chat.

### RQ-8609 — Erros observáveis e compatibilidade

401 para sessão ausente; 403 para permissão/aprovação revogada; 408 para prazo de ingresso;
409 para ID reutilizado com entrada diferente; 413 para limite/tamanho excedente ou grande
desabilitado; 422 para assinatura/hash/EOF incompatíveis; 503 para ocupação, memória ou
infraestrutura indisponível. Retornar código estável e mensagem PT-BR sem paths/payloads.
No cliente grande, um TypeError nativo de transporte no POST ou na consulta do recibo não
exibe texto inglês do navegador. Mostrar: "O recebimento do arquivo ainda não foi confirmado.
Tente novamente para conferir o estado deste envio." Manter identidade indeterminada e
consulta de receipt antes da tentativa explícita seguinte, sem POST automático. Essa tradução
não substitui mensagens/status HTTP de domínio nem transforma AbortError/timeout em sucesso.
Erro definitivo de integridade não provoca retry automático de autorização. Usar erros existentes
no caminho pequeno quando a integração não estiver configurada. Blob pequeno mantém o wrapper
e limites atuais. Não enfraquecer associação/recibo para evitar a cópia integral do grande.
Na opção configurada, PDF pequeno com declaração explícita também confere bytes reais no EOF,
evitando reservar recursos por tamanho falso. Sem declaração, conserva o limite pequeno atual.

### RQ-8610 — Prova conectada e limites de conclusão

Testar a aplicação Fastify real por fixture injetada e navegador, com negativas de sessão/tenant,
cancelamento, concorrência, memória, corpo incompleto, revisão, receipt e mesma chave/outros
bytes. Confirmar o financeiro de 399 páginas com hash original, 112 páginas textuais e 287
pendentes, zero chunks/fontes de consulta publicados e pergunta pareada não executada.
Adapters/codificador pg injetados não certificam SQL/RLS; mock de OCR não certifica leitura real.
AC-8610 SQL, HTTP real e capacidade do destino continuam gates antes de configurar grandes.
Não confundir esse avanço local com publicação ou leitura completa das 287 páginas restantes.

## 13. Liberação de 160 MiB por PDF — decisão de 08/12/2026

O usuário autorizou liberar 160 MB para o teste. O máximo técnico é 167.772.160 bytes
por PDF; JPEG/PNG e Word permanecem em 10 MiB. A mudança atende §§6.6, 7/Bloco 6,
8 e 10 do briefing e o gate competitivo: conserva o chat, o original privado e a memória
documental isolada. Não autoriza OCR/provedores, cobrança, contas ou convites.

### RQ-8611 — Admissão pelo membro autorizado

Conservar `exact_original` como modo padrão. O modo explícito `authorized_member`,
administrado somente pelo proprietário de migrations, admite PDFs novos de membros
com permissão atual de upload, sem cadastrar previamente o SHA. Conserva assinatura,
hash incremental, tamanho/EOF, revalidação de sessão/membership/chat, recibo, semáforo,
memória e prazo. A migration 055 não habilita a política. Revogar/desabilitar durante
o fluxo impede gravação; originais anteriores permanecem legíveis. As autorizações
de processamento externo permanecem independentes e inalteradas.

### RQ-8612 — Ligação operacional explícita

AC-8628 exige também executar o leitor PostgreSQL real e a capacidade no serviço CI
novo/marcado: UUID e alias, política por membro sem hashes e desabilitação. Mocks de
query ou teste somente do trigger não certificam a sintaxe e o mapeamento desse leitor.

`DOCUMENT_LARGE_PDF_ENABLED=true` conecta o controlador ao startup persistente,
com staging privado e orçamento de memória configurados. Configuração incompleta,
demonstração e schema ausente falham. Flag ausente ou política desabilitada conserva
25 MiB. A publicação exige prova HTTP/persistência e não comprova leitura integral/OCR.

## Gate para mudar o status

Não declarar entregue ou online antes de concluir essas partes, executar gates contra a candidata
efetiva, revisão independente e prova publicada. Esta preparação local não libera o destino.
