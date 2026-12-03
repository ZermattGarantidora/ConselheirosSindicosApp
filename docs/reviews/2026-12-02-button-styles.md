# Acabamento dos botões — 02/12/2026

Pedido: procurar e corrigir botões sem CSS na Alvitra. Spec 044/RQ-4406 e AC-4409.

## Alteração

O cliente só definia fonte e cor globais, deixando ações sem classe com acabamento nativo:
novas tentativas, paginação do histórico/biblioteca/relatos, visualizador e editores documentais.
A base `:where(button)` define borda, fundo, espaçamento, cursor, quebra de palavras, hover e
indisponibilidade com especificidade zero. Reutiliza o foco visível existente. Tokens próprios
dos temas preservam o acabamento das variantes. Ícones mantêm suas dimensões e padding zero;
Fechar não quebra no cabeçalho móvel. A saída mantém texto branco sobre vermelho no modo escuro,
inclusive ao passar o ponteiro; o grupo de cores de alertas não prevalece sobre esse botão.

Não altera handlers, permissões, confirmações, provedores, capacidades ativas ou persistência.
Alterações preexistentes do checkout foram preservadas. Revisão do diff desta tarefa contra
cópias anteriores à edição, incluindo teste e documentação: sem P0/P1 identificado pelo autor.
Não equivale à revisão independente exigida antes de merge.

## Validação

- Auditoria de navegador: 85 declarações de botões em 12 arquivos TSX, temas claro/escuro,
  320/1280 px, ações sem classe, estados, dimensões de variantes e textos longos. Antes da
  correção reproduziu acabamento nativo. Usa ancestralidade HTML estática extraída do AST;
  não declara cobertura de todos os estados React ou ativa capacidades posteriores.
- Navegadores reais com dados fictícios: avaliação/relatos, suporte e autoria documental
  aprovados; recursos locais interceptados, sem IA ou chamadas externas. Inspeção das capturas
  do editor móvel e da amostra de controles nos dois temas.
- Unitários: 3.462 testes em 253 arquivos aprovados. Cobertura statements/branches/functions/lines:
  85,98/82,66/90,76/87,76%. A primeira execução paralela excedeu 5 s em oito casos de IO;
  repetição integral com `--maxWorkers=2` passou sem alterar timeout, testes ou asserções.
- Formatação global, lint e tipos aprovados. Gate de visão: 85 specs aprovadas.
- Build web aprovado. Scanner original aprovado em snapshot de 1.470 arquivos rastreados ou
  não ignorados pelo Git, sem padrões conhecidos; artefatos locais ignorados não entram nessa prova.

O Corepack tentou baixar pnpm 11.19.0 e falhou com DNS; os passos foram executados pelos binários
locais instalados, com a mesma configuração. O scanner inicial encontrou um asset removido pelo
build simultâneo. A segunda varredura integral dos artefatos locais foi interrompida e substituída
pelo snapshot dos fontes atuais, sem mudar os padrões do scanner. O `git diff --check` dos
arquivos da tarefa passa; o global aponta quatro espaços finais preexistentes na aceitação da
Spec 026, fora desta tarefa. Alterações concorrentes de build da API e pesquisa web foram
identificadas nos documentos compartilhados e preservadas; não fazem parte desta revisão.

Evidências temporárias em `.local/button-styles/`, `.local/message-feedback/`,
`.local/support-chat/` e `.local/general-authoring/browser/`. Publicação e CI remoto não executados;
este registro não declara alteração no aplicativo hospedado nem aprovação para merge.

## Continuação — Perfil com o mesmo estilo das alternativas abaixo

Pedido adicional de 02/12: Perfil estava com fonte de 12 px, sem borda/fundo, menor e sem as
margens das alternativas documentais de 13 px. Os seletores `documents-profile-button` e
`library-expand-button` agora compartilham as mesmas regras, inclusive no tema escuro.
Relatos e Suporte, quando autorizados, continuam usando essa mesma apresentação. Nenhum handler
ou permissão foi alterado; a tela interna do Perfil continua acessível pelo mesmo botão.

A regressão de AC-4409 reproduziu a diferença antes da correção e compara estilos computados,
dimensões e hover de Perfil, Criar e revisar documentos, Melhor visualização e Balancetes em
320/1280 px nos dois temas. Auditoria dos 85 pontos e navegador real de avaliação/menu/editor
aprovados; capturas em `.local/button-styles/browser-29320/` e fluxo em
`.local/message-feedback/browser-15344/`. Formatação, lint e visão aprovados. A suíte unitária
anterior não foi repetida: esta continuação altera apenas seletores CSS e a regressão visual.
Revisão integral do incremento sem P0/P1 identificado pelo autor; publicação continua pendente.

## Continuação — ação de recuperar avaliação após erro

Captura do usuário mostrou a ação de recarregar a avaliação com acabamento incompatível.
No cliente local, esse estado era um link sublinhado; agora `.feedback-error button` define
borda, raio, fundo, cor e espaçamento de botão secundário pelos tokens dos dois temas, com hover
explícito. A captura usa o rótulo “Recarregar avaliação”; este cliente usa “Tentar novamente”.
Esta alteração visual não modifica o GET, o salvamento ou a causa de uma eventual falha remota.

A auditoria estática anterior não substituía a verificação deste estado de erro no componente.
`verify-message-feedback-browser.ts` agora força erro 503 no GET das três avaliações, verifica
mensagem, botão, hover, foco por Tab/Shift+Tab e área de toque em 320/1280 px nos dois temas,
depois libera a leitura, aciona a nova tentativa e comprova recuperação e zero POST. O teste
reproduziu a diferença antes do CSS e passou depois. Capturas inspecionadas em
`.local/message-feedback/browser-19988/feedback-retry-*.png`. Auditoria dos 85 pontos repetida
em `.local/button-styles/browser-11344/`; 66 testes focados, formatação, lint, tipos, visão e
build web aprovados. Revisão integral deste incremento sem P0/P1 identificado pelo autor.
Publicação não executada nesta tarefa.
