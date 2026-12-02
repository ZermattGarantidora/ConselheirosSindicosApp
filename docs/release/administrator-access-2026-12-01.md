# Seis acessos administrativos — 01/12/2026

Pedido: seis contas próprias, separadas dos síndicos, com acesso dos seis aos relatos de erro.
Spec 068 (entrada por código), Spec 082/RQ-8205 e ADR 0054. Sem dashboard, associação a
condomínio, acesso a documentos/conversas da IA ou envio externo. Continuação de 02/12 inclui
receber e responder o suporte humano da Spec 083 com os mesmos seis responsáveis.

## Estado

Implementação em candidata isolada da main. Códigos reais ainda não emitidos, nenhum destino
alterado. A candidata integra a main com a PR 30 e preserva o suporte da PR 29. Nenhuma migration
ou configuração operacional foi executada nesta continuação. Valores reais, segredos e
credenciais devem permanecer fora do repositório.

## Operação depois dos gates

1. Validar o diff final, CI e integração PostgreSQL/RLS. Aplicar somente a migration aditiva
   049 e 050 após confirmar 047/048 no destino; não executar migrador amplo do checkout.
   A 050 recusa pares usuário/condomínio duplicados, conserva IDs e o destinatário histórico;
   não apagar/mesclar históricos para contornar essa recusa. Conciliação exige revisão humana.
2. Na operação privada com conexão de operador e o ACCESS_CODE_SECRET estável do mesmo servidor,
   emitir seis novas identidades UUID com o mecanismo existente:
   `pnpm run access:issue -- --user-id <uuid-novo> --new`.
   Cada emissão deve confirmar a persistência antes da entrega. Não usar o destino de integração,
   gerar códigos no CI, trocar o segredo, reutilizar conta de síndico ou conceder memberships.
3. Guardar o vínculo privado entre Administrador 01–06, UUID e código. Identificar os titulares
   na entrega privada; quem possuir o código pode entrar na conta. Não publicar os valores.
4. Configurar a lista privada FEEDBACK_REVIEWER_USER_IDS com os seis UUIDs confirmados.
   ADMIN_USER_IDS sozinho não concede a leitura em grupo. Lista explícita inválida/vazia nega
   recepção. Não configurar apenas a variável singular para representar os seis.
   Configurar SUPPORT_REVIEWER_USER_IDS com os mesmos seis UUIDs; conferir os vínculos de cada
   atendimento legado antes de ativar a equipe. Se houver histórico, preparar concessões
   explícitas aos mesmos seis responsáveis e submeter seu SQL à revisão operacional; replay,
   reordenação da lista ou deploy não fazem essa redistribuição. Não expor IDs/texto no registro
   de validação. Startup verifica as três tabelas/RLS/grants e cada conta ativa.
   ALVITRA_SUPPORT_ENABLED permanece false até o manifesto sintético vigente e a liberação
   do destino. A continuação não renova o manifesto de 02/12 nem autoriza dados reais.
5. Publicar a candidata integrada após revisão e checks verdes. Testar cada login e sessão
   distinta sem iniciar mensagem de IA; usar relato fictício para confirmar um mesmo recibo
   nas seis caixas e negação a conta comum. Validar revogação e ausência de acesso ao acervo.
   Enviar uma mensagem fictícia de suporte, responder em cada sessão administrativa, conferir
   autoria persistida e sequência comum, reentrada do síndico e isolamento entre duas contas.
   Os seis precisam ver a mesma coleção de relatos/atendimentos; diferenças bloqueiam ativação.
6. Entregar cada código só ao respectivo administrador. Sem envio automático por WhatsApp/e-mail.

A configuração guarda somente quem pode receber relatos. Cada recibo mantém seus vínculos
originais: replay não redistribui histórico. Remover um UUID da configuração desabilita sua
caixa; bloquear a conta ou rotacionar seu código revoga autenticação/sessões conforme Spec 068.
Remover um administrador também do suporte nega suas rotas sem interromper os outros cinco;
revogações persistentes dos vínculos devem ser reaplicadas após restauração de backup.

## Rollback

Retirar as listas plurais e restaurar a configuração singular anterior ou manter recepção e
suporte desabilitados. Reverter a aplicação para a revisão anterior compatível; conservar as tabelas
e vínculos aditivos. Nenhum DROP, exclusão de contas ou restauração de dados automática.
Ao voltar para aplicação anterior à 050, manter o suporte desativado: o identificador antigo
dependia do destinatário e não atende à nova unicidade usuário/condomínio. Retomar com versão
compatível/forward-fix revisado, sem remover a restrição ou descartar o histórico da equipe.
