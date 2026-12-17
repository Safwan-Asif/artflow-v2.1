# Artflow Home V1

[Original product brief](Home-V1.txt)

The uploaded brief is the source for future Home work. The checkout at c3b0875 contained only the AI Studio README. This standalone implementation has no connection to an earlier deployment, Google Sheets, or any live QFI system. The other routes expose the project list, Home metrics and recorded SKU references. The original modules and historical records were unavailable.

## Run and verify

Use Node 24 and npm. In the repository root, run `npm ci`, then `npm run dev`. In the cloud workspace, use `npm ci --cache /tmp/artnpm` if the default npm cache is read-only. The server listens on port 3000 by default. Set HOST and PORT to override the binding.

**Demo mode** starts as Admin in an isolated in-memory SQLite database. Use the Demo mode control to switch to Marketing. The data resets when this process stops. Use `npm run dev -- --empty` for an empty sandbox. Never enter operational records or sensitive files into the sandbox.

- `npm test` runs the domain and analytics tests.
- `npm run build` checks types and produces the Vite client in dist.
- With the default demo server running and the build available, run `npm run test:browser` for workflow and permission checks. It uses Chromium at /usr/bin/chromium and a separate temporary SQLite store on port 5289.
- `npm run test:visual` checks responsive widths, the drawer and full details. It writes screenshots to /tmp/art-*.png.

## Persistent local use

After building, run `npm start` with at least one of ADMIN_PASSWORD or MARKETING_PASSWORD provided securely in the process environment. Use the corresponding HTTP Basic username admin or marketing. ADMIN_NAME and MARKETING_NAME override display names. This local server requires authentication for project and file access. It ignores the demo role header and checks Marketing permission before any write.

Use an isolated, access-controlled storage location. ARTFLOW_DB defaults to data/artflow.sqlite. Back up this database together with any SQLite journal files before changing storage. No migration from earlier Artflow releases has been implemented. Keep the server on loopback. An organizational rollout requires approved identity, secure transport, storage, attachment handling and integration review.

Place the unaltered official logo at public/qfi.png and rebuild to use it in the startup reveal and header. In its absence the app uses plain text. Product thumbnails come from the submitted image. PDF proofs link to the file. Original attachments stay outside the initial project response.

## Code and business rules

- src/domain.ts defines umbrella projects, ordered deliverables, proof versions, review gates, correction assignments and audit events. Each command checks the previous log length to prevent stale writes. Events keep actual and recorded times, operator, deliverable and proof version. A reviewer is distinct from the operator entering a decision.
- server/index.ts implements the Express API and SQLite transactions. Projects are stored as JSON by ID. Files and JPEG thumbnails are separate blobs. server/examples.ts is imported only by the development sandbox.
- src/metrics.ts deduplicates projects by ID. Workload counts outstanding actions, including simultaneous gates. New deliverables and ready-to-close projects belong to Marketing. A rejection cancels remaining reviews on that proof and assigns the requested correction. A new proof starts a fresh set of gates. Rework precedes review, then fully approved work moves to sign-off. Final communication and closure are recorded separately from approval. Outlook remains manual.
- Overdue means the action deadline precedes the snapshot time. Within-deadline counts exclude overdue actions. Review or correction deadlines are supplied manually. Marketing uses the project deadline. Waiting sums elapsed hours on currently open assignments, including overlapping reviews. Paused parents are excluded. This model has no historical pause intervals or business-hours calendar.
- Turnaround is elapsed calendar time from Procurement receipt through closure, grouped by Qatar closure date. Missing, reversed and future closure dates are excluded. Previous periods use an equal calendar-day offset with the same elapsed cutoff. Ageing uses registration as project start and shows current open projects regardless of reporting period. Historical curves break at missing observations.
- src/main.tsx handles the shell, role-based appearance, briefing, command search, URL state and minute refresh. src/Charts.tsx renders the Sankey, trend and workload. src/Board.tsx, src/Inspector.tsx and src/Forms.tsx provide project interaction. Shared UI and themes live in src/ui.tsx and src/style.css.

Before connecting existing systems, reconcile their stage rules, SLAs, role mappings and timestamp semantics with the above assumptions. Do not import demonstration records into a live store.

## Emerald reference styling

The latest visual reference supersedes the original brief for layout and color. The default Admin demo on a wide desktop opens with the most recently registered in-review project selected. Operational records are never selected automatically. At 1260 pixels and above the inspector is docked and scrolls independently. Below that width it opens as a modal. Use the arrow beside the subtitle for the briefing, Settings for refresh and demo role switching, and Filter for board search, stage and sort. The 30-day chart uses five six-day buckets. The Sankey highlights the owner with the highest value for the current metric.

The shared layout lives in src/style.css. The reference palette, botanical sidebar, chart treatments, card layouts and responsive changes live in src/emerald.css and src/Botanical.tsx. The corporate identity uses bilingual text until the original public/qfi.png is available. The illustrated artwork slots are presentation-only fallbacks in src/ui.tsx. A PNG, JPEG or WebP uploaded on a proof replaces the fallback with the artwork and its thumbnail. No placeholder is written to the database.

With the default development server running, use `npm run test:emerald` for screenshot and geometry checks, including the 1586 × 992 reference size. This supplements the workflow and visual suites above.

### Sankey rendering

The dark theme uses layered emerald surfaces and lime selections. src/SilkRibbon.tsx draws each category-to-owner connection as a translucent band with curved filaments, rim lighting and a highlight on hover or keyboard focus. The SVG hit area follows the band. The chart uses the same unit width across links, with a shared taper on each side to fit the labels. Filtering and the underlying counts are independent of these drawing parameters. Reduced-motion preferences disable the reveal and moving highlights.

Use solid fills for interface surfaces, controls, placeholders and decorative artwork. The only gradients specified in Home V1 are the Sankey ribbons and the area under the turnaround curve.
