// Control for runtime schemas: transport and access only, no generated UI.
import {buildConfig,getPayload} from 'payload'
import {sqliteAdapter} from '@payloadcms/db-sqlite'
import {randomUUID} from 'node:crypto'
import {mkdtempSync} from 'node:fs'
import assert from 'node:assert/strict'
const dir=mkdtempSync('./trial-schema-')
const read=({req})=>req.user?.role==='admin'||{visible:{equals:true}}
const model={slug:'models',access:{create:({req})=>req.user?.role==='admin'},fields:[{name:'definition',type:'json',required:true}]}
const record={slug:'entries',access:{read},fields:[{name:'model',type:'relationship',relationTo:'models'},{name:'visible',type:'checkbox'},{name:'values',type:'json'}]}
const db=sqliteAdapter({client:{url:'file:'+dir+'/trial.db'}})
const cms=await getPayload({config:buildConfig({secret:randomUUID(),db,telemetry:false,typescript:{autoGenerate:false},collections:[model,record]})})
const user={id:123,collection:'users',role:'admin'}
const create=(collection,data)=>cms.create({collection,user,overrideAccess:false,depth:0,data})
const artist=await create('models',{definition:{name:'Artist',fields:{name:'text'}}})
const exhibition=await create('models',{definition:{name:'Exhibition',fields:{artist:{ref:artist.id},credit:{owner:'credit@1',type:'text'}}}})
const alex=await create('entries',{model:artist.id,visible:false,values:{name:'Alex'}})
for(const title of ['Tides','Banks'])await create('entries',{model:exhibition.id,visible:true,values:{title,artist:alex.id,credit:'Test'}})
const results=await cms.find({collection:'entries',overrideAccess:false,depth:2})
assert.equal(results.totalDocs,2);assert(results.docs.every(d=>d.values.artist===alex.id));console.log('PASS two runtime records, hidden artist absent as a row; nested raw relationship id still visible')
const invalid=await create('entries',{model:exhibition.id,visible:false,values:{artist:'missing',credit:42}})
assert.equal(invalid.values.credit,42);console.log('Observed: JSON accepted missing target and wrong field type. No native validation of logical schema.')
assert(!cms.collections.Artist);console.log('Physical collections:',Object.keys(cms.collections).join(', '));await cms.destroy();process.exit(0)
