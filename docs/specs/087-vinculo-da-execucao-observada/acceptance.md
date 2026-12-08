# Aceitação - Spec 087

AC-8704/8705 incluem revogacao da sessao/contexto durante o COMMIT da admissao
pre-efeito, de replay e final: respectivamente zero envio/unknown, replay negado e
nenhuma entrega/completed preservado. Os controles positivo e revogados nos dois
COMMITs anteriores continuam obrigatorios. Revalidar a rota e a janela local depois
dos awaits de admissao, sem alterar o controle legado ou repetir uma operacao.

- **AC-8701 / RQ-8701:** configuração completa OpenAI/USD com referências não sintéticas e contas/dados/expiração concordantes é congelada; objeto ausente ou divergente não abre composição positiva. Hashes incorretos, custos inválidos, chaves desconhecidas e versões desconhecidas são recusados.
- **AC-8702 / RQ-8701:** a 053 preparada cria vínculo vazio, privado e imutável por revisão de consumo. Modelo/custo/snapshot divergente, UPDATE ou DELETE do vínculo são negados; mudar execução exige outra revisão de consumo, sem apagar identidades ou recibos.
- **AC-8703 / RQ-8702:** default legado e v3 em env legado mantêm o contrato anterior. Injeção inválida recusa antes de banco/listener; preflight com RLS/ACL/função/binding/política incompatíveis falha sem escrita ou fallback.
- **AC-8704 / RQ-8703:** API mantém IDs lógicos e store USD; execução sintética atual claim/finaliza uma vez. Conta fora da coorte, tenant/membership inválidos, política revogada/expirada e revogação no await de claim negam o efeito, mantendo incerteza/compromisso.
- **AC-8705 / RQ-8703:** replay conserva revisão de consumo, custos e autorização corrente. Vínculo/modelo alterados não autorizam prova antiga; erro de conexão/BEGIN/papel/consulta/COMMIT não confirma admissão e rollback precede release.
- **AC-8706 / RQ-8704:** filhos hospedados sintéticos ou suporte sintético na composição real são recusados; código não libera OCR/autoria real, grandes, conta administrativa, migration, política ou chamada externa.
