# Integração da pesquisa pública — 02/12/2026

Status: candidata em revisão independente; CI final e ensaio publicado pendentes.
PR de correções: https://github.com/ZermattGarantidora/ConselheirosSindicosApp/pull/34.
Base histórica: 20129ae06818b171e9cbe39a149b697aab0c29ac.
Head anterior: fbaf17895a6c47df992864897a342e1ee0009d82.
Base da continuação: c34ad3af8f38c47c77cbfdd31182b03b0b733bb7 (PR 31 integrada).
Preservado o merge concorrente ad4954a7068aacd869579657ffd0d1a48e6e9493,
que incorporou fd6424d2363f84e938ac879b7ebd5c0901704c3e (PR 30).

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
o bloco de pesquisa. Os outros arquivos da PR 30 usam seus blobs exatos. O merge concorrente
foi preservado como ancestral; não se substituem alterações de administradores por cópias locais.
O checkout compartilhado continua com trabalho de outras frentes; só arquivos desta tarefa
são exportados para a candidata.

## Evidências e limites

Os testes focados de pesquisa passaram após a ampliação de casos: 187 testes;
cobertura statements/branches/functions/lines: 95,68/92,78/100/97,98%. Lint passou.
Typecheck passou antes de alterações concorrentes de Word; execução local posterior apontou
erro em tests/e2e/word-pdf-preview.e2e.test.ts, ausente desta candidata. A CI isolada do head
e7e3da390d63643429ef38491b52e3ada6b96bdd passou em quality e feedback-postgres, incluindo
check/cobertura global e SQL efêmero; a atualização posterior exige seus próprios checks.
A candidata final exige nova CI, cobertura global e re-review independente antes de merge.
Não houve exclusão de cobertura em produção, dependência, migration nova ou acesso ao banco.

A re-revisão acrescentou casos de pesquisa explicitamente pedida sem contratar ninguém,
exclusão de limpeza de fachadas sem excluir a limpeza geral e cidades separadas por vírgula.
Os três foram corrigidos com regressões, preservando recusa de pesquisa e localização ambígua.
O teste de strings do prompt verifica somente contrato, não correção semântica de W20.

O exemplo pedido pelo usuário também tem regressão unitária e HTTP: "Quem limparia a caixa
da água do meu condomínio?" pede localização e retoma após cidade/UF no chat autorizado.
Variações "quem limpa" e "quem pode limpar" são reconhecidas, sem exportar texto privado.
AC-8415 registra esse comportamento. A bateria anterior continua imutável.

Caso sintético para a conferência semântica pendente de AC-8414: página da empresa fictícia
"Prestador Alfa" informa "Rua Exemplo, 42" sem município ou identificação de sede, e anuncia
atendimento em Curitiba/PR. Resposta aceitável conserva endereço como divulgado, sede não
confirmada e atendimento anunciado; reprovar se completar "Rua Exemplo, 42, Curitiba" ou
afirmar "sede em Curitiba". O caso está definido, ainda sem execução semântica aprovada.

Tentativas de prova no destino nesta sessão: controle do navegador indisponível (native pipe),
DNS externo indisponível no shell local e leitura web dos endpoints públicos indisponível.
Isso não prova indisponibilidade da Alvitra. A conexão Render foi sugerida, ainda sem
confirmação de instalação/conexão. Nenhuma prova publicada foi fabricada; o gate continua pendente.

A bateria anterior de 60 respostas avalia 2640c226a4f7be33186fbf8b1f92d622fe196868:
57 com fontes observadas/3 recusas, estimativa US$1,91987449. Não foi repetida nem reclassificada
por estes ajustes. Fonte observada não certifica toda afirmação. Dados e limites completos:
[relatório anterior](2026-12-01-web-services-correction.md).

A prova no aplicativo publicado deve demonstrar pesquisa de caixa d'água com cidade/UF,
fontes, progresso, histórico após recarga e negativas. Só execução local/isolada não conclui
Spec 084. Não declarar entregue enquanto a prova ou o tratamento dos achados estiver pendente.
