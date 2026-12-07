# Spec 070 — Preparação operacional local do piloto

**Status:** validação local executada; revisão da candidata e liberação externas pendentes  
**Responsável:** engenharia e operador a designar  
**Atualizado em:** 2026-12-07

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Evita perder o contexto necessário para continuar uma tarefa documental. |
| Público | §3 | Prepara a continuidade do atendimento aos síndicos no piloto autorizado. |
| Proposta de valor | §§5–6 | Conserva o trabalho da conversa e as fontes verificáveis em uma recuperação. |
| Prioridades do MVP | §7, Blocos 3 e 6; §8, Histórico das conversas | Detalha backup/restauração exigidos antes do lançamento, sem novas telas. |
| Segurança e confiança | §§8–10 | Confere contas, originais privados, RLS, páginas, vetores, fila e histórico juntos. |
| Validação e métricas | §§12–14 | Usa somente dados sintéticos e distingue preparação de prova operacional. |

A correção de 07/12 alinha o ensaio de recuperação ao PostgreSQL17 usado no destino e no
wrapper local. Atende à memória recuperável do §8 e ao isolamento do §10, sem nova capacidade
de produto, agenda ou integração. CI com fixtures não comprova recuperação do ambiente efetivo.

### Limites respeitados

- Preparação local explicitamente retomada pelo usuário para 16/11/2026; não altera o prompt aprovado.
- Não cadastra cartão, contrata, provisiona destino remoto, publica ou chama IA paga.
- Não usa dados reais nem promove Neon sintético a piloto. Supabase de integração e piloto são distintos.
- Reutiliza PostgreSQL/pgvector e fila existentes; sem storage, pacote ou fornecedor adicional.
- Backup lógico integral significa todos os dados e objetos do schema `app`, inclusive originais
  `bytea`; não significa cópia do cluster, dos serviços Supabase ou dos segredos externos.
- Exportação/restauração implementadas nesta fatia recusam qualquer host remoto e só aceitam bancos
  locais descartáveis marcados. A adaptação ao ambiente efetivo depende de decisão e prova próprias.
- Reaplicar exclusões/revogações posteriores ao ponto restaurado usa somente política sintética
  explícita no ensaio local. A política real, sua aprovação e prova no destino permanecem pendentes.

### Divergências da visão

Nenhuma. Operação é requisito da memória durável do §8, sem antecipar blocos ou integrações futuras.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve a recuperação obrigatória da memória e do histórico.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para continuidade e zero incidente de isolamento.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Deixar configuração revisável, verificação de pré-condições sem conexão e ensaio executável de
recuperação integral local, com bloqueios e responsáveis explicitados antes do piloto.

## 2. Promessa testada

> Uma preparação incompleta fica identificada; recuperar os dados exige conferir a memória inteira,
> suas permissões e o acesso isolado antes de reabrir o serviço.

## 3. Usuário primário

Operador que dá suporte ao síndico e precisa recuperar conversas e documentos sem perda silenciosa.

## 4. Escopo

Pré-condições sem segredos/rede; Blueprint web/worker; backup consistente de `app` com checksum,
inventário de conteúdo e segurança; restauração em banco local vazio e distinto; runbook de
atualização, incidente, rollback e recuperação de segredos; levantamento oficial de custos.
Inclui plano restritivo sintético fora do ponto recuperado, reaplicado antes de conferir a
elegibilidade da cópia; não reabre serviço nem define retenção real.

## 5. Fora do escopo

Ativação, cron de backup remoto, contratação de cofre/monitor, política jurídica, aprovação de
fornecedor/região, RPO/RTO/retenção definidos unilateralmente, migração real e certificação de capacidade.

## 6. Pré-condições

Specs 011/040/058/069, ADRs 0002/0017/0030/0037/0040 (acesso)/0041/0042. Para o ensaio real local:
PostgreSQL com pgvector, CLI `pg_dump`/`pg_restore` compatível, somente fixtures sintéticas e ambiente
descartável. O CLI não carrega `.env.local` nem usa as conexões Neon/Supabase.
Configurações Vite/Vitest operacionais desativam explicitamente a descoberta de arquivos
de ambiente (`envDir:false`); ambiente filho mínimo, sozinho, não garante esse isolamento.

O CLI pode executar as ferramentas dentro de container Docker **local** existente e dedicado ao
ensaio quando elas não estiverem instaladas no Windows. A imagem PostgreSQL/pgvector já pertence
à stack. Exigir nome e labels sintéticos, imagem prevista, porta publicada somente em loopback,
diretório de saída dedicado montado em `/recovery` e engine local explícita. Não ler a configuração
pessoal do Docker, montar fonte/segredos ou baixar imagem automaticamente. Outros containers não
são alterados. Essa opção não autoriza container ou banco remoto.

`scripts/verify-pilot-recovery-container.ps1 -ConfirmSyntheticLocal` prepara essa opção em uma
engine já disponível, com imagem em cache (`--pull=never`), dados em tmpfs e ambiente filho mínimo.
Ao concluir, verifica ID/label e encerra somente o container que criou, sem remover containers,
volumes ou arquivos. O conteúdo de tmpfs é descartável; `-KeepContainer` conserva o próprio
ambiente sintético para diagnóstico. O wrapper exige confirmação antes de qualquer efeito.

## 7. Requisitos funcionais

### RQ-7010 - Ensaio de recuperação PostgreSQL17 em CI isolado

O workflow de recuperação usa serviço PostgreSQL/pgvector17 descartável do próprio job e
clientes nativos `pg_dump`/`pg_restore`17. Conferir os três majors antes de executar o runner.
Instalar somente o pacote cliente oficial com origem assinada, nunca servidor ou plugin de produto.
Executar automaticamente somente em PR interna para main que altere os insumos do ensaio, ou
manualmente com confirmação `synthetic-ci-only`. Não usar eventos privilegiados, segredos ou
conexões remotas; preservar permissões de leitura, checkout sem credencial e URL loopback fixa.

Reutilizar sem remover guardas o runner local de RQ-7002/7003/7005, seus bancos próprios novos,
marcadores, inventário completo, testes negativos e reaplicação restritiva após restauração.
Conservar destinos em quarentena até o serviço efêmero ser descartado pelo CI. O workflow não
ativa backup, agenda, transporte, aplicação, worker ou IA. Artefato publicado contém apenas o
resultado agregado sintético do runner; dumps, chaves e URLs não entram no upload.

### RQ-7009 — Adaptadores operacionais inativos e decisão concreta

Preparar separadamente do runner local guardado o comando de snapshot PostgreSQL e o
transporte do arquivo já cifrado para a pasta Drive aprovada. Esta fatia não chama esses
adaptadores na aplicação, não concede papéis e não cria executor/job. A CLI oferece somente
dry-run; não há fallback para conexão local/ambiente nem opção de execução nessa CLI.

O descritor de pg_dump usa executável/caminhos absolutos explícitos, host Supabase exato
revisado, conexão de sessão na porta5432, TLS verify-full com CA, PGPASSFILE e ambiente mínimo.
Não expõe senha na URI, argv ou retorno público. Preserva ACLs e snapshot externo, declara
inventário no mesmo snapshot e exige staging exclusivo; não oferece restore, clean ou flags
arbitrárias. Não reutilizar login runtime/worker nem conceder leitura integral implicitamente.

O adaptador Drive exige authorizer e transporte injetados, sem fetch padrão, credencial
persistente ou ativação ao importar. Antes de cada pedido, revalidar autorização/prazo para
sourceRef, pasta, hash, chave pública e limite. Ler somente arquivo regular cifrado cujo hash
e tamanho coincidam com recibo; upload retomável em blocos de8MiB, origin HTTPS Google fixa,
redirect manual e sessão validada. Não enviar conteúdo documental em metadados. Persistir
checkpoint privado da sessão antes dos blocos, sem devolver/logar URL da sessão ou token.
Exigir claim durável novo por sourceRef+backupId+archiveSha256 antes do primeiro POST.
Revisão de política não renova a identidade nem apaga um claim anterior/incerto. A interface
não traz store padrão: persistência/uniqueness reais são gate da composição operacional.
O protocolo é retomável, mas esta fatia não faz retomada automática entre processos;
reinvocação com claim existente nega novo POST e exige conciliação privada do checkpoint.
Na primeira leitura, registrar SHA256 de cada bloco e conferi-lo na cópia Uint8Array
imediatamente antes de cada PUT. Mudança do arquivo após o prehash nunca autoriza transmitir
o bloco diferente e só depois detectar a divergência no hash final. Após GET/metadados,
revalidar autorização e capturar verifiedAt finito, maior ou igual ao snapshot, anterior
à expiração e com idade menor que60min antes de confirmar o resultado.

Só reconhecer entrega depois de conferir tamanho, SHA256, ID, tipo binário, pasta única,
nome opaco e appProperties do backup na resposta/get atuais. SHA256 ausente é inconclusivo.
Não repetir criação, bloco ou pedido automaticamente após erro/resultado incerto. Recusa,
falha de checkpoint, relógio inválido, expiração ou divergência impedem recibo saudável.
Nenhuma alteração de permissão, conversão, exclusão ou envio de chave privada existe na fatia.

A proposta de ativação separa aprovação de código/CI, configuração secreta e decisão do
usuário. Primeiro preparar uma cópia sintética manual em host existente e restore completo,
com aviso45min e metas RPO60/RTO120. Recorrência/estratégia/executor não têm default ativo;
o intervalo desejado15min exige medida de capacidade e eventual deduplicação antes da agenda.
Credencial de backup não entra no processo API/worker documental nem cria serviço novo.
Custódia/retencão, executor/custo e autorização integral da origem são campos mínimos da
decisão final. Teste com mocks não aprova transferência, pg_dump ou recuperação reais.

### RQ-7008 — Preparação do executor e ensaio do ciclo sem destino remoto

Na continuação autorizada de 03/12, validar estritamente o arquivo de preparação das cópias
cifradas e produzir um plano sem conexão, leitura de ambiente secreto ou efeitos externos.
Preservar `enabled=false` e `activationAuthorized=false`, cron proposto de quinze minutos,
RPO60/RTO120 e aviso45; campos desconhecidos, tipos ou valores divergentes são recusados.
Referências de revisão preenchidas são insumos de preparação, nunca autorização executável.

Preparar a sequência snapshot consistente → cifra → entrega cifrada → conferência → recibo
por adaptadores explícitos, habilitada nesta fatia somente como ensaio sintético local.
Antes de chamar qualquer adaptador, exigir a confirmação e o marcador de fixture local.
Exigir lock exclusivo e conservá-lo até a tentativa de liberação. Recusa de lock não é sucesso
de backup. Uma falha de entrega é incerta e não provoca retry automático. Conferir backupId,
hash, tamanho e relógio da entrega contra a cifra e o snapshot antes de gravar recibo.
O frescor usa o snapshot e o verificador de RQ-7007; entrega tardia não atende RPO por si só.
Erros retornam somente etapa/código genérico, sem propagar texto do adaptador.

Este ensaio não implementa pg_dump remoto, transporte Drive, agendamento ou restauração.
Não expõe o ciclo no startup, HTTP ou worker. As implementações operacionais e suas
credenciais mantêm os gates próprios; nenhum teste com adaptador simulado é prova de RPO/RTO,
backup íntegro no destino ou entrega publicada. Alinha-se ao briefing §§8–10 e 12–14 e ao
gate competitivo: protege a continuidade da conversa, sem nova tela ou fornecedor.

### RQ-7006 — Cópias cifradas frequentes e metas explícitas

Em02/12o usuário escolheu perda máxima60min e retorno120min, com rotina própria em vez de PITR.
Preparar execução a cada15min em executor permanente, cópia consistente e cifra antes de upload
para o destino restrito aprovado. Esta continuação implementa o empacotamento local e o verificador
de frescor, sem iniciar conexão/job, criar credencial ou alterar os guardas do ensaio local.

Usar AES-256-GCM com chave/nonce aleatórios por arquivo, chave de conteúdo embrulhada com
RSA-OAEP/SHA-256 e chave pública RSA de pelo menos3072bits. Chave privada cifrada fica na
custódia do responsável, separada do executor, banco e Drive; não é criada ou exibida implicitamente.
Cabeçalho e conteúdo são autenticados; manifesto guarda hashes/tamanho, sem credenciais.
Decifrar somente com chave privada explícita e hash do arquivo conferido; saída definitiva
não existe antes de autenticação e hash do dump válidos. Falha preserva entradas/saídas anteriores
e elimina somente o temporário próprio. Processamento em fluxo, sem carregar o dump inteiro.

### RQ-7007 — Frescor e ensaio antes de ativar

Idade da cópia é calculada pelo instante do snapshot consistente, não pelo final do upload.
Cópia inexistente/inválida/futura ou com idade60min falha; a partir de45min sinaliza atraso.
Conclusão tardia não rejuvenesce os dados. Sem cópia íntegra e observação do agendador, não
considerar RPO atendido. Hash/cifra não comprovam autenticidade de um arquivo de origem não
confiável nem RLS; conservar origem restrita e prova de restauração integral.

Adaptador remoto/credencial permanente, papel de backup, retenção e custódia precisam de revisão
e autorização específicas antes do rollout. Não conceder BYPASSRLS, importar Blueprint ou enviar
arquivos ao Drive nesta preparação. Não reabrir automaticamente após restore: reaplicar exclusões/
revogações e reconciliar recibos/chamadas incertas fora do ponto recuperado. O gate competitivo
protege a memória exigida no briefing§8, sem tela nova ou serviço de produto. Round-trip, corrupção,
chaves erradas, saídas existentes, limites e relógio são comprovados com sintéticos; RTO operacional
continua pendente até restauração cronometrada no destino.

### RQ-7001 — Preparação sem ativação

O verificador lê apenas Blueprint e decisões sem segredos, aponta pendências e sempre informa que
não autoriza ativação. Recusa configuração fora do subconjunto local suportado em vez de inferir defaults.
Não consulta contas, ambiente secreto ou serviços. Nenhuma aprovação é inventada a partir de testes.

Na adaptação autorizada de 25/11/2026, o contrato do Blueprint reutiliza o web existente
`alvitra-demo-sintetica` em Oregon e prepara somente o worker adicional. O plano já contratado
foi conferido no painel; esse fato não preenche decisões de política, banco, custo do worker,
restauração ou revisão. Os defaults negativos e `activationAuthorized=false` permanecem.

### RQ-7002 — Backup integral consistente

Exigir confirmação `synthetic-local-only`, loopback literal, nome descartável, marcador persistente e
papéis restritos. Exportar todos os objetos/dados de `app` em formato custom, sem suprimir ACLs,
e inventariar tabelas, sequências, funções, constraints, índices, RLS, grants e extensão no mesmo
snapshot. Conferir checksum SHA-256 do arquivo e guardar manifesto sem conteúdo ou credencial.
Manifesto só é concluído após dump bem-sucedido. Saída de subprocesso e erro do banco não viram log.

### RQ-7003 — Restauração isolada e verificada

Antes de gravar, exigir destino local marcado para restore, distinto da origem e sem schema `app`
ou outras tabelas de usuário. Não usar `--clean`, `--create`, TRUNCATE ou exclusão automática.
Exigir papéis e pgvector compatíveis. Restaurar em transação única com ACLs, recusar corrupção e
comparar inventário completo. Divergência mantém o destino em quarentena e falha explicitamente.
O ensaio completo verifica leitura/escrita, sessão, original/hash, histórico dos dois lados,
página/chunk/vetor, fila e acesso negado entre dois condomínios e usuários.

Com as migrations 039/040 atuais, semear e recuperar também resultados/estados do ledger,
recibos de orçamento e contadores de login. Executar os adaptadores com pools sintéticos
separados e mínimos, concorrência entre conexões e processos Node distintos antes/depois do
restore. Reuso sob outra revisão de política deve falhar sem reenvio, inclusive para resultado
incerto; a revisão original pode recuperar somente o resultado confirmado. Defaults reais
continuam negados. Política positiva existe exclusivamente no banco descartável de fixture.

### RQ-7004 — Operação, custo e decisões pendentes

Documentar atualização/rollback compatível, incidentes, alertas agregados sem conteúdo, dono e canal
de suporte pendentes, recuperação de segredos estáveis em custódia separada, RPO/RTO/retenção sem
aprovação presumida, reaplicação de exclusões e revogações após restore. Preços têm data, fonte
oficial, parcelas fixas/variáveis e limites. Nenhum valor é orçamento aprovado.

Preparar avaliação local de agregados sintéticos para os alertas propostos do runbook: isolamento,
integridade do original, saúde HTTP, fila sem progresso, falhas/leases, recursos, backup e frescor
da amostra. Fila ociosa não é falha. Ausência de métrica/RPO não pode parecer cobertura completa.
Entrada desconhecida ou inválida é recusada sem repetir valores. O relatório sempre identifica
limiares não aprovados, nenhuma notificação enviada e nenhuma autorização de ativação.

### RQ-7005 — Reaplicação restritiva após o ponto recuperado

No ensaio local guardado, registrar um plano privado versionado e autenticado fora do schema
`app` e do dump. A política/revisão sintéticas e a allowlist de UUIDs fictícios são explícitas;
ausência, adulteração, revisão, inventário ou escopo divergentes impedem a elegibilidade da cópia.
Conservar o plano e seu digest antes dos efeitos. Decisões posteriores ao snapshot têm sequência
e são reaplicadas de forma idempotente por um processo novo, com a cópia ainda em quarentena.
O processo auxiliar confere antes de conectar um recibo externo que vincula destino, rodada e
hash do manifesto. O orquestrador cria esse destino novo e o marcador de quarentena vinculado
à mesma rodada/snapshot; o auxiliar não prepara ou reutiliza um destino arbitrário.

Reutilizar os controles da Segurança (`synthetic-maintenance-plan`/`synthetic-data-controls`)
e o callback transacional de expurgo da frente Documentos. Não implementar outra autorização ou
outra política de exclusão no runner. O plano declara o modo sintético do histórico/citações;
original, páginas, chunks, vetores e resultados derivados da versão excluída não podem reaparecer
como conteúdo atual. Reaplicar revogação de sessão/associação e, quando previsto no plano, expurgo
de conteúdo do condomínio. Verificar que outro tenant permaneceu intacto.

Comparar o fence dos recibos operacionais/ledger sem resultados: excluir conteúdo não pode apagar
compromisso, custo conservador ou estado incerto. Nenhuma reconciliação no ensaio autoriza envio
ou libera unknown sem prova durável de resultado confirmado ou cancelamento anterior ao dispatch.
Executar sem transporte de IA, chaves reais ou dados de cliente; o relatório permanece com
`activationAuthorized=false`. O ensaio não promete registro externo durável fora da falha no
ambiente real, não escolhe prazo/base legal e não altera o startup persistente negado.

## 8. Contratos

- A extensão da Spec 079 usa `-Suite visual` no mesmo wrapper guardado: cria somente um banco
  local novo, aplica a baseline até 044, semeia recibo USD e comprova a atualização 045/BRL,
  com RLS/negações preservadas. Não copia nem conecta o banco do Supabase. O container próprio
  é inspecionado antes da criação do banco; o resultado mantém `activationAuthorized=false`.

- `scripts/verify-pilot-preparation.ts`: análise local; `--require-decisions` falha com pendências.
- `infrastructure/pilot/operations-decisions.example.json`: metadados sem credenciais; pendente por padrão.
- `scripts/pilot-recovery.ts`: biblioteca local, sem efeitos ao importar; nomes
  `alvitra_ops_source_<hex>` e `alvitra_ops_restore_<hex>`; marcador `ops_control.environment`.
- `scripts/verify-pilot-recovery.ts`: ensaio explícito local; confirmação obrigatória; sem IA ou rede remota.
- Ensaio de RQ-7005: processo isolado e ambiente mínimo, plano privado fora do dump e controles
  injetados dos donos; conserva relatório exclusivo, hashes de entradas e evidência negativa.
- Wrapper `-Suite documents`: executa somente a configuração fixa
  `tests/vitest.pilot-document-lifecycle.config.ts`, de propriedade da frente Documentos, em
  dois bancos `source`/`restore` locais novos. Publica URLs/identificador somente no ambiente
  mínimo do filho, sem `.env`; config ausente é recusada antes de criar recursos. A configuração
  e seu teste produzem prova agregada exclusiva de ciclo documental, sem transporte externo.
- `PILOT_RECOVERY_DOCKER_CONTAINER`: opção explícita para as ferramentas de um container local
  `alvitra-ops-<hex>`, inspecionado sem ler `Config.Env`; ausente preserva ferramentas nativas.
- `.github/workflows/pilot-operations.yml`: PR interna com filtro de caminhos ou execução manual
  confirmada, serviço PostgreSQL17 sintético efêmero e clientes17, sem credenciais remotas.
  A preparação do workflow não é evidência de restauração nem de CI aprovado.

## 9. Requisitos não funcionais

Nenhum segredo em argumentos de subprocessos, manifesto ou mensagens; ambiente filho mínimo,
sem herdar chaves de IA. Temporários exclusivos. Zero destino remoto ou dados reais; cobertura
focada >=80% nos quatro indicadores quando executada, sem substituir cobertura global.

## 10. Critérios de sucesso

Aceitação vinculada a testes e resultados registrados na nota da frente. O ensaio PostgreSQL
não executado continua bloqueando a prova de recuperação. Merge, prontidão do piloto e gates
globais exigem revisão da candidata coordenada e não são aprovados por esta spec.

## 11. Questões em aberto

Serviços, região, revisão a publicar, proprietário de operação/suporte, permissões finais de
logins, custódia/cifra dos backups reais, orçamento, RPO/RTO/retenção e operação efetiva das
exclusões pós-restore. A prova sintética de RQ-7005 não aprova essas decisões.

## Gate competitivo

Mantém conversa e blocos autorizados; melhora continuidade e confiança; conserva isolamento,
abstenção e decisão humana. Diferencia pela memória documental recuperável. Testes de restore e
isolamento demonstram a propriedade. Scripts locais reutilizam PostgreSQL e não criam SaaS novo.

## Gate para mudar o status

Não declarar validação integral sem execução de restore com PostgreSQL, ensaio de isolamento,
gates aplicáveis e revisão. Não declarar piloto pronto sem decisões operacionais e políticas
aprovadas e prova no ambiente efetivo, inclusive exclusões e revogações pós-restore.
