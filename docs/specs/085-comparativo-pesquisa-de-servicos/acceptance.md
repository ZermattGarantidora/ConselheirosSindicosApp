# Aceitação — Spec 085

- AC-8501 / RQ-8501: 20 perguntas únicas, três condições e 60 células; IDs e modelos efetivos são preservados.
- AC-8502 / RQ-8502: plano não chama provedores; execução exige confirmação e chave; HTTP de autorização/quota interrompe sem inventar resultados.
- AC-8503 / RQ-8503: resposta sem ferramenta não conta como pesquisa; URL não observada não conta como fonte, mesmo que pareça plausível.
- AC-8504 / RQ-8503: resumo conserva erros, ausência de pesquisa, tempo e custo desconhecido; checkpoint sobrevive à interrupção.
- AC-8505 / RQ-8501–8503: baseline usa o planejador/roteamento originais; a continuação avalia as correções da Spec 084 em outra revisão fixa, sem alterar o produto no meio da rodada.
- AC-8506 / RQ-8502: revisão esperada tem 40 caracteres hexadecimais e coincide com o HEAD do checkout avaliado, sem alterações rastreadas. Divergência ou checkout alterado é recusado antes de importar módulos/chamar provedor. A revisão Render hospedeira é registrada separadamente e não é apresentada como versão da candidata.
