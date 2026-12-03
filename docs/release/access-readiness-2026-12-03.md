# Frente 2 — códigos e acessos — 03/12/2026

Estado: preparação em cópia isolada. Nenhuma conta, credencial, associação, sessão,
variável operacional ou migration foi alterada. A consulta simplificada foi portada
para uma candidata da main `9a089d84b1cf3b7f630a23b657912728d339e3a9`.
Resultados locais e gates restantes estão no registro
`docs/reviews/2026-12-03-access-code-consultation.md`.

## Entrega da consulta

`npm run access:show` lê códigos existentes e não os emite novamente. No ambiente
sintético consulta somente a lista explícita do manifesto; fora dele exige
`--user-id <UUID>`. Conta ausente ou sem credencial não é criada. A ferramenta usa
o segredo estável do servidor, PostgreSQL com TLS verificado e transação somente
leitura. A saída só deve aparecer no terminal privado do operador e ser entregue
ao respectivo titular; nunca em CI, Git, documentação ou conversa pública.

Não usar `access:issue` para consultar: a emissão rotaciona a credencial e pode
revogar sessões. A página Perfil continua exibindo somente o código da própria conta.

## Configuração que deve ser concretizada na operação privada

| Grupo | Identidade e autorização | Validação necessária |
|---|---|---|
| Administradores 01–06 | Seis UUIDs e códigos próprios, sessões independentes. Os mesmos seis UUIDs em `FEEDBACK_REVIEWER_USER_IDS` e `SUPPORT_REVIEWER_USER_IDS`. | Mesmo conjunto de relatos/atendimentos; cada resposta preserva a autoria do administrador efetivo. |
| Síndicos 01–20 | Vinte contas individuais, com vínculos de condomínio concedidos explicitamente conforme a carteira autorizada. | Cada conta vê apenas seu histórico, documentos, relatos e atendimentos; não acessa os de outra conta. |

As listas administrativas não concedem associação a condomínios nem acesso às
conversas documentais da IA. Não reutilizar conta de síndico para administrador nem
atribuir permissões por nome, ordem de criação, papel manager ou identidade do cliente.
Identidades reais e sua correspondência com titulares ficam em registro privado.

## Sequência para a ativação

1. Conferir revisão e CI da candidata, migrations 047/048 existentes e plano revisado
   para aplicar somente 049/050, se ainda ausentes. Não executar migrador geral do
   checkout antigo. Histórico legado e vínculos exigem revisão; duplicidades não
   podem ser apagadas para contornar a migration.
2. Confirmar titulares e UUIDs. Emitir códigos novos somente durante operação
   explicitamente autorizada, com confirmação de persistência antes da entrega.
   Usar a consulta para acessos já emitidos, preservando segredo, códigos e sessões.
3. Concretizar as duas listas plurais com os mesmos seis UUIDs confirmados e
   conferir a liberação dos vínculos históricos. `ADMIN_USER_IDS` sozinho não
   configura as caixas compartilhadas.
4. Validar a autorização/configuração vigente do destino antes de habilitar o
   suporte ou executar ensaios online. O manifesto anterior terminou em
   02/12/2026 às 20h59min59s de Brasília; esta preparação não o renova.
5. Conferir seis sessões distintas com um relato e um atendimento fictícios:
   mesmo recibo e sequência; respostas com autoria correta; nova entrada do
   síndico recupera o atendimento; conta comum não lê caixas administrativas.
6. Conferir isolamento entre duas contas de síndico e negativa após revogação de
   administrador, sem interromper as demais. Repetir o roteiro com as vinte contas
   sintéticas da coorte antes de abrir o piloto real.
7. Entregar cada código apenas ao titular respectivo, pelo canal privado escolhido
   pelo usuário. Não enviar automaticamente e-mail ou WhatsApp.

## Dados mínimos que ainda dependem do usuário

- Titulares dos seis acessos administrativos e sua correspondência privada com os UUIDs.
- Participantes e carteira autorizada de cada síndico; vinte participantes não
  determinam quantos condomínios existem.
- Canal privado de entrega dos códigos e validade da próxima autorização online.

Essa preparação não exige receber senhas ou códigos reais nesta conversa. O plano
financeiro real permanece sem teto definido, conforme a decisão vigente; não se
presume renovação de orçamento ou autorização por concluir esta frente.
