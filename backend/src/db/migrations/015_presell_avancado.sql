-- Presell: de onde veio cada visita (Instagram, TikTok, direto...), em que
-- aparelho e quem é o mesmo visitante no dia (um hash — nada de IP guardado).
-- Os cliques herdam a origem da visita, para saber qual rede converte mais.

alter table presell_eventos add column if not exists visitante  text not null default '';
alter table presell_eventos add column if not exists origem     text not null default '';
alter table presell_eventos add column if not exists dispositivo text not null default '';
