# Aceitação — Spec 084

- AC-8401 / RQ-8401: OpenAI válida compõe pesquisa em production e no caminho persistente, sem Codex ou DEMO_MODE; startup não chama provedor. Pausa explícita desliga pesquisa; true sem chave válida falha antes de banco/listener.
- AC-8402 / RQ-8402: pergunta pública inicia ferramenta e sinal de progresso; pergunta/documento/perfil/histórico com canários não chega à consulta externa. Pesquisa documental e recusa não chamam web.
- AC-8403 / RQ-8403: corpo usa apenas web_search, low, fontes retornadas, acesso atual, limite e política correta de domínios. Chamadas concluídas e citações observadas geram links/data; URL inventada, perigosa, fora da política ou resposta sem web é rejeitada.
- AC-8404 / RQ-8404: HTTP, JSON inválido, timeout, abort, ausência de uso e saída incompleta não fabricam sucesso; falhas conservam telemetria minimizada e não repetem chamadas automaticamente.
- AC-8405 / RQ-8402/8304: journal guarda ambos os lados, repetição idempotente não pesquisa novamente, usuário/chat/condomínio não autorizado não aciona provedor e resposta pública não sustenta fato documental posterior.
- AC-8406 / RQ-8404: consumo distingue tokens e operações web; estimativa USD inclui custo da ferramenta quando conhecido e explicita custo desconhecido sem inventar zero.
- AC-8407 / RQ-8405: Blueprint habilita serviço web e desabilita worker, documentação e comando existem; candidato publicado demonstra busca real, fontes e recuperação do histórico antes de concluir a entrega.
