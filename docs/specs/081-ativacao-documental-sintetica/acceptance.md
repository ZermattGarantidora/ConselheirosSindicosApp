# Aceitação — Spec 081

- **AC-8101 / RQ-8101:** ausência mantém defaults negativos; JSON inválido, campos extras, demo, falta de manifesto pai, hash/moeda/modelo/usuário/data divergentes, duplicatas ou limites excedentes falham antes de pool/listener, sem ecoar valores privados.
- **AC-8102 / RQ-8102:** só original/hash/mídia/condomínio/uploader aprovados, documento ativo, job/tentativa/lease atuais e manager ativo recebem autorização. Revogação em cada revalidação, bytes trocados, outro usuário/tenant/job ou original removido impedem transporte e ready.
- **AC-8103 / RQ-8103:** PDF textual não chama OCR; PDF digitalizado de duas páginas e JPEG/PNG aprovados usam Responses inline, modelo fixo, Standard/low, 4.000 tokens e duas páginas, sem Gemini, ferramentas ou Files API. Resultado incompleto ou de baixa qualidade permanece revisão.
- **AC-8104 / RQ-8104:** hash documental e revisão operacional pai distintos funcionam na composição real; o recibo contém exatamente a revisão BRL habilitada no orçamento. Revogação, moeda errada e limite global impedem transporte; o default histórico permanece compatível.
- **AC-8105 / RQ-8105:** preflight recusa falta de papel/associação, privilégios elevados, schema sem currency/RLS e função ausente. Fecha pools em falha; não conecta ledger quando ausente. Ativação documental com worker embutido na API é recusada.
- **AC-8106 / RQ-8105:** retry de job após falha de gravação recupera resultado confirmado no ledger sem novo envio/reserva; resultado enviado/incerto bloqueia outra chamada, incluindo reinício e nova revisão. RLS nega acesso cruzado e consumo não zera.
- **AC-8107 / RQ-8106:** corpus e gabarito são inteiramente fictícios; scan sem camada textual e fotos legíveis passam pela conferência visual. Jornada no destino comprova texto >250 caracteres, fatos corretos, fonte/página/trecho, original intacto, replay e negativa entre contas, com teto R$100 global preservado.
- **AC-8108 / RQ-8101/8106:** sem aprovações/configuração e execução no destino, documentação informa preparação e limites; nenhuma conclusão automática de qualidade humana, dados reais, fotografia geral, continuidade de datas ou demais fases.

AC-8106 também exige reconciliar prova durável com revisão documental e revisão operacional pai
distintas em plano autenticado; divergência mantém quarentena. Planos legados sem o campo
operacional explícito preservam o contrato anterior. Resultado incerto continua sem reenvio.
