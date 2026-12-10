// Portable review contract. Only visible anchor labels and revision metadata cross the boundary.
import {renderHTML} from './model.mjs';

export const reviewVersion='review-v1';
export const reviewFileLimit=2_000_000;
export const reviewPageLimit=120;
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const revisionPattern=/^sha256:[0-9a-f]{64}$/;
const idPattern=/^[a-z][a-z0-9-]{0,59}$/;
const isoTime=value=>typeof value==='string'&&value.length===24&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const text=(value,max,nonempty=false)=>typeof value==='string'&&value.length<=max&&!value.includes('\0')&&(!nonempty||!!value.trim());
const exact=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const matches=(value,pattern)=>typeof value==='string'&&pattern.test(value);
const uuid=value=>matches(value,uuidPattern);
const sha=value=>matches(value,revisionPattern);
const id=value=>matches(value,idPattern);
const unique=(values,key)=>new Set(values.map(key)).size===values.length;
const basisValid=({view,sourceRevision,sourceModifiedAt})=>['source','draft'].includes(view)&&sha(sourceRevision)&&
  (sourceModifiedAt===null||isoTime(sourceModifiedAt));
export const objectReviewLabel=o=>o.text?.split('\n',1)[0].trim().slice(0,80)||o.id;
export const reviewStatusVersion=thread=>thread.statusVersion??thread.statusUpdatedAt;

export function freezeReviewPage(model,basis){
  const {view,sourceRevision,sourceModifiedAt=null}=basis;
  const normalized={view,sourceRevision,sourceModifiedAt};
  if(!basisValid(normalized))throw new Error('无法确定导出页的源版本，请重新载入页面。');
  return {model:structuredClone(model),basis:normalized};
}
// review-v1 fingerprints the canonical model entity, not the viewer HTML.
export async function snapshotFingerprint(model){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(renderHTML(model)));
  return 'sha256:'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function reviewPage({model,basis:{view,sourceRevision,sourceModifiedAt=null}}){
  return {id:model.id,title:model.title,view,sourceRevision,sourceModifiedAt,fingerprint:await snapshotFingerprint(model),
    objects:model.objects.map(o=>({id:o.id,label:objectReviewLabel(o)}))};
}

const fields=['id','title','view','sourceRevision','sourceModifiedAt','fingerprint','objects'];
const validPage=page=>exact(page,fields)&&id(page.id)&&text(page.title,100)&&basisValid(page)&&sha(page.fingerprint)&&
  (page.view!=='source'||page.fingerprint===page.sourceRevision)&&Array.isArray(page.objects)&&page.objects.length<=300&&
  page.objects.every(o=>exact(o,['id','label'])&&id(o.id)&&text(o.label,80,true))&&unique(page.objects,o=>o.id);
const status=value=>['open','resolved'].includes(value);
const statusVersion=value=>uuid(value)||isoTime(value);
const messageFields=['id','body','createdAt'];
const validMessage=m=>exact(m,messageFields)&&uuid(m.id)&&text(m.body,2000,true)&&isoTime(m.createdAt);
const validSeed=seed=>exact(seed,['pageId','id','objectId','objectLabel','status','statusVersion','messages'])&&
  id(seed.pageId)&&uuid(seed.id)&&(seed.objectId===null?seed.objectLabel===null:id(seed.objectId)&&text(seed.objectLabel,80,true))&&
  status(seed.status)&&statusVersion(seed.statusVersion)&&Array.isArray(seed.messages)&&seed.messages.length>0&&
  seed.messages.every(validMessage)&&unique(seed.messages,m=>m.id);

function validOperation(op,pages){
  const page=pages.get(op?.pageId);
  if(!page||!uuid(op?.id)||!uuid(op?.threadId)||!isoTime(op?.createdAt))return false;
  const common=['op','id','pageId','threadId','createdAt'];
  if(op.op==='add')return exact(op,[...common,'body','objectId'])&&op.threadId===op.id&&text(op.body,2000,true)&&
    (op.objectId===null||page.objects.some(o=>o.id===op.objectId));
  if(op.op==='reply')return exact(op,[...common,'body'])&&text(op.body,2000,true);
  return op.op==='status'&&exact(op,[...common,'expected','status'])&&statusVersion(op.expected)&&status(op.status);
}

export function validateReview(packet){
  if(!exact(packet,['version','workspaceId','pages','seeds','operations'])||packet.version!==reviewVersion||
    !uuid(packet.workspaceId)||!Array.isArray(packet.pages)||!packet.pages.length||packet.pages.length>reviewPageLimit||
    !packet.pages.every(validPage)||!unique(packet.pages,p=>p.id)||!Array.isArray(packet.seeds)||!Array.isArray(packet.operations)){
    throw new Error('审阅反馈版本或页映射无效。');
  }
  const pages=new Map(packet.pages.map(page=>[page.id,page]));
  if(!packet.seeds.every(seed=>validSeed(seed)&&pages.has(seed.pageId))||!unique(packet.seeds,s=>s.id)||
    !packet.operations.every(op=>validOperation(op,pages))||!unique(packet.operations,op=>op.id)){
    throw new Error('审阅批注数据无效。');
  }
  return packet;
}

export const reviewBlockStart='<script type="application/json" id="studio-review-v1">';
export function reviewJSON(packet){
  const json=JSON.stringify(validateReview(packet)).replace(/</g,'\\u003c');
  if(new TextEncoder().encode(json).length>reviewFileLimit)throw new Error('审阅反馈超过 2 MB；请缩小导出范围或减少携带批注。');
  return json;
}
export function parseReviewFile(input){
  const source=input.trimStart();
  let json=source;
  if(source[0]==='<'){
    const start=source.indexOf(reviewBlockStart);
    const end=source.indexOf('</script>',start+reviewBlockStart.length);
    if(start<0||end<0||source.indexOf(reviewBlockStart,start+reviewBlockStart.length)>=0)throw new Error('HTML 不含唯一的 Studio 审阅反馈数据块。');
    json=source.slice(start+reviewBlockStart.length,end).trim();
  }
  if(new TextEncoder().encode(json).length>reviewFileLimit)throw new Error('审阅反馈超过 2 MB。');
  let packet;
  try{packet=JSON.parse(json);}catch{throw new Error('审阅反馈不是有效 JSON。');}
  return validateReview(packet);
}
