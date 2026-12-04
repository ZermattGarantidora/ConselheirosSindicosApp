# Originais grandes — preparação local de 03/12/2026

Base remota: `9a089d84b1cf3b7f630a23b657912728d339e3a9`; tree `214ab8e86b5ebf1ef87800617bbc197206a1cd8e`.
Fatia exclusiva em `.local/parallel-20261203/documentos/candidate`; não altera a candidata de 45 arquivos.
Spec 086/aceitação e ADR 0059 foram escritos antes das mudanças de comportamento.

## Resultado e limite da entrega

Implementados núcleo injetável de admissão privada em fluxo, leitura por intervalos no PDFJS
existente e checkpoint/CAS de OCR por página. A migration 051 e o teste SQL estão preparados,
sem execução. Não há nova rota, configuração de startup ou cliente positivo. A rota normal
desta candidata continua recusando PDFs acima de 25 MiB.
Esta é uma preparação revisável e não conclui a capacidade do piloto.

A medição favorece **preservar bytea PostgreSQL**. Não é necessária uma decisão de contratar
object storage ou migrar para partes agora. O CHECK da migration 021 ainda recusa conteúdo
acima de 26.214.400 bytes. A prova injetada não executou esse CHECK nem SQL/RLS.

## Mudanças

- Admissão: default negativo, autorização atual, no máximo 160 MiB em blocos de 1 MiB,
  uma entrada ativa por instância, hash/tamanho/assinatura, gravação exclusiva e remoção de
  incompleto próprio. O staging local não é storage durável do destino.
- Leitura: referência opaca privada, hash conferido antes da abertura e por bloco em cada leitura, autorização após I/O em cada
  intervalo e no máximo 1 MiB. PDFJS recebe intervalos de 256 KiB sem URL de usuário e sem
  auto-fetch; pode ainda requisitar/reter todos os intervalos internamente.
- OCR: uma página original por trabalho, CAS antes de renderizar e persistência de dispatched
  antes do adapter; payload até 4 MiB; autorização atual e porta de consumo obrigatórias.
  Queda/reserva/envio incerto ficam bloqueados, sem reenvio automático. Resultado confirmado
  retoma sem outra chamada; índice zero do payload volta ao índice original. Não publica ready,
  chunks ou embeddings; conferência financeira e composição hospedada continuam necessárias.

## Prova com os cinco fictícios

Origem somente leitura: `output/pdf/alameda-5-documentos-20261202`. Seleção e gabarito estão
em `.local/parallel-20261203/documentos/corpus-oracle.json`: quatro novos PDFs de 02/12 e
o financeiro reaproveitado byte a byte do corpus sintético anterior, sem confundir os demais
arquivos pesados de 01/12. Nenhum dado real ou documento dos 30 reais foi acessado.

Cada subprocesso usou Node compilado, `--max-old-space-size=384`, execução sequencial,
admissão de todos os bytes, download incremental e comparação de SHA antes/depois. Textos de
todas as páginas foram comparados ao gabarito e ao pypdf independente. Chunks mecânicos
conservam página, offsets e hash; nenhum embedding externo foi criado ou perfil alterado.

| Documento | Bytes | Páginas | Com texto | Pico RSS MiB | Extração ms |
|---|---:|---:|---:|---:|---:|
| 01-Alameda-Convencao.pdf | 88.373 | 8 | 8 | 79.53 | 157 |
| 02-Alameda-Regimento-Interno.pdf | 85.139 | 6 | 6 | 80.00 | 154 |
| 03-Alameda-Ata-Assembleia-2026-10-05.pdf | 81.424 | 4 | 4 | 79.39 | 151 |
| 04-Alameda-Contrato-Manutencao.pdf | 85.178 | 6 | 6 | 79.84 | 158 |
| 05-Alameda-Caderno-Financeiro-399-Paginas.pdf | 130.158.750 | 399 | 112 | 285.15 | 1497 |

Financeiro: SHA-256 `e62aed51bace7d3d9a28795082e417b2683123ca15cbf334cfdec64e2d292dfe`;
125 blocos de entrada, 497 leituras de 256 KiB, todas as 399 páginas conferidas, **287 ainda sem OCR**.
Outro condomínio e autorização revogada foram negados. Original permaneceu idêntico.

## Memória no mesmo runtime compilado

| Prova local | Pico RSS MiB | Escopo |
|---|---:|---|
| Buffer atual | 395.94 | Extrator por Buffer, sem upload HTTP |
| Intervalos | 285.15 | Admissão privada + leitura e extração por intervalos |
| Composição bytea | 419.11 | Staging + adapters existentes + codificador real pg + worker/processor |

A última composição levou 1.83 s e codificou mensagem bind de
130.158.897 bytes com o pg-protocol já instalado.
O servidor/transporte PostgreSQL foi injetado em arquivo local; os adapters e o codificador são
reais, SQL e RLS não foram executados. Uma reserva compartilhada foi mantida até o fim,
recusando outra operação em cada fase. API e worker compartilharam um processo nesta prova;
isso não valida o isolamento entre processos/replicas nem o corpo HTTP.

Os três casos ficaram abaixo de 512 MiB nesta máquina, com este arquivo. Não há garantia para
PDF arbitrário, meta estatística de economia ou capacidade medida do destino. Os ensaios
anteriores via TSX foram preservados em `large-original-proof/tsx-diagnostic/` e não são
baseline compilada; a transpilação/carregamento adicionou memória. Render não foi validado.

## Gates da candidata

- 40 testes focados: PASS; cobertura statements/branches/functions/lines
  **95,48 / 91,84 / 97,72 / 96,64%**, sem exclusões de produção.
- 50 regressões afetadas: PASS (processamento, upload, storage privado, páginas e OCR hospedado).
- Formato dos arquivos alterados, lint focado, typecheck completo, build API e gate de 86 specs: PASS.
- Sem banco remoto, .env, IA paga, manifesto renovado ou dependência instalada.

Os testes de OCR/consumo/CAS são mocks mecânicos. Não certificam qualidade visual, financeira,
geração de respostas ou OCR real. A prova real de extração contém páginas textuais/sem texto;
não inventa texto das 287 imagens. E2E global, cobertura global, revisão independente da revisão
final e CI desta fatia ainda são gates de integração; não herdam o resultado da candidata anterior.

## Reprodução e evidências

No diretório da candidata: `pnpm run test:documents:bounded` e os comandos normais de tipo,
build, spec e segredos. Logs locais e comandos exatos: `../candidate-gates/latest.json`.

Na pasta exclusiva documentos, com os cinco fictícios já presentes, API compilada e fontes
locais do PDFJS: `node compile-bounded-proof.mjs`, `node run-bounded-proof.mjs`,
`node --max-old-space-size=384 compare-buffer-path.mjs` e
`node --max-old-space-size=384 prove-bytea-composition.mjs`.
Os scripts estão fora do patch da aplicação e seus hashes entram no manifesto de evidências.
Recibos: `large-original-proof/document-1.json` a `document-5.json`,
`compiled-buffer-control.json`, `compiled-bytea-composition.json` e `execution.json`.
Os avisos locais de canvas do PDFJS não certificam renderização; não houve renderer OCR real.

## Revalidação dos dois P2 da revisão independente

Três regressões pequenas falharam no núcleo anterior e passaram após a correção
(`core-fix-red.json` e `core-fix-green.json`): mutação do Buffer externo do renderer,
cancelamento durante a autorização final antes do I/O e antes de publicar a referência.
O worker copia bytes privadamente antes do hash/await, verifica o fingerprint junto ao
dispatch e não fornece bytes ao orçamento/autorizador. A admissão verifica AbortSignal
após as autorizações e os I/Os finais; cancelamento remove o temporário próprio e libera
o slot sem retornar uma referência publicada. A prova mecânica não executou OCR real.

## SQL preparado, sem execução

A migration 051 conserva bytea e prepara máximo físico de 160 MiB com trigger INVOKER que
nega acima de 25 MiB salvo política global enabled e autorização exata por tenant/uploader/hash/bytes
e validade. Novas tabelas têm FORCE RLS; runtime só lê seu escopo e não aprova arquivos.
Não cria role, SECURITY DEFINER, BYPASSRLS, lease ou autorização positiva. O proprietário de
migrations conserva a administração. Desabilitar bloqueia novos grandes e mantém leitura
dos existentes; não apagar originais grandes para restaurar CHECK de 25 MiB.

Teste real preparado em `tests/sql/large-original-admission.sql` e workflow manual
`large-originals-postgres.yml`, exclusivamente no serviço CI efêmero novo. **Não executado**;
AC-8610 permanece pendente e bloqueia integração/ativação da migration até review e execução.
Nenhum banco foi aberto nesta sessão. A aprovação SQL não será inferida do benchmark injetado.

A composição bytea confirmou DocumentMemory/catalog reais: estado needs_review,
**0 chunks publicados, 0 documentos de análise e 0 fontes retornadas** nos probes das páginas 1/200/399.
As 112 páginas são TEXTUAIS extraídas, sem elegibilidade pública enquanto as 287 pendem de OCR.
O campo searchablePageCount do resumo não significa quantidade de citações publicadas.

## Próxima fatia publicável

1. Ligar admissão antes do parser HTTP com autenticação/membership atual, bytes/timeout,
   memória reservada, uma operação global ativa e cleanup de abortos; reter o slot até o
   commit do bytea. Usar staging efêmero somente até confirmação durável, sem substituí-lo
   pelo original publicado. Provar concorrência entre tenants e, se houver replicas, lock compartilhado.
2. Medir o corpo HTTP e PostgreSQL real em ambiente local descartável explicitamente autorizado;
   alterar o CHECK de 25 MiB, API e limite negociado do cliente juntos somente após gates/revisão.
   Preservar bytea e um job por worker; validar backup/restore e recursos efetivos no destino.
3. Compor renderer de uma página sob sandbox, checkpoint durável e controles existentes de
   autorização/consumo. Revisar manifesto por hash do original/payload derivado, tarifa e orçamento
   atuais; o manifesto anterior venceu em 02/12 às 20h59min59s de Brasília e continua vencido.
4. Fazer OCR real representativo, conferência financeira, completude, indexação/embeddings/fontes,
   avaliação de respostas, revisão e jornada publicada. Até lá, o financeiro permanece em revisão.
