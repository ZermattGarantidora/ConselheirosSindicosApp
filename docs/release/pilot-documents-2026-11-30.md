# Digitalizados e fotos documentais — 30/11/2026

**Estado:** candidata local; ainda não publicada nem ativada no destino.  
**Escopo:** somente equipe interna e arquivos inteiramente fictícios aprovados por hash.  
**Modelo:** OpenAI gpt-6-luna, Standard/low, sem fallback; conversa permanece gpt-6.1-sol.  
**Limites:** PDF até duas páginas; foto documental JPEG/PNG de uma página; payload até 4 MiB;
4.000 tokens de saída; reserva conservadora de R$5 por leitura no teto global R$100/dia UTC.

## Implementação e provas locais

Spec 081 e ADR 0052 delimitam esta continuação das Specs 071/079/080. O manifesto privado
`ALVITRA_HOSTED_DOCUMENT_POLICY` inclui remetente, condomínio, hash do original, mídia, páginas
e tamanho. Sua revisão documental é distinta da revisão operacional pai. Uma conta autorizada
não permite transferir arquivos desconhecidos ou dados reais.

API habilita apenas a entrada das fotos quando há manifesto válido. O worker separado valida
documento/original, job/tentativa/lease, usuário, membership manager e orçamento corrente em
cada etapa. Usa pool dedicado do ledger; runtime/worker não recebem herança desse papel.
Sem manifesto, permanecem defaults negativos. Startup não migra ou concede privilégios.

`test:pilot:visual:activation`: 172 testes aprovados; cobertura statements/branches/functions/lines
95,97/94,62/100/96,77%. Typecheck e gate de 81 specs aprovados. O PostgreSQL local descartável
`test:pilot:visual:postgres` validou atualização 044→045, recibo USD preservado, BRL separado,
RLS/FORCE e negação de runtime/worker ao ledger. Com login NOINHERIT restrito, também testou
OCR simulado, original removido, membership revogada, orçamento pausado, lease vencido e
retomada após falha de persistência: uma chamada simulada, um recibo e página OCR persistida.
Container próprio encerrado; zero chamadas externas e zero alterações remotas.

O gerador `scripts/create-pilot-visual-fixtures.py` cria PDF de duas páginas somente com imagens,
PNG e JPEG legíveis, com gabarito e hashes em `output/pdf/pilot-visual-synthetic/oracle.json`.
Não contêm dados reais. Renderização local não comprova a leitura do modelo: baseline paga
e citações no destino ainda faltam.

## Sequência operacional revisável

1. Concluir revisão do diff completo e CI; obter aprovação formal do GitHub antes do merge.
   Registrar SHA/árvore efetivos e preservar os demais trabalhos do workspace.
2. Conferir no Supabase alvitra-app schema até 044, política BRL, recibos, ledger e atributos
   do login existente. Preparar SQL transacional guardado com 045 e associação específica
   `app_ai_executor` ao login de serviço; manter runtime/worker sem herança desse papel.
   Registrar a confirmação operacional dessa mudança.
3. Aplicar somente o SQL guardado revisado. Não apagar recibos, reinicializar consumo ou mudar
   revisão pai, limites, validade, usuários ou RLS. A 045 preserva registros USD. Rollback não
   elimina registros BRL já criados: falha exige pausa documental e análise, nunca drop/truncate
   ou migração automática no startup.
4. No Render, manter o manifesto pai válido no worker, configurar manifesto documental idêntico
   na API/worker e disponibilizar chave OpenAI no worker sem imprimir seu valor.
   `GEMINI_ENABLED=false`, routing single e `DOCUMENT_WORKER_IN_API=false` permanecem.
   Usar conexão restrita com TLS/CA verificados e publicar no SHA aprovado.
5. Verificar preflight, deploy e sessão existente. Enviar apenas os três arquivos aprovados.
   Conferir texto >250 caracteres, fatos, página, citação literal e original/hash. Conferir
   replay sem novo recibo/chamada e negação pela outra conta.
6. Registrar recibos antes/depois e configuração sem segredos. Baixa qualidade mantém revisão
   e bloqueia ampliação; nenhum fallback ou aumento de teto.

## Validade e demais fases

Não amplia a autorização até 02/12/2026 às 20h59min59s de Brasília. Datas do piloto e nova
validade continuam a definir. Qualidade humana representativa, backup/restore do destino,
operação/suporte e aprovação de privacidade/dados reais permanecem pendências próprias.
O usuário assumiu esses papéis; isso não aprova cada gate. Fotos gerais, áudio e criação
documental não são ativados por esta mudança.
