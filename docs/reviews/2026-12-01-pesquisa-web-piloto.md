# Pesquisa web do piloto — candidata de 01/12/2026

**Status:** implementação e verificações focadas locais concluídas; CI, revisão independente e ensaio publicado pendentes.
**Base remota para revisão:** c834e881f31aa985e18546c8812453e34b6b4b1e.
**Escopo:** Spec 084, ADR 0055; substitui a restrição histórica local da pesquisa da Spec 065.

## Resultado implementado

Servidor OpenAI compõe pesquisa pública também no runtime persistente/production. Reutiliza
plano público canônico, progresso, journal, isolamento, idempotência e política de fontes.
Não envia documentos, perfil ou histórico ao pesquisador. Chave permanece no servidor.
Blueprint habilita web e pausa worker; verificador local exige essa composição.

Somente web_search na Responses API, com fontes retornadas, citações validadas, limite de
ferramentas/tokens e timeout. Falhas não fazem fallback silencioso. Auditoria existente guarda
estimativas USD separadas do modelo e da ferramenta, sem schema novo; uso desconhecido não
vira custo total zero. Não há teto financeiro novo nem alteração do manifesto de operação.

## Verificação local executada

| Verificação | Resultado |
|---|---|
| Testes focados de pesquisa/composição/journal | 106/106 aprovados |
| Cobertura do novo componente: statements/branches/functions/lines | 92,51% / 89,47% / 100% / 96,85% |
| Preparação operacional afetada | 74/74 aprovados |
| Typecheck e builds API/web | Aprovados |
| ESLint dos arquivos alterados | Aprovado |
| Gate estrutural de visão | Aprovado |
| Evals Spec 001 | 20/20; zero falha P0 |
| Evals documentais determinísticos | 50/50; revisão semântica/humana permanece separada |

Os resultados locais pertencem ao checkout compartilhado; a candidata remota foi reconstruída
sobre a base acima com somente o delta desta tarefa e deve passar seus próprios status checks.
Não incluem aprovação de outro diff local ou de capacidades de outras frentes.

## Revisão autoral e limitações

Conferidos transporte, fronteira de privacidade, composição persistente, validação das fontes,
erro sem retry, recibos e defaults. A revisão autoral não é a revisão independente exigida para
merge. Nenhum merge, implantação ou liberação de dados reais é comprovado por este registro.

Não existe chave OpenAI nos arquivos locais consultados para este trabalho; não foi feita nova
chamada paga. O antigo E2E de proxy por socket local teve bloqueio EACCES no ambiente na
conferência inicial; a suíte nova usa transporte injetado e não substitui esse gate de rede.
A CI e o ensaio no destino precisam conferir a candidata/configuração efetivas.

## Pendências bloqueantes da entrega

1. Status checks e revisão independente do commit candidato, sem P0/P1.
2. Implantação do commit aprovado no serviço web, com a chave existente e operação autorizada.
3. Pesquisa pública real no app publicado: progresso antes da resposta, fontes/data corretas,
   histórico após recarga e negativas entre contas/chats/condomínios.
4. Verificação do consumo observado e conciliação da estimativa, sem confundir reserva com fatura.

A decisão do usuário é explícita: funcionar só localmente não atende ao piloto. Estas pendências
são obrigações de conclusão, não funcionalidades adiadas.
