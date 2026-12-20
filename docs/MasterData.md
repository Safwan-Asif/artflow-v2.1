# ARTFLOW master data

## Phase 1 upgrade for an existing Supabase project

1. Back up the database. Pause app writes and any Sheets worker. Record totals with [check-counts.sql](../supabase/check-counts.sql).
2. Run [202612210001_phase1.sql](../supabase/migrations/202612210001_phase1.sql) once as the schema owner in Supabase SQL Editor. Skip the original schema script. The transaction links products, supplier allocations and projects by UUID, verifies the backfill and then removes the redundant item code columns from allocations and projects. The old server cannot write this schema. If the transaction fails, roll it back and investigate before deploying.
3. For a restricted app login, grant SELECT, INSERT and DELETE on artflow.workflow_drafts. Keep the schema private. Compare all six counts to the previous totals before accepting new writes.
4. Deploy this release to Vercel. Check a known SKU, its supplier history and a file as Marketing. Restart the updated Sheets worker if in use. Rolling back to the earlier release requires restoring the matching database backup.

Marketing can use **Save a copy** to share a draft with attachments across devices. Local autosave only preserves form data. Launch consumes the selected shared copy. Email import extracts text locally. Review the text before sending it for AI extraction and attach proof files separately. Vercel's 4.5 MB request limit applies to the entire encoded payload. Use a proof link for combined files near or above 3 MB on Vercel.

## First import for Marketing

1. Upload a copy of **ARTFLOW-Master.xlsx** to your company Drive. Open it with Google Sheets and choose **File → Save as Google Sheets**. Keep the tab names and header row unchanged.
2. In PRODUCT_MASTER, paste the nine source columns as values into A2:I. Variant belongs in F between Sub Category and Segment. Leave it blank when unavailable. Keep column A as plain text. Check a code beginning with zero against the original Excel file. If Excel has already removed digits, recover them from the source before import.
3. The minimum fields are Itemcode and SKU Desc. A promotional product needs its own Itemcode. In I use Promo or Regular, or leave blank. J and K hold Company and Packaging Type. L accepts Active, Inactive or Discontinued. Blank status means Active. Leave M and N for timestamps.
4. SUPPLIER_MASTER can stay empty. To pre-register printers, enter names in column B only. The first sync supplies stable IDs and timestamps. Status can be Active or Inactive. The first workflow for each supplier and product links them automatically.
5. Test with a handful of approved sample rows before loading the portfolio. Formatting and dropdowns cover 1,000 rows. The sync reads beyond that range. Do not include totals or example rows.

Importing the master creates no approvals. Choose an existing product, a new code or Code pending. Pending products stay out of the Sheets export until Marketing assigns an official code in the Library or project. New artwork starts at V1 by default. Keep body and neck labels in the same submission. Use the external proof link for files over 5 MB. The current aggregate attachment limit is 8 MB. Check your host's request limits before uploading.

## Server setup

Use an empty staging database. This is a new store, not a migration of existing SQLite records. Back up any existing data first. Never put credentials in this workbook, in source control, in a browser variable or in chat.

1. Run the SQL in **supabase/migrations/202612200001_artflow.sql** followed by **supabase/migrations/202612210001_phase1.sql** once in a new PostgreSQL database using the Supabase SQL editor or psql. The private artflow schema should stay outside PostgREST. Use a restricted database login with schema usage, table select and insert, update on projects, preferences, products and suppliers, delete on workflow_drafts and identity sequence usage. Keep schema ownership separate.
2. Set **ARTFLOW_DATABASE_URL** in the server secret manager to the PostgreSQL URL with verified TLS. Use a pooler appropriate for the host. Set a private **MARKETING_PIN**, keep DEMO_MODE off, and run npm ci, npm run build and npm start with Node 24. npm run dev deliberately uses demo data. Without a database URL the existing local store is used. Do not rely on temporary serverless disk for persistent records.
3. Enable the Google Sheets API in an approved Google Cloud project. Share only the converted spreadsheet with the dedicated service account as Editor. Set **ARTFLOW_SHEET_ID** to the value between /d/ and /edit in its URL. Set **ARTFLOW_SHEETS_KEY_FILE** to a securely mounted service-account JSON file outside the repository and web root. Optionally set ARTFLOW_PRODUCT_GID and ARTFLOW_SUPPLIER_GID to the expected tab IDs to prevent writes to replacement tabs. Only the sync process needs the Sheets credentials and the database URL.
4. Run the following commands from the repository root in the configured environment. Use the preview first. Check the two counts before applying.

```sh
npm run master:sync
npm run master:sync -- --apply
npm run master:sync
```

The second preview should show zero imports, exports and metadata updates. Verify one SKU in Library and one new registration in Sheets. For automatic updates run **npm run master:watch** on a persistent worker. It applies immediately and then repeats five minutes after each run. Alternatively schedule the apply command at that interval. Monitor its logs. No job is scheduled by deployment alone.

## Reconciliation and limits

The first release synchronizes additions in both directions. It validates duplicate codes, supplier names, supplier IDs, headers and statuses before writing. A conflicting existing row stops the batch for review. Restore the matching values and retry. Do not change established codes or rename suppliers in Sheets. Deleting a row does not delete a database record. Existing rows are not automatically overwritten. Pause editing during the short apply window. If a request times out, preview again before retrying.

Projects are stored as JSONB with relational product and supplier links. A database trigger snapshots every project revision, including its decisions and version history. Files currently remain in the database. Google Drive asset archival, enterprise authentication, historic data migration and cross-supplier artwork distribution are separate work. Use a dedicated staging environment for the demo.

## Vercel after the first Supabase import

Do not rerun the base schema SQL if the artflow schema and products already exist. In Vercel, select the production environment and set these server variables before deploying the new commit.

- `ARTFLOW_DATABASE_URL` holds the PostgreSQL transaction pooler URI from Supabase Connect, with the password URL-encoded and TLS enabled. Keep the pooler's username, hostname, port and database name. The HTTPS project URL cannot be used here.
- `MARKETING_PIN` holds the private four-digit PIN. Leave optional roles and legacy Basic passwords unset unless needed.
- `SESSION_SECRET` holds a stable random secret of at least 32 characters shared by all instances. Generate it privately with a password manager.
- Set `DEMO_MODE` to `0`. A configured PostgreSQL URL takes precedence over demo flags.

Keep secrets out of VITE_ variables and client code. After deployment, sign in as Marketing and verify the Library total and a known Itemcode. A new deployment should retain the same records. The Sheets worker is separate from Vercel. The database remains the attachment store until Drive is connected.

### Database certificate verification

If Vercel reports DB_TLS, download the project's public CA certificate from Supabase Database settings under SSL Configuration. Open the certificate as text. In Vercel Production set `ARTFLOW_DATABASE_CA` to the PEM contents, including the BEGIN CERTIFICATE and END CERTIFICATE lines. Save and redeploy. Use the same setting on the Sheets worker if needed. The setting accepts multiline PEM or escaped newlines. Do not paste a private key, a filename or the database URI into this field.

Use the exact pooler hostname from Supabase Connect. DB_TLS_HOST indicates a hostname mismatch, DB_TLS_DATE a certificate validity problem and DB_CA_CONFIG an invalid CA value. Keep TLS verification enabled.

## Verify the dashboard and Daily Brief

Select the private `artflow` schema in Supabase or run `supabase/check-counts.sql` in SQL Editor. Leave the schema private. The master import supplies directory records. Workflows populate projects and history, with supplier links when both a product and supplier are present. If SQL shows products but the signed-in Marketing Library is empty, verify that the production pooler URL belongs to the same project and redeploy. Avoid rerunning the migration.

Home shows the product breakdown until a project exists. The portfolio health score is the percentage of open actions within deadline, rounded down. No open actions means no score. Closed and paused projects are excluded.

For Admin, set `ADMIN_PIN` and reuse the server-side `DEEPSEEK_API_KEY` used for workflow capture. The default model matches capture (`deepseek-chat`). Set `DEEPSEEK_BRIEF_MODEL` to override the model for both Daily Brief and workflow extraction. Capture sends the request text and Library hints when Marketing selects Extract details. For Daily Brief, only aggregate counts, date, overdue age and predefined department names and priorities are sent. The model selects a priority and suggests a question. A DeepSeek badge appears only for a valid response matching the current snapshot. Without a usable response, local rules provide the follow-up. No model call is made without outstanding actions.
