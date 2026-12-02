# Relatos e suporte para seis administradores — 02/12/2026

## Candidata e escopo

Integra a PR 30 com a main `20129ae0` (suporte da PR 29), sem reverter a pesquisa pública,
feedback por mensagem, histórico ou composição persistente. Trabalho em checkout isolado;
alterações preexistentes do projeto compartilhado foram preservadas.

Specs 082/RQ-8205 e 083/RQ-8305; AC-8210–8213 e AC-8306/8307; ADR 0054. Um recibo por avaliação
e um atendimento por síndico/condomínio, com seis destinos explícitos e sessões independentes.
Qualquer administrador responde no mesmo atendimento, com autoria efetiva persistida. Outro
síndico ou sétima conta não lê/responde. Nenhuma concessão em journal, documentos ou fontes.

## Revisão do autor

Diff completo: composição API/servidor, normalização e precedência da configuração, RLS e
persistência, migrations 049/050, compatibilidade singular, testes e documentação.
Conflitos resolvidos conservando ambos os lados funcionais e suas regressões. Sem P0/P1
identificado pelo autor. Não substitui revisão independente obrigatória da revisão final.

As permissões de recepção são específicas; não criam papel de domínio nem dashboard. Contas
e códigos usam a Spec 068; os seis acessos reais ainda precisam ser provisionados no destino.
Listas vêm do servidor. Falha de vínculo reverte atendimento/mensagem; ACK exige COMMIT.
Replay não redistribui histórico. A ativação exige vínculos históricos iguais para os seis,
com concessão operacional explícita quando necessário, sem inferir identidade pelo cadastro.

A 050 preserva IDs legados e aborta integralmente diante de duplicidade usuário/condomínio.
A 049 preserva o relato comum quando a conta indicada como destinatário singular é excluída.
Referências ao operador excluído ficam nulas para preservar recibo, atendimento e respostas salvas;
exclusão do participante/condomínio conserva sua cascata. Remoção de configuração, sessão
revogada e retirada persistente dos vínculos são cercas distintas.

## Validação

- Gate estrutural de visão: 84 specs; análise semântica preserva briefing §§6–11 e métricas §13.
- 124 testes focados aprovados: 70 de feedback, 42 de suporte e 12 de composição persistente.
  Cobertura da suíte focada de suporte (não substitui cobertura unitária global): statements
  99,11%, branches 96,70%, functions 100%, lines 98,98%. Tipos, lint e formatação aprovados.
- Navegador real local, desktop e celular: os dois fluxos aprovados, digitação/cancelamento sem
  envio, confirmação explícita, ACK perdido/replay, histórico e resposta humana. Zero IA/rede externa.
- Builds web/API e runtime compilado aprovados: dois PDFs sintéticos e vinte perguntas locais,
  sem chamada de provedor. Gate de specs e scanner de segredos aprovados.
- As três execuções unitárias globais locais não passaram integralmente. A última, com um
  worker, teve 3.314 aprovados e dois timeouts de 5s em `financial-dossier.test.ts` (caso total
  e gabarito), em 249 arquivos. Nenhuma asserção/timeout foi afrouxado. Cobertura global não
  aprovada nesta rodada; exigir CI no commit final. Nenhuma modificação nessas regras financeiras.
- E2E amplo local encontrou `connect EACCES 127.0.0.1` nos casos HTTP reais; reprodução isolada
  em `full-page-document-ingestion.e2e.test.ts -t pdf-1p-01` confirmou o bloqueio do ambiente.
  Resultado: 245 aprovados e 40 falhas (37 de HTTP/loopback e três timeouts) em 50 arquivos.
  Esses resultados não são aprovação e não justificam
  alterar asserts ou contornar o sandbox; o runner isolado do CI continua necessário.
- O CI deve executar cobertura global, E2E, evals determinísticos, builds/runtime e ambos os
  gates SQL efêmeros. O runner SQL de suporte verifica seis operadores, autoria, RLS, revogação,
  ID legado, rollback de upgrade duplicado, vínculo atômico, exclusão de operador e vinte
  participantes sintéticos. Resultado remoto da revisão final deve ser conferido na PR.
  Nenhum dos dois gates SQL positivos foi executado nesta continuação local.

O usuário autorizou explicitamente em 02/12 o envio dos 28 arquivos à PR 30 pública. A candidata
`632d2ed9` resolveu os conflitos com a main; o CI confirmou os gates unitários globais e o SQL
de feedback, mas encontrou falha no ensaio de suporte. A revisão subsequente faz todos os
serviços de retomada usarem o repositório de autorização do pool novo, sem consultar o pool
encerrado. Não altera regras ou asserções. Resultados finais de CI/SQL são vinculados ao head
mais recente na PR 30; o CI anterior `5d2b752d` não aprova esta revisão. Integração, revisão
independente e ativação continuam dependentes dos gates da candidata final.

## Operação e limites

Nenhuma conta/código real, migration operacional ou deploy foi executado nesta continuação.
Sem segredos/dados reais em fixtures, logs ou repositório. Sem IA nova, dependência ou canal
externo; triagem/correção humanas. O roteiro é `docs/release/administrator-access-2026-12-01.md`.

Integração exige revisão independente e CI verdes. Ativação exige destino validado, contas
privadas e aplicação deliberada de 049/050 sobre 047/048. Não executar migrador amplo nem
reativar política antiga de orçamento. O manifesto sintético de 02/12 não foi renovado.
Piloto: vinte síndicos, 45 dias desde abertura validada, apresentação em 04/12; Supabase pago
no início, sem contratação agora, sem teto financeiro definido. FAQs e slide fora desta fatia.
