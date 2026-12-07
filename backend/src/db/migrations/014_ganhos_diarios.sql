-- Ganhos do dia, como no Nexora antigo (app.media_daily): a cada leitura da
-- Meta, o número de views e alcance de cada post (e story) fica guardado no dia.
-- "Ganhou hoje" = o número de agora − o último guardado antes de hoje (post
-- publicado hoje conta inteiro; sem dia anterior, conta a partir da primeira
-- leitura do dia: `primeiras_views`).
create table if not exists insights_do_dia (
  account_id       uuid not null references accounts(id) on delete cascade,
  ig_media_id      text not null,
  dia              text not null,                -- YYYY-MM-DD, no fuso do servidor (como seguidores_do_dia)
  usuario_id       uuid not null references usuarios(id) on delete cascade,
  views            integer,
  reach            integer,
  primeiras_views  integer,
  primeiro_alcance integer,
  atualizado_em    timestamptz not null default now(),
  primary key (account_id, ig_media_id, dia)
);
create index if not exists insights_do_dia_usuario_idx on insights_do_dia (usuario_id, dia);

-- Seguidores: a foto do dia era gravada mesmo sem o perfil lido (conta recém
-- conectada, ou leitura que falhou) — com 0 seguidores. No dia seguinte o
-- "ganho" virava o total da conta. Sai a foto falsa (tudo zerado: o perfil
-- nunca foi lido) e o ganho de cada dia é refeito a partir das que restam.
delete from seguidores_do_dia where seguidores = 0 and seguindo = 0 and publicacoes = 0;
update seguidores_do_dia s set novos = x.novos
from (
  select id, seguidores - lag(seguidores) over (partition by account_id order by dia) as novos
  from seguidores_do_dia
) x
where x.id = s.id and s.novos is distinct from x.novos;
