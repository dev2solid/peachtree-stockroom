begin;

create table if not exists public.peachtree_stockroom_backup (
  id text primary key check (id = 'portfolio-demo'),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.peachtree_stockroom_backup enable row level security;
revoke all on table public.peachtree_stockroom_backup from public, anon, authenticated;
grant select, insert, update on table public.peachtree_stockroom_backup to service_role;

commit;
