-- Run once after 202612200001_artflow.sql. Pause the old app and Sheets worker
-- during cutover. All changes roll back together on any error.
begin;
lock table artflow.products, artflow.allocations, artflow.projects in access exclusive mode;
alter table artflow.products add column product_id uuid not null default gen_random_uuid();
alter table artflow.allocations add column product_id uuid;
alter table artflow.projects add column product_id uuid;
update artflow.allocations a set product_id=p.product_id from artflow.products p where a.code=p.code;
-- This is a physical key change only. Preserve every existing audit snapshot as written.
alter table artflow.projects disable trigger project_saved;
update artflow.projects w set product_id=p.product_id from artflow.products p where w.code=p.code;
alter table artflow.projects enable trigger project_saved;
do $$ begin
  if exists(select 1 from artflow.projects where code is not null and product_id is null)
    or exists(select 1 from artflow.allocations where product_id is null)
  then raise exception 'Unmatched product links'; end if;
end $$;
-- The item code remains on the product. Remove redundant copies only after backfill.
alter table artflow.projects drop column code;
alter table artflow.allocations drop column code;
alter table artflow.products drop constraint products_pkey;
alter table artflow.products alter column code drop not null,
  add primary key(product_id), add unique(code),
  add constraint item_code_matches check (code is not distinct from nullif(artflow.norm(body->>'sku'),''));
alter table artflow.allocations add primary key(product_id,name_key),
  add foreign key(product_id) references artflow.products(product_id);
alter table artflow.projects add foreign key(product_id) references artflow.products(product_id),
  add foreign key(product_id,name_key) references artflow.allocations(product_id,name_key);
create index project_history on artflow.projects(product_id,name_key,updated_at desc);
create table artflow.workflow_drafts (
  id uuid primary key, title text not null, body jsonb not null, updated_at timestamptz not null default now()
);
commit;
