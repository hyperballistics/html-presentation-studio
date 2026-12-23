import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp,mkdir,mkdtemp,open,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {execFile,fork} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {defaults,renderHTML,THEME} from '../workbench/model.mjs';
import {openWorkspace,revision} from './workspace.mjs';
import {changeOutline} from './outline.mjs';
import {openSop} from './sop.mjs';
import {makeServer} from './serve.mjs';

const model=id=>({id,title:id,background:THEME.paper,notes:'',objects:[{...defaults,id:'heading',type:'text',text:'题干'}]});
const base=id=>revision(renderHTML(model(id)));
const token='test-production-token-with-32-bytes', reviewer='test-reviewer-token-with-32-bytes';
const terminal='test-final-review-token-with-32-bytes';
const file=id=>`sections/unit/pages/${id}.html`;
const check={id:'LAY-01',source:'guide#align',kind:'field',page:'p1',target:'heading',field:'x',expected:80,consumers:['p2']};

async function fixture(t,extra={}){
  const root=await mkdtemp(join(tmpdir(),'studio-sop-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'sections/unit/pages'),{recursive:true});
  await writeFile(join(root,'sections/unit/section.md'),'# 单元\n');
  await writeFile(join(root,'STORYLINE.md'),'# 示例\n\n| ID | 内容 | 承接 |\n|---|---|---|\n| `p1` | A | first |\n| `p2` | B | next |\n');
  await writeFile(join(root,'contract.md'),'# 已确认逐页稿\n');
  for(const id of ['p1','p2'])await writeFile(join(root,file(id)),renderHTML(model(id)));
  const manifest={version:1,title:'试点',sections:[{id:'unit',title:'单元',context:'sections/unit/section.md',pages:['p1','p2'].map(id=>({id,title:id,file:file(id)}))}]};
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(join(root,'quality-dependency.md'),'同组口径');
  const policy={version:1,batches:{unit:{section:'unit',purpose:'实播',dependencies:['quality-dependency.md'],draft:{file:'contract.md',revision:revision('# 已确认逐页稿\n'),decision:'稿件确认-1'},reviewer:revision(reviewer),final_reviewer:revision(terminal),checks:[check]}},tasks:{fix:{batch:'unit',credential:revision(token),pages:{p1:{heading:['x']},p2:{heading:['x']}},...extra}}};
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  const sop=await openSop(root,{rendererFiles:[]});
  t.after(()=>sop.close());
  return {root,policy,manifest,sop};
}
const edit=(id,x=80,match=base(id))=>({id,match,changes:[{target:'heading',field:'x',value:x}]});
const request=(edits,operation=randomUUID())=>({operation,edits});

test('only authorized fields and actors can write; legacy save and outline are closed',async t=>{
  const {root,sop}=await fixture(t);
  const ws=await openWorkspace(root);
  await assert.rejects(ws.save('p1',`"${base('p1')}"`,model('p1')),{status:403});
  await assert.rejects(changeOutline(ws,`"${revision(ws.manifestText)}"`,{op:'remove-page',section:'unit',id:'p1'}),{status:403});
  const input=request([edit('p1')]);
  await assert.rejects(sop.save('fix',reviewer,input,false),{status:403});
  await assert.rejects(sop.save('fix',token,request([{...edit('p1'),changes:[{target:'heading',field:'text',value:'乱改'}]}]),false),{status:403});
  assert.equal((await ws.read('p1')).revision,base('p1'));
  assert.equal((await sop.save('fix',token,input,false)).state,'saved');
});

test('only task-planned objects can be appended in a batch and the inverse restores exact source', async t => {
  const extra={...defaults,id:'chapter-label',type:'text',text:'S01'};
  const {root,sop}=await fixture(t,{append:{p1:[extra]},together:[['p1','p2']]});
  await assert.rejects(sop.save('fix',token,request([{...edit('p1'),append:[extra]},edit('p2')]),true),{status:400});
  await assert.rejects(sop.save('fix',token,request([edit('p1'),{...edit('p2'),append:true}]),true),{status:403});
  const input=request([{...edit('p1'),append:true},edit('p2')]);
  const saved=await sop.save('fix',token,input,true);
  const ws=await openWorkspace(root);
  assert.deepEqual((await ws.read('p1')).model.objects.map(({id})=>id),['heading','chapter-label']);
  assert.equal((await sop.save('fix',token,input,true)).state,'already_saved');
  await sop.undo('fix',token,['p1','p2'],{operation:input.operation,matches:Object.fromEntries(saved.pages.map(page=>[page.id,page.revision]))});
  assert.equal((await ws.read('p1')).revision,base('p1'));
  assert.equal((await ws.read('p2')).revision,base('p2'));
});

test('updating the narrative needs an approved draft and changes only the planned rows', async t => {
  const {root,policy,sop,manifest}=await fixture(t);
  policy.batches.unit.draft={file:'contract.md',revision:policy.batches.unit.draft.revision,preview:true};
  const file=join(root,'STORYLINE.md');
  const old=await readFile(file,'utf8');
  policy.tasks.fix.structure={manifest:revision(JSON.stringify(manifest)),story:revision(old),order:['p1','p2'],
    narratives:{p1:{title:'发生了什么',description:'看清证据后到下一页作答。'}}};
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  const input={operation:randomUUID()};
  await assert.rejects(sop.structure('fix',token,input),{status:409});
  assert.equal(await readFile(file,'utf8'),old);
  await sop.approveDraft('unit',reviewer,policy.batches.unit.draft.revision);
  assert.equal((await sop.structure('fix',token,input)).state,'saved');
  assert.match(await readFile(file,'utf8'),/\| `p1` \| 发生了什么 \| 看清证据后到下一页作答。 \|\n\| `p2` \| B \| next \|/);
  assert.equal((await (await openWorkspace(root)).read('p1')).revision,base('p1'));
});

test('registration and reordering publish one approved structure and preserve existing page sources',async t=>{
  const {root,policy,sop}=await fixture(t);
  const ws=await openWorkspace(root);
  const story=await readFile(join(root,'STORYLINE.md'),'utf8');
  const operation=randomUUID();
  const newPage='p3';
  await assert.rejects(sop.structure('fix',token,{operation}),{status:403});
  await assert.rejects(readFile(join(root,file(newPage))),{code:'ENOENT'});
  assert.equal((await openWorkspace(root)).manifestText,ws.manifestText);

  const batch=policy.batches.unit;
  delete batch.draft.decision;
  batch.draft.preview=true;
  policy.tasks.fix.structure={manifest:revision(ws.manifestText),story:revision(story),
    add:[{model:model(newPage),narrative:'下一轮练习。'}],order:['p2',newPage,'p1']};
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  await assert.rejects(sop.structure('fix',token,{operation}),{status:409});
  await assert.rejects(readFile(join(root,file(newPage))),{code:'ENOENT'});
  assert.equal(await readFile(join(root,'STORYLINE.md'),'utf8'),story);
  await sop.approveDraft('unit',reviewer,batch.draft.revision);
  assert.equal((await sop.structure('fix',token,{operation})).state,'saved');
  assert.equal((await sop.structure('fix',token,{operation})).state,'already_saved');

  const ready=await openWorkspace(root);
  assert.deepEqual([...ready.pages.keys()],['p2',newPage,'p1']);
  assert.equal((await ready.read(newPage)).revision,base(newPage));
  assert.equal((await ready.read('p1')).revision,base('p1'));
  assert.equal((await ready.read('p2')).revision,base('p2'));
  const updated=await readFile(join(root,'STORYLINE.md'),'utf8');
  assert.match(updated,/\| `p2` \| B \| next \|\n\| `p3` \| p3 \| 下一轮练习。 \|\n\| `p1` \| A \| first \|/);
});

test('chapter scope preserves ordinary saves and blocks both directions of crossing the SOP boundary', async t => {
  const {root, policy, manifest, sop}=await fixture(t);
  const section='ordinary', id='p3', path=`sections/${section}/pages/${id}.html`;
  await mkdir(join(root,`sections/${section}/pages`),{recursive:true});
  const context=`sections/${section}/section.md`;
  await writeFile(join(root,context),'# 普通章节\n');
  await writeFile(join(root,path),renderHTML(model(id)));
  await writeFile(join(root,'STORYLINE.md'),(await readFile(join(root,'STORYLINE.md'),'utf8'))+'| `p3` | C | ordinary |\n');
  manifest.sections.push({id:section,title:'普通章节',context,pages:[{id,title:id,file:path}]});
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(manifest));
  policy.sections=['unit'];
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  const server=await makeServer(root,{sopOptions:{rendererFiles:[]}});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url=`http://127.0.0.1:${server.address().port}`;
  const catalog=await fetch(`${url}/api/manifest`).then(r=>r.json());
  const send=(path,method,match,body)=>fetch(`${url}${path}`,{method,headers:{Origin:url,'If-Match':`"${match}"`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const nextModel=model(id);
  nextModel.objects[0].text='正常保存';
  assert.equal((await send(`/api/pages/${id}`,'PUT',base(id),nextModel)).status,200);
  assert.equal((await send('/api/pages/p1','PUT',base('p1'),model('p1'))).status,403);
  assert.deepEqual(catalog.sop_sections,['unit']);
  const ws=await openWorkspace(root);
  assert.equal((await ws.read(id)).model.objects[0].text,'正常保存');
  const move=(section,target,page)=>send('/api/outline','PATCH',catalog.manifest_revision,{op:'move-page',section,target_section:target,page,target:null,after:false});
  assert.equal((await move('unit','ordinary','p1')).status,403);
  assert.equal((await move('ordinary','unit',id)).status,403);
  const batch={op:'move-pages',first:'p1',last:id,target_section:section,target:null,after:true};
  assert.equal((await send('/api/outline','PATCH',catalog.manifest_revision,batch)).status,403);
  assert.equal((await send('/api/outline','PATCH',catalog.manifest_revision,{op:'page-bands'})).status,403);
  assert.equal((await send('/api/outline','PATCH',catalog.manifest_revision,{...batch,first:id,target_section:'unit'})).status,403);
  const rename=await send('/api/outline','PATCH',catalog.manifest_revision,{op:'rename-section',section,title:'仍可编排'});
  assert.equal(rename.status,200);
  assert.deepEqual((await rename.json()).sop_sections,['unit']);
  await assert.rejects(ws.save('p1',`"${base('p1')}"`,model('p1')),{status:403});
  assert.equal((await sop.save('fix',token,request([edit('p1')]),false)).state,'saved');
  assert.equal(await readFile(join(root,'.runtime/history',`p3.${base(id).slice(7)}.html`),'utf8'),renderHTML(model(id)));
});

test('one inverse, retry and no-op do not displace it, and no daily history',async t=>{
  const {root,sop}=await fixture(t);
  let current=base('p1'), last;
  for(let index=0;index<20;index++){
    last=request([edit('p1',80+index,current)]);
    current=(await sop.save('fix',token,last,false)).pages[0].revision;
  }
  assert.equal((await sop.save('fix',token,last,false)).state,'already_saved');
  assert.equal((await sop.save('fix',token,request([edit('p1',99,current)]),false)).state,'unchanged');
  assert.equal((await sop.diff('p1')).fields[0].before,98);
  await assert.rejects(sop.undo('fix',token,'p1',{match:base('p1'),operation:last.operation}),{status:412});
  await sop.undo('fix',token,'p1',{match:current,operation:last.operation});
  assert.equal(await sop.diff('p1'),null);
  assert.equal((await (await openWorkspace(root)).read('p1')).model.objects[0].x,98);
  assert.deepEqual(await readdir(join(root,'.runtime/history')).catch(e=>e.code==='ENOENT'?[]:Promise.reject(e)),[]);
});

test('registered interdependent pages require the whole batch for save and undo',async t=>{
  const {sop}=await fixture(t,{together:[['p1','p2']]});
  await assert.rejects(sop.save('fix',token,request([edit('p1')]),false),{status:409});
  await assert.rejects(sop.save('fix',token,request([edit('p1')]),true),{status:409});
  const input=request([edit('p1'),edit('p2')]);
  assert.equal((await sop.save('fix',token,input,true)).pages.length,2);
  await assert.rejects(sop.undo('fix',token,'p1',{match:(await sop.diff('p1')).after,operation:input.operation}),{status:409});
});

test('receipts produce targeted work and stale human decisions and approved exports are rejected',async t=>{
  const {root,sop}=await fixture(t);
  const initial=await sop.inspect('unit');
  const failed=initial.checks.find(row=>row.id==='LAY-01');
  assert.equal(failed.status,'fail');
  const repair=await sop.repair('fix',token,'LAY-01');
  assert.deepEqual(repair.recheck,['p1','p2']);
  assert.deepEqual(Object.keys(repair.scope),['p1']);
  await assert.rejects(sop.submit('fix',token),{status:409});
  await sop.save('fix',token,request([edit('p1')]),false);
  const sent=await sop.submit('fix',token);
  await assert.rejects(sop.review('unit',token,{digest:sent.digest,stage:'chapter'}),{status:403});
  const seen=sent.manifest.pages.map(({id,revision})=>({id,revision}));
  await assert.rejects(sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen:seen.slice(0,1),evidence:{}}),{status:409});
  await sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}});
  await sop.review('unit',terminal,{digest:sent.digest,stage:'final',seen,evidence:{}});
  assert.equal((await sop.approved('unit',terminal,sent.digest)).models.length,2);
  await writeFile(join(root,'quality-dependency.md'),'变更的口径');
  await assert.rejects(sop.approved('unit',terminal,sent.digest),{status:409});
  await assert.rejects(sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}}),{status:409});
});

test('ordinary outline edits invalidate approval only when the submitted chapter position changes',async t=>{
  const {root,policy,manifest,sop}=await fixture(t);
  const sideSection={id:'ordinary',title:'普通章节',context:'sections/ordinary/section.md',pages:[]};
  await mkdir(join(root,'sections/ordinary/pages'),{recursive:true});
  await writeFile(join(root,sideSection.context),'# 普通章节\n');
  manifest.sections.unshift(sideSection);
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(manifest));
  policy.sections=['unit'];
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  await sop.save('fix',token,request([edit('p1')]),false);
  const sent=await sop.submit('fix',token);
  const seen=sent.manifest.pages.map(({id,revision})=>({id,revision}));
  await sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}});
  await sop.review('unit',terminal,{digest:sent.digest,stage:'final',seen,evidence:{}});

  let workspace=await openWorkspace(root);
  const renamed=await changeOutline(workspace,`"${revision(workspace.manifestText)}"`,{op:'rename-section',section:sideSection.id,title:'改了章名'});
  assert.equal((await sop.inspect('unit')).digest,sent.digest);
  workspace=renamed.workspace;
  await changeOutline(workspace,`"${revision(workspace.manifestText)}"`,{op:'add-page',section:sideSection.id,title:'插入新前页'});
  const current=await sop.inspect('unit');
  assert.deepEqual(current.manifest.pages.map(({id,revision})=>({id,revision})),seen);
  assert.notEqual(current.digest,sent.digest);
  assert.deepEqual(current.manifest.pages.map(({position})=>position),[2,3]);
  assert.equal(current.submitted,false);
  assert.equal(current.chapter,false);
  assert.equal(current.final,false);
  await assert.rejects(sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}}),{status:409,message:/全稿页位/});
  await assert.rejects(sop.approved('unit',terminal,sent.digest),{status:409,message:/全稿页位/});
});

test('current review failure carries the actual location into a scoped repair',async t=>{
  const {root,policy,sop}=await fixture(t);
  policy.batches.unit.checks.push({id:'VIS-01',source:'G3#实际实播',kind:'human',page:'p1',
    target:'学员所见',expected:'初屏题干可读',consumers:['p2'],repair:{heading:['x','w']}});
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  await sop.save('fix',token,request([edit('p1')]),false);
  const sent=await sop.submit('fix',token);
  const seen=sent.manifest.pages.map(({id,revision})=>({id,revision}));
  await sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{
    'VIS-01':{status:'fail',location:'初屏 · heading',observed:'底板盖住题干末行'},
  }});
  const task=await sop.repair('fix',token,'VIS-01');
  assert.equal(task.check.status,'fail');
  assert.equal(task.check.location,'初屏 · heading');
  assert.equal(task.check.observed,'底板盖住题干末行');
  assert.deepEqual(task.recheck,['p1','p2']);
  assert.deepEqual(task.scope,{p1:{heading:['x']}});
  assert.equal(task.coordinator.role,'制作 Agent');
  assert.equal(task.coordinator.observed,undefined);
  await sop.save('fix',token,request([edit('p1',80,seen[0].revision)]),false);
  await writeFile(join(root,'quality-dependency.md'),'口径修订');
  const stale=await sop.repair('fix',token,'VIS-01');
  assert.equal(stale.check.status,'pending');
  assert.equal(stale.check.observed,null);
  assert.equal(stale.blocked,true);
  assert.deepEqual(stale.scope,{});
});

for(const stopAt of ['journal','source']){
  test(`SIGKILL at ${stopAt}: concurrent reader blocks; restart reconciles batch and undo`,{timeout:10000},async t=>{
    const {root,sop}=await fixture(t,{together:[['p1','p2']]});
    const server=await makeServer(root,{sopOptions:{rendererFiles:[]}});
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const href=`http://127.0.0.1:${server.address().port}`;
    const childFile=join(root,'interrupt.mjs');
    const input=request([edit('p1'),edit('p2')]);
    await writeFile(childFile,`
      import {openSop} from ${JSON.stringify(new URL('./sop.mjs',import.meta.url).href)};
      const controller=await openSop(process.cwd(), {
        rendererFiles:[],
        phase:async (event,index)=>{
          if(event!==${JSON.stringify(stopAt)} || (event==='source'&&index!==0))return;
          process.send('paused');
          await new Promise(()=>setInterval(()=>{},1000));
        },
      });
      const {token,body}=await new Promise(resolve=>process.once('message',resolve));
      await controller.save('fix',token,body,true);
    `);
    const child=fork(childFile,{cwd:root,stdio:['ignore','ignore','ignore','ipc']});
    const exited=once(child,'exit');
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
    const signal=Promise.race([once(child,'message'),exited.then(event=>{throw new Error(`writer exited early: ${event}`);})]);
    child.send({token,body:input});
    const [phase]=await signal;
    assert.equal(phase,'paused');
    const workspace=await openWorkspace(root);
    assert.equal((await workspace.read('p1')).revision===base('p1'),stopAt==='journal');
    assert.equal((await workspace.read('p2')).revision,base('p2'));
    await assert.rejects(readFile(join(root,'.runtime/sop/undo/p1.json')),{code:'ENOENT'});
    await assert.rejects(sop.inspect('unit'),{status:409});
    const during=await fetch(`${href}/api/pages/p1`);
    assert.equal(during.status,409);
    assert.match((await during.json()).error,/工作区正在写入/);
    assert.ok(child.kill('SIGKILL'));
    assert.deepEqual(await exited,[null,'SIGKILL']);
    const restarted=await openSop(root,{rendererFiles:[]});
    t.after(()=>restarted.close());
    await restarted.ready();
    const recovered=await restarted.inspect('unit');
    const revisions=recovered.manifest.pages.map(({revision})=>revision);
    await assert.rejects(readFile(join(root,'.runtime/sop/pending.json')),{code:'ENOENT'});
    if(stopAt==='journal'){
      assert.deepEqual(revisions,['p1','p2'].map(base));
      for(const id of ['p1','p2'])assert.equal(await restarted.diff(id),null);
      return;
    }
    assert.equal(recovered.checks.find(row=>row.id==='LAY-01').status,'pass');
    for(const [index,id] of ['p1','p2'].entries()){
      const change=await restarted.diff(id);
      assert.equal(change.operation,input.operation);
      assert.equal(change.before,base(id));
      assert.equal(change.after,revisions[index]);
      assert.notEqual(change.after,base(id));
    }
    await restarted.undo('fix',token,['p1','p2'],{matches:{p1:revisions[0],p2:revisions[1]},operation:input.operation});
    assert.deepEqual((await restarted.inspect('unit')).manifest.pages.map(({revision})=>revision),['p1','p2'].map(base));
  });
}

test('named checkpoint and v1 replay read existing history while legacy CLI apply and restore are rejected',async t=>{
  const {root,sop}=await fixture(t);
  const entry=async name=>cp(new URL(`./${name}.mjs`,import.meta.url),join(root,`tools/${name}.mjs`));
  await mkdir(join(root,'tools'));
  await mkdir(join(root,'workbench'));
  await Promise.all([
    ...['agent','version','workspace','sop','sop-policy','sop-structure','sop-checks','storage','context','context-cli','storyline'].map(entry),
    cp(new URL('../workbench/model.mjs',import.meta.url),join(root,'workbench/model.mjs')),
    writeFile(join(root,'package.json'),'{"version":"test"}'),
  ]);
  const run=(script,...args)=>promisify(execFile)(process.execPath,[`tools/${script}.mjs`,...args],{cwd:root});
  const ws=await openWorkspace(root);
  assert.match((await run('context-cli','sync')).stdout,/待复核（2）：p1、p2/);
  await assert.rejects(run('context-cli','review','p1'),{stderr:/受控页请在/});
  const snapshot=await run('version','checkpoint','before');
  assert.match(snapshot.stdout,/检查点已保存/);
  const task=await ws.task('p1',{base_revision:base('p1'),edit_id:'heading',goal:'调整水平位置'});
  await writeFile(join(root,'proposal.json'),JSON.stringify({version:1,request_id:task.id,page_id:'p1',base_revision:task.base_revision,edits:[{edit_id:'heading',set:{x:80}}]}));
  await assert.rejects(run('agent','review','proposal.json','--apply'),{stderr:/已启用 Studio SOP/});
  const write=await sop.save('fix',token,request([edit('p1')]),false);
  await assert.rejects(run('agent','review','proposal.json','--apply'),{stderr:/已启用 Studio SOP/});
  assert.match((await run('agent','review','proposal.json')).stdout,/结果已是当前版本/);
  const verified=JSON.parse((await run('version','verify','before')).stdout);
  assert.equal(verified.pages.find(page=>page.id==='p1').revision,base('p1'));
  await assert.rejects(run('version','restore','before','p1',write.pages[0].revision),{stderr:/已启用 Studio SOP/});
  assert.equal((await ws.read('p1')).revision,write.pages[0].revision);
});

test('controller cannot remove OS write access on an isolated writable fixture',async t=>{
  const {root}=await fixture(t);
  const rawDescriptor=await open(join(root,file('p1')),'r+');
  await rawDescriptor.close();
});

test('a downstream page outside the batch is checked and invalidates review without joining its export',async t=>{
  const {root,policy,sop}=await fixture(t);
  const batch=policy.batches.unit;
  batch.pages=['p1'];
  batch.checks=[{id:'HANDOFF-01',source:'contract.md#handoff',kind:'equal',page:'p1',target:'heading',field:'x',
    peer:{page:'p2',target:'heading',field:'x'},consumers:['p2']}];
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  const initial=await sop.inspect('unit');
  assert.equal(initial.checks.find(row=>row.id==='HANDOFF-01').status,'pass');
  assert.deepEqual(initial.manifest.related_pages,[{id:'p2',position:2,revision:base('p2')}]);

  const sent=await sop.submit('fix',token);
  const seen=sent.manifest.pages.map(({id,revision})=>({id,revision}));
  assert.equal((await sop.view('unit','p2',sent.digest)).revision,base('p2'));
  await sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}});
  await sop.review('unit',terminal,{digest:sent.digest,stage:'final',seen,evidence:{}});
  assert.deepEqual((await sop.approved('unit',terminal,sent.digest)).models.map(({id})=>id),['p1']);

  const changed=model('p2');
  changed.objects[0].x=80;
  await writeFile(join(root,file('p2')),renderHTML(changed));
  const current=await sop.inspect('unit');
  assert.equal(current.checks.find(row=>row.id==='HANDOFF-01').status,'fail');
  assert.equal(current.chapter,false);
  assert.equal(current.final,false);
  await assert.rejects(sop.review('unit',reviewer,{digest:sent.digest,stage:'chapter',seen,evidence:{}}),{status:409,message:/p2/});
  await assert.rejects(sop.approved('unit',terminal,sent.digest),{status:409,message:/p2/});
});

test('narrative confirmation is scoped to the assigned author, page and exact viewed content',async t=>{
  const {root,policy,sop}=await fixture(t);
  policy.batches.unit.pages=['p1'];
  policy.batches.unit.narrative_reviewer=revision(reviewer);
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
  await assert.rejects(sop.narrative('unit','p2'),{status:403});
  const viewed=await sop.narrative('unit','p1');
  assert.match(viewed.storyline,/\| A \| first/);
  assert.equal(viewed.version.revision,base('p1'));
  await assert.rejects(sop.reviewNarrative('unit','p1',token,viewed.version),{status:403});
  const story=join(root,'STORYLINE.md');
  await writeFile(story,(await readFile(story,'utf8')).replace('| A |','| A changed |'));
  await assert.rejects(sop.reviewNarrative('unit','p1',reviewer,viewed.version),{status:412});
  const next=await sop.narrative('unit','p1');
  assert.equal(next.reviewed,false);
  await assert.rejects(sop.reviewNarrative('unit','p1',reviewer),{status:412});
  await sop.reviewNarrative('unit','p1',reviewer,next.version);
  assert.equal((await sop.narrative('unit','p1')).reviewed,true);
  await sop.save('fix',token,request([edit('p1')]),false);
  await assert.rejects(sop.reviewNarrative('unit','p1',reviewer,next.version),{status:412});
});

test('explicit preview can write source but cannot receive chapter or final approval before draft approval',async t=>{
  const {root,policy,sop}=await fixture(t);
  const {draft}=policy.batches.unit;
  delete draft.decision; draft.preview=true;
  const config=join(root,'.studio-sop.json');
  await writeFile(config,JSON.stringify(policy));
  await assert.rejects(sop.save('fix',token,request([edit('p1')]),false),{status:409});
  policy.tasks.fix.preview=true;
  await writeFile(config,JSON.stringify(policy));
  assert.equal((await sop.save('fix',token,request([edit('p1')]),false)).state,'saved');
  const sent=await sop.submit('fix',token);
  const seen=sent.manifest.pages.map(({id,revision})=>({id,revision}));
  for(const [stage,credential] of [['chapter',reviewer],['final',terminal]])
    await assert.rejects(sop.review('unit',credential,{digest:sent.digest,stage,seen,evidence:{}}),{status:409});
  await assert.rejects(sop.approved('unit',terminal,sent.digest),{status:409});
});
