# Spec 083 — Chat privado de suporte humano

**Status:** preparação local autorizada; publicação e dados reais pendentes dos gates  
**Responsável:** produto, engenharia e operação  
**Atualizado em:** 2026-12-01

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Permite resolver problemas do piloto sem copiar a conversa documental para terceiros. |
| Público | §3 | Atende o síndico autenticado com associação ativa ao condomínio. |
| Proposta de valor | §§5 e 6 | Oferece suporte como controle compacto sobre a conversa, com retorno direto. |
| Prioridades do MVP | §7, Blocos 1 e 4; §8 | Reutiliza sessão, identidade e histórico durável; não cria onboarding ou dashboard. |
| Segurança e confiança | §§8–10 | Compartilha somente mensagens explicitamente enviadas ao suporte, sem acesso implícito ao acervo. |
| Validação e métricas | §§13 e 14 | Mede entrega, recuperação, resposta humana e isolamento com sintéticos. |

### Limites respeitados

O usuário pediu em 01/12 uma área de chat no site e confirmou que responderá como suporte
pela conta administradora. É um painel compacto sobre o chat, não um módulo administrativo.
Não chama IA, copia automaticamente perguntas/fontes/arquivos, concede associação, envia
e-mail/WhatsApp, promete atendimento imediato ou substitui a avaliação da Spec 082.
Somente texto, até 2.000 caracteres por mensagem, enviado por ação explícita. A escolha
de conservar documentos/conversas até pedido de exclusão não define retenção de backups
nem aprova documentos pessoais ou contratos de fornecedores.

### Divergências da visão

Nenhuma. O suporte contextual mantém a conversa como experiência principal e não introduz
dashboard, acesso administrativo ao condomínio ou operação externa automática (§11).
O gate competitivo preserva a base documental isolada; a complexidade se limita a uma
caixa privada com respostas humanas, cuja entrega/recuperação são verificáveis.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Enviar uma dúvida privada ao responsável e recuperar a resposta humana no próprio site.

## 2. Promessa testada

> Posso falar com o suporte e recuperar exatamente as mensagens que foram confirmadas como salvas.

## 3. Usuário primário

Síndico autenticado e conta responsável pelo atendimento humano.

## 4. Escopo

Uma conversa de suporte por usuário, condomínio e destinatário configurado. Mensagens de
texto imutáveis, envio idempotente, histórico paginado e lista privada de atendimentos.
Destinatário é a própria conta administradora indicada pelo usuário, configurada no servidor.

## 5. Fora do escopo

Anexos, acesso antes de entrar, leitura de conversas da IA, cadastro de operadores,
transferência automática de relatos, notificações externas, IA e prazo de resposta garantido.

## 6. Pré-condições

Specs 011/058/068 e ADRs 0005/0037. Sessão autenticada, destinatário único em
`SUPPORT_REVIEWER_USER_ID`, ativação explícita `ALVITRA_SUPPORT_ENABLED=true` e associação
ativa. Migração de suporte revisada/testada antes de publicar. A configuração é independente
da Spec 082; indicar a mesma conta não copia os relatos para um atendimento.
A configuração de destinatário não é permissão para ler acervo ou conversar em nome da IA.

## 7. Requisitos funcionais

### RQ-8301 — Envio e resposta explícitos

Participante inicia atendimento por mensagem; o responsável responde somente a atendimento
existente destinado à própria conta. Identificar emissor como “Você” ou “Suporte humano”,
separado da Alvitra. Abrir/fechar/digitar não envia. Recusar mensagem vazia, acima do limite,
ID inválido e chave reaproveitada com conteúdo diferente. Repetição idêntica não duplica.

### RQ-8302 — Privacidade e isolamento

A preparação positiva conserva `synthetic-only`: somente participantes permitidos no
manifesto persistente vigente e até sua validade. Ausência de manifesto, expiração ou
participante não listado bloqueiam o canal. Não ampliar a coleta para contas reais por flag.

Revalidar identidade e associação no servidor e na persistência. Outra conta/condomínio,
destinatário diferente ou revogação impedem leitura/envio. O responsável lê somente os
atendimentos explicitamente destinados a ele, sem receber documentos, nomes de moradores,
perguntas ou respostas da IA automaticamente. Não registrar texto em logs.

### RQ-8303 — Persistência e recuperação

ACK exige COMMIT no destino persistente; falha conserva rascunho e chave para retentativa.
Conservar ordem estável, paginação limitada e acesso após recarga/processo novo. Não
reaproveitar RAM como persistência em produção. Ambiente sem configuração não promete
entrega; demonstração em memória indica volatilidade.

### RQ-8304 — Interface sobre a conversa

Entrada “Suporte” no menu, painel com retorno à conversa, histórico e campo de mensagem.
Conta responsável vê atendimentos privados e responde pelo mesmo painel. Não abrir acervo,
criar condomínio ou alterar permissões para atender. Atualizar mensagens exige apenas leitura.
Troca de usuário/condomínio cancela requisições e não mostra dados da seleção anterior.
A composição preserva a avaliação por mensagem e a pesquisa pública já existentes.
Suporte e relatos mantêm capacidades, rotas e caixas próprias, sem copiar mensagens entre eles.

## 8. Contratos

Mensagens têm ID, atendimento, emissor, texto e data do servidor. O navegador não escolhe
destinatário, dono ou autoria. Histórico em páginas de até 50; lista de até 50 atendimentos,
sem total global. Erros 400/401/403/404/409/503 com redação sem conteúdo privado. Respostas
HTTP `no-store`. Não há transporte externo, IA, ferramentas, anexos ou envio automático.

## 9. Requisitos não funcionais

RLS forçada nas duas tabelas, sem UPDATE/DELETE para runtime/worker; entrada parametrizada,
escopo servidor e nenhum segredo no cliente. Zero acesso cruzado e zero chamada de IA.
Retenção/exportação/exclusão e reaplicação após restore integram a liberação real; acesso
expirado não apaga silenciosamente o histórico nem reabre permissões após restauração.

## 10. Critérios de sucesso

Mensagem e resposta recuperáveis, replay sem duplicata, falha explícita, revogação e
isolamento exercitados. Testes locais não substituem prova PostgreSQL/restart/restore,
revisão completa e CI do commit a publicar nem aprovação da política real.

## 11. Questões em aberto

Horário de atendimento, substituto, confirmação privada da conta destinatária e comprovação
no destino. Categoria “todos os documentos” não remove limites de formatos e autorização
por quem envia; classificação documental é tratada nas specs de leitura.

## Gate para mudar o status

Exigir aceitação/rastreabilidade, testes aplicáveis, revisão completa, CI e prova persistente
da candidata. Dados reais continuam bloqueados até os gates da Spec 011.
