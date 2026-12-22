# Aceitação — Spec 082

Remover uma conta administrativa, inclusive a referência singular legada, conserva o recibo e
o comentário para os outros destinatários. A conta removida perde o vínculo; excluir a entrada
original continua removendo seu relato e todos os vínculos em cascata (AC-8212 / RQ-8205).

- **AC-8201 / RQ-8201:** documentos, respostas gerais, abstenções e histórico paginado
  exibem Correto/Incompleto/Incorreto abaixo da resposta; a escolha em mensagem antiga conserva
  seu ID. Saudações/cadastro (tipo setup), mensagens do usuário e registros ainda sem vínculo
  não exibem avaliação nem fazem GET de feedback, inclusive após recarga e nova conversa.
- **AC-8202 / RQ-8202:** abrir Incompleto/Incorreto e digitar não faz POST; Cancelar não salva;
  branco/mais de 500 caracteres é recusado; Enviar confirma só após resposta de salvamento.
- **AC-8203 / RQ-8202:** erro conserva comentário e permite repetir com mesma chave; ACK perdido
  não duplica; payload diferente com chave repetida retorna 409; Correto não cria relato.
- **AC-8204 / RQ-8203:** sem sessão, outro usuário, outro condomínio/chat, mensagem de usuário,
  entrada inexistente, vínculo incorreto e revogação não gravam nem revelam relatos.
- **AC-8205 / RQ-8203:** recarga recupera classificação/comentário próprios por ID; setup vinculado
  ao chat conserva referência estável; PostgreSQL usa contexto/RLS, rollback e COMMIT antes de ACK.
- **AC-8206 / RQ-8204:** somente destinatário configurado lê a caixa; cabeçalho forjado em modo
  autenticado é ignorado; ausência/ambiguidade da configuração singular desabilita; conta manager comum não ganha acesso.
  Startup persistente preserva o destinatário e o adaptador durável ao compor também a pesquisa
  pública, sem chamada externa no startup.
- **AC-8207 / RQ-8204:** caixa paginada contém somente relatos enviados, data, classe e IDs opacos,
  sem textos de chat/documentos/fontes ou identidade dos participantes; XSS é exibido como texto.
- **AC-8208 / RQ-8201–8204:** navegador desktop/móvel confirma cancelamento, envio, retentativa,
  histórico, recepção privada e troca de contexto sem transportar rascunhos; nenhuma chamada externa.
  Falha simulada no GET exibe a mensagem e o botão de recarregar com acabamento explícito,
  hover, foco e área de toque em 320/1280 px e nos dois temas. Nova tentativa bem-sucedida remove
  o erro, recupera o estado anterior e não faz POST.

- **AC-8209 / RQ-8203-8204:** a suíte RLS executa em PostgreSQL pgvector descartável,
  com confirmação e marcador sintéticos, incluindo migration 047; verifica durabilidade,
  idempotência, revogação, leitura privada sem acesso ao acervo e exclusão em cascata.
  CI e revisão aprovam a revisão final antes de integração; a publicação exercita o fluxo
  com relato fictício, sem IA ou canais externos.

- **AC-8210 / RQ-8205:** seis códigos autenticam seis contas distintas; uma única avaliação
  enviada fica legível pelos seis destinatários explicitamente configurados e não por uma
  sétima conta. Cada sessão conserva a própria identidade; nenhum administrador lê o journal,
  documentos ou fontes do síndico por receber o relato.
- **AC-8211 / RQ-8205:** lista explícita vazia, inválida ou acima do limite nega recepção,
  inclusive quando a variável singular é válida. UUIDs repetidos não duplicam recibos/vínculos;
  lista genérica ADMIN_USER_IDS com vários IDs não habilita a caixa por si só.
- **AC-8212 / RQ-8205:** replay após mudança de configuração conserva destinatários originais;
  conta removida não acessa a caixa; nova conta não recebe histórico automaticamente. Falha ao
  persistir qualquer vínculo faz rollback de todo o recibo, sem ACK parcial.
- **AC-8213 / RQ-8205:** cada emissão operacional só entrega a credencial após gravação confirmada;
  falha de provisionamento não imprime um código como ativo. Nenhum
  dado real entra nos testes; configuração real é operacional e privada.

- AC-8214: as seis contas veem a mesma contagem de correto, incompleto e incorreto. Reenvio não soma outra nota e reclassificação transfere uma unidade. Avaliações sem vínculo histórico de destinatário não são atribuídas retroativamente.
