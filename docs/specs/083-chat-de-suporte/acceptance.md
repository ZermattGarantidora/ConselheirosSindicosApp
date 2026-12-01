# Aceitação — chat privado de suporte

## AC-8301 — Conversa humana explícita (RQ-8301/8304)

Dado um participante autenticado, ao abrir e digitar sem enviar, nada é transmitido.
Ao enviar, confirma salvamento e mostra texto como mensagem do participante. Somente
o responsável configurado responde como suporte humano. Nenhuma mensagem vira fala da IA.

## AC-8302 — Isolamento e revogação (RQ-8302)

Outra pessoa ou condomínio, destinatário divergente, sessão ausente e associação revogada
não recuperam nem enviam mensagens. Responder não concede acesso ao acervo. Conteúdo
de conversas/documentos/relatos não é copiado automaticamente ao suporte.

## AC-8303 — Idempotência e falha (RQ-8301/8303)

Repetir chave e texto retorna o mesmo ID sem nova mensagem. Conteúdo/atendimento diferente
na mesma chave retorna 409. Falha não confirma salvamento nem perde a chave/rascunho.
Mensagem vazia, ID inválido e texto acima de 2.000 caracteres são recusados.

## AC-8304 — Recuperação (RQ-8303)

Uma instância nova recupera mensagens persistidas com ordem/paginação estáveis. Processo
encerrado antes do COMMIT não confirma entrega. RLS impede leitura/gravação cruzadas
inclusive por SQL com runtime restrito. Restore exige reaplicação de revogações/exclusões.

## AC-8305 — Configuração e interface (RQ-8304)

Sem destinatário único o recurso não promete entrega. Painel permite voltar ao chat,
atualizar e carregar páginas sem enviar. Trocar conta/condomínio cancela carga anterior.
Não há anexos, chamadas IA, notificação externa ou promessa de resposta imediata.
Na composição com avaliação e pesquisa, os três serviços permanecem disponíveis sem chamadas
externas no startup. Enviar suporte não cria relato de avaliação e não amplia sua recepção.
