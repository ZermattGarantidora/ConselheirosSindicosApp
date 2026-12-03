# ADR 0054 — Feedback vinculado ao journal e recepção privada

Continuação de 02/12: o suporte da Spec 083 reutiliza a mesma normalização de UUIDs, sessões
individuais e vínculos explícitos da equipe. A migration 050 separa destinatários do atendimento:
um histórico por participante/condomínio conserva o ID legado e é independente da ordenação
dos administradores. Só a criação grava os vínculos; replay não redistribui histórico. Não há
novo papel de domínio, dashboard ou permissão de acervo. Ativação exige conferir os vínculos
legados e a igualdade de acesso dos seis responsáveis. Cadastro/códigos usam a Spec 068.

**Status:** aceito; publicação autorizada em 01/12 após validação e revisão
**Data:** 2026-12-01

**Ajuste de apresentação em 02/12/2026:** por pedido explícito do usuário, saudações e cadastro
(mensagens `setup`) deixam de mostrar avaliação ou consultar seu estado. Apenas respostas e
comentários documentais registrados mostram os controles compactos. O contrato do servidor e
avaliações antigas continuam preservados. Spec 082/AC-8201 registra a decisão mais recente.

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

## Continuação — seis administradores com códigos próprios (01/12/2026)

O titular autorizou seis contas administrativas e recepção pelos seis. A configuração privada
explícita `FEEDBACK_REVIEWER_USER_IDS` substitui a escolha singular, com validação integral,
normalização e limite de 20 destinatários. A configuração antiga permanece compatível; uma
lista explícita inválida não recua para uma conta antiga nem escolhe a primeira silenciosamente.

A migration 049 acrescenta vínculos normalizados entre recibo e destinatários, com FK/cascata,
RLS forçada e somente SELECT/INSERT ao runtime. A coluna singular permanece para compatibilidade
com o código anterior; no novo fluxo é apenas o primeiro vínculo normalizado e não dá privilégio
diferente. Recibo e vínculos são gravados atomicamente. Replay não altera destino e não duplica
comentário. Alterar a configuração não redistribui automaticamente o histórico.

Cada leitura usa a identidade autenticada do próprio administrador. Não há impersonação,
BYPASSRLS, leitura de conversas/documentos, credencial coletiva, novo painel, provedor ou serviço.
Contas/códigos reais são provisionados somente na operação privada após os gates, nunca no CI.
