# Seis acessos administrativos — 01/12/2026

Pedido: seis contas próprias, separadas dos síndicos, com acesso dos seis aos relatos de erro.
Spec 068 (entrada por código), Spec 082/RQ-8205 e ADR 0054. Sem dashboard, associação a
condomínio, acesso a documentos/conversas ou envio externo. Não altera suporte humano.

## Estado

Implementação em candidata isolada da main. Códigos reais ainda não emitidos, nenhum destino
alterado. O ambiente local foi desconectado; não há conexão operacional com banco/Render
nesta continuação. Valores reais, segredos e credenciais devem permanecer fora do repositório.

## Operação depois dos gates

1. Validar o diff final, CI e integração PostgreSQL/RLS. Aplicar somente a migration aditiva
   049 após confirmar a 047 no destino; não executar migrador amplo do checkout.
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
5. Publicar a candidata integrada após revisão e checks verdes. Testar cada login e sessão
   distinta sem iniciar mensagem de IA; usar relato fictício para confirmar um mesmo recibo
   nas seis caixas e negação a conta comum. Validar revogação e ausência de acesso ao acervo.
6. Entregar cada código só ao respectivo administrador. Sem envio automático por WhatsApp/e-mail.

A configuração guarda somente quem pode receber relatos. Cada recibo mantém seus vínculos
originais: replay não redistribui histórico. Remover um UUID da configuração desabilita sua
caixa; bloquear a conta ou rotacionar seu código revoga autenticação/sessões conforme Spec 068.

## Rollback

Retirar a lista plural e restaurar a configuração singular anterior ou manter recepção
desabilitada. Reverter a aplicação para a revisão anterior compatível; conservar as tabelas
e vínculos aditivos. Nenhum DROP, exclusão de contas ou restauração de dados automática.
