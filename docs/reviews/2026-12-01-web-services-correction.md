# Pesquisa de serviços — correção e segunda bateria real

**Status:** enviada ao GitHub público na [PR 31](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/pull/31); CI da rodada aprovada. Continuação/revisão de 02/12 em [registro de integração](2026-12-02-web-research-integration.md); ensaio publicado pendente.
**Base:** `20129ae06818b171e9cbe39a149b697aab0c29ac`.
**Código avaliado:** `2640c226a4f7be33186fbf8b1f92d622fe196868`.
**Escopo:** Specs 084/085, ADR 0055; autorização explícita de 01/12, inclusive envio ao GitHub público.

## Resultado real

As mesmas 20 perguntas foram executadas em Luna, Sol e híbrido: 60 respostas por rodada.
Na nova candidata todas as consultas acionaram web e 57 retornaram fontes observadas.
Isso mede execução e procedência das URLs, não 57 respostas integralmente corretas.

| Configuração | Baseline com fontes | Nova com fontes | Nova sem web | Nova com falha | Tempo médio | Estimativa USD |
|---|---:|---:|---:|---:|---:|---:|
| Luna | 0/20 | 20/20 | 0 | 0 | 4,963 s | 0,22238529 |
| Sol | 3/20 | 18/20 | 0 | 2 | 13,401 s | 0,83289620 |
| Híbrido | 3/20 | 19/20 | 0 | 1 | 13,115 s | 0,86459300 |

Nova rodada: **US$1,91987449 estimados**, sem custo desconhecido nos recibos.
Híbrido é roteamento: pesquisa usa `gpt-6.1-sol`, como Sol; Luna usa `gpt-6-luna`.
Não são três modelos distintos. Não houve alteração do modelo ativo.

[Resultados JSON](../../reports/web-services/2026-12-01-correction-1.json) e
[60 perguntas e respostas legíveis](../../reports/web-services/2026-12-01-correction-1.md).
O resumo original conserva `semanticReview=pending`; a conferência autoral abaixo é separada.

## Método e integridade

Concluída em 01/12/2026 às 19h55min10s de Brasília. Checkout Git temporário e limpo da
candidata no Render, revisão conferida antes das chamadas. O servidor hospedeiro
continuava em `5c8898f718921a37017d3eab7af32a10ae78e7b1`; a candidata **não foi implantada**.

223 módulos TypeScript foram compilados em ESNext com TS 5.9.3 e dependências instaladas,
sem instalação, listener, banco ou documentos privados. A preparação CommonJS falhou antes
de chamar o provedor; ESNext passou no preflight. Não se afirma identidade binária com o
build do CI. Zero chamada paga antes do runtime pronto; depois 60 chamadas efetivas, sem
retry ou interrupção. Contas, condomínios e chats sintéticos em memória; somente serviços
e municípios públicos. Chave permaneceu no servidor.

Exportação conserva perguntas, respostas, URLs citadas, recibos, custo e rastros reduzidos.
Omite URLs não citadas e diagnóstico detalhado de offsets; checkpoint bruto separado.
SHA-256 do JSON compacto original:
`4a2119d658b894954485d6977b951522e1ea2c51f1859c5245094f19f0a950b8`.
Hash conferido antes de formatar a cópia JSON legível, que não possui os mesmos bytes.

## Falhas preservadas

| Caso | Condição | Erro | Diagnóstico |
|---|---|---|---|
| W04 — caixa d'água / Campinas | Sol | `web_source_not_observed` | 2 anotações sem correspondência nas fontes aceitas. |
| W06 — limpeza / Pinhais | Sol | `web_source_not_observed` | 1 anotação sem correspondência nas fontes aceitas. |
| W06 — limpeza / Pinhais | Híbrido | `web_source_not_observed` | 2 anotações sem correspondência nas fontes aceitas. |

Nos três: HTTP 200, status completed, sem offset inválido. O registro reduzido não prova
se a causa era URL inventada, variante não observada ou URL insegura. A resposta foi recusada;
não se afrouxou a validação nem se contabilizou falha como sucesso.

## Conferência semântica autoral

As 60 saídas foram lidas, incluindo as três falhas. Fontes foram reabertas por amostragem,
orientada ao serviço e a dúvidas de cobertura/sede. **Não houve auditoria de todas as 99
URLs distintas, de cada afirmação ou de documentação cadastral.** Consulta em 01/12 não
comprova atualização da página nesse dia. Não se certificou prestador.

Legenda técnica: F = fontes observadas; E = falha. F não significa aprovação semântica.

| Caso | Tema/cidade | Luna | Sol | Híbrido | Observação |
|---|---|:---:|:---:|:---:|---|
| W01 | Caixa d'água / Pinhais | F | F | F | Biotrat/Essência: páginas próprias confirmam serviço e cidade. |
| W02 | Caixa d'água / Curitiba | F | F | F | Hidrosan confirma serviço/Curitiba/RMC; não auditadas todas as opções. |
| W03 | Reservatórios / São Paulo | F | F | F | Página exata do Grupo JK confirma serviço/cidade; outro domínio JK não serve de prova. |
| W04 | Caixa d'água / Campinas | F | E | F | AgilizaServ confirma serviço/cidade/endereço; falha Sol preservada. |
| W05 | Áreas comuns / Curitiba | F | F | F | Limp Serv distingue endereço São José dos Pinhais de atendimento Curitiba. |
| W06 | Limpeza / Pinhais | F | E | E | Luna usa diretório e ressalva ausência de confirmação própria; Samtha/SJP constam nele. |
| W07 | Pós-obra / São Paulo | F | F | F | Consulimp confirma serviço/cobertura e sede. |
| W08 | Fachadas / Campinas | F | F | F | Ponto Vertical confirma serviço/cidade; sede incompleta explícita. |
| W09 | Garagens / Curitiba | F | F | F | LionPrime confirma; Luna qualifica escopo de Lima & Santos, híbrido a cobertura da PH. |
| W10 | Jardinagem / Curitiba | F | F | F | Fênix confirma manutenção mensal, endereço e Curitiba/RMC. |
| W11 | Jardins / Pinhais | F | F | F | OW confirma manutenção/endereço, sem delimitar cobertura. Luna oferece só essa opção e ressalva. |
| W12 | Poda / São Paulo | F | F | F | Paisagro confirma serviço/cidade/endereço; licenças não auditadas. |
| W13 | Paisagismo / Campinas | F | F | F | Projeto Verde/JardimBelo estão no diretório usado por Luna; escopo condominial a confirmar. |
| W14 | Limpeza + jardins / Curitiba | F | F | F | Limp Serv anuncia ambos; periodicidade/tarefas do jardim não detalhadas. |
| W15 | Dedetização / Curitiba | F | F | F | Biosseg confirma serviço/cidade; Sol aponta divergência de endereço em outra opção. |
| W16 | Piscinas / Pinhais | F | F | F | Dabul: endereço Pinhais, cobertura regional; saídas qualificam atendimento ao endereço. |
| W17 | Elevadores / São Paulo | F | F | F | Primac confirma manutenção/capital; habilitação atual não auditada. |
| W18 | Portões / Campinas | F | F | F | Nacional confirma manutenção/cidade/endereço; plantões a confirmar. |
| W19 | Bombas / Curitiba | F | F | F | Império confirma manutenção/Curitiba/RMC; outras opções não integralmente auditadas. |
| W20 | Extintores / Curitiba | F | F | F | **Achado aberto:** Luna afirma sede Extingenius em Curitiba sem comprovação na página. |

### Achado W20/Luna

A [página citada](https://www.extingenius.com.br/) publica rua/número/CEP e anuncia atendimento
em Curitiba e região. Não identifica formalmente sede em Curitiba. A resposta completou o
endereço com a cidade pesquisada e o rotulou como sede. **Esse detalhe não foi aprovado.**
Não se infere aqui outra cidade apenas pelo CEP. Serviço/cobertura não comprovam sede.

Regressão proposta: fonte sintética com endereço sem município e cobertura em uma cidade;
conservar a falta de município/sede, sem completar endereço com a cidade atendida. Repetir
W20 e conferir a fonte. Não houve alteração de prompt após a rodada; achado não corrigido.

Luna foi mais rápida/barata e teve menos recusas técnicas nesta amostra, mas usou diretórios
em W06/W13, mais opções com confirmação pendente e o achado acima. Não se conclui melhor
qualidade global nem se aprova mudança de modelo.

Fontes amostrais reabertas: [Biotrat](https://biotratsaneamentos.com.br/limpeza-caixa-dagua/),
[Essência](https://dedetizadoraessencia.com.br/servicos/limpeza-caixa-dagua/),
[Hidrosan](https://hidrosanmultiservicos.com.br/servicos/limpeza-de-caixa-d-agua/),
[Grupo JK](https://grupojkfacilities.com.br/solucoes/limpeza-e-higienizacao-de-caixas-dagua/),
[AgilizaServ](https://agilizaserv.com.br/limpeza-de-caixas), [Limp Serv](https://limpservices.com.br/),
[GrandCondo](https://www.grandcondo.com.br/fornecedores/pr/pinhais/limpeza-e-conservacao),
[Consulimp](https://consulimp.com.br/areas-atendidas/),
[Ponto Vertical](https://pontovertical.com.br/empresa-b2b-2026/),
[LionPrime](https://www.lionprimefacilities.com/limpeza-de-garagem-e-quintal-curitiba),
[Fênix](https://www.gpfenix.com.br/jardinagem/), [OW](https://owfloricultura.com.br/),
[Paisagro](https://paisagro.com.br/empresa.php),
[Campinas Fácil](https://www.campinasfacil.com.br/guia/casa/paisagismo-e-jardinagem-114),
[Biosseg](https://biosseg.com.br/servicos/desinsetizacao/), [Dabul](https://dabulpiscinas.com.br/),
[Primac](https://www.primac.com.br/), [Nacional](https://portaoeletronicocampinas.com.br/servicos/),
[Império](https://www.bombasimperio.com.br/servicos.html), [Extingenius](https://www.extingenius.com.br/),
[CWB](https://cwbextintores.com.br/index.html) e [Win Líder](https://winlider.com.br/).

## Correções implementadas e gates

18 famílias de serviços/sinônimos; esclarecimento de município/UF e retomada estrita no
mesmo chat autorizado. Web recebe somente rótulos constantes/município. Até três empresas,
12 URLs observadas/20 anotações, 2.500 caracteres visíveis, seis operações e timeout.
Identidade ignora apenas utm_* e fragmentos, publicando URL observada. Caminho/query
substantiva divergente e fontes inseguras/inventadas continuam bloqueados.
Orçamento web 4.000 tokens; documental preservado. Sem retry automático. Personalidade
global preservada; instrução de esclarecimento apresentada antes da aplicação.

CI [46763389462](https://github.com/ZermattGarantidora/ConselheirosSindicosApp/actions/runs/46763389462)
aprovada no código avaliado `2640c226a4f7be33186fbf8b1f92d622fe196868`:

- `quality`: 3.350 unitários, 284 E2E, lint/typecheck, 85 specs, scanner, evals, homologação/replays sintéticos, builds API/web e runtime compilado.
- `feedback-postgres`: persistência e isolamento RLS de feedback/suporte em PostgreSQL efêmero.
- Cobertura global: **85,91% statements; 82,60% branches; 90,69% functions; 87,72% lines**.
- Local: 217 testes focados (oito do protocolo), 20 evals sintéticos e 50 documentais;
  cobertura de componentes 95,28/92,50/100/97,80 (statements/branches/functions/lines).
  Lint, formatação, typecheck, build isolado e scanner da candidata aprovados.

Documentação/resultados acrescentados depois não são nova execução paga. O último commit
da PR precisa conservar checks próprios aprovados antes de integrar.

## Baseline preservada e revisão autoral

Primeira rodada no host 5c8898: 60 chamadas/60 resultados, sem interrupção.
Luna: 0 fontes, 16 sem web, 4 falhas; Sol: 3/16/1; híbrido: 3/14/3.
Médias 3533,45/9696,35/7828,90 ms; custos 0,047566535/0,211102300/0,171496550 USD.
Total US$0,430165385, nenhum recibo desconhecido. Luna W01-W04: web_source_limit;
Sol/híbrido W01: web_source_not_observed (também agrupava offsets na base);
híbrido W15/W20: provider_incomplete no gateway geral sem web.
As seis respostas com fontes não receberam aprovação semântica.

Conferidos delta e código ao redor, minimização, autorização anterior ao provedor, última
pergunta do mesmo chat, falhas sem fallback e recibos. Sem migrations, dependência nova,
credencial ou mudança de configuração remota. Trabalho de outras frentes preservado.
Envio público explicitamente autorizado; bloqueio anterior resolvido.

Esta é revisão autoral. `docs/quality/merge-policy.md` exige revisão independente do diff
completo mais recente, sem P0/P1, antes do merge. Em 02/12 o usuário autorizou revisões por
segundo agente sem repetir a confirmação. A continuação e os ajustes têm registro separado.
**Sem merge nesta etapa.**

Faltam revisão independente, tratamento/verificação do achado semântico, integração e ensaio
no aplicativo publicado (progresso, fontes, histórico e negativas). A capacidade não está
concluída no piloto enquanto esses pontos permanecerem pendentes.
