# 2Type CRM

A página pública permanece no ar. O painel `/crm` tem duas visões:
- Administrador: funil comercial, demandas/compromissos de toda a equipe, atribuição e edição.
- Funcionário: apenas os próprios itens e alteração de situação. O banco também impõe essa separação.

## Ativar em um ambiente de teste

1. Use um projeto Supabase separado e aplique `crm-setup/schema.sql` no SQL Editor. Não use o Alva. Depois da migração, confirme que as tabelas criadas estão no Data API. Não habilite acesso de tabelas às roles anônimas.
2. Desabilite cadastro público no Supabase Auth. Crie/convide as contas pelo painel do Supabase. Cadastre cada UUID real em `public.crm_members`, com nome para exibição e papel `admin` ou `employee`. Use exatamente o UUID mostrado em Authentication → Users. Convites por e-mail exigem redirects de Auth configurados e um fluxo para definir senha; para o piloto, o administrador pode criar contas com senhas individuais conforme o procedimento da empresa. Nunca coloque senhas, chaves ou dados reais no GitHub.
3. Na Vercel, configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (somente na função) e `CRM_ORIGINS` (origens HTTPS exatas da aplicação, separadas por vírgulas; sem barras finais). Use credenciais de teste no Preview, separadas das de Production.
4. Deixe `CRM_CAPTURE_ENABLED=0` no primeiro deploy. Teste login, perfil permitido/não permitido, criação de lead manual, atribuição a duas contas distintas e alteração de situação. Verifique que um funcionário não acessa o funil, os dados do colega nem a lista de membros.
5. Antes de habilitar a captação pública: configure rate limiting de POST em `/api/crm` na hospedagem (e proteção de bots se necessário), revise a política de privacidade e os prazos de retenção com a 2Type e teste com contatos fictícios. Em seguida, habilite `CRM_CAPTURE_ENABLED=1`. O formulário registra uma solicitação e ainda abre o WhatsApp; cliques diretos em WhatsApp não são coletados automaticamente. Não há integração de leitura de conversas ou Google Agenda nesta versão.
6. Antes de publicar, confira `/crm` em janela anônima, as duas permissões de teste e o formulário até a abertura do WhatsApp, sem enviar nenhuma mensagem. Revise o acesso de pessoas e a migração antes de importar dados reais.

Remoção operacional de acesso: remova ou desative a conta do Auth e retire a entrada de `crm_members`. Reatribua seus itens antes de excluir a entrada (a chave estrangeira evita deixar compromissos órfãos). Qualquer linha de produção deve ser tratada como dado privado.

## Testes
`node --test test/crm-api.test.cjs` verifica validações, sessão, separação de papéis e captação com respostas simuladas do serviço remoto. Um teste com o projeto de homologação permanece necessário antes da publicação.
