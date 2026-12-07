# Recuperação sintética PostgreSQL17 - preparação do CI

**Data:** 2026-12-07  
**Estado:** alteração local; execução real PostgreSQL17 no CI e revisão independente pendentes.

## Problema e mudança

O workflow manual de recuperação ainda usava PostgreSQL16 e cliente16. O destino observado e
o wrapper local pertencem ao major17; uma prova do major16 não valida a recuperação nessa versão.
RQ-7010/AC-7025 alinham o serviço efêmero e os clientes ao17 e verificam as versões antes das
fixtures. O runner, os guardas loopback/nomes/marcadores, a quarentena e os testes de restauração
existentes são preservados byte a byte.

O job aceita PR interna para main com filtro de caminhos ou despacho manual com confirmação
`synthetic-ci-only`. Não recebe segredos nem conexão de aplicação. O pacote cliente17 usa o
[repositório oficial PostgreSQL para Ubuntu](https://www.postgresql.org/download/linux/ubuntu/),
com chave/fingerprint e origem assinada conferidos. Não instala servidor no host do CI.
`pg_dump`, `pg_restore` e `server_version_num` precisam confirmar major17 antes do runner.

## Evidência e limites

O gate das86 specs passou antes da mudança de código. Os9 contratos novos falharam com o
workflow16 e passaram com o workflow17; exercitam a expressão real de elegibilidade com eventos
fictícios, além da configuração de versões, isolamento e saída. A suíte de operações e a cobertura
focada são registradas no recibo local da frente. Tipos, lint e formatação têm gates separados.

Nenhum PostgreSQL, Docker, ferramenta nativa ou servidor foi iniciado localmente nesta rodada.
Os testes locais leem o workflow e usam os mocks existentes; não comprovam instalação apt,
dump/restore17, extensão vector, inventário no catálogo ou reaplicação pós-restore. Essas provas
dependem da execução real do workflow contra o commit a integrar. Somente `result.json` agregado
é anexado pelo workflow; não são publicados dump, chave ou conexão.

Mesmo CI verde comprova o ensaio sintético, sem autorizar rotina de backup, upload Drive,
credenciais, papéis, retenção, ativação ou recuperação do ambiente efetivo. RPO60/RTO120 reais
e a primeira cópia seguida de restauração isolada continuam gates próprios de operação.
