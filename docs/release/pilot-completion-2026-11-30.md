# Execução das fases do piloto — rodada interna de 30/11/2026

**Estado:** conversa OpenAI publicada e verificada; demais gates do piloto permanecem abertos  
**Escopo vigente:** somente equipe interna e dados inteiramente sintéticos  
**Teto autorizado:** R$100/dia global, com virada em UTC

A publicação posterior à retirada Gemini está registrada no
[relatório OpenAI no destino](../reviews/2026-11-30-openai-hosted.md). API e worker estão no
mesmo commit revisado; sessões, histórico, original, citação, replay, isolamento e orçamento
foram conferidos. A preparação visual abaixo continua sem ativação hospedada.

## Decisões e responsabilidades

O usuário pediu executar todas as seis fases e, quando perguntado pelos responsáveis de
operação, suporte, revisão de qualidade e privacidade, respondeu “eu”. Os quatro papéis foram
atribuídos ao próprio usuário. Essa indicação não preenche revisão, qualificação profissional
ou aprovação de política. Identidade e contatos reais ficam em registro privado, fora do Git.

Datas do piloto e nova validade dos testes continuam **a definir**, conforme a
[definição da fase 1](pilot-phase-1-2026-11-30.md). O manifesto atual vence em
**02/12/2026 às 20h59min59s de Brasília**. Nenhuma prorrogação foi aplicada.

## Estado por fase

| Fase | Trabalho realizado nesta rodada | O que ainda impede concluir/liberar |
|---|---|---|
| 1 — Definição | Equipe interna, PDFs textuais/digitalizados/fotos desejados, teto e datas em aberto registrados; responsáveis indicados pelo usuário. | Agenda e eventual renovação continuam a definir. |
| 2 — Recuperação e operação | Restauração integral local, reaplicação de revogações/exclusões e ciclo documental passaram em containers descartáveis. Procedimento de operação/pausa preparado. | Backup do Supabase efetivo, custódia, recuperação em cópia isolada e decisão operacional ainda precisam de prova e aprovação próprias. |
| 3 — Qualidade | Pacote de 100 cenários fictícios preparado; 50 determinísticos e 50 contratos com resposta sintética local passaram, separados da qualidade de modelo. | Captura das respostas do caminho/modelo autorizado e revisão humana ainda pendentes; zero aprovação humana registrada. |
| 4 — Dados | Matriz revisável com fatos confirmados e decisões restantes preparada. Dados sintéticos continuam sendo a única categoria permitida. | Política para documentos reais, fornecedores, retenção, exclusão e aceites não estão aprovados. |
| 5 — Ensaio | Saúde/sessões publicadas conferidas sem escrita; interface local testada com acesso, menus, 390×844, recarga e saída. Roteiro completo com limites preparado. | Jornada integral publicada em celular/computador/rede com suporte, upload e fonte precisa de execução observada; digitalizados/fotos ainda não ativados. |
| 6 — Liberação | Evidências e pendências reunidas por fase; nenhum convite ou ampliação executados. | Revisão da candidata/configuração, gates efetivos e decisão explícita de início. |

## Provas técnicas delimitadas

- Restauração local: `container-276992806cee45959b0b36443017e586`, recibo filho
  `9bcaab9e6090421380dcc14670647a30`, em `.local/pilot-operations/`. Recuperou 50 tabelas e
  1.173 objetos de catálogo, originais, histórico, sessões, fila e consumo; negativas entre
  condomínios, senhas inválidas, MFA/chave incorreta e reaplicação restritiva passaram.
- Ciclo documental com restore: `container-750feb307a2e46f8bf10df69e4b3d36f`; cópia própria,
  zero transporte externo, container encerrado. Não é cópia do Supabase.
- Verificação publicada de 30/11: `/health` e as duas sessões sintéticas existentes retornaram
  200; autenticação real e histórico durável informados. Nenhum login novo, escrita ou IA.
- Prova histórica da proposta anterior à retirada Gemini: 146 testes focados passaram; cobertura de
  statements/branches/functions/lines **96,15/95,04/100/97,54%**. A prova PostgreSQL
  `container-11b756adfc4d41509918123afd1ed6a9` conservou recibo USD anterior à migration 045,
  separou BRL e preservou RLS/negações; container encerrado.
- Repetição integral após 045 e adaptação do fence: `container-7ac5571ba3724377999aab018c18333f`,
  recibo filho `5de4f1d4b5a64e41b679c3e250d11447`; restore e reaplicação passaram, sem IA,
  com encerramento do container. O teste intermediário reprovado foi conservado e motivou a
  adaptação dos totais por moeda no plano de manutenção, sem alterar os critérios.

Os recibos originais, falhas de preparação e repetições ficam preservados em `.local/`.
Uma execução documental inicial teve 35 falhas por bloqueio de conexão loopback (`EACCES`);
a repetição autorizada com as mesmas assertivas passou **447/447**. O ensaio inicial da nova
migration identificou o nome real da constraint no PostgreSQL; a correção foi verificada em
destino novo. Não houve redução de assertivas, reset de limites ou execução remota de SQL.

## Digitalizados e fotos

A Spec 079 prepara consumo em BRL com OCR OpenAI e fotos JPEG/PNG como PDF de uma página,
sem novo SDK. O OCR Gemini proposto foi retirado antes de integrar, conforme Spec 080. A migration 045 foi exercitada somente localmente. O startup publicado
continua negando esse transporte. Ainda são necessários ligação de worker/manifesto,
autorização por upload/membership, privilégios mínimos, tarifa conservadora e validação
visual no destino revisado. Não é apenas habilitar uma variável no Render.

## Revisão humana e decisão final

- [Revisão dos 100 cenários](../quality/pilot-2026-11-30-human-review.md).
- [Decisões de dados e operação](../security/pilot-2026-11-30-decisions.md).
- [Ensaio geral](../quality/pilot-2026-11-30-rehearsal.md).

Nenhum desses materiais representa aprovação ou aceite em nome do usuário. A publicação de
uma candidata nova exige revisão do diff e CI no commit efetivo; resultados locais focados
não substituem cobertura global, testes de integração ou decisão final. A preparação não
agenda sessões, envia convites, cria usuários externos nem amplia acesso a dados reais.

## Correção de provedor — 30/11/2026

O usuário reafirmou a retirada definitiva da Gemini. O PR 25 voltou para rascunho; sua revisão
e CI anteriores não aprovam a candidata corrigida. A política do Supabase efetivo foi pausada
com guarda da revisão exata: `enabled=false`, moeda BRL e oito recibos preservados. Somente
o campo enabled mudou; teto global R$100/dia UTC, histórico, reservas e validade permanecem.
Na etapa inicial da correção não houve chamada de IA. A publicação posterior de OpenAI e
sua jornada sintética autorizada estão no relatório acima; a política foi reativada somente
com o novo manifesto, preservando o teto e os oito recibos anteriores.

Fábricas ambientais e composição do servidor foram verificadas contra reativação por chave,
flags antigas ou manifesto Gemini. A troca publicada usou candidata revisada, credencial/configuração
OpenAI e manifesto/política correspondentes. Não converter o hash antigo em autorização nova,
nem prorrogar a validade de 02/12/2026 às 20h59min59s de Brasília.
