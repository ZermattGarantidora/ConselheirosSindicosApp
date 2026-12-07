# Spec 087 - Vínculo da execução observada

**Status:** preparação injetável, sem ativação operacional  
**Responsável:** engenharia e operador do piloto  
**Atualizado em:** 2026-12-07

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
| --- | --- | --- |
| Problema e hipótese | §§2 e 4 | Permite validar a conversa documental com continuidade e controle de execução. |
| Público | §3 | Prepara as contas comuns dos participantes sem conceder acesso administrativo. |
| Proposta de valor | §§5-6 | Mantém o chat e as fontes como experiência principal. |
| Prioridades do MVP | §§7-8 | Reutiliza setup, perguntas, upload textual, histórico e escopo existentes. |
| Segurança e confiança | §§8-10 | Vincula modelo, estimativas e política de dados ao consentimento persistido atual. |
| Validação e métricas | §§12-14 | Preserva observação de consumo, isolamento, falha segura e execução única. |

### Limites respeitados

- A Spec 011/RQ-1108 e Specs 072/RQ-7211 e 078/RQ-7806 já definem USD observe sem teto numérico escolhido por esta fatia.
- Não altera planos, preços, caps/recibos BRL, namespace, identidades lógicas ou modelos aprovados.
- Não aprova dados reais, termos, fornecedor, retenção, participantes, documentos, backup ou originais grandes.
- OCR, imagens, redação hospedada e suporte com dados reais continuam exigindo seus contratos próprios. A fatia não usa wildcards nem reclassifica dados reais como sintéticos.
- Não cria tela, serviço, provedor, cadastro público, WhatsApp ou ação externa automática.

### Divergências da visão

Nenhuma. Em 07/12 o usuário definiu dez sócios com contas novas e intenção de usar documentos reais; isso não amplia a renovação técnica separada dos dois usuários sintéticos. A preparação conserva essa distinção.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Preparar uma composição API observe que só usa o provedor/modelo e as estimativas ligados a uma política de consumo persistida, conservando o startup legado por padrão.

## 2. Promessa testada

> Uma mudança de modelo, compromisso por tarefa ou política não reaproveita uma aprovação antiga nem permite repetir uma operação já comprometida.

## 3. Usuário primário

Participante autorizado do piloto e operador responsável por liberação, observação e pausa.

## 4. Escopo

Injeção privada opcional no servidor, validação cruzada de três objetos, vínculo persistido imutável, preflight somente leitura e controles de setup/pergunta/upload textual com o ledger USD preparado na 052.

## 5. Fora do escopo

Ativação por env flag, seleção automática, migração aplicada, políticas preenchidas, concessão de papéis/login, novos valores financeiros, OCR/autoria reais e ampliação automática da coorte.

## 6. Pré-condições

Contratos das Specs 011/058/068/072/078, ADR 0061 e migration 052 preparada. A 053 permanece em prepared. Aplicação e política exigem operação própria revisada e prova do destino. A presença de código não é liberação.

## 7. Requisitos funcionais

### RQ-8701 - Vínculo completo e imutável

Usar manifesto de execução versão 1 já validado, com OpenAI, USD, estimativas explícitas e referência real distinta de synthetic-only; política de consumo versão 3; e vínculo versão 1 contendo namespace, referência de aprovação e hashes de ambos. Contas, revisão de dados e expiração devem concordar. O hash do vínculo deriva da definição canônica.

No banco, uma revisão de consumo fica ligada a exatamente uma revisão/snapshot de execução. O vínculo não pode ser alterado nem apagado. Mudar modelo, estimativa ou qualquer campo do manifesto de execução exige nova revisão de consumo e nova ligação aprovada. Não muda IDs de operações nem reabre recibos.

### RQ-8702 - Startup explícito e fechado

O argumento privado opcional de startServer seleciona a composição somente com os três objetos completos. Ausência conserva o startup legado; manifesto versão 3 no env legado continua inválido. Configuração incompatível é recusada antes de pool/listener. O preflight lê RLS/ACL/funções e os dois hashes/snapshots correntes; não migra, corrige grants ou insere políticas.

### RQ-8703 - Execução, replay e revogação

Usar os IDs lógicos da API e o store USD da 052. A política de consumo continua a revisão do recibo e sua ligação imutável cobre o manifesto/modelo/custos. Antes de reserva, após claim e antes de entregar resultado/replay, revalidar sessão/contexto da rota e admissão persistida. A consulta corrente inclui usuário ativo, conta/tenant, membership/revisão e permissão de upload. Falha preserva unknown/recibos e não tenta novo envio.

Revalidar a sessao/contexto tambem depois de concluir cada admissao assincrona e antes
de reservar, enviar o efeito, aprovar replay ou entregar o resultado. A janela local
da politica e conferida novamente depois desse callback. Revogacao no COMMIT da
admissao pre-efeito conserva unknown sem enviar; revogacao na admissao final impede
entrega e preserva o recibo completed, sem repetir a operacao ou apagar consumo.
O controle compartilhado legado permanece inalterado; callbacks da rota pertencem
somente a sua execucao observada, sem compartilhar estado entre chamadas.

### RQ-8704 - Limites da fatia

A composição não aceita filhos sintéticos de OCR/autoria nem rotula suporte real como synthetic-only. Esses perfis ficam recusados quando a injeção observada é escolhida. Não afirma que documentos digitalizados, fotos, geração IA ou arquivos grandes foram liberados. A 051 não é pré-condição de arquivos textuais dentro dos limites normais.

## 8. Contratos

O vínculo tem exatamente version=1, namespace=real-usd, approvalReference, executionPolicyRevision, consumptionPolicyRevision e revision. Os manifestos internos não vêm do HTTP. As funções SQL devolvem somente booleanos; tabelas do vínculo não têm permissões de leitura/escrita para runtime/worker/PUBLIC. Nenhuma linha positiva é criada por migration.

## 9. Requisitos não funcionais

Sem nova dependência ou segredo em erro/log. Testes são sintéticos, não carregam env files nem chamam provedor. SQL só em PostgreSQL 17 efêmero novo guardado. Compatibilidade e piso de cobertura existentes permanecem.

## 10. Critérios de sucesso

Positivo sintético executa uma vez; divergência de modelo/custos/hash/coorte/janela, mudança de política, revogação durante claim, backend indisponível e replay antigo negam sem efeito externo. BRL e identidades antigas permanecem intactos.

## 11. Questões em aberto

Política real concretamente aprovada, carteira por conta, autorização documental, fornecedor/retenção, suporte e restauração; contratos positivos de OCR e autoria; ativação da 052/053 e prova no destino.

## Gate para mudar o status

Code review completo, gates aplicáveis e SQL efêmero não equivalem a ativação. Liberação requer configuração privada aprovada, ensaio no destino, dados autorizados e evidências das demais capacidades do piloto.
