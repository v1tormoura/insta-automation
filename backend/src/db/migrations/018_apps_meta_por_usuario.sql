alter table meta_apps
  add column usuario_id uuid references usuarios(id) on delete cascade;

create index meta_apps_usuario_id_idx on meta_apps (usuario_id);
