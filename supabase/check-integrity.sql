-- Read-only. Unreferenced uploads may still be retained for historical records.
with versions as (
  select p.id, v
  from artflow.projects p
  cross join lateral jsonb_array_elements(p.body->'items') i
  cross join lateral jsonb_array_elements(i->'versions') v
), refs as (
  select id, body#>>'{workflow,attachmentId}' file_id from artflow.projects
  union all select id, body#>>'{workflow,sharedFrom,artworkFileId}' from artflow.projects
  union all select id, a->>'id' from artflow.projects
    cross join lateral jsonb_array_elements(body#>'{workflow,additionalAttachments}') a
  union all select id, v->>'file' from versions
  union all select id, v#>>'{correction,evidence,id}' from versions
  union all select id, g#>>'{evidence,id}' from versions
    cross join lateral jsonb_array_elements(v->'gates') g
  union all select proof_project_id, artwork_file_id from artflow.artwork_shares
)
select distinct 'missing file' issue, r.id project_id, r.file_id
from refs r left join artflow.files f on f.id=r.file_id
where r.file_id is not null and f.id is null
union all
select 'unreferenced upload', null, f.id from artflow.files f
where not exists (select from refs r where f.id in (r.file_id, r.file_id||'-thumb'))
union all
select 'unlinked digital proof', id, null from artflow.projects
where body#>>'{workflow,workflowType}'='digital_proof'
  and body#>>'{workflow,sharedFrom,artworkId}' is null
union all
select 'share mismatch', p.id, s.artwork_file_id
from artflow.projects p left join artflow.artwork_shares s on s.proof_project_id=p.id
left join artflow.projects a on a.id=s.artwork_project_id
where (p.body#>>'{workflow,sharedFrom,artworkId}' is not null or s.id is not null)
and (s.artwork_project_id is distinct from p.body#>>'{workflow,sharedFrom,artworkId}'
  or s.product_id is distinct from p.product_id or a.product_id is distinct from p.product_id
  or s.supplier_key is distinct from p.name_key
  or s.artwork_version::text is distinct from p.body#>>'{workflow,sharedFrom,artworkVersion}'
  or s.artwork_file_id is distinct from p.body#>>'{workflow,sharedFrom,artworkFileId}');
