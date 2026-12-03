# Adaptadores inativos e proposta de ativação — 03/12/2026

**Estado:** preparação local revisável; sem operação, publicação, chave, credencial ou grant.
Base incremental: candidata congelada da PR37, manifesto45arquivos
`fb43a0642f76332d2a1f7d279e83e3f13c8e5f59260debb57f9c9a0d485a9d3f`.
Os45arquivos foram lidos e verificados por SHA256 antes da cópia na pasta própria. Nenhum
arquivo da integração ou checkout original foi editado. Esta fatia é posterior à PR37.

## Escopo final

Spec070/RQ-7009 e AC-7021–7024 foram escritos antes da implementação; ADR0060 separa os
adaptadores do runner sintético guardado. Não há dependência, provedor de IA, startup, endpoint,
credencial, migração ou agendamento novo. O briefing completo, diretriz competitiva e gates
continuam preservados: continuidade do histórico/documentos e zero mudança na experiência.

- Descritor operacional pg_dump: host Supabase exato revisado, sessão5432, CA/TLS verify-full,
  passfile, snapshot, staging exclusivo, ACLs preservadas e ambiente mínimo. Não executa nem
  conecta. Recusa runtime/worker e papéis administrativos comuns, paths/hosts/flags divergentes.
- Uploader Drive sem transporte padrão: authorizer antes/depois da obtenção do token e antes
  de cada pedido e após o GET final; prazo conferido também depois do authorizer. Arquivo regular
  de hash/magic esperados, SHA de cada bloco registrado na primeira leitura e conferido antes
  de enviar os bytes lidos, blocos8MiB, origin/path fixos, redirect manual e checkpoint privado.
  Só confirma após SHA256/size/id/name/MIME/parent/appProperties/frescor atuais e captura final
  de tempo finito, não anterior ao snapshot, antes da expiração e com idade menor que60min. Sem retry,
  conversão, grant, limpeza remota ou token/sessão em erros/retorno público.
  Claim durável novo é obrigatório antes do POST; testes com store compartilhado simulado
  negam reinvocação após ACK perdido, inclusive outra policyRevision. A interface não oferece
  store padrão ou retomada automática entre processos; sua persistência real permanece gate.
- Calculadora de capacidade:96cópias/dia e672cópias em sete dias são cenário aritmético do intervalo
  desejado e da retenção proposta, nunca agenda ou política. Sem purga/ativação automática.
- Preflight SQL somente leitura e proposta de papel inteiramente comentada, fora de migrations.
  BYPASSRLS e SELECT em app são capacidade sensível dependente de revisão/aprovação; não foram
  concedidos. PUBLIC/funções/memberships exigem inspeção; readonly default não é garantia de ACL.
  Revisão preliminar apontou a cobertura externa incompleta do primeiro preflight; foram
  acrescentadas apenas ACLs/contagens e memberships transitivas, sem prosrc/corpos/valores.
  O documento agora explicita que esses metadados não provam ausência de escrita/egress;
  a revisão focal/negações reais continuam bloqueando a ativação do papel.
- Propostas JSON negativas para primeira cópia+restore manual em host existente e ensaio online
  limitado. Recorrência, executor e estratégia permanecem nulos/desativados até medir capacidade
  e avaliar deduplicação. Nenhum serviço/plano/PITR foi escolhido/criado/contratado.

## Validação executada

`test:backup:adapters`: **70 testes aprovados**, arquivos fictícios pequenos e HTTP simulado;
dois casos de blocos usam8MiB+19bytes, sem RSA, rede, banco, token, passfile ou chave reais.
Cobertura focada S/B/F/L: **93,93/95,18/90,47/99,30%**, sem exclusão de produção. Inclui
negação/expiração, mudança durante obtenção de token/authorizer, checkpoint e ACK incertos,
redirect/sessão incorretos, Range divergente, integridade de metadados e orçamento/propostas.

A revisão independente da candidata anterior encontrou dois P2, corrigidos antes deste
checkpoint. O manifesto anterior `c426e8a84e52656c5f0bb34c3674b467b8ac9f050529fbc47ae9d2cfd4613fd0`
foi invalidado; não é uma revisão aprovada desta correção.

| Achado | Correção e regressão |
| --- | --- |
| Arquivo de mesmo tamanho poderia mudar entre o hash inicial e o primeiro PUT. | O hash de cada bloco é guardado na primeira leitura e o Uint8Array efetivamente enviado é conferido imediatamente antes do transporte. A mudança feita pelo POST fictício resulta em zero PUT e entrega incerta. |
| Revogação durante o GET final ou captura temporal anterior ao snapshot poderia confirmar entrega. | A autorização é repetida após os metadados finais; a captura final aplica todos os limites de tempo. As respostas fictícias revogadas e os dois retrocessos do relógio resultam em entrega incerta, sem retry ou novo POST. |

As três regressões focadas falharam no código anterior e passaram com as correções; depois
foi executada a suíte completa dos70casos. O log vermelho contém67casos omitidos pelo filtro,
não testes aprovados; a aprovação acima é da execução completa posterior.

Typecheck global, lint focado e formatação dos fontes/JSON passaram. Gate estrutural aprovou
85specs; scanner original não encontrou padrão conhecido e `git diff --check` passou.
Os testes não executam pg_dump, grant, Drive ou restore reais. A proposta SQL está integralmente
comentada e o preflight tem BEGIN READ ONLY; houve apenas verificação estática, sem afirmar
prova SQL. Não foram repetidos cobertura/check/E2E globais ou CI da candidata integrada.

Os binários locais existentes foram usados, sem instalação implícita. Logs/cobertura permanecem
na pasta exclusiva da operação. Code review do autor cobriu todo o delta e não identificou P0/P1
nessa leitura; o manifesto final e a revisão independente são os próximos gates de código.

## Limites e próximos passos concretos

Não existe composição operacional ligada: conexão de snapshot/inventário, runner de pg_dump,
autenticação permanente e checkpoint/recibo durável devem ser vinculados à configuração privada
revisada antes de execução. O descritor não é essa prova nem substitui o runner guardado.
Primeira cópia exige origem sintética autorizada e destino restrito; restore exige cópia nova,
inventário/isolamento/recibos/revogações e tempo medido, com metas RPO60/RTO120.

O plano de decisão está em `docs/release/activation-proposal-2026-12-03.md`: janela proposta
da aprovação até04/12 às18hBRT,2síndicos/2condomínios/6admins fictícios, até16chamadas de IA,
sem alterar teto sintético/recibos BRL ou definir teto do piloto real. Hashes/IDs continuam
pendentes e nenhuma data foi renovada. Nenhum teste do PDF399p/≈130MB é declarado aprovado
por esse ensaio pequeno. A prova online segue bloqueada por falta de browser e DNS local;
isso não demonstra indisponibilidade da Alvitra.

Para backup: confirmar host/papel e revisão integral, referência da pasta/permissões,
credencial restrita, custódia e primeira medidaD. O cenário30×125MiB×672≈2,4TiB mostra por que
recorrência integral não tem default. Não reduzir frequência ou omitir arquivos para caber;
se necessário, preparar estratégia deduplicada com prova própria antes da decisão de agenda.
