# Publicação e backup — conferência de 03/12/2026

## Estado observado

O GitHub confirmou a main `9a089d84b1cf3b7f630a23b657912728d339e3a9` nesta rodada.
Ela inclui as PRs 30–36. Isso comprova integração do código, sem comprovar implantação.
As tentativas públicas GET de `/`, `/health` e `/api/health` no endereço conhecido da
Alvitra falharam na resolução DNS deste ambiente. A ferramenta de leitura web também não
conseguiu abrir a página. Não foi observado status HTTP do serviço; não há conclusão de
que a Alvitra esteja fora do ar. Não houve entrada por código, chamada de IA ou mutação.

O aplicativo ChatGPT mostrou P1 e as quatro frentes em processamento no painel de agentes.
Os controles de navegação do navegador não estavam disponíveis. Nenhuma sessão de Render,
Supabase ou Drive foi observada ou modificada nesta rodada.

## Conferência necessária no destino

| Capacidade | Código integrado | Prova e configuração ainda necessárias |
|---|---|---|
| Revisão publicada | Main 9a089d84 | Conferir commit efetivo no web e worker, artefatos/build e saúde. Não presumir deploy por merge. |
| Admissão persistente | Spec 078 | Manifesto privado com prazo/escopos realmente autorizados. A janela anterior terminou em 02/12 às 20h59min59s de Brasília; não renovar automaticamente. |
| Word/PDF | PRs 35/36, ADR 0058 | Conferir runtime do conversor instalado pelo build e abrir Word/PDF fictícios autorizados, download, falha/retry e revogação. Não há migration nova dessa prévia. |
| Autoria hospedada | PR 32 | `ALVITRA_HOSTED_AUTHORING_POLICY` filho válido, pai vigente e hashes/fontes conferidos. Provar redação/conferência, edição, confirmação da versão, PDF e recarga. |
| Pesquisa pública | PRs 31/34 | `OPENAI_WEB_SEARCH_ENABLED`, provedor/manifesto e fonte atual; ensaio com cidade/UF, progresso, fontes, histórico e negativas. Conferência factual W20/Luna continua distinta dos testes de código. |
| Relatos e suporte | PR 30 | Conferir migrations 047–050, listas privadas `FEEDBACK_REVIEWER_USER_IDS`/`SUPPORT_REVIEWER_USER_IDS`, seis contas ativas e vínculos históricos. `ALVITRA_SUPPORT_ENABLED` depende do manifesto vigente. Provar mesma caixa e autoria nos seis acessos e isolamento dos síndicos. |
| Consumo real | Decisão revista de 01/12 | Piloto real sem teto financeiro definido; compatibilizar política/ledger sem apagar recibos BRL ou inventar teto. Nenhuma flag sintética autoriza dados reais. |

Os testes acima só devem iniciar sob autorização vigente e dados fictícios apropriados ao
manifesto. Segredos/códigos e valores reais nunca entram neste documento. Não executar o
migrador amplo do checkout para ativar capacidades específicas; revisar cada alteração
operacional e preservar históricos/recibos.

## Preparação entregue nesta frente

`pilot:backup:prepare` valida o arquivo de preparação sem conexão. Recusa campos desconhecidos,
limites/cron diferentes e flags ativas. Produz plano e as sete referências pendentes, sempre
com `activationAuthorized=false`. Referências preenchidas não equivalem a autorização.

O ciclo por adaptadores sintéticos verifica lock exclusivo, ordem, vínculo do snapshot/cifra,
hash/tamanho/ID da entrega, relógio e recibo. Falha não dispara retry; entrega sem confirmação
fica incerta. O ensaio de arquivos usa a cifra da PR 33 e uma cópia local de bytes inventados.
Não há adaptador de PostgreSQL remoto, transporte Drive, agendador instalado ou rota de ativação.
Os guardas de restauração local foram preservados.

```powershell
pnpm run pilot:backup:prepare -- --preparation=<caminho-absoluto-do-JSON>
pnpm run test:backup:execution
```

## Para tornar a rotina operacional

1. Confirmar executor permanente e revisão das permissões mínimas de snapshot/dump da origem,
   ferramentas PostgreSQL compatíveis, TLS e inventário integral do schema `app`/originais.
   Não remover o bloqueio remoto do runner sintético atual para reutilizá-lo em produção.
2. Concretizar autenticação permanente de escrita apenas para a pasta privada já escolhida
   em TI/Backup/Alvitra - backups cifrados. Não usar a pasta pessoal, link público ou conexão
   temporária de chat como credencial recorrente. Nenhuma integração nova foi instalada.
3. Definir responsável e custódia independente da chave de recuperação, separada de executor,
   banco e Drive, e política de retenção das cópias. O executor recebe só chave pública.
   Não criar ou transferir chave real antes dessas decisões e da revisão operacional.
4. Validar orçamento/capacidade da cópia frequente com acervo representativo. Quinze minutos
   é margem proposta, sem promessa de RPO. Não criar serviço/plano pago nesta preparação.
5. Produzir primeira cópia cifrada e verificar recebimento íntegro sob autorização específica.
   Ausência de recibo confirmado não pode parecer backup saudável; não reenviar automaticamente
   após resultado incerto. Conservar recibo privado fora da falha da origem.
6. Restaurar primeiro acervo sintético em destino novo isolado, ainda em quarentena. Comparar
   originais/histórico/fontes/fila/recibos, RLS e negativas; reaplicar exclusões/revogações e
   reconciliar chamadas incertas antes de qualquer reabertura. Medir perda ≤60min e retorno
   ≤120min. Cifra ou cópia bem-sucedida não substitui essa prova.

Supabase pago continua previsto somente no início dos testes dos 20 síndicos, sem contratação
nesta rodada; o usuário escolheu rotina própria e não PITR. Campos para a decisão final:
responsável/custódia, retenção, executor e autenticação restrita. Os valores privados ficam
fora do Git. Abertura do piloto e recebimento de documentos reais conservam seus gates próprios.
