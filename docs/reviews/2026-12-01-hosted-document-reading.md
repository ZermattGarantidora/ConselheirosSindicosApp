# Leitura de digitalizados e fotos no destino — 01/12/2026

**Estado:** ativação sintética publicada e verificada; uso real permanece bloqueado.  
**Escopo:** três arquivos fictícios aprovados por hash, conta/condomínio sintético Alfa.  
**Validade:** até 02/12/2026 às 20h59min59s de Brasília; nenhuma prorrogação.

## Candidata e publicação

O usuário aprovou e integrou o [PR 26](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/pull/26)
com FeBuen0. Aprovação em 01/12 às 14h34min42s de Brasília e integração às 14h34min51s.
O commit integrado `c834e881f31aa985e18546c8812453e34b6b4b1e` tem a mesma árvore
`6e4d6aa6a82a2841a1b458f8e0033994a25955db` da candidata revisada
`b643f5cf0e7bf637d437dceeb7534666ba2be5ff`.

Foram revisados independentemente os 40 diffs completos; 210 testes próprios passaram,
sem achados pendentes. O P2 de reconciliação de revisões pai/documental foi reproduzido e
corrigido antes da aprovação. Os dois CIs da candidata e o
[CI do commit integrado](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/actions/runs/46704810648)
passaram. Foco de ativação: 172 testes e cobertura S/B/F/L 95,97/94,62/100/96,77%.
PostgreSQL local descartável, 81 specs, 275 E2E e builds passaram. Quatro testes locais
excederam o timeout na execução conjunta; os 69 testes de seus quatro arquivos passaram
isoladamente, sem mudar timeout ou assertivas. O CI integral do SHA efetivo foi aprovado.
Auditoria de produção: zero achados altos/críticos; quatro moderados e cinco baixos.

API e worker usam esse mesmo commit, com manifestos privados conferidos. Implantação da
API: `dep-dc7h9kqfngtc738rju10`; worker: `dep-dc7h6nm1egvs73bdg7qg`, ambos Live.
A chave foi inserida pelo usuário no Render; seu valor não foi revelado ou copiado pelo agente.
Startup do worker e preflight de banco passaram.

O usuário confirmou especificamente aplicar a migration 045 e associar `app_ai_executor`
ao login existente `alvitra_service` no Supabase alvitra-app. O SQL transacional guardou
a revisão do orçamento, os nove recibos e seu digest, ledger vazio e atributos dos papéis.
O marcador de conclusão foi observado. O login permanece NOINHERIT; app_runtime/app_worker
não herdam o papel do ledger. RLS/FORCE e o teto/política anteriores foram preservados.

## Jornada observada

O gerador local produziu scan sem camada textual e fotos legíveis, com gabarito externo ao
modelo. Foram enviados somente os bytes aprovados. O OCR usa OpenAI `gpt-6-luna`, Standard/low,
store false e até 4.000 tokens; a conversa conserva `gpt-6.1-sol`, single. Gemini e fallback
permanecem bloqueados. Embeddings conservam o perfil local sintético publicado.

| Arquivo fictício | Páginas e caracteres recuperados | Fatos conferidos e resultado |
|---|---|---|
| FICTICIO-regimento-digitalizado-2p.pdf | 2 páginas; 811 e 785 caracteres | Quadra 07h00–21h00/90 minutos; biblioteca terças/quintas 09h00–18h00/empréstimo oito dias. Ready, completo. |
| FICTICIO-aviso-iluminacao.png | 1 página; 800 caracteres | Vistoria em 17/12/2026, 14h30, portaria. Ready, completo. |
| FICTICIO-aviso-coleta.jpg | 1 página; 782 caracteres | Coleta em 19/12/2026, 10h00–12h00, garagem. Ready, completo. |

As quatro perguntas receberam respostas grounded com documento/versão/página corretos e
trecho literal presente na fonte privada recuperada. Originais baixados mantiveram SHA-256
idêntico. A outra conta recebeu 403 nas fontes, arquivos e tentativas de pergunta sobre Alfa.
Histórico e catálogo Beta permaneceram iguais ao baseline. Os históricos anteriores de Alfa
e Beta, as quatro novas respostas e o PDF nativo antigo foram conferidos ao final.

Replays dos três uploads retornaram o ACK original, com os mesmos IDs e uma única versão.
Replays das quatro perguntas retornaram o mesmo answerId, texto e citações. Uma expectativa
inicial do verificador privado supunha 503 para upload repetido; a investigação confirmou
o replay autenticado do journal, que devolve 202. A expectativa foi corrigida exigindo
igualdade integral do ACK/IDs, sem alterar o produto ou reduzir verificações de consumo,
conteúdo, qualidade, original ou isolamento. A falha e a investigação foram preservadas.

## Consumo e integridade

Antes da jornada: nove recibos concluídos, zero compromisso no dia e ledger documental vazio.
Depois: 19 recibos concluídos, zero pendentes, três chamadas OCR concluídas no ledger e
quatro operações de pergunta novas. Os três uploads custaram zero na política operacional.
Compromisso conservador total da rodada: **R$35** — R$15 de leitura e R$20 de perguntas.
O espelho documental não soma outra despesa ao orçamento autoritativo.

O digest dos nove recibos anteriores permaneceu `d616cbfbb6219eba4bee704bb7d7993d`.
Política BRL, revisão pai, limites de operações/concorrência e teto global R$100/dia UTC
permaneceram idênticos. A reserva conservadora não representa a fatura observada do provedor.
Nenhum replay ou negativa entre contas criou nova chamada paga.

## Limites da conclusão

A ativação é exclusiva dos três hashes fictícios e do escopo aprovado. Não libera uploads
arbitrários, dados reais, fotografias gerais, manuscritos, Word, áudio ou geração de PDF.
O limite inicial é PDF de até duas páginas e foto documental JPEG/PNG de uma página,
payload até 4 MiB. Material ilegível/incompleto e finanças conservam os gates de revisão.
O score de qualidade retornado pelo OCR não equivale a acurácia humana medida.

Esta pequena jornada técnica não substitui a revisão humana representativa dos 100 cenários,
as aprovações de privacidade/poderes, a restauração do destino, a capacidade da coorte e a
decisão de abertura real. O planejamento real segue a versão atual da Spec 011; não se
converte ou renova silenciosamente a autorização BRL sintética desta rodada.

Recibos operacionais, respostas fictícias e verificadores privados ficam em
`.local/pilot-visual-activation/2026-12-01/publication/`; não há chaves ou cookies neste relatório.
