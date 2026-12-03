# Renovação v1: gate efêmero e autorização após dispatch

**Estado:** preparado para revisão, não executado e não publicado. Não autoriza SQL,
renovação sintética, novos manifestos, dados reais ou chamadas de IA.

## Escopo e alinhamento

Base copiada de `operacao/candidate`, 1.499 fontes; árvore Git reconstruída dos bytes
`b66d8d5cab26ea2f08e6aeb3e29d7d239c7af9ff`, equivalente à main indicada pelo coordenador
(`6a0e…`). Não modifica a origem, o freeze budget ou migrations de produto. Inclui
também a correção mínima de autorização do executor v1 pedida na revisão.

Briefing §§8–10 e 12–14 autorizam preservar histórico, isolamento e observação verificável.
Specs 072/RQ-7201–7205 e 078/RQ-7802–7804, AC-7804/7805/7809 e ADR 0050 já exigem
revisão concordante, falha fechada e preservação de claims. Este gate verifica esses
contratos operacionais; não introduz nova data ou aprovação. A Spec071/RQ-7101/7108
e AC-7129 foram detalhados antes da correção do executor.

## Correção do executor publicada apenas após gates

O executor marcava dispatch e chamava o transporte sem revalidar a autorização após
esse await. Se ela fosse revogada/expirasse durante a espera, havia uma chamada indevida
antes da recusa. A correção acrescenta somente `await permit(request, revision)` após
`dispatched=true`, conservando a conferência do sinal imediatamente antes do callback.
Negativa mantém uncertain/compromisso; não passa por cancel/refund nem autoriza retry.
As duas regressões de revogação/expiração falharam antes da correção e passaram depois,
com zero callbacks. `test:pilot:renewal:local` verifica essa fatia com sintéticos, sem SQL,
IA externa ou `.env`, cache/cobertura exclusivos e um worker. Gates globais e revisão
completa da candidata a integrar continuam pendentes.

A fixture pública `tests/fixtures/synthetic-window-renewal.sql` espelha apenas a lógica
compare-and-set da proposta privada: bloqueia a linha singleton e, somente sob revisão
anterior `a…a`, enabled, BRL e cap global existente de 100.000.000 microunidades, troca
a revisão por `b…b`. `c…c` é revisão errada. Não lê, copia ou publica os hashes/IDs dos
JSONs privados. Os demais hashes de integridade derivam exclusivamente de fixtures
públicas fictícias e fontes versionadas; nenhum manifesto operacional é importado.

## Guardas e protocolo preparado

Comando registrado, **não executar nesta preparação**:

```powershell
pnpm run test:pilot:renewal:postgres --confirm-synthetic-ci
```

O runner exige `CI=true`, `GITHUB_ACTIONS=true`, confirmação `synthetic-ci-only` e a
URL fixa do serviço pgvector efêmero do workflow em loopback. Não aceita conexão
operacional, arquivo `.env`, parâmetros de hash privados ou caminhos externos.
Cria banco-template próprio aleatório, marcador persistente e migrations somente
até 050. Cada cenário recebe clone novo desse template, sem usar ou truncar banco
preexistente. Os bancos desaparecem com o serviço efêmero do job. Não usa Docker local.

O conteúdo da fixture fica fora da descoberta de migrations. Não inclui/aplica 051/052,
não instala roles/memberships operacionais e não importa um gateway/provedor de IA.
Há somente pg/rotinas de migrations e serialização determinística de fixture pública.
Saída de erro é fixa e não inclui error/cause/stack, IDs, URLs ou valores dos JSONs.
O recibo exporta somente fases, hashes de fontes públicas, nomes de casos e contagens.

## Matriz de cenários a executar após autorização

| Cenário | Oráculo exigido |
|---|---|
| Estado anterior válido | Exatamente um UPDATE; snapshot completo das cinco relações fica idêntico exceto `policy.revision: a→b`. |
| Hash anterior errado `c…c` | Falha; snapshot anterior e contador de UPDATE permanecem idênticos/zero. |
| Disabled | Falha atômica; nenhum habilitar automático. |
| Moeda USD | Falha atômica; nenhuma conversão ou reetiquetagem. |
| Cap global diferente de 100m | Falha atômica; nenhum ajuste para o valor esperado. |
| Política ausente | Falha, sem criar política. |
| Erro injetado após UPDATE | Rollback de revisão e evento de auditoria; demais dados idênticos. |
| Confirmação sintética perdida após COMMIT | A primeira alteração fica confirmada no banco; repetir o CAS original falha e não aplica novamente, sem segundo UPDATE ou mudança do histórico. Não simula uma falha real de rede. |

Os snapshots incluem política inteira (todos os limites), recibos com cinco estados,
clock, agregados e chamadas reserved/dispatched/uncertain. Hash/estado/request/token hash,
custos, datas e resultados de recibo não podem ser reescritos pela renovação.
Auditoria é somente infraestrutura de teste no schema próprio `renewal_ci`.

## CI e autorização pendente

Workflow `synthetic-window-renewal.yml`: PostgreSQL pgvector 17 efêmero, `contents:read`,
checkout sem persistir credenciais e nenhum secret. PR para main só dispara para os
arquivos do gate/executor focado e head do próprio repositório; forks ficam negados. O evento
manual exige confirmação. Não há trigger push, conexão externa ou renovação operacional.

Publicar a candidata como PR poderá iniciar esse SQL efêmero. **Nenhum envio/PR/disparo
está autorizado nesta preparação.** O coordenador deve solicitar autorização específica
para publicar os arquivos e executar o gate em CI depois da revisão. Um resultado verde
provará o ensaio com fixtures públicas; continuará sem autorizar aplicar a proposta privada.

## Estado dos gates

SQL/runner/workflow não foram executados. Gates focados, typecheck, lint e formatação
foram registrados no manifesto/recibo; não substituem prova PostgreSQL, cobertura global
ou revisão independente do diff inteiro. A entrega ainda não está aprovada.

Provas locais reais: 55/55 testes em quatro arquivos, um worker, `envDir:false`; cobertura
do executor alterado S/B/F/L 98,43/95,16/100/99,13%. Duas regressões falharam antes e
passaram após a correção. Typecheck, compilação da API sem iniciar runtime, lint, formatação,
85 specs estruturais e scanner de segredos passaram. Logs em `.local/synthetic-window-renewal/`.
