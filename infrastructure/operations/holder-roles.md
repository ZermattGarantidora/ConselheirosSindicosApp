# Provisionamento da candidata de retorno por MFA

Procedimento para revisão local, anterior à integração. A 057 deve estar aplicada. O operador autorizado de papéis cria os três papéis novos com holder-roles.PROPOSAL.sql. O arquivo aborta em caso de colisão. O atestador app_holder_mfa é o único desses três papéis destinado ao login técnico da API, via SET ROLE em transação. Somente código de servidor que verificou o segundo fator pode chamá-lo. A leitura de sessão qualificada usa app_runtime.

Antes da migração, o operador concede ao proprietário de migrações SET nos dois papéis donos, sem herança ou administração. No ensaio PG17 com login sintético foi usado:

    GRANT app_holder_writer, app_holder_reader TO fixture_migrator WITH INHERIT FALSE, SET TRUE;

O migrador precisa ser proprietário do schema e dos objetos que altera ou nos quais concede permissões. O executor anexo registra a lista exata testada. Ele se conecta como o migrador e aplica holder_session_after_057.sql. A transação transfere as funções para os donos NOLOGIN e retira o CREATE temporário no schema. Imediatamente após o commit, o operador remove a associação temporária:

    REVOKE app_holder_writer, app_holder_reader FROM fixture_migrator;

O operador deve também remover a associação temporária em caso de erro, conferir os privilégios efetivos e interromper a sequência em caso de divergência. Em revisões futuras das funções será necessária delegação controlada equivalente. Os donos não devem ser concedidos a logins de aplicação nem manter outras associações.

O escritor só lê e bloqueia a conta indicada quando há desafio vigente. A função confere sob bloqueio o hash do desafio, a identidade canônica, tentativas e validade antes de inserir a sessão. O privilégio de UPDATE(id) em users atende ao FOR SHARE; a política correspondente tem WITH CHECK(false). O leitor verifica hash, validade, revogação e atestação da sessão, MFA da conta, convite consumido e associação ativa. Suas políticas permitem a leitura dos registros elegíveis necessários à função. A função sempre restringe a consulta à conta da sessão apresentada. As políticas não são concedidas a app_runtime. O condomínio de cada operação continua autorizado pela camada de domínio.

O DDL e os papéis antigos da base, inclusive a função de consumo da 057, são pré-requisitos. Ownership e privilégios reais desses componentes e a autorização do operador precisam de revisão em cada destino. O ensaio não estabelece paridade hospedada.

### Pré-autorização individual por administrador

O ensaio aplica a 057, holder_session_after_057.sql e admin_invite_after_holder.sql numa transação em banco limpo. Esta revisão adiciona app_invite_authority como dono NOLOGIN das funções administrativas. O migrador recebe SET temporário nesse papel e nos donos da cadeia anterior. A tabela condominiums também precisa permitir ao migrador o DDL das políticas e grants indicados. Revogar os SET temporários depois da aplicação. O login administrativo de serviço assume apenas app_invite_operator, com EXECUTE em admin_invite_action. O grant de INSERT da etapa intermediária é retirado antes do commit. O login de resgate assume apenas app_activation_exchange. Ambos ficam separados do worker, do operador de provisionamento e dos donos.

Provisionar os seis slots de invitation_administrators com os UUIDs canônicos individuais da equipe aprovada. A composição createAdminInvites recebe a lista do manifesto de equipe verificado no servidor. A função exige correspondência das seis contas com o cadastro do banco em cada operação. O cliente não indica o administrador nem fornece a lista. A sessão de conta precisa estar válida, com e-mail confirmado e MFA daquela sessão há menos de dez minutos. A homologação deve conferir a fonte do manifesto, os seis UUIDs e o procedimento de mudança de equipe antes de qualquer ativação.

A emissão gera um convite de 24 horas para um único e-mail e condomínio ativo. O verificador permanece no banco, o código é exibido na resposta individual sem cache. Qualquer um dos seis pode revogar um convite pendente. O resgate trava o convite e valida a sessão recém-atestada do destinatário, o e-mail, o código e o destino. Na mesma transação consome o convite, insere o vínculo manager no destino quando necessário e registra o evento. O emissor de serviço não pode inserir associação, escrever diretamente no convite, resgatar ou alterar a auditoria. O histórico registra quem emitiu, revogou ou resgatou, com o destino ligado ao identificador imutável da reserva. A autorização documental continua na camada de domínio.

A inicialização publicada permanece desabilitada. A composição de homologação usa createInvitedActivationRoutes, createAdminInvites, transporte de e-mail capturador e pools restritos distintos. A cadeia e os papéis devem ser revisados especificamente antes de uso em qualquer destino hospedado.

### Considerações para integração após revisão

A cadeia preparada inclui uma quarta fase, holder_enrollment_guard.sql, com proteção na alteração do estado do segundo fator. A API deve ser atualizada em conjunto com o schema. Manter o destino sintético, os papéis restritos e as guardas de destino para repetir os testes. Um rollout com instâncias antigas e novas gravando simultaneamente não foi homologado.

O retorno por conta exige recibo de convite com destino explícito e geração válida após a última saída do titular naquele condomínio. A entrada legada por código de aparelho mantém seu contrato. A reconciliação de recebimentos antigos sem destino é um pré-requisito para oferecer a esses titulares o retorno por conta, sem presumir a quais condomínios correspondem.

Os donos NOLOGIN dos procedimentos mantêm estáveis as linhas de identidade, sessão MFA, destino e equipe enquanto a ação é autorizada. Os papéis da API e do worker não assumem esses donos. Na base local, auth_sessions e auth_mfa_challenges são protegidas por ACLs de tabela/coluna e helpers, sem RLS nessas duas tabelas. A migração preparada preserva esse modelo. RLS forçada continua aplicada às contas, associações, convites, equipe e auditoria. A auditoria nominal de conta usa chaves estrangeiras: uma futura remoção física de pessoa precisa de regra própria de retenção. A remoção do condomínio preserva seu UUID histórico sem referência que impeça a exclusão legítima.
