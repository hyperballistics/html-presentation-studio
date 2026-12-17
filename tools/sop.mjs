import {readFile, realpath, unlink} from 'node:fs/promises';
import {resolve, relative, sep} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fontAssets, pageBodyLimit, renderHTML} from '../workbench/model.mjs';
import {openWorkspace, httpError, revision} from './workspace.mjs';
import {fileState, publish} from './storage.mjs';
import {contextEvidence, refreshContext, updateContext} from './context.mjs';
import {sopPolicy, record} from './sop-policy.mjs';
import {checkFor} from './sop-checks.mjs';
import {planStructure} from './sop-structure.mjs';

const key = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const hash = /^sha256:[a-f0-9]{64}$/;
const operationId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const safeField = /^[a-z][a-zA-Z0-9]*$/;
const pageFields = new Set(['title','background','notes','clickReveal','groups','transition','format']);
const digest = value => revision(JSON.stringify(value));
const unverified = message => httpError(409, message);
const denied = () => httpError(403, '当前凭据没有该任务或审批权限。');
const stale = () => httpError(412, '页面修订已变化，请刷新任务包。');
const own = (object, id) => object && Object.hasOwn(object, id) ? object[id] : undefined;
const get = async path => { const entry = await fileState(path); return entry ? JSON.parse(entry.text) : null; };
const put = (path, value) => publish(path, JSON.stringify(value)+'\n');
const remove = path => unlink(path).catch(error => { if(error.code!=='ENOENT')throw error; });
const viewInputs = ['workbench/app.mjs','workbench/index.html','workbench/model.mjs','workbench/style.css','tools/pdf.mjs',
  ...new Set(fontAssets.flatMap(([,font,license])=>[`workbench/fonts/${font}`,`workbench/fonts/${license}`]))];

function authenticate(token, stored) {
  if (typeof token !== 'string' || token.length < 24 || token.length > 128 || !hash.test(stored)) throw denied();
  if (!timingSafeEqual(Buffer.from(revision(token)),Buffer.from(stored))) throw denied();
}
function targetIn(model, id) {
  return id === '$page' ? model : model.objects.find(object=>object.id===id);
}
function permitted(scope, change) {
  const {target,field} = change??{};
  return typeof target==='string' && typeof field==='string' && safeField.test(field) &&
    (target==='$page'?pageFields.has(field):!['id','type','constructor','prototype'].includes(field)) &&
    Array.isArray(own(scope,target)) && scope[target].includes(field);
}
function applyFields(model, fields, direction) {
  const next=structuredClone(model);
  for(const entry of fields) {
    const target=targetIn(next,entry.target);
    if(!target)throw new Error('差量里的对象已不存在。');
    if(entry[direction+'Present']) target[entry.field]=entry[direction];
    else delete target[entry.field];
  }
  return next;
}
function patched(current, changes, scope, appended) {
  if(!Array.isArray(changes)||(!changes.length&&!appended)||changes.length>200)throw httpError(400,'每页须提交 1–200 项字段差量或工单指定的新增对象。');
  const seen=new Set();
  const fields=[];
  for(const change of changes){
    if(!record(change)||!permitted(scope,change))throw denied();
    const {target,field,value,remove:deletion}=change;
    const object=targetIn(current.model,target);
    const path=`${target}/${field}`;
    if(!object||seen.has(path)||Object.hasOwn(change,'value')===(deletion===true))throw httpError(400,`无效字段差量：${path}`);
    seen.add(path);
    const beforePresent=Object.hasOwn(object,field), afterPresent=deletion!==true;
    if(beforePresent===afterPresent&&isDeepStrictEqual(object[field],value))continue;
    fields.push({target,field,beforePresent,before:object[field],afterPresent,after:value});
  }
  let html;
  try {
    const model=applyFields(current.model,fields,'after');
    if(appended){
      model.objects.push(...structuredClone(appended));
      fields.push({target:'$page',field:'objects',beforePresent:true,before:current.model.objects,afterPresent:true,after:model.objects});
    }
    if(Buffer.byteLength(JSON.stringify(model))>pageBodyLimit)throw httpError(413,'本页已达到保存容量上限。');
    html=renderHTML(model);
  }
  catch(error){if(error.status)throw error;throw httpError(400,error.message);}
  // When the field is deleted it must return to its original JSON key order to restore exact source bytes.
  const reverse=fields.filter(entry=>entry.beforePresent&&!entry.afterPresent);
  for(const entry of reverse)entry.beforeIndex=Object.keys(targetIn(current.model,entry.target)).indexOf(entry.field);
  return {html,fields};
}
function reverseModel(model, fields) {
  const next=applyFields(model,[...fields].reverse(),'before');
  const removed=fields.filter(field=>field.beforeIndex!==undefined);
  let page=next;
  for(const id of new Set(removed.map(field=>field.target))){
    const at=removed.filter(field=>field.target===id).sort((a,b)=>a.beforeIndex-b.beforeIndex);
    const entries=Object.entries(targetIn(next,id)).filter(([name])=>!at.some(field=>field.field===name));
    for(const entry of at)entries.splice(entry.beforeIndex,0,[entry.field,entry.before]);
    const restored=Object.fromEntries(entries);
    if(id==='$page')page=restored;
    else next.objects[next.objects.findIndex(item=>item.id===id)]=restored;
  }
  return page;
}

export async function openSop(root, {phase, rendererFiles=viewInputs}={}) {
  const initial=await openWorkspace(root);
  root=initial.root;
  if(!await sopPolicy(root))return null;
  const {DatabaseSync}=await import('node:sqlite');
  const dir=await initial.runtime('sop');
  const inverse=await initial.runtime('sop/undo');
  const journal=resolve(dir,'pending.json');
  const lockPath=resolve(dir,'lock.sqlite');
  await fileState(lockPath);
  let queue=Promise.resolve();
  const inversePath=id=>resolve(inverse,`${id}.json`);
  const approvedPath=(batch,stage)=>resolve(dir,`${batch}.${stage}.json`);
  const submittedPath=batch=>resolve(dir,`${batch}.submitted.json`);
  const db=new DatabaseSync(lockPath);
  db.exec('PRAGMA busy_timeout=0');
  await publish(resolve(root,'.runtime/sop-enabled'),'1\n',{immutable:true});

  async function structuralState(entry){
    const path=resolve(root,entry.file), current=await fileState(path);
    if(relative(root,path)!==entry.file||await realpath(resolve(path,'..'))!==resolve(path,'..'))throw unverified('结构恢复路径无效。');
    const hash=current?revision(current.text):null;
    if(hash!==entry.before&&hash!==entry.after)throw unverified(`结构恢复阻塞：${entry.file} 已超出提交修订。`);
    return {path,current,done:hash===entry.after};
  }
  async function publishStructure(entry,state){
    if(revision(entry.afterText)!==entry.after)throw unverified(`结构提交内容校验失败：${entry.file}。`);
    await publish(state.path,entry.afterText,state.current?{expected:state.current.text,onConflict:stale}:{immutable:true});
  }
  async function recover() {
    const pending=await get(journal);
    if(!pending)return;
    if(pending.files){
      const states=await Promise.all(pending.files.map(structuralState));
      if(states.some(state=>state.done)){
        for(const [index,entry] of pending.files.entries())if(!states[index].done)await publishStructure(entry,states[index]);
        if(pending.structure)await put(resolve(dir,`${pending.task}.structure.json`),pending.structure);
        await refreshContext(()=>openWorkspace(root));
      }
      await remove(journal);
      return;
    }
    const ws=await openWorkspace(root);
    const pages=await Promise.all(pending.pages.map(item=>ws.read(item.id)));
    for(const [index, current] of pages.entries()){
      const item=pending.pages[index];
      if(current.revision!==item.before&&current.revision!==item.after)throw unverified(`写回恢复阻塞：${item.id} 的源修订超出提交记录。`);
    }
    if(pages.some((current,index)=>current.revision===pending.pages[index].after)){
      for(const [index,current] of pages.entries()){
        const item=pending.pages[index];
        if(current.revision===item.after)continue;
        const model=pending.undo?reverseModel(current.model,item.fields):applyFields(current.model,item.fields,'after');
        const html=renderHTML(model);
        if(revision(html)!==item.after)throw unverified(`写回恢复阻塞：${item.id} 的差量无法复原。`);
        await publish(current.page.full,html,{expected:current.html,onConflict:stale});
      }
      await finalize(pending);
      await refreshContext(()=>openWorkspace(root));
    }
    await remove(journal);
  }
  function run(action){
    const job=queue.then(async()=>{
      try {db.exec('BEGIN IMMEDIATE');}
      catch(error){if(error.errcode===5||error.errcode===6)throw unverified('工作区正在写入，请稍后重试。');throw error;}
      try {
        await recover();
        const policy=await sopPolicy(root);
        if(!policy)throw denied();
        const ws=await openWorkspace(root);
        if(policy.sections?.some(id=>!ws.manifest.sections.some(section=>section.id===id)))throw unverified('Studio SOP 章节未登记。');
        return await action(ws,policy);
      } finally {db.exec('ROLLBACK');}
    });
    queue=job.catch(()=>{});
    return job;
  }
  function batchFor(policy,id){
    const batch=key.test(id)&&own(policy.batches,id);
    if(!batch)throw httpError(404,'未找到章任务。');
    return batch;
  }
  function taskFor(policy,id,token){
    const task=key.test(id)&&own(policy.tasks,id);
    if(!task)throw denied();
    authenticate(token,task.credential);
    const batch=batchFor(policy,task.batch);
    if([batch.reviewer,batch.final_reviewer].includes(task.credential))throw denied();
    return {task,batch};
  }
  async function readDependency(file, required=true){
    if(typeof file!=='string'||file.includes('\\'))throw new Error('依赖路径无效。');
    const path=resolve(root,file);
    if(relative(root,path)!==file||file.split(sep).includes('..')||file.startsWith('..'+sep))throw new Error('依赖必须在工作区内。');
    const entry=await fileState(path);
    if(!entry){if(required)throw unverified(`依赖缺失：${file}`);return null;}
    if(await realpath(path)!==path)throw new Error('依赖不得通过符号链接读取。');
    // Fonts and images require a hash of the bytes, not of a decoded string.
    if(/\.(?:woff2?|png|jpe?g|webp|pdf)$/i.test(file)){
      const {readFile}=await import('node:fs/promises');
      return revision(await readFile(path));
    }
    return revision(entry.text);
  }
  async function roster(ws,batch){
    const section=ws.manifest.sections.find(section=>section.id===batch.section);
    if(!section)throw unverified('所选章节已移除。');
    const ids=batch.pages??section.pages.map(page=>page.id);
    const selected=section.pages.filter(page=>ids.includes(page.id));
    if(!selected.length||selected.length!==ids.length)throw unverified('批次含未登记或重复的页面。');
    return {section,selected};
  }
  async function snapshot(ws,id,batch){
    const {section,selected}=await roster(ws,batch);
    if(!(batch.draft?.decision||batch.draft?.preview===true)||!hash.test(batch.draft.revision)||typeof batch.purpose!=='string'||!batch.purpose.trim())throw unverified('批次缺稿件确认或交付用途。');
    const draftRevision=await readDependency(batch.draft.file);
    if(draftRevision!==batch.draft.revision)throw unverified(`逐页稿已变化，需要重新确认：${batch.draft.file}`);
    const inputs=[...new Set([section.context,...rendererFiles,...(batch.dependencies??[])])];
    const dependencies=await Promise.all(inputs.map(async file=>[file,await readDependency(file)]));
    // A preceding section can shift the projected page number without changing any submitted page source.
    const positions=new Map([...ws.pages.keys()].map((pageId,index)=>[pageId,index+1]));
    const pages=await Promise.all(selected.map(page=>ws.read(page.id)));
    const selectedIds=new Set(selected.map(page=>page.id));
    const relatedIds=[...new Set((batch.checks??[]).flatMap(writeDeps))].filter(id=>!selectedIds.has(id));
    for(const id of relatedIds)if(!positions.has(id))throw unverified(`复核依赖页未登记：${id}。`);
    relatedIds.sort((a,b)=>positions.get(a)-positions.get(b));
    const relatedPages=await Promise.all(relatedIds.map(id=>ws.read(id)));
    const relatedRevisions=relatedPages.map(({page,revision})=>({id:page.id,position:positions.get(page.id),revision}));
    const manifest={batch:id,purpose:batch.purpose,draft:batch.draft,section:{id:section.id,title:section.title},
      pages:pages.map(({page,revision,modifiedAt})=>({id:page.id,title:page.title,position:positions.get(page.id),revision,written_at:modifiedAt})), dependencies:Object.fromEntries(dependencies),
      criteria:digest(batch.checks??[]),...(relatedRevisions.length?{related_pages:relatedRevisions}:{})};
    return {manifest,pages,checkPages:[...pages,...relatedPages],digest:digest(manifest)};
  }
  function inspectPages(batch,pages,rules=batch.checks??[]){
    const models=new Map(pages.map(({page,model})=>[page.id,model]));
    return rules.map(rule=>checkFor(rule,models));
  }
  function related(rule, ids){
    return [rule.page,rule.peer?.page,rule.when?.page,...(rule.consumers??[])].some(id=>ids.includes(id));
  }
  function writeDeps(rule){ return [rule.page,rule.peer?.page,rule.when?.page,...(rule.consumers??[])].filter(Boolean); }
  async function affected(ws, batch, ids){
    const rules=(batch.checks??[]).filter(rule=>related(rule,ids));
    const reads=[...new Set([...ids,...rules.flatMap(writeDeps)])];
    const pages=await Promise.all(reads.map(id=>ws.read(id)));
    return inspectPages(batch,pages,rules);
  }
  async function finalize(pending){
    for(const item of pending.pages){
      if(pending.undo)await remove(inversePath(item.id));
      else await put(inversePath(item.id),{...item,task:pending.task,operation:pending.operation,request:pending.request,group:pending.group});
    }
  }
  async function commit(pending, prepared) {
    await put(journal,pending);
    await phase?.('journal');
    for(const [index,{current,html}] of prepared.entries()){
      await publish(current.page.full,html,{expected:current.html,onConflict:stale});
      await phase?.('source',index);
    }
    await finalize(pending);
    await remove(journal);
    await refreshContext(()=>openWorkspace(root));
  }
  async function verifyDraft(batch){
    if(!(batch.draft?.decision||batch.draft?.preview===true)||await readDependency(batch.draft.file)!==batch.draft.revision)throw unverified('逐页稿修订缺失或已失效，需先确认稿件。');
  }
  async function draftApproved(id,batch){
    return Boolean(batch.draft?.decision||(await get(approvedPath(id,'draft')))?.revision===batch.draft?.revision);
  }
  async function save(taskId,token,body,bulk){return run(async(ws,policy)=>{
    const {task,batch}=taskFor(policy,taskId,token);
    const {operation,edits}=body??{};
    if(!operationId.test(operation)||!Array.isArray(edits)||!edits.length||edits.length>(bulk?40:1))throw httpError(400,'操作 ID 或提交页数无效。');
    const ids=edits.map(edit=>edit?.id);
    const {selected}=await roster(ws,batch);
    if(ids.some(id=>!own(task.pages,id)||!selected.some(page=>page.id===id))||new Set(ids).size!==ids.length)throw denied();
    const together=(task.together??[]).filter(group=>group.some(id=>ids.includes(id)));
    if(together.some(group=>!bulk||!group.every(id=>ids.includes(id))))throw unverified('有关联页需在同一次整批提交。');
    await verifyDraft(batch);
    if(!await draftApproved(task.batch,batch)&&task.preview!==true)throw unverified('先确认逐页稿。');
    for(const [file,expected] of Object.entries(task.dependencies??{}))if(await readDependency(file)!==expected)throw stale();
    const request=digest({taskId,bulk,body});
    const prior=await Promise.all(ids.map(id=>get(inversePath(id))));
    const current=await Promise.all(ids.map(id=>ws.read(id)));
    const repeated=prior.filter(item=>item?.operation===operation);
    if(repeated.length){
      if(!repeated.every(item=>item.request===request)||!repeated.every(item=>current.find(page=>page.page.id===item.id)?.revision===item.after)||
        ids.some((id,index)=>!repeated.some(item=>item.id===id)&&current[index].revision!==edits[index].match))throw stale();
      return {state:'already_saved',pages:current.map(page=>({id:page.page.id,revision:page.revision}))};
    }
    const prepared=[], nextPages=[];
    for(const [index,edit] of edits.entries()){
      const page=current[index];
      if(edit.match!==page.revision)throw stale();
      if(Object.hasOwn(edit,'append')&&edit.append!==true)throw httpError(400,'新增对象必须使用工单预先指定的内容。');
      const appended=edit.append?own(task.append,edit.id):null;
      if(edit.append&&(!bulk||!Array.isArray(appended)||!appended.length))throw denied();
      const {html,fields}=patched(page,edit.changes,task.pages[edit.id],appended);
      const nextRevision=revision(html);
      if(nextRevision===page.revision)continue;
      if(renderHTML(reverseModel(applyFields(page.model,fields,'after'),fields))!==page.html)throw unverified('差量无法精确撤回，源未更改。');
      prepared.push({current:page,html});
      nextPages.push({id:edit.id,before:page.revision,after:nextRevision,fields});
    }
    const answers=()=>ids.map((id,index)=>({id,revision:nextPages.find(page=>page.id===id)?.after??current[index].revision}));
    if(!nextPages.length)return {state:'unchanged',pages:answers()};
    const group=together.length?ids:[];
    if(group.length&&nextPages.length!==ids.length)throw unverified('共同生效的每一页都须包含实际变更。');
    await commit({task:taskId,operation,request,pages:nextPages,group},prepared);
    return {state:'saved',pages:answers(),checks:await affected(ws,batch,nextPages.map(page=>page.id))};
  });}
  async function undo(taskId, token, id, body){return run(async(ws,policy)=>{
    const {task,batch}=taskFor(policy,taskId,token);
    const ids=Array.isArray(id)?id:[id];
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!own(task.pages,id)))throw denied();
    await verifyDraft(batch);
    const current=await Promise.all(ids.map(id=>ws.read(id)));
    const records=await Promise.all(ids.map(id=>get(inversePath(id))));
    const prepared=[], pages=[];
    for(const [index,id] of ids.entries()){
      const item=records[index], page=current[index];
      const match=typeof body?.match==='string'?body.match:own(body?.matches,id);
      if(!item||item.after!==match||item.after!==page.revision||item.operation!==body.operation)throw stale();
      if(item.task!==taskId||item.fields.some(change=>{
        if(change.target==='$page'&&change.field==='objects')return !Array.isArray(own(task.append,id));
        return !permitted(task.pages[id],change);
      }))throw denied();
      if(item.group.length&&(ids.length!==item.group.length||!item.group.every(id=>ids.includes(id))))throw unverified('本次改动需要整批撤回。');
      const html=renderHTML(reverseModel(page.model,item.fields));
      if(revision(html)!==item.before)throw unverified('撤回数据与原页版本不一致。');
      pages.push({...item,before:item.after,after:item.before});
      prepared.push({current:page,html});
    }
    await commit({undo:true,pages},prepared);
    return {state:'undone',pages:pages.map(item=>({id:item.id,revision:item.after})),checks:await affected(ws,batch,ids)};
  });}
  function requireCurrent(stored,current,expected){
    if(!stored||stored.digest!==expected)throw unverified('没有该版本的送审或批准记录。');
    if(current.digest===expected)return;
    const {manifest:old}=stored, {manifest:now}=current;
    const changes=[];
    if(old.pages.map(page=>page.id).join()!==now.pages.map(page=>page.id).join())changes.push('页序或页范围');
    const previous=new Map(old.pages.map(page=>[page.id,page]));
    if(now.pages.some(({id,position})=>previous.has(id)&&previous.get(id).position!==position))changes.push('全稿页位');
    for(const {position,...page} of now.pages){
      const {position:priorPosition,...priorPage}=previous.get(page.id)??{};
      if(!isDeepStrictEqual(priorPage,page))changes.push(page.id);
    }
    for(const file of new Set([...Object.keys(old.dependencies),...Object.keys(now.dependencies)]))if(old.dependencies[file]!==now.dependencies[file])changes.push(file);
    const previousRelated=new Map((old.related_pages??[]).map(page=>[page.id,page]));
    const currentRelated=new Map((now.related_pages??[]).map(page=>[page.id,page]));
    for(const id of new Set([...previousRelated.keys(),...currentRelated.keys()])){
      if(!isDeepStrictEqual(previousRelated.get(id),currentRelated.get(id)))changes.push(`关联页 ${id}`);
    }
    throw unverified(`送审版本已变化，重新核对：${changes.join('、')||'逐页稿、用途或检查要求'}。`);
  }
  function validateChecks(rows, forSubmit){
    const failed=rows.filter(row=>row.status==='fail'||(row.status==='pending'&&!['待提交带定位的审阅证据'].includes(row.reason)));
    if(failed.length)throw unverified(`检查未通过：${failed.map(row=>`${row.id} (${row.page})`).join('、')}。`);
    if(!forSubmit&&rows.some(row=>row.status==='pending'))throw unverified('存在待复核项。');
  }
  return {
    run, save, undo,
    structure:(id,token,body)=>run(async(ws,policy)=>{
      const {task,batch}=taskFor(policy,id,token);
      if(!task.structure)throw denied();
      if(!operationId.test(body?.operation))throw httpError(400,'结构操作 ID 无效。');
      await verifyDraft(batch);
      if(!await draftApproved(task.batch,batch)&&task.preview!==true)throw unverified('先确认逐页稿。');
      const path=resolve(dir,`${id}.structure.json`), prior=await get(path);
      const plan=digest(task.structure);
      if(prior?.operation===body.operation){
        if(prior.plan!==plan||revision(ws.manifestText)!==prior.manifest||await readDependency('STORYLINE.md')!==prior.story)throw stale();
        return {state:'already_saved',manifest_revision:prior.manifest};
      }
      const files=await planStructure(ws,batch,task.structure);
      if(!files.length)return {state:'unchanged',manifest_revision:revision(ws.manifestText)};
      const structure={plan,operation:body.operation,manifest:files.find(item=>item.file==='deck.manifest.json')?.after??revision(ws.manifestText),
        story:files.find(item=>item.file==='STORYLINE.md')?.after??task.structure.story};
      await put(journal,{task:id,structure,files});
      await phase?.('journal');
      for(const [index,entry] of files.entries()){
        await publishStructure(entry,await structuralState(entry));
        await phase?.('source',index);
      }
      await put(path,structure);
      await remove(journal);
      await refreshContext(()=>openWorkspace(root));
      return {state:'saved',manifest_revision:structure.manifest};
    }),
    close:()=>db.close(),
    ready:()=>run(async()=>true),
    diff:id=>run(async ws=>{await ws.read(id);return get(inversePath(id));}),
    list:()=>run(async(_ws,policy)=>Object.entries(policy.batches).map(([id,{purpose,section}])=>({id,purpose,section}))),
    draft:id=>run(async(_ws,policy)=>{
      const batch=batchFor(policy,id);
      await verifyDraft(batch);
      const text=await readFile(resolve(root,batch.draft.file),'utf8');
      if(revision(text)!==batch.draft.revision)throw stale();
      return {revision:batch.draft.revision,text,approved:await draftApproved(id,batch)};
    }),
    narrative:(id,pageId)=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id);
      if(!hash.test(batch.narrative_reviewer)||(await roster(ws,batch)).selected.every(page=>page.id!==pageId))throw denied();
      return contextEvidence(ws,pageId);
    }),
    reviewNarrative:(id,pageId,token,expected)=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id);
      authenticate(token,batch.narrative_reviewer);
      if((await roster(ws,batch)).selected.every(page=>page.id!==pageId))throw denied();
      await updateContext(ws,{review:pageId,expected:expected??null});
      return {id:pageId,reviewed:true};
    }),
    approveDraft:(id,token,expected)=>run(async(_ws,policy)=>{
      const batch=batchFor(policy,id);
      authenticate(token,batch.reviewer);
      await verifyDraft(batch);
      if(expected!==batch.draft.revision)throw stale();
      await put(approvedPath(id,'draft'),{revision:expected});
      return {approved:true,revision:expected};
    }),
    view:(id,pageId,expected)=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id), snap=await snapshot(ws,id,batch);
      requireCurrent(await get(submittedPath(id)),snap,expected);
      const page=snap.checkPages.find(item=>item.page.id===pageId);
      if(!page)throw httpError(404,'该页面不在当前送审批次。');
      return {model:page.model,revision:page.revision};
    }),
    inspect:id=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id), snap=await snapshot(ws,id,batch);
      const sent=await get(submittedPath(id));
      const chapter=await get(approvedPath(id,'chapter')), final=await get(approvedPath(id,'final'));
      let checks=[...snap.pages.map(({page,revision})=>({id:`structure:${page.id}`,page:page.id,source:'CONSTITUTION.md#1',status:'pass',observed:revision})),...inspectPages(batch,snap.checkPages)];
      if(chapter?.digest===snap.digest)checks=checks.map(row=>row.status==='pending'?{...row,...own(chapter.evidence,row.id)}:row);
      return {manifest:snap.manifest,digest:snap.digest,checks,narrative_review_enabled:hash.test(batch.narrative_reviewer),draft_approved:await draftApproved(id,batch),submitted:sent?.digest===snap.digest,chapter:chapter?.digest===snap.digest&&chapter?.approved===true,final:final?.digest===snap.digest&&final?.approved===true};
    }),
    repair:(id,token,checkId)=>run(async(ws,policy)=>{
      const {task,batch}=taskFor(policy,id,token);
      const rule=(batch.checks??[]).find(rule=>rule.id===checkId);
      if(!rule)throw httpError(404,'未找到该检查项。');
      const recheck=[...new Set(writeDeps(rule))];
      const pages=await Promise.all(recheck.map(page=>ws.read(page)));
      let [result]=inspectPages(batch,pages,[rule]);
      const reviewCheck=rule.kind==='human'||rule.kind==='model';
      if(reviewCheck&&result.status==='pending'){
        const chapter=await get(approvedPath(task.batch,'chapter'));
        const evidence=own(chapter?.evidence,rule.id);
        if(evidence&&chapter.digest===(await snapshot(ws,task.batch,batch)).digest)result={...result,...evidence,reason:undefined};
      }
      if(result.status==='pass'||result.status==='n/a')throw unverified('该检查项当前无需返修。');
      const {page,target,field}=rule;
      const actualTarget=rule.kind==='reveal'?'$page':target, actualField=rule.kind==='reveal'?'clickReveal':field;
      const required=(task.together??[]).find(group=>group.includes(page));
      const authorized=own(task.pages,page);
      const requested=reviewCheck?(result.status==='fail'&&record(rule.repair)?rule.repair:{}):{[actualTarget]:[actualField]};
      const fieldScope=Object.fromEntries(Object.entries(requested).flatMap(([target,fields])=>{
        if(!Array.isArray(fields))return [];
        const allowed=fields.filter(field=>permitted(authorized,{target,field}));
        return allowed.length?[[target,allowed]]:[];
      }));
      const scope=Object.keys(fieldScope).length?Object.fromEntries(required?required.map(id=>[id,own(task.pages,id)]):[[page,fieldScope]]):{};
      const blocked=!Object.keys(scope).length||Object.values(scope).some(value=>!value);
      return {check:result,scope:blocked?{}:scope,recheck,revisions:Object.fromEntries(pages.map(item=>[item.page.id,item.revision])),
        blocked,route:required?'batch':'page',coordinator:{check:checkId,page,role:result.status==='pending'?'复审核验者':blocked?'任务授权人':'制作 Agent',state:result.status,receipt:`/api/sop/batches/${task.batch}`}};
    }),
    submit:(id,token)=>run(async(ws,policy)=>{
      const {task,batch}=taskFor(policy,id,token), snap=await snapshot(ws,task.batch,batch);
      validateChecks(inspectPages(batch,snap.checkPages),true);
      const {manifest,digest}=snap;
      await put(submittedPath(task.batch),{manifest,digest});
      return {manifest,digest};
    }),
    review:(id,token,body)=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id), {digest:expected,stage,seen,evidence}=body??{};
      if(!['chapter','final'].includes(stage))throw httpError(400,'审批阶段无效。');
      authenticate(token,stage==='chapter'?batch.reviewer:batch.final_reviewer);
      if(batch.reviewer===batch.final_reviewer)throw denied();
      const snap=await snapshot(ws,id,batch);
      if(!await draftApproved(id,batch))throw unverified('请先确认逐页稿。');
      requireCurrent(await get(submittedPath(id)),snap,expected);
      if(stage==='final')requireCurrent(await get(approvedPath(id,'chapter')),snap,expected);
      const required=snap.manifest.pages.map(({id,revision})=>({id,revision}));
      if(!isDeepStrictEqual(required,seen))throw unverified('需核对送审清单中的所有源页面及页序。');
      const checks=inspectPages(batch,snap.checkPages);
      validateChecks(checks,true);
      const verified={};
      if(stage==='chapter')for(const row of checks.filter(row=>row.status==='pending')){
        const item=own(evidence,row.id);
        if(!['pass','fail'].includes(item?.status)||typeof item.observed!=='string'||!item.observed.trim()||typeof item.location!=='string'||!item.location.trim())throw unverified(`补充复核证据：${row.id} (${row.page})。`);
        verified[row.id]={status:item.status,observed:item.observed,location:item.location};
      }
      const approved=Object.values(verified).every(item=>item.status==='pass');
      const saved={digest:expected,manifest:snap.manifest,evidence:verified,approved};
      if(stage==='final'&&!(await get(approvedPath(id,'chapter')))?.approved)throw unverified('章审阅尚未通过。');
      await put(approvedPath(id,stage),saved);
      if(stage==='chapter'&&!approved)await remove(approvedPath(id,'final'));
      return {stage,approved,digest:expected};
    }),
    approved:(id,token,expected,render=(snap)=>snap)=>run(async(ws,policy)=>{
      const batch=batchFor(policy,id);
      authenticate(token,batch.final_reviewer);
      const snap=await snapshot(ws,id,batch), stored=await get(approvedPath(id,'final'));
      requireCurrent(stored,snap,expected);
      if(!stored.approved)throw unverified('终审尚未通过。');
      const result=await render({models:snap.pages.map(item=>item.model),title:ws.manifest.title,manifest:snap.manifest});
      requireCurrent(stored,await snapshot(await openWorkspace(root),id,batch),expected);
      return result;
    }),
  };
}
