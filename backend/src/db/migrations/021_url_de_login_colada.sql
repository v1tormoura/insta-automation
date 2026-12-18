-- Em vez de o sistema remontar a URL de login do Facebook a partir do App
-- ID e do config_id (e divergir de detalhes que só a própria Meta acerta —
-- como a versão no caminho, que já causou "Invalid platform app"), a pessoa
-- pode colar aqui a "URL de login" exata que a Meta mostra em Login do
-- Facebook para Empresas → Configurações. O sistema usa essa URL como
-- modelo, só troca o redirect_uri e o state pelos de verdade.
alter table meta_apps add column if not exists login_url_template text not null default '';
