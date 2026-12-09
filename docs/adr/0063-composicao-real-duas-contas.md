# ADR 0063 — Composição explícita real para duas contas

**Status:** preparada localmente, sem ativação  
**Data:** 2026-12-08

Briefing §§6–10 e Specs 068/071/073/083/087 permitem preparar o cadastro completo e as
capacidades já solicitadas. O usuário delimitou duas contas comuns e suspendeu envio,
publicação e ativação. Nenhum plano, preço, provedor ou modelo é alterado.

Adicionar entrada privada separada e capacidade real versionada. A revisão de consumo liga
imutavelmente tanto a execução 053 quanto as capacidades 054 preparadas. Estimativas USD
exigem procedência revisada; não há defaults financeiros nem conversão BRL/USD.
Continuam negados os filhos synthetic-only no perfil observado. Documentos reais recebem
autorização dinâmica pelo job/tenant/uploader/hash corrente, sem transportar dados no HTTP de
controle. Reutilizar prompts e pipeline; unknown conserva consumo e não permite retry.

Suporte real exige esse vínculo próprio, equipe explícita e revalidação; participantes não
ganham acesso administrativo. Migration preparada não insere política, conta ou destinatário.
O default de startup continua legado; carregar/testar código não inicia API ou worker.

Alternativa recusada: mudar synthetic-only para real numa flag ou acrescentar capacidades
mutáveis ao binding 053. Rollback pausa e corrige para frente, preservando recibos/IDs/cercas.
Ensaios locais são sintéticos; PostgreSQL guardado, restauração e destino ainda exigem prova.
