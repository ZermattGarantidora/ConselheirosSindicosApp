# Word publicado e preparação do suporte humano — 01/12/2026

**Estado:** Word sintético observado; suporte em preparação local, ainda desativado.
Este registro não libera dados reais nem substitui revisão completa/CI da candidata.

## Word no aplicativo publicado

Em `https://alvitra.app`, API e worker da ativação anterior usam o commit
`c834e881f31aa985e18546c8812453e34b6b4b1e`. Não foi feita nova publicação nesta prova.
Foram enviados dois arquivos inteiramente fictícios às contas sintéticas já autorizadas:

| Arquivo | Resultado observado |
|---|---|
| `FICTICIO-aviso-oficina.docx` | `ready`, extração `docx_text`, completude 1; dois blocos literais recuperados. |
| `FICTICIO-tabela-revisao.docx` | `needs_review`, extração `docx_text`, completude 0; relações da tabela não são presumidas. |

Os dois originais foram baixados e seus hashes conferidos. Outra conta não conseguiu
acessá-los; seu catálogo permaneceu igual. Histórico anterior preservado e resposta nova
recuperável. Uma pergunta sobre o Word simples respondeu data, horário, local e quantidade
inventados corretamente, com citação literal da versão enviada. Replay devolveu o mesmo
resultado sem nova operação lógica. O leitor de Word não chamou OCR; a única consulta
de IA desta prova seguiu o caminho de pergunta já autorizado, com reserva de R$5.
Reservas não representam a cobrança efetiva da OpenAI.

Metadados, fontes fictícias, hashes e IDs ficam no registro operacional ignorado
`.local/pilot-visual-activation/2026-12-01/publication/word-state.private.json`.
`word-final-result.json` passou em `2026-12-01T19:01:34.142Z`. Falha inicial de rede do
ambiente restrito ocorreu antes de receber/salvar baseline; a conferência foi executada
com acesso autorizado ao destino, sem imprimir cookies ou chaves.

Isso verifica dois arquivos, sem prometer cobertura de Word com recursos arbitrários,
documentos longos ou todas as categorias. A biblioteca começa com uma sugestão pelo nome;
o worker já identifica tipos pelo texto extraído. Uma prova adicional enviou quatro Word
com nomes genéricos `FICTICIO-arquivo-01` a `04` e categoria inicial `other`: o catálogo
publicado os reclassificou como convenção, regimento, ata e contrato a partir do conteúdo.
Originais/hashes e negativa para a outra conta passaram, sem chamada de IA. Resultado em
`identification-observe-result.json`, observado em `2026-12-01T19:38:22.931Z`.
Isso não valida todo tipo documental nem resolve material ambíguo, que exige limite explícito.
Geração de novos PDFs pela IA hospedada e diversidade representativa continuam pendentes.

## Suporte humano

Spec 083 / RQ-8301–8304: painel compacto no site, conversa de texto explícita e resposta
humana pela conta responsável. Não copia conversas, fontes ou documentos automaticamente,
não chama IA e não concede associação ao condomínio. A configuração positiva exige
persistência durável, banco com RLS forçada e privilégios mínimos, destinatário ativo e
manifesto sintético vigente. Participante fora do manifesto e autorização expirada são negados.
`ALVITRA_SUPPORT_ENABLED=false` é o padrão; não houve configuração remota nem migration 048
no Supabase. A preparação não autoriza abrir o canal à coorte real.

Os testes focados cobrem autenticação, isolamento, autorização atual, resposta humana,
validação, limites, paginação, chave de envio, falha de COMMIT e erros sem conteúdo privado.
O ensaio SQL usa somente container local próprio, login NOINHERIT limitado a `app_runtime`,
originais sintéticos, RLS e vinte contas fictícias em condomínios distintos. Recupera por
nova instância/pool; isso não comprova reinício de processo ou restauração do destino.
O ensaio de navegador usa API `inject` e recursos locais interceptados, sem conexões externas.

### Correções durante a verificação

- O seed SQL reutilizava o mesmo parâmetro como UUID e texto e foi corrigido para parâmetros
  independentes. A falha inicial `42P08` foi do harness; não foi alteração de migration.
- O teste de acesso considerava Bosque não autorizado ao gerente de demonstração, que possui
  associação aos dois condomínios. Agora confere catálogo de suporte vazio no outro condomínio
  autorizado e nega um condomínio efetivamente não autorizado, preservando os testes cruzados.
- A simulação de ACK perdido revelou nome acessível instável no campo desabilitado: o texto
  da mensagem passava a integrar o rótulo. Corrigido com associação explícita label/textarea;
  mantido o teste de falha de rede, texto preservado e replay com a mesma chave, sem duplicata.
- A revisão local encontrou colisão de chave de envio em outro condomínio do mesmo usuário:
  RLS oculta corretamente o recibo anterior, mas a resposta seria 503. O adaptador distingue
  conflito efetivo de falha ao recuperar um novo salvamento e retorna 409 sem ler conteúdo
  de outro escopo. Regressões unitária e SQL real local confirmam o contrato.

Resultados intermediários e falhas preservados sob `.local/support-chat/` e
`.local/pilot-operations/`. Repetir gates afetados contra a candidata isolada final antes
de declarar revisão pronta. Provas locais não validam capacidade do Render para vinte
usuários simultâneos, contratação, backup/restore operacional ou revisão humana da IA.

## Gates locais da candidata isolada

Candidata construída a partir dos 1.378 blobs conferidos do `main` em `c834e88`, sem copiar
as implementações concorrentes. Integrações de arquivos compartilhados preservam o contrato
de startup desse commit; a assinatura distinta da continuação concorrente foi detectada no
typecheck e não foi transportada silenciosamente. Código ainda não integrado ou publicado.

| Gate | Resultado |
|---|---|
| Testes focados | 36 aprovados; cobertura S/B/F/L 98,07/97,36/98,41/98,36%, sem exclusão de produção. Inclui sessão autenticada e rejeição de cabeçalho administrativo forjado. |
| Unitários globais finais | 3.248 aprovados em 246 arquivos; cobertura S/B/F/L 85,93/82,59/90,71/87,75%. |
| E2E globais | 277 aprovados, mais o novo caso de sessão na suíte focada. Primeira execução: 240 aprovados/37 negados por `EACCES` no loopback; repetidos com conexão local autorizada, mesmas assertivas/timeouts. O CI deve repetir a coleção completa na revisão a integrar. |
| Formatação, lint e tipos | Aprovados; lint inicial corrigido sem suprimir regras. |
| Specs | 82 aprovadas no gate estrutural. |
| Segredos | Scanner sem padrão conhecido detectado na candidata. |
| Builds | API e web aprovados. |
| SQL local | Migration 048/RLS, login restrito, replay, nova instância/pool, revogação e vinte contas fictícias passaram; container próprio encerrado. |
| Navegador | Desktop/celular, resposta humana e ACK perdido com replay sem duplicata passaram; zero requisição externa. |

Relatórios em `.local/pilot-real-readiness/2026-12-01/`. A prova SQL está no subdiretório
da candidata `.local/pilot-operations/container-e42f62c04c164a4aa4f645e16dc52cc7`; navegador em
`.local/support-chat/browser-18652`. Os dois gates não são restauração nem carga do Render.
O pacote privado `revisao-das-respostas.html` reúne cinco respostas observadas da IA e suas
fontes fictícias, com campos humanos em branco. Zero aprovações humanas foram registradas;
o pacote não substitui os cem cenários representativos existentes.

Na repetição final com dois workers, o teste de demonstração isolada falhou na confirmação
de login sintético (1 falha/3.248 casos); a execução anterior tinha passado 3.247 antes da
nova regressão de colisão de chave. Os vinte testes de servidor/startup passaram isolados,
e a bateria integral com um worker passou 3.248, sem mudança de código, assertivas ou
timeouts entre essas execuções. A causa exata da falha de confirmação não foi demonstrada;
contenção/arquivo temporário é uma hipótese, não correção funcional. Falha e repetição estão
preservadas em `unit.*.log` e `unit-serial.*.log`. CI da revisão final permanece obrigatório.

### Atualização da base durante a revisão

O primeiro CI do PR 29 passou no head `84d87b6`. Durante sua execução, a pesquisa pública
OpenAI foi integrada pelo PR 27, levando `main` a `5c8898f718921a37017d3eab7af32a10ae78e7b1`.
A candidata foi recomposta dos 1.387 blobs conferidos dessa nova base e da fatia de suporte;
seis arquivos compartilhados foram conciliados, preservando a pesquisa e suas restrições.
O trecho novo do briefing e o ADR 0055 foram lidos: preparação local não substitui entrega
publicada, e nenhuma capacidade foi considerada adiada por decisão do agente.
Os 36 testes focados, formato, lint, tipos, scanner e gate de 83 specs passaram na composição
atualizada. Ela exige novo CI do head atualizado e a revisão completa antes de integração;
não houve publicação ou configuração remota por esta conciliação.

## Liberação real ainda pendente

Concluir classificação e geração hospedadas, limites representativos, qualidade humana,
capacidade no destino, política/termos/poderes e recuperação efetiva do banco/artefatos.
O usuário escolheu todos os tipos documentais, suporte no site atendido por ele e conservação
de documentos/conversas até pedido de exclusão. Prazos de atendimento/exclusão, retenção de
recibos/backups e aprovação de fornecedores/dados continuam separados dessas escolhas.
O teto sintético R$100/dia e a validade até 02/12 às 20h59min59s de Brasília foram preservados.
O piloto real pretendido permanece sem teto financeiro definido; o contrato USD anterior
não será ativado como se fosse a decisão vigente. Nenhum documento real foi coletado.
