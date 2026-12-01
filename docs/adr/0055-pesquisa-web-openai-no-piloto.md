# ADR 0055 - Pesquisa p�blica OpenAI no piloto publicado

**Status:** aceito para implementa��o por instru��o expl�cita de 01/12/2026  
**Data:** 2026-12-01

O usu�rio determinou que as capacidades do piloto funcionem no aplicativo publicado; somente
adiamentos explicitamente solicitados podem ficar para depois. A restri��o da Spec 065/ADR
0039 ao Codex local � substitu�da, para o piloto, pela Spec 084. Prepara��o local n�o basta.

Usar a Responses API da OpenAI j� autorizada, com web_search em requisi��o isolada, mantendo
modelo configurado, plano p�blico can�nico e pol�ticas de fontes. N�o oferecer ferramenta ao
gateway documental e n�o enviar pergunta livre, PDFs, perfil ou hist�rico ao pesquisador.
Reutilizar progresso, valida��o de URLs, contrato de resposta, hist�rico e admiss�o existentes.
N�o introduzir SDK, provedor, subprocesso ou segredo novo. Pesquisa � composta por padr�o
quando OpenAI est� configurada; pausa expl�cita usa OPENAI_WEB_SEARCH_ENABLED=false.

Conferir conclus�o e web_search_call reais, anota��es/cita��es e fontes observadas. Registrar
opera��es e custo estimado da ferramenta separadamente do uso do modelo; preservar custo
desconhecido quando faltar dado. Aplicar limite de ferramentas, tokens e timeout sem
fallback silencioso. Startup n�o faz pesquisa e o worker n�o precisa dessa capacidade.

Refer�ncias oficiais conferidas em 01/12/2026:
[web search](https://developers.openai.com/api/docs/guides/tools-web-search),
[Responses](https://developers.openai.com/api/reference/resources/responses/methods/create),
[pre�os](https://developers.openai.com/api/docs/pricing).

Implementa��o e testes locais n�o equivalem a implanta��o: o ensaio publicado � parte
obrigat�ria da entrega e deve ficar explicitamente pendente enquanto n�o for observado.
