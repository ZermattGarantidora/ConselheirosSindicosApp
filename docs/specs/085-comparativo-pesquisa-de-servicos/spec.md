# Spec 085 — Bateria de pesquisa de serviços nas três configurações

**Status:** baseline e segunda rodada executadas; conferência semântica parcial e revisão independente pendentes  
**Responsável:** engenharia da Alvitra  
**Atualizado em:** 2026-12-01

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Mede se pedidos de serviços recebem pesquisa pública útil. |
| Público | §3 | Simula perguntas usuais de síndicos, sem dados de clientes. |
| Proposta de valor | §§5 e 6 | Exercita perguntas e respostas pelo mesmo contrato do chat. |
| Prioridades do MVP | §7, Blocos 2 e 6 | Avalia a pesquisa já autorizada, sem adicionar módulo ou fornecedor. |
| Segurança e confiança | §§8–10 | Usa somente serviços e municípios públicos, identidades sintéticas e processo isolado. |
| Validação e métricas | §§12–14 | Compara ferramenta observada, modelo efetivo, fontes, latência e consumo. |

### Limites respeitados

O usuário pediu explicitamente 60 respostas totais: as mesmas 20 perguntas em Luna, Sol e
híbrido. Não são 180 respostas. Não muda o aplicativo para fazer a bateria passar. Limpeza
geral, jardinagem e outros temas fora do planejador atual devem aparecer como lacunas.
Não contata empresas, não pede orçamento, não altera banco, não cria serviço nem publica
o branch. Só pesquisa pública foi autorizada. Reutiliza OpenAI, configurações e chave existentes.

Gate competitivo: mede utilidade no chat e o custo por tarefa, conserva evidência privada
separada e produz casos reproduzíveis de regressão; não cria marketplace ou dependência nova.

### Divergências da visão

Nenhuma. A avaliação não antecipa funcionalidade e não simula aprovação do piloto publicado.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Obter 60 respostas reais e rastreáveis, com 20 consultas iguais em cada configuração.

## 2. Promessa testada

> A Alvitra pesquisa empresas de serviços em um município e responde com fontes verificáveis.

## 3. Usuário primário

Síndico procurando serviços de limpeza, jardinagem e manutenção para condomínios.

## 4. Escopo

20 perguntas públicas; condições Luna fixa, Sol fixa e roteamento híbrido do código atual.
Entram limpeza de caixas d’água, limpeza geral e especializada, jardinagem e manutenção.
Cada caso tem chat sintético novo, sem documentos. A pesquisa mantém seu planejador original.

## 5. Fora do escopo

Consertar o roteamento ou expandir serviços durante a baseline, usar documentos reais,
alterar credenciais/limites, publicar, contatar prestadores ou atestar licenças/qualidade.

## 6. Pré-condições

Specs 065/084, ADRs 0039/0055 e roteamento luna-sol-v1. Execução real exige autorização
expressa --execute --confirm-public-web e chave configurada, sem expor seu conteúdo.
No Render, processo filho e temporário próprios reutilizam os módulos da base implantada
5c8898f718921a37017d3eab7af32a10ae78e7b1. A árvore desse merge do PR 27 é idêntica à candidata
6f2a4e9ce253175a56b7d15a2d81135d5df75547; a implantação foi observada durante a preparação.
Não altera o serviço nem mistura módulos de bases diferentes.

## 7. Requisitos funcionais

### RQ-8501 — População e condições

Exatamente 20 casos únicos repetidos nas três condições, 60 respostas lógicas no máximo.
Registrar modelo/esforço efetivamente solicitados. Híbrido é roteamento, não modelo terceiro;
a busca atual usa Sol fixo nesse modo. Não apresentar três rótulos como três modelos distintos.

### RQ-8502 — Execução real e falhas

Sem --execute, gerar somente plano, com zero chamadas. Sem chave, falhar explicitamente.
Execução usa API/injeção HTTP, gateways, validação e memória sintética, sem listener nem banco.
Sem retry de transporte; tentativas de validação existentes são contadas. Erro de autorização
ou quota encerra a bateria e conserva resultados parciais, sem fabricar respostas faltantes.

### RQ-8503 — Evidência, consumo e checkpoint

Cada resultado guarda pergunta, condição, resposta, fontes, sinal de progresso, modelos,
uso observado, pesquisa observada e tempo. Web só conta quando há web_search_call real;
links só contam quando correspondem a fontes retornadas pela ferramenta. Isso não aprova
semanticamente cada afirmação: adequação do serviço e área atendida exigem conferência própria.
Uso/custo desconhecido permanece desconhecido. Salvar após cada célula, sem segredos,
headers ou dados privados; gerar resumo por condição e categoria.

## 8. Contratos

Entrada pública fixa, mínimo contexto sintético; saída JSON com resultados e resumo, mais
relatório legível. Sem mocks nos resultados reais; testes do runner ficam separados.

## 9. Requisitos não funcionais

Máximo de três consultas simultâneas, uma por condição. Até 180 s por gateway de pesquisa.
Não carregar credenciais de banco nem acessar tabelas, storage ou acervo do serviço.

## 10. Critérios de sucesso

60 respostas reais registradas ou interrupção técnica explícita com número real executado;
zero falsa atribuição de pesquisa/modelo/fonte e zero segredo em resultados. Falhas funcionais
devem ser informadas e não confundidas com aprovação por o runner terminar.

## 11. Questões em aberto

Sem decisão de modelo nem aprovação de qualidade antes dos resultados e revisão das fontes.

## Continuação autorizada após a baseline

O usuário autorizou em 01/12 implementar o plano de melhoria e repetir as mesmas 60 consultas.
A restrição de não alterar o produto durante a baseline continua aplicada à primeira rodada;
as correções pertencem à Spec 084/RQ-8406–8407 e precedem a nova candidata fixa.
O runner exige --expected-revision=<commit completo>, confere o HEAD do checkout avaliado,
registra separadamente a revisão do servidor hospedeiro e conserva a referência da baseline.
Isso permite avaliar uma candidata em checkout temporário compilado, sem implantá-la nem
alterar o serviço publicado. Nenhuma chamada sem esses
argumentos é execução real. Diagnóstico e nova bateria devem ser identificados separadamente.

Baseline de 01/12: 60 chamadas/60 resultados; Luna 0 com fontes, 16 sem web, 4 falhas;
Sol 3 com fontes, 16 sem web, 1 falha; híbrido 3 com fontes, 14 sem web, 3 falhas.
Falhas: quatro web_source_limit (Luna W01–W04), duas web_source_not_observed (Sol/híbrido W01)
e duas provider_incomplete (híbrido W15/W20). Estimativa total registrada US$0,430165385.
Esses números são técnicos; a qualidade semântica das seis respostas não foi aprovada.

## Resultado da segunda rodada

Código avaliado `2640c226a4f7be33186fbf8b1f92d622fe196868`, em checkout limpo e
processo isolado no Render: 60 chamadas/60 respostas, todas com ferramenta web observada.
Luna 20/20 com fontes, Sol 18/20 e duas falhas, híbrido 19/20 e uma falha.
Estimativa total US$1,91987449, sem custo desconhecido nos recibos. As três falhas foram
`web_source_not_observed` (Sol W04/W06 e híbrido W06), preservadas sem afrouxar validação.
O híbrido usa Sol na pesquisa; não representa um terceiro modelo.

Conferência autoral leu as 60 saídas e reabriu fontes por amostragem. Identificou afirmação
de sede sem apoio suficiente em W20/Luna; não é aprovação semântica das 57 respostas.
Resultados integrais e limites em `docs/reviews/2026-12-01-web-services-correction.md`
e `reports/web-services/2026-12-01-correction-1.json`. A execução não implantou a candidata;
revisão independente, correção/verificação do achado e ensaio publicado continuam pendentes.

## Gate para mudar o status

Dataset, contratos, testes determinísticos, comando documentado, execução e evidências reais.
