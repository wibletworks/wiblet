// Synthetic fixed-record project for the allocated PostgreSQL rehearsal only.
import type {SiteDesign} from '../src/releases/drawing.ts';
const text=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export default {
  contract:{id:'private-test-seo',fields:{title:{type:'text'},address:{type:'text'},summary:{type:'text'},choice:{type:'text'}}},
  pages:records=>records.home?[{path:'/',label:'Home'},{path:'/visit',label:'Visit'}]:[],
  render(path,records){
    const home=records.home;
    if(!home||!['/','/visit'].includes(path))return null;
    if(home.address!=='/'||typeof home.title!=='string')throw Error('Wrong fixed record');
    const title=path==='/'?text(home.title):'Visit';
    const description=path==='/visit'?'Plan your visit':home.choice==='inherit'?'Current exhibition':
      home.choice==='omit'?null:home.choice==='override'&&typeof home.summary==='string'?text(home.summary):undefined;
    if(description===undefined)throw Error('Invalid metadata mode');
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+title+'</title>'+
      (description===null?'':'<meta name="description" content="'+description+'">')+
      '<meta name="robots" content="noindex"></head><body><main><h1>'+title+'</h1>'+
      (path==='/'?'<a href="/visit">Visit</a>':'<a href="/">Home</a>')+'</main></body></html>';
  },
  missing:()=>'<html lang="en"><title>Missing</title><h1>Missing</h1></html>',
} satisfies SiteDesign;
