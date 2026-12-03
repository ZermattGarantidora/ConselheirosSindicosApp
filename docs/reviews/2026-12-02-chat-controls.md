# Controles contextuais da conversa — 02/12/2026

Base: `20129ae06818b171e9cbe39a149b697aab0c29ac`. Os 1.423 blobs da base foram
conferidos antes da edição em candidata separada; alterações das outras frentes foram preservadas.

## Comportamento

Spec 082/RQ-8201 e AC-8201/8208: saudações e cadastro (`setup`), mensagens do usuário e
bolhas ainda sem vínculo canônico não exibem avaliação nem consultam feedback. Respostas,
abstenções e comentários documentais registrados mantêm Correto/Incompleto/Incorreto, agora
com controles discretos e área de toque móvel. O servidor e avaliações anteriores não mudam.

Spec 073/RQ-7301 e AC-7361: “Criar e revisar documentos” fica no menu de documentos.
Não há botão permanente nem formulário vazio ao entrar. O editor contextual abre pelo pedido
manual ou seleção de resposta/rascunho, tem título, foco e Fechar; nova seleção pode reabri-lo.
Abrir garante a existência autorizada da conversa, sem salvar documento ou chamar modelo.
Trocar chat descarta as seleções locais. Confirmação por versão e PDF permanecem independentes.

Revisão integral do diff pelo autor: sem P0/P1 identificado. Não equivale à revisão independente
exigida antes de merge. Não altera banco, credenciais, modelos, dependências, limites ou dados reais.

## Validação local

| Gate | Evidência |
|---|---|
| Focados | 66 testes aprovados em oito arquivos, inclusive elegibilidade por tipo e vínculo. |
| Unitários globais | 3.307 testes em 249 arquivos; statements/branches/functions/lines 85,89/82,56/90,69/87,71%. |
| Navegador de avaliação | Desktop/celular: abertura sem avaliação, menu/editor/fechamento, GET de rascunhos autorizado na conversa nova, zero gravação documental ao abrir, relatos, ACK perdido, recarga, histórico, XSS e nova conversa. |
| Navegadores documentais | Autoria geral, financeiro de 300 páginas e melhoria do original: proposta, edição, confirmação, PDF, recarga, recusa e isolamento aprovados, sem IA externa. |
| E2E locais | 246 aprovados; 37 em três arquivos bloqueados por `connect EACCES` ao loopback do ambiente. Não foram enfraquecidos nem considerados aprovados. A suíte integral deve passar no CI antes do merge. |

Os navegadores documentais usam os mesmos componentes e Fastify por injeção, com assets do
build real. `synthetic-browser-fixture.ts` substitui sockets bloqueados e mantém a simulação
de ACK perdido com execução no servidor antes de abortar a resposta; retry passa pelo mesmo
roteamento. Nenhum pacote é instalado. Relatos e todos os insumos são fictícios.

Formatação, lint, tipos, visão, scanner e builds devem acompanhar a candidata final no CI.
Integração/publicação somente após checks e revisão exigidos por `AGENTS.md` e
`docs/quality/quality-gates.md`; esta evidência local não declara a correção publicada.
