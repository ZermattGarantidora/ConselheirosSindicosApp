# Spec 084 - Pesquisa web no aplicativo do piloto

**Status:** em implementa��o; valida��o do destino publicado pendente  
**Respons�vel:** engenharia da Alvitra  
**Atualizado em:** 2026-12-01

## 0. Alinhamento com a vis�o do projeto

### Partes do briefing atendidas

| Dimens�o da vis�o | Se��es do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hip�tese | ��2 e 4 | Entrega orienta��o p�blica atual no aplicativo que o s�ndico realmente acessa. |
| P�blico | �3 | Serve aos participantes do piloto, sem instala��o de ferramentas no computador deles. |
| Proposta de valor | ��5 e 6 | Conserva pesquisa, progresso e fontes na conversa existente. |
| Prioridades do MVP | �7, Blocos 2 e 6 | Leva a pesquisa j� implementada ao servidor publicado, por autoriza��o expl�cita de 01/12. |
| Seguran�a e confian�a | ��8-10 | Separa pesquisa p�blica do acervo privado e mant�m autoriza��o, fontes e absten��o. |
| Valida��o e m�tricas | ��12-14 | Verifica composi��o persistente, cita��es, falha segura e custo das ferramentas. |

### Limites respeitados

A decis�o expl�cita de 01/12 substitui a limita��o da Spec 065 � demonstra��o local: a
capacidade deve funcionar e ser apresent�vel no aplicativo publicado do piloto. Prepara��o
local sozinha n�o conclui a entrega. Somente adiamentos explicitamente feitos pelo usu�rio
podem reduzir o escopo do piloto. �udio e WhatsApp conservam as decis�es expressas existentes.
Esta fatia transporta os t�picos e a descoberta p�blica de prestadores da Spec 065; n�o
habilita ferramentas no gateway documental, contatos, contrata��o ou acesso a dados privados
pela web. N�o introduz provedor ou depend�ncia: usa a OpenAI j� autorizada pelo briefing �12.

Gate competitivo: mant�m o chat, remove a depend�ncia do computador do desenvolvedor,
preserva o diferencial documental e usa uma requisi��o p�blica isolada. Testes de transporte,
persist�ncia, autoriza��o e fontes demonstram o benef�cio com complexidade limitada.

### Diverg�ncias da vis�o

Nenhuma. A restri��o hist�rica local era um limite do experimento, explicitamente substitu�do
pelo usu�rio; n�o era uma exclus�o da vis�o do produto.

### Checklist de alinhamento

- [x] O briefing completo foi lido na vers�o atual.
- [x] A spec resolve um problema ou testa uma hip�tese descrita no briefing.
- [x] O p�blico e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princ�pios de seguran�a, custo e confirma��o humana foram preservados.
- [x] Crit�rios de sucesso contribuem para as m�tricas de valida��o do briefing.
- [x] N�o existe diverg�ncia silenciosa.

## 1. Objetivo

Pesquisar fontes p�blicas pelo servidor OpenAI da Alvitra no piloto publicado, sem Codex local.

## 2. Promessa testada

> No aplicativo do piloto, a Alvitra pesquisa os temas p�blicos suportados e mostra as fontes.

## 3. Usu�rio prim�rio

S�ndicos do piloto fechado usando o chat pelo navegador, em computador ou celular.

## 4. Escopo

Pesquisa autom�tica e expl�cita j� reconhecida pela Spec 065, retomada autorizada no mesmo
chat, progresso antes da resposta, fontes clic�veis, data da pesquisa e hist�rico dur�vel.
Composi��o no caminho PostgreSQL e na demonstra��o OpenAI, com chave existente do servidor.

## 5. Fora do escopo

Contato externo, or�amento/contrata��o, envio de documentos � web, infer�ncia de fatos locais
a partir de fontes p�blicas e remo��o dos gates de autoriza��o do aplicativo.

## 6. Pr�-condi��es

Specs 026/058/065/078/080; ADRs 0023/0039/0050/0055. OpenAI configurada no servidor e
controle normal de opera��o autorizado. Nenhuma chamada � feita durante o startup.

## 7. Requisitos funcionais

### RQ-8401 - Composi��o publicada sem depend�ncia local

O servidor com respostas OpenAI comp�e pesquisa p�blica por padr�o, inclusive em production
e no caminho persistente. OPENAI_WEB_SEARCH_ENABLED=false permite pausa operacional expl�cita.
Configura��o true sem OpenAI v�lida falha antes de abrir banco/listener; nenhuma chave �
exposta ao cliente. O caminho Codex da Spec 065 permanece apenas para seu experimento local.

### RQ-8402 - Fronteira p�blica e progresso

Reutilizar o plano p�blico can�nico da Spec 065. O pesquisador recebe somente t�pico constante
ou servi�o/munic�pio/UF validados: zero evid�ncias, perfil ou contexto conversacional. N�o
acionar retrieval para a pesquisa; recusa, tema n�o suportado, acesso negado e repeti��o salva
n�o iniciam tentativa web. Preservar o protocolo de progresso existente e o journal normal.

### RQ-8403 - Ferramenta observada e fontes verific�veis

Usar Responses API com somente web_search, acesso atual, contexto low, limite de opera��es
e fontes retornadas. Exigir conclus�o, chamada web real e cita��es URL provenientes da
ferramenta; recusar protocolos perigosos, fontes fora da pol�tica, refer�ncias sem resultado,
ferramentas inesperadas e respostas incompletas. Temas oficiais mant�m gov.br/leg.br/jus.br;
prestadores mant�m a pol�tica p�blica delimitada da Spec 065. Exibir refer�ncias clic�veis
sem interpretar HTML, com data da pesquisa e sem confundir fonte p�blica com PDF privado.

### RQ-8404 - Falha, consumo e continuidade

HTTP, timeout, cancelamento, protocolo ou fontes inv�lidas produzem falha expl�cita, sem
fallback silencioso para uma resposta supostamente pesquisada. Registrar uso de tokens e
opera��es web em telemetria minimizada; distinguir custo de ferramenta, custo de modelo,
estimativa e cobran�a observada. N�o registrar custo web como gratuito. Respeitar idempot�ncia,
isolamento e admiss�o persistente existentes; respostas web n�o viram evid�ncia documental.

### RQ-8405 - Entrega no piloto

Blueprint do piloto habilita pesquisa no servi�o web e a desabilita no worker. Documentar
configura��o e comando determin�stico. A conclus�o exige prova da candidata no destino
publicado: pesquisa real com fontes, progresso, hist�rico ap�s recarga e negativas de acesso.
Se implanta��o/credenciais/conex�o impedirem essa prova, registrar a pend�ncia como bloqueante,
sem apresentar o funcionamento local como entrega conclu�da.

## 8. Contratos

AnswerGateway isolado; mesmas respostas e progresso da Spec 065. O servidor consulta somente
api.openai.com; valida URLs sem fazer fetch arbitr�rio no backend. Telemetria de uso adiciona
contadores e estimativa USD da ferramenta sem schema ou credencial nova no banco.

## 9. Requisitos n�o funcionais

At� 180 segundos, m�ximo de seis opera��es web e resposta limitada. store=false, sem mem�ria
remota ou subprocesso. N�o repetir falha de transporte automaticamente. Sem novos servi�os.

## 10. Crit�rios de sucesso

Transporte e composi��o production aprovados em testes sint�ticos; nenhuma exposi��o de
contexto privado; URLs conferidas contra ferramenta; hist�rico/idempot�ncia/negativas
preservados; pesquisa real demonstrada no destino antes de declarar pronta para o piloto.

## 11. Quest�es em aberto

Evid�ncia da configura��o e pesquisa reais no destino publicado pertence � libera��o da
candidata e permanece pendente at� sua execu��o; n�o � funcionalidade adiada.

## Gate para mudar o status

Spec/aceita��o/rastreabilidade, testes, cobertura, lint/typecheck/builds, evals afetadas,
revis�o do diff e ensaio no destino. Gates de dados reais da Spec 011 continuam aplic�veis.
