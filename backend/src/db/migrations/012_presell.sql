-- Presell: páginas de link na bio / pré-venda montadas no painel. Cada página
-- pode ser publicada no domínio do Nexora (/p/<endereço>), e as visitas e os
-- cliques nos botões são contados aqui.

create table if not exists presell_pages (
  id           uuid primary key default gen_random_uuid(),
  usuario_id   uuid not null references usuarios(id) on delete cascade,
  nome         text not null default 'Página sem nome',
  slug         text unique,
  template     text not null default 'clean',
  config       jsonb not null default '{}'::jsonb,
  publicada    boolean not null default false,
  criado_em    timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists presell_pages_usuario_idx on presell_pages (usuario_id, atualizado_em desc);

-- Uma linha por visita ou clique. `card_id` só nos cliques (qual botão).
create table if not exists presell_eventos (
  id         uuid primary key default gen_random_uuid(),
  pagina_id  uuid not null references presell_pages(id) on delete cascade,
  tipo       text not null check (tipo in ('visita', 'clique')),
  card_id    text not null default '',
  criado_em  timestamptz not null default now()
);
create index if not exists presell_eventos_pagina_idx on presell_eventos (pagina_id, criado_em desc);
