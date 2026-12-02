# Conciliação da PR 29 com avaliação e pesquisa — 01/12/2026

## Causa e resolução

A main recebeu a PR 28 depois da preparação da PR 29. O head de suporte
`63e2d7b06992057130dc2e1dc6801d456227c8b5` já tinha CI aprovado, mas passou a
conflitar com a main `a3f80dc803dfa60c72faf7fe8bdb1abd343325c8`.

Conciliados `.env.example`, composição da API/servidor, App, CSS e comandos do pacote.
Os blocos completos de registro, efeitos, painéis e botões foram preservados separadamente:
suporte, avaliação e pesquisa não substituem uns aos outros. A diferença de fim de linha
do wrapper PowerShell foi conferida contra a base; a main não tinha mudança semântica nele.
Permanecem os comandos de feedback/pesquisa e os três de suporte. Não houve exclusão de
arquivos, reset, limpeza ou alteração do checkout compartilhado de outras frentes.

## Regressão e validação

A spec e AC-8305 foram atualizados antes das regressões. Startup persistente verifica
simultaneamente gateway público, destinatários e stores duráveis de suporte/avaliação, sem
chamada externa ao iniciar. O E2E de suporte verifica as capacidades dos dois canais e
prova que enviar suporte não cria relato de avaliação nem abre sua caixa ao participante.

Validação local na candidata isolada:

- 36 testes de suporte, 65 de feedback e 43 de pesquisa/startup/E2E aprovados;
- tipos, formatação dos arquivos afetados, lint e gate de visão com 84 specs aprovados;
- scanner sem padrão conhecido de segredo;
- dois ensaios de navegador desktop/celular aprovados: feedback no App e suporte humano,
  incluindo digitar sem enviar, cancelamento, ACK perdido, replay e ausência de duplicatas;
- zero chamadas externas/IA nos ensaios e nenhum dado real em fixtures ou registros.

O CI conserva check completo, auditoria, E2E, builds/runtime e SQL do feedback. Acrescenta
o comando guardado já existente `test:support:postgres` no job PostgreSQL: usa imagem
pgvector já obtida pelo serviço, cria seu próprio container/banco sintético com labels,
marcador e confirmação, limpa o ambiente do subprocesso e não consulta `.env` ou destino
operacional. Conserva suas guardas, login restrito, RLS, nova instância/pool e revogação.
Os resultados completos do CI devem ser conferidos no novo head antes da integração.

Os espaços finais de Markdown já presentes na proposta de suporte são quebras de linha
intencionais; não são marcadores de conflito nem mudança de comportamento. Foram preservados.
As mudanças da main foram preservadas integralmente; não se alterou lockfile/dependências.

## Limites

Esta correção não ativa suporte, relatos, destinatários, usuários, permissões, migrations
operacionais ou publicação. O suporte mantém manifesto sintético, prazo, autorização atual,
RLS e negação por padrão. Documentos/conversas da Alvitra não são copiados para os canais.
A revisão do autor da resolução não substitui revisão independente do head atualizado.
Nenhuma política de proteção ou aprovação de merge foi contornada.
