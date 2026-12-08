# ADR 0062 - Vínculo imutável da execução observada

**Status:** preparado para código e ensaios sintéticos; sem ativação  
**Data:** 2026-12-07

## Contexto e alinhamento

A Spec 072/RQ-7211 e a ADR 0061 preparam consumo observe USD sem teto numérico. A política v3 contém contas/janela/quotas, mas não inclui o provedor/modelo ou estimativas do manifesto de execução. Compor os objetos apenas por contas e datas permitiria mudar esses campos sem alterar a revisão conferida no SQL. Briefing §§6-10 e 12-14 exige autorização verificável e uso econômico, sem perder memória ou identidade.

## Decisão

Preparar vínculo separado, hash canônico dos hashes de execução e consumo e referência de aprovação. A 053 preparada cria uma relação privada vazia; cada consumption_revision tem exatamente um snapshot/hash de execução, sem UPDATE/DELETE. Nova execução/modelo/estimativa precisa de nova revisão de consumo. Assim o campo policyRevision dos recibos da 052 também identifica inequivocamente a execução aprovada, sem mudar BudgetRequest nem os IDs lógicos.

Funções privadas retornam booleanos e comparam os três objetos e estado de usuário/membership corrente. Runtime/worker não recebem leitura/escrita da tabela. Não inserir política, ativar, transformar BRL, escolher preço, criar login ou remover recibo/cerca.

O servidor recebe somente argumento privado explícito; nenhum env flag ou fallback escolhe observe. Manifesto v3 no leitor legado continua recusado. Setup/pergunta/upload textual usam o store USD e revalidam após claim antes do efeito. Preflight é só leitura; erro fecha a composição.

## Alternativas e consequências

Incluir executionPolicyRevision na política v3 exigiria mudar o schema já integrado e sua identidade. Guardar um vínculo mutável por consumo não protege replay antigo após troca de modelo com a mesma revisão. A relação imutável preserva v3 e a identidade global; ocupa somente metadados operacionais privados que devem integrar o contrato de retenção/restore.

OCR/autoria reais e suporte ainda precisam de contratos próprios. Rejeitar filhos synthetic-only nesse perfil impede rotulagem indevida. A preparação não assina consentimento nem preenche fornecedor/retenção. Rollback pausa a política observada e corrige para frente; não apaga vínculos/recibos para acomodar binário anterior.

O ensaio novo usa PostgreSQL 17 efêmero próprio, fixtures e callbacks locais, sem IA externa. Code review/CI não autorizam a aplicação de 052/053, manifesto real ou rollout.
