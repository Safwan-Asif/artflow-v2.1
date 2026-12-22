-- Additive migration: trace centralized Master Artwork to connected supplier proof branches.
-- Safe and idempotent; preserves all historical records, files, approvals, and audit logs.
begin;

create table if not exists artflow.artwork_shares (
  id text primary key,
  product_id uuid references artflow.products(product_id),
  artwork_project_id text not null references artflow.projects(id) on delete cascade,
  artwork_version integer not null check (artwork_version >= 1),
  supplier_key text not null references artflow.suppliers(name_key),
  proof_project_id text not null unique references artflow.projects(id) on delete cascade,
  artwork_file_id text,
  shared_at bigint not null,
  created_at timestamptz not null default now()
);

create index if not exists artwork_shares_product_idx
  on artflow.artwork_shares(product_id, supplier_key, artwork_version desc);

create index if not exists artwork_shares_artwork_idx
  on artflow.artwork_shares(artwork_project_id, artwork_version desc);

-- Backfill existing linked proofs from parent artwork workflows without re-triggering history snapshots.
insert into artflow.artwork_shares (
  id,
  product_id,
  artwork_project_id,
  artwork_version,
  supplier_key,
  proof_project_id,
  artwork_file_id,
  shared_at
)
select
  child.id || ':v' || greatest(
    1,
    coalesce(
      (child.body->'workflow'->'sharedFrom'->>'artworkVersion')::int,
      (nullif(regexp_replace(coalesce(child.body->'workflow'->>'stageVersion', ''), '[^0-9]', '', 'g'), ''))::int,
      1
    )
  ),
  child.product_id,
  parent.id,
  greatest(
    1,
    coalesce(
      (child.body->'workflow'->'sharedFrom'->>'artworkVersion')::int,
      (nullif(regexp_replace(coalesce(child.body->'workflow'->>'stageVersion', ''), '[^0-9]', '', 'g'), ''))::int,
      1
    )
  ),
  child.name_key,
  child.id,
  coalesce(
    child.body->'workflow'->'sharedFrom'->>'artworkFileId',
    parent.body->'workflow'->>'attachmentId'
  ),
  coalesce(
    (child.body->'workflow'->'sharedFrom'->>'sharedAt')::bigint,
    (child.body->>'received')::bigint,
    (child.body->>'registered')::bigint,
    0
  )
from artflow.projects child
join artflow.projects parent
  on parent.id = coalesce(
    child.body->'workflow'->'sharedFrom'->>'artworkId',
    child.body->'workflow'->>'previousId'
  )
where child.name_key is not null
  and parent.body->'workflow'->>'workflowType' = 'artwork'
on conflict (proof_project_id) do nothing;

commit;
