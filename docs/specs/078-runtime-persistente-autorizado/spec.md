# Spec 078 — Runtime persistente autorizado

**Status:** runtime sintético publicado e validado; piloto com usuários externos não liberado  
**Responsável:** engenharia e operador do piloto  
**Atualizado em:** 2026-12-07

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
| --------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| Problema e hipótese   | §§2 e 4                  | Liga a conversa e os documentos à memória persistente já implementada.                  |
| Público               | §3                       | Prepara o uso controlado pelos síndicos participantes do piloto.                        |
| Proposta de valor     | §§5–6                    | Permite retomar uma tarefa com histórico e documentos autorizados.                      |
| Prioridades do MVP    | §7, Blocos 1, 3, 5–7; §8 | Compõe acesso por código, histórico durável e processamento documental sem novas telas. |
| Segurança e confiança | §§8–10                   | Exige política revisada, admissão persistente, autorização atual e isolamento.          |
| Validação e métricas  | §§12–14                  | Verifica continuidade, negativa entre contas e falha segura antes da publicação.        |

### Limites respeitados

O ensaio de renovação sintética de 07/12 detalha briefing §§8-10 e 12-14: comprova a
preservação de política e recibos antes de uma operação revisada, sem chamar provedor,
alterar o destino ou ampliar contas/fontes. Reutiliza o PostgreSQL 17 efêmero do CI e
fixtures públicas; a prova não autoriza renovação ou reinício da aplicação.

- O pedido explícito de 25/11 autoriza concluir a integração; não aprova política jurídica,
  retenção real ou valores de orçamento ainda não decididos.
- Reutiliza PostgreSQL/Supabase, Render e OpenAI, conforme briefing §12 atualizado em 30/11.
  Gemini foi retirada pelo usuário; a configuração histórica não é autorização atual.
  A política publicada foi pausada enquanto a substituição é preparada. Não cria assinatura.
- Não altera prompts, perfil vetorial ou o comportamento da demonstração.
- A primeira fatia executável compõe setup, perguntas e upload de documentos textuais com o
  worker já existente. OCR/fotos/síntese hospedada conservam seus contratos e não são ativados
  por esta política de admissão da API. Formatos indisponíveis permanecem explícitos.
- Não importa histórico em RAM como se fosse gravação durável nem usa integração destrutiva
  em banco persistente. Publicação, configuração e provas no destino são registradas separadamente.

### Divergências da visão

Nenhuma. Esta fatia fecha a ligação operacional dos blocos autorizados, sem antecipar WhatsApp,
cadastro público, módulos administrativos ou ação externa automática.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve a continuidade documental descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para utilidade, continuidade e zero vazamento.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Permitir a execução da conversa persistente somente para contas liberadas por configuração
operacional revisada e política de orçamento correspondente no banco, sem substituir guardas por flags.

## 2. Promessa testada

> A aplicação conserva a memória autorizada e só executa operações quando a configuração e
> a política persistida concordam; indisponibilidade ou revogação não libera novo envio.

## 3. Usuário primário

Síndico participante do piloto e operador responsável pela configuração e recuperação.

## 4. Escopo

Manifesto operacional sem segredos, revisão criptográfica do manifesto, admissão por conta,
validade temporal, moeda explícita, consulta persistente de revogação, composição com Spec 072,
conexão TLS verificada e preflight do schema/papéis antes de abrir o runtime autorizado.

## 5. Fora do escopo

Escolher teto monetário, aprovar dados reais ou especialistas, cadastrar credenciais,
ativar OCR externo, trocar modelo/prompt, criar conta pública ou migrar o estado RAM.

## 6. Pré-condições

Specs 058/068–072 e seus ADRs; migrations até 043 e migration 044 desta fatia. A configuração
é fornecida pelo operador somente depois das decisões correspondentes. Ausência conserva
admissão negativa. Não ler `.env` durante testes nem registrar valores do manifesto ou URLs.

## 7. Requisitos funcionais

### RQ-7801 — Configuração operacional vinculada ao banco

Interpretar `ALVITRA_PERSISTENT_EXECUTION_POLICY` como JSON estrito: versão, referência de
aprovação, revisão da política de dados, expiração UTC, moeda, contas autorizadas, provedor/modelo
e custos máximos por setup/pergunta/upload. Rejeitar campos desconhecidos, valores não inteiros,
contas inválidas, payload excessivo, duplicatas, revisão/expiração inválidas e modo demo.
O SHA-256 canônico do manifesto é a revisão da Spec 072, não um valor escolhido no HTTP.
Nenhum valor de exemplo é política aprovada. Provedor/modelo efetivo precisa corresponder ao manifesto.
Permitir somente OpenAI com roteamento `single` por manifesto. Gemini foi retirada pela
decisão explícita de 30/11 (Spec 080) e seu manifesto é recusado antes de pool/listener.
Provedor alternativo ativo e Codex continuam recusados no runtime persistente, sem alterar
as autorizações locais próprias do Codex ou reclassificar o hash dos recibos anteriores.

### RQ-7802 — Revalidação e consumo

Compor `createApiOperationControl` com `createPostgresOperationBudgetStore`. Antes de executar
e antes de reutilizar uma prova, conferir expiração, conta permitida, contexto revalidado pela
rota e política atual do banco, com a mesma revisão e moeda. SQL de orçamento continua
autoritativo para membership, concorrência, teto, claim e resultado incerto. Falha de consulta
nega sem expor erro nativo. Revogar política impede replay e novas operações entre réplicas.

### RQ-7803 — Conexão e preflight

Validar URI PostgreSQL e exigir TLS remoto com verificação de certificado; aceitar CA PEM
opcional, sem `rejectUnauthorized:false`. Permitir somente os parâmetros de URI `sslmode` e
`application_name`, sem duplicatas, impedindo que o driver substitua o host validado por um
parâmetro de conexão. Antes de abrir o perfil autorizado, conferir schema,
funções mínimas, RLS forçada nas tabelas essenciais, papel runtime sem privilégios elevados e
capacidade de assumir esse papel. Não escrever, migrar ou corrigir permissões no preflight.
Falha encerra pools e não abre listener nem retorna à demonstração.
Assumir `app_runtime` antes de resolver funções de `app`; o login `NOINHERIT` não precisa
receber acesso direto ao schema. As verificações de identidade e privilégios continuam usando
`session_user`. Reconhecer os modos Supabase nas portas 6543 e 5432: derivar 5432, preservar
credenciais/banco/TLS e aceitar novamente a própria saída. Poolers desconhecidos continuam negados.

### RQ-7804 — Memória e publicação verificáveis

O gate de renovação v1 usa hashes públicos fictícios, banco `postgres` inicialmente vazio
e marcado em serviço PostgreSQL 17 efêmero do próprio CI. Confirma ambiente/URL fixos e
marcador da rodada antes dos cenários. A transação obtém a política por `FOR UPDATE`,
confere revisão, enabled, moeda e todos os limites previstos, muda só a revisão por CAS
com `RETURNING STRICT` e compara a linha inteira exceto revision. Divergência, ausência,
falha após UPDATE ou alteração de outro campo exigem rollback sem mudança nos recibos,
chamadas, agregados e contadores. ACK perdido não autoriza segundo UPDATE.
Entre cenários, somente a política e auditoria fictícias são preparadas novamente;
recibos/hosted não são apagados ou resetados. A fixture não contém identificadores ou
hashes operacionais, não carrega `.env` e não roda fora do CI explicitamente confirmado.
Inspeção textual ou testes sem banco não substituem esse ensaio PostgreSQL.

Conservar os adaptadores PostgreSQL de conversas, documentos e respostas. Guardas legadas
continuam negativas sem manifesto; ativação não altera o worker nem inicia chamadas por si só.
Publicar somente candidata revisada/testada. A prova remota usa dados sintéticos próprios,
sem TRUNCATE ou apagar dados anteriores, e registra revisão de API/worker e limites da validação.
Na transição autorizada do serviço existente, o Blueprint canônico `render.yaml` também usa
`DEMO_MODE=false`; uma sincronização não pode reaplicar o modo demo sobre o manifesto persistente.
Isso não habilita orçamento, provedor adicional, OCR ou dados reais.

As consultas avulsas dos adaptadores de identidade (código/sessão, autenticação e segurança
de conta) executam em uma conexão reservada, dentro de `BEGIN`/`SET LOCAL ROLE app_runtime`.
Somente confirmar a operação após `COMMIT`; erro exige rollback antes da devolução ao pool.
Descartar a conexão se o rollback falhar. Não usar `SET ROLE` persistente, herança ou GRANT
ao login para corrigir a composição. O provisionamento administrativo por CLI conserva sua
conexão própria; o executor runtime não recebe permissão para emitir/rotacionar códigos.

## 8. Contratos

Migration 044 oferece somente função booleana de leitura da política corrente para runtime/worker;
não concede leitura/escrita das tabelas de orçamento. Manifesto aprovado é configuração privada,
não segredo, e sua revisão precisa ser idêntica à política habilitada pela operação no banco.
Operação contabiliza conservadoramente seu máximo; não apresenta esse valor como fatura.

## 9. Requisitos não funcionais

Sem nova dependência, conteúdo/credencial em logs ou bypass de tenant. Testes usam somente
sintéticos e mocks isolados. Cobertura global mínima de 80% nos quatro indicadores.

## 10. Critérios de sucesso

Aceitação cobre configuração válida e negativa, isolamento de conta, revogação, replay,
falha entre resultado/recibo, TLS e fechamento de pools. Validação no destino e revisão
independente continuam evidências distintas dos contratos locais.

## 11. Questões em aberto

Para a fatia sintética, o usuário aprovou duas contas e teto global BRL100/dia. PRs 022–024
foram revisados e integrados; API/worker `ee37d24`, migration 044, manifesto correspondente
e orçamento ativo foram conferidos. Jornada HTTP de setup/PDF textual/pergunta/citação,
abstenção, isolamento, continuidade após reinício e revogação passou no destino em 27/11.
Evidências e limites em `docs/reviews/2026-11-27-persistent-hosted.md`.

Permanecem abertos: política/fornecedores para dados reais, formatos externos, revisão
semântica humana representativa e restauração integral no destino isolado. A autorização
sintética atual expira em `2026-12-02T23:59:59.000Z`; não se renova implicitamente.

## Gate competitivo

Mantém a conversa; fecha os blocos autorizados; melhora memória, confiança e retorno; preserva
isolamento e evidência; diferencia pela continuidade documental verificável. Reutilizar os
controles existentes reduz complexidade e permite revogar a configuração sem alterar o produto.

### RQ-7806 — Preparação injetável do consumo real sem teto

O núcleo observe USD da Spec 072/RQ-7211 é selecionado apenas por política privada
explícita e autorização corrente injetadas, com namespace estável e revisão exatos.
Sem composição aprovada, negar antes de reserva, transporte ou provider. O runtime
de produção versão 1 permanece inalterado: nenhuma flag, chave, exemplo ou versão
nova desconhecida o transforma em execução real sem teto.

Esta fatia prepara reserva/claim/finalização nos dois ledgers e cercas, sob ensaio
sintético. A futura ligação persistente positiva requer política real concretamente
aprovada, preflight dos contratos novos e prova SQL/isolamento. Não inferir aprovação
por `synthetic-only`, retirar caps legados, renovar manifesto ou permitir dados reais.
Alinhamento com briefing §§6–10 e 12–14 e ADR 0061: conserva memória, revisão,
isolamento e observação sem serviço, preço, modelo ou interface adicional.

## Gate para mudar o status

Não declarar ativação remota ou piloto liberado sem candidata, configuração, política e provas
correspondentes. Preparação local, testes e aprovação da política são estados distintos.
