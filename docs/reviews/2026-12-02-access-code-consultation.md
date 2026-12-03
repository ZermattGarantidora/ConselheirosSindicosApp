# Consulta operacional de códigos existentes - 02/12/2026

## Escopo e resultado

RQ-6807 / AC-6822 da Spec 068. Acrescentado `npm run access:show` para substituir o bloco
extenso colado no Shell privado do servidor. Sem argumentos, consulta somente identidades
permitidas no manifesto sintético. Fora desse ambiente exige `--user-id <UUID>`.
Conta sem credencial é indicada sem criar código; a existência de uma conta sem código não
impede a exibição das demais. Não há rota pública, tela administrativa ou alteração de login.
O controle já existente em Perfil → Conectar outro aparelho continua copiando apenas o código
da própria conta autenticada.

Consulta usa transação READ ONLY, app_runtime, SQL parametrizado, timeout e ROLLBACK.
TLS remoto usa a configuração verificada da aplicação. O código é reconstituído com o segredo
existente e conferido com a credencial persistida, sem provisionamento, rotação ou nova sessão.
A saída operacional privada não deve ser redirecionada a logs ou CI. Nenhum código real foi
consultado, salvo ou impresso durante a implementação. Documentos reais não foram utilizados.

## Validação local

- 16 testes aprovados em `access-code-inspection.test.ts`, `access-code.test.ts` e
  `access-session.test.ts`, incluindo arquivo do cofre inalterado e sessão existente preservada.
- Cobertura do novo módulo: statements, linhas e funções 100%; branches 97,22%.
- Typecheck global e compilação da API aprovados.
- Formatação e lint dos arquivos de código da tarefa aprovados.
- Gate estrutural aprovado para 85 specs.
- Scanner de segredos aprovado sobre os dez arquivos da tarefa. A varredura global foi
  interrompida durante a leitura do workspace extenso; não é evidência de aprovação global.
- `npm run access:show -- --help` aprovado sobre a API compilada.
- Execução do comando em processo com ambiente limpo e sem credenciais recusada, sem consulta
  ao banco e com erro genérico. Não foi usado banco remoto para validar o comando.
- Diff da tarefa revisado quanto a credenciais, seleção de identidades, ausência de escrita,
  rollback e preservação das alterações concorrentes do projeto; nenhuma mudança de permissão.

## Limite de entrega

Implementação e validação locais. Nenhum deploy, merge ou ativação no Render foi executado
nesta tarefa; o novo script deve ser publicado junto da API compilada antes de orientar o
usuário a executá-lo no destino. O comando não renova o manifesto sintético nem autoriza testes,
dados reais ou gastos. Não certifica os gates globais de uma candidata de publicação.
