# ADR 0059 - Preparar originais grandes por fluxo e intervalos

**Status:** aceito para preparação local; composição publicada pendente  
**Data:** 2026-12-03

## Contexto

### Continuação autorizada em 08/12/2026

O usuário pediu a liberação de 160 MB. Preparar o modo `authorized_member` mantendo
`exact_original` como padrão. O administrador seleciona o modo no banco; somente
membros com upload autorizado podem enviar ao próprio condomínio. A API conserva
staging em fluxo, SHA incremental, EOF, semáforo, recibos e revalidação. A ligação ao
startup é explícita e exige schema preparado. Os controles de processamento/IA são
independentes. Nenhum plano, cobrança ou acesso entre condomínios muda.

O financeiro fictício de 399 páginas tem 130.158.750 bytes. API e cliente recusam acima de
25 MiB. A primeira prova via TSX atingiu cerca de 773 MiB de RSS e não é baseline de runtime
compilado; 287 páginas são imagens e OCR não foi autorizado. Elevar bodyLimit e o teto hospedado
não resolve memória, custo, retomada nem completude. ADR 0017 guarda original bytea e
backup da Spec 075 depende do schema; o filesystem do runtime publicado não é storage durável.

## Decisão

Manter o bytea PostgreSQL existente como primeiro caminho de composição. Preparar núcleo
injetável de admissão limitada, staging privado temporário e extração opcional por intervalos,
sem mudar default público ou instalar dependência. A continuação abaixo registra capacidade
e recibo de leitura e conecta o POST existente por opção injetada, sem startup positivo. Adaptador local usa
somente temporários sintéticos próprios. PDFJS existente recebe capacidade de leitura, não URL
arbitrária. OCR por página usa checkpoint/CAS, adapter existente e autorização negativa por
padrão; `dispatched` jamais é reenviado automaticamente. Não modifica limites das Specs 079/081.

## Evidência da escolha mínima

No mesmo Node compilado e heap V8 de 384 MiB, o extrator Buffer existente atingiu 395,94 MiB
de RSS e o caminho por intervalos 285,15 MiB na repetição final. São observações locais,
não uma estimativa estatística de economia. Uma composição de admissão em fluxo,
adapters bytea existentes, codificador binário real do pg instalado, leitura e processor atual
atingiu 419,11 MiB. Transporte/servidor PostgreSQL foram injetados em arquivo local: isso não
exercita SQL, RLS, limite real do banco, rede, parser HTTP ou capacidade do destino.

Essas medições não justificam migrar a persistência. O caminho mínimo seguinte é admissão
global antes de consumir corpo HTTP, autorização atual, limite de bytes e tempo, uma operação
ativa sem fila de corpos em memória, bytea preservado e worker com um job ativo. Confirmar
capacidade efetiva no destino antes de configurá-lo. A migration 021 possui CHECK de 25 MiB;
ela continua em vigor e precisa de alteração revisada/testada juntamente com os gates, API e
cliente. Não executar migration ou elevar limite por causa desta prova injetada.

## Alternativas condicionais se a composição mínima falhar

| Alternativa | Vantagens | Trabalho e custo |
|---|---|---|
| PostgreSQL em partes <=1 MiB por original | Reusa serviço, RLS e backup integral; compatível com bytea legado | Migration, quotas e recibos; crescimento do banco/backup; download/ranges e worker precisam composição e gates SQL guardados. Só considerar se necessidade for demonstrada. |
| Object storage privado | Separa volume dos dados relacionais, permite ranges e ciclo de vida | Novo serviço/provedor e credenciais; políticas por tenant, backup/restauração, custo/egress e ADR de contratação/configuração. |

Filesystem efêmero serve somente como staging temporário antes da confirmação durável, não
como storage do original publicado. Nenhuma alternativa da tabela, migration ou contratação
é executada nesta decisão. Antes da composição positiva, revisar limite total, quota por tenant,
concorrência, limpeza de abandonados, integridade, backup/restore e manifesto OCR por página
derivada ligado ao hash do original. Preservar todos os caminhos legados.

## Consequências e validação

Buffers de admissão/leitura ficam limitados; o parser ainda pode manter memória interna, portanto
RSS real precisa ser medido e não inferido do tamanho do bloco. Provas locais sem IA validam
integridade, negativas e extração textual. OCR mockado valida somente controle, nunca qualidade
visual ou financeira. Ativação e prova publicada permanecem trabalho pendente explícito.

## Preparação SQL posterior, ainda não executada

A 051 mantém bytea e prepara um máximo físico de 160 MiB, com trigger invoker que nega
acima de 25 MiB sem política global enabled e aprovação exata por tenant/remetente/hash/bytes
e validade. Ambos os registros são privados sob FORCE RLS. Runtime tem somente SELECT;
somente o proprietário de migrations administra a configuração. Não cria papel, login,
BYPASSRLS, SECURITY DEFINER, lease distribuída ou ativação positiva. Hash usa a função
[sha256 nativa do PostgreSQL 16](https://www.postgresql.org/docs/16/functions-binarystring.html),
sem extensão nova; a política do proprietário usa
[TO CURRENT_USER](https://www.postgresql.org/docs/16/sql-createpolicy.html).

O gate SQL está preparado em `large-originals-postgres.yml`: PR para main originada no mesmo
repositório com filtro de caminhos, ou dispatch confirmado. Usa somente serviço efêmero
sintético novo, contents:read, flag/marker explícitos e zero credenciais remotas; não foi executado nesta sessão.
O serviço preparado foi alinhado ao PostgreSQL 17 após a coordenação confirmar 17.12 no
destino. Isso não comprova a 051 nem reutiliza resultados de SQL da renovação independente.
Sua aprovação/executação e o teste de restauração precedem integração/ativação. Desabilitar
a política é o rollback operacional; não derrubar a guarda nem recolocar CHECK 25 MiB
apagando originais grandes. A conexão pré-parser/API/cliente permanece a próxima fatia.

## Continuação vertical da API e cliente

Preservar o POST binário existente e bytea. A opção do servidor instala admissão antes do
parser, autenticada e negativa por default, staging limitado com SHA real/EOF e revalidação
antes do upload/recibo existente. A capacidade GET tem escopo ator/tenant e TTL máximo de
30 segundos; não entrega hashes/políticas ao navegador. Tamanho declarado apenas limita
recursos; candidatos de SHA permanecem privados e o hash real precisa corresponder ao EOF.

O wrapper atual chama Blob.arrayBuffer para a identidade do recibo; isso precisa ser substituído
somente no caminho grande por identidade de operação preservada e consulta do journal existente.
Reseleção não cria nova operação silenciosa e mesmo ID/outros bytes continua negado por SHA
no servidor. GET de recibo confirmado não prova o conteúdo de um File novo. Não introduzir
hash incremental próprio, dependência, serviço, lease privilegiada ou mudança de concorrência
de perguntas da Spec 020. Mensagem/anexo e replays existentes devem permanecer corretos.

Um semáforo de processo não é uma garantia distribuída; configuração positiva do destino
depende de instância única confirmada ou exclusão equivalente, memória e HTTP/SQL reais.
O worker mantém o loop serial existente. A integração local não liga configuração/manifesto.

A prova conectada compilada com heap 384 do original de 130.158.750 bytes passou pelo Fastify
real via inject, staging, domínio, adapters bytea/codificador pg real, processor e recibo.
Pico RSS 589.844 KiB (576,02 MiB), uma observação local; não inferir capacidade do destino nem
prometer meta 512 MiB. SQL/transporte pg e durabilidade do journal são injetados; socket HTTP,
SQL/RLS/restore e capacidade operacional continuam gates. O financeiro permaneceu needs_review,
399 páginas/112 textuais/287 pendentes e zero chunks/análises/fontes públicas. Nenhum OCR real.
