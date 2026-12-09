# Aceitação - Spec 086

## Liberação autorizada em 08/12/2026

AC-8628 (P0, RQ-8612): o gate PostgreSQL 17 novo executa o leitor real da política e o
controlador de capacidade, sem mocks de SQL. Política por membro habilitada sem hashes
retorna 167772160; desabilitada retorna 26214400. Identidade UUID e alias devem funcionar.
O ensaio recusa ambiente não confirmado antes da conexão e não usa banco operacional.

| ID | Prioridade | Cenário e resultado esperado |
|---|---|---|
| AC-8624 | P0 | Modo ausente/exato exige SHA aprovado; modo por membro é explícito e preserva ingresso, integridade e revalidação. |
| AC-8625 | P0 | PDF de 160 MiB é admitido; +1 byte e demais formatos acima de 10 MiB são recusados. Revogação ou desabilitação impede publicação. |
| AC-8626 | P0 | Startup sem flag conserva 25 MiB; flag inválida, demo, memória inválida e schema ausente falham. Configuração positiva liga política PostgreSQL ao controlador. |
| AC-8627 | P0 | SQL sintético prova modo exato/membro, isolamento, falta de membership, desabilitação e negativa de alteração da política pelo runtime. |

| ID | Prioridade | Cenário e resultado esperado |
|---|---|---|
| AC-8601 | P0 | Política ausente/desabilitada, advisor, outro condomínio ou revogação impedem admissão/leitura; nenhum arquivo é publicado. |
| AC-8602 | P0 | Bloco >1 MiB, total >limite, hash/tamanho/assinatura divergentes e cancelamento removem temporário próprio; original anterior permanece idêntico. Cancelamento durante autorização final ou após I/O de finalização impede publicar referência e remove o temporário próprio. Alterar bytes após open faz readRange recusar, mesmo com tamanho igual. |
| AC-8603 | P0 | Um upload ativo; segundo é recusado. Escrever aguarda cada bloco; referência somente após integridade e fechamento. |
| AC-8604 | P0 | Original financeiro sintético de 130.158.750 bytes admitido em blocos <=1 MiB; download incremental tem SHA original; medir RSS sem carregar Buffer integral na prova. |
| AC-8605 | P0 | Extração por intervalos preserva contagem e textos/hashes das 399 páginas conforme gabarito independente; 287 sem texto permanecem revisão. Os quatro PDFs menores mantêm suas 24 páginas. |
| AC-8606 | P0 | Checkpoint de OCR só executa página pendente após autorização atual e CAS; revalidar após CAS reserved e antes de iniciar o renderer, negando revogação/cancelamento sem renderização ou OCR; revalidar autorização e sinal de cancelamento depois do await que grava dispatched e antes de chamar o adapter. Revogação ou abort durante esse CAS conserva dispatched/incerto, com zero chamadas ao adapter e sem retry/refund automático. Resultado payload índice0 mapeia ao índice original. Bytes do renderer são copiados privadamente antes do hash/await e conferidos antes do dispatch; mutação posterior da referência do renderer não altera bytes autorizados. Escopo/hash divergente e CAS concorrente negam. |
| AC-8607 | P0 | Reidratar checkpoint concluído não repete OCR. `dispatched`, erro incerto e falha de persistência após envio não reenviam. Revogação antes da publicação não entrega resultado. Revalidar autorização/sinal depois de load do checkpoint e depois de CAS completed/needs_review antes de retornar: revogar durante load de checkpoint completo nega finished; revogar no CAS completed nega page_completed, conservando o resultado privado/incerto e sem repetir OCR. |
| AC-8608 | P0 | Adapter ausente, autorização negativa, payload excedente, resultado incompleto, baixa qualidade ou financeiro não verificado nunca liberam indexação/ready. Mocks identificados como mecânicos. |
| AC-8609 | P0 | Rota pública continua 25 MiB e não registra novo caminho por default; a 051 preparada conserva negativa acima de 25 MiB sem política/autorização positivas. Original, versão, página, offsets e perfil de embeddings existentes não mudam. Comparação compilada e composição bytea injetada precedem proposta de arquitetura maior. |
| AC-8610 | P0 | Em serviço PostgreSQL efêmero confirmado, 051 inicia disabled, conserva upload pequeno, nega grande sem política/hash/bytes/remetente/validade corretos e não permite ao runtime alterar autorizações. Admissão positiva fica isolada por tenant; desabilitar conserva leitura do original grande já gravado. Se a candidata inclui 052, provar 001–050 → 051 e seus casos → 052 e seus casos → repetir casos 051, com hashes/ordem em recibo próprio, PostgreSQL 17 e banco novo marcado. Confirmação/flag ausentes, alvo remoto ou major diferente negam; nenhum banco existente é reutilizado. Gate SQL preparado, ainda não executado nesta candidata. |

## Integração API e cliente

| ID | Prioridade | Cenário e resultado esperado |
|---|---|---|
| AC-8611 | P0 | Capacidade ausente/negativa, inválida, expirada ou de outro ator/tenant mantém 25 MiB. Apenas capacidade autenticada válida pode permitir tentativa grande; nomes/extensão/tamanho não autorizam conteúdo. Revogação de sessão/membership durante o await da política impede devolver capacidade de sucesso, mesmo que a leitura da política já tenha encontrado uma aprovação. |
| AC-8612 | P0 | Sem sessão, advisor, chat alheio, tamanho inválido ou política negativa são recusados antes de consumir/stagear corpo grande; nenhum bytea/journal/original é criado. |
| AC-8613 | P0 | PDF grande percorre parser binário em fluxo, staging privado, SHA/EOF/bytes, revalidação e adapters bytea; cliente não chama arrayBuffer/FileReader/base64 para memória/hash do arquivo grande. |
| AC-8614 | P0 | Declaração divergente, hash/assinatura incompatível, excesso e prazo produzem erro estável, cleanup próprio e slot livre; autorização final cancelada não publica referência. Na opção configurada, PDF declarado pequeno também precisa terminar com a quantidade declarada: declarar 5 e enviar 6 ou 4 bytes retorna 422, sem reservar memória pelo valor falso nem criar original. Ausência de declaração conserva o limite pequeno existente. |
| AC-8615 | P0 | Dois uploads em tenants distintos disputam a mesma admissão: somente um recebe corpo; outro recebe 503 sem fila. Memória insuficiente também recusa antes do corpo. Slot permanece até o processamento local de fundo terminar. |
| AC-8616 | P0 | Revogação de sessão, membership/revisão ou aprovação durante ingresso impede persistência/publicação, limpa staging e não chama IA. |
| AC-8617 | P0 | Perda de resposta após commit/ACK incompleto conserva request ID e consulta recibo; retry retorna mesmo documento/versão sem novo original ou mensagem de upload duplicados. |
| AC-8618 | P0 | Reseleção de File com metadata igual conserva operação indeterminada; bytes diferentes com o mesmo ID são negados pelo servidor, nunca tratados como o upload confirmado anterior. Exemplo: selecionar A e depois B com a mesma selection-key e bytes distintos; se a capacidade de B responder antes da de A, B permanece selecionado. Sucesso ou erro atrasado de A não substitui o File, mensagem ou erro da intenção B. Arquivos com selection-keys diferentes continuam sendo fundidos, independentemente da ordem das respostas. |
| AC-8619 | P0 | GET receipt tem escopo ator/tenant/chat, revalida replay e retorna confirmed ou unconfirmed honestos sem nova operação, corpo original, orçamento ou envio. Outro contexto não recupera IDs. Se o chat for removido/ocultado durante o await de validateReplay, a guarda final também confere o chat e retorna 403, nunca confirmed. |
| AC-8620 | P0 | Cancelamento antes do commit limpa staging; depois de resultado ambíguo mantém reconciliação. Não promete exclusão de original já confirmado nem cria novo ID automaticamente. |
| AC-8621 | P0 | Texto e anexos da origem são preservados em retry/needs_review; não sobrescrever novo rascunho nem enviar /questions quando qualquer documento estiver em revisão. Troca de visita não recebe resultado ou pergunta tardia de outra. Dentro da mesma visita, prevalece a intenção de seleção mais recente para cada chave; resposta antiga não pode apagar ou substituir mensagens/erros da seleção posterior. |
| AC-8622 | P0 | Financeiro sintético real de 130.158.750 bytes mantém SHA, 399 páginas, 112 textuais/287 pendentes e ZERO chunks/análises/fontes publicadas; original privado e catálogo corretos. Medir RSS compilado/bytes/bloco/prazo, sem inventar OCR. |
| AC-8623 | P0 | Caminho não configurado, arquivos pequenos, imagens/Word, JSON de perguntas, recibos existentes e worker serial mantêm seus contratos; nenhum startup positivo ou manifesto é ativado. |

Exemplo AC-8617/RQ-8609: se POST ou GET receipt do caminho grande falhar com TypeError
nativo ("Failed to fetch"/"NetworkError"), a interface mostra "O recebimento do arquivo ainda
não foi confirmado. Tente novamente para conferir o estado deste envio.", conserva o mesmo ID
e não inicia POST automaticamente. No retry explícito, consulta o mesmo receipt; confirmação
não repete o upload. Respostas HTTP401/403/409/413/422 continuam específicas e intactas.
