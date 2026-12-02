-- Esquema da v1. A chave do link fica em private.config (inserida fora deste arquivo).

create schema if not exists private;
create table if not exists private.config (nome text primary key, valor text not null);
revoke all on schema private from anon, authenticated;

create or replace function public.chave_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('request.headers', true)::json->>'x-chave', '') <> ''
     and coalesce(current_setting('request.headers', true)::json->>'x-chave', '')
         = (select valor from private.config where nome = 'chave');
$$;

create table if not exists public.lojas (
  loja_id text primary key, nome text not null, rede text, endereco text,
  mapa text -- link do Google Maps, mostrado no botão 🗺️ ao lado de 'Estou no:'
);
create table if not exists public.produtos (
  produto_id text primary key, nome text not null, categoria text, marca text, ean text
);
create table if not exists public.precos (
  id bigserial primary key,
  produto_id text not null references public.produtos,
  loja_id text not null references public.lojas,
  data date not null,
  preco numeric(10,2) not null,
  unidade text not null check (unidade in ('UN','KG')),
  origem text not null check (origem in ('cupom','placa')),
  descricao_original text,
  cupom_id text,
  ref text unique  -- chave de idempotência da importação
);
create table if not exists public.lista (
  id uuid primary key default gen_random_uuid(),
  texto text not null, produto_id text, categoria text, pego_por text,
  criado_em timestamptz not null default now()
);
create table if not exists public.termos (texto text primary key);
create table if not exists public.fotos (
  id uuid primary key default gen_random_uuid(),
  caminho text not null,
  tipo text not null check (tipo in ('cupom','placa')),
  loja text, obs text,
  status text not null default 'pendente' check (status in ('pendente','processada')),
  criado_em timestamptz not null default now()
);

alter table public.lojas enable row level security;
alter table public.produtos enable row level security;
alter table public.precos enable row level security;
alter table public.lista enable row level security;
alter table public.termos enable row level security;
alter table public.fotos enable row level security;

drop policy if exists ler on public.lojas;    create policy ler on public.lojas    for select using (public.chave_ok());
-- Renomear loja pela página: só a coluna nome.
drop policy if exists renomear on public.lojas; create policy renomear on public.lojas for update using (public.chave_ok()) with check (public.chave_ok());
revoke update on public.lojas from anon, authenticated;
grant update (nome) on public.lojas to anon;
drop policy if exists ler on public.produtos; create policy ler on public.produtos for select using (public.chave_ok());
drop policy if exists ler on public.precos;   create policy ler on public.precos   for select using (public.chave_ok());
drop policy if exists tudo on public.lista;   create policy tudo on public.lista   for all using (public.chave_ok()) with check (public.chave_ok());
drop policy if exists tudo on public.termos;  create policy tudo on public.termos  for all using (public.chave_ok()) with check (public.chave_ok());
drop policy if exists tudo on public.fotos;   create policy tudo on public.fotos   for select using (public.chave_ok());
drop policy if exists inserir on public.fotos; create policy inserir on public.fotos for insert with check (public.chave_ok());

insert into storage.buckets (id, name, public) values ('fotos', 'fotos', false)
on conflict (id) do nothing;
drop policy if exists fotos_inserir on storage.objects;
create policy fotos_inserir on storage.objects for insert to anon
  with check (bucket_id = 'fotos' and public.chave_ok());
