# ADR 0054 — Feedback vinculado ao journal e recepção privada

**Status:** aceito; publicação autorizada em 01/12 após validação e revisão
**Data:** 2026-12-01

O pedido de 01/12 cobre toda mensagem da assistente. As tabelas de feedback antigas exigem
answerId e não cobrem cadastro/comentários do journal. Reutilizar classificações e endpoint de
answers mediante referência explícita de journal; acrescentar extensão para mensagens auxiliares.
O fluxo novo grava uma única avaliação no journal de feedback, sem duplicá-la nos dois modelos
antigos. Clientes legados continuam compatíveis. Mensagem original permanece imutável.

Avaliações são privadas por autor e entrada/mensagem; relato negativo exige comentário de até
500 caracteres e chave idempotente. A referência à entrada canônica acompanha o bind do setup.
A caixa só armazena comentário deliberado, classificação, recibo e referências opacas. Não copia
resposta, pergunta, documento ou fontes. RLS separa remetente e destinatário, sem SECURITY DEFINER,
BYPASSRLS ou concessão em tabelas condominiais. O destinatário vem de configuração segura do
servidor: UUID específico ou o único ADMIN_USER_IDS existente. Ambiguidade nega por padrão.
Recepção persistente exige sessão autenticada; identidade de desenvolvimento serve só ao harness.

O painel antigo continua retirado. Um controle compacto sobre o chat dá acesso aos relatos
enviados para revisão humana, sem métricas ou navegação de acervo. Relato não é evidência nem
instrução de sistema. Não muda prompt, resposta, documento ou produção; correção requer trabalho
humano revisável e regressão sintética. Nenhum serviço, dependência, IA ou canal externo novo.

A suíte RLS existente é reutilizada pelo gate guardado e por um serviço pgvector descartável
no CI, sem segredo, dado real ou serviço de produção. Não se introduz provedor no aplicativo.
A continuação de 01/12 autoriza validação e publicação. Ausência de integração SQL executada,
CI ou revisão da candidata final bloqueia ativação. A migration 047 é aditiva e não depende
da 046 de orçamento, que pertence a outra decisão e não é incluída nesta candidata.
