-- Conectar contas por senha (instagrapi) — ao lado da API oficial, nunca no
-- lugar dela. `provider` diz por qual caminho esta conta publica; o padrão
-- 'oficial' é o que toda conta já tinha.
--
-- `instagrapi_settings` é a sessão (cookies/tokens do app Android simulado,
-- não a senha — a senha nunca é gravada) devolvida pelo serviço Python;
-- cifrada do mesmo jeito que access_token. `instagrapi_proxy` é opcional.
alter table accounts add column if not exists provider text not null default 'oficial'
  check (provider in ('oficial', 'instagrapi'));
alter table accounts add column if not exists instagrapi_settings text not null default '';
alter table accounts add column if not exists instagrapi_proxy    text not null default '';

create index if not exists accounts_provider_idx on accounts (provider) where provider <> 'oficial';
