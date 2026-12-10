// The identity is portable workspace data, not a path hash or part of the template.
import {randomUUID} from 'node:crypto';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileState,publish} from './storage.mjs';
import {annotationStore,lockAnnotations} from './annotations.mjs';
import {httpError,openWorkspace,revision} from './workspace.mjs';
import {reviewJSON,reviewStatusVersion,uuidPattern} from '../workbench/review.mjs';

export async function reviewIdentity(root,create=false){
  const path=join(root,'.studio-review.json');
  async function read(){
    const file=await fileState(path);
    if(!file)return null;
    const value=JSON.parse(file.text);
    if(value?.version!==1||typeof value.id!=='string'||!uuidPattern.test(value.id))throw new Error('工作区审阅身份配置不受支持。');
    return value.id;
  }
  const current=await read();
  if(current||!create)return current;
  const id=randomUUID();
  try{await publish(path,JSON.stringify({version:1,id})+'\n',{immutable:true});}
  catch(e){
    // Concurrent first exports may both attempt the immutable publication.
    const winner=await read();
    if(winner)return winner;
    throw e;
  }
  return id;
}

const pagePattern=/^(?:\.archive-)?([a-z][a-z0-9-]{0,59})\.json$/;

export async function reviewArchive(ws,id){
  const dir=await ws.runtime('reviews');
  if(id!==undefined){
    const document=ws.pages.has(id)?null:await annotationStore(dir,id).read();
    if(!document)throw httpError(404,'找不到归档批注。');
    return {id,...document};
  }
  const files=await readdir(dir,{withFileTypes:true});
  return [...new Set(files.flatMap(file=>{
    const match=file.isFile()&&pagePattern.exec(file.name);
    return match&&!ws.pages.has(match[1])?[match[1]]:[];
  }))].sort();
}

function merge(document,page,operations,source){
  const threads=new Map(document.threads.map(thread=>[thread.id,thread]));
  const objects=new Map(page.objects.map(object=>[object.id,object.label]));
  const currentObjects=new Set(source?.model.objects.map(object=>object.id));
  const known=new Map();
  for(const thread of threads.values()){
    for(const message of thread.messages)known.set(message.id,{thread,message});
    for(const statusId of thread.statusHistory??[])known.set(statusId,{thread});
  }
  return operations.map(op=>{
    let thread=threads.get(op.threadId);
    const seed=known.get(op.id);
    const target=op.op==='add'?op.objectId:thread?.anchor.objectId??null;
    const missingObject=!!source&&target!==null&&!currentObjects.has(target);
    let result='apply';
    if(seed||op.op==='add'&&thread){
      const isMatch=seed?.thread===thread&&(op.op==='status'?!seed?.message:
        seed?.message?.body===op.body&&seed?.message?.createdAt===op.createdAt&&
        (op.op!=='add'||target===thread.anchor.objectId&&page.fingerprint===thread.base.fingerprint));
      result=isMatch?'duplicate':'id-conflict';
    }else if(op.op==='add'){
      thread={id:op.threadId,anchor:{pageId:op.pageId,objectId:target,objectLabel:objects.get(target)??null},
        base:{view:page.view,sourceRevision:page.sourceRevision,sourceModifiedAt:page.sourceModifiedAt,fingerprint:page.fingerprint},
        status:'open',statusVersion:op.id,statusUpdatedAt:op.createdAt,messages:[]};
      threads.set(thread.id,thread);document.threads.push(thread);
    }else if(!thread)result='missing-thread';
    else if(op.op==='status'&&reviewStatusVersion(thread)!==op.expected)result='status-conflict';
    if(result==='apply'&&op.op==='status'){
      thread.status=op.status;thread.statusVersion=op.id;thread.statusUpdatedAt=new Date().toISOString();
      (thread.statusHistory??=[]).push(op.id);known.set(op.id,{thread});
    }else if(result==='apply'){
      const message={id:op.id,body:op.body,createdAt:op.createdAt};
      thread.messages.push(message);known.set(op.id,{thread,message});
    }
    return {id:op.id,result,missingObject,objectLabel:thread?.anchor.objectLabel??objects.get(target)??null};
  });
}

// A confirmation covers the exact input and current state. One stale selected page blocks
// all writes. Once publishing starts, each page is atomic and the result reports any partial write.
export async function processReview(workspace,packet,selection=null){
  let encoded;
  try{encoded=reviewJSON(packet);}catch(e){throw httpError(400,e.message);}
  if(selection!==null&&(!Array.isArray(selection)||!selection.length||selection.length>packet.pages.length||
    selection.some(item=>typeof item?.id!=='string'||typeof item?.ticket!=='string')||
    new Set(selection.map(item=>item.id)).size!==selection.length))throw httpError(400,'审阅确认范围无效。');
  const grouped=new Map();
  const selected=selection&&new Set(selection.map(item=>item.id));
  for(const op of packet.operations){
    if(selected&&!selected.has(op.pageId))continue;
    if(!grouped.has(op.pageId))grouped.set(op.pageId,[]);
    grouped.get(op.pageId).push(op);
  }
  const foreign=await reviewIdentity(workspace.root,false)!==packet.workspaceId;
  if(foreign){
    if(selection!==null)throw httpError(409,'外工作区反馈只能预览。');
    return {foreign,pages:packet.pages.filter(page=>grouped.has(page.id)).map(({id})=>({
      id,location:'foreign',canApply:false,operations:grouped.get(id).map(op=>({id:op.id,result:'foreign'}))
    }))};
  }
  return workspace.locked(async()=>{
    const ws=await openWorkspace(workspace.root), dir=await ws.runtime('reviews');
    if(await reviewIdentity(workspace.root,false)!==packet.workspaceId)throw httpError(409,'工作区审阅身份已改变。');
    const packetRevision=revision(encoded);
    return lockAnnotations(dir,async()=>{
      const plans=new Map();
      for(const page of packet.pages){
        const events=grouped.get(page.id);
        if(!events)continue;
        const source=ws.pages.has(page.id)?await ws.read(page.id):null;
        const location=!source?'deleted-page':source.revision!==page.sourceRevision?'older':'current';
        const store=annotationStore(dir,page.id);
        const previous=await store.read();
        const document=structuredClone(previous??{version:1,threads:[]});
        if(!source)document.title??=page.title;
        const operations=merge(document,page,events,source);
        const ticket=revision(JSON.stringify([packetRevision,page.id,source?.revision??null,previous]));
        let bytes=null, full=false;
        if(operations.some(o=>o.result==='apply')){
          try{bytes=store.encode(document);}
          catch(e){if(e.status!==413)throw e;full=true;}
        }
        plans.set(page.id,{store,bytes,preview:{id:page.id,location,canApply:!!bytes,full,ticket,operations}});
      }
      if(selection===null)return {foreign,pages:[...plans.values()].map(plan=>plan.preview)};
      const chosen=selection.map(({id,ticket})=>{
        const plan=plans.get(id);
        if(plan?.preview.ticket!==ticket||!plan?.bytes)throw httpError(409,'页面或批注已更新，请重新预检。');
        return plan;
      });
      const pages=[];
      let stopped=false;
      for(const {store,bytes,preview:{id}} of chosen){
        if(stopped){pages.push({id,status:'skipped'});continue;}
        try{await store.save(bytes);pages.push({id,status:'saved'});}
        catch(e){console.error('批注导入写入失败：',e.message);pages.push({id,status:'failed'});stopped=true;}
      }
      return {pages};
    });
  });
}
