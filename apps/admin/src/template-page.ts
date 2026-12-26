// Trusted host projection after the scoped Test browse transaction commits.
// A view model is never itself an authorization for another read.
import {registerPages,resolvePage} from './plugin-pages.ts';

type Context={site:string;stage:string;person:string;plugin:string;pin:string};
type Page=Context & {operation:string;name:string;lines:{id:string;state:string;values:{form:string}}[]};
export function templatePage(current:Context,page:Page){
  const {site,person,plugin,pin,stage}=current;
  if(stage!=='test'||page.stage!==stage||site!==page.site||person!==page.person||
     plugin!==page.plugin||pin!==page.pin||page.operation!==plugin+'.browse'||
     !/^[0-9a-f]{64}$/.test(pin)||page.lines.length>30)return;
  const pageId=plugin+'.all',states=['new','handled','spam'];
  const catalogue=registerPages({site,stage,plugin,pin,table:'entry',list:['form','state'],states,
    publicOperations:[],operations:{browse:{do:'list',by:'read',of:'entry'}}},[{
      version:1,id:pageId,title:page.name,right:'read',read:'browse',
      blocks:[{kind:'table',size:30,columns:[{field:'form',label:'Form'}]}]}]);
  const access={site,stage,person,enabled:true,allowed:['browse'],grant:{...current,rights:['read']}};
  if(!resolvePage(catalogue,access,pageId))return;
  const lines=page.lines.map(({values,state},i)=>{
    if(!states.includes(state)||!/^[a-z][a-z0-9-]{0,60}$/.test(values.form))throw Error('Unavailable entry');
    return {id:String(i+1),state,values:{form:values.form}};
  });
  return {catalogue,access,pageId,lines,filter:''};
}
