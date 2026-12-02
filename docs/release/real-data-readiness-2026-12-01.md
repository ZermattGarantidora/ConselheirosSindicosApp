# O que falta para um teste comprovado com documentos reais

**Estado em 01/12/2026:** uso real ainda não liberado; preparação da coorte de 20 síndicos.
Conversa OpenAI, digitalizados e fotos publicados e verificados somente com sintéticos.
Word simples e tabela também foram conferidos no destino; ver o registro desta continuação.
Assinaturas dos serviços e designação do responsável não substituem os gates abaixo.

| Etapa restante | Prova necessária para concluir | Quem atua |
|---|---|---|
| Concluir formatos e geração | Scan/JPEG/PNG e Word simples já tiveram fonte/original/isolamento conferidos; quatro categorias foram identificadas pelo conteúdo de arquivos com nomes genéricos. Restam variedade representativa, limites, documentos longos e geração PDF no caminho hospedado, sob configuração própria. | Engenharia prepara e verifica; usuário revisa resultados representativos. |
| Qualidade representativa | Capturar respostas do modelo publicado nos casos fictícios representativos já preparados; revisão humana de fatos, fontes, abstenção, conflitos e risco. Todos os P0 aprovados e demais metas dos quality-gates atendidas. | Engenharia prepara respostas/provas; usuário revisa ou indica pessoa com competência adequada para cada tema. |
| Privacidade e autorização documental | Definir quais documentos/campos podem entrar, finalidade, autorização de envio, fornecedores/condições/regiões/retenção, exclusão/exportação e versões finais dos avisos/termos. Registrar aprovação antes de receber arquivos reais. | Responsável indicado pelo usuário, com validação competente das decisões aplicáveis; engenharia implementa os controles aprovados. |
| Recuperação e operação no destino | Backup do Supabase efetivo e custódia de segredos; restauração em cópia isolada, histórico/originais/consumo íntegros e reaplicação das restrições. Definir prazos de recuperação, suporte e procedimento de pausa/incidente. | Engenharia executa prova técnica após destino/acessos definidos; usuário decide custódia, suporte e prazos. |
| Autorizar e observar o teste real limitado | Definir participantes/condomínio, documentos permitidos, início/fim e orçamento; aprovar política/configuração específica. Executar roteiro observado com respostas esperadas, fonte aberta e revisão humana registrada. | Decisão explícita do usuário; execução técnica e revisão acompanhadas. |

## O que conta como comprovado

Cada caso observado deve vincular arquivo/versão/hash, página e trecho, pergunta, resposta,
modelo/configuração, estado de autorização e julgamento humano com data. Registrar também
casos sem base, versão conflitante, documento ilegível e tentativa de acesso cruzado. Resposta
que parece boa, teste com gateway simulado ou pacote de fichas vazio não valida o uso real.

Os dados reais autorizados ficam apenas no armazenamento privado operacional correspondente.
Não entram em fixtures, testes automatizados, evals, logs ou repositório. Regressões usam
reproduções fictícias. Nenhum documento real foi solicitado, coletado ou transmitido nesta etapa.

## Limites atuais

- R$100/dia global, virada UTC. Reservas conservadoras não representam a fatura do provedor.
- Autorização sintética atual até 02/12/2026 às 20h59min59s de Brasília. Apresentação prevista
  para 04/12; abertura assim que validada e duração de 45 dias. Isso não renova o manifesto.
  O piloto real está sem teto financeiro definido; R$100/dia continua exclusivo do ensaio atual.
- Há 100 fichas de cenários fictícios preparadas e nenhuma aprovação humana registrada.
  Respostas do modelo e plano de consumo/validade ainda precisam ser compatibilizados sem
  reduzir reservas para contornar o teto, reiniciar recibos ou presumir renovação.
- Procedimentos e minutas existentes ajudam a decidir; não equivalem a aprovações.

## Decisões da continuação

Todos os tipos documentais do condomínio entram no escopo pretendido, com classificação
pelo conteúdo e limites de formatos/leitura explícitos. Isso inclui balancetes e contratos;
não representa autorização de terceiros para enviar dados pessoais. Suporte será chat no
site, respondido pelo usuário na conta administradora. Documentos/conversas serão mantidos
até pedido de exclusão; prazo de execução, backups e recibos ainda precisam de definição.
O suporte está em preparação local na Spec 083 e não foi ativado no Render/Supabase.
Provas de Word e suporte: `docs/reviews/2026-12-01-word-and-support.md`.

Referências: [decisões de dados](../security/pilot-2026-11-30-decisions.md),
[qualidade humana](../quality/pilot-2026-11-30-human-review.md),
[gates](../quality/quality-gates.md) e [ativação documental](pilot-documents-2026-11-30.md).
