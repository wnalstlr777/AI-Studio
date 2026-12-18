import {Studio} from './studio.js';
import {Brain} from './engine.js';
export function fixture() {
  const now=new Date('2026-05-10T01:00:00Z');
  const feeds={HOUSE:{version:1,updatedAt:now.toISOString(),sources:Object.fromEntries(
    ['lh','applyhome','random','molit'].map(k=>[k,{status:'ready'}])),
    notices:[{id:'test',name:'서울 청약',area:'서울',start:'2026-05-09',end:'2026-05-11',units:[{price:300000000}]}]},
    GAME:{schemaVersion:1,game:'wow-forever',region:'kr',faction:'horde',houseId:113,feeBps:500,status:'ready',observedAt:now.toISOString(),picks:[]}};
  const db=new Brain({file:':memory:',clock:()=>now,load:async c=>feeds[c]});
  const adapters={projects:['AI-Studio'],read:async url=>{
    if (url.includes('/actions/runs?')) return {workflow_runs:[{id:20,name:'배포 검사',status:'completed',conclusion:'failure',workflow_id:1}]};
    if (url.endsWith('/jobs')) return {jobs:[{name:'배포',conclusion:'failure',steps:[{name:'검증',conclusion:'failure'}]}]};
    return {tag_name:'v1',name:'신규 공개',published_at:now.toISOString()};
  },check:async()=>({code:200,ms:200})};
  const studio=new Studio(db,adapters);
  return {now,feeds,db,studio,adapters};
}
