# ADR0057 — Empacotamento de backups cifrados

**Status:** preparação local solicitada em02/12; execução e custódia remotas pendentes

Usar somente primitivas nativas de node:crypto e streams: AES-256-GCM por arquivo, chave de conteúdo aleatória, RSA-OAEP/SHA-256 para chave pública≥3072bits. Cabeçalho como AAD, tag final, hashes SHA-256 do dump e do arquivo. Chave privada cifrada sob passphrase fica fora do job; rotação conserva chave antiga enquanto houver cópias dependentes. Não introduz pacote ou provedor.

Cópias a cada15min são preparação para RPO60min, com alerta aos45min e falha aos60min calculados do snapshot. RTO120min só é aprovado por restore cronometrado. Cifra/integridade não autenticam origem maliciosa; destino e manifesto precisam de custódia restrita e verificação. Não há upload, cron, grant, exclusão automática de backups ou mudança nos guardas locais. CLI remoto e autenticação permanente dependem da revisão do destino/credencial e teste completo; não conceder permissão de leitura entre todos os condomínios implicitamente.
