# Critérios de aceitação — Spec 011

## AC-1101 — Ambiente separado

**Dado** que a operação propõe receber um documento real  
**Quando** o ambiente não tem provedor, região, TLS, storage privado, backup testado e políticas aprovadas  
**Então** a entrada é bloqueada e nenhum dado real é recebido.

## AC-1102 — Consentimento e autorização

**Dado** um participante potencial  
**Quando** não há aceite do termo e confirmação de autorização documental  
**Então** ele não recebe acesso ao upload do piloto.

## AC-1103 — Isolamento em operação

**Dado** dois condomínios participantes  
**Quando** um usuário envia, consulta, exporta ou exclui dados  
**Então** a operação alcança somente o `condominium_id` autorizado e os testes de revogação e purge preservam o outro condomínio.

## AC-1104 — Resposta segura

**Dado** uma pergunta do piloto  
**Quando** há evidência suficiente  
**Então** a resposta exibe documento, versão, página e trecho verificáveis; caso contrário, se abstém e explica a limitação.

## AC-1105 — Incidente e encerramento

**Dado** um incidente, pedido de exclusão ou gate reprovado  
**Quando** a operação é notificada  
**Então** o piloto é pausado, o acesso é revogado conforme a política aprovada e nenhuma reabertura ocorre antes de revisão independente e novos gates aprovados.

## AC-1106 — Métricas minimizadas

**Dado** uma semana de piloto encerrada  
**Quando** a equipe consolida resultados  
**Então** mede uso, feedback, tempo, custo e incidentes com dados minimizados, sem copiar conteúdo documental nem qualificar comercialmente o participante por seu acervo.

## AC-1107 — Candidata verificável

**Dado** o início ou a ampliação pretendidos do piloto, com agenda ainda a definir na decisão de 30/11/2026

**Quando** falta gate aplicável no commit/configuração efetivos, revisão independente ou cobertura >=80% nos quatro indicadores

**Então** o uso real continua bloqueado, ainda que ensaios anteriores de histórico/worker tenham passado.

## AC-1108 — Digitalizados e fotos

**Dado** PDF digitalizado ou foto autorizada

**Quando** OCR/interpretação, qualidade, limites, privacidade do fornecedor ou evidência no gateway de destino não foram validados com sintéticos

**Então** o caminho real permanece indisponível; material ilegível não sustenta afirmação nem citação inventada.

## AC-1109 — Avaliação presencial minimizada

**Dado** uma sessão preparada com tarefas em celular e computador

**Quando** participante realiza consulta, confere fonte, encontra limite de evidência e retoma histórico

**Então** facilitador mede tempo, conclusão, intervenções e confiança sem copiar conteúdo real para registros técnicos; áudio/vídeo/tela ficam desligados salvo consentimento específico aprovado.

## AC-1110 — Rascunho não libera dados

**Dado** termo, autorização, aviso ou matriz de papéis preparados

**Quando** base legal, controlador/operador, retenção/backups, fornecedores/transferências ou responsáveis competentes continuam pendentes

**Então** os materiais continuam rascunhos e a política sintética vigente não é substituída.

## AC-1111 — Piloto sem WhatsApp e com continuidade

**Dado** um participante do piloto fechado com código da equipe

**Quando** volta no mesmo navegador ou conecta outro aparelho autorizado à mesma conta

**Então** a sessão válida restaura sem digitar código novamente no aparelho lembrado e o
histórico completo de ambos os lados permanece disponível; não há etapa de telefone/WhatsApp.
Nova confirmação é necessária em novo aparelho ou nas exceções de saída, limpeza de cookie e
revogação. A integração WhatsApp fica reservada à abertura pública, sem bloquear a preparação
do piloto; restauração efetiva do histórico continua gate obrigatório.

## AC-1112 — Definição da etapa interna sem liberação implícita

**Dado** que o usuário definiu somente equipe interna, datas a definir e inclusão de PDFs digitalizados e fotos, além de PDFs textuais

**Quando** a operação registra a fase 1 de preparação

**Então** a definição distingue formatos desejados da disponibilidade validada, não atribui à equipe interna o tamanho da futura coorte externa e mantém dados exclusivamente sintéticos e teto global de R$100/dia em UTC. Datas a definir não renovam a autorização vigente até 02/12/2026 às 20h59min59s de Brasília nem autorizam ativar OCR/fotos, novos provedores ou dados reais. A agenda e a renovação ficam explicitamente pendentes, sem impedir o registro dessa definição.

## AC-1115 - Agenda revista e orçamento sem teto definido

**Dado** a revisão explícita de 01/12 para 20 síndicos, reunião de apresentação em 04/12,
Supabase pago no início dos testes e retirada do teto de US$100

**Quando** a equipe prepara o piloto real

**Então** aplica RQ-1108 sobre as decisões anteriores de AC-1113/1114: não exige abertura
durante a reunião, não contrata agora, preserva 45 dias desde a abertura efetiva e não
trata US$100 ou outro limite financeiro inventado como orçamento vigente. O objetivo é
minimizar dólares por tarefa útil com rastreabilidade de consumo e qualidade preservada.
O registro não desativa controles técnicos nem altera runtime ou fatura; a configuração
que implementa a política revista exige adaptação e prova antes da abertura. Recibos,
moedas, isolamento, recuperação e condições para dados reais permanecem preservados.
Os dois materiais e o slide ficam na conversa, sem salvamento em destino externo.

## AC-1116 — Tipos documentais, suporte e conservação (RQ-1109)

**Dado** o pedido de incluir todos os documentos e de suporte humano no próprio site

**Quando** a equipe prepara a abertura

**Então** não limita categorias silenciosamente nem apresenta classificação por nome de
arquivo como entendimento do conteúdo. Reconhece leitura/classificação incertas e preserva
limites/autorização por condomínio. O participante compartilha somente mensagens enviadas
ao suporte; a conta responsável não recebe o acervo/conversa da IA por essa função.
Fim da janela de 45 dias não apaga documentos ou conversas: a conservação escolhida é até
pedido de exclusão. Ausência de prazo de atendimento, tratamento de backups, política,
revisão e prova no destino mantém esses gates pendentes; não se presume aprovação real.
