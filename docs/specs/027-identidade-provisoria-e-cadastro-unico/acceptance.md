# Critérios de aceitação — Spec 027

## AC-2708 — Configuração pendente não cria outro condomínio para acessar o existente

Dado bootstrap/carteira autorizados e journal inicial recuperado em `condominium_count`,
quando a pessoa escolhe explicitamente um membership existente, então contexto/chats atuais
são revalidados e a UI abre conversa sem chamar criação, interpretação, setup-message ou
setup-history. Etapa, valores e journal permanecem pendentes e idênticos; nenhum setup complete
é inventado. Revogação/contexto ou chats indisponíveis conservam o estado anterior e exibem erro.
Busy/entrada/carga/upload impedem a troca. Sem escolha explícita não há auto-skip do cadastro.

## AC-2709 — Adicionar outro continua pendente, sem reassociação automática

Dado journal com pedido `create_another` e nome/unidades ainda pendentes, ao reentrar a UI
recupera essa etapa, mesmo existindo bootstrap autorizado. Não conclui nem associa o journal
pendente a um chat apenas por causa do bootstrap ou da escolha de membership. Se a pessoa escolhe um membership, só a apresentação muda
para conversa. “Continuar configuração pela conversa” retoma etapa/valores preservados sem
POST, nova fala ou outro pedido de criação. O contexto/chat ativo da conversa é liberado na UI;
nenhum histórico persistido é apagado. A próxima escolha revalida e recarrega seus chats,
e a etapa de nome não conclui/binda usando o condomínio anteriormente escolhido.
Se abrir uma nova conversa no existente, a saudação pertence ao timeline desse chat;
ela não substitui as falas preservadas do cadastro pendente nem as exibe nesse chat.

## AC-2710 - Criação confirmada com associação interrompida retoma antes do próximo condomínio

Dado journal com `createdContext=A` confirmado pelo servidor, count2/index1 e associação
anterior não concluída, ao reentrar a UI revalida A, associa o journal somente ao chat de A
e libera a sessão anterior. A etapa continua `condominium_name`, index2, sem setup complete.
Confirmar nome/unidades de B cria B sem conflito409 por reutilizar a sessão de A; o registro
de criação de A permanece no chat de A, sem reassociação para B. Autorização revogada ou
falha no bind negam a retomada sem concluir ou trocar a criação confirmada. Um bootstrap
ou escolha explícita de outro existente continua sem autorizar esse bind.

> A Spec 068 substitui os critérios de entrada por nome e saída da demonstração por
> código fornecido, sessão persistente e conexão de aparelhos pelo Perfil (05/11/2026).

## AC-2707 — Apelido alfanumérico e diagnóstico correto

Quando a pessoa confirma que prefere ser chamada de `teste4`, a interpretação estruturada é aceita,
o cadastro continua e o perfil conserva esse apelido depois de nova entrada. O identificador de
acesso e as autorizações não mudam. Números isolados, HTML e controles continuam rejeitados.
Uma resposta inválida da interpretação retorna 502 com `setup_interpretation_invalid`, sem expor
conteúdo interpretado; indisponibilidade do provedor retorna 503 com `ai_provider_unavailable`.
Em ambos os erros, a mensagem digitada fica disponível para nova tentativa na mesma etapa.

## AC-2706 — Demonstração local sem fala fictícia

Dado runtime de desenvolvimento/local, quando entrar, então a interface abre sem requisitar boas-vindas/retomada ao provedor e informa operacionalmente a ausência de IA. Não exibe balão vazio nem fala pronta. Novo cadastro permanece pendente e sem anexos/turnos de configuração; perfil previamente confirmado pode ser restaurado e consultar documentos autorizados. Não inferir nome de usuário como nome de tratamento nem criar contexto automático. Runtime com provedor mantém a configuração normal.

## AC-2701 — Entrar somente com nome de usuário

**Dado** que a pessoa abre a demonstração  
**Quando** a tela de entrada aparece  
**Então** existe somente o campo “Nome de usuário” e o botão “Entrar”  
**E** um texto informa que o acesso é provisório, sem senha e usado para separar testes  
**E** informa que a autenticação definitiva será feita futuramente pelo WhatsApp.

## AC-2702 — Separar usuários sintéticos

**Dado** dois nomes de usuário diferentes  
**Quando** cada pessoa entra e cria seu contexto  
**Então** recebem identificadores sintéticos diferentes  
**E** condomínios, documentos e histórico de uma identidade não aparecem para a outra.

## AC-2703 — Fazer o cadastro apenas na primeira vez

**Dado** um nome sem condomínio autorizado  
**Quando** entra no chat  
**Então** a Alvitra pergunta como a pessoa prefere ser chamada  
**E** se a pessoa responder apenas uma saudação ou algo que não pareça nome, a Alvitra pergunta
novamente sem salvar essa resposta no perfil  
**E** quando for uma saudação, responde ao cumprimento antes da pergunta  
**E** não oferece exemplo nem sugere um nome para a pessoa  
**E** quando a pessoa pedir um exemplo, responde ao pedido sem salvar a frase como nome\
**E** somente depois pergunta quantos condomínios administra  
**E** coleta nome e unidades de cada condomínio na conversa  
**Quando** a pessoa fizer uma pergunta, pedir uma explicação, corrigir um dado ou responder com
linguagem natural, inclusive números por extenso  
**Então** a Alvitra interpreta o turno junto do histórico recente e responde de acordo com o sentido  
**E** não usa uma lista local de frases para decidir a intenção  
**E** permanece na pergunta atual quando não houver uma resposta válida para ela  
**Quando** a pessoa declarar explicitamente uma correção de nome durante outra pergunta do cadastro\
**Então** a Alvitra atualiza o nome e repete a pergunta interrompida\
**E** não exibe asteriscos de Markdown como texto da mensagem\
**Quando** o mesmo nome entra novamente depois da configuração  
**Então** o chat é retomado sem repetir as perguntas de cadastro.

## AC-2704 — Chamar o síndico pelo nome

**Dado** um nome de usuário válido informado na entrada  
**Quando** a pessoa acessa pela primeira vez  
**Então** esse identificador não é usado como nome pessoal  
**E** a Alvitra pergunta na conversa como a pessoa prefere ser chamada  
**Quando** conclui o cadastro, retoma o chat ou responde uma mensagem  
**Então** a fala é endereçada ao nome confirmado na conversa  
**E** esse nome não é inferido do identificador, de documentos nem compartilhado com outra identidade.

## AC-2705 — Retomar após recarga ou nova aba

**Dado** que a pessoa já entrou na demonstração  
**Quando** recarrega o app ou abre outra aba  
**Então** o último nome fica preenchido para facilitar a entrada  
**E** ainda é possível substituí-lo por outro nome antes de entrar  
**E** conversas e documentos não são persistidos pelo mecanismo de preenchimento.
