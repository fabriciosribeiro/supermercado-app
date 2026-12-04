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

-- v2 (2026-12-04): histórico de compras, cupons, acessos, localização das lojas.
alter table public.lista add column if not exists pego_em timestamptz;
alter table public.lista add column if not exists loja_id text;
alter table public.lista add column if not exists arquivado boolean not null default false;
alter table public.fotos add column if not exists enviado_por text;
alter table public.fotos add column if not exists tirada_em timestamptz;
alter table public.lojas add column if not exists lat double precision;
alter table public.lojas add column if not exists lng double precision;

create table if not exists public.cupons (
  cupom_id text primary key,
  loja_id text not null references public.lojas,
  data date not null,
  total numeric(10,2) not null,
  numero text,      -- número impresso, para reconhecer cupom repetido
  foto_id uuid,
  enviado_por text
);
create table if not exists public.acessos (
  id bigserial primary key,
  nome text not null,
  quando timestamptz not null default now(),
  aparelho text
);
alter table public.cupons enable row level security;
alter table public.acessos enable row level security;
drop policy if exists ler on public.cupons;      create policy ler on public.cupons for select using (public.chave_ok());
-- Acessos: a página só registra; quem lê é a tarefa diária (service key).
drop policy if exists inserir on public.acessos; create policy inserir on public.acessos for insert with check (public.chave_ok());

-- Configuração privada (nomes conhecidos, último aviso) para a tarefa diária, só com service key.
create or replace function public.config_ler(p_nome text) returns text
language sql stable security definer set search_path = '' as $$
  select valor from private.config where nome = p_nome;
$$;
create or replace function public.config_gravar(p_nome text, p_valor text) returns void
language sql security definer set search_path = '' as $$
  insert into private.config (nome, valor) values (p_nome, p_valor)
  on conflict (nome) do update set valor = excluded.valor;
$$;
revoke all on function public.config_ler(text) from public, anon, authenticated;
revoke all on function public.config_gravar(text, text) from public, anon, authenticated;
grant execute on function public.config_ler(text) to service_role;
grant execute on function public.config_gravar(text, text) to service_role;

-- Duas chaves (2026-12-04): 'chave' = acesso completo (casa); 'chave_visitante' = link compartilhado,
-- vê e usa a lista atual e os preços, mas não o histórico (itens arquivados, cupons).
create or replace function public.chave_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('request.headers', true)::json->>'x-chave', '') <> ''
     and coalesce(current_setting('request.headers', true)::json->>'x-chave', '')
         in (select valor from private.config where nome in ('chave', 'chave_visitante'));
$$;
create or replace function public.chave_completa() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('request.headers', true)::json->>'x-chave', '') <> ''
     and coalesce(current_setting('request.headers', true)::json->>'x-chave', '')
         = (select valor from private.config where nome = 'chave');
$$;
grant execute on function public.chave_completa() to anon;
drop policy if exists tudo on public.lista;
create policy tudo on public.lista for all
  using (public.chave_completa() or (public.chave_ok() and not arquivado))
  with check (public.chave_ok());
drop policy if exists ler on public.cupons; create policy ler on public.cupons for select using (public.chave_completa());
