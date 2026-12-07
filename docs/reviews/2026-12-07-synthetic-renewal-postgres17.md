# Gate de renovação sintética v1 em PostgreSQL 17

Preparação de código para CI, sem operação no destino e sem autorização de renovação
derivada deste documento. O job existente `synthetic-window-renewal.yml` já usa pgvector/
PostgreSQL 17; não foi criado outro serviço nem dependência. O workflow de recuperação
integral `pilot-operations.yml` é distinto e sua compatibilidade é avaliada separadamente.

## Contrato e escopo

Spec078/RQ-7802/7804 e AC-7814 foram atualizados antes da fonte. O gate estrutural aprovou
86 specs. A fixture pública conserva somente hashes a/b/c e UUIDs deliberadamente
fictícios; nenhum manifesto, usuário, projeto ou hash operacional entra no pacote.

O runner exige GitHub Actions/CI, confirmação `synthetic-ci-only` e URL fixa do serviço
PostgreSQL do próprio job em loopback. Antes das migrations, exige banco `postgres`, major17,
ausência dos schemas app/renewal_ci e de relações de usuário. Só então cria um marcador
da rodada e aplica a baseline pública até050; 051/052 preparadas continuam excluídas.
Não carrega `.env`, usa provedor ou consulta banco externo.

A fixture executa uma transação no mesmo nome de banco da variante operacional: confirma
revisão anterior fictícia, enabled/BRL e seis limites; FOR UPDATE; UPDATE por CAS com
RETURNING STRICT; comparação da linha inteira exceto revision. Entre cenários, somente
política/auditoria da fixture são preparadas de novo. Recibos, hosted calls, controle e
agregados permanecem e são comparados integralmente antes/depois de cada transação.
Não há DROP/TRUNCATE de app nem limpeza dos recibos.

## Matriz preparada para PostgreSQL real no CI

São 14 cenários: positivo só revision; revisão errada; política disabled; moeda errada;
custo global e custo por escopo divergentes; quantidade por escopo/global divergentes;
concorrência por escopo/global divergentes; política ausente; exceção após UPDATE; mutação
inesperada de outro campo por trigger; perda do ACK após COMMIT seguida de repetição.

Negativas exigem snapshot completo idêntico e zero UPDATE confirmado. O positivo exige
apenas revision diferente e um UPDATE. A perda de ACK mantém um único efeito mesmo após
nova tentativa. A mutação de outro campo verifica o rollback por comparação da linha;
o trigger de erro depois de UPDATE verifica o rollback da própria transação/auditoria.

## Provas locais e limites

O teste novo não executa PostgreSQL: verifica contratos da fixture/workflow e o prefixo
puro das guardas com processos fictícios, sem importar o runner. Dez asserções falharam
antes da alteração; depois passaram os 79 casos focados (24 novos e 55 anteriores).
Cobertura focada do executor hospedado S/B/F/L: 98,43/95,16/100/99,13%, sem exclusão nova.

Tipos, lint e formato são gates locais desta fatia. A execução SQL dos 14 cenários ainda
depende do job efêmero no commit publicado; teste textual não é prova SQL e este registro
não atribui resultado de PostgreSQL ainda não executado. O relatório do job inclui a
versão real do servidor, hash da fixture, baseline e resultado de cada caso.

As diferenças da transação operacional ficam limitadas aos hashes fictícios na fixture;
a comparação exata do corpo, com substituição dessas duas constantes, fica no recibo
privado do coordenador. Nenhum hash privado é necessário para reproduzir o CI público.

Comandos existentes, sem novo alias:

```powershell
pnpm run test:pilot:renewal:local
pnpm run test:pilot:renewal:postgres --confirm-synthetic-ci
```

O segundo comando só pode passar nos guardas do ambiente CI explicitamente confirmado.
Nenhum runner SQL, Docker ou serviço foi executado localmente para preparar esta fatia.
Publicar os caminhos aciona o job somente em PR interna para main ou manual confirmado,
com contents:read, checkout sem credenciais persistidas e nenhum secret/banco externo.

Revisão independente do diff final e CI real continuam necessárias. Mesmo verde, o
ensaio não aplica política/configuração no destino, não reinicia serviços, não autoriza
IA, dados reais, novas contas, backup ou recorrência.
