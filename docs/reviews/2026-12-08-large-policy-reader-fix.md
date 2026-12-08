# Correção da consulta de capacidade de PDFs grandes

A verificação autenticada após o deploy19004f8 encontrou503large_upload_unavailable.
O PostgreSQL publicado confirmou42601 no alias de tabela `authorization`; o mesmo
SELECT com `approved_original` passou. A consulta usava um identificador reservado.
O caminho de até25MiB permanece independente desse SELECT.

A alteração troca somente esse alias. Não modifica limites, autenticação, RLS, grants,
identidade, cobrança ou política. A falha passou pelos gates anteriores porque as unidades
mockavam o banco e o ensaio SQL exercitava a admissão/trigger, sem executar esse leitor.

O gate novo executa o adapter real e a capacidade em PostgreSQL17 CI novo e marcado,
com UUID/alias, política por membro sem hashes e desabilitação. As guardas recusam
destino/credencial externa antes da conexão. A prova não faz upload nem chama provedores.
Fixtures são fictícias e só existem no serviço efêmero. A revisão e os checks do head
final precedem integração e repetição do GET autenticado no destino.
