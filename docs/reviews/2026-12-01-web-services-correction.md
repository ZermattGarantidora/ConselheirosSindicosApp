# Pesquisa de serviços — correção após 60 consultas

**Status:** implementação e gates focados aprovados; CI, revisão independente e nova bateria pendentes.
**Base:** 20129ae06818b171e9cbe39a149b697aab0c29ac.
**Escopo:** Specs 084/085, ADR 0055. Autorização explícita do usuário em 01/12/2026.

## Baseline real preservada

Executada no Render sobre 5c8898f718921a37017d3eab7af32a10ae78e7b1: 60 chamadas,
60 resultados, sem interrupção. Processo isolado com memória sintética e módulos implantados;
não é ensaio de interface ou restauração do banco.

| Condição | Com fontes observadas | Sem web | Falhas | Média ms | Estimativa USD |
|---|---:|---:|---:|---:|---:|
| Luna | 0 | 16 | 4 | 3533,45 | 0,047566535 |
| Sol | 3 | 16 | 1 | 9696,35 | 0,211102300 |
| Híbrido | 3 | 14 | 3 | 7828,90 | 0,171496550 |

Custo total estimado US$0,430165385; nenhum recibo dessa rodada com custo desconhecido.
Quatro falhas Luna W01–W04: web_source_limit. Sol e híbrido W01:
web_source_not_observed (código antigo também agrupava offsets). Híbrido W15/W20:
provider_incomplete na resposta geral sem pesquisa. HTTP 200 não significou sucesso.
As seis respostas com fontes não receberam aprovação semântica.

Registros originais recuperados do buffer do Web Shell por leitura da interface; arquivo
comprimido íntegro conferido por tamanho e CRC32. Eles ficam separados da nova rodada.
Não contêm credenciais, headers, dados de clientes ou documentos privados.

## Correções e evidências locais

Reconhecimento dos serviços da bateria e sinônimos; pergunta gerada para cidade/UF ausente
ou ambígua e retomada estrita no mesmo chat. Web recebe só rótulos constantes/município.
Quatro fontes observadas deixam de invalidar a resposta: até três empresas podem exigir
mais páginas. Mantido limite de 12 URLs e 20 citações, 2.500 caracteres visíveis, seis
operações e timeout. Identidade ignora apenas utm_* e fragmentos; publica URL observada.
Caminho/query substantiva divergente, fonte insegura/inventada continuam bloqueados.
Pesquisa reserva 4.000 tokens totais; diagnóstico de truncamento/offset é específico.
Sem retry automático e sem alterar limite documental. Personalidade global preservada;
instrução de esclarecimento foi apresentada na conversa antes da aplicação.

150 testes focados aprovados; cobertura dos dois componentes: statements 95,28%, branches
92,50%, functions 100%, lines 97,80%. Sete testes do protocolo, lint, typecheck e gate de 85
specs aprovados. Mais 59 testes de respostas, foco de tarefa, memória e gateway passaram.
Total: 216 testes automatizados focados. Evals determinísticos: 20/20 da Spec 001 e 50/50
documentais, com zero falha; não substituem as 60 novas consultas reais, ainda não executadas.
Build da API em diretório isolado, formatação e lint também aprovados.
Scanner global e scanner dos 23 arquivos candidatos não encontraram padrões de segredo.
Esses gates locais não aprovam o checkout inteiro ou a implantação.

## Revisão autoral

Conferidos delta e código ao redor, minimização, autorização anterior ao provedor, última
pergunta do mesmo chat, falhas sem fallback e conservação de recibos. Sem migrations,
novas dependências, credenciais ou mudança de configuração remota. O diff remoto usa a base
main indicada e somente os arquivos desta tarefa; alterações de outras frentes preservadas.
Não substitui revisão independente obrigatória de docs/quality/merge-policy.md.

## Próximos gates

CI completa da candidata; revisão independente do diff final; nova bateria real em revisão
fixa e revisão semântica; integração e ensaio no aplicativo publicado, com progresso, fontes,
histórico e negativas. Nada aqui autoriza dados reais ou antecipa a abertura do piloto.

## Bloqueio de publicação da candidata

A revisão automática de permissões recusou criar a árvore no GitHub. Foi confirmado que
ZermattGarantidora/ConselheirosSindicosApp é o origin, é público e a conta conectada tem
admin/push. Mesmo assim, a revisão exigiu autorização explícita para enviar este conjunto
de 23 arquivos ao destino público. Nenhuma árvore, commit ou PR foi criada nesta rodada.
Autorização de envio e autorização para segundo agente de revisão foram solicitadas na
conversa. Diff concreto em `.local/research2/research-correction.patch`; não contornar o bloqueio.

## Autorização de envio

O usuário autorizou explicitamente o envio ao GitHub público nesta continuação de 01/12.
O bloqueio automático anterior está resolvido quanto ao destino. A revisão independente,
CI e nova bateria continuam pendentes até suas evidências efetivas.
