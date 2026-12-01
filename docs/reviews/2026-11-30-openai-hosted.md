# Publicação sintética com OpenAI — 30/11/2026

**Estado:** API e worker publicados; conversa OpenAI verificada no destino  
**Escopo:** duas contas sintéticas autorizadas, somente equipe interna  
**Teto:** R$100/dia global, virada em UTC  
**Validade:** até 02/12/2026 às 20h59min59s de Brasília, sem prorrogação

## Revisão e integração

O usuário reafirmou a retirada da Gemini e autorizou conferir a chave salva no Render e
prosseguir com a publicação. A decisão está no briefing §12, ADR 0023 e Spec 080. A candidata
`8952de3d4b4ca538b307df6438a888a0faba0511` teve os 55 diffs completos revisados por outro agente,
nenhum achado pendente e 135 regressões independentes aprovadas. O
[CI da candidata](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/actions/runs/46488193836)
passou com 3.125 unitários, 275 E2E e cobertura statements/branches/functions/lines de
85,82/82,28/91,08/87,66%. Os focos de leitura/BRL e persistência passaram com 125 e 76 testes.

FeBuen0 registrou aprovação formal no PR 25 às 16h18min39s de Brasília. A integração ocorreu
às 16h18min47s em `c055ec90b53cb75b16cf3990eb1ad13df1aa955f`. Sua árvore
`483edd0746a6b62e59edb801816dfadfb801b14a` é idêntica à candidata revisada. O
[CI do commit integrado](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/actions/runs/46493829840)
também passou antes de iniciar a implantação.

## Configuração e implantação

A presença de `OPENAI_API_KEY` foi conferida no Render sem ler ou revelar seu valor. A
configuração salva usa OpenAI habilitada, Gemini desabilitada, modelo `gpt-6.1-sol`, esforço
low do gateway existente e roteamento `single`. Não houve troca do prompt ou fallback Gemini.

API e worker foram implantados manualmente no mesmo commit integrado:

| Serviço | Implantação observada | Resultado |
|---|---|---|
| Web `alvitra-demo-sintetica` | `dep-dc6sqd8u01pc73ej3o0g` | Deploy succeeded / Live |
| Worker `alvitra-pilot-documents` | `dep-dc6sqqff3r2c73a0hkbg` | Deploy succeeded / Live; preflight do banco e `worker_started` observados |

`https://alvitra.app/health` informou provedor OpenAI, autenticação real e histórico durável.
Antes e depois da implantação, as duas sessões existentes continuaram válidas; o histórico
literal das duas contas e o hash do PDF sintético permaneceram iguais. O acesso cruzado ao
histórico foi negado. Essas conferências não chamaram IA.

## Orçamento e recibos

Uma leitura do Supabase efetivo `alvitra-app` confirmou a política pausada anterior, moeda
BRL, teto global e por escopo de 100 milhões de microunidades, oito recibos completos e zero
pendentes. O compromisso conservador histórico era R$35. Limites de quantidade e concorrência
permaneceram em 1.000 operações/dia, uma por escopo e duas globais simultâneas.

Depois de confirmar a implantação e o health OpenAI, uma transação guardada alterou somente
`enabled` e `revision` da política. Exigiu o estado anterior exato e comparou o digest de todos
os oito recibos antes/depois. A revisão ativa passou a
`c7b38bfbcdfea3233cc550b01a853a57f398e4c685170b4dfa0fe69d463c4771`, derivada pelo parser real
do manifesto OpenAI, e `persistent_execution_is_current` retornou verdadeiro.

Não houve alteração de limites, exclusão/conversão de recibos, novos usuários, grants, schema
ou migration remota. A migration 045 continua sem aplicação remota; o transporte documental
hospedado que depende dela permanece negado.

## Jornada sintética após ativação

Uma nova pergunta lógica consultou o horário do salão no regimento fictício já autorizado.
A resposta foi grounded, apresentou o intervalo 08h–22h e trouxe uma citação. Documento,
versão, página 1 e trecho literal foram conferidos no PDF autorizado. Repetir a mesma chave
recuperou o mesmo identificador, texto e citação. A outra conta não acessou a fonte nem
executou pergunta no condomínio alheio; seu histórico permaneceu intacto. A nova resposta
ficou no histórico da conta correta.

A conferência final no Supabase mostrou nove recibos completos: oito anteriores preservados
e um sob a revisão OpenAI. Nenhum pendente ou incerto. O compromisso conservador do dia UTC
foi R$5 e o histórico acumulado passou a R$40. Esses valores são reservas do controle interno,
não a fatura medida da OpenAI. A operação lógica não mede o número individual de transportes
ao provedor; não houve nova operação de consumo para o replay.

Evidências agregadas e estados privados estão em
`.local/pilot-provider-retirement/2026-11-30/`: `state.json`, `publication-plan.json`,
`hosted-openai-before-result.json`, `hosted-openai-after-result.json` e
`hosted-openai-question-result.json`. Credenciais, cookies e conteúdo completo não são
publicados neste relatório.

## Limites que permanecem

Esta publicação conclui a substituição operacional da conversa por OpenAI. O piloto continua
interno e exclusivamente sintético, com a validade acima. Digitalizados/fotos, áudio, autoria
e síntese hospedada não foram ativados. Ainda faltam prova de backup/restore do Supabase
efetivo, revisão humana representativa das respostas, decisões sobre dados reais e ensaio
geral de dispositivos/rede/suporte. Uma jornada não aprova esses gates nem renova a autorização.
