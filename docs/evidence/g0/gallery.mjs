// Disposable synthetic G0 test, not production release code.
import {buildConfig,getPayload} from 'payload'
import {sqliteAdapter} from '@payloadcms/db-sqlite'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,renameSync,cpSync} from 'node:fs'
import {join} from 'node:path'
const dir=mkdtempSync('./trial-'), db=sqliteAdapter({client:{url:'file:'+join(dir,'gallery.db')}})
const text=name=>({name,type:'text',required:true})
const config=buildConfig({secret:randomUUID(),db,telemetry:false,typescript:{autoGenerate:false},collections:[
 {slug:'artists',versions:{drafts:true},fields:[text('name')]},
 {slug:'shows',versions:{drafts:true},fields:[text('title'),text('opening'),{name:'artist',type:'relationship',relationTo:'artists'}],access:{read:({req})=>!!req.user}}
]})
const cms=await getPayload({config})
const create=(collection,data)=>cms.create({collection,data:{...data,_status:'published'},depth:0})
const artist=await create('artists',{name:'Alex Lee'})
const shows=await Promise.all(['Tides','Banks'].map(title=>create('shows',{title,opening:'14 May',artist:artist.id})))
const id=shows[0].id
const get=(draft,depth=0)=>cms.findByID({collection:'shows',id,draft,depth})
await assert.rejects(cms.find({collection:'shows',overrideAccess:false}),{status:403})
assert.equal((await cms.find({collection:'shows'})).totalDocs,2)
console.log('PASS anonymous denied with access enforcement; privileged Local API default sees both')
const records=await Promise.all(shows.map(s=>cms.findByID({collection:'shows',id:s.id,depth:1})))
const live=records.map(s=>({id:s.id,title:s.title,opening:s.opening,artist:s.artist.name}))
const edit=(collection,id,data,draft=true)=>cms.update({collection,id,data:{...data,_status:draft?'draft':'published'},draft,depth:0})
await edit('shows',id,{title:'Tides / New edition'})
const before=await get(true);assert.notEqual(before.title,(await get(false)).title)
const versions=await cms.findVersions({collection:'shows',where:{parent:{equals:id}},depth:0})
const pinned=versions.docs.find(v=>v.version.title===before.title)
assert(pinned)
await edit('artists',artist.id,{name:'Alex Lee / Studio'},false)
const old=await cms.findVersionByID({collection:'shows',id:pinned.id,depth:1})
console.log('Historical show relationship after artist changed:',old.version.artist?.name, 'original:',live[0].artist)
await edit('shows',id,{opening:'16 May'},false)
const after=await get(true), published=await get(false)
console.log('After plain date-only publish: published=',published.title,published.opening,'latest draft=',after.title,after.opening)
assert.equal((await cms.findVersionByID({collection:'shows',id:pinned.id,depth:0})).version.title,before.title)
assert.equal(old.version.artist.name,'Alex Lee / Studio')
assert.equal(published.title,'Tides / New edition')
const resolved=await get(false,1)
assert.notDeepEqual([resolved.title,resolved.artist.name],['Tides','Alex Lee'])
const second=shows[1].id
await edit('shows',second,{title:'Banks / Unfinished'})
await edit('shows',second,{title:'Banks',artist:artist.id,opening:'16 May'},false)
const peek=draft=>cms.findByID({collection:'shows',id:second,draft,depth:1})
const explicit=await peek(false),newest=await peek(true)
console.log('Full payload writes:',explicit.title,explicit.opening,explicit.artist.name,'latest draft:',newest.title)
assert.equal(explicit.title,'Banks')
assert.equal(explicit.opening,'16 May')
const prior=await cms.findVersions({collection:'shows',where:{parent:{equals:second}},depth:0})
assert(prior.docs.some(v=>v.version.title==='Banks / Unfinished'))
assert.equal(newest.title,'Banks')
// Positive control: never ask Payload to publish a partial hotfix.
// Snapshot while both relationships still point to a known artist revision.
const other=await create('artists',{name:'Sam Ray'})
const show=await create('shows',{title:'Lines',opening:'14 May',artist:other.id})
const capture=await cms.findByID({collection:'shows',id:show.id,depth:1,draft:false})
const snapshot=JSON.stringify({title:capture.title,artist:capture.artist.name,opening:capture.opening})
await edit('shows',show.id,{title:'Lines / not approved'})
await edit('artists',other.id,{name:'Sam Ray / revised'},false)
const correction={...JSON.parse(snapshot),opening:'16 May'}
const template=d=>`<article><h1>${d.title}</h1><p>${d.artist}</p><time>${d.opening}</time></article>`
const reviewed=template(correction)
const file=join(dir,'release.json');writeFileSync(file,JSON.stringify(correction))
const draftNow=()=>cms.findByID({collection:'shows',id:show.id,depth:0,draft:true})
assert.equal((await draftNow()).title,'Lines / not approved')
await edit('shows',show.id,{opening:correction.opening})
assert.equal((await draftNow()).title,'Lines / not approved');assert.equal((await draftNow()).opening,'16 May')
await cms.destroy()
assert.equal(template(JSON.parse(readFileSync(file))),reviewed)
assert.equal(reviewed,'<article><h1>Lines</h1><p>Sam Ray</p><time>16 May</time></article>')
console.log('PASS Payload-derived frozen projection, later private title retained with corrected date; public markup pinned after shutdown')
// An explicit release boundary. Only synthetic text; no browser input.
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const render=rows=>rows.map(x=>`<article><h1>${x.title}</h1><p>${x.artist}</p><time>${x.opening}</time></article>`).join('')
const path=join(dir,'current.json'),load=()=>JSON.parse(readFileSync(path))
const pkg={theme:'paper@1',field:'credit@1',requires:['format@1']}
const freeze=(rows,base,author)=>JSON.stringify({rows,base,author,target:'test',renderer:hash(render.toString()),pkg})
const write=(p,obj)=>writeFileSync(p,JSON.stringify(obj))
const approval=(s,reviewer)=>{assert.notEqual(JSON.parse(s).author,reviewer);return {id:hash(s),reviewer}}
function activate(s,a,stop=false){const m=JSON.parse(s);assert.equal(hash(s),a.id);assert.equal(m.base,hash(load()));assert.equal(m.renderer,hash(render.toString()));write(path+'.next',m);if(!stop)renameSync(path+'.next',path)}
write(path,{rows:live});const base=hash(load());const design=structuredClone(live);design[0].title=before.title;const candidate=freeze(design,base,'A');const ok=approval(candidate,'B');assert.throws(()=>approval(candidate,'A'))
const fix=structuredClone(live);fix[0].opening='16 May';const only=freeze(fix,base,'C');const signed=approval(only,'B');const preview=render(JSON.parse(only).rows)
assert.throws(()=>activate(only.replace('credit@1','credit@2'),signed));activate(only,signed,true);assert.deepEqual(load().rows,live);activate(only,signed);assert.equal(render(load().rows),preview);assert.deepEqual(load().rows[1],live[1]);assert.throws(()=>activate(candidate,ok))
function reconcile(base,corrected,draft){if(draft!==base && draft!==corrected)throw Error('manual resolution');return corrected}
assert.throws(()=>reconcile('14 May','16 May','18 May'));design[0].opening=reconcile(live[0].opening,fix[0].opening,design[0].opening);const next=freeze(design,hash(load()),'A');activate(next,approval(next,'B'));assert.equal(load().rows[0].opening,'16 May');assert.equal(load().rows[0].title,before.title)
console.log('PASS separate snapshot model: preview equals activated HTML after CMS stops, independent approval, changed dependency rejected, interrupted switch, sibling isolation, stale base, divergent date blocked, correction retained')
const dest=mkdtempSync('./restore-');cpSync(path,join(dest,'current.json'));const restore=installed=>{const m=JSON.parse(readFileSync(join(dest,'current.json')));for(const dep of [m.pkg.theme,m.pkg.field,...m.pkg.requires])assert(installed.includes(dep));return render(m.rows)}
assert.throws(()=>restore(['paper@1','credit@1']));assert.equal(restore(['paper@1','credit@1','format@1']),render(load().rows));console.log('PASS same-machine manifest dependency simulation only');process.exit(0)
