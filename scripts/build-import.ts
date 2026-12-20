import {readFileSync,writeFileSync} from 'node:fs'
import {headers} from '../server/master.ts'
const migration=readFileSync('supabase/migrations/202612200001_artflow.sql','utf8')
if(!/commit;\s*$/i.test(migration))throw Error('Check migration transaction')
const schema=migration.replace(/commit;\s*$/i,'')
writeFileSync(process.argv[2]||'ARTFLOW-Setup.html',readFileSync('scripts/first-import.html','utf8').replace('__SCHEMA__',()=>JSON.stringify(schema)).replace('__HEADERS__',()=>JSON.stringify(headers[0])))
