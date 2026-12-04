# UI React de envio grande — navegador sintético

Preparação em cópia isolada da API691a13/cliente690230. O delta altera somente script,
fixture HTTP, comando, documentação e workflow; nenhuma fonte de produção foi alterada.

## Lacuna e resultado

Os97 testes de cliente existentes, incluindo funções extraídas do App, não eram um gate de
navegador. Este complemento monta o App React real com Vite e Chromium pelo helper
`serveSyntheticBrowser` existente. Usa respostas HTTP sintéticas explícitas, assets servidos
por Playwright route.fulfill e nenhuma porta escutando. Não cria framework ou dependência.

Comando: `pnpm run test:documents:large:browser`. Exige Playwright/Chromium já instalados
pelas variáveis de teste existentes; instalação e rede não são executadas pelo script.
O job document-preview já provisiona seu navegador e passa a executar este comando junto
dos seis gates anteriores. Artifacts adicionais são apenas PNG/result.json/failure.json,
sem os PDFs de entrada, assets compilados ou arquivos de configuração.

## Casos exercitados

| Caso | Verificação na UI e no transporte simulado |
|---|---|
| Capacidade expirada | File>25MiB rejeitado, texto mantido e nenhum POST. Não eleva default. |
| A depois B, resposta B antes A | Mesma metadata e bytes distintos; resposta antiga válida não substitui B. Hash dos bytes no POST é o de B. |
| Erro antigo depois B | Resposta negativa antiga não substitui seleção nem aviso de B. |
| ACK ambíguo e cancelamento | Um POST recebido pelo stub; perda de ACK ou cancelamento da espera conserva identidade. Retry explícito consulta receipt e não repete POST confirmado. |
| Documento em revisão | Catálogo needs_review impede questions e devolve a pergunta original sem perder o anexo recebido. |

O arquivo de input tem26.215.317bytes (25MiB+917), PDF sintético válido com duas páginas;
A/B têm mesmo nome/tamanho/data de modificação e diferem em um objeto não referenciado.
São arquivos reais no input do browser, sem falsificar `File.size`. Listener registra metadata;
Blob.arrayBuffer, FileReader e digest integral acima de25MiB são instrumentados para falhar.
O stub confere corpo binário, tamanho, SHA, título, condomínio, chat e requestID, sem política
ou hash de autorização enviados pelo navegador. O SHA é calculado só no processo de teste.

Quatro cenários passaram no Chrome158.0.8127.89 local headless, com0 leituras integrais
instrumentadas,0 perguntas e0 chamadas externas. Cada cenário de envio teve um único POST
e um GET receipt na tentativa explícita posterior. Build do App/Vite e execução real ocorreram;
lint ou tipos não foram tratados como prova do navegador.

O primeiro harness falhou por duas rotas auxiliares ausentes nos stubs; foram completados
os GETs document-proposals/chat-condominiums. Nenhuma fonte ou asserção do produto foi
alterada para produzir o resultado. Não houve EACCES no processo do browser nesta execução.

## Limites

Os stubs assumem commit/receipt e catálogo needs_review. Esta prova valida cliente React,
File/input, cancelamento local e chamadas/estado; não certifica Fastify, socket/reverse proxy,
materialização bytea, persistência, SQL/RLS, RSS/heap do cliente/destino ou qualidade OCR.
Não conclui AC8610/8622 nem o piloto publicado. O130MB continua com287 páginas pendentes.
Cancelamento exercitado ocorre após o stub receber os bytes e antes do ACK: não promete
exclusão do original nem comprova interrupção do ingresso antes do commit.

Tipos focados, lint, formatação e leitura da configuração CI são gates próprios. O delta
depende de revisão independente e de repetição na árvore final após rebase com main39;
não altera o parecer API/core691a13 nem o parecer separado do cliente690230.
