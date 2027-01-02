-- O que já foi entregue à Meta de cada publicação que ainda não terminou. Se o
-- servidor cair no meio, a próxima tentativa continua daqui em vez de publicar
-- a mesma mídia duas vezes na conta.
create table publicacoes_em_curso (
  post_id         uuid not null references posts(id) on delete cascade,
  account_id      uuid not null references accounts(id) on delete cascade,
  container_id    text not null,
  legenda         text not null default '',
  inicio          timestamptz not null,
  criado_em       timestamptz not null,
  publicando_em   timestamptz, -- quando a publicação foi pedida; nulo = ainda não
  primary key (post_id, account_id)
);
