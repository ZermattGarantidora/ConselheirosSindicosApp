# Aceita��o - Spec 084

- AC-8401 / RQ-8401: OpenAI v�lida comp�e pesquisa em production e no caminho persistente, sem Codex ou DEMO_MODE; startup n�o chama provedor. Pausa expl�cita desliga pesquisa; true sem chave v�lida falha antes de banco/listener.
- AC-8402 / RQ-8402: pergunta p�blica inicia ferramenta e sinal de progresso; pergunta/documento/perfil/hist�rico com can�rios n�o chega � consulta externa. Pesquisa documental e recusa n�o chamam web.
- AC-8403 / RQ-8403: corpo usa apenas web_search, low, fontes retornadas, acesso atual, limite e pol�tica correta de dom�nios. Chamadas conclu�das e cita��es observadas geram links/data; URL inventada, perigosa, fora da pol�tica ou resposta sem web � rejeitada.
- AC-8404 / RQ-8404: HTTP, JSON inv�lido, timeout, abort, aus�ncia de uso e sa�da incompleta n�o fabricam sucesso; falhas conservam telemetria minimizada e n�o repetem chamadas automaticamente.
- AC-8405 / RQ-8402/8304: journal guarda ambos os lados, repeti��o idempotente n�o pesquisa novamente, usu�rio/chat/condom�nio n�o autorizado n�o aciona provedor e resposta p�blica n�o sustenta fato documental posterior.
- AC-8406 / RQ-8404: consumo distingue tokens e opera��es web; estimativa USD inclui custo da ferramenta quando conhecido e explicita custo desconhecido sem inventar zero.
- AC-8407 / RQ-8405: Blueprint habilita servi�o web e desabilita worker, documenta��o e comando existem; candidato publicado demonstra busca real, fontes e recupera��o do hist�rico antes de concluir a entrega.
