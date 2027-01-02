-- Grupos de contas: a pessoa separa as contas (por cliente, nicho, loja…) para
-- não publicar na conta errada. Cada conta fica em no máximo um grupo; apagar o
-- grupo não apaga as contas, elas só voltam para "sem grupo".
create table if not exists grupos_de_contas (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references usuarios(id) on delete cascade,
  nome        text not null,
  cor         text not null default 'azul',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists grupos_de_contas_usuario_nome_key on grupos_de_contas (usuario_id, lower(nome));

drop trigger if exists grupos_de_contas_updated_at on grupos_de_contas;
create trigger grupos_de_contas_updated_at before update on grupos_de_contas
  for each row execute function set_updated_at();

alter table accounts add column if not exists grupo_id uuid references grupos_de_contas(id) on delete set null;
create index if not exists accounts_grupo_idx on accounts (grupo_id) where grupo_id is not null;
