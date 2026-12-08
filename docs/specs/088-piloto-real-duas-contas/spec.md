# Spec 088 — Preparação real para duas contas comuns

**Status:** implementação local para revisão; sem autorização operacional  
**Responsável:** engenharia e operador do piloto  
**Atualizado em:** 2026-12-08

## 0. Alinhamento com a visão do projeto

### Partes do briefing atendidas

| Dimensão da visão | Seções do briefing | Como esta spec contribui |
|---|---|---|
| Problema e hipótese | §§2 e 4 | Permite comprovar uma tarefa documental completa por conta. |
| Público | §3 | Duas contas comuns de síndicos, sem atribuição administrativa. |
| Proposta de valor | §§5–6 | Código, nome e cadastro pela conversa, sem formulários paralelos. |
| Prioridades do MVP | §7, Blocos 4–7; §8 | Liga leitura, autoria revisável, suporte e continuidade já previstos. |
| Segurança e confiança | §§8–10 | Autoriza contexto corrente, fontes, job e revisão imutável. |
| Validação e métricas | §§12–14 | Isolamento, execução única e consumo observável com provas sintéticas. |

### Limites respeitados

Sem envio, publicação, ativação, migração aplicada, código/conta real criado ou cobrança alterada.
Áudio, WhatsApp, arquivos grandes e novos modelos/provedores continuam fora desta fatia.
Não renova nem reaplica operações sintéticas anteriores. Preserva BRL, IDs e recibos existentes.
O trabalho local não equivale a funcionamento publicado nem a aprovação dos dados reais.

### Divergências da visão

Nenhuma. Decisão explícita de 08/12: dois sócios, contas comuns e cadastro completo,
mostrar antes de enviar/publicar/ativar e não alterar cobrança. Substitui a quantidade anterior
somente nesta rodada. Complementa a Spec 087 com contratos reais próprios; seus filhos
sintéticos continuam proibidos no modo observado.

### Checklist de alinhamento

- [x] O briefing completo foi lido na versão atual.
- [x] A spec resolve um problema ou testa uma hipótese descrita no briefing.
- [x] O público e a proposta de valor permanecem coerentes.
- [x] Prioridades e itens fora do escopo foram respeitados.
- [x] Princípios de segurança, custo e confirmação humana foram preservados.
- [x] Critérios de sucesso contribuem para as métricas de validação do briefing.
- [x] Não existe divergência silenciosa.

## 1. Objetivo

Preparar a composição explícita da API e worker para duas contas vazias, com cadastro
conversacional completo e suas capacidades documentais, sem executar essa composição.

## 2. Promessa testada

> Cada participante começa do zero e acessa somente seus dados; nenhuma configuração incompleta inicia o serviço real.

## 3. Usuário primário

Síndico autenticado por código; destinatários administrativos explicitamente distintos.

## 4. Escopo

Entrada operacional privada, capacidades reais vinculadas imutavelmente à revisão de consumo,
OCR/foto documental, autoria write/review e suporte com os adaptadores existentes.

## 5. Fora do escopo

Aplicação de SQL, nova política de cobrança, preço/modelo novo, convites enviados,
provisionamento antecipado de nome/condomínio e reenvio de operações já comprometidas.

## 6. Pré-condições

Specs 011/058/068/071/072/073/078/082/083/087; ADRs 0061/0062. O destino deve ter
052/053 e o vínculo complementar preparado, com revisão, ACL/RLS e restauração comprovadas.
Política concreta, contas vazias e destinatários válidos são gates operacionais posteriores.

## 7. Requisitos funcionais

### RQ-8801 — Entrada explícita e fechada

Somente arquivo privado absoluto e completo, escolhido por argumento, é aceito. Validar shape,
hashes, duas contas distintas, destinatários separados, janela e políticas antes de pool/listener.
Não carregar .env, emitir credenciais ou imprimir conteúdo. Default legado permanece inalterado.

### RQ-8802 — Capacidades imutáveis

Vínculo adicional privado/vazio liga uma revisão de consumo a um único snapshot de capacidades.
OCR, autoria, estimativas USD e destinatários integram esse hash. Nova definição exige nova
revisão de consumo, sem trocar IDs ou reabrir recibos. Toda admissão/replay confere estado atual.

### RQ-8803 — Documento real escopado

Hash exato deriva do original enviado; não exige allowlist de arquivos conhecidos antecipadamente.
Conferir uploader/coorte, tenant, manager/membership corrente, versão/bytes/mídia, job/attempt/lease
e limites já suportados. Preservar OCR de até dez páginas, texto/Word local e foto documental.
Usar ledger USD observe e revalidar após claims/dispatch e antes de entregar. Unknown não reenvia.

### RQ-8804 — Autoria real revisável

Reutilizar prompts/schema/transporte, fontes autorizadas e IDs de write/review atuais.
Nenhum cap/tarifa BRL vira USD por rótulo. Estimativas e procedência são entradas revisadas.
Revalidar fontes, chat, membership e policy após awaits; PDF exige decisão/hash exatos.
Após a última admissão SQL de cada fronteira, conferir novamente contexto/fontes correntes
antes do transporte e da entrega. Uma permissão capturada antes do COMMIT não basta se o
contexto for revogado durante essa admissão. Revogação após complete nega entrega, conserva
o recibo completed e nunca autoriza repetir a redação.

### RQ-8805 — Suporte real e relatos

Somente composição real validada permite política de suporte real. Revisão/coorte/janela e
destinatários concordam. Revalidar antes e depois de I/O; participante não vira administrador.
Relatos mantêm rotas próprias. Nenhuma mensagem, arquivo ou histórico é compartilhado automaticamente.
Na composição real, a caixa administrativa filtra os participantes da coorte na persistência,
antes da paginação, sem expor cursores de atendimentos fora dela ou apagar histórico técnico.

### RQ-8806 — Contas vazias e cadastro completo

As contas começam sem nome, membership, chats, documentos ou perfil. Cada participante informa
como prefere ser chamado, quantidade de condomínios e nome/unidades de cada um na conversa.
Recarga retoma sem repetir cadastro. Código é credencial, nunca nome de tratamento.
Prova local usa duas identidades fictícias, sem endereços dos destinatários.

### RQ-8807 — Preservação e apresentação

Checkpoint diferencia PASS, FAIL e NÃO EXERCITADO. Reconciliação é leitura de arquivos exatos;
não altera lock/state nem repete POST. Aprovação técnica/operacional e comunicação são decisões
distintas. Nenhuma migração/startup positivo é executado implicitamente pelos testes.

## 8. Contratos

### RQ-8808 — Ensaio não operacional e recuperação comprovada

O ensaio próprio cria somente PostgreSQL 17 sintético novo e marcado. Antes de aplicar
052/053, deve conter recibo BRL unknown e chamada legada uncertain; antes de 054, deve
conter recibo USD unknown. Comparar hashes/contagens não vazios antes e depois das DDLs.
Gerar backup com pg_dump 17, restaurar em outro banco novo e comparar todas as tabelas,
catálogo, ACL/RLS e sequências. Após restauração, propostas completed/unknown não produzem
novo efeito, e acesso cruzado continua negado. Arquivos e bancos ficam em quarentena.
Nenhum teste usa credencial operacional, IA externa ou SQL no destino publicado.
O workflow é apenas manual, exige confirmação própria e não executa em push ou PR.
Preparar seu diff não autoriza publicá-lo ou dispará-lo.

Manifesto privado contém execução v1, consumo v3, binding v1 e capacidades v1. Capacidades
contêm hashes dos pais, janela/coorte, modelos/limites/estimativas e destinatários, sem segredos.
Funções SQL devolvem booleano e não concedem leitura/escrita das tabelas privadas.

## 9. Requisitos não funcionais

Sem dependência nova. Ensaios locais sem .env, rede, SQL operacional ou documentos reais.
Mantém piso de cobertura >=80% nos quatro indicadores e gates de isolamento/restauração.

## 10. Critérios de sucesso

Entrada incompleta nega sem I/O; duas contas se cadastram isoladamente; divergência/revogação
nega antes do transporte; falha após envio conserva compromisso; PDF não sai sem confirmação.
Qualidade de modelos e prova publicada continuam identificadas como não exercitadas no HOLD.

## 11. Questões em aberto

Revisão humana da candidata, revisão de dados/retenção/fornecedor, configuração operacional
concreta, contas/destinatários e restauração do destino. Nenhum placeholder preenche esses gates.

## Gate competitivo

Mantém o chat e os blocos já autorizados, reduz atrito do cadastro e melhora evidência/isolamento.
Memória documental verificável diferencia a tarefa de conversa genérica com anexos. Reutilizar
os adaptadores limita complexidade; testes sintéticos e ensaio efetivo separado comprovam o valor.

## Gate para mudar o status

Diff completo, gates locais/SQL guardado e revisão independente, depois aprovação da revisão
exata pelo usuário. Nenhuma aprovação local libera automaticamente publicação ou uso real.
