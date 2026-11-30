# ADR 0051 — Consumo documental em BRL com OpenAI

**Status:** aceito para preparação sintética; startup e ativação pendentes  
**Data:** 2026-11-30

## Contexto

O usuário pediu preparar a rodada interna com digitalizados e fotos e teto global de
R$100/dia. O caminho documental OpenAI da Spec 071 já existe; o ledger espelhado aceitava
somente USD. A proposta inicial deste PR acrescentava OCR Gemini com base em configuração
antiga. O usuário reafirmou a retirada desse provedor em 30/11; essa proposta foi removida
antes de integrar. Briefing §12, ADR 0023 e Spec 080 registram a decisão vigente.

## Decisão

Reutilizar o OCR OpenAI existente, seu conversor JPEG/PNG para PDF de uma página,
executor, autorização exata e ledger. Nenhum novo transporte, SDK ou fallback.

Acrescentar BRL explícito ao ledger espelhado. Totais diários são identificados por dia
e moeda; registros antigos conservam USD. Nunca converter valores ou mudar a moeda de
recibo pela repetição da chave. A composição verifica a moeda do recibo da Spec 072 antes
do transporte. A Spec 072 permanece o total autoritativo, sem somar duas despesas.

Não conectar a fábrica ao startup nesta fatia. Configuração/manifesto, autorização por job,
permissões mínimas do ledger, tarifa e prova visual no destino continuam pendentes.
Não alterar validade, teto global, dados sintéticos ou o prompt da conversa.

## Consequências

A preparação é testada localmente com transporte simulado. Migration 045 preserva USD e
RLS; somente PostgreSQL local guardado a valida. Não autoriza rollout remoto ou dados reais.
O plano de manutenção captura totais por moeda para preservar compromissos após restore.

A migration deve preceder o ledger atualizado. Clientes anteriores usam chave diária
somente por data e não são compatíveis com o novo índice composto; em rollback, manter
leitura visual desativada e corrigir para frente. Nunca remover moedas ou recibos para
compatibilizar código anterior. A política publicada está pausada; isso não significa
que a substituição da conversa por OpenAI já tenha sido publicada.
