import {canonical,sha256} from '../../../../internal/publishing/delivery.ts';
import {mappedField,type TestRelease} from './test-release.ts';
import type {SeoApproval} from './installed-seo.ts';

type Mapping=NonNullable<SeoApproval['mapping']>;
type Rule=Mapping & {addressColumn:string};
type Project=Omit<TestRelease,'mappings'> & {
  // Supplied by the reviewed renderer contract, never the draft or a client.
  design:string;rules:readonly Rule[];
  currentSchema(v:Parameters<TestRelease['mappings']>[0],design:string,rule:Readonly<Rule>):Promise<boolean>;
};

// Narrow profile for dedicated metadata fields on fixed project records.
// A route move, ambiguous owner, shared field or changed renderer needs a new review.
export function testProject(input:Project):TestRelease {
  const {site,installation,folder,access,design,currentSchema}=input;
  const rules=structuredClone(input.rules);
  if(!/^[a-f0-9]{64}$/.test(design)||!rules.length||rules.length>2000)throw Error('Invalid SEO project');
  for(const r of rules){
    if(!mappedField(rules,r)||!/^[-A-Za-z0-9_.:]{1,128}$/.test(r.addressColumn)||
       [r.column,r.modeColumn].includes(r.addressColumn)||
       rules.some(other=>other!==r && (
         other.route===r.route && (other.draft!==r.draft||other.path!==r.path) ||
         other.draft===r.draft && (other.route!==r.route||other.addressColumn!==r.addressColumn||
           [other.column,other.modeColumn].some(k=>[r.column,r.modeColumn].includes(k))))))
      throw Error('Ambiguous metadata owner');
    Object.freeze(r);
  }
  return {site,installation,folder,access,async mappings(v,proof){
    if(proof.site!==site||proof.installation!==installation)return [];
    const raw=await v(`SELECT json_build_array(b.manifest,t.body) FROM releases.activations x
      JOIN releases.candidates c ON c.site=x.site AND c.id=x.candidate AND c.destination=x.destination AND c.bundle=x.bundle
      JOIN releases.bundles b ON b.hash=x.bundle
      JOIN releases.contents t ON t.hash=c.content
      WHERE x.site=$1 AND x.destination='test' AND x.release=$2 AND x.bundle=$3
        AND c.id=$4 AND c.digest=$5 AND octet_length(t.body)<=4194304`,
      [site,proof.release,proof.bundle,proof.candidate,proof.digest]);
    if(!raw)return [];
    const [encoded,text]=JSON.parse(raw);
    if(typeof encoded!=='string'||typeof text!=='string'||sha256(encoded)!==proof.bundle)return [];
    const manifest=JSON.parse(encoded);
    if(manifest.design!==design||manifest.content!==sha256(text)||canonical(manifest)!==encoded)return [];
    const {records}=JSON.parse(text);
    const found:Mapping[]=[];
    for(const rule of rules){
      const {addressColumn,...m}=rule;
      const body=records&&Object.hasOwn(records,m.draft)&&records[m.draft];
      if(!body||![addressColumn,m.column,m.modeColumn].every(k=>Object.hasOwn(body,k))||
        body[addressColumn]!==m.path||manifest.pages.filter((p:{path:string})=>p.path===m.path).length!==1)continue;
      if(await currentSchema(v,design,rule)===true)found.push(m);
    }
    return found;
  }};
}
