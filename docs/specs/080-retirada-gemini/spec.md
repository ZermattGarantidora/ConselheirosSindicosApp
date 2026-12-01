# Spec 080 — Retirada operacional da Gemini

**Status:** retirada implementada e publicada para conversa sintética; dados reais bloqueados  
**Responsável:** engenharia e operação  
**Atualizado em:** 2026-11-30

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2–4 | Preserva a continuidade documental sem escolher um provedor vetado. |
| Público | §3 | Conserva o público de síndicos; rodada atual somente interna e sintética. |
| Proposta de valor | §§5–6 | Mantém conversa e fontes, com falha explícita quando o provedor autorizado falta. |
| Prioridades do MVP | §7, blocos 6/7; §8 | Mantém originais, memória e histórico; não introduz novos fluxos. |
| Segurança e confiança | §§9–10 | Impede fallback não autorizado e conserva isolamento e recibos. |
| Validação e métricas | §§12–14 | Aplica a retirada explícita do provedor com testes de não ativação. |

### Limites respeitados

- O usuário reafirmou em 30/11 que Gemini nunca mais deve ser usada; briefing §12 atualizado na mesma decisão.
- Não contratar, renovar autorização, alterar teto BRL100/dia ou apagar dados/recibos.
- OpenAI conserva modelos/contratos já previstos; chave, configuração e prova no destino continuam próprias.
- Não alterar prompt da conversa, aprovar dados reais nem confundir teste simulado com modelo publicado.

### Divergências da visão

Nenhuma. Retira a exceção técnica antiga conforme decisão explícita do usuário, sem mudar problema, público ou experiência.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Impedir ativação operacional da Gemini por chave, flags, manifesto antigo ou fallback. Corrigir a preparação do PR 25 para OpenAI e preservar o consumo em BRL já implementado.

## 2. Promessa testada

> Se OpenAI não estiver configurada, o aplicativo informa indisponibilidade; não envia a outro provedor vetado.

## 3. Usuário primário

Equipe interna preparando o piloto documental para síndicos, exclusivamente com dados sintéticos.

## 4. Escopo

Retirar Gemini da composição do servidor; negar fábricas ambientais de conversa/imagem/vetores Gemini; recusar manifesto persistente Gemini antes do listener; remover o OCR Gemini novo ainda não integrado. Manter OCR OpenAI e composição BRL/recuperação da Spec 079.

## 5. Fora do escopo

Deletar originais, embeddings históricos, arquivos de evidência ou testes de contrato legado com transportes simulados. Adaptadores diretos legados não são instanciados pelas fábricas operacionais. Não publicar a substituição sem revisão/configuração correspondentes.

## 6. Pré-condições

Briefing §12; Specs 071/072/078/079 e ADR 0023, agora com autorização Gemini encerrada. A política corrente foi desabilitada no destino sob revisão exata, sem alterar teto ou recibos. Atualizar para OpenAI exige manifesto/política e credencial válidos, mantendo TLS e papéis restritos.

## 7. Requisitos funcionais

### RQ-8001 — Nenhuma ativação por ambiente ou fallback

Fábricas ambientais Gemini retornam indisponibilidade mesmo com chave e flags antigas. O servidor compõe somente OpenAI ou Codex nos limites locais já autorizados; não constrói fallback Gemini. Ausência de OpenAI não concede outra autorização. Testes legados de transporte injetado não representam provedor ativo.

### RQ-8002 — Manifesto e migração de configuração

Manifesto com provedor Gemini é inválido e falha antes de pool/listener. Não reinterpretar manifesto/hash/recibos antigos como OpenAI. Conservar dia UTC, teto BRL100, datas em aberto, histórico e compromissos existentes. Não reduzir reservas para contornar o teto.

### RQ-8003 — Preparação e evidência honestas

Remover novos adaptadores OCR/foto Gemini do PR não integrado. Testar a composição BRL com o caminho OpenAI já preparado, sem IA externa. Registros de ativação Gemini anteriores permanecem históricos e são explicitamente superados pela pausa atual. Não solicitar aprovação do PR antigo enquanto a correção não tiver revisão e gates atuais.

## 8. Contratos

Fábricas ambientais preservam assinaturas para compatibilidade de importação, sempre retornando `undefined`. Adaptadores históricos injetados ficam fora da composição operacional. Manifesto só admite o provedor OpenAI aprovado. Sem chave/manifesto válidos, o runtime persistente não abre listener.

## 9. Requisitos não funcionais

Zero chamadas externas nos testes; logs sem segredos. Nenhum relaxamento de RLS, TLS, autorização ou cobertura mínima de 80% nos quatro indicadores. Revisão completa do novo diff e CI no commit corrigido antes de integração.

## 10. Critérios de sucesso

Configurações antigas não produzem gateway Gemini; manifesto antigo é recusado; controles BRL e restauração continuam passando. App publicado fica sem novas operações de IA enquanto a troca não for concluída. A revisão humana semântica e privacidade permanecem separadas.

## 11. Questões em aberto

A substituição da conversa foi publicada no commit `c055ec90b53cb75b16cf3990eb1ad13df1aa955f`,
com configuração/manifesto, revisão, CI e jornada sintética no destino conferidos. Evidências
em `docs/reviews/2026-11-30-openai-hosted.md`. Formatos hospedados e demais gates das fases do
piloto continuam próprios; não há data nova autorizada nem dados reais liberados.

## Gate para mudar o status

Exige aceitação, rastreabilidade, testes/gates e revisão da candidata corrigida. A liberação operacional só ocorre após configuração OpenAI aprovada e prova no destino; a pausa não é apresentada como substituição concluída.
