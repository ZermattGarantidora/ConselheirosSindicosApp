# Preparação do executor de backup — 03/12/2026

**Estado:** candidata local testada; revisão independente, CI, publicação e operação pendentes.
Base: main `9a089d84b1cf3b7f630a23b657912728d339e3a9`, snapshot separado de 1.470 blobs
conferidos com o GitHub. O checkout original permaneceu intacto. Briefing completo, Spec 070,
ADRs 0042/0057, diretriz competitiva e gates foram lidos antes da implementação.

## Mudança e limites

RQ-7008/AC-7017–7020 detalham preparação sem efeitos e composição sintética do ciclo.
O comando `pilot:backup:prepare` lê somente o JSON explícito, recusa formato/limites/flags
divergentes e apresenta as sete pendências operacionais. Referências preenchidas nunca
autorizam ativação. Não há leitura de `.env`, conexão, login, SQL, cron ou upload.

O ciclo usa adaptadores explícitos exclusivos de fixture local. Exige confirmação e marcador
antes do primeiro efeito, lock exclusivo, snapshot fresco, vínculo com a cifra e conferência
de identidade/hash/tamanho/relógio antes do recibo. Campos não previstos são recusados.
Falhas retornam somente etapa e estado genéricos; entrega sem confirmação é incerta e não
é repetida automaticamente. Uma falha na liberação do lock impede conclusão bem-sucedida.
O resultado permanece `activationAuthorized=false`, inclusive com cópia íntegra.

Foi reutilizada a cifra AES-GCM/RSA da PR 33; nenhuma dependência/provedor ou chave real foi
criada. O teste de composição cifra, copia, confere e decifra bytes inteiramente inventados em
temporário local. Isso não valida snapshot PostgreSQL, transporte Drive, RLS, recuperação do
acervo, RPO/RTO, capacidade ou operação publicada. Os guardas de restauração local não mudam.

## Validação executada

- 109 testes da suíte focada aprovados, incluindo regressões anteriores da cifra/frescor,
  concorrência de dois ciclos, falhas em cada etapa, respostas divergentes e entrega tardia.
- Cobertura focada statements/branches/functions/lines: **94,46/93,78/100/98,24%**.
  Nenhuma exclusão de produção foi acrescentada. O wrapper de entrada da CLI mantém três
  linhas sem cobertura no processo pai; testes cobrem o resultado público de sucesso/erro,
  e a execução real do comando também foi observada, sem atribuí-la à cobertura do pai.
- Typecheck global e lint dos quatro arquivos TypeScript novos aprovados.
- Formatação dos fontes novos e package.json aprovada; `git diff --check` aprovado.
- Gate estrutural de alinhamento: 85 specs aprovadas. Revisão semântica do autor conservou
  briefing §§8–10 e 12–14, conversa como produto e limites operacionais explícitos.
- Scanner original executado na candidata isolada: nenhum padrão conhecido encontrado.
- CLI real executada com JSON de preparação vigente: plano com sete pendências,
  `configurationComplete=false` e `activationAuthorized=false`; nenhuma conexão ou ativação.

Comandos foram executados pelos binários locais já instalados para evitar instalação
implícita do pnpm. Não houve IA paga, acesso a credenciais/arquivos reais, conexão ao banco,
container, modificação de serviço ou envio externo. Logs e cobertura ficam na pasta privada
da rodada. Não foram executados check/cobertura global, E2E completo, PostgreSQL/restore ou CI;
os gates aplicáveis à candidata integrada continuam necessários antes de merge.

## Publicação e decisões

O GitHub confirmou o merge das PRs 30–36. A revisão publicada não pôde ser observada: falha
DNS local e ferramenta web sem acesso. Não se concluiu indisponibilidade do serviço.
O runbook `docs/release/publishing-backup-2026-12-03.md` enumera os checks/configurações por
capacidade e o roteiro até cópia e restauração observadas. Nenhuma decisão foi preenchida
com aprovação presumida. Custódia, retenção, executor e autenticação restrita permanecem
pendentes; o manifesto anterior venceu em 02/12 às 20h59min59s de Brasília.

A revisão do autor cobriu todo o delta de código, testes, config, comandos e documentação;
não identificou P0/P1 nessa leitura. Este registro não substitui revisão independente do
diff mais recente e não autoriza merge, publicação, dados reais ou operação remota.
