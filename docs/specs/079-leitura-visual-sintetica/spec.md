# Spec 079 — Leitura visual sintética e consumo documental em reais

**Status:** contratos e migration local validados; revisão, startup e ativação hospedada pendentes  
**Continuação:** a Spec 081 implementa o startup por manifesto de arquivos fictícios; os gates do destino permanecem explícitos.
**Responsável:** engenharia e responsável indicado pelo usuário  
**Atualizado em:** 2026-11-30

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Prepara leitura de documentos recebidos como imagem, sem inventar conteúdo ilegível. |
| Público | §3 | Atende o material documental dos síndicos por uma rodada interna anterior à coorte externa. |
| Proposta de valor | §§5–6 | Mantém o envio na conversa e a base verificável por página. |
| Prioridades do MVP | §7, blocos 6/7; §8 | Reutiliza originais, versões, processamento e memória existentes, sem novas telas. |
| Segurança e confiança | §§8–10 | Exige autorização exata, recibo durável, orçamento na moeda correta e falha segura. |
| Validação e métricas | §§12–14 | Separa contrato sintético, qualidade do provedor e liberação operacional. |

### Limites respeitados

- A solicitação de 30/11 para executar todas as fases, com digitalizados e fotos, autoriza esta preparação técnica. Não aprova dados reais, nova validade ou assinatura.
- Reutiliza o caminho OpenAI já previsto na Spec 071, sem novo SDK, serviço ou alteração do prompt conversacional. Gemini foi retirada pela decisão explícita de 30/11 e pela Spec 080.
- A fábrica é injetável e negada por padrão; esta fatia não modifica o startup de API/worker, o manifesto ativo, papéis remotos ou configurações publicadas.
- Não adiciona síntese, áudio, ferramentas, URLs de arquivos, Files API, fallback de provedor ou nova experiência de produto.

### Divergências da visão

Nenhuma. Detalha os formatos explicitamente solicitados e o teto em reais já autorizado, preservando as restrições das Specs 011/071/072/078.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Compor o consumo documental em BRL com a leitura paginada OpenAI de PDF digitalizado e foto já preparada, sem chamar o provedor nesta entrega nem declarar esses formatos ativos.

## 2. Promessa testada

> A leitura preserva o original e sua página; falha, incerteza ou ausência de autorização impedem nova transferência e publicação indevida.

## 3. Usuário primário

Equipe interna com documentos inteiramente fictícios, preparando a experiência documental do síndico.

## 4. Escopo

Fábrica documental OpenAI com executor/ledger existentes, suporte explícito a BRL nos recibos documentais e teste de compatibilidade dos recibos USD anteriores. Fotos JPEG/PNG são convertidas localmente em PDF de uma página pelo conversor já existente. O OCR Gemini proposto antes da correção foi retirado sem integração.

## 5. Fora do escopo

Publicação/ativação, autorização positiva por variável de ambiente, câmbio, preços reais, mudança do teto global de R$100/dia, exclusão de recibos, migração remota, avaliação de acurácia de modelo e aprovações humanas.

## 6. Pré-condições

Specs 071/072/078; ADRs 0043/0050/0051. Transferência tem destino, finalidade, modelo, condomínio, versão e hashes exatos. Startup continua sem conectar a nova fábrica. Migration adicional será validada somente em PostgreSQL local descartável explicitamente autorizado.

## 7. Requisitos funcionais

### RQ-7901 — Leitura delimitada e saída completa

Reutilizar o transporte OpenAI Responses da Spec 071, com PDF inline, resultado `completed`, JSON íntegro e conjunto exato de páginas. Não enviar título, identidade, URL ou instrução de ferramenta; não modificar o system prompt da conversa. Limites existentes: 10 páginas, 120 mil caracteres extraídos, 16 mil tokens de saída e 60 segundos, além do limite de arquivo da Spec 071. Documento é dado não confiável. Sem chave/controle explícitos, nenhuma chamada ocorre. Falhas não geram fallback para outro provedor.

### RQ-7902 — Autorização e reuso duráveis

A fábrica passa original, conversão/hash, destino/modelo e finalidade pelo executor já existente, com autorizador negativo por padrão e controle durável obrigatório. Replay revalida autorização. Queda após envio mantém unknown/uncertain; resultado confirmado pode ser recuperado sem outra chamada. A saída mantém a avaliação de qualidade e a revisão financeira independente existentes.

### RQ-7903 — Moedas separadas e compatibilidade

O ledger documental aceita somente USD e BRL explícitos. Totais diários são separados por moeda, sem converter, renomear ou somar valores de moedas diferentes. Registro diário legado sem moeda significa somente USD. Recibo anterior não muda moeda por reuso da chave, mesmo concluído ou cancelado. A composição com a Spec 072 verifica a moeda configurada e o recibo autoritativo antes do transporte; o default legado continua USD. Não existe novo orçamento positivo por default.

### RQ-7904 — Preparação não ativa o destino

Nova migration preserva recibos/compromissos anteriores, RLS e papéis existentes, sem conceder login ou alterar a política habilitada da Spec 072. Testes guardados locais exercitam o schema novo; um ensaio não aprova rollout. Manifesto, configuração da fábrica no worker, autorização por upload/membership, tarifa conservadora e prova no destino continuam pendentes de uma candidata posterior revisada.

## 8. Contratos

`OcrAdapter` e `HostedDocumentTransferRequest` existentes; destino fixo OpenAI Responses, sem chave na URL. Registro diário passa a ter moeda explícita; estado de arquivo legado conserva leitura USD. `createBudgetedHostedDocumentControls` recebe moeda esperada explícita para BRL. Nenhum parâmetro de cliente seleciona destino, moeda ou orçamento.

## 9. Requisitos não funcionais

Zero chamadas externas nos testes desta fatia. Segredos, corpo remoto e mensagens de exceção não são registrados. Toda negativa impede transporte; erros retornam leitura indisponível. Unitários globais mantêm piso de 80% nos quatro indicadores; foco não substitui o gate global.

## 10. Critérios de sucesso

Páginas completas e originais preservados nos contratos sintéticos; negativa, truncamento, corrupção e troca de moeda bloqueados. Reuso confirmado não chama novamente. Registros USD sobrevivem à migration e não são interpretados como reais. Rastreabilidade distingue preparação de disponibilidade publicada.

## 11. Questões em aberto

Ligação positiva no startup, resolução de uploader/membership por job, acesso mínimo ao ledger no destino, manifesto revisado, tarifa conservadora para OCR, baseline visual do modelo e revisão humana. A validade atual continua 02/12/2026 às 20h59min59s de Brasília; datas futuras seguem a definir.

## Gate competitivo

Mantém a conversa, os blocos autorizados, as fontes e o isolamento. Melhora a memória verificável de arquivos que um chat genérico apenas lê temporariamente. Contratos de falha, ledger e recuperação demonstram a preparação; não há módulo, provedor ou dependência novos.

## Gate para mudar o status

Preparação pronta exige aceitação, rastreabilidade, testes aplicáveis, revisão do diff e migration local aprovada. A ativação exige outra candidata com startup/manifesto revisados e provas no destino; não pode ser inferida da fábrica ou de testes mockados.
