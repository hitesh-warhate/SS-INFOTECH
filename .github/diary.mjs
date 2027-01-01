import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const env = process.env
assert.equal(env.GITHUB_REPOSITORY, 'hitesh-warhate/SS-INFOTECH')
assert.equal(env.GITHUB_REPOSITORY_ID, '1519468683')
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer: 32000000})
const groups = new Map()
// One traversal deduplicates SHAs shared by multiple branches.
const history = git('log','--remotes=origin','--reverse','--format=%H%x09%at%x09%ae%x09%P')
for (const line of history.trim().split('\n')) {
  const [sha, seconds, email, parents] = line.split('\t')
  const author = createHash('sha256').update(email.toLowerCase()).digest('hex')
  if (author !== 'f1f306c0cefd34bbb41bb4c86f511ba656b18c0f5230dd04209c5c32988f347e' &&
      !/^(?:178921059\+)?hitesh-warhate@users\.noreply\.github\.com$/i.test(email)) continue
  const date = new Date(seconds*1000 + 19800000).toISOString().slice(0,10)
  if (date < '2027-01-01') continue
  const day = groups.get(date) ?? {work:new Set(), tests:new Set(), commits:0, merges:0}
  groups.set(date,day)
  if (parents?.includes(' ')) { day.merges++; continue }
  day.commits++
  const paths = git('diff-tree','--root','--no-commit-id','--name-only','-r',sha).trim().split('\n')
  for (const path of paths) {
    const areas = [
      [/diary/i,'internship diary automation'], [/pdf/i,'PDF layout and export'],
      [/project-points/,'project bullet points'], [/auth/,'authentication'],
      [/api.*resume/,'the resume API'], [/resume.*studio/i,'the resume editor'],
      [/resume/,'resume management'], [/\.css$/,'page styling'], [/package.*json/,'dependencies'],
      [/next.config/,'Next.js configuration'], [/jobs?/,'job listings'], [/application/,'applications'],
      [/recruiter/,'recruiter tools'], [/admin/,'admin tools'], [/assessment/,'assessments'],
      [/\.md$/,'documentation'], [/api\//,'API routes'], [/db\//,'database logic'],
      [/\.tsx$/,'the user interface']
    ]
    const topic = areas.find(([pattern])=>pattern.test(path))?.[1] ?? 'project files'
    const isTest = /\.(spec|test)\.|__tests__/.test(path)
    ;(isTest ? day.tests : day.work).add(topic)
  }
}
const list = set => new Intl.ListFormat('en').format([...set])
const rows = [...groups].sort().map(([date,d])=>[date,
  d.work.size ? 'I updated '+list(d.work)+'.' : d.tests.size ? 'I worked on test coverage.' : 'I merged project changes.',
  d.tests.size ? 'I updated tests for '+list(d.tests)+'.' : '',d.commits,d.merges])
if (env.PREVIEW === '1') {
  console.log(rows)
  process.exit(0)
}
assert.ok(env.SHEETS_TOKEN)
const query = "name = 'SS-INFOTECH Internship Diary' and trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'"
const lookup = await fetch('https://www.googleapis.com/drive/v3/files?q='+encodeURIComponent(query), {
  headers:{Authorization:'Bearer '+env.SHEETS_TOKEN}, signal:AbortSignal.timeout(30000)
})
if (!lookup.ok) throw Error('Drive lookup failed: '+lookup.status)
const {files} = await lookup.json()
assert.equal(files.length,1,'Expected exactly one diary')
const endpoint = 'https://sheets.googleapis.com/v4/spreadsheets/'+files[0].id+'/values'
async function api(path, body) {
  const response = await fetch(endpoint+path,{
    method: body ? 'POST':'GET',
    headers:{Authorization:'Bearer '+env.SHEETS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(30000)
  })
  if (!response.ok) throw Error('Sheets API returned '+response.status)
  return response.json()
}
const read = async () => (await api("/'Daily%20diary'!A:E?valueRenderOption=UNFORMATTED_VALUE")).values
const existing = await read()
assert.deepEqual(existing[0],['Date (IST)','What I worked on','Tests I added','Commits','Merges'])
const data = []
let next = existing.length+1
for (const row of rows) {
  const matches = existing.map(([value],i)=>value===row[0]?i:-1).filter(i=>i>=0)
  assert.ok(matches.length < 2,'Duplicate diary date')
  const old = existing[matches[0]]
  if (old && old[3]===row[3] && old[4]===row[4]) continue
  if (old) {
    // Never reduce recorded totals when a feature branch disappears.
    if (old[3]>row[3] || old[4]>row[4]) continue
    if (old[3]===row[3]) [row[1],row[2]] = old.slice(1,3)
  }
  const n = old ? matches[0]+1 : next++
  data.push({range:"'Daily diary'!A"+n+":E"+n,values:[row]})
}
if (data.length) {
  await api(':batchUpdate',{valueInputOption:'RAW',data})
  const saved = await read()
  for (const {values:[row]} of data) assert.ok(saved.some(r=>row.every((v,i)=>v===r[i])))
}
console.log('Verified diary updates:',data.length)
