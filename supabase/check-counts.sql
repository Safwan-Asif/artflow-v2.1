-- Read-only check for the private ARTFLOW schema.
select
  (select count(*) from artflow.products) as products,
  (select count(*) from artflow.suppliers) as suppliers,
  (select count(*) from artflow.allocations) as supplier_links,
  (select count(*) from artflow.projects) as projects,
  (select count(*) from artflow.history) as revisions,
  (select count(*) from artflow.files) as files;
