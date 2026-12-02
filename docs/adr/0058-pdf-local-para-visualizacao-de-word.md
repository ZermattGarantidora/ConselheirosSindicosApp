# ADR 0058 - PDF local para visualização de Word

**Status:** aceito para implementação; validação no destino pendente
**Data:** 2026-12-02

## Contexto

O visualizador baixava o Word e mostrava apenas um aviso. O usuário pediu explicitamente que
o documento fosse exibido ao clicar. RQ-2006 exige conferência visual completa; texto extraído
não reproduz tabelas, imagens, cabeçalhos e formatação. Não podemos entregar arquivos privados
a serviços de visualização públicos.

## Decisão

- Converter DOCX para PDF com LibreOffice Writer headless no próprio servidor, sob demanda.
- Instalar Writer e fontes métricas Carlito, Caladea, Liberation e DejaVu no build do runtime
  nativo Debian do Render, em diretório da aplicação, sem root, serviço ou plano adicional.
  APT verifica os índices assinados; pacotes são apenas baixados e extraídos. Não se alteram
  bibliotecas do sistema. Um wrapper limita a configuração ao subprocesso de conversão.
  Links absolutos e URIs dos arquivos de bootstrap são relocados para a árvore extraída;
  a verificação de inicialização usa ambiente mínimo e core dumps ficam desativados.
  As configurações padrão normalmente copiadas pelo postinst são preparadas na árvore
  privada, sem executar scripts de manutenção. A biblioteca UNO usa seu caminho canônico.
- O processo usa perfil e diretório privados por conversão, sem macros, atualização de links
  ou variáveis secretas da aplicação. Validação OPC/XML antecede o conversor; recursos externos,
  conteúdo ativo e campos que carregam arquivos são recusados. Não se promete sandbox de kernel.
  Campos HYPERLINK e atributos diretos src/href/url que não sejam fragmentos internos também
  são recusados: o Writer 7.4 do Debian não implementa o valor 3 de PDFViewSelection. A validação
  de entrada independe dessa opção, mantida como defesa adicional para runtimes mais novos.
- Limitar concorrência, duração, saída e cache; revalidar autorização em todas as consultas,
  inclusive quando o resultado vem do cache e depois de conversão demorada.
  No Linux, o wrapper limita o espaço virtual do conversor a 1 GiB e cada arquivo a 64 MiB;
  a API aceita somente PDF final de até 32 MiB. O limite não se aplica ao processo da API.
- Preservar o original e as regras atuais de leitura/citação. A prévia não muda o status
  documental nem transforma blocos de extração em páginas do PDF convertido.
- Identificar a prévia como PDF do Word e manter download do original em caso de erro.

## Consequências

O build fica maior e o conversor exige atualizações de segurança pelos pacotes Debian.
Documentos com fontes ausentes podem variar em relação ao Microsoft Word. A instalação e
os casos visuais devem ser verificados em Linux e no destino antes de declarar entrega.
Sem conversor disponível, a API devolve erro explícito; não fabrica um PDF de texto parcial.
Não há dependência de IA, novo custo por chamada, integração externa ou mudança de banco.

## Fontes primárias

- https://render.com/docs/native-runtimes
- https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html
- https://help.libreoffice.org/latest/en-US/text/shared/guide/pdf_params.html
- https://manpages.debian.org/bookworm/apt/apt-get.8.en.html
