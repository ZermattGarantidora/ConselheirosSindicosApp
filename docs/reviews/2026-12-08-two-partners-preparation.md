# Preparação técnica para dois sócios — 08/12/2026

**Estado:** candidata local para revisão; NÃO LIBERADA.  
**Base:** main `05441ddc119aeb08b03e7577c40b6b1863b51ed6`, hashes iniciais dos 1.577 arquivos preservados no manifesto.  
**Revisão:** própria, sem substituir revisão independente/CI do commit futuro.

## Resultado concreto

Spec 088/ADR 0063 acrescentam entrada operacional explícita de API e worker, configuração
privada estrita para duas contas comuns e capacidades reais ligadas imutavelmente à revisão
de consumo. Cadastro permanece pela conversa; nomes, condomínios e arquivos não são pré-carregados.
OCR/foto documental, write/review e suporte ganham composição própria, mantendo os perfis
sintéticos anteriores fechados. O default de startup, os prompts, modelos existentes, preços,
planos/caps/recibos legados e IDs lógicos permanecem preservados.

A 054 está somente em `infrastructure/database/prepared/`, vazia e sem descoberta automática.
O ensaio PostgreSQL novo requer confirmação adicional, PostgreSQL 17 loopback e banco novo
aleatório em quarentena. Não foi executado. Nenhum arquivo operacional positivo foi criado.

O suporte real filtra a coorte na persistência antes da paginação; atendimentos técnicos
anteriores não são apagados nem bloqueiam a caixa nova. A conta comum não ganha papel de revisão.

No fechamento, oito arquivos da referência original haviam recebido alterações posteriores
de documentação/package. Não foram sobrescritos ou incorporados. Os preimages originais foram
recuperados de outras cópias locais e conferidos contra todos os hashes iniciais, sem rede;
o diff usa esse snapshot recuperado. A candidata testada continua isolada. Antes de aplicar
o patch será necessário reconciliar a frente de preparação existente e o HEAD então vigente.

## Gates executados na cópia isolada

| Gate | Estado | Evidência |
|---|---|---|
| Formatação, lint, typecheck | PASS | Binários locais, sem instalação, `.env` ou credenciais operacionais |
| Alinhamento de specs | PASS | 88 specs; revisão semântica própria complementa o gate estrutural |
| Suíte específica real-pilot | PASS | 133 testes, incluindo contratos legados afetados e dois E2E novos |
| Unitários globais | PASS | 4.134/4.134, nenhum skip |
| Cobertura global | PASS | Statements 86,04%; branches 82,91%; functions 90,36%; lines 87,86% |
| E2E globais | FAIL — ambiente | 288 passaram; 37 falharam em HTTP loopback com `connect EACCES 127.0.0.1` |
| Compilação da API/entradas operacionais | PASS | Compila sem iniciar listener, worker ou pool real |
| Scanner de segredos | PASS | Nenhum padrão conhecido; isso não substitui revisão de privacidade |
| Reconciliação anterior | NÃO EXERCITADO no servidor | Verificador preservado, com 16 regressões estruturais sintéticas aprovadas |
| PostgreSQL 054, RLS/ACL e imutabilidade | NÃO EXERCITADO | Guardas puras aprovadas; runner preparado e sem execução de SQL |
| Qualidade efetiva da IA, destino e restauração | NÃO EXERCITADO | Sem novas chamadas externas, deploy, backup/restore ou dados reais |
| Revisão independente e CI da candidata | NÃO EXERCITADO | Nenhum commit/PR/publicação criado nesta continuação |

A primeira execução E2E bloqueou também o próprio transporte de teste. O harness foi corrigido
para permitir somente loopback HTTP, com redirects negados; as 37 falhas restantes são EACCES
do ambiente de execução. Nenhuma asserção foi reduzida, convertida em skip ou substituída por mock.
O gate unitário inicial foi interrompido durante essa correção; a execução final completa acima
é a evidência válida. Logs/resultados anteriores foram separados quando necessário.

O PDF.js emitiu avisos não fatais de fontes padrão ausentes no caminho de dependências da cópia;
as asserções executadas de texto/páginas passaram. O resultado não certifica o conversor Word
ou a instalação dos recursos PDF no serviço publicado.

## Revisão própria do conjunto de alterações

- Configuração exige shape/hashes/janela/coorte completos, duas identidades distintas e
  destinatários administrativos separados; placeholders e referências de estimativa maiores
  que o contrato do ledger negam. Não aceita input HTTP como política nem imprime segredo.
- Cada revisão de consumo tem um único snapshot imutável adicional de capacidades. Modelo,
  estimativa ou destinatários alterados não reaproveitam o binding anterior; não há reclassificação BRL/USD.
- OCR resolve uploader, tenant, versão/hash/bytes/mídia, membership, job/attempt e lease correntes.
  Antes/depois do transporte e em replay há revalidação; unknown/uncertain impede outro envio.
- Autoria usa prompts/schema/transporte limitados anteriores e IDs estáveis de write/review.
  Fontes/chat/membership são revalidados; o E2E integrado exige aceite, evento/hash e confirmação
  exatos antes do PDF e nega a segunda conta. Mocks não provam qualidade de redação real.
- Cadastro autenticado por código parte de duas carteiras vazias e registra nome, quantidade,
  nome/unidades. Retomada entre instâncias dos adapters conserva histórico; acesso cruzado nega.
  O adapter de memória é explicitamente volátil, sem alegação de durabilidade PostgreSQL.
- Suporte/relatos usam destinatários explícitos, sem conceder acesso ao acervo. Mensagens não
  são enviadas automaticamente. A composição preserva histórico técnico fora da coorte.
- Não há migração automática, nova dependência, alteração de cobrança, envio externo,
  credencial real criada, mudança da base congelada ou edição dos arquivos dirty da raiz.

## Bloqueios para concluir a liberação técnica

1. Executar os mesmos 37 E2E em ambiente autorizado com HTTP loopback funcional e registrar
   resultado sem alterar suas asserções. A bateria local atual não é PASS integral.
2. Revisar o diff completo de forma independente e exercitar 054/052/053, papéis, RLS, revogação,
   compatibilidade, preservação de consumo e restore no banco sintético dedicado do gate novo.
3. Conferir os quatro arquivos remotos exatos e reconciliar a única proposta já enviada, sem
   repetir POST, autenticação, upload, OCR ou reset de estado. Depois avaliar separadamente as
   demais etapas sintéticas; a autorização anterior de 16 chamadas não remove o HOLD atual.
4. Completar a configuração operacional concreta: revisão de dados/fornecedor/retenção,
   janela, duas contas ordinárias limpas e destinatários administrativos atuais. Estimativas
   USD precisam de procedência revisada; não escolher preços/caps ou transformar testes em aprovação.
5. Obter aprovação separada antes de publicação, aplicação SQL/configuração, ativação,
   provisionamento/entrega de códigos e convites. Provar o caminho efetivo e recuperação do destino
   antes do uso real pelos dois participantes. A candidata local não foi disponibilizada aos sócios.

## Preservação operacional

O checkpoint anterior conserva duas chamadas autorais confirmadas na medição anterior.
Esta continuação fez zero novas chamadas ao provedor, zero comandos/POSTs remotos, zero
deploys e zero alterações de cobrança. O acesso visual ao Render foi restabelecido, mas não
foram lidos tokens, arquivos privados remotos ou fotografias SQL frescas. Não presumir saldo
de chamadas atual sem a reconciliação e o inventário de atividade automática correspondentes.
