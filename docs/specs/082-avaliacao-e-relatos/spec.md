# Spec 082 — Avaliação por mensagem e relatos privados

**Status:** base individual implementada; ampliação para seis administradores em preparação, sem ativação no destino
**Responsável:** produto, engenharia e segurança
**Atualizado em:** 2026-12-02

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Permite indicar falhas na ajuda recebida sem repetir a conversa. |
| Público | §3 | Atende síndicos moradores e profissionais. |
| Proposta de valor | §§5 e 6 | Conserva a conversa como experiência principal. |
| Prioridades do MVP | §7, Bloco 1; §8 | Detalha o feedback já autorizado, inclusive no histórico completo. |
| Segurança e confiança | §§9 e 10 | Relato explícito e privado, vinculado ao registro original e separado de evidência. |
| Validação e métricas | §§13 e 14 | Mede correção e incompletude e prepara triagem humana com regressões sintéticas. |

### Limites respeitados

Não reintroduz o painel administrativo retirado pelas Specs 012/016. A recepção é uma caixa
compacta sobre o chat, limitada ao comentário deliberadamente enviado e referências opacas da
mensagem. Não lista acervo, perguntas, respostas, fontes ou participantes. A configuração de
destinatário não concede associação a condomínio. Não altera o prompt, não chama IA e não
executa correção automática ou envio externo. A continuação explicitamente autorizada em
01/12 inclui validar e publicar esta fatia, após os gates, sem abrir o piloto com dados reais.

### Divergências da visão

Nenhuma: feedback dentro da conversa é previsto no Bloco 1. A caixa de relatos é um controle
contextual de suporte solicitado em 01/12, não um dashboard de gestão (§11). A leitura ampla de
conversas/documentos pela administração permanece fora do escopo e exigiria outra decisão.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Avaliar respostas concluídas da Alvitra e entregar relatos explícitos à conta responsável,
sem controles de avaliação nas boas-vindas ou na configuração inicial.

## 2. Promessa testada

> Posso indicar o que faltou ou deu errado na mensagem certa e confirmar que meu relato foi salvo.

## 3. Usuário primário

Síndico usando a conversa e titular da conta destinatária realizando triagem humana.

## 4. Escopo

Três opções discretas: **Correto**, **Incompleto**, **Incorreto**. Inclui documentos,
respostas gerais, abstenções e histórico paginado. Por ajuste solicitado em 02/12/2026,
saudações e cadastro não exibem avaliação nem consultam avaliações anteriores.
Reutiliza classificações da Spec 001 e o
endpoint de respostas quando houver resposta identificada; mensagens auxiliares usam extensão
do mesmo serviço. A nova persistência cobre o journal, que o feedback antigo não contempla.
A composição do servidor conserva a pesquisa pública e o feedback privado simultaneamente,
sem enviar relatos à pesquisa ou substituir os adaptadores/autorização de uma das capacidades.

## 5. Fora do escopo

Dashboard, cadastro público de administradores, e-mail, WhatsApp, notificações externas, treinamento,
alteração automática de resposta/documento/prompt, IA externa e dados reais em ensaios.

## 6. Pré-condições

Specs 001/016/058/068, ADRs 0005/0014/0037. Sessão real para recepção persistente. O destinatário
é `FEEDBACK_REVIEWER_USER_ID` ou o único UUID de `ADMIN_USER_IDS` já configurado no servidor.
A lista explícita `FEEDBACK_REVIEWER_USER_IDS` habilita vários destinatários com igual acesso;
se presente, substitui a configuração singular. Lista vazia, inválida ou com mais de 20 UUIDs
nega toda a recepção, sem escolher uma conta por inferência.
Ausência/ambiguidade desabilita a recepção e impede prometer entrega. Identidade nunca é inferida
por nome/e-mail, ordem de cadastro, papel manager ou dado enviado pelo navegador.

## 7. Requisitos funcionais

### RQ-8201 — Avaliação por mensagem

Exibir as três opções abaixo das respostas concluídas e dos comentários documentais, inclusive
no histórico recuperado. Não exibir em mensagens de setup (saudação/cadastro), mensagens do
usuário ou registros sem vínculo canônico. A elegibilidade usa o tipo do registro, nunca
palavras do texto. Controles compactos têm foco visível e área de toque adequada, sem competir
com a resposta. Somente mensagens elegíveis consultam a avaliação anterior.
Se a leitura da avaliação falhar, a ação de recarregar usa acabamento explícito da Alvitra,
com borda, fundo, espaçamento, foco e hover nos dois temas e área de toque móvel. O erro real
de leitura é exercitado no navegador; a nova tentativa não grava avaliação nem relato.
Vincular pelo ID da entrada e da mensagem do servidor, com usuário e escopo autorizados. Durante
recuperação do registro os controles aguardam o vínculo, sem inferi-lo pelo texto ou posição.
Cada entrada conserva o escopo em que foi recuperada ao mesclar páginas; trocar a etapa visual
ou iniciar outro cadastro não reatribui uma mensagem anterior ao escopo novo.

### RQ-8202 — Comentário explícito e curto

Correto salva sem comentário. Incompleto/Incorreto abrem painel com campo de 1 a 500 caracteres
após trim, contador, Enviar relato e Cancelar. Abrir, digitar, fechar, trocar chat ou cancelar
não envia nada. Falha conserva rascunho para retentativa; sucesso só após ACK e identifica a
avaliação salva na mensagem. Retentativa com mesma chave/payload não duplica; divergência é 409.

### RQ-8203 — Autorização e persistência

Revalidar sessão, titularidade do journal e associação/chat atual. Recusar mensagem de usuário,
ID forjado, outro usuário/chat/condomínio e revogação. Setup anterior ao condomínio mantém o
escopo privado de conta do ADR 0037; referência estável acompanha o vínculo posterior ao chat.
PostgreSQL confirma após COMMIT e usa RLS forçada; demonstração em RAM informa volatilidade.
Não copiar texto de resposta, pergunta, fonte ou documento para a caixa de relatos ou logs.

### RQ-8204 — Caixa privada para triagem humana

Somente uma conta destinatária autenticada e explicitamente configurada lê comentários enviados como incompleto/incorreto,
data, classificação, recibo e IDs opacos de mensagem/entrada. Correto não entra na caixa.
Leitura paginada, no-store, texto escapado. Configuração vazia/inválida e conta comum negam por
padrão, sem revelar destinatário. Nenhuma permissão do acervo ou papel de domínio é ampliada.
O envio declara a finalidade de revisão humana e evita dados pessoais desnecessários. Não há
correção automática nem promessa de prazo. A identidade já configurada é reutilizada apenas
como destinatária de relatos, sem restaurar a área administrativa anterior.

### RQ-8205 — Seis acessos administrativos independentes

Decisão explícita de 01/12/2026: emitir seis contas administrativas separadas das contas dos
síndicos; os seis administradores podem ler os relatos de erro. Cada conta tem UUID, código
e sessões próprios, emitidos pelo operador com o mecanismo da Spec 068. Não criar vínculo a
condomínio, reutilizar conta de síndico ou compartilhar credencial entre administradores.

O servidor lê a lista privada explícita `FEEDBACK_REVIEWER_USER_IDS`, normaliza UUIDs, remove
duplicatas e exige entre 1 e 20 contas válidas. A lista explícita tem precedência; se inválida
ou vazia, não cai na configuração singular. `ADMIN_USER_IDS` com vários IDs continua insuficiente
sozinho para conceder recepção. A lista nunca vem de headers, nomes ou payload do navegador.

Uma avaliação permanece um único recibo; a mesma transação grava os vínculos aos destinatários
configurados. RLS permite a cada administrador ler somente os relatos a ele destinados, sem
ler journal/acervo e sem adotar a identidade de outro administrador. Repetir a mesma requisição
não altera seus destinatários originais. Retirar uma conta da configuração nega a caixa no
servidor; bloquear a conta ou revogar sua sessão nega a autenticação. Acrescentar destinatários
não redistribui relatos históricos silenciosamente. Correto não cria vínculos de recepção.
Excluir um administrador não exclui o relato comum aos demais: a referência singular legada
pode ficar nula e os vínculos dos outros destinatários continuam preservados.

O provisionamento operacional entrega cada credencial somente após gravação confirmada. Códigos e UUIDs
reais não entram no repositório, CI, logs, fixtures ou evals. Geração local sem conexão não
constitui código ativado. Publicação e teste dos seis logins continuam necessários.

## 8. Contratos

POST de feedback recebe classificação existente, comentário, chave de requisição e referência
de journal/escopo. O endpoint existente de answers aceita essa extensão sem mudar clientes
legados; POST de messages atende falas sem answerId. GET de avaliações próprias recupera estado
por escopo. GET da caixa privada exige identidade destinatária verificada a cada acesso.
Erros 400/401/403/404/409/503 são minimizados. A implementação não lê credenciais no cliente.

## 9. Requisitos não funcionais

Zero chamadas de IA/canal externo. Campo rotulado, foco visível, teclado, telas móveis, nenhum
HTML interpretado do comentário. Testes sintéticos de isolamento, falhas, retentativa e histórico.
Gate SQL real permanece separado e guardado. A continuação de 01/12 autoriza executá-lo
em PostgreSQL descartável sintético, inclusive no CI com serviço pgvector sem credenciais reais.
Publicar exige CI/revisão do commit final e aplicar somente a migration desta fatia no destino.

## 10. Critérios de sucesso

Todas as respostas elegíveis registradas oferecem avaliação; saudações/cadastro e mensagens
sem vínculo não exibem controles ou erros de avaliação. Nenhum comentário é enviado sem clique
explícito; relato chega apenas à caixa autorizada; IDs não se confundem com a última resposta.
Avaliações se recuperam após recarga, respeitando durabilidade do adaptador. Triagem humana
melhora a métrica de respostas aprovadas sem introduzir módulo paralelo.

## 11. Questões em aberto

O titular confirmou que as contas administradoras ainda serão criadas. A recepção está preparada;
os seis destinatários serão configurados somente após criar contas e códigos individuais,
sem escolher outro usuário pela ordem ou papel manager. Não são necessários outros dados dessas contas agora. A validação SQL e
a publicação foram autorizadas na continuação de 01/12. Não há contratação nem
mudança do piloto (20 síndicos, 45 dias desde abertura validada; apresentação em 04/12).

## Gate competitivo

Mantém chat e feedback autorizados; reduz atrito; preserva evidência/isolamento e confirmação;
vínculo verificável diferencia de comentário solto; regressões e navegador demonstram o fluxo;
reutiliza journal/autenticação/PostgreSQL sem dependência ou serviço adicional.

## Gate para mudar o status

Spec, aceitação, rastreabilidade, testes aplicáveis e revisão coerentes. Integração SQL real,
review independente/CI e destino validado continuam requisitos para abertura persistente.

O resumo administrativo conta a última nota por autor, entrada e mensagem. Cada destinatário da nota vê apenas totais. Os relatos continuam disponíveis para triagem.
