# Preparação das cópias cifradas —02/12/2026

## Entrega delimitada

Usuário definiu perda máxima60min/retorno120min e escolheu rotina própria, sem adicional PITR. Esta candidata implementa cifra/recuperação local em fluxo, CLI com confirmação sintética e verificação de frescor pelo instante do snapshot. Não é o agendador/backup operacional: nenhum job, credencial, upload ou grant foi criado. Não altera os guardas do ensaio PostgreSQL existente.

AES-256-GCM por arquivo, RSA-OAEP/SHA-256 com chave pública≥3072bits, cabeçalho autenticado, hashes e limites explícitos. Chave privada cifrada fica fora do executor. Arquivo decifrado definitivo exige autenticação e hashes válidos. Destino existente é preservado; falha de limpeza não informa recuperação concluída. Não há pacote ou provedor novo.

## Provas locais

48testes passaram, incluindo round-trip de8MiB, cifras diferentes para a mesma entrada, recusa de chave/senha errada, corrupção de conteúdo/tag/cabeçalho, limites, colisão de caminhos/saídas e falha de limpeza. Cobertura S/B/F/L93,67/91,12/100/99,35. O CLI só lê caminhos explícitos, não carrega `.env`, não conecta nem transmite. A idade da cópia usa snapshotAt; upload tardio não rejuvenesce dados. Ausência e idade≥60min falham;45min indica atraso.

Tipos, formatação, lint, specs e scanner são gates da candidata; CI e revisão integral do commit atual ainda necessários antes de integrar. Testes de arquivo não substituem pg_dump/restore, RLS ou prova de prazo no destino.

## Pendências para a rotina completa

Executor permanente, CLI PostgreSQL compatível com a versão da origem, login de backup e autorização mínima revisados; autenticação para escrever na pasta Drive já escolhida; política de retenção e custódia da chave confirmadas. Usuário solicitou ajuda com o cofre; Bitwarden gratuito foi recomendado, sem criar conta ou chave de produção.

Cópia proposta a cada15min é margem operacional, não RPO comprovado. Dimensionar transferência/armazenamento e evitar presumir que cópias integrais frequentes de acervo grande são econômicas. Antes de ativar, validar primeira cópia e restauração isolada cronometrada, histórico/originais/recibos e isolamento, reaplicação de exclusões/revogações e quarentena de chamadas incertas. Nenhuma restauração reabre o aplicativo automaticamente.

Leitura do autor cobre todo o delta e os fluxos de erro; não constitui revisão independente. Dados reais continuam bloqueados. Os guardas de backup/restauração local conservam seus contratos e não receberam host remoto.
