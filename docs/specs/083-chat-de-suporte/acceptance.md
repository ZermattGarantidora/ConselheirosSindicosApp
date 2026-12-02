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

Sem destinatário válido o recurso não promete entrega. Painel permite voltar ao chat,
atualizar e carregar páginas sem enviar. Trocar conta/condomínio cancela carga anterior.
Não há anexos, chamadas IA, notificação externa ou promessa de resposta imediata.
Na composição com avaliação e pesquisa, os três serviços permanecem disponíveis sem chamadas
externas no startup. Enviar suporte não cria relato de avaliação e não amplia sua recepção.

## AC-8306 - Seis administradores no mesmo atendimento (RQ-8305)

Dado um participante e seis administradores configurados, uma única mensagem inicia um único
atendimento visível aos seis. Qualquer um responde com sua própria autoria persistida; todos
recuperam a sequência comum. Outro síndico e um sétimo usuário não leem nem respondem, mesmo
com IDs/cabeçalhos forjados. Administradores não leem journal ou documentos do participante.

## AC-8307 - Continuidade, replay e revogação da equipe (RQ-8303/8305)

Reordenar destinatários/reiniciar não cria novo atendimento nem perde história; replay não
acrescenta destinatário. O ID legado individual é conservado. Duplicidade legada do mesmo par
usuário/condomínio bloqueia migration com transação integralmente revertida. Remover conta da
configuração impede seu acesso no servidor, preservando os outros cinco. Falha de qualquer
vínculo reverte criação e mensagem; ACK ocorre após COMMIT. Conta inválida/inativa ou ausência
da nova tabela/RLS/grants impede ativação persistente. Lista explícita inválida não usa singular.
Excluir um administrador preserva a conversa e as respostas salvas; outro administrador
autorizado continua respondendo. A conta excluída não autentica nem conserva vínculos de leitura.
