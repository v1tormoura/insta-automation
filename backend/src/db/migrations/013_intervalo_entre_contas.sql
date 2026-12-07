-- Intervalo entre contas (como no Nexora antigo): minutos entre uma conta e a
-- próxima dentro da mesma rodada de um envio. 0 = todas publicam juntas.
alter table jobs add column if not exists intervalo_entre_contas integer not null default 0;
