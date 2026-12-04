# Consumo observável USD - preparação local de 03/12/2026

Registro histórico da primeira candidata. A continuação corrigiu também a janela
após awaits (freeze `97142c82…`) e agora recompõe somente o delta sobre main/PR39.
O estado atual dessa composição está em `2026-12-03-observed-consumption-main39.md`;
as contagens e o disparo manual descritos abaixo pertencem à fotografia inicial.

**Estado:** fatia injetável preparada e ensaiada com sintéticos/mocks; revisão independente
em andamento. PostgreSQL não executado, runtime real inativo, sem aprovação de rollout.

## Base e escopo

Cópia isolada `acessos/budget-candidate`, snapshot de 1.488 fontes da candidata
`5c865cea0da01540a3c0a0c8a5ff2dfa46027936`. A integração externa da PR 37 conservou a
mesma árvore; não houve recópia/rebase durante os ensaios. As 1.488 fontes originais
de `integracao/candidate` foram conferidas por SHA-256 e permanecem intactas.

Spec 011/RQ-1108 e AC-1115 foram portados antes do código; Specs 072/078 e ADR 0061
delimitam a fatia. O usuário já retirou US$100: não se escolheu outro teto financeiro,
moeda, provedor, modelo, preço ou serviço. O perfil legado permanece inalterado.

Novo namespace fixo `real-usd`/USD/observe, sem campos de teto agregado, mantém os dois
ledgers, identidades/fingerprint/owner, reservas/claims, quotas técnicas e incerteza.
A composição é explicitamente injetada e negativa sem política/autorizações/backend.
Admissão SQL preparada compara o manifesto completo e retorna somente booleano.
Não há leitura de `.env`, pool automático ou caminho positivo novo no startup v1.

O ledger operacional é autoritativo para observação; o hospedado é espelho de execução.
`actualCostMicrounits` conservador não é fatura; a observação retorna cobrança ausente,
nunca zero inventado. Capacidade técnica herdada é documentada, sem alegar retenção
infinita. Nenhuma limpeza de histórico ou cerca foi introduzida.

## Provas executadas

Todos os comandos abaixo foram executados no diretório da candidata, usando binários
absolutos da instalação já disponível no workspace e sem reinstalação/dependência nova.

| Gate | Resultado |
|---|---|
| `node <workspace>/node_modules/vitest/vitest.mjs run --config tests/vitest.observed-consumption.config.ts` | 228 testes em 10 arquivos passaram, um worker e `envDir:false`. Inclui 81 testes novos e regressões legadas BRL, dois ledgers e startup. |
| Cobertura focada dos sete módulos novos | S/B/F/L **92,12 / 87,09 / 94,64 / 94,73%**, todos acima de 80%; nenhuma exclusão de produção global. |
| `node <workspace>/node_modules/typescript/bin/tsc --noEmit` | Passou. |
| `node <workspace>/node_modules/typescript/bin/tsc --project tsconfig.api.json` | Compilação da API passou, sem inicializar runtime. |
| ESLint nos sete módulos, dois testes, config e roteiro SQL preparados | Passou. |
| Prettier nos arquivos de código/config alterados | Passou. |
| `pwsh -NoProfile -File scripts/validate-spec-vision.ps1` | 85 specs passaram no gate estrutural; revisão semântica continua separada. |
| `node scripts/scan-secrets.mjs` | Nenhum padrão conhecido. |

Logs e cobertura ficam em `.local/observed-consumption/`, com diretórios por processo.
O comando canônico é `pnpm run test:pilot:budget:observe`, registrado em package/README/AGENTS.
Esse foco não substitui cobertura global, E2E, CI ou integração SQL da candidata a integrar.
Gates globais permanecem adiados para freeze coordenado.

## Achados da revisão tratados

O revisor reproduziu dois problemas: revogação durante o await de dispatch ainda
permitia uma chamada, e restore aceitava reduzir agregado diário válido. Três regressões
falharam antes da correção e passaram depois: revalidação após dispatch, redução e omissão
de período/moeda. Os logs são `review-regressions/red.log` e `green.log`.

Uma regressão adicional reproduziu o mesmo intervalo após claim operacional; após
correção também passou (`operation-red.log` e `operation-green.log`). Em ambos os
ledgers, recusa após claim/dispatch conserva unknown/uncertain e compromisso; não cancela,
não reembolsa e não reenvia. A suíte inteira focada foi repetida após as correções.

## SQL preparado, sem execução

`infrastructure/database/prepared/052_observed_consumption_usd.sql` prepara relações privadas USD, RLS/FORCE, papel
dedicado NOLOGIN/NOINHERIT sem membership concedida, cercas globais e backfill somente
de identidades. Triggers protegem inserções legadas e USD; órfãos/conflitos negam.
A função operacional deriva da 043: conserva contexto, membership/gestão, relógio,
quotas/concorrência, token/finalização e retira somente as comparações monetárias do
novo namespace, acrescentando janela/allowlist. Não insere política nem reescreve legado.

SHA-256 apresentado para a revisão independente:
`915acd3ef23c466d5618132957ea9bad553a7aaa7562bdec173d113a62d0c1ce`.
Não houve alteração desse arquivo após sua apresentação ao revisor.
O arquivo foi movido, conservando os bytes/SHA, para `prepared/`: assim não entra na
descoberta automática do migrador ou do CI PostgreSQL já existente. Somente o roteiro
guardado o copia para a lista de migrations do banco novo do ensaio.

`scripts/verify-observed-consumption-postgres.ts` e o workflow manual
`observed-consumption.yml` estão preparados, **não executados**. Exigem confirmação
específica e banco PostgreSQL/pgvector efêmero próprio. Nesta fotografia inicial não
havia trigger de push/PR; o relatório de composição acima registra o gate atualizado.
O roteiro cria um banco aleatório novo e mantém quarentena, sem tocar banco existente;
testa backfill/legado, namespace nos dois sentidos, corrida, owner, revogação, unknown,
troca efetiva de revisão sem reenviar unknown, disabled/revisão divergente, quantidade,
concorrência global/por escopo, ator fora da allowlist, advisor sem permissão de autoria,
admissão/expiração e RLS. São casos preparados, não resultados de banco. Não recebe
credenciais por log nem invoca provedor.

Mocks e inspeção textual não provam PostgreSQL. Execução guardada, ida/compatibilidade,
restore persistente, revisão e eventuais correções são gates pendentes. Não disparar
o roteiro/workflow ou aplicar SQL implicitamente.

## Bloqueios e continuação

- Freeze e revisão completa do diff mais recente; qualquer P0/P1 bloqueia a entrega.
- Ensaiar PostgreSQL guardado somente quando explicitamente autorizado, incluindo
  equivalência com contratos puros e recuperação persistente. O roteiro preparado ainda
  não é evidência de passagem.
- Repetir gates globais/E2E/CI na candidata coordenada e no commit a integrar.
- Antes de operação real, aprovar concretamente política de dados/fornecedores e a
  política/manifesto operacional com janela, contas/escopos, referências de aprovação,
  quotas técnicas e estimativas por operação/modelo revisadas; integrar preflight e
  composição positiva dos pais/filhos sob suas specs. Não se solicita novo teto.
- Validar no aplicativo publicado; a entrega somente local não conclui o piloto.

Nenhuma chamada de IA, dado real, credencial, SQL, ativação, merge ou deploy foi executado
por esta frente. Manifestos vencidos e exemplos publicados permaneceram intactos.
