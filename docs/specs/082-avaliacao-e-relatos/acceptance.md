# Aceitação — Spec 082

- **AC-8201 / RQ-8201:** saudações, cadastro, documentos, respostas gerais e histórico paginado
  exibem exatamente Correto/Incompleto/Incorreto; a escolha em mensagem antiga conserva seu ID.
- **AC-8202 / RQ-8202:** abrir Incompleto/Incorreto e digitar não faz POST; Cancelar não salva;
  branco/mais de 500 caracteres é recusado; Enviar confirma só após resposta de salvamento.
- **AC-8203 / RQ-8202:** erro conserva comentário e permite repetir com mesma chave; ACK perdido
  não duplica; payload diferente com chave repetida retorna 409; Correto não cria relato.
- **AC-8204 / RQ-8203:** sem sessão, outro usuário, outro condomínio/chat, mensagem de usuário,
  entrada inexistente, vínculo incorreto e revogação não gravam nem revelam relatos.
- **AC-8205 / RQ-8203:** recarga recupera classificação/comentário próprios por ID; setup vinculado
  ao chat conserva referência estável; PostgreSQL usa contexto/RLS, rollback e COMMIT antes de ACK.
- **AC-8206 / RQ-8204:** somente destinatário configurado lê a caixa; cabeçalho forjado em modo
  autenticado é ignorado; ausência/ambiguidade desabilita; conta manager comum não ganha acesso.
  Startup persistente preserva o destinatário e o adaptador durável ao compor também a pesquisa
  pública, sem chamada externa no startup.
- **AC-8207 / RQ-8204:** caixa paginada contém somente relatos enviados, data, classe e IDs opacos,
  sem textos de chat/documentos/fontes ou identidade dos participantes; XSS é exibido como texto.
- **AC-8208 / RQ-8201–8204:** navegador desktop/móvel confirma cancelamento, envio, retentativa,
  histórico, recepção privada e troca de contexto sem transportar rascunhos; nenhuma chamada externa.

- **AC-8209 / RQ-8203-8204:** a suíte RLS executa em PostgreSQL pgvector descartável,
  com confirmação e marcador sintéticos, incluindo migration 047; verifica durabilidade,
  idempotência, revogação, leitura privada sem acesso ao acervo e exclusão em cascata.
  CI e revisão aprovam a revisão final antes de integração; a publicação exercita o fluxo
  com relato fictício, sem IA ou canais externos.
