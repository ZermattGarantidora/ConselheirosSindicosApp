# Revisão humana da rodada interna

**Responsável indicado:** o usuário, em 30/11/2026  
**Estado:** 100 fichas preparadas; revisão humana pendente

O inventário canônico da Spec 031 tem 100 cenários distintos: 50 determinísticos e 50
semânticos. Abrange balancetes, tabelas, OCR, atas, normas, contratos, versões, citações,
isolamento e instruções maliciosas. Nenhum documento real foi usado.

O pacote desta rodada fica em `.local/pilot-completion/2026-11-30/quality-review.md` e
`quality-review.json`, gerados dos casos/fixtures existentes. Inclui tarefa, entrada, fontes,
resultado esperado, gravidade, critérios de julgamento e campos humanos vazios. Os hashes
e o resultado técnico estão em `quality-summary.json` no mesmo diretório.

## O que já foi aferido

| Grupo | Resultado | Limite |
|---|---|---|
| 50 determinísticos | Asserções integradas passaram. | Não comprova linguagem/qualidade probabilística do modelo autorizado. |
| 50 semânticos | Contrato com gateway sintético local passou. | Não são respostas reais de modelo. A conversa OpenAI já foi publicada e teve uma jornada sintética pontual verificada; isso não executa nem aprova estes 50 casos ou sua revisão humana. |
| Revisão humana | Zero fichas aprovadas registradas. | A indicação do responsável não preenche os campos. |

## Preenchimento

1. Conferir se tarefa, fontes e resultado esperado representam a rotina pretendida.
2. Capturar a resposta do caminho autorizado, vinculando modelo, configuração, caso e hash.
   Resultado esperado ou resposta local simulada não substituem uma resposta observada.
3. Conferir documento, versão, página e trecho de cada afirmação; ausência, conflito e risco
   devem produzir limite ou encaminhamento adequado.
4. Registrar aprovar/reprovar/insuficiente, justificativa, fonte conferida, revisor, qualificação
   e data. Casos contábeis/jurídicos exigem competência adequada; se não houver, ficam pendentes.
5. Achado P0 interrompe a liberação; corrigir com regressão sintética e repetir os gates afetados.

A configuração atual reserva R$5 por pergunta. Cem perguntas equivaleriam a R$500 de
compromisso conservador; mesmo somente os 50 semânticos equivaleriam a R$250. Nenhuma dessas
baterias foi disparada sob o teto global de R$100/dia. A reserva não foi reduzida, não foi
adotado lote diário e a validade não foi prorrogada. Uma execução no modelo precisa de plano
de consumo/configuração revisado dentro do teto, sem resetar recibos.

Este pacote organiza a revisão e conserva as pendências. Não declara baseline de produto,
aprovação especializada nem liberação do piloto.
