# Aceitação — Spec 073

Estado consolidado e evidências por critério: [matriz de aceitação](matriz-aceitacao.md).

- **AC-7301:** criar comunicado ou outro tipo, revisar convenção e oferecer melhoria usam o mesmo fluxo, com texto/procedência e sem arquivo antes da decisão.
- **AC-7302:** revisão posterior invalida confirmação anterior; hash/revisão divergentes são recusados; repetição idêntica não duplica resultado.
- **AC-7303:** PDF só contém texto confirmado e referências autorizadas; fonte revogada/alterada ou outro condomínio/chat impede entrega.
- **AC-7304:** revisão não altera bytes/hash do original nem promove o rascunho a evidência automaticamente.
- **AC-7305:** DOCX textual preserva ordem e locadores; pacote malicioso, expansão excessiva, referência externa e extração incompleta falham explicitamente.
- **AC-7306:** relato e reunião produzem transcrição com tempos, incerteza e falantes; nomes/votos/deliberações ausentes não são inventados.
- **AC-7307:** áudio/formato/tamanho/duração/custo fora do contrato é recusado sem chamada; transcritor indisponível não fabrica ata.
- **AC-7308:** texto longo, acentos e quebras geram PDF multipágina completo; conteúdo incompatível falha sem corte/arquivo parcial.
- **AC-7309:** falha de gravação/geração é explícita e retentativa recupera revisão confirmada sem nova cobrança; reinício recupera propostas no adaptador durável.
- **AC-7310:** interface permite revisar e confirmar pelo chat, preserva estado na falha e oferece somente a cópia autorizada para baixar.
- **AC-7311:** testes usam apenas sintéticos; provedores reais, serviços e faturamento continuam desativados.
- **AC-7312:** selecionar/visualizar o áudio ou mudar modo não envia conteúdo; somente pedido explícito pelo botão de envio inicia transcrição e rascunho. Mudar chat cancela a continuidade e impede abrir resultado no contexto novo.
- **AC-7313:** relato e reunião geram rascunhos editáveis resumidos, com referências de tempo e origem; a transcrição integral continua consultável separadamente. Incertezas e dados ausentes ficam pendentes, sem nomes ou votos inventados.
- **AC-7314:** revisão/PDF preservam referência do áudio; original ou transcrição alterados/removidos impedem leitura/confirmação/download; nenhuma fonte de outro chat/usuário/condomínio é aceita.
- **AC-7315:** falha de rede após transcrição/proposta permite recuperar a mesma tentativa, sem chamada adicional e sem substituir revisão já editada/confirmada. Request ID usado com outro pedido é recusado.
- **AC-7316:** áudio dentro dos limites do transcritor e do redator usa a transcrição integral para redigir o resumo, sem duplicar o texto do rascunho no journal; revisão humana longa é recuperável. Excesso de entrada/saída/páginas é explícito, sem truncamento ou PDF parcial.
- **AC-7317:** transcrição com redundâncias e vários assuntos resulta em ata resumida por tópicos, com discussões, propostas, deliberações relatadas e encaminhamentos distintos, sem copiar todas as falas.
- **AC-7318:** referência inexistente, citação fabricada, número sem apoio, trecho incerto usado como fato, nome/decisão inferidos ou omissão material impedem a proposta e o PDF.
- **AC-7319:** verificação recebe toda a transcrição e o plano, confere cada afirmação/tipo de decisão e cobertura; negação ou proposta não se converte em aprovação. Falta de dados vira pendência.
- **AC-7320:** concorrência, perda de resposta e falha ao persistir proposta não repetem redação/conferência. Etapa incerta não é reenviada; saída rejeitada não vira fallback extrativo.
- **AC-7321:** indisponibilidade do redator é mostrada antes de enviar áudio novo. Recuperar ata extrativa permite pedir redação nova da mesma transcrição; não retorna a versão extrativa como se fosse a ata redigida.
- **AC-7322:** salvar rascunho permite oferta contextual de melhoria com alterações visíveis; aceitar cria revisão não confirmada, recusar conserva a base e impede nova oferta da mesma revisão. Nenhum PDF é gerado pela oferta ou aceite.
- **AC-7323:** geração concorrente/retentativa não repete o agente; oferta não aplica sobre base editada/confirmada, nem em outro chat/usuário/condomínio. Mudança de palavras/números, fonte indisponível ou resultado incerto bloqueia aplicação.
- **AC-7324:** PostgreSQL local com migrations recupera Word e revisão confirmada em nova instância e após restore, preservando original/hash/blocos e negando contextos cruzados e fonte revogada.
- **AC-7325:** áudio sintético persistente recupera original/transcrição/ata após recriar serviços e restore, sem nova transcrição. Expiração, exclusão, revogação ou outro chat/usuário/condomínio impedem leitura e PDF.
- **AC-7326:** purga remove original/transcrição/rascunhos, conserva tombstone sem conteúdo e tentativa consumida; reaplicação após restore não afeta outro tenant. Falha incerta não repete chamada. Startup sem composição sintética explícita continua negado e todos os ensaios têm zero chamadas externas.
  Na substituição atômica do índice do journal, erro transitório de arquivo (`EPERM`/`EACCES`/`EBUSY`)
  admite até cinco tentativas de I/O sob o mesmo lock; não remove o índice vigente nem repete
  transcrição/modelo. Erro permanente ou teto esgotado mantém falha/quarentena, sem confirmar gravação.
- **AC-7327:** criar comunicado/relatório ou revisar documento autorizado produz proposta com texto, antes/depois, justificativas, fontes e pendências. Aceite cria rascunho não confirmado; somente confirmação posterior permite PDF, sem alterar o original.
- **AC-7328:** offsets/trechos falsos, referências externas ao pacote autorizado, número sem apoio, alteração sem texto correspondente ou cobertura incompleta impedem a proposta. Relato conserva procedência e não vira fato documental confirmado.
- **AC-7329:** conferente separado recebe fontes e plano completos; resultado omitido, negação invertida, omissão material ou revisão indisponível impede proposta. Falta de dados gera pedido de contexto, sem rascunho aplicável ou PDF.
- **AC-7330:** retry/concorrência e falha ao gravar proposta/decisão não repetem as etapas. Envio incerto não é reexecutado. Replay do aceite conserva rascunho já editado ou confirmado; recusa não cria rascunho.
- **AC-7331:** fonte alterada/revogada, outro usuário/condomínio/chat, origem não aceita ou colisão com rascunho existente bloqueiam aplicação/PDF sem sobrescrever conteúdo humano. Persistência PostgreSQL recupera proposta e decisão após recriar API.
- **AC-7332:** abrir/selecionar/recuperar não gera proposta; somente pedido explícito. UI mostra antes/depois e origem, aceita/recusa e abre o editor existente; mudança de contexto não apresenta resultado no chat novo. Ensaios/evals são sintéticos e startup sem modelo permanece negado.
- **AC-7333:** seis finalidades usam reservas compartilhadas; limite, política desabilitada/divergente, revogação e erro de persistência negam chamadas. Resultado validado é salvo antes do orçamento concluir; falha conserva compromisso e replay não repete envio/reserva.
- **AC-7334:** restore anterior ao envio conserva recibos externos e não refaz transcrição/redação/conferência/melhoria ausente no snapshot. Journal/cofre indisponível nega, sem backend alternativo nem liberação por tempo.
- **AC-7335:** TTL não renova em edição/confirmação/retry/API nova/restore; expirado, tombstone, relógio regressivo ou origem sem recibo impede entrega/uso. Manutenção limitada expurga expirados, sem IA, cron ou nova cota.
- **AC-7336:** exportação inclui conteúdo/decisões/edições e procedência somente do contexto autorizado; purga pai → derivados conserva originais independentes, hashes/consumo e tombstone sem conteúdo. Falha após decisão mantém bloqueio e reaplicação idempotente no PostgreSQL/restore não afeta outro tenant.
  Fontes de revisões históricas também são revalidadas; colisão entre áudio/rascunho é negada.
  Filho criado durante purga permanece em quarentena e é recolhido pela reaplicação, sem entrega de conteúdo antigo.
- **AC-7337:** comandos/harnesses usam somente sintéticos, configuração explícita, sem `.env`, serviços, dependências, transporte real ou cobrança. Startup continua negado; prova simulada não aprova política/custódia ou qualidade real.
- **AC-7338:** síntese bem-sucedida de um original completo/confirmado pode oferecer organização de espaços/quebras, com antes/depois e fontes completos. Todas as palavras, pontuação, números e ordem permanecem; alteração além disso é negada. Nenhum rascunho/PDF antes do aceite e confirmação separados.
- **AC-7339:** mesmo original/resultado conserva identidade e decisão em retry, concorrência e nova API; recusa não reaparece como oferta. Texto idêntico, falta de contexto ou lote ambíguo não cria oferta aplicável. Seleção/histórico não avalia nem redige.
- **AC-7340:** fonte incompleta, alterada/revogada ou contexto cruzado bloqueia oferta/aceite/PDF; falha incerta não repete agente. Erro de avaliação é estado operacional explícito e não apaga síntese válida nem declara melhoria concluída.
- **AC-7341:** demonstração percorre análise → oferta → decisão → editor → confirmação → PDF e recuperação, com casos de recusa/sem melhoria/troca de chat e original preservado, desktop/celular sem overflow, zero transporte externo. Matriz cobre todos os critérios e mantém qualidade real/liberação pendentes.
  Recibos automáticos continuam no registro interno; histórico público conserva oferta e decisões
  humanas sem atribuir instruções/etapas automáticas ao síndico ou à fala da assistente.
- **AC-7342:** corpus sintético tem casos documentais e de áudio com fontes/escopo, gabaritos de fatos e proibições, cobertura de negações/conflitos/abstenção/alto risco. Hash/versão identificam o pacote; entradas destinadas ao modelo não contêm o gabarito ou os rótulos de resultado esperado.
- **AC-7343:** formulário humano nasce pendente; ausência, identidade/revisão incompatível ou resultado simulado não aprova semântica ou produção. Achados de referência falsa, omissão, número/negação/decisão incorretos, registrados na rubrica, bloqueiam a agregação. O ensaio verifica esse bloqueio, sem alegar detecção semântica autônoma. Comando offline produz relatórios de integridade e ensaio, sem IA ou rede.
- **AC-7344:** comando explícito de áudio usa somente voz local pt-BR instalada e roteiros fictícios; WAV, hashes e tempos são verificáveis. Voz ausente, formato inválido ou escopo divergente falha sem download/fallback. Amostras não são rotuladas como transcrição real homologada.
- **AC-7345:** proposta operacional traz valores e responsabilidades revisáveis, capacidades/limitações e decisões pendentes; permanece disabled, orçamento externo zero e sem importar no startup. Ensaio simulado verifica retenção/purga, cofre/restore e bloqueios de consumo, sem alterar política vigente ou liberar produção.
- **AC-7346:** adaptadores locais explícitos usam somente Codex/ChatGPT já contratado e whisper.cpp offline, sem chave de API, ferramentas, shell, fallback pago ou ativação de startup. Abort/timeout, eventos de ferramenta, saída parcial/inválida e modelo/binário divergentes falham sem retry automático. Conferência de original idêntico aceita ausência de oferta/pergunta quando antes/depois e cobertura forem corretos; não exige fabricar melhoria.
- **AC-7347:** execução técnica real registra resultados e hashes por caso sintético, separa entradas dos gabaritos e redação da conferência, mede transcrição local com tempos e procedência. Não rotula revisão por modelo como aprovação humana nem ativa limites/serviços. Ausência de evidência mantém gate pendente.
- **AC-7348:** purga de derivados conserva integralmente mensagens públicas salvas, IDs, papéis e ordem; remove payloads e texto de recibos internos, preservando a marca que os oculta. Reaplicação/restore mantém tombstones, isolamento e bloqueio do artefato, sem mensagem humana fabricada ou adoção da proposta operacional.
- **AC-7349:** caderno financeiro sintético tem exatamente 300 páginas úteis e variadas, movimentações e documentos de apoio, gabarito prévio independente e achados distribuídos; upload preserva bytes e leitura confere todas as páginas, sem apenas amostrar início/meio/fim.
- **AC-7350:** documentos integrantes com identificação/período explícitos são analisados e citados na paginação original; ausência, conflito, troca de tenant, página ou versão bloqueia a alegação integral, sem inventar documento ou paginação.
- **AC-7351:** dez pontos de conferência e cálculos reproduzíveis encontram divergências, lacunas e comparações do gabarito, com fontes verificáveis; casos saudáveis não viram fraude ou problema inventado. Alteração relevante no fim do caderno modifica o resultado ou invalida sua origem.
- **AC-7352:** redação/conferência reais usam apenas entradas autorizadas e resultados verificáveis, sem gabarito; recebem recibos antes do envio, não repetem etapa incerta e produzem relatório completo com todas as verificações, não uma frase ou resumo sem fontes.
- **AC-7353:** relatório é rascunho privado recuperável, exige confirmação exata para PDF e revalida o hash de todas as páginas e autorização em leitura/edição/download; referências de saída têm teto de quinhentas sob os limites existentes de bytes/páginas. Startup e proposta operacional permanecem inativos.
- **AC-7354:** comunicado que reproduz a regra de 24 horas e relato de umidade sem diagnóstico dispensam revisão especializada do texto; recomendação de investigação técnica da causa é preservada. Alteração substantiva real continua protegida. Ambos os feedbacks humanos ganham regressões e evidência corrigida.
  A classificação estrita do servidor prevalece sobre sugestão excessiva do modelo, sem modificar
  texto ou pendências. Conferência separada recebe a classificação da política; cópia de contrato,
  convenção, revisão de norma ou alteração substantiva não ganha essa exceção. Saída bruta do
  modelo permanece verificável nos recibos reais do ensaio.
- **AC-7355:** Manutenção de R$ 9.688,75 com 24 notas não canceladas de R$ 9.382,80 informa automaticamente suporte parcial e R$ 305,95 pendentes, com citações dos apoios e pedido específico da parcela. Suporte completo continua confirmado; ausente continua desconhecido.
- **AC-7356:** repetição de identificador, ambiguidade, duplicidade de lançamento ou soma excessiva não confirma suporte integral/parcial inequívoco nem produz saldo pendente negativo. Apoio de outra competência é excluído da soma; eventual suporte parcial considera apenas os apoios válidos da competência. Fontes continuam verificáveis e não certificam pagamento.
- **AC-7357:** no editor do chat, consulta de versões/balancetes e seleção não chamam modelo; pedido explícito abre rascunho financeiro completo no editor comum. Sem transporte habilitado, geração negada e recuperações autorizadas preservadas; sem ativar startup/limites.
- **AC-7358:** navegador percorre seleção → pedido → edição → confirmação → PDF → recarga/recuperação, incluindo falha de resposta e troca de chat, sem chamada duplicada, vazamento ou perda de edição. Estados operacionais não viram fala da assistente.
- **AC-7359:** 300 páginas e relatório editado/confirmado persistem em PostgreSQL real local, recuperados por processo separado e destino restaurado sem RAM compartilhada ou modelo; bytes/hash/PDF e dados autorizados permanecem iguais. Cofres/política reais não são adotados.
- **AC-7360:** após reinício/restore, outro contexto, fonte alterada na página 300, remoção/revogação e despacho incerto negam entrega ou geração indevida. Resultados antigos concluídos permanecem legíveis; pedidos antigos incompletos incompatíveis não são enviados silenciosamente.

- **AC-7361:** sem manifesto filho não há redator; manifesto inválido, vencido, real, moeda/modelo/revisão divergentes ou escopo/hash não aprovado impede startup/envio, sem chamada externa.
- **AC-7362:** redação e conferência usam somente Responses/OpenAI, prompts/schemas existentes, store:false e ferramentas vazias. Saída parcial, recusa, JSON inválido, excesso, timeout ou cancelamento falha sem retry/fallback.
- **AC-7363:** duas reservas de R$5 usam o mesmo ledger BRL e revisão parental; limite, revogação entre reserva/despacho, erro de banco e repetição/instância nova não produzem envio extra ou cota nova. Identidade não muda com revisão/payload.
- **AC-7364:** fluxo hospedado sintético prepara proposta, confere separadamente, recebe aceite, permite edição e só entrega PDF da versão confirmada. Novo processo lê o salvo sem modelo; outro usuário/chat e fonte alterada são negados. Prova publicada e qualidade real são registradas separadamente de mocks.
  `persistent-startup.test.ts` verifica também autoria hospedada, pesquisa pública e seis
  administradores de relatos/suporte na mesma composição, sem IA no startup; manifesto filho
  inválido falha antes dos pools/listener (AC-7361).

- **AC-7365 / RQ-7301:** a conversa inicial não mostra botão de preparação nem editor vazio.
  “Criar e revisar documentos” fica no menu de documentos e abre o editor contextual com título,
  foco e ação Fechar. Selecionar resposta/rascunho também abre o editor; abrir/fechar não salva
  ou gera PDF. Trocar de chat não transporta abertura ou conteúdo. Desktop/celular sem overflow.
