# ADR 0055 — Pesquisa pública OpenAI no piloto publicado

**Status:** aceito para implementação por instrução explícita de 01/12/2026  
**Data:** 2026-12-01

O usuário determinou que as capacidades do piloto funcionem no aplicativo publicado; somente
adiamentos explicitamente solicitados podem ficar para depois. A restrição da Spec 065/ADR
0039 ao Codex local é substituída, para o piloto, pela Spec 084. Preparação local não basta.

Usar a Responses API da OpenAI já autorizada, com web_search em requisição isolada, mantendo
modelo configurado, plano público canônico e políticas de fontes. Não oferecer ferramenta ao
gateway documental e não enviar pergunta livre, PDFs, perfil ou histórico ao pesquisador.
Reutilizar progresso, validação de URLs, contrato de resposta, histórico e admissão existentes.
Não introduzir SDK, provedor, subprocesso ou segredo novo. Pesquisa é composta por padrão
quando OpenAI está configurada; pausa explícita usa OPENAI_WEB_SEARCH_ENABLED=false.

Conferir conclusão e web_search_call reais, anotações/citações e fontes observadas. Registrar
operações e custo estimado da ferramenta separadamente do uso do modelo; preservar custo
desconhecido quando faltar dado. Aplicar limite de ferramentas, tokens e timeout sem
fallback silencioso. Startup não faz pesquisa e o worker não precisa dessa capacidade.

Referências oficiais conferidas em 01/12/2026:
[web search](https://developers.openai.com/api/docs/guides/tools-web-search),
[Responses](https://developers.openai.com/api/reference/resources/responses/methods/create),
[preços](https://developers.openai.com/api/docs/pricing).

Implementação e testes locais não equivalem a implantação: o ensaio publicado é parte
obrigatória da entrega e deve ficar explicitamente pendente enquanto não for observado.

Continuação de 01/12 após a baseline de 60 consultas: o usuário autorizou corrigir a
cobertura de serviços e repetir a comparação. O plano continua determinístico e minimizado,
com rótulos de serviço constantes e município/UF validados. Sem localidade suficiente,
o gateway normal gera uma pergunta, sem ferramenta; somente a resposta de localidade
do mesmo chat pode completar o pedido anterior. Pesquisa usa orçamento de 4.000 tokens
para acomodar raciocínio e saída, preservando 2.500 caracteres visíveis e os limites de
ferramenta/timeout. Truncamento recebe diagnóstico próprio, sem enfraquecer as fontes.
Referência: https://developers.openai.com/api/docs/guides/reasoning#controlling-costs.
