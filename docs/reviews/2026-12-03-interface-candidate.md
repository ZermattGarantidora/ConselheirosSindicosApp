# Interface — candidata isolada de 03/12/2026

**Estado:** implementação local conciliada e verificada; sem merge ou publicação.
**Base remota:** `9a089d84b1cf3b7f630a23b657912728d339e3a9`.

## Escopo

Continuação dos ajustes solicitados em 02/12: acabamento dos botões, Perfil equivalente às
alternativas documentais, recuperação de leitura da avaliação e controles contextuais do chat.
Respostas/documentos/histórico vinculados continuam oferecendo Correto/Incompleto/Incorreto;
setup e bolhas provisórias não exibem controles nem consultam feedback. O editor abre pelo
menu ou seleção explícita, com foco e Fechar. Trocar de chat limpa a seleção local. Revisão,
confirmação da versão exata, fontes e PDF preservam os contratos anteriores.

A conciliação usa snapshot de 1.470 blobs conferidos por SHA-1 Git contra a árvore remota.
Preserva suporte compartilhado, autoria hospedada e visualização Word/PDF das PRs 30–36.
O checkout original não foi editado. Os conflitos de documentação foram resolvidos conservando
os critérios administrativos e de manifesto. O critério contextual antigo AC-7361 passou a
**AC-7365**, pois a main já usa AC-7361–7364 para autoria hospedada; o registro histórico de
02/12 mantém sua identificação original.

Specs 044/RQ-4406, 082/RQ-8201 e 073/RQ-7301, aceitações e rastreabilidade foram conciliadas.
Briefing completo e diretriz competitiva lidos: mantém chat principal, capacidades autorizadas,
isolamento e confirmação; sem novo módulo, provedor, dependência ou custo de IA.

## Verificação desta candidata

| Gate | Resultado de 03/12 |
|---|---|
| Testes focados | 71 aprovados em oito arquivos: suíte `tests/vitest.message-feedback.config.ts`, `--maxWorkers=1`. Inclui timeline, mensagens, journal/store, UI e E2E de feedback/auditoria. |
| Tipos, lint e formatação | Typecheck global e lint/formatação dos arquivos afetados aprovados, usando binários já instalados. |
| Visão | Gate estrutural aprovado para 85 specs; leitura semântica do autor feita. |
| Build | Build web aprovado. |
| Segurança | Scanner dos fontes da candidata sem padrões conhecidos; nenhum segredo ou dado real acrescentado. |
| Botões no navegador | 85 declarações em 12 TSX, temas claro/escuro e larguras 320/1280. Perfil, variantes, hover/foco, erros e textos longos conferidos. |
| Avaliação/editor | Abertura sem controles de setup, editor pelo menu, Fechar, troca de chat, erro 503 de leitura/retentativa sem POST, relato explícito, replay e recuperação aprovados. |
| Autoria geral | Proposta, fontes, ACK perdido, edição, confirmação separada, PDF e recuperação aprovados. |
| Financeiro | Fluxo sintético de 300 páginas, suporte parcial, edição, PDF, recuperação e isolamento aprovados. Não é prova do arquivo pesado de 399 páginas. |
| Melhoria de original | Análise, oferta, aceite/recusa, revisão, PDF, recuperação, original intacto e isolamento aprovados. |
| Suporte | Texto não envia sozinho, resposta humana, ACK perdido/replay e desktop/celular aprovados. |

Seis ensaios de navegador, somente dados inventados e zero requisições externas. Playwright e
Chrome já instalados foram reutilizados com perfil efêmero/headless, sem downloads. Capturas do
Perfil nos dois temas, retry e editor móvel foram inspecionadas. A auditoria estática dos 85
pontos não se apresenta como cobertura de todos os estados React; os fluxos reais acima a
complementam. O auxiliar de navegador usa componentes/API reais por injeção Fastify e assets
compilados, sem abrir sockets nem ler `.env`; ACK perdido executa a operação antes de abortar
a resposta e conserva a verificação de idempotência.

Os ensaios de autoria emitiram avisos sobre a pasta de fontes padrão
PDF.js ausente no caminho relativo da cópia isolada. A extração de conteúdo, afirmações e PDFs
passaram; esse aviso não é promovido a prova de fidelidade de fontes/layout de qualquer PDF.
Junction de dependências foi negada pelo ambiente; os módulos existentes foram resolvidos por
ancestralidade. Nenhum limite, timeout ou assertiva foi alterado para aprovar testes.

Resultados detalhados em `.local/button-styles/browser-24260/result.json`,
`.local/message-feedback/browser-22024/result.json`, `.local/general-authoring/browser/result.json`,
`.local/financial-flow/20261118/browser/result.json`, `.local/authoring-originals/browser/result.json`
e `.local/support-chat/browser-3504/result.json`, relativos à candidata isolada.

## Limites e próximos gates

Gates globais/cobertura não foram executados nesta rodada concorrente. Não reaproveitar as
métricas antigas dos registros de 02/12 como aprovação deste diff. Antes de merge, executar
check completo/cobertura >=80% nos quatro indicadores, E2E aplicáveis e CI contra a revisão
efetiva; revisão independente do diff inteiro continua pendente. O autor revisou o diff sem
identificar P0/P1, o que não equivale à aprovação independente.

Nenhuma configuração operacional, conta/código real, banco, migration, manifesto, chamada paga,
plano ou documento real foi alterado. A autorização sintética vencida não foi renovada.
Publicação/ativação e prova no aplicativo hospedado continuam separadas desta preparação local.
