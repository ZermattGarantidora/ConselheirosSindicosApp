# ADR 0056 — Autoria hospedada OpenAI

**Status:** implementação solicitada; ativação condicionada aos gates da candidata e manifesto sintético revisado
**Data:** 2026-12-02

## Decisão

Concluir a Spec 073 no servidor publicado usando o provedor OpenAI já aprovado, sem serviço ou dependência novos. Reutilizar prompts/schemas, journal, validação, decisão e renderizador determinístico. Extrair o contrato do adaptador Codex para módulo sem transporte. Não alterar a personalidade.

Manifesto filho privado admite somente escopos/fontes sintéticos exatos e a validade do pai. Cada etapa usa o ledger global BRL existente, com reserva conservadora de R$5, modelo parental e revalidação de autorização. Nenhum receipt/política é criado no startup. Claims do journal e do ledger impedem nova chamada incerta após retry/reinício. Conservar derivados até pedido de exclusão, sem ativar TTL local.

## Consequências

A seleção no servidor fica negada sem manifesto; exemplo não é ativação. Sem resultado confirmado não há fallback ou retry. Áudio e relatório financeiro especializado não são habilitados por esta composição. Testes com transporte simulado validam controles; qualidade real, backup/restore e uso de dados reais têm gates independentes. A publicação não substitui aprovação do diff atual nem CI.
