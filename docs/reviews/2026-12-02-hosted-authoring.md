# Autoria hospedada OpenAI — candidata de 02/12/2026

## Problema e comportamento

Na versão20129ae publicada, o endpoint de propostas retorna enabled=false: editor/PDF existem, mas o redator só estava disponível em homologação local. A candidata adiciona composição Responses OpenAI, sem Codex/Gemini, com manifesto filho sintético por escopo/hash e revisão parental. Redação/conferência reservam R$5 cada no ledger BRL existente; não alteram a política global, recibos, datas ou SQL. O PDF continua dependendo do aceite e da confirmação da versão exata.

Sem manifesto, comportamento anterior preservado. Exemplo não ativa serviço. Dados reais, áudio e relatório financeiro especializado não são habilitados. Conservar até exclusão, sem adotar TTLs locais propostos. Nenhuma chamada paga ou migration operacional nesta preparação.

## Validação observada

- Cópia isolada da main20129ae:1423blobs conferidos com SHA Git antes das edições, preservando checkout compartilhado.
-56testes focados de admissão/transporte/consumo/fluxo PDF passaram com transporte simulado; cobertura inicial S/B/F/L99,09/96,69/100/100.
-223testes existentes de autoria passaram;77de runtime persistente passaram, com cobertura97,80/98,79/86,66/100.
- Tipos, formato, lint,84specs e scanner passaram nas execuções iniciais. Conferir resultados da revisão final antes de integrar.
- Cobertura global local encontrou falhas de tempo em testes existentes de operações/documentos; execução e diagnóstico preservados em registro privado. Não enfraquecer limites/asserções nem declarar o gate aprovado. CI e reexecução aplicável contra commit final são obrigatórios.
- Mocks validam controles e PDF, não qualidade factual/semântica de uma redação real OpenAI, restauração operacional ou desempenho com20participantes.

## Revisão

Leitura integral pelo autor: manifesto/escopos, duas revalidações antes do envio, identidade estável sem revisão/payload, falha incerta sem retry, saída limitada/sem ferramentas, isolamento no chamador, compatibilidade da extração dos prompts e autorização persistente compartilhada. Nenhum P0/P1 identificado nessa leitura; não é revisão independente ou aprovação GitHub. A revisão integral do commit final e os status obrigatórios continuam gates de integração.

## Ativação e recuperação

Antes de ligar no Render, validar diff/CI atuais, compor manifesto privado com fontes sintéticas verificadas e a validade parental existente. Executar percurso publicado com revisão do conteúdo gerado, edição/confirmacão/PDF, isolamento e recuperação. Não renovar a janela de02/12automaticamente. Rollback remove o manifesto filho e volta ao commit publicado conhecido, preservando journal e recibos.

Em02/12foi registrada meta de recuperação com perda máxima60min e retorno120min. Usuário escolheu rotina própria de cópias frequentes, sem adicional PITR; proposta de infraestrutura fica separada da ativação de autoria.

## Conciliação com a main em 02/12/2026

Base `c34ad3a`, após as PRs 30 e 31. Conciliados os acréscimos de configuração, README,
comandos e rastreabilidade. A composição preserva autoria hospedada, pesquisa e seis
administradores de relatos/suporte. Nenhuma autorização, prazo, manifesto privado ou SQL
operacional foi alterado.

Regressões AC-7361/7364 verificam todos esses adaptadores simultaneamente, sem IA no
startup, e a recusa de manifesto filho inválido antes dos pools/listener. Passaram 153 testes
de pesquisa/startup/E2E e 56 de autoria hospedada; cobertura focada de autoria S/B/F/L:
99,09/96,69/100/100%. Gate de 85 specs aprovado. Conferência de tipos, lint/formato e CI
do commit conciliado têm registros próprios; aprovação do diff atual continua necessária.

Ensaios são sintéticos/simulados, sem chamada paga ou implantação. Qualidade real,
manifesto operacional e geração no aplicativo publicado conservam os gates anteriores.
