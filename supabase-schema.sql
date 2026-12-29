create table if not exists public.cardtrellis_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_key text not null,
  card jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_key)
);

alter table public.cardtrellis_cards enable row level security;

create policy "Users manage their own CardTrellis cards"
on public.cardtrellis_cards
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);