# ADR0060 — Adaptadores inativos de backup operacional

**Status:** proposto e implementado somente para preparação/revisão; operação não autorizada
**Data:** 03/12/2026

A rotina própria escolhida pelo usuário precisa preservar snapshot, cifra e prova de entrega.
O runner local da Spec070 continua limitado a bancos descartáveis em loopback. Em vez de
retirar suas guardas, preparar descritor operacional separado e adaptador Drive sem transporte
padrão/startup/cron. Usar pg_dump nativo, fetch injetado e streams/files nativos; nenhuma
dependência, plugin, serviço ou grant é criado.

O descritor PostgreSQL fixa TLS/CA/passfile, snapshot e argumentos. A adaptação da conexão
de inventário e as permissões integrais da origem precisam de revisão específica antes de
execução. O transporte Drive só aceita recibo de cifra e pasta exata, conserva checkpoint
privado da sessão, envia blocos8MiB e confere SHA256/parent/identidade antes de confirmar.
Cada bloco tem SHA registrado na primeira leitura e conferido na cópia de bytes que será
enviada. Após os metadados finais, a autorização é repetida e o instante de confirmação deve
ser finito, não anterior ao snapshot, anterior à expiração e com idade menor que60min.
Não há retry automático após entrega incerta. O intervalo desejado15min não configura agenda
ou estratégia recorrente; restauração e exclusões/revogações preservam o gate RPO60/RTO120.

Credencial capaz de backup integral fica separada de API/worker. Primeiro preparar uma cópia
manual em host existente e restauração isolada; recorrência, estratégia e executor permanecem
pendentes de medidas/deduplicação e decisão. Não criar/escolher serviço novo nem acoplar backup
ao caminho de perguntas ou conceder segredo de leitura integral ao worker documental.
GitHub Actions permanece CI/ensaio manual: sua agenda pode atrasar/descartar execuções e não
é aceita sozinha como prova do prazo de recuperação.

Fontes oficiais verificadas em03/12:

- [PostgreSQL17: pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)
- [libpq: ambiente e passfile](https://www.postgresql.org/docs/17/libpq-envars.html)
- [Drive: upload retomável](https://developers.google.com/workspace/drive/api/guides/manage-uploads)
- [Drive: SHA256 e metadados](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
- [Render: cron](https://render.com/docs/cronjobs)
- [GitHub: limitações de schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

Alinhado ao briefing§§8–10/12–14, Spec070/RQ-7009 e ADRs0042/0057. Não ativa ambiente,
renova manifesto, cria chave/credencial, transfere dados, instala plugin ou contrata plano.
