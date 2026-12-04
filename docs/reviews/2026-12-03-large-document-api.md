# Original grande - integração controlada de 03/12/2026

## Resultado e escopo

API, domínio, recibo e cliente estão conectados em uma candidata local isolada. O POST
existente recebe PDF binário; a opção injetada instala autorização antes do corpo, ingresso
com backpressure em staging privado, SHA/tamanho/EOF reais e revalidação antes do bytea.
O GET de capacidade é autenticado e expira em 30 segundos; o GET de recibo é somente leitura.
O default permanece 25 MiB. Não há flag positiva de ambiente nem ligação positiva no startup.

A base é a árvore da PR 37, equivalente ao merge
`720b93222ee64365a2081c88e1bda869516f5d8c`, mais o core documental histórico. A candidata
está em `.local/parallel-20261203/documentos/api-candidate`. PRs 38/39 são independentes;
gates desta cópia não substituem conciliação e CI da futura árvore integrada à main atual.
Nenhum arquivo da candidata histórica core18 ou do checkout original foi alterado.

O cliente de seis arquivos é da frente Interface, digest
`6902305a70c38c406d2ea8f317835c5c3f257d017226bbec9fc5f2a031fa54a8`.
Seu relatório independente registra 97 testes focados, 42 novos e três regressões de ordem
de seleção que falharam antes da correção. Esses arquivos foram preservados nesta frente.

## Contratos e controles

- Capacidade mantém ator/condomínio, limites, TTL e transporte. O cliente não recebe hashes,
  políticas ou autorizações privadas e não pode autorizar um conteúdo pelo nome/tamanho.
- O arquivo grande é File/Blob binário, com tamanho declarado, chat da origem e request ID
  estável. O wrapper não faz arrayBuffer ou hash integral do grande no navegador.
- Há uma admissão ativa por processo, compartilhada entre tenants e instâncias da aplicação,
  sem fila de corpos. Antes do corpo, a guarda considera RSS real e reserva conservadora
  de quatro vezes os bytes, além de dois blocos. Não é um limite do heap interno do PDFJS.
- Cada escrita tem até 1 MiB e há prazo total de ingresso de 120 segundos. Temporário próprio
  é removido após uso/falha. Arquivo órfão bloqueia novas admissões e permanece em quarentena;
  esta fatia não cria uma rotina operacional que apague arquivos desconhecidos.
- SHA, assinatura, bytes e EOF são verificados; permissão/revisão/sessão e aprovação exata
  são revalidadas antes da persistência. O armazenamento bytea, documento/versão, journal,
  origem e política de embeddings existentes são mantidos.
- Recibo confirmado reconcilia a operação anterior. Um novo File não ganha equivalência pelo
  GET: precisa POST com o mesmo ID para validar fingerprint. Mesmo ID com bytes diferentes
  conflita. Resposta perdida não cria automaticamente novo ID; cancelar não promete desfazer
  commit já ocorrido. Pergunta pareada aguarda documentos prontos, conforme a Spec 020.
- O worker persistente conserva um job por processo e não é embutido na API persistente
  positiva. A fixture local mantém a admissão até terminar seu processor de fundo.

## Integridade, memória e limite do resultado

Foi usado somente o financeiro fictício identificado previamente no pacote sintético
`output/pdf/alameda-5-documentos-20261202`. O original foi lido sem copiá-lo/alterá-lo.
SHA-256: `e62aed51bace7d3d9a28795082e417b2683123ca15cbf334cfdec64e2d292dfe`.

| Medida conectada | Resultado |
|---|---:|
| Original | 130.158.750 bytes |
| Páginas | 399 |
| Páginas textuais nativas | 112 |
| Páginas pendentes de OCR | 287 |
| Chunks / análises / páginas-fonte publicados | 0 / 0 / 0 |
| Estado no catálogo | needs_review |
| Resposta / recibo | 202 / confirmed |
| Originais gravados / entradas no journal | 1 / 1 |
| Maior bloco de entrada / escrita de staging | 65.536 / 1.048.576 bytes |
| Maior bind real codificado pelo pg | 130.158.897 bytes |
| Pico RSS observado | 589.844 KiB (576,02 MiB) |
| Duração observada | 2,81 s |
| Chamadas externas / OCR / perguntas | 0 / 0 / 0 |

O ensaio usou Node compilado com `--max-old-space-size=384`, Fastify real por `inject`,
pré-parser, filesystem privado, domínio, adapters bytea e codificador pg reais, processor,
catálogo e recibo. O servidor/transporte pg foi injetado em arquivo local e a durabilidade do
journal foi explicitamente simulada em memória. API e processor compartilharam o processo.
RSS real não foi substituído por zero nesta prova. O resultado não mede Render nem certifica
SQL/RLS, socket/reverse proxy, durabilidade, OCR real ou memória para outro PDF. PDFJS avisou
que canvas/DOMMatrix/Path2D não estavam disponíveis; a extração textual passou, renderização
visual/OCR não foi exercitada nem certificada.

Catálogo de outro tenant retornou vazio; recuperação real de chunks e análises retornou zero,
assim como sondagens de fonte nas páginas 1, 200 e 399. SHA do original persistido e SHA da
entrada após o teste coincidiram com o gabarito. Staging ficou vazio após fechamento.
As 112 páginas textuais não foram promovidas a consulta parcial para aparentar sucesso.

Reprodução local: compilar `tsconfig.api.json` e executar
`node --max-old-space-size=384 .local/parallel-20261203/documentos/prove-large-api.mjs`.
Evidência: `documentos/large-original-proof/compiled-large-api-composition.json` nesta rodada.
O harness inicial falhou por observação que antecipava consumo do stream e por consultar
campos aninhados que o catálogo armazena planos; ambos foram corrigidos no harness, mantendo
asserções de integridade e contagem. Nenhum comportamento de produção foi afrouxado.

## Regressões de segurança corrigidas antes deste freeze

1. Revogação durante o await do CAS de `dispatched` ainda permitia uma chamada ao adapter
   do core histórico. A nova cópia revalida autorização, sinal e fingerprint depois do CAS e
   antes do adapter. Prova vermelha e verde registradas; abort durante CAS também tem teste.
   `dispatched` permanece incerto/bloqueado, sem novo OCR nem retry/refund automático.
   O histórico core5f95 é preservado e não deve ser propagado como se contivesse este fix.
2. Na opção configurada, declarar PDF pequeno e enviar mais/menos bytes não pode enganar
   a reserva de memória. Duas regressões falharam antes e passaram após conferir tamanho
   real na coleção pequena. O caminho não configurado conserva o parser legado.
3. Revogar membership durante a leitura assíncrona da política não pode devolver capacidade
   de sucesso. A regressão falhou antes e passa com revalidação final de sessão/membership.
4. A revisão independente do primeiro freeze `6f1b94` encontrou revogação após load do
   checkpoint, no CAS reserved e no CAS completed. A continuação revalida nesses pontos antes
   de renderizar ou retornar resultado. Seis regressões por fase/revoke/cancel registraram
   quatro falhas e duas proteções já existentes antes, e seis PASS depois. Nenhum novo OCR
   ocorre para recuperar estado incerto; completed privado é preservado sem entrega revogada.
5. A mesma revisão reproduziu recibo confirmed após ocultar o chat durante validateReplay.
   A guarda final confere novamente o chat. O teste do handler Fastify real falhou antes e
   passou depois; casos positivo e unconfirmed continuam sem nova mensagem/gravação.

Os achados anteriores do core (mutação do Buffer externo após renderer e abort durante
autorização final) já estavam corrigidos no histórico, com revisão independente. Não houve
edição no executor hospedado legado; sua correção está em outra frente.

## Gates e rastreabilidade

Spec 086 e aceitação foram atualizadas antes de cada comportamento; ADR 0059 mantém bytea.
Comando registrado em package, README, AGENTS e CI: `pnpm run test:documents:large-api`.

- Primeiro foco: 153 testes unitários / 11 arquivos: PASS. Cobertura focada S/B/F/L:
  93,06 / 89,32 / 93,33 / 95,70%; controller novo: 90,29 / 81,34 / 85,71 / 92,06%.
- 12 E2E Fastify: PASS. Incluem autorização antes do corpo, SHA/EOF, memória, prazo,
  revogação, replay/ACK perdido, recibo de outro contexto e concorrência no mesmo processo.
- Contrato shared: teste isolado com cobertura S/B/F/L 100/100/100/100; o novo contrato
  também foi incluído explicitamente na cobertura global, sem remover inclusões existentes.
- Formato e lint globais, typecheck completo, gate de 86 specs, scanner, builds API/web e
  repetição do foco/E2E: PASS antes do freeze. Recibo externo em `documentos/api-gates/pre-freeze.json`.
- Cobertura global, E2E global, QA de navegador e revisão independente devem se referir ao
  manifesto final; o foco não os substitui. O recibo externo registra sua execução sem
  alterar os arquivos congelados. CI final será necessária após conciliação com main.

O primeiro freeze `6f1b94`, anterior aos quatro achados da revisão, executou 3.722 unidades
PASS, cobertura S/B/F/L 85,48/82,24/90,11/87,24. E2E global: 277 PASS e 37 FAIL em três
arquivos, todos agrupados em `fetch failed` → `connect EACCES 127.0.0.1` no socket local.
Não foram trocados por inject nem enfraquecidos; esse gate continua bloqueado até execução
em ambiente que permita os sockets. Fontes, patch e recibos antigos estão preservados em
`documentos/api-freeze-history/6f1b94`. O recibo da revisão mais recente será registrado fora
da candidata congelada; não reutilizar os globais anteriores como prova dos fixes seguintes.

Após os fixes: 162 unidades em 12 arquivos PASS, cobertura focada S/B/F/L
93,08/89,47/93,33/95,72; 12 E2E Fastify PASS. Formato/lint/tipos globais, 86 specs, scanner e
builds API/web repetidos PASS. Os testes de recibo usam Fastify real por inject e verificam
que o GET não cria mensagem. Novo freeze mantém o cliente e o histórico core18 intactos.

## Bloqueios para permitir arquivos grandes no destino

A 051 foi movida sem alterar bytes para
`infrastructure/database/prepared/051_controlled_large_originals.sql`; não entra na descoberta
automática dos migradores. O gate SQL preparado aceita somente PR do próprio repo ou dispatch
confirmado, usa banco efêmero/marker/flag e zero segredos. **Nenhum SQL foi executado** aqui.
O serviço preparado usa PostgreSQL 17 para corresponder à versão 17.12 efetiva informada
pela coordenação operacional. Isso não comprova 051, nem herda a validação das migrations
independentes da renovação. O schema preparado continua byte a byte idêntico ao histórico.
AC-8610, SQL/RLS e restauração de original grande permanecem impeditivos de ativação.

Também faltam HTTP real, capacidade/memória e instância única (ou exclusão equivalente) do
destino, quota/limpeza operacional, configuração privada revisada, manifesto/autorização OCR
específicos, renderer/worker sob limites e leitura/conferência das 287 páginas. O semáforo
local não coordena réplicas. A validade sintética anterior não foi renovada por esta frente.

Nenhum documento real, .env, banco remoto, IA paga, serviço ou dependência nova foi usado.
Esta integração local é revisável e não conclui a capacidade publicada do piloto.
