# Fase 1 — Definição da rodada interna do piloto

**Atualizado em:** 2026-11-30  
**Status:** definição registrada; agenda e nova validade dos testes a definir  
**Base:** respostas explícitas do usuário nesta rodada; Spec 011, RQ-1106 / AC-1112

## Decisões registradas

| Ponto | Definição atual |
|---|---|
| Participantes | Somente equipe interna por enquanto. Quantidade e nomes não definidos; nenhuma lista de pessoas é publicada neste registro. |
| Data do piloto | A definir. A meta anterior de 16/11/2026 é histórica. |
| Nova data-limite dos testes sintéticos | A definir. Não foi aprovada nem aplicada prorrogação. |
| Formatos desejados | PDFs textuais, PDFs digitalizados e fotos. |
| Dados permitidos agora | Somente sintéticos, inclusive documentos, imagens e perguntas. Participação interna não aprova dados reais. |
| Limite de IA existente | R$100 por dia, global para todo o piloto, com virada em UTC. Não é limite por conta ou condomínio. |
| Entrada | Código fornecido pela equipe e conversa existente. WhatsApp permanece reservado à abertura pública. |

Esta etapa precede a eventual coorte externa da Spec 011. Os 3 a 5 síndicos previstos naquela
coorte não são uma quantidade definida para a equipe interna. As duas contas sintéticas
existentes são identidades de teste e não uma lista de participantes reais. Não foram criadas
novas contas, permissões, assinaturas ou integrações nesta fase.

## Disponibilidade e evidências

| Caminho | Evidência disponível | Pendência antes do uso pretendido |
|---|---|---|
| PDFs textuais | Jornada sintética hospedada validada, com original preservado, fonte verificável, abstenção e isolamento entre as duas contas. | Uso restrito à autorização vigente e aos limites existentes. |
| PDFs digitalizados | Escopo desejado confirmado pelo usuário; contratos de preparação em Specs 071/072 e ADR 0043. | Preparar e validar OCR no destino autorizado, qualidade, citações por página/trecho, formatos, limites, privacidade e consumo antes de ativar. |
| Fotos | Escopo desejado confirmado pelo usuário; contratos de preparação em Specs 071/072 e ADR 0043. | Preparar e validar leitura documental de imagem, legibilidade, original, fontes, limites, privacidade e consumo antes de ativar. |

O relatório [da ativação hospedada](../reviews/2026-11-27-persistent-hosted.md) registra a jornada
de 27/11 e a conferência de 29/11. Não houve nova verificação dos serviços nesta definição de
30/11. A evidência de PDF textual não valida OCR nem fotos. A Spec 078 mantém esses caminhos
fora da ativação atual; escolher os formatos não seleciona outro provedor nem autoriza novo
envio de documentos.

## Vigência e limites preservados

O manifesto sintético atual vence em **2026-12-02T23:59:59.000Z**, equivalente a **02/12/2026
às 20h59min59s de Brasília**. A resposta “a definir” mantém a nova data em aberto: não altera o
manifesto, sua revisão, a política no banco nem o vencimento. Uma renovação futura precisa de
data explícita e configuração correspondente revisada, conforme a Spec 078.

O teto global de R$100/dia permanece o já autorizado. O ledger reserva valores conservadores;
não representa a fatura observada do provedor nem controla uso da chave fora da aplicação.
O procedimento operacional vigente está em
[runtime persistente](persistent-runtime-2026-11-25.md). Nenhuma configuração de Render,
Supabase ou fornecedor foi modificada nesta fase.

Termos e políticas reais continuam sujeitos aos responsáveis competentes e aos gates da
Spec 011. A conclusão desta definição não libera documentos reais, usuários externos,
convites, gravação de sessões ou ações externas. Os gates de isolamento, recuperação,
qualidade, revisão e proteção de dados permanecem aplicáveis.

## Dependências para as próximas etapas

Em 30/11, ao pedir a execução de todas as fases, o usuário assumiu operação, suporte e revisões
de qualidade e privacidade. A designação não equivale às aprovações. A execução e as evidências
ficam no [registro das seis fases](pilot-completion-2026-11-30.md).

| Trabalho | Resultado necessário |
|---|---|
| Recuperação | Plano e prova de restauração integral em destino isolado autorizado, preservando banco, originais, derivados, fila e histórico. |
| Digitalizados e fotos | Decisão técnica compatível com os contratos existentes, autorização do destino, controles de custo e validação sintética antes da ativação. |
| Qualidade e operação | Revisão das respostas, fontes, abstenção, isolamento e responsáveis por suporte/pausa; evidências por candidata e configuração. |
| Agenda e renovação | Datas explícitas quando o usuário as definir; nenhuma extensão automática da autorização atual. |
| Eventual ampliação | Gates da Spec 011 e aprovações de dados, participantes e ambiente antes de qualquer coorte externa ou dado real. |

Essas dependências ficam registradas para execução posterior; não foram executadas ou
aprovadas por esta definição. A equipe pode preparar documentação e sintéticos locais sem
usar a indefinição de agenda como autorização de chamadas após o vencimento.

## Alinhamento com a visão e critério de conclusão

O briefing §§2–6 mantém o problema, o público final e a proposta documental; §7, blocos 1, 3
e 5–7, mantém a conversa, o histórico e os documentos; §§8–10 exigem evidência, isolamento,
abstenção e validação humana; §§13–14 orientam a validação por etapas. A diretriz competitiva
preserva essa sequência, sem novas telas, módulos de negócio ou integrações.

A fase 1 de definição fica concluída quando as respostas do usuário, a distinção entre
formatos desejados e disponíveis e as pendências de agenda/validade estão registradas e
coerentes com a Spec 011 e sua aceitação. Ela não altera o status de liberação do piloto real.
