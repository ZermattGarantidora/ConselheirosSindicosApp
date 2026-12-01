# Ativação sintética no destino — 27/11/2026

> Atualização de 30/11/2026: registro histórico. A autorização Gemini foi encerrada e a
> política publicada foi pausada, preservando teto e oito recibos. A substituição OpenAI
> foi posteriormente publicada e verificada; ver Spec 080 e
> [publicação de 30/11](2026-11-30-openai-hosted.md).

**Resultado:** runtime sintético validado em [alvitra.app](https://alvitra.app).
Duas contas ativas; orçamento global BRL100/dia UTC habilitado. Não é liberação do piloto
com dados reais ou certificação de restauração integral.

## Candidata e autorização

O usuário autorizou conectar API/Supabase, aplicar migration 044 e ativar duas contas
sintéticas, mantendo R$100/dia para todo o piloto. As chaves e os códigos foram salvos pelo
operador; não foram rotacionados nesta rodada. Migration 044 consta no histórico do destino.

PR #24: HEAD `20ddb0be8e3f830310a4bbf2fec8a9a7b32b3dbd`, árvore
`9829b4b7dbf30e5faf3a481bb8720b839edb8c56`. Revisão técnica independente dos 13 arquivos,
sem achados pendentes, e aprovação GitHub de FeBuen0. Merge
`ee37d246da9b748802857492aa86d126c10d6e40`, sem arquivos diferentes do HEAD revisado.
CI do PR `46054382442` e da main `46060917702` aprovados. No HEAD revisado: 3.111 unitários,
275 E2E e cobertura statements/branches/functions/lines 85,80/82,20/91,08/87,63%.

API Render `alvitra-demo-sintetica`, deploy `dep-dc4u5mmi0phs73blapk0`; worker
`alvitra-pilot-documents`, deploy `dep-dc4u5o15efls73aomms0`. Ambos no merge `ee37d24`.
Preflight do worker aprovado, processamento iniciado e health da API com autenticação real,
código habilitado e histórico durável. TLS verificado e login restrito conservados.

## Jornada HTTP observada

| Prova | Resultado |
| --- | --- |
| Código e sessão | Duas identidades e três sessões independentes autenticadas por HTTPS; cookies Secure/HttpOnly. |
| Configuração pela conversa | Abertura e quatro turnos com Gemini; nome, quantidade de condomínios, nome e unidades confirmados e registrados. |
| Contextos autorizados | Dois condomínios e chats fictícios; carteira de cada conta exclui o contexto da outra. |
| PDF textual | Um PDF nativo próprio, uma página processada/pesquisável; original recuperado com SHA-256 idêntico. |
| Evidência | Resposta sobre uso do salão das 08h00 às 22h00 e reserva com 48 horas de antecedência; citação de documento/versão/página 1, trecho literal conferido na fonte autorizada. |
| Abstenção | A conta sem documentos não informou valor de multa nem inventou documento/página; pediu a fonte necessária. |
| Isolamento | Contexto, catálogo, original, fonte, histórico e pergunta da outra conta negados; header de desenvolvimento não troca identidade. |
| Replay | Mesma chave recuperou literalmente a mesma resposta e citações, com mesmo answerId, sem novo recibo. |
| Reinício | Render registrou reinício da API às 17h14 de Brasília; três sessões e os históricos dos dois lados permaneceram recuperáveis. Hashes literais antes/depois idênticos. |
| Saída de aparelho | Logout revogou somente a primeira sessão; outro aparelho e outra conta continuaram autenticados, com histórico intacto. |
| Revogação operacional | Política disabled negou replay com 403 e operação nova com 503; leitura autorizada do histórico permaneceu disponível. |

O ensaio produziu 51 requisições de jornada, além das dez requisições iniciais de saúde e
acesso. São provas HTTP do backend no destino; não substituem ensaio presencial da interface
em celulares, revisão humana representativa ou teste de recuperação de backup.

## Consumo e estado final

Manifesto sintético vinculado à política persistente, Gemini `gemini-3.5-flash-lite`, somente
duas contas, validade até `2026-12-02T23:59:59.000Z`. Após validar a entrada, o orçamento foi
ativado em BRL, teto diário global 100, teto de escopo 100, 1 operação concorrente por escopo
e 2 globais. O máximo conservador é BRL5 por setup/pergunta e zero por upload textual.

Consulta final: **enabled=true, BRL, teto global 100, manifesto corrente, 2 usuários ativos,
8 recibos completos, 0 pendentes/incertos, compromisso conservador BRL35**. Revogação,
reativação e replay preservaram literalmente os oito recibos. Nada foi apagado, convertido,
reconciliado sem prova ou reiniciado para liberar cota. BRL35 é compromisso contabilizado pelo
máximo conservador, não medição da fatura nem de uso da chave fora desta aplicação.

O código não foi alterado após o merge. A correção do reconhecedor de horário no roteiro
privado aceitou a grafia correta `08h00`/`22h00`; a resposta salva foi reutilizada, sem nova
geração. Credenciais, cookies e respostas completas permanecem em artefatos privados ignorados
pelo Git; este relatório contém somente dados sintéticos e metadados operacionais.

Em 29/11, uma conferência somente leitura confirmou novamente health real/durable e as
sessões preservadas das duas contas, sem novo login ou chamada de IA. Consulta nova no
Supabase confirmou orçamento enabled/BRL100 global, manifesto corrente, oito recibos,
zero pendentes e o mesmo compromisso conservador BRL35. A validade do manifesto foi mantida.

## Limites que permanecem

Sem dados reais, teste destrutivo de integração, TRUNCATE ou restauração remota. OCR externo,
fotos, autoria/áudio e síntese hospedada não foram ativados. Antes de usuários externos:
validar backup/restore integral em destino isolado, custódia e revogações após snapshot,
concluir revisão semântica humana representativa, decisões de política/fornecedores/dados
reais e ensaio presencial de interface/rede/suporte. A expiração do manifesto não autoriza
renovação automática, novos serviços, novos usuários ou aumento de orçamento.
