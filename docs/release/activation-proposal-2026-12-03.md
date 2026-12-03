# Próximo ensaio e preparação do backup — proposta de 03/12/2026

**Não aprovado e não ativado.** Esta proposta não renova o manifesto que venceu em
02/12 às20h59min59s de Brasília. O piloto com dados reais continua sem teto financeiro
definido e depende de seus gates próprios; os valores abaixo são apenas do ensaio sintético.

## Janela online para decisão final

Propor início somente no instante da aprovação e fim em **04/12/2026 às18h de Brasília**
(`2026-12-04T21:00:00.000Z`). Se a aprovação chegar depois desse instante, propor outra janela
em vez de mover a data silenciosamente. Contas/hashes e revisão final do código precisam estar
conferidos no destino antes de gerar os manifestos efetivos. Os campos permanecem vazios no
JSON de proposta; nenhum placeholder é identidade autorizada.

| Item | Escopo proposto |
|---|---|
| Destino | Serviço web e worker existentes, Supabase `alvitra-app`; conferir revisão/saúde efetivas. |
| Dados | Somente arquivos integralmente inventados, com hash/versão e contas autorizadas; zero documentos reais. |
| Contas | Dois síndicos fictícios em dois condomínios, mais seis administradores para relatos/suporte; sessões individuais. |
| IA total | Até16 chamadas externas: quatro de cadastro, quatro perguntas documentais, duas pesquisas, duas leituras visuais de uma página e quatro etapas de autoria/redação-conferência. Qualquer chamada adicional pausa o ensaio. |
| Reserva | Preservar teto sintético existente deR$100/dia UTC e recibos/reservas já usados.16×R$5=R$80 é envelope ilustrativo de novas reservas, não fatura nem saldo disponível. Saldo insuficiente pausa; não zerar ledger. |
| OCR/fotos | Duas entradas, uma página cada, máximo4MiB por arquivo, hashes e escopos explícitos, modelo do contrato atual. |
| Demais formatos | Word/PDF pequenos autorizados, visualização/download/retry, isolamento e histórico; upload normal máximo25MiB. |
| Sem IA | Login/sessões, relatos/suporte/avaliações e prévia PDF/Word. |
| Parada | Isolamento, citação falsa, chamada inesperada, reserva negada, expiração, resultado incerto ou falha de integridade. |

O PDF de399páginas e≈130MB permanece objeto de validação própria de admissibilidade/memória/OCR,
com medidas locais concretas. Não chamá-lo de aprovado pelo ensaio pequeno nem dividir/reduzir
o arquivo e apresentar isso como sucesso do original. Nenhuma autorização hospedada atual de
duas páginas cobre OCR das399. O caminho ampliado depende da sua candidata, gates e escopo
explícito; essa pendência não equivale a adiar a capacidade por decisão da engenharia.

Antes das chamadas: conferir código publicado, papéis/migrations específicos, usuários e hashes;
compor pai e manifestos filhos com a mesma validade/revisão e registrar a aprovação privada.
Não executar migrador amplo, criar permissão nova ou converter BRL/USD para fazer a configuração
passar. O total proposto inclui operações internas de IA; observar o transporte/recibos, não
apenas contar mensagens da interface. Registros de resultado usam agregados e IDs fictícios.

## Primeiro ensaio de backup

Preparar **uma cópia cifrada de um acervo sintético autorizado**, seguida de restauração em
destino novo isolado e cronometrado. O escopo lógico é `app`, incluindo originais bytea,
histórico, metadados, fila e recibos, com inventário no mesmo snapshot e ACLs conservadas.
Segredos estáveis e chave privada ficam fora do dump/Drive. Não executar restore no banco de
origem nem reabrir API/worker automaticamente.

Nesta primeira execução, propor até1GiB de dump, dez minutos por cópia, uma execução por vez,
zero IA e nenhum dado real. Exceder tamanho/tempo exige rever o dimensionamento antes de
prosseguir. A prova de retorno em até120min exige restaurar e validar o conjunto, não somente
decifrar o arquivo. RPO máximo60min continua sendo meta de aceite, sem comprovação nesta rodada.

O descritor pg_dump foi implementado sem runner/conexão. Ele fixa porta de sessão5432,
host exato revisado, CA/TLS verify-full e passfile, sem URI com senha/argv/ambiente herdado.
A composição que manterá aberta a transação de snapshot/inventário da origem e conferirá
papel/versão real ainda precisa ser vinculada à credencial revisada. Não retirar as guardas
de loopback do runner sintético para executar esse fluxo.

O uploader Drive foi implementado com transporte e authorizer obrigatórios e sem default
fetch/startup. Ele envia somente arquivo já cifrado de hash conhecido, mantém checkpoint da
sessão em armazenamento privado, não segue redirects e só confirma entrega após SHA256,
tamanho, ID, pasta e metadados coincidirem. A autenticação permanente ainda precisa ser
estabelecida e revisada na pasta correta; uma sessão de navegador/ChatGPT não a substitui.
Antes do primeiro POST, o caller deve obter claim novo em store durável e único por
sourceRef+backupId+archiveSha256. O adaptador nega novo POST se o claim já existe ou ficou
incerto, sem reset por revisão. Não há store padrão ou retomada automática entre processos;
checkpoint/fence reais e reconciliação são gates antes de executar. Não reencriptar/gerar
novo backupId para contornar um resultado incerto.

## Decisões concretas antes da agenda

| Tema | Proposta preparada | O que falta registrar privadamente |
|---|---|---|
| Origem | `alvitra-app`, somente schema `app`; preflight somente leitura preparado. | Host/versão e papel dedicado confirmados, revisão de RLS/permissões e autorização de leitura integral para backup. |
| Papel | `alvitra_backup_reader`, sem associação a runtime/worker e escopo de leitura só em `app`. | Aprovação específica da capacidade BYPASSRLS/leitura integral e teste de negações; rascunho SQL está integralmente comentado, sem LOGIN/senha. |
| Drive | Pasta já escolhida TI/Backup/Alvitra - backups cifrados; sem compartilhamento novo. | ID privado, revisão de permissões herdadas, espaço disponível e credencial permanente restrita. Propor OAuth `drive.file`, condicionado ao tipo/acesso real da pasta. Nenhum plugin novo. |
| Custódia | Responsável pela operação: o usuário; só a chave pública vai ao executor. | Local privado escolhido para chave de recuperação/passphrase e segredos estáveis, separado de Drive/servidor; conferência de recuperação pelo responsável. |
| Executor | Primeira cópia manual em host existente, separada da API/worker. | Recorrência, estratégia e executor pendentes de medidas/deduplicação; nenhum serviço novo é escolhido/criado. |
| Retenção | Propor sete dias para revisão, sem exclusão automática nesta candidata. | Aprovação de retenção depois de medir D e espaço; não apagar cópias antes da decisão. |

O papel de backup pode ler todas as linhas autorizadas para a cópia; não pode ser tratado como
usuário de condomínio. `default_transaction_read_only` é defesa adicional e pode ser alterado
pela sessão, portanto não substitui privilégios mínimos. O preflight lista funções SECURITY
DEFINER expostas a PUBLIC/memberships para revisão; não presumir que REVOKE de um papel remove
privilégios herdados de PUBLIC. Não usar pg_read_all_data como atalho para alcançar extensões.
Fora de app, o preflight acrescenta somente ACLs de schemas e contagens de funções voláteis/
SECURITY DEFINER alcançáveis de PUBLIC, além de memberships transitivas. Não lê prosrc,
corpos, valores de extensões ou Vault. Esse inventário de metadados não prova ausência de
escrita/egress: revisão focal de privilégios externos e testes reais de negação no destino
isolado continuam gates antes de criar LOGIN ou ativar o papel.

## Capacidade e custo que precisam de medida

Quinze minutos geram **96 cópias/dia** e **672 cópias em sete dias**. Para arquivo cifrado medido
de tamanhoD, estimar transferência diária96D, retenção mínima672D e destino com20% de margem.
O helper `backupCapacityEstimate` calcula esses valores sem escolher/pagar/limpar o destino.
Exemplo meramente aritmético:30arquivos de125MiB somam≈3,66GiB; repetir esse volume672vezes
chega a≈2,4TiB antes de medir compressão, outros dados, margem e versões. Não prometer que uma
pasta existente tenha essa capacidade. Se a cópia integral frequente não couber, preparar
alternativa deduplicada/incremental com spec/restore próprios; não reduzir frequência silenciosamente.

Não há cron/agenda recorrente efetiva nesta proposta. Se for necessário discutir alternativas
de executor depois das medidas, custos serão apresentados antes da decisão, sem escolher ou
criar serviço novo. Nenhum pagamento foi autorizado por preparar estes arquivos.
Não entregar credencial integral de backup ao processo documental para economizar um executor.

Fontes oficiais conferidas em03/12:
[Render](https://render.com/docs/cronjobs),
[PostgreSQL](https://www.postgresql.org/docs/17/app-pgdump.html),
[papel de backup no Supabase](https://supabase.com/kb/troubleshooting/pg_dump-fails-with-query-would-be-affected-by-row-level-security-policy-1d5783),
[privilégios herdados no Supabase](https://supabase.com/kb/troubleshooting/revoking-privileges-on-storage-pg_cron-vault-and-extension-objects-has-no-effect-916576),
[Drive](https://developers.google.com/workspace/drive/api/guides/manage-uploads).
