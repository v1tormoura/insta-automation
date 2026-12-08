-- Configurações de envio do Nexora antigo.
--
-- Distribuição entre as contas: para que contas vai cada mídia do envio.
--   todas      → cada mídia em todas as contas (o de sempre)
--   rodizio    → uma mídia para cada conta, em ordem (1ª conta, 2ª, … e volta)
--   blocos     → partes seguidas: as primeiras mídias na 1ª conta, as seguintes na 2ª…
--   dividir    → teste: cada conta recebe uma mídia só, as contas divididas entre as mídias
--   personalizada → a pessoa escolheu as contas de cada mídia
--   deslocado  → todas recebem todas, cada conta começando de um ponto da fila
-- contas_por_midia: lista alinhada a media_files (as contas de cada mídia);
-- nula quando todas recebem todas.
alter table jobs add column if not exists distribuicao text not null default 'todas';
alter table jobs add column if not exists contas_por_midia jsonb;

-- Intervalos salvos ("pacotes" do Nexora antigo): um intervalo com nome para
-- usar com um toque; o ativo já vem escolhido na tela Postar.
create table if not exists intervalos_salvos (
  id                uuid primary key default gen_random_uuid(),
  usuario_id        uuid not null references usuarios(id) on delete cascade,
  nome              text not null,
  interval_minutes  integer not null default 30,
  intervalo_entre_contas integer not null default 0,
  posts_count       integer,
  ativo             boolean not null default false,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);
create index if not exists intervalos_salvos_usuario_idx on intervalos_salvos (usuario_id, criado_em desc);
