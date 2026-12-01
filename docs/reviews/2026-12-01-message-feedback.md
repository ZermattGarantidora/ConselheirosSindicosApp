# Avaliação por mensagem — candidata de publicação de 01/12/2026

## Atualização da PR 28 após a integração da pesquisa pública

A main avançou para `5c8898f718921a37017d3eab7af32a10ae78e7b1` com a PR 27.
Isso causou conflitos textuais em `package.json` e `docs/quality/traceability.md`:
as duas frentes acrescentaram comandos e registros no mesmo ponto. Os testes anteriores
estavam verdes; o erro era a impossibilidade de integrar o branch desatualizado.

A resolução conserva os comandos de feedback e pesquisa e ambas as rastreabilidades.
O merge também conserva as duas injeções do servidor, sem remover conteúdo da main.
A regressão AC-8206/8401 confirma simultaneamente pesquisa pública, destinatário sintético
configurado e store durável de feedback no startup persistente, sem chamadas externas no startup.
Foram aprovados localmente 65 testes focados de feedback e 43 de pesquisa/startup/E2E,
typecheck, formatação dos arquivos afetados e gate de visão (83 specs). CI completo/SQL
serão repetidos no novo head. Nenhuma migration operacional, deploy ou mudança de permissões.

O titular confirmou que a conta administradora ainda será criada; a recepção permanece
preparada e sem destinatário ativo até essa criação. A aprovação deve cobrir a revisão
atualizada conforme a proteção do GitHub e a política de merge. As evidências abaixo
registram a candidata anterior e não substituem os gates da atualização.

**Estado:** validação técnica aprovada; revisão independente e publicação pendentes.
**Base:** c834e881f31aa985e18546c8812453e34b6b4b1e.
**Candidata funcional testada:** dd74b1857b95179c75ecb0981297cbf6a1f6e84d.
**Tree conferida local/remoto:** 194d052a22bad617bc3c14a1351b78ecfcb05f6a.
**PR:** https://github.com/ZermattGarantidora/ConselheirosSindicosApp/pull/28
**CI:** https://github.com/ZermattGarantidora/ConselheirosSindicosApp/actions/runs/46729194814

## Comportamento e revisão da implementação

Spec 082 e ADR 0054. Correto/Incompleto/Incorreto em mensagens concluídas atuais e recuperadas,
inclusive cadastro, documentos e oferta editorial. IDs do journal vinculam a avaliação exata;
cada página recuperada conserva seu escopo original. Campo de 500 caracteres, Enviar relato,
Cancelar e confirmação depois do COMMIT. Digitação, fechamento e troca de contexto não enviam.
Perda do ACK admite repetição explícita com mesma chave sem duplicação; payload divergente é 409.

Reutiliza classificações e estende answers, sem duplicar feedback nos modelos antigos. Caixa
privada contém somente comentário deliberado e referências opacas. Recepção por sessão e UUID
de servidor, sem inferir administrador pelo papel de condomínio. RLS forçada, SELECT/INSERT
somente na nova tabela, escopo validado no journal e na transação de gravação, FK em cascata,
sem leitura adicional de mensagens/documentos/fontes. Não há IA, e-mail, WhatsApp ou correção
automática. A revisão do autor inspecionou todo o diff funcional/configuração/testes e o código
ao redor: nenhum P0/P1 identificado. Isso não é revisão independente nem aprovação de merge.

## Resultados executados

| Gate | Resultado |
|---|---|
| Focados | 65 testes em 8 arquivos aprovados |
| Unitários da candidata isolada | 3.242 testes em 245 arquivos aprovados localmente e no CI |
| Cobertura CI statements/branches/functions/lines | 85,81% / 82,33% / 91,08% / 87,61% |
| Check completo CI | formatação, lint, tipos, cobertura, 82 specs e scanner aprovados |
| E2E CI | 278 testes em 48 arquivos aprovados, inclusive HTTP real |
| Evals determinísticos do CI | sintéticos, documentais e contratos de replay aprovados; sem IA |
| Build web/API e runtime compilado | aprovados no CI |
| PostgreSQL/RLS | job feedback-postgres aprovado, ID 142935565467 |
| Navegador Chrome desktop/celular | aprovado, histórico, cancelamento, ACK perdido, XSS e caixa privada |

O job SQL reutilizou o gate guardado existente, criou banco novo em serviço pgvector:pg17
descartável com marcador synthetic-local-only, aplicou a sequência publicada mais 047 e executou
a matriz RLS. O caso AC-8203–8207 confirmou persistência em novo adaptador, replay e conflito,
outro usuário/chat/condomínio, ausência de UPDATE, revogação e cascata. O destinatário leu o
relato sem ler journal ou documentos. Artefato feedback-postgres-d68ab654dddb8bffd4af9eb2e94f1816115c002f,
ID 15531597196. Nenhum banco operacional foi usado pelo teste.

No host, Docker/loopback são bloqueados. A validação SQL/HTTP foi concluída no CI, sem remover
guardas ou enfraquecer testes. Gates locais usaram os binários existentes, sem instalar ou
alterar lockfile. Provas locais em .local/message-feedback/release-20261201/ConselheirosSindicosApp-main/.local/.
A primeira prova de navegador isolada antecedeu a cópia final do CSS; o cenário foi repetido
com o CSS da candidata antes da apresentação. Não houve exclusão de produção para cobertura.

## Destino e impedimentos concretos

Render observado em c834e881; Supabase observado com migrations até 045. Nenhuma migration,
configuração de permissão, merge ou deploy desta fatia foi aplicado no destino.
A identidade administrativa configurada localmente não existe no banco publicado, nem por ID
nem por auth_subject. O usuário foi consultado apenas pelo nome no Perfil para resolver a conta
atual; nenhum ID, credencial ou dado de conversa entrou nesta evidência pública.

O GitHub confirmou todos os checks verdes e merge bloqueado: exige ao menos uma revisão
aprovada por pessoa com acesso de escrita. Não se contornou a proteção nem se aprovou a própria PR.
A revisão deve abranger a revisão final, inclusive esta atualização documental, conforme
docs/quality/merge-policy.md e AGENTS.md. CI deve passar também no head final antes de integrar.

## Publicação após os gates

1. Conferir univocamente a conta destinatária atual e sua situação ativa. Não cadastrar conta
   nem conceder membership para resolver o encaminhamento. Configurar somente FEEDBACK_REVIEWER_USER_ID
   no serviço web, em configuração privada; a variável vazia mantém relatos negados por padrão.
2. Obter aprovação independente da PR final e checks verdes; integrar sem bypass.
3. Aplicar somente 047_message_feedback.sql no destino verificado, registrando o nome em
   app.schema_migrations. Não executar o migrador amplo do checkout compartilhado: 046 de
   orçamento e 048 de suporte pertencem a outras decisões e não fazem parte desta candidata.
4. Publicar o commit integrado no web Render com deploy manual; não alterar worker, orçamento,
   credenciais, manifestos ou política de dados. Confirmar saúde e commit observado.
5. Usar mensagem sintética já existente para salvar um relato FICTÍCIO e conferir o recibo na
   conta destinatária, recarga, Correto fora da caixa, e negação para outra conta. Sem gerar
   mensagem por IA, copiar documentos ou apagar histórico para fazer o ensaio.

Rollback de aplicação: voltar ao commit web anterior e desabilitar o destinatário. Conservar
a tabela aditiva e seus recibos privados; não usar DROP/TRUNCATE. A versão anterior é compatível
com a presença da tabela; problema SQL exige forward-fix revisado. Não ampliar acesso ao acervo.
O piloto continua 20 síndicos por 45 dias, apresentação em 04/12/2026 e início após validação;
Supabase contratado no início, sem contratação nesta fatia. Sem teto financeiro definido;
minimizar consumo preservando qualidade. FAQs/slide e outras frentes foram preservados.
