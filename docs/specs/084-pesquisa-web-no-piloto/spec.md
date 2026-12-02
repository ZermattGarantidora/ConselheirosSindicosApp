# Spec 084 — Pesquisa web no aplicativo do piloto

**Status:** em implementação; validação do destino publicado pendente  
**Responsável:** engenharia da Alvitra  
**Atualizado em:** 2026-12-01

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Entrega orientação pública atual no aplicativo que o síndico realmente acessa. |
| Público | §3 | Serve aos participantes do piloto, sem instalação de ferramentas no computador deles. |
| Proposta de valor | §§5 e 6 | Conserva pesquisa, progresso e fontes na conversa existente. |
| Prioridades do MVP | §7, Blocos 2 e 6 | Leva a pesquisa já implementada ao servidor publicado, por autorização explícita de 01/12. |
| Segurança e confiança | §§8–10 | Separa pesquisa pública do acervo privado e mantém autorização, fontes e abstenção. |
| Validação e métricas | §§12–14 | Verifica composição persistente, citações, falha segura e custo das ferramentas. |

### Limites respeitados

A decisão explícita de 01/12 substitui a limitação da Spec 065 à demonstração local: a
capacidade deve funcionar e ser apresentável no aplicativo publicado do piloto. Preparação
local sozinha não conclui a entrega. Somente adiamentos explicitamente feitos pelo usuário
podem reduzir o escopo do piloto. Áudio e WhatsApp conservam as decisões expressas existentes.
Esta fatia transporta os tópicos e a descoberta pública de prestadores da Spec 065; não
habilita ferramentas no gateway documental, contatos, contratação ou acesso a dados privados
pela web. Não introduz provedor ou dependência: usa a OpenAI já autorizada pelo briefing §12.

Continuação autorizada em 01/12 após a bateria da Spec 085: ampliar a descoberta para
limpeza geral/especializada, jardinagem, poda, paisagismo, controle de pragas e manutenção
condominial. A baseline permanece imutável. Não é marketplace: somente localizar páginas
públicas e orientar a verificação, sem contato, orçamento ou contratação.

Gate competitivo: mantém o chat, remove a dependência do computador do desenvolvedor,
preserva o diferencial documental e usa uma requisição pública isolada. Testes de transporte,
persistência, autorização e fontes demonstram o benefício com complexidade limitada.

### Divergências da visão

Nenhuma. A restrição histórica local era um limite do experimento, explicitamente substituído
pelo usuário; não era uma exclusão da visão do produto.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Pesquisar fontes públicas pelo servidor OpenAI da Alvitra no piloto publicado, sem Codex local.

## 2. Promessa testada

> No aplicativo do piloto, a Alvitra pesquisa os temas públicos suportados e mostra as fontes.

## 3. Usuário primário

Síndicos do piloto fechado usando o chat pelo navegador, em computador ou celular.

## 4. Escopo

Pesquisa automática e explícita já reconhecida pela Spec 065, retomada autorizada no mesmo
chat, progresso antes da resposta, fontes clicáveis, data da pesquisa e histórico durável.
Composição no caminho PostgreSQL e na demonstração OpenAI, com chave existente do servidor.

## 5. Fora do escopo

Contato externo, orçamento/contratação, envio de documentos à web, inferência de fatos locais
a partir de fontes públicas e remoção dos gates de autorização do aplicativo.

## 6. Pré-condições

Specs 026/058/065/078/080; ADRs 0023/0039/0050/0055. OpenAI configurada no servidor e
controle normal de operação autorizado. Nenhuma chamada é feita durante o startup.

## 7. Requisitos funcionais

### RQ-8401 — Composição publicada sem dependência local

O servidor com respostas OpenAI compõe pesquisa pública por padrão, inclusive em production
e no caminho persistente. OPENAI_WEB_SEARCH_ENABLED=false permite pausa operacional explícita.
Configuração true sem OpenAI válida falha antes de abrir banco/listener; nenhuma chave é
exposta ao cliente. O caminho Codex da Spec 065 permanece apenas para seu experimento local.

### RQ-8402 — Fronteira pública e progresso

Reutilizar o plano público canônico da Spec 065. O pesquisador recebe somente tópico constante
ou serviço/município/UF validados: zero evidências, perfil ou contexto conversacional. Não
acionar retrieval para a pesquisa; recusa, tema não suportado, acesso negado e repetição salva
não iniciam tentativa web. Preservar o protocolo de progresso existente e o journal normal.

### RQ-8403 — Ferramenta observada e fontes verificáveis

Usar Responses API com somente web_search, acesso atual, contexto low, limite de operações
e fontes retornadas. Exigir conclusão, chamada web real e citações URL provenientes da
ferramenta; recusar protocolos perigosos, fontes fora da política, referências sem resultado,
ferramentas inesperadas e respostas incompletas. Temas oficiais mantêm gov.br/leg.br/jus.br;
prestadores mantêm a política pública delimitada da Spec 065. Exibir referências clicáveis
sem interpretar HTML, com data da pesquisa e sem confundir fonte pública com PDF privado.

### RQ-8404 — Falha, consumo e continuidade

HTTP, timeout, cancelamento, protocolo ou fontes inválidas produzem falha explícita, sem
fallback silencioso para uma resposta supostamente pesquisada. Registrar uso de tokens e
operações web em telemetria minimizada; distinguir custo de ferramenta, custo de modelo,
estimativa e cobrança observada. Não registrar custo web como gratuito. Respeitar idempotência,
isolamento e admissão persistente existentes; respostas web não viram evidência documental.

### RQ-8405 — Entrega no piloto

Blueprint do piloto habilita pesquisa no serviço web e a desabilita no worker. Documentar
configuração e comando determinístico. A conclusão exige prova da candidata no destino
publicado: pesquisa real com fontes, progresso, histórico após recarga e negativas de acesso.
Se implantação/credenciais/conexão impedirem essa prova, registrar a pendência como bloqueante,
sem apresentar o funcionamento local como entrega concluída.

### RQ-8406 — Serviços e localização na conversa

Reconhecer pedidos naturais de prestadores e sinônimos dos serviços da bateria, inclusive
limpeza e jardinagem no mesmo pedido. O plano exporta somente rótulos constantes de serviços
e um município/UF canônico do IBGE. Nunca exporta pergunta livre, nome de condomínio,
endereço, telefone, documentos ou memória. Recusa explícita e pedido documental não navegam.
Município ausente, homônimo sem UF ou mais de um município exige pergunta gerada na conversa
para esclarecer a localização, sem pesquisa nem retrieval. A resposta contendo somente
município/UF pode completar o último pedido de serviço no mesmo chat autorizado; nenhuma
fala anterior da assistente fornece fatos à pesquisa.

Regressões da revisão de 02/12: nomes compostos de municípios prevalecem sobre municípios
que sejam apenas prefixos do mesmo nome (São José dos Pinhais/PR não é São José/SC).
Homônimos reais sem UF e cidades distintas continuam exigindo esclarecimento. Negação
de indicação/recomendação e exclusão explícita de um serviço não autorizam pesquisá-lo.
Serviços independentes no mesmo pedido são preservados, inclusive limpeza de áreas comuns
com piscinas ou fachadas. Perguntas sobre ata, regimento, convenção ou balancete seguem
o fluxo documental, sem substituir recuperação por pesquisa de prestadores.
O pedido natural "Quem limparia a caixa da água do meu condomínio?" reconhece o serviço,
pede cidade/UF quando faltarem e só pesquisa após localização explícita no chat autorizado.

### RQ-8407 — Confiabilidade e comparação após correção

Registrar códigos minimizados para truncamento por tokens, protocolo e fontes inválidas;
não reduzir validação para transformar falhas em acertos. Pesquisa tem orçamento próprio
de até 4.000 tokens totais de saída/raciocínio, conservando limite visível de 2.500 caracteres,
seis operações e timeout. Sem retry automático de transporte. Citações continuam vinculadas
às fontes observadas. A tarefa pede até três empresas, serviço anunciado, sede/atendimento
distintos e lacunas explícitas, sem completar opções, licenças, preços ou disponibilidade.
As quatro falhas Luna da baseline foram web_source_limit: três empresas podem exigir mais
de três páginas. Permitir até 12 URLs verificadas e 20 citações, mantendo três opções e o
limite visível. Isso corrige um limite de apresentação, não dispensa evidência. Para comparar
URLs, ignorar somente fragmentos e parâmetros utm_*; publicar sempre a URL segura realmente
retornada na lista de fontes. Caminho e demais parâmetros continuam exigindo correspondência.
As duas falhas Sol foram web_source_not_observed, código que antes também agrupava offsets
inválidos; separar o diagnóstico antes de atribuir uma causa específica.
Repetir as mesmas 60 consultas em candidata fixa; revisão técnica e semântica são separadas.
Registrar modelo efetivo, uso, custo conhecido/desconhecido, fontes, erro e latência.
Não escolher modelo vencedor antes dessa revisão. A entrega inclui prova no app publicado.

O endereço é descrito somente como divulgado; uma área de atendimento não comprova sede.
Município ausente no endereço não pode ser preenchido com a cidade pesquisada. A regressão
W20/Luna da Spec 085 exige conferência específica do vínculo entre afirmação e fonte;
instrução do prompt ou URL observada não certificam correção factual.

## 8. Contratos

AnswerGateway isolado; mesmas respostas e progresso da Spec 065. O servidor consulta somente
api.openai.com; valida URLs sem fazer fetch arbitrário no backend. Telemetria de uso adiciona
contadores e estimativa USD da ferramenta sem schema ou credencial nova no banco.

## 9. Requisitos não funcionais

Até 180 segundos, máximo de seis operações web e resposta limitada. store=false, sem memória
remota ou subprocesso. Não repetir falha de transporte automaticamente. Sem novos serviços.

## 10. Critérios de sucesso

Transporte e composição production aprovados em testes sintéticos; nenhuma exposição de
contexto privado; URLs conferidas contra ferramenta; histórico/idempotência/negativas
preservados; pesquisa real demonstrada no destino antes de declarar pronta para o piloto.

## 11. Questões em aberto

Evidência da configuração e pesquisa reais no destino publicado pertence à liberação da
candidata e permanece pendente até sua execução; não é funcionalidade adiada.

## Gate para mudar o status

Spec/aceitação/rastreabilidade, testes, cobertura, lint/typecheck/builds, evals afetadas,
revisão do diff e ensaio no destino. Gates de dados reais da Spec 011 continuam aplicáveis.
