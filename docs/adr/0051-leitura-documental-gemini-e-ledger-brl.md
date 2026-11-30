# ADR 0051 — Preparação de leitura Gemini e ledger documental em BRL

**Status:** aceito para preparação sintética; startup e ativação pendentes  
**Data:** 2026-11-30

## Contexto

O usuário pediu executar todas as fases da rodada interna, incluindo digitalizados e fotos.
O runtime sintético usa Gemini e orçamento global BRL100/dia; a preparação documental da
Spec 071 usa somente OpenAI Responses e o ledger espelhado aceita somente USD. Uma flag ou
chave não resolve essa diferença nem constitui autorização para enviar arquivos.

## Decisão

Preparar uma fábrica Gemini separada, injetável, reutilizando OcrAdapter, conversor JPEG/PNG,
executor, ledger e orçamento autoritativo. O endpoint é construído somente com modelo validado
em `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`. PDF é inline,
chave fica no cabeçalho, redirects não são seguidos e não há retry ou fallback. Preservar a
instrução OCR existente e os limites mais restritivos da aplicação. Nenhum SDK novo.

Acrescentar BRL explícito ao ledger espelhado. Totais diários passam a ser identificados por
dia e moeda; registros antigos conservam USD. Nunca converter valores ou mudar a moeda de
um recibo pela repetição da chave. A composição verifica a moeda do recibo da Spec 072 antes
do transporte. A Spec 072 permanece o total autoritativo, sem somar duas despesas.

Não conectar a fábrica ao startup nesta fatia. Configuração/manifesto, autorização por job,
permissões mínimas do ledger, tarifa, baseline visual e liberação exigem candidata própria.
Não alterar validade, teto global, dados sintéticos ou o prompt da conversa.

## Consequências

A preparação pode ser testada localmente sem provedor. A migration preserva dados USD e RLS;
somente execução PostgreSQL local guardada a valida. Não autoriza execução remota, fornecedor
para dados reais, acurácia OCR, retenção ou ativação. Nenhum preço/câmbio é escolhido aqui.

A migration 045 deve preceder o uso do adaptador atualizado. Clientes anteriores usam chave
diária somente por data e não são compatíveis com o novo índice composto; em rollback, manter
a leitura visual desativada e tratar a correção para frente. Nunca remover moedas ou recibos
para tornar o código anterior compatível. O startup publicado já mantém esse caminho negado.

## Fontes primárias consultadas em 30/11/2026

- [Processamento documental Gemini](https://aistudio.google.com/docs/document-processing): entrada de documento inline e extração estruturada; os limites locais continuam mais restritivos.
- [GenerateContent](https://aistudio.google.com/api-reference/generate-content): endpoint e conclusão dos candidatos.
- [Saída estruturada](https://aistudio.google.com/docs/structured-output): esquema JSON não dispensa validação da resposta na aplicação.

As fontes descrevem o transporte geral; não certificam a qualidade visual do modelo já
configurado na conta nem autorizam mudar esse modelo por outro encontrado na documentação.
