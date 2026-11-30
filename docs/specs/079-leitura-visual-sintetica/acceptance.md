# Aceitação — Spec 079

- **AC-7901 / RQ-7901:** PDF sintético completo envia bytes inline ao modelo/destino OpenAI exatos, chave em cabeçalho, sem ferramentas/URLs/título/identidade. Resultado ordenado conserva todas as páginas e texto acima de 250 caracteres.
- **AC-7902 / RQ-7901:** páginas ausentes/duplicadas, texto excedente, qualidade inválida, JSON quebrado, resposta truncada/bloqueada, HTTP divergente, redirect e timeout não produzem leitura pronta nem retry automático. Arquivo inválido, excesso e cancelamento anterior impedem transporte.
- **AC-7903 / RQ-7902:** sem autorização ou ledger não há envio; original JPEG/PNG convertido preserva página 1 e o hash da versão; mesmo pedido confirmado recupera a saída sem nova chamada, outra versão/tenant não compartilha resultado.
- **AC-7904 / RQ-7903:** reservas USD e BRL no mesmo dia têm totais distintos. Legado sem moeda permanece USD; moeda inválida/duplicata/total inconsistente é recusado. Alterar a moeda de recibo existente não recupera nem executa outra operação; cancelamento/invalidação conserva o total da moeda correta.
- **AC-7905 / RQ-7903:** composição BRL com política BRL respeita o teto da Spec 072 e replay sem nova reserva. Política/recibo em outra moeda impede transporte; default USD mantém os testes e contratos anteriores.
- **AC-7906 / RQ-7904:** PostgreSQL local novo aplica migration, conserva recibo USD pré-existente e grava/recupera BRL sem misturar totais; RLS e negativa entre tenants permanecem. Nenhuma migration remota, papel/login ou configuração ativa é criada por este teste.
