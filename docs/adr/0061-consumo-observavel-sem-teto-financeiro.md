# ADR 0061 — Consumo observável em USD sem teto financeiro

**Status:** aceito para implementação e ensaios sintéticos locais; sem ativação real  
**Data:** 2026-12-03

## Contexto e alinhamento

O usuário retirou US$100 como teto do piloto real e pediu minimizar dólares por
tarefa útil preservando qualidade e acompanhamento (Spec 011/RQ-1108, AC-1115).
A decisão já está explícita; não se pede outro teto. Briefing §§6–10 e 12–14
autorizam memória, isolamento, uso econômico e observação de custo. Não há novo
provedor, modelo, preço, serviço, dependência ou tela nesta decisão.

O perfil sintético legado continua separado, com seus caps e validade. A ADR 0053
local, ainda não integrada, é registro histórico da proposta anterior de US$100;
não representa o orçamento vigente. A versão 2 histórica não será reutilizada
para expressar um modo sem teto.

## Decisão técnica

Preparar namespace estável `real-usd`, moeda USD e modo monetário explícito
`observe`. Não há teto numérico diário, por condomínio ou acumulado nesse perfil.
Ausência de cap não infere observe; configuração inválida/ausente nega. A política
nova tem versão própria, referência de aprovação, revisão, janela, contas e
limites técnicos de quantidade/concorrência. A composição real permanece inativa
até aprovação e prova próprias; a fatia atual é injetável com sintéticos.

Manter o namespace legado, seus resets/caps, moedas, recibos, funções e identidade
de operações. Novos recibos/chamadas USD ficam separados. Antes de claim, cercas
globais por `(scope_key, operation_id)` e `(condominium_id, request_hash)` arbitram
a identidade entre namespaces. Não incluir modo, moeda, revisão ou data no ID
lógico. Cercas contêm só metadados, não conteúdo, resultados ou tokens abertos,
e não têm cascade para domínio. Unknown/uncertain e recibos órfãos continuam
bloqueando reenvio. Restore não apaga cercas nem diminui compromissos.

Migration 052 será somente preparada: relações USD, cercas/backfill de identidades,
guardas de inserção legadas e contratos privados. Conflito/inconsistência nega,
sem corrigir/apagar histórico para passar. A migration não escolhe política,
não muda enabled/caps/moedas/revisões/datas e não é executada nesta preparação.

Nos dois ledgers, observe retira somente a imposição por soma monetária. Reserva,
claim único, scope, autorização, quotas, concorrência, persistência, revogação,
validade e finalização conservam seus contratos. O ledger operacional é a despesa
autoritativa; o espelho de chamadas não conta como outra despesa.

`maximumCostMicrounits` é compromisso/estimativa superior revisada por tarefa.
Quando usado em `actualCostMicrounits`, continua custo contabilizado conservador,
nunca fatura observada. Tokens reais também não equivalem automaticamente a dólar
cobrado. Observação distingue esses valores e moeda/estado/operação; ausência de
fatura não é zero. Não selecionar preços/modelos novos nesta implementação.

## Alternativas e limites

Um ledger USD em ambiente real separado continua possível, mas não dispensa levar
cercas/recibos pertinentes ao migrar identidades. Namespace append-only no
PostgreSQL existente é suficiente para preparar o contrato sem mudar o destino.
Uma flag, um teto enorme/zero/Infinity, reetiquetar BRL como USD ou chamar provedor
fora do runner seriam incompatíveis com a decisão e foram recusados.

Rollback pausa o perfil novo e corrige para frente; não remove cercas/recibos
para acomodar binário antigo. Defaults/startup sintéticos versão 1 permanecem.
SQL guardado/CI/revisão e configuração real aprovada antecedem qualquer rollout.
Nada nesta ADR renova manifesto vencido, aprova documentos reais ou dispara IA.

## Capacidade técnica da fatia injetável

O núcleo hospedado conserva o limite herdado de 10 mil registros/dias carregados
e a representação inteira segura dos agregados. O máximo por operação é limitado
a 10^12 microunidades, como no contrato legado. Esses limites técnicos falham
fechado; não são tetos financeiros da coorte nem retenção infinita. Se atingidos,
a continuidade exige evolução revisada de armazenamento/representação, preservando
recibos e cercas; nunca expurgo, reset, câmbio ou namespace novo para contorná-los.

Admissão PostgreSQL preparada compara todos os campos do manifesto com a política
persistida, retornando somente booleano. Reserva/dispatch e replay revalidam
autorização e política corrente; após um await de claim/dispatch há nova validação
antes do provedor. Revogação nessa janela mantém unknown/uncertain comprometido.
Restore exige todos os agregados anteriores por período/moeda sem redução.

## Ensaio conjunto preparado com a 051

Reutilizar o runner sintético já guardado, com modo conjunto explícito, em vez de duplicar
seus cenários de consumo. O modo adicional exige confirmações próprias, PostgreSQL 17 e
CREATE de banco dedicado novo; destino existente faz falhar, sem reutilização ou expurgo.
Aplica 001–050,051 prepared e seus casos,052 prepared e os casos de consumo, repetindo os casos
da051 após 052. O banco fixo do ensaio documental permite reusar sua guarda SQL existente;
o serviço CI é efêmero e não contém outros bancos de produto. Execução local/CI continua
sujeita à autorização específica; preparar esse modo não modifica a política nem o startup.
