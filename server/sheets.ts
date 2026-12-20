import { GoogleAuth } from 'google-auth-library'
import { database } from './postgres.ts'
import { syncMaster, tabs, type Change } from './master.ts'

async function sync() {
  const {
    ARTFLOW_DATABASE_URL: url,
    ARTFLOW_SHEET_ID: id,
    ARTFLOW_SHEETS_KEY_FILE: keyFile,
  } = process.env
  if (!url || !id || !keyFile || !/^[-\w]+$/.test(id))
    throw Error(
      'Set ARTFLOW_DATABASE_URL, ARTFLOW_SHEET_ID and ARTFLOW_SHEETS_KEY_FILE',
    )
  const auth = new GoogleAuth({
    keyFile,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  })
  const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + id
  const db = database(url)
  const apply = process.argv.includes('--apply')
  try {
    await db.transaction(async (q) => {
      await q('select pg_advisory_xact_lock(7143291)')
      const meta = await auth.request<{
        sheets: { properties: { sheetId: number; title: string } }[]
      }>({ url: base + '?fields=sheets.properties(sheetId,title)' })
      const ids = tabs.map(
        (t) =>
          meta.data.sheets.find((s) => s.properties.title === t)?.properties
            .sheetId,
      )
      if (ids.includes(undefined)) throw Error('Missing master tabs')
      const expected = [
        process.env.ARTFLOW_PRODUCT_GID,
        process.env.ARTFLOW_SUPPLIER_GID,
      ]
      for (const [index, gid] of expected.entries()) {
        if (gid !== undefined && gid !== String(ids[index]))
          throw Error('Unexpected tab ID for ' + tabs[index])
      }
      const read = async () =>
        (
          await auth.request<{ valueRanges: { values: string[][] }[] }>({
            url:
              base +
              '/values:batchGet?ranges=PRODUCT_MASTER!A:N&ranges=SUPPLIER_MASTER!A:E',
          })
        ).data.valueRanges.map((r) => r.values)
      const rows = await read()
      async function write(changes: Change[]) {
        if (JSON.stringify(rows) !== JSON.stringify(await read()))
          throw Error('Sheet changed during sync. Retry.')
        const requests = changes.map((c) => {
          const sheetId = ids[c.tab]
          const data = {
            fields: 'userEnteredValue',
            rows: [
              {
                values: c.values.map((stringValue) => ({
                  userEnteredValue: { stringValue },
                })),
              },
            ],
          }
          return c.row === undefined
            ? { appendCells: { sheetId, ...data } }
            : {
                updateCells: {
                  start: { sheetId, rowIndex: c.row, columnIndex: c.column },
                  ...data,
                },
              }
        })
        await auth.request({
          url: base + ':batchUpdate',
          method: 'POST',
          retry: false,
          data: { requests },
        })
      }
      const result = await syncMaster(q, rows, apply ? write : undefined)
      console.log(apply ? 'Applied' : 'Preview only', result)
    })
  } finally {
    await db.close()
  }
}
const watch = process.argv.includes('--watch')
async function run() {
  try {
    await sync()
  } catch (e: any) {
    console.error(
      e.response
        ? 'Google Sheets request failed (' + e.response.status + ')'
        : e.message,
    )
    if (!watch) process.exitCode = 1
  }
  if (watch) setTimeout(run, 300000)
}
void run()
