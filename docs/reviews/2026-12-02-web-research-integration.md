# Integração da pesquisa pública — 02/12/2026

Status: candidata em revisão independente; CI final e ensaio publicado pendentes.
PR: https://github.com/ZermattGarantidora/ConselheirosSindicosApp/pull/31.
Base histórica: 20129ae06818b171e9cbe39a149b697aab0c29ac.
Head anterior: fbaf17895a6c47df992864897a342e1ee0009d82.
Main incorporada: fd6424d2363f84e938ac879b7ebd5c0901704c3e (PR 30).

## Autorização e revisão

Em 02/12 o usuário autorizou revisões por segundo agente de forma permanente no P1,
sem nova confirmação a cada revisão. A autorização de envio ao GitHub público também
permanece vigente. Não autoriza compartilhar dados privados nem executar migrations reais.
O revisor independente /root/review_pr31 leu os 25 caminhos do diff anterior e código ao
redor; não identificou P0/P1. A nova candidata exige revisão exata após os ajustes abaixo.

## Ajustes após a revisão

| Achado | Prioridade | Correção e regressão |
|---|---|---|
| Negação de indicação não respeitada | P2 | Reconhece negação explícita de indicação/recomendação e serviço excluído; mantém pesquisa com 'sem preferência', 'sem pressa' ou 'não invente preços'. |
| Perda de limpeza independente | P2 | Remove apenas menções especializadas antes de conferir limpeza genérica; áreas comuns + piscinas/fachadas conservam os dois serviços. |
| Município composto confundido com prefixo | P2 | Regex única com alternativas por comprimento e mapa IBGE por nome/UF. Homônimos e duas cidades continuam exigindo esclarecimento. Testa pedido direto e retomada autorizada via HTTP para São José dos Pinhais/Rio Branco do Sul. |
| Pergunta documental desviada à web | P2 | Ata, regimento, convenção e balancete bloqueiam descoberta indevida e fallback oficial indevido para serviços. E2E confirma retrieval e ausência de web. |
| Sede inferida de área atendida (W20/Luna) | P2 | public-web-v3 pede endereço divulgado e sede só quando a fonte a identifica; nunca completa município pelo atendimento. Contrato do prompt testado; verificação real focal permanece necessária. |
| Instrução global ainda limitava três fontes | P3 | Até doze fontes e até três empresas, coerentes com validação. Nenhum limite técnico ampliado nesta revisão. |

A primeira solução para municípios varria milhares de regex por pergunta e excedeu o timeout
local em casos novos. Foi substituída por regex única, sem aumentar timeout ou enfraquecer
assertivas. Um teste revelou fallback oficial indevido ao mencionar convenção e jardinagem;
a causa foi corrigida, preservando o teste e os temas oficiais gerais.

## Conflito com a main

A única sobreposição com as mudanças da PR 30 é docs/quality/traceability.md: dois blocos
acrescentados depois da mesma base. A composição conserva integralmente o texto da main e
o bloco de pesquisa. Os outros arquivos da PR 30 usam seus blobs exatos. O merge de ramo
preserva os dois pais; não substitui alterações de administradores por cópias locais.
O checkout compartilhado continua com trabalho de outras frentes; só arquivos desta tarefa
são exportados para a candidata.

## Evidências e limites

Os testes focados de pesquisa passaram após a ampliação de casos: 178 testes;
cobertura statements/branches/functions/lines: 95,63/92,75/100/97,96%. Typecheck e lint passaram.
A candidata final exige nova CI, cobertura global e re-review independente antes de merge.
Não houve exclusão de cobertura em produção, dependência, migration nova ou acesso ao banco.

A bateria anterior de 60 respostas avalia 2640c226a4f7be33186fbf8b1f92d622fe196868:
57 com fontes observadas/3 recusas, estimativa US$1,91987449. Não foi repetida nem reclassificada
por estes ajustes. Fonte observada não certifica toda afirmação. Dados e limites completos:
[relatório anterior](2026-12-01-web-services-correction.md).

A prova no aplicativo publicado deve demonstrar pesquisa de caixa d'água com cidade/UF,
fontes, progresso, histórico após recarga e negativas. Só execução local/isolada não conclui
Spec 084. Não declarar entregue enquanto a prova ou o tratamento dos achados estiver pendente.
