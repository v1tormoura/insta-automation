-- Conectar contas pelo Facebook / Business Manager (API do Instagram com
-- Login do Facebook). Uma "conexão" é o token de quem autorizou — o perfil do
-- Facebook pelo login, ou o usuário do sistema do BM pelo token colado — e
-- serve para buscar de novo as contas do Instagram ligadas às Páginas dele.
-- As contas continuam em `accounts`, cada uma com a sua cópia do token.

alter table meta_apps add column if not exists fb_login_config_id text not null default '';

create table if not exists conexoes_facebook (
  id            uuid primary key default gen_random_uuid(),
  usuario_id    uuid not null references usuarios(id) on delete cascade,
  meta_app_id   uuid references meta_apps(id) on delete set null,
  tipo          text not null check (tipo in ('login', 'sistema')),
  fb_id         text not null default '',
  nome          text not null default '',
  token         text not null default '',
  expira_em     timestamptz,
  ultima_busca  timestamptz,
  ultimo_erro   text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists conexoes_facebook_dono_fb_key
  on conexoes_facebook (usuario_id, fb_id) where fb_id <> '';
create index if not exists conexoes_facebook_usuario_idx on conexoes_facebook (usuario_id);

drop trigger if exists conexoes_facebook_updated_at on conexoes_facebook;
create trigger conexoes_facebook_updated_at before update on conexoes_facebook
  for each row execute function set_updated_at();

alter table accounts add column if not exists conexao_facebook_id uuid references conexoes_facebook(id) on delete set null;
alter table accounts add column if not exists fb_page_id   text not null default '';
alter table accounts add column if not exists fb_page_nome text not null default '';
alter table accounts add column if not exists negocio_nome text not null default '';
