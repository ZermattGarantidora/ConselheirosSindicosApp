# Consulta de códigos e preparação dos acessos — 03/12/2026

## Candidata e escopo

Base remota confirmada: `9a089d84b1cf3b7f630a23b657912728d339e3a9`.
Snapshot de 1.470 blobs conferido pela frente de interface contra essa main; cópia
isolada em `.local/parallel-20261203/acessos/candidate`. O checkout compartilhado foi
usado somente para recuperar a fatia da consulta e permanece intacto.

RQ-6807 / AC-6822 da Spec 068: `npm run access:show` recupera códigos existentes,
sem criar/rotacionar credenciais, revogar sessões ou expor endpoint. Usa segredo
estável, PostgreSQL com TLS remoto verificado, seleção explícita, transação READ
ONLY, app_runtime, SQL parametrizado, timeout e ROLLBACK. A saída só ocorre depois
da consulta inteira; conta sem credencial é indicada sem provisionamento.

A documentação de 02/12 foi portada somente no escopo correspondente. Acrescentado
o roteiro `docs/release/access-readiness-2026-12-03.md` para seis sessões
administrativas, vinte síndicos, listas plurais, históricos e negativas. Não
duplica o backend/migrations das PRs 28–30 nem concede administração do acervo.

## Validações executadas na candidata

- 18 testes focados de consulta, credenciais e sessões aprovados. Incluem arquivo
  do cofre sintético inalterado, sessão preservada, conta sem código junto de uma
  conta válida, seleção inválida, segredo errado e falha tardia sem resultado parcial.
- Cobertura do módulo novo: statements 100%, branches 97,22%, functions 100%,
  lines 100%; relatório exclusivo em `../gates/coverage` da frente.
- 68 testes existentes de relatos, suporte, guardas e contratos PostgreSQL
  aprovados com mocks, sem banco remoto.
- 12 testes adicionais da CLI de emissão sintética e dos E2E de acesso,
  abuso e continuidade aprovados, sem dados reais ou provedor externo.
- Typecheck global aprovado após corrigir a tipagem dos dois novos mocks, sem
  enfraquecer asserções ou alterar código de produção por causa do teste.
- Formatação e lint dos três arquivos de código e package.json aprovados.
- Gate estrutural aprovado para 85 specs. Briefing atual lido integralmente;
  fatia respeita §§6–7 (código operacional/Perfil), §10 (segredos e isolamento) e
  §§13–14 (retorno autorizado e validação), sem WhatsApp, novo provedor ou painel.
- Compilação da API por TypeScript com `--project tsconfig.api.json` aprovada,
  seguida da ajuda real via `npm run access:show -- --help`.
- CLI compilada conferida em processos filhos com ambiente limpo: ajuda e quatro
  negativas locais aprovadas. Sem credenciais, UUID explícito sem segredo, flag
  de mutação e DEMO_MODE recusados; stdout vazio nas falhas e canário sintético
  ausente da mensagem genérica. Nenhum código real foi consultado ou impresso.
- Scanner global da candidata aprovado e `git diff --check` sem erros.

Os binários locais já instalados foram chamados diretamente para evitar instalação
implícita. A criação de junction node_modules na cópia foi negada; não foi contornada.
Node/TypeScript resolveram as dependências já disponíveis nos diretórios ancestrais.
No Windows o build da API equivale ao passo tsc de `build-api.mjs`; o instalador
Linux do visualizador não pertence a esta mudança e não foi executado.

## Revisão e limites

Diff da fatia conferido pelo autor: nenhuma mudança em rotas, permissões,
migrations, sessão, emissão, login, planos ou configuração de destino. Sem P0/P1
identificado nessa leitura; não equivale à revisão independente do commit final.

Testes SQL reais, CI/cobertura global, revisão independente, merge, publicação e
prova operacional continuam separados. Não houve acesso a .env/cofres reais,
conexão ao banco, envio de mensagem externa, emissão/entrega de códigos ou IA paga.
O manifesto expirado em 02/12 não foi renovado; o piloto não foi liberado.

Para ativação faltam titulares/UUIDs e carteira autorizada dos participantes,
canal privado de entrega e autorização/configuração vigente do destino. Nenhuma
senha ou código deve ser enviado nesta conversa. O plano financeiro real continua
sem teto definido; esta preparação não inventa limite nem autoriza gasto.
