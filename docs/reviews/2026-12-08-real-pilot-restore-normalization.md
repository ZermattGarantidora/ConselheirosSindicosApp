# Equivalência restrita do CHECK no restore sintético

RQ-8808/AC-8810 exigem preservar dados, catálogo, ACL/RLS, sequências e recibos. O ensaio
no PostgreSQL17 apontou somente a serialização da constraint
`observed_consumption_policy_allowed_user_ids_check`: a origem agrupa `(A AND B) AND C`,
e o roundtrip de pg_dump/pg_restore representa `A AND B AND C`. Os três predicados puros
continuam cardinalidade >=1, <=100 e ausência de NULL dentro do array.

A normalização de evidência reconhece apenas essas duas strings completas, na identidade
exata, kind constraint e validated=true. Não remove parênteses genericamente, não normaliza
SQL arbitrário e não exclui nenhuma constraint. Os demais campos/objetos e a assertiva global
continuam integrais. Alterar100 para99, trocar AND por OR, remover termo, mudar identidade,
validação ou NOT NULL permanece uma falha. A configuração/banco de produção não muda.

Antes de comparar, o runner confere a definição live contra a inventariada e avalia o
predicado reconhecido nos DOIS bancos com parâmetros uuid[]: 0/1/100/101 elementos, array
contendoNULL e array SQLNULL. O último retornaNULL na expressão isolada; a coluna permanece
NOT NULL e isso é conferido separadamente. Texto não reconhecido nunca é avaliado.

Essa equivalência documenta a causa da falha de representação sem reduzir as provas de
restauração ou alterar requisitos de produto. CI/review e aprovação operacional continuam
separados; este instrumento usa somente o serviço sintético efêmero do próprio job.
