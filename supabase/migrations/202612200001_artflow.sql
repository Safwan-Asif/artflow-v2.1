-- Server-only schema. Do not expose it in PostgREST.
begin;
create schema artflow;
revoke all on schema artflow from public;
create function artflow.norm(text) returns text language sql immutable strict as
$$ select lower(btrim(regexp_replace($1, '[[:space:]]+', ' ', 'g'))) $$;
create table artflow.products (
  code text primary key check(code <> '' and code=artflow.norm(code)),
  body jsonb not null check(body->>'kind'='product' and code=artflow.norm(body->>'sku')),
  created_at timestamptz not null default now(),
  synced_at timestamptz
);
create table artflow.suppliers (
  name_key text primary key check(name_key <> '' and name_key=artflow.norm(name_key)),
  supplier_id text unique not null check(supplier_id <> ''),
  body jsonb not null check(body->>'kind'='supplier' and name_key=artflow.norm(body->>'name')),
  created_at timestamptz not null default now(),
  synced_at timestamptz
);
create table artflow.allocations (
  code text references artflow.products,
  name_key text references artflow.suppliers,
  primary key(code,name_key)
);
create table artflow.projects (
  id text primary key,
  code text references artflow.products,
  name_key text references artflow.suppliers,
  body jsonb not null check(id=body->>'id'),
  updated_at timestamptz not null default now(),
  foreign key(code,name_key) references artflow.allocations
);
create index project_history on artflow.projects(code,name_key,updated_at desc);
create table artflow.history (
  revision bigint generated always as identity primary key,
  project_id text not null references artflow.projects,
  recorded_at timestamptz not null default now(),
  body jsonb not null
);
create function artflow.snapshot() returns trigger language plpgsql as $$
begin
  insert into artflow.history(project_id,body) values(new.id,new.body);
  return new;
end $$;
create trigger project_saved after insert or update on artflow.projects
for each row execute function artflow.snapshot();
create table artflow.files(id text primary key,mime text not null,content bytea not null);
create table artflow.preferences(id text primary key,preferences jsonb not null,updated_at bigint not null);
commit;
