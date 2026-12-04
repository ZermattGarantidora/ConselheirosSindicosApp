# Consumo observável sobre main/PR39 - preparação local

**Estado:** candidata local para revisão independente; sem publicação, SQL, CI, conexão
operacional ou política real positiva. Não conclui a entrega publicada do piloto.

## Base e composição

Base efetiva main `a0d2ab44dce0bf491c69f878f965b18f5e597609`, árvore
`21db5294c292e7dca20aa315c1932caae78fad9d`, 1.504 fontes verificadas por bytes/hashes.
A nova cópia `acessos/budget-main39-candidate` conserva PR38 e PR39, incluindo a
revalidação após dispatch do executor v1, seus testes/AC-7129, gate sintético de renovação
e comandos/contratos de backup. Nenhuma fonte antiga foi recopiada integralmente sobre ela.

Aplicados somente os 25 deltas do consumo congelado `97142c82…`, com base comum PR37
`dd33b023…`. `git merge-file -p` reproduziu quatro conflitos: AGENTS, README, package e
traceability. Cada região foi conciliada mantendo os dois conteúdos, sem escolher um
arquivo inteiro. Os módulos de consumo e SQL052 permanecem idênticos ao freeze anterior.
Nenhum core, API ou cliente de outra frente foi alterado.

A contagem/hashes finais e a conferência dos originais ficam fora das fontes em
`acessos/budget-main39-base.json`, `budget-main39-three-way.json` e
`budget-main39-manifest.json`. A candidata antiga `budget-candidate` continua preservada.

## Gate 052 preparado

Antes de ajustar o workflow, Spec072/RQ-7211 e AC-7223 passaram a delimitar PR interna
filtrada para main, head do próprio repositório ou disparo manual confirmado. O workflow
usa pgvector/PostgreSQL17 efêmero, `contents:read`, checkout sem persistir credenciais,
sem secrets, banco externo ou trigger push. Publicar os caminhos pode disparar SQL de CI:
requer autorização específica depois da revisão. Não houve envio ou disparo nesta tarefa.

O comando documentado usa somente a flag que o runner espera:

```powershell
pnpm run test:pilot:budget:observe:postgres --confirm-synthetic-local
```

O runner **não foi executado**. Mantém suas guardas de confirmação/loopback/banco novo e
somente copia 052 de `prepared/` no ensaio específico. A migration segue fora da descoberta
normal e não insere política positiva. SHA-256 preservado:
`915acd3ef23c466d5618132957ea9bad553a7aaa7562bdec173d113a62d0c1ce`.

Esta fatia não inclui a 051 de Documentos/API. Um ensaio isolado de 052 não comprova sua
composição com 051; a ordem futura é **001–050→051→052**, com revisão, autorização e
recibos próprios. O destino informado pelo coordenador é PostgreSQL17.12; o serviço de CI
preparado acompanha a major17, sem afirmar uma prova da minor exata ou do destino real.

## Provas locais executadas

Somente binários locais absolutos e saídas exclusivas da nova cópia; sem pnpm/Corepack,
instalação, `.env`, Docker, provedor ou banco. Os focados usam um worker e `envDir:false`.

| Gate | Resultado |
|---|---|
| `vitest run --config tests/vitest.observed-consumption.config.ts` | 232/232 em10 arquivos. Cobertura S/B/F/L dos sete módulos de consumo: 92,21/87,38/94,69/94,80%. Inclui as duas regressões v1 já incorporadas pela PR39. |
| `vitest run --config tests/vitest.synthetic-renewal.config.ts` | 55/55 em4 arquivos. Cobertura do executor v1 preservado: 98,43/95,16/100/99,13%. Nenhum SQL do gate de renovação foi chamado. |
| `tsc --noEmit` | Passou. |
| ESLint nos módulos/testes/config/roteiro de consumo | Passou. |
| Prettier em package/workflow alterados | Passou. |
| Gate estrutural de specs | 85 specs passaram; revisão semântica continua separada. |

Logs em `.local/budget-main39-gates/`. Esses resultados não substituem cobertura global,
E2E, CI ou revisão completa no commit a integrar. Gates globais ficaram reservados à frente
Documentos, conforme coordenação. Nenhum teste foi enfraquecido, omitido ou teve timeout aumentado.

## Limites e continuação

A política de consumo real permanece inativa; no perfil real ainda não há teto financeiro
definido, conforme decisão já registrada. Não foi escolhido modelo/preço, teto novo ou moeda
de conversão. Compromissos/custos conservadores continuam distintos de fatura observada.
Não houve ligação positiva de startup, alteração de políticas/recibos, renovação ou IA.

Pendente: revisão independente deste delta completo, integração coordenada com Documentos,
gates globais/E2E e provas SQL/isolamento/recuperação explicitamente autorizadas. A autorização
anterior da PR39 não autoriza publicar esta candidata, aplicar 052 ou ativar consumo real.
