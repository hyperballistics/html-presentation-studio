import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir,stat,realpath,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {makeServer} from './serve.mjs';
import {publishHTMLDirectory} from './export-files.mjs';
import {exportPDF} from './pdf.mjs';
import {openWorkspace,revision} from './workspace.mjs';
import {updateContext} from './context.mjs';
import {proposalFor,renderHTML,renderDeckHTML,renderPDFSource,readHTML,defaults,pageBodyLimit,rasterDataLimit,THEME,arrowGeometry,withoutObject,withoutObjects,fontAssets,validate,selectGroups,regroup,setReveal,revealStep,isHexColor,pageSize,pageFormats,setTextColor,setTextBold,textRangeIsBold,replaceObjectText} from '../workbench/model.mjs';
import {shapePresets,renderShape} from '../workbench/model.mjs';
import {selectionBounds,boxHits,transformSelection,fitToPage,alignSelection} from '../workbench/selection.mjs';
import {editorDocument,editorTextFields} from '../workbench/rich-text.mjs';
const id='p01-fixture', section='01-test', folder=`sections/${section}`, name=`${folder}/pages/${id}.html`;
const original={id,title:'Fixture',background:THEME.paper,notes:'',objects:[{...defaults,id:'hero-title',type:'text',x:70,y:70,text:'测试页'}]};
const source=renderHTML(original);
const pngData='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZi8AAAAASUVORK5CYII=';
const rasterObject={...defaults,id:'test-image',type:'rect',x:60,y:160,w:100,h:100,text:'照片说明 <示例>',image:pngData};
const manifest={version:1,title:'Fixture',sections:[{id:section,title:'Fixture',context:`${folder}/section.md`,pages:[{id,title:'Fixture',file:name}]}]};
const story=`# Fixture\n\n| Page | Content | Role |\n|---|---|---|\n| \`${id}\` | A | First page |\n`;
const facts='.runtime/context/PAGE-FACTS.md';

test('a 300-object page round-trips and projects without truncation, while 301 is rejected',()=>{
  const objects=Array.from({length:300},(_,i)=>({...original.objects[0],id:`fixture-${i}`}));
  const model={...original,objects};
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  assert.match(renderDeckHTML([model],{title:model.title,embeddedFaces:""}),/data-edit-id="fixture-299"/);
  assert.match(renderPDFSource([model],""),/data-edit-id="fixture-299"/);
  assert.throws(()=>validate({...model,objects:[...objects,{...objects[0],id:'overflow'}]}),/对象数/);
});

test('rich editor round-trips legacy line breaks, astral text and overlapping marks',()=>{
  const object={...original.objects[0],text:'甲😀\r\n重点\n',textWeights:[{start:0,end:5,bold:true}],textColors:[{start:1,end:6,color:'#c62828'}]};
  const result=editorTextFields(editorDocument(object),object);
  assert.deepEqual(result,object);
  assert.deepEqual(readHTML(renderHTML({...original,objects:[result]}),id).objects[0],object);
});

test('image crop keeps original raster data and applies to saved and print projections',()=>{
  const crop={x:10,y:5,w:60,h:40,sourceW:100,sourceH:50};
  const model={...original,objects:[{...rasterObject,crop}]};
  const html=renderHTML(model);
  assert.deepEqual(readHTML(html,id),model);
  assert.match(html,/aspect-ratio:60\/40/);
  assert.match(renderPDFSource([model]),/aspect-ratio:60\/40/);
  assert.throws(()=>validate({...model,objects:[{...rasterObject,crop:{...crop,x:50}}]}),/裁剪/);
  const {image,...box}=rasterObject;
  assert.throws(()=>validate({...model,objects:[{...box,crop}]}),/裁剪/);
});

test('explicit picture stretch survives HTML and print projection without changing crop coordinates',()=>{
  const stretched={...rasterObject,imageFit:'stretch'};
  const crop={x:10,y:5,w:60,h:40,sourceW:100,sourceH:50};
  for(const picture of [stretched,{...stretched,crop}]){
    const model={...original,objects:[picture]}, html=renderHTML(model);
    assert.deepEqual(readHTML(html,id),model);
    const style=picture.crop?/position:relative;overflow:hidden;width:100%;height:100%/:/object-fit:fill/;
    assert.match(html,style);
    assert.match(renderPDFSource([model],''),style);
  }
  assert.throws(()=>validate({...original,objects:[{...stretched,imageFit:'cover'}]}),/缩放/);
  const {image,...noImage}=stretched;
  assert.throws(()=>validate({...original,objects:[noImage]}),/缩放/);
});

test('canonical HTML renders safe literal text and rejects projection drift',()=>{
  const model=structuredClone(original), o=model.objects[0];
  o.text='</script><img src=x onerror=alert(1)>\n测试';
  const html=renderHTML(model);
  assert.equal(html.includes('<img src'),false);
  assert.deepEqual(readHTML(html,id),model);
  assert.throws(()=>readHTML(html.replace('class="slide"','class="fake"'),id),/生成契约/);
  model.objects.push(o);assert.throws(()=>renderHTML(model),/重复/);
});

test('print document uses ordered projections, retains text, and omits notes and controls',()=>{
  const first={...original,notes:'PRIVATE SPEAKER NOTES'};
  const second={...original,id:'p02-fixture',objects:[{...original.objects[0],text:'第二页 <img src=x>'}]};
  const html=renderPDFSource([first,second],'');
  assert.match(html,/@page\{size:1280px 720px;margin:0/);
  assert.equal((html.match(/class="pdf-page"/g)||[]).length,2);
  assert.ok(html.indexOf('p01-fixture')<html.indexOf('p02-fixture'));
  assert.match(html,/第二页 &lt;img src=x&gt;/);
  assert.doesNotMatch(html,/PRIVATE SPEAKER NOTES|<img|<script|<button/);
});

test('partial text colors survive projections, shifting edits and range clearing',()=>{
  const object={...original.objects[0],text:'甲😀<乙>丙'};
  const colored=setTextColor(object,1,6,'#e02040');
  const model={...original,objects:[colored]};
  assert.match(renderHTML(model),/<span style="color:#e02040">😀&lt;乙&gt;<\/span>/);
  assert.match(renderPDFSource([model],''),/color:#e02040/);
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  assert.deepEqual(replaceObjectText(colored,'前甲😀<乙>丙').textColors,[{start:2,end:7,color:'#e02040'}]);
  assert.deepEqual(replaceObjectText(colored,'甲😀<新乙>丙').textColors,[{start:1,end:7,color:'#e02040'}]);
  assert.deepEqual(setTextColor(colored,3,6).textColors,[{start:1,end:3,color:'#e02040'}]);
  assert.equal(setTextColor(colored,0,object.text.length).textColors,undefined);
  for(const range of [{start:2,end:3,color:'#e02040'},{start:1,end:3,color:'red;position:absolute'}]){
    assert.throws(()=>validate({...original,objects:[{...colored,textColors:[range]}]}),/局部文字颜色/);
  }
});

test('partial bold combines with color without changing surrounding weight',()=>{
  const object={...original.objects[0],bold:false,text:'甲重点乙'};
  const colored=setTextColor(object,1,2,'#c62828');
  const bold=setTextBold(colored,1,3,true);
  const model={...original,objects:[bold]};
  const projection=/甲<span style="color:#c62828;font-weight:700">重<\/span><span style="font-weight:700">点<\/span>乙/;
  assert.match(renderHTML(model),projection);
  assert.match(renderPDFSource([model],''),projection);
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  assert.equal(textRangeIsBold(bold,0,3),false);
  assert.equal(textRangeIsBold(bold,1,3),true);
  assert.equal(setTextBold(bold,1,3,false).textWeights,undefined);
  assert.deepEqual(replaceObjectText(bold,'前甲重点乙').textWeights,[{start:2,end:4,bold:true}]);
  assert.deepEqual(setTextBold({...object,bold:true},1,3,false).textWeights,[{start:1,end:3,bold:false}]);
  assert.throws(()=>validate({...model,objects:[{...bold,textWeights:[{start:1,end:3,bold:'700'}]}]}),/局部文字字重/);
});

test('page formats round-trip, enforce box and endpoint bounds, and preserve mixed PDF paper sizes',()=>{
  const a5=pageSize('a5'), b4=pageSize('b4-landscape');
  assert.deepEqual([a5.width,a5.height,a5.paper],[148,210,'mm']);
  assert.deepEqual([b4.width,b4.height,b4.paper],[353,250,'mm']);
  assert.deepEqual([pageSize('jis-b4').width,pageSize('jis-b4').height],[257,364]);
  assert.ok(pageFormats.filter(([, ,unit])=>unit).flatMap(([,items])=>items).length>10);
  const model={...original,format:'a5',objects:[...original.objects,
    {id:'axis',type:'arrow',from:{target:'hero-title',side:'left'},to:{x:a5.w,y:a5.h},stroke:'#065FA9',strokeWidth:4}]};
  const entity=renderHTML(model);
  assert.deepEqual(readHTML(entity,id),model);
  assert.match(entity,new RegExp(`viewBox="0 0 ${a5.w} ${a5.h}"`));
  assert.match(entity,new RegExp(`width:${a5.w}px;height:${a5.h}px`));
  assert.throws(()=>validate({...model,format:'custom'}),/页面尺寸/);
  assert.throws(()=>validate({...model,objects:[{...model.objects[0],x:a5.w}]}),/超出画布/);
  assert.throws(()=>validate({...model,objects:[model.objects[0],{...model.objects[1],to:{x:a5.w+1,y:a5.h}}]}),/端点/);
  const pdf=renderPDFSource([model,{...original,format:'b4-landscape'},original],'');
  assert.match(pdf,/@page studio-a5\{size:148mm 210mm;margin:0\}/);
  assert.match(pdf,/@page studio-b4-landscape\{size:353mm 250mm;margin:0\}/);
  assert.deepEqual([...pdf.matchAll(/<div class="pdf-page" data-format="([^"]+)"/g)].map(m=>m[1]),['a5','b4-landscape','wide']);
});

test('fit content and copied groups to a smaller format without losing links or leaving the page',()=>{
  const target=pageSize('a6');
  const base=[{...original.objects[0],x:100,y:95,w:820,h:320},
    {id:'axis',type:'arrow',from:{target:'hero-title',side:'right'},to:{x:1280,y:720},stroke:'#065FA9',strokeWidth:4},
    {...original.objects[0],id:'tiny',x:1256,y:696,w:24,h:24}];
  const ids=new Set(base.map(o=>o.id));
  const format='a6', objects=fitToPage(base,ids,target,{frame:{x:0,y:0,w:1280,h:720}});
  assert.deepEqual(objects[1].from,base[1].from);
  assert.equal(objects[1].to.x,target.w);
  assert.equal(objects[2].w,24);
  assert.equal(validate({...original,format,objects}).objects.length,3);
  const pasted=fitToPage(base,ids,target,{offset:18});
  validate({...original,format,objects:pasted});
  validate({...original,format,objects:transformSelection(pasted,ids,{dx:800,dy:800},undefined,target)});
  const edge=fitToPage([base[2]],new Set(['tiny']),pageSize(),{offset:18});
  assert.deepEqual({x:edge[0].x,y:edge[0].y},{x:1238,y:678});
});

test('proposal is scoped and typed',()=>{
  const obj=original.objects.find(o=>o.id==='hero-title');
  const task={id:'task',page_id:id,edit_id:obj.id,base_revision:'base'};
  const proposal=set=>({version:1,request_id:'task',page_id:id,base_revision:'base',edits:[{edit_id:obj.id,set}]});
  const {model}=proposalFor(original,proposal({text:'一个场景，一个指标'}),task);
  assert.equal(model.objects.find(o=>o.id===obj.id).text,'一个场景，一个指标');
  assert.notEqual(obj.text,'一个场景，一个指标');
  assert.throws(()=>proposalFor(original,proposal({x:2000}),task),/画布/);
  assert.throws(()=>proposalFor(original,proposal({html:'<b>'}),task),/越界/);
  assert.throws(()=>proposalFor(original,proposal({href:'https://example.org/'}),task),/越界/);
  assert.throws(()=>proposalFor(original,proposal({text:'a'}),{...task,edit_id:'different'}),/越界/);
  assert.throws(()=>proposalFor(original,proposal({text:'a'}),{...task,base_revision:'changed'}),/版本/);
});

const arrow={id:'connector',type:'arrow',from:{target:'hero-title',side:'right'},to:{x:830,y:380},stroke:'#065FA9',strokeWidth:4};
test('shape styling preserves legacy page bytes; anchors follow geometry and detach without jumping',()=>{
  assert.deepEqual(readHTML(source,id),original);
  assert.equal(renderHTML(readHTML(source,id)),source);
  const o={...original.objects[0],type:'rect',font:'han',color:'#112233',radius:125,borderColor:'#AE0D1B',borderWidth:4};
  const model={...original,objects:[o,arrow]};
  assert.deepEqual(arrowGeometry(arrow,model.objects).from,{x:370,y:106});
  const resized={...model,objects:[{...o,x:200,h:100},arrow]};
  const point={x:500,y:120};
  assert.deepEqual(arrowGeometry(arrow,resized.objects).from,point);
  const detached=withoutObject(resized,o.id);
  assert.deepEqual(detached.objects[0].from,point);
  const html=renderHTML(model);
  assert.match(html,/inset 0 0 0 4px #AE0D1B/);
  assert.match(html,/data-edit-id="connector"/);
  assert.deepEqual(readHTML(html,id),model);
  assert.throws(()=>renderHTML({...original,objects:[{...o,borderWidth:-1}]}),/边框/);
  assert.throws(()=>renderHTML({...original,objects:[{...arrow,from:{target:'connector',side:'right'}}]}),/锚点/);
  const task={id:'arrow-task',page_id:id,edit_id:arrow.id,base_revision:'base'};
  const proposal=set=>({version:1,request_id:task.id,page_id:id,base_revision:'base',edits:[{edit_id:arrow.id,set}]});
  assert.deepEqual(proposalFor(model,proposal({to:{target:o.id,side:'top'}}),task).model.objects[1].to,{target:o.id,side:'top'});
  assert.throws(()=>proposalFor(model,proposal({fill:'#FFFFFF'}),task),/越界/);
  assert.throws(()=>proposalFor(model,proposal({from:{target:'does-not-exist',side:'top'}}),task),/锚点/);
});

test('page animations round-trip without hiding static output; deleting an object removes its cue',()=>{
  const model={...original,transition:'fade',clickReveal:[arrow.id,'hero-title'],objects:[...original.objects,arrow]};
  const html=renderHTML(model);
  assert.deepEqual(readHTML(html,id),model);
  for(const projection of [html,renderPDFSource([model],'')]){
    assert.match(projection,/data-edit-id="hero-title"/);
    assert.match(projection,/data-edit-id="connector"/);
    assert.doesNotMatch(projection,/\s(?:hidden|aria-hidden)=|page-fade|click-fade/);
  }
  const one=withoutObject(model,arrow.id);
  assert.deepEqual(one.clickReveal,['hero-title']);
  assert.equal(Object.hasOwn(withoutObject(one,'hero-title'),'clickReveal'),false);
  assert.throws(()=>renderHTML({...model,transition:'spin'}),/切换动画/);
  for(const clickReveal of [[],['other-page-object'],['hero-title','hero-title'],null]){
    assert.throws(()=>renderHTML({...model,clickReveal}),/点击动画/);
  }
});

test('flat groups expand selection without changing layer order and prune metadata on delete',()=>{
  const second={...original.objects[0],id:'second',x:420,y:180};
  const base={...original,objects:[original.objects[0],arrow,second]};
  const model=regroup(base,new Set(['second','hero-title']),true);
  assert.deepEqual(model.groups,[['hero-title','second']]);
  assert.deepEqual([...selectGroups(model,['second'])],['second','hero-title']);
  assert.equal(model.objects,base.objects);
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  assert.throws(()=>validate({...model,groups:[['second'],['hero-title','second']]}),/组合/);
  assert.throws(()=>validate({...model,groups:[['absent','second']]}),/组合/);
  assert.throws(()=>validate({...model,objects:[...model.objects,{...second,id:'fourth'}],groups:[['second','hero-title'],['second','fourth']]}),/组合/);
  const trimmed=withoutObjects(model,new Set(['hero-title']));
  assert.equal(Object.hasOwn(trimmed,'groups'),false);
  assert.deepEqual(trimmed.objects[0].from,{x:370,y:106});
  assert.deepEqual(regroup(model,new Set(['second','hero-title']),false),base);
});

test('shared transforms resize text and shape geometry from a common origin and preserve arrow anchors',()=>{
  const left={...original.objects[0],x:100,y:100,w:100,h:80,borderWidth:4};
  const right={...left,id:'second',x:300,y:200};
  const line={...arrow,to:{target:right.id,side:'left'}};
  const base={...original,objects:[left,right,line]};
  const ids=new Set(base.objects.map(o=>o.id));
  assert.deepEqual(selectionBounds(base.objects,ids),{x:100,y:100,w:300,h:180});
  const moved=transformSelection(base.objects,ids,{dx:50,dy:60});
  assert.deepEqual([moved[0].x,moved[0].y,moved[1].x,moved[1].y],[150,160,350,260]);
  assert.deepEqual(moved[2],line);
  const scaled=transformSelection(base.objects,ids,{ratio:1.5});
  assert.deepEqual([scaled[0].w,scaled[0].h,scaled[0].size,scaled[0].borderWidth,scaled[1].x],[150,120,45,6,400]);
  assert.deepEqual(arrowGeometry(scaled[2],scaled).to,{x:400,y:310});
  assert.equal(arrowGeometry(scaled[2],scaled).from.x,250);
  for(const options of [{ratio:0},{dx:-9999,dy:-9999},{ratio:100,dx:9999,dy:9999}]){
    validate({...base,objects:transformSelection(base.objects,ids,options)});
  }
  assert.deepEqual(boxHits(base.objects,{x:225,y:163,w:7,h:10}),[line.id]);
  assert.deepEqual(boxHits(base.objects,{x:209,y:202,w:10,h:10}),[]);
});

test('free group resizing clamps independently and preserves styles, picture settings and anchors',()=>{
  const picture={...defaults,id:'pic',type:'rect',x:100,y:100,w:120,h:60,image:'x',imageFit:'stretch',borderWidth:4};
  const shape={...defaults,id:'shape',type:'shape',shape:'chevron',x:280,y:160,w:80,h:60};
  const fixed={...defaults,id:'fixed',type:'rect',x:800,y:350};
  const link={...arrow,from:{x:160,y:140},to:{target:'shape',side:'left'}};
  const outside={...link,id:'outside',from:{target:'fixed',side:'left'},to:{target:'pic',side:'right'}};
  const objects=[picture,shape,fixed,link,outside], ids=new Set(['pic','shape','connector']);
  const resized=transformSelection(objects,ids,{scaleX:1.5,scaleY:.5});
  assert.deepEqual(resized[0],{...picture,w:180,h:30});
  assert.deepEqual(resized[1],{...shape,x:370,y:130,w:120,h:30});
  assert.deepEqual(resized[3],{...link,from:{x:190,y:120}});
  assert.strictEqual(resized[2],fixed);
  assert.strictEqual(resized[4],outside);
  assert.deepEqual(arrowGeometry(outside,resized).to,{x:280,y:115});
  const [small,wide]=[transformSelection(objects,ids,{scaleX:-2}),transformSelection(objects,ids,{scaleX:100,scaleY:-2})];
  assert.equal(small[1].w,24);
  assert.equal(small[0].h,60);
  assert.equal(wide[1].x+wide[1].w,1280);
  assert.equal(wide[1].h,24);
  const flat={...link,from:{x:10,y:50},to:{x:90,y:50}};
  assert.deepEqual(transformSelection([flat],new Set([flat.id]),{scaleX:2,scaleY:10})[0].to,{x:170,y:50});
});

test('shape presets round-trip and project the same closed silhouette in HTML, deck and PDF',()=>{
  for(const shape of Object.keys(shapePresets)){
    const o={...defaults,id:'shape',type:'shape',shape,fill:THEME.accent,borderWidth:3,text:'<标签>'};
    const model={...original,objects:[o]};
    const html=renderHTML(model);
    assert.deepEqual(readHTML(html,model.id),model);
    for(const projection of [html,renderDeckHTML([model],{embeddedFaces:'',licenses:''}),renderPDFSource([model],'')]){
      assert.ok(projection.includes(renderShape(o)));
      assert.ok(projection.includes('&lt;标签&gt;'));
    }
    assert.throws(()=>validate({...model,objects:[{...o,shape:'constructor'}]}),/图形样式/);
    assert.throws(()=>validate({...model,objects:[{...o,type:'rect'}]}),/字段/);
  }
});

test('one click can reveal a selection; changing, splitting and deleting cues preserves other steps',()=>{
  const second={...original.objects[0],id:'second',x:340};
  const base={...original,transition:'slide',objects:[original.objects[0],arrow,second],clickReveal:['hero-title',arrow.id]};
  const both=new Set(['hero-title','second']);
  const model=setReveal(base,both,'rise');
  assert.deepEqual(model.clickReveal,[arrow.id,{ids:['hero-title','second'],effect:'rise'}]);
  const changed=setReveal(model,both,'zoom');
  assert.deepEqual(changed.clickReveal,[arrow.id,{ids:['hero-title','second'],effect:'zoom'}]);
  assert.deepEqual(setReveal(changed,new Set(['second']),'').clickReveal.map(revealStep),[
    {ids:[arrow.id],effect:'fade'},{ids:['hero-title'],effect:'zoom'}]);
  assert.deepEqual(withoutObjects(changed,both).clickReveal,[arrow.id]);
  assert.throws(()=>validate({...model,clickReveal:[model.clickReveal[1],'second']}),/点击动画/);
  assert.throws(()=>validate({...model,clickReveal:[{ids:['second'],effect:'spin'}]}),/点击动画/);
  assert.deepEqual(readHTML(renderHTML(changed),id),changed);
  assert.doesNotMatch(renderPDFSource([changed],''),/data-(?:transition|reveal)=|aria-hidden=/);
});

test('annotations are scoped, versioned and persisted independently of source files',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-annotations-'));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  await writeFile(join(dir,folder,'section.md'),'fixture');
  await writeFile(join(dir,name),source);
  await writeFile(join(dir,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(join(dir,'STORYLINE.md'),story);
  let server;
  const start=async()=>{
    server=await makeServer(dir);server.listen(0,'127.0.0.1');await once(server,'listening');
    return `http://127.0.0.1:${server.address().port}`;
  };
  const stop=()=>new Promise(resolve=>server.close(resolve));
  t.after(async()=>{if(server?.listening)await stop();await rm(dir,{recursive:true,force:true});});
  let origin=await start();
  const url=()=>`${origin}/api/pages/${id}/annotations`;
  const post=(body,site=origin)=>fetch(url(),{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const add={op:'add',objectId:'hero-title',objectLabel:'标题',view:'source',sourceRevision:revision(source),body:'请复核。'};
  assert.deepEqual(await (await fetch(url())).json(),{version:1,threads:[]});
  assert.equal((await post(add,'https://other.invalid')).status,403);
  assert.equal((await post({...add,body:'  '})).status,400);
  assert.equal((await post({...add,objectId:'missing'})).status,409);
  assert.equal((await post({...add,sourceRevision:revision('obsolete')})).status,409);
  const added=await post(add);
  assert.equal(added.status,201);
  const {threads:[thread]}=await added.json();
  assert.deepEqual(thread.anchor,{pageId:id,objectId:'hero-title',objectLabel:'标题'});
  assert.deepEqual(thread.base,{view:'source',sourceRevision:revision(source)});
  assert.match(thread.id,/^[0-9a-f-]{36}$/);
  const replies=await Promise.all(['同意。','已核对。'].map(body=>post({op:'reply',id:thread.id,body})));
  assert.deepEqual(replies.map(res=>res.status),[200,200]);
  const resolved=await post({op:'status',id:thread.id,status:'resolved'});
  const expected=await resolved.json();
  assert.equal(expected.threads[0].status,'resolved');
  assert.equal(expected.threads[0].messages.length,3);
  assert.equal((await fetch(`${origin}/.runtime/reviews/${id}.json`)).status,404);
  await stop();origin=await start();
  assert.deepEqual(await (await fetch(url())).json(),expected);
  assert.equal(await readFile(join(dir,name),'utf8'),source);
});

test('page writeback accepts a 66 MB image-heavy payload and rejects one byte more',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-page-capacity-'));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  await writeFile(join(dir,folder,'section.md'),'fixture');
  await writeFile(join(dir,name),source);
  await writeFile(join(dir,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(join(dir,'STORYLINE.md'),story);
  const server=await makeServer(dir);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
  const origin='http://127.0.0.1:'+server.address().port;
  const picture=pngData.replace(/={1,2}$/,'').padEnd(rasterDataLimit-2,'A');
  const model={...original,objects:Array.from({length:257},(_,index)=>({...rasterObject,id:'image-'+index,image:picture}))};
  const raw=JSON.stringify(model);
  assert.equal(pageBodyLimit,66_000_000);
  assert.ok(Buffer.byteLength(raw)>65_000_000&&Buffer.byteLength(raw)<pageBodyLimit);
  const body=Buffer.alloc(pageBodyLimit+1,32);
  body.write(raw);
  const put=bytes=>fetch(origin+'/api/pages/'+id,{method:'PUT',
    headers:{Origin:origin,'Content-Type':'application/json','If-Match':'"'+revision(source)+'"'},body:bytes});
  const oversized=await put(body);
  assert.equal(oversized.status,413);
  await oversized.body.cancel();
  assert.equal(await readFile(join(dir,name),'utf8'),source);
  const saved=await put(body.subarray(0,pageBodyLimit));
  assert.equal(saved.status,200);
  const result=await saved.json();
  assert.equal(result.model.objects.length,257);
  assert.equal(result.model.objects.at(-1).image,picture);
  assert.equal(result.revision,revision(await readFile(join(dir,name),'utf8')));
});

test('loopback API: task receipt, guarded atomic write, competing writer 412, backup and static route allowlist',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-'));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  await writeFile(join(dir,folder,'section.md'),'fixture');
  await writeFile(join(dir,name),source);
  await writeFile(join(dir,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(join(dir,'STORYLINE.md'),story);
  await mkdir(join(dir,'workbench')); await writeFile(join(dir,'workbench','index.html'),'fixture');
  const server=await makeServer(dir); server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  const origin=`http://127.0.0.1:${server.address().port}`, url=`${origin}/api/pages/${id}`;
  const catalog=await (await fetch(`${origin}/api/manifest`)).json();
  const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(catalog.studio_version,version);assert.equal(catalog.version,manifest.version);
  const get=await fetch(url), etag=get.headers.get('etag');
  assert.match(get.headers.get('content-security-policy'),/img-src 'self' data:/);
  const info=await get.json();assert.equal(info.file,name);assert.equal(info.absolute_file,await realpath(join(dir,name)));assert.equal(etag,`"${info.revision}"`);
  assert.equal(info.modified_at,(await stat(join(dir,name))).mtime.toISOString());
  const hdr={'Content-Type':'application/json',Origin:origin};
  const pdf=(models,originHeader=origin)=>fetch(`${origin}/api/pdf`,{method:'POST',headers:{...hdr,Origin:originHeader},body:JSON.stringify(models)});
  assert.equal((await pdf([info.model],'https://elsewhere.invalid')).status,403);
  assert.equal((await pdf([])).status,400);
  assert.equal((await pdf([{...info.model,id:'other-page'}])).status,400);
  const request=await fetch(`${url}/requests`,{method:'POST',headers:hdr,body:JSON.stringify({base_revision:info.revision,edit_id:'hero-title',goal:'精简示例'})});
  assert.equal(request.status,201);const task=await request.json();
  assert.deepEqual(await (await fetch(`${origin}/api/requests/${task.id}`)).json(),task);
  const sameRequest=await fetch(`${url}/requests`,{method:'POST',headers:hdr,body:JSON.stringify({goal:task.goal,edit_id:task.edit_id,base_revision:task.base_revision})});
  assert.equal(sameRequest.status,201);assert.deepEqual(await sameRequest.json(),task);
  assert.equal((await readdir(join(dir,'.runtime','requests'))).length,1);
  assert.deepEqual(JSON.parse(await readFile(join(dir,'.runtime','requests',task.id+'.json'),'utf8')),task);
  assert.equal((await fetch(`${origin}/.runtime/requests/${task.id}.json`)).status,404);
  const put=(model,overrides={})=>fetch(url,{method:'PUT',headers:{...hdr,'If-Match':etag,...overrides},body:JSON.stringify(model)});
  assert.equal((await put(info.model,{Origin:'https://elsewhere.invalid'})).status,403);
  assert.equal((await put(info.model,{'If-Match':''})).status,428);
  assert.equal((await put({...info.model,background:'url(https://example.invalid)'})).status,400);
  const sync=(site=origin)=>fetch(`${origin}/api/context/sync`,{method:'POST',headers:{Origin:site}});
  assert.equal((await sync('https://elsewhere.invalid')).status,403);
  await assert.rejects(stat(join(dir,facts)),{code:'ENOENT'});
  const ws=await openWorkspace(dir);
  await ws.locked(async()=>assert.equal((await sync()).status,409));
  for(const changed of [true,false]){
    const res=await sync();assert.equal(res.status,200);
    assert.deepEqual(await res.json(),{changed,pending_count:1});
  }
  assert.equal(await readFile(join(dir,name),'utf8'),source);
  assert.equal(await readFile(join(dir,'STORYLINE.md'),'utf8'),story);
  assert.deepEqual(await readdir(join(dir,'.runtime','context')),['PAGE-FACTS.md']);
  await writeFile(join(dir,'STORYLINE.md'),'# Misaligned');
  assert.equal((await sync()).status,409);
  await writeFile(join(dir,'STORYLINE.md'),story);
  const models=['first','second'].map(label=>({...info.model,notes:label,objects:[
    {...info.model.objects[0],text:`— ${label}`,href:`https://example.org/${label}`},arrow,rasterObject]}));
  const receipts=await Promise.all(models.map(m=>put(m)));
  assert.deepEqual(receipts.map(r=>r.status).sort(),[200,412]);
  const winner=receipts.findIndex(r=>r.status===200), html=await readFile(join(dir,name),'utf8');
  assert.equal(html,renderHTML(models[winner]));
  assert.equal((await receipts[winner].json()).context_synced,true);
  assert.match(await readFile(join(dir,facts),'utf8'),/16:9 · 1280×720/);
  assert.equal((await fetch(`${origin}/${facts}`)).status,404);
  const mtime=(await stat(join(dir,name))).mtimeMs;
  assert.equal((await put(models[winner])).status,200);
  assert.equal((await stat(join(dir,name))).mtimeMs,mtime);
  assert.equal((await readdir(join(dir,'.runtime','history'))).length,1);
  assert.equal(await readFile(join(dir,'.runtime','history',`${id}.${info.revision.slice(7)}.html`),'utf8'),source);
  assert.equal((await fetch(`${url}/requests`,{method:'POST',headers:hdr,body:JSON.stringify({base_revision:info.revision,edit_id:'hero-title',goal:'旧请求'})})).status,412);
});

test('configured export writes standalone drafts to the selected directory without replacing files or source',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-export-'));
  const root=join(dir,'项目'), dest=join(dir,'交付 目录');
  await mkdir(join(root,folder,'pages'),{recursive:true});
  await writeFile(join(root,folder,'section.md'),'fixture');
  await writeFile(join(root,name),source);
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(manifest));
  await mkdir(join(root,'workbench','fonts'),{recursive:true});
  for(const [,font,license] of fontAssets){
    await writeFile(join(root,'workbench','fonts',font),'fixture');
    await writeFile(join(root,'workbench','fonts',license),'fixture license');
  }
  await assert.rejects(makeServer(root,{exportRoot:dest}),/目录不存在/);
  await mkdir(dest);
  const server=await makeServer(root,{exportRoot:dest});
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  const post=(model,site=origin)=>fetch(`${origin}/api/html`,{method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify(model)});
  const absDest=await realpath(dest);
  const catalog=await (await fetch(`${origin}/api/manifest`)).json();
  assert.equal(catalog.export_root,absDest);
  const draft={...original,transition:'fade',clickReveal:['hero-title'],objects:[{...original.objects[0],text:'未写回的草稿'},rasterObject]};
  assert.equal((await post(draft,'https://elsewhere.invalid')).status,403);
  assert.equal((await post({...draft,clickReveal:['absent']})).status,400);
  assert.equal((await post({...draft,id:'../escape'})).status,404);
  const outputs=await Promise.all([post(draft),post(draft)]);
  assert.deepEqual(outputs.map(r=>r.status),[201,201]);
  const [a,b]=await Promise.all(outputs.map(async r=>(await r.json()).file));
  assert.notEqual(a,b);
  assert.deepEqual((await readdir(dest)).map(file=>join(absDest,file)).sort(),[a,b].sort());
  const bytes=await readFile(a,'utf8');
  assert.match(bytes,/data:font\/woff2;base64,/);
  assert.match(bytes,/fixture license/);
  assert.match(bytes,/未写回的草稿/);
  assert.ok(bytes.includes(`<img src="${pngData}" alt="照片说明 &lt;示例&gt;"`));
  assert.equal(bytes,await readFile(b,'utf8'));
  assert.equal(source,await readFile(join(root,name),'utf8'));
  const conditional=(payload,path='html')=>fetch(`${origin}/api/${path}?scope=selected&delivery=root`,{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload),
  });
  const second={...original,id:'p02-fixture',title:'第二页'};
  const secondFile=`${folder}/pages/${second.id}.html`;
  await writeFile(join(root,secondFile),renderHTML(second));
  const expanded=structuredClone(manifest);
  expanded.sections[0].pages.push({id:second.id,title:second.title,file:secondFile});
  const manifestText=JSON.stringify(expanded);
  await writeFile(join(root,'deck.manifest.json'),manifestText);
  const selection={models:[draft,second],manifest_revision:revision(manifestText)};
  assert.equal((await conditional({...selection,models:[]},'pdf')).status,400);
  assert.equal((await conditional({...selection,models:[draft,draft]})).status,400);
  assert.equal((await conditional({...selection,models:[{...draft,id:'p03-unregistered'}]})).status,400);
  assert.equal((await conditional({...selection,manifest_revision:catalog.manifest_revision})).status,409);
  const exported=await conditional({...selection,models:[second,draft]});
  assert.equal(exported.status,201);
  const delivered=(await exported.json()).file;
  assert.equal(delivered.startsWith(`${absDest}/slides-selection-`),true);
  assert.equal(delivered.endsWith('.html'),true);
  const document=await readFile(delivered,'utf8');
  assert.deepEqual([...document.matchAll(/data-page-id="([^"]+)"/g)].map(match=>match[1]),[second.id,id]);
  assert.match(document,/未写回的草稿/);
  assert.match(document,/data:font\/woff2;base64,/);
  assert.equal(source,await readFile(join(root,name),'utf8'));
  await rename(dest,`${dest}-old`);
  await mkdir(dest);
  assert.equal((await post(draft)).status,409);
  assert.equal((await conditional(selection)).status,409);
  assert.deepEqual(await readdir(dest),[]);
});

test('hex colors are shared with the editor and the ID whitelist stays in force',()=>{
  for(const background of ['#Ab01fF','#000000']){
    assert.equal(isHexColor(background),true);
    assert.equal(readHTML(renderHTML({...original,background}),id).background,background);
  }
  for(const background of ['#abc','#11223344','red','color(display-p3 1 0 0)','#123456 ',null]){
    assert.equal(isHexColor(background),false);
    assert.throws(()=>validate({...original,background}),/页面属性/);
  }
  assert.throws(()=>validate({...original,objects:[{...original.objects[0],id:'hero-title" ]'}]}),/对象字段/);
});

test('CLI HTML directory publishing diagnoses incomplete, different and obstructed output without replacing files',async t=>{
  const root=await mkdtemp(join(tmpdir(),'html-studio-cli-dest-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dest=join(root,'交付 目录'), marker=join(dest,'export-manifest.json');
  const files=new Map([['fixture.html','page'],['fonts/fixture.woff2','font']]);
  const index={format:'html-pages-v1',title:'Fixture',files:[...files].map(([path,bytes])=>({path,sha256:revision(bytes)}))};
  assert.equal(await publishHTMLDirectory(dest,files,index),true);
  const before=await stat(marker);
  assert.equal(await publishHTMLDirectory(dest,files,index),false);
  assert.equal((await stat(marker)).mtimeMs,before.mtimeMs);
  assert.equal((await stat(marker)).ino,before.ino);
  await assert.rejects(publishHTMLDirectory(dest,files,{...index,title:'Other'}),/完成清单与本次导出不一致/);
  await rename(join(dest,'fonts','fixture.woff2'),join(dest,'font-backup'));
  await assert.rejects(publishHTMLDirectory(dest,files,index), /fonts\/fixture\.woff2 缺失/);
  await writeFile(join(dest,'fonts','fixture.woff2'),'changed');
  await assert.rejects(publishHTMLDirectory(dest,files,index), /fonts\/fixture\.woff2 的哈希不匹配/);
  assert.equal(await readFile(join(dest,'fonts','fixture.woff2'),'utf8'),'changed');
  const existing=join(root,'user-data');await mkdir(existing);await writeFile(join(existing,'other'),'untouched');
  await assert.rejects(publishHTMLDirectory(existing,files,index), /export-manifest\.json 缺失/);
  assert.deepEqual(await readdir(existing),['other']);
  assert.equal(await readFile(join(existing,'other'),'utf8'),'untouched');
  await assert.rejects(publishHTMLDirectory(join(existing,'other'),files,index), /已存在且不是目录/);

  const partial=join(root,'partial');
  const blocked=new Map([['fixture.html','already published'],['fonts','not a directory'],['fonts/example','blocked']]);
  await assert.rejects(publishHTMLDirectory(partial,blocked,index), e=>{
    assert.ok(e.message.includes(partial));
    assert.match(e.message,/写入 fonts\/example 时失败：[\s\S]*(EEXIST|ENOTDIR)[\s\S]*另选目录重试/);
    return true;
  });
  assert.deepEqual((await readdir(partial)).sort(),['fixture.html','fonts']);
  await assert.rejects(publishHTMLDirectory(partial,files,index), /export-manifest\.json 缺失/);
  assert.equal(await readFile(join(partial,'fixture.html'),'utf8'),'already published');
});

test('PDF logs the failure stage and safe process fields, not paths, command, or stderr',async t=>{
  const root=await mkdtemp(join(tmpdir(),'html-studio-pdf-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const log=t.mock.method(console,'error',()=>{});
  const findBrowser=()=>'/private/sensitive/browser';
  const failure=async(opts,status,expected)=>{
    await assert.rejects(exportPDF(root,[original],opts),{
      status,message:{501:'未找到本机 PDF 渲染器。',500:'本机 PDF 渲染准备失败。',503:'本机 PDF 渲染失败。'}[status],
    });
    assert.deepEqual(log.mock.calls.at(-1).arguments,[`[PDF] ${expected}`]);
  };
  await failure({findBrowser:()=>null},501,'stage=renderer-not-found');
  await failure({findBrowser:()=>{throw Object.assign(new Error('private app path'),{code:'EACCES'});}},501,'stage=find-renderer code=EACCES');
  await failure({findBrowser},500,'stage=prepare-fonts code=ENOENT');
  await mkdir(join(root,'workbench','fonts'),{recursive:true});
  for(const [,font] of fontAssets)await writeFile(join(root,'workbench','fonts',font),'fixture');
  const err=Object.assign(new Error('private command/path'),{code:'EACCES',stderr:'private stderr'});
  await failure({findBrowser,execute:()=>{throw err;}},503,'stage=run-renderer code=EACCES');
  await failure({findBrowser,execute:()=>{throw {...err,code:19,signal:'SIGTERM'};}},503,'stage=run-renderer exit=19 signal=SIGTERM');
  await failure({findBrowser,execute:()=>{}},503,'stage=read-output code=ENOENT');
  const produce=bytes=>async (_browser,args)=>writeFile(args.find(a=>a.startsWith('--print-to-pdf=')).slice('--print-to-pdf='.length),bytes);
  await failure({findBrowser,execute:produce('not a PDF')},503,'stage=invalid-pdf');
  assert.equal((await exportPDF(root,[original],{findBrowser,execute:produce('%PDF-fixture')})).toString(),'%PDF-fixture');
  assert.equal(log.mock.callCount(),7);
});

test('object alignment handles all six modes, preserves groups, and follows connector anchors',()=>{
  const a={...defaults,id:'a',type:'rect',x:40,y:80,w:80,h:40};
  const b={...a,id:'b',x:180,y:140,w:40,h:60};
  const ids=new Set(['a','b']);
  const group={objects:[a,b],groups:[['a','b']]};
  for(const [mode,axis,expected] of [
    ['left','x',[40,40]],['center','x',[90,110]],['right','x',[140,180]],
    ['top','y',[80,80]],['middle','y',[120,110]],['bottom','y',[160,140]],
  ])assert.deepEqual(alignSelection(group,ids,mode).map(o=>o[axis]),expected,mode);
  assert.deepEqual(group.groups,[['a','b']]);
  const c={...a,id:'c',x:250,y:30};
  const arrow={id:'link',type:'arrow',stroke:THEME.accent,strokeWidth:3,from:{target:'a',side:'right'},to:{x:230,y:160}};
  const mixed={objects:[a,b,c,arrow],groups:[['a','b','link']]};
  const aligned=alignSelection(mixed,new Set(['a','b','c','link']),'top');
  assert.deepEqual(aligned.slice(0,3).map(o=>[o.x,o.y,o.w,o.h]),[[40,30,80,40],[180,90,40,60],[250,30,80,40]]);
  assert.deepEqual(aligned[3].from,arrow.from);
  assert.deepEqual(aligned[3].to,{x:230,y:110});
  assert.equal(alignSelection({objects:[a,arrow]},new Set(['a','link']),'bottom')[1],arrow);
  assert.deepEqual(mixed.objects,[a,b,c,arrow]);
});

test('page alignment uses page dimensions and translates a full group without stretching it',()=>{
  const a={...defaults,id:'a',type:'rect',x:40,y:80,w:80,h:40};
  const b={...a,id:'b',x:180,y:140,w:40,h:60};
  const group={objects:[a,b],groups:[['a','b']]};
  assert.deepEqual(alignSelection({objects:[a]},new Set(['a']),'center','page').map(o=>o.x),[600]);
  assert.deepEqual(alignSelection(group,new Set(['a','b']),'center','page').map(o=>[o.x,o.y]),[[550,80],[690,140]]);
  const portrait={objects:[a],format:'a6'};
  assert.equal(alignSelection(portrait,new Set(['a']),'bottom','page')[0].y,pageSize('a6').h-a.h);
  const single={objects:[a]};
  assert.equal(alignSelection(single,new Set(['a']),'left'),single.objects);
});

test('distribution pins outer units, uses equal edge gaps, and rejects impossible or undersized cases',async()=>{
  const {distributeSelection}=await import('../workbench/selection.mjs');
  const a={...defaults,id:'a',type:'rect',x:40,y:80,w:80,h:40};
  const b={...a,id:'b',x:180,y:140,w:40,h:60};
  const c={...a,id:'c',x:330,y:330,w:110,h:40};
  const ids=new Set(['a','b','c']);
  const model={objects:[c,a,b]};
  assert.deepEqual(distributeSelection(model,ids,'x').map(o=>o.x),[330,40,205]);
  assert.deepEqual(distributeSelection(model,ids,'y').map(o=>o.y),[330,80,195]);
  assert.equal(distributeSelection(model,new Set(['a','b']),'x'),model.objects);
  const crowded={objects:[a,{...b,x:48},{...c,x:60}]};
  assert.equal(distributeSelection(crowded,ids,'x'),crowded.objects);
  const member={...b,id:'member',x:200,w:30};
  const grouped={objects:[a,b,c,member],groups:[['b','member']]};
  assert.deepEqual(distributeSelection(grouped,new Set([...ids,'member']),'x').map(o=>o.x),[40,200,330,220]);
  assert.deepEqual(grouped.groups,[['b','member']]);
});

test('smart drag snaps independently, excludes selected members, and releases with hysteresis',async()=>{
  const {snapMove}=await import('../workbench/selection.mjs');
  const a={...defaults,id:'a',type:'rect',x:602,y:123,w:80,h:40};
  const b={...a,id:'b',x:80,y:120};
  const member={...a,id:'member',x:602,y:123};
  const ids=new Set(['a','member']), model={objects:[a,b,member]}, frame=selectionBounds(model.objects,ids);
  const move=(dx,dy,scale=1,locked)=>snapMove(model,ids,frame,{dx,dy},scale,locked);
  assert.deepEqual(move(0,0),{dx:-2,dy:-3,guides:{x:640,y:120}});
  assert.deepEqual(move(18,9),{dx:18,dy:9,guides:{}});
  assert.deepEqual(move(5,0,1,{x:640}),{dx:-2,dy:-3,guides:{x:640,y:120}});
  assert.deepEqual(move(7,0,1,{x:640}),{dx:7,dy:-3,guides:{y:120}});
  assert.deepEqual(move(5,0,.5),{dx:-2,dy:-3,guides:{x:640,y:120}});
  assert.deepEqual(move(-600,-121),{dx:-602,dy:-123,guides:{x:0,y:0}});
});

test('smart drag honors page geometry and rounds half-pixel centers without exceeding bounds',async()=>{
  const {snapMove}=await import('../workbench/selection.mjs');
  const {w,h}=pageSize('a5');
  const a={...defaults,id:'a',type:'rect',x:w-27,y:h-24,w:25,h:24};
  const b={...a,id:'b',x:w-57,y:h-93,w:30,h:25};
  const ids=new Set(['a']), model={format:'a5',objects:[a,b]};
  const move=(dx,dy)=>snapMove(model,ids,a,{dx,dy},1);
  assert.deepEqual(move(99,99),{dx:2,dy:0,guides:{x:w,y:h}});
  const result=move(-29,-68.5);
  const moved=transformSelection(model.objects,ids,result,a,pageSize('a5'))[0];
  assert.equal(moved.x,w-57);assert.equal(moved.y,h-92);
  assert.deepEqual(result.guides,{x:w-57,y:h-80.5});
});

test('outline API saves guarded section metadata and keeps persisted page and storyline order aligned',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-outline-'));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  await writeFile(join(dir,folder,'section.md'),'fixture');
  const portraitSource=renderHTML({...original,format:'a5'});
  await writeFile(join(dir,name),portraitSource);
  const manifestFile=join(dir,'deck.manifest.json'), storyFile=join(dir,'STORYLINE.md');
  await writeFile(manifestFile,JSON.stringify(manifest));
  const baseline='# Fixture\n\n| Page | Content | Role |\n|---|---|---|\n| `'+id+'` | A | First page |\n\nUnchanged editorial text.\n';
  await writeFile(storyFile,baseline);
  const server=await makeServer(dir);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  const origin=`http://127.0.0.1:${server.address().port}`;
  const getManifest=async()=>await (await fetch(`${origin}/api/manifest`)).json();
  let current=await getManifest();
  const patch=(op,expected=current.manifest_revision)=>fetch(`${origin}/api/outline`,{method:'PATCH',headers:{Origin:origin,'Content-Type':'application/json','If-Match':`"${expected}"`},body:JSON.stringify(op)});
  const edit=async op=>{const res=await patch(op);assert.equal(res.status,200,`failed ${op.op}`);current=await res.json();return current.affected;};
  const band={text:'Shared <header>',align:'right',size:18,color:'#065fa9'};
  const pageBands={header:band,footer:{...band,text:''}};
  assert.equal((await patch({op:'page-bands',pageBands:{...pageBands,header:{...band,align:'invalid'}}})).status,400);
  await edit({op:'page-bands',pageBands});
  assert.deepEqual(current.pageBands,pageBands);
  for(const projection of [
    renderDeckHTML([original],{title:'Fixture',embeddedFaces:'',pageBands}),
    renderPDFSource([original],'',pageBands)
  ]){
    assert.match(projection,/<header class="deck-header" style="[^"]*text-align:right[^"]*">Shared &lt;header&gt;<\/header>/);
    assert.doesNotMatch(projection,/<footer class="deck-footer"/);
  }
  const positioned={header:{...band,align:'left',x:15,y:12},footer:{...band,text:'Footer',align:'center',x:35,y:8}};
  assert.equal((await patch({op:'page-bands',pageBands:{...positioned,footer:{...positioned.footer,x:96}}})).status,400);
  await edit({op:'page-bands',pageBands:positioned});
  assert.deepEqual(current.pageBands,positioned);
  assert.match(renderPDFSource([original],'',positioned),/<header class="deck-header" style="position:absolute;top:12%;left:15%;right:5%/);
  assert.match(renderPDFSource([original],'',positioned),/<footer class="deck-footer" style="position:absolute;bottom:8%;left:0%;right:30%/);
  assert.equal(await readFile(storyFile,'utf8'),baseline);
  await edit({op:'page-bands',pageBands:{...pageBands,header:{...band,text:''}}});
  assert.equal(current.pageBands,undefined);
  assert.equal((await patch({op:'remove-section',section})).status,409);
  const stale=current.manifest_revision, newSection=await edit({op:'add-section',title:'New section'});
  assert.equal((await patch({op:'rename-section',section:newSection,title:'Oops'},stale)).status,412);
  await edit({op:'rename-section',section:newSection,title:'Renamed'});
  const manifestMtime=(await stat(manifestFile)).mtimeMs;
  await edit({op:'rename-section',section:newSection,title:'Renamed'});
  assert.equal((await stat(manifestFile)).mtimeMs,manifestMtime);
  const sectionFile=join(dir,current.sections[1].context); assert.match(await readFile(sectionFile,'utf8'),/分节说明/);
  const extra=await edit({op:'add-section',title:'Empty section'});
  const extraFile=join(dir,current.sections[2].context);
  await edit({op:'remove-section',section:extra});
  assert.equal(current.sections.length,2); assert.equal(await readFile(extraFile,'utf8'),'# 分节说明\n');
  const added=await edit({op:'add-page',section,title:'Second | Page'});
  const addedInNewSection=await edit({op:'add-page',section:newSection,title:'Other section'});
  assert.equal((await patch({op:'move-page',section,page:added,target:addedInNewSection,after:false})).status,400);
  assert.equal((await patch({op:'remove-section',section:newSection})).status,409);
  const addedResponse=await fetch(`${origin}/api/pages/${added}`);
  assert.equal(addedResponse.status,200);
  const addedPage=await addedResponse.json();
  assert.equal(addedPage.model.format,'a5');
  assert.ok(addedPage.model.objects[0].w<pageSize('a5').w);
  const request=await fetch(`${origin}/api/pages/${added}/requests`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({edit_id:'page-heading',goal:'Update heading',base_revision:addedPage.revision})});
  assert.equal(request.status,201);
  assert.deepEqual((await request.json()).page_size,{width:pageSize('a5').w,height:pageSize('a5').h});
  const ws=await openWorkspace(dir);
  await ws.locked(()=>updateContext(ws,{review:id}));
  assert.match(await readFile(join(dir,facts),'utf8'),new RegExp(`${id}.*与上次复核一致`));
  await edit({op:'move-page',section,page:added,target:id,after:false});
  assert.deepEqual((await getManifest()).sections[0].pages.map(p=>p.id),[added,id]);
  const storyline=await readFile(storyFile,'utf8');
  assert.deepEqual([...storyline.matchAll(/^\| `([^`]+)` \|/gm)].map(m=>m[1]),[added,id,addedInNewSection]);
  assert.match(storyline,/Second &#124; Page/);assert.match(storyline,/Unchanged editorial text/);
  assert.equal(await readFile(join(dir,name),'utf8'),portraitSource);
  const index=await readFile(join(dir,facts),'utf8');
  assert.deepEqual([...index.matchAll(/^\| \d+ \| `([^`]+)`/gm)].map(m=>m[1]),[added,id,addedInNewSection]);
  assert.match(index,/A5 纵向/);
  assert.match(index,new RegExp(`${id}.*页面内容或编排有变`));
  assert.ok((await readdir(join(dir,'.runtime','history'))).some(file=>file.startsWith('storyline.')));
  await writeFile(storyFile,baseline);
  assert.equal((await patch({op:'move-page',section,page:id,target:added,after:false})).status,409);
  assert.deepEqual((await getManifest()).sections[0].pages.map(p=>p.id),[added,id]);
  const remove={op:'remove-page',section,page:added};
  assert.equal((await patch(remove)).status,409,'malformed storyline must block deletion');
  await writeFile(storyFile,storyline);
  assert.equal((await patch(remove,stale)).status,412);
  assert.equal((await patch({...remove,section:newSection})).status,404);
  const bytes=await readFile(join(dir,addedPage.file),'utf8');
  assert.equal(await edit(remove),added);
  assert.equal(current.context_synced,true);
  assert.equal((await fetch(`${origin}/api/pages/${added}`)).status,404);
  await assert.rejects(stat(join(dir,addedPage.file)),{code:'ENOENT'});
  assert.equal(await readFile(join(dir,'.runtime','history',`${added}.${addedPage.revision.slice(7)}.html`),'utf8'),bytes);
  const orderedIds=txt=>[...txt.matchAll(/`([a-z][a-z0-9-]*)`/gm)].map(m=>m[1]);
  assert.deepEqual(orderedIds(await readFile(storyFile,'utf8')),[id,addedInNewSection]);
  assert.deepEqual([...((await openWorkspace(dir)).pages.keys())],[id,addedInNewSection]);
  assert.equal((await readFile(join(dir,facts),'utf8')).includes(added),false);
  const sourcePath=join(dir,name), destinationPath=join(dir,'sections',newSection,'pages',`${id}.html`);
  const crossMove={op:'move-page',section,page:id,target_section:newSection,target:addedInNewSection,after:true};
  const originalMtime=(await stat(sourcePath)).mtimeMs;
  await writeFile(destinationPath,'既有文件');
  assert.equal((await patch(crossMove)).status,409,'destination must never be overwritten');
  assert.equal(await readFile(destinationPath,'utf8'),'既有文件');
  assert.equal(await readFile(sourcePath,'utf8'),portraitSource);
  await rename(destinationPath,join(dir,'collision-fixture.txt'));
  assert.equal((await patch(crossMove,stale)).status,412);
  await edit(crossMove);
  assert.deepEqual(current.sections.map(s=>s.pages.map(p=>p.id)),[[],[addedInNewSection,id]]);
  assert.deepEqual(orderedIds(await readFile(storyFile,'utf8')),[addedInNewSection,id]);
  assert.equal(await readFile(destinationPath,'utf8'),portraitSource);
  assert.equal((await stat(destinationPath)).mtimeMs,originalMtime);
  await assert.rejects(stat(sourcePath),{code:'ENOENT'});
  const movedPage=await (await fetch(`${origin}/api/pages/${id}`)).json();
  assert.equal(movedPage.revision,revision(portraitSource));
  assert.equal(movedPage.context,current.sections[1].context);
  assert.match(await readFile(join(dir,facts),'utf8'),new RegExp(id+'.*'+newSection));
  const batch={op:'move-pages',first:addedInNewSection,last:id,target_section:section,target:null,after:true};
  const earlierPath=join(dir,folder,'pages',`${addedInNewSection}.html`);
  const earlierOriginal=join(dir,'sections',newSection,'pages',`${addedInNewSection}.html`);
  const beforeBatch=await readFile(manifestFile,'utf8'), beforeBatchStory=await readFile(storyFile,'utf8');
  assert.equal((await patch({...batch,first:id,last:addedInNewSection})).status,400);
  assert.equal((await patch(batch,stale)).status,412);
  await writeFile(sourcePath,'后一个目标已存在');
  assert.equal((await patch(batch)).status,409);
  assert.equal(await readFile(sourcePath,'utf8'),'后一个目标已存在');
  await assert.rejects(stat(earlierPath),{code:'ENOENT'});
  assert.ok((await stat(earlierOriginal)).isFile());
  assert.equal(await readFile(destinationPath,'utf8'),portraitSource);
  assert.equal(await readFile(manifestFile,'utf8'),beforeBatch);
  assert.equal(await readFile(storyFile,'utf8'),beforeBatchStory);
  await rename(sourcePath,join(dir,'batch-collision-fixture.txt'));
  await edit(batch);
  assert.deepEqual(current.sections.map(s=>s.pages.map(p=>p.id)),[[addedInNewSection,id],[]]);
  assert.deepEqual(orderedIds(await readFile(storyFile,'utf8')),[addedInNewSection,id]);
  assert.equal((await stat(sourcePath)).mtimeMs,originalMtime);
  assert.equal(await readFile(sourcePath,'utf8'),portraitSource);
  await edit({op:'remove-page',section,page:addedInNewSection});
  assert.equal((await patch({op:'remove-page',section,page:id})).status,409);
  assert.equal(await readFile(join(dir,name),'utf8'),portraitSource);
});


test('context sync is idempotent, detects source and editorial changes separately, and never edits narrative',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-context-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  const contextFile=join(dir,folder,'section.md'), storyFile=join(dir,'STORYLINE.md');
  const pageFile=join(dir,name), index=join(dir,facts), privateNote='PRIVATE SPEAKER NOTES';
  await writeFile(contextFile,'# Fixture\n');
  await writeFile(storyFile,story);
  await writeFile(join(dir,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(pageFile,source);
  const ws=await openWorkspace(dir), sync=opts=>ws.locked(()=>updateContext(ws,opts));
  const check=()=>updateContext(ws,{check:true});
  assert.deepEqual(await check(),{current:false,pending:[id]});
  await assert.rejects(stat(join(dir,'.runtime')), {code:'ENOENT'});
  assert.deepEqual(await sync(),{current:true,changed:true,pending:[id]});
  const before=await stat(index);
  assert.deepEqual(await sync(),{current:true,changed:false,pending:[id]});
  assert.equal((await stat(index)).mtimeMs,before.mtimeMs);
  await assert.rejects(sync({review:'missing'}),/复核页不存在/);
  assert.deepEqual((await sync({review:id})).pending,[]);

  const a5={...original,format:'a5',objects:[{...original.objects[0],color:'#FF0000',x:75}]};
  const save=async model=>ws.save(id,`"${(await ws.read(id)).revision}"`,model);
  assert.equal((await save(a5)).context_synced,true);
  assert.deepEqual(await check(),{current:true,pending:[]});
  assert.match(await readFile(index,'utf8'),/A5 纵向/);

  const changed={...a5,objects:[{...a5.objects[0],text:'Revised visible content'}]};
  await writeFile(pageFile,renderHTML(changed)); // editor outside the service
  assert.deepEqual(await check(),{current:false,pending:[id]});
  await sync();
  assert.match(await readFile(index,'utf8'),/页面内容或编排有变/);
  assert.equal(await readFile(storyFile,'utf8'),story);
  await sync({review:id});
  const editedStory=story.replace('First page','Reframed opening');
  await writeFile(storyFile,editedStory);
  await sync();
  assert.match(await readFile(index,'utf8'),/叙事文档有变/);
  await sync({review:id});
  await writeFile(contextFile,'# Changed section purpose\n');
  assert.deepEqual(await check(),{current:false,pending:[id]});
  const result=await save({...changed,title:'[fake](https://example.net) | <b>\nrow',notes:privateNote});
  const markdown=await readFile(index,'utf8');
  assert.equal(result.context_synced,true);
  assert.match(markdown,/页面内容或编排、叙事文档均有变/);
  assert.match(markdown,/&#91;fake&#93;/);
  assert.doesNotMatch(markdown,/https:\/\/example\.net|<b>|Revised visible content|PRIVATE SPEAKER NOTES/);
  assert.ok(!markdown.includes(dir));
  assert.equal(await readFile(storyFile,'utf8'),editedStory);
  assert.equal(await readFile(contextFile,'utf8'),'# Changed section purpose\n');
});

test('a context refresh failure does not undo a published page or backup',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'html-studio-context-failure-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,folder,'pages'),{recursive:true});
  await writeFile(join(dir,folder,'section.md'),'# Fixture\n');
  await writeFile(join(dir,'deck.manifest.json'),JSON.stringify(manifest));
  await writeFile(join(dir,name),source);
  await writeFile(join(dir,'STORYLINE.md'),'# Broken outline\n');
  const warn=t.mock.method(console,'warn',()=>{}), ws=await openWorkspace(dir);
  const model={...original,title:'Published despite derived failure'};
  const saved=await ws.save(id,`"${revision(source)}"`,model);
  assert.equal(saved.context_synced,false);
  assert.equal((await ws.read(id)).html,renderHTML(model));
  assert.equal(await ws.historical(id,revision(source)),source);
  assert.match(warn.mock.calls[0].arguments[0],/源已保存.*context -- sync/);
  await writeFile(join(dir,'STORYLINE.md'),story);
  await ws.locked(()=>updateContext(ws));
  assert.match(await readFile(join(dir,facts),'utf8'),/Published despite derived failure/);
});

test('source footnotes are safe native links and round-trip with editable text',()=>{
  const model=structuredClone(original), o=model.objects[0];
  o.text='— 来源 <tag>';o.href='https://example.org/p?a=1&b="quoted"';
  const html=renderHTML(model,{embeddedFaces:'/* test fonts */'});
  assert.ok(html.includes('href="https://example.org/p?a=1&amp;b=&quot;quoted&quot;"'));
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('新标签页打开'));
  assert.doesNotMatch(html,/tabindex="-1"|<tag>/);
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  for(const href of ['javascript:alert(1)','data:text/html,x','http://example.org','//example.org','https:///example.org','https://a@example.org','https://@example.org','https://example.org/a b','https://example.org/\npath','https://']){
    o.href=href;assert.throws(()=>validate(model),/HTTPS/,href);
  }
  o.href='';assert.doesNotMatch(renderHTML(model),/<a class="source-link"/);
});

test('bounded raster data is editable geometry, persisted, and projected into HTML and print',()=>{
  const model={...original,objects:[...original.objects,structuredClone(rasterObject)]};
  const image=model.objects.at(-1);
  const entity=renderHTML(model), print=renderPDFSource([model],'');
  for(const html of [entity,print]){
    assert.ok(html.includes(`<img src="${pngData}" alt="照片说明 &lt;示例&gt;" draggable="false"`));
    assert.match(html,/object-fit:contain/);
  }
  assert.match(print,/img-src data:/);
  const moved=transformSelection(model.objects,new Set([image.id]),{dx:20,dy:30});
  assert.equal(moved.at(-1).x,image.x+20);
  assert.deepEqual(readHTML(renderHTML({...model,objects:moved}),id).objects.at(-1),{...image,x:80,y:190});
  for(const value of ['https://example.org/photo.png','data:image/svg+xml;base64,AAAA','data:image/jpeg;base64,iVBORw0KGgo=','data:image/png;base64,iVBORw0KGgo=\n',pngData+'Q'.repeat(256000)]){
    image.image=value;assert.throws(()=>validate(model),/本地 PNG\/JPEG/);
  }
  image.image=pngData;image.text=' ';assert.throws(()=>validate(model),/替代文本/);
  image.text='照片';image.type='text';assert.throws(()=>validate(model),/字段/);
});


test('page background embeds only bounded raster data and shares the static projection',()=>{
  const model={...original,backgroundImage:pngData,backgroundFit:'contain'};
  const html=renderHTML(model);
  assert.deepEqual(readHTML(html,id),model);
  const projection=html.match(/<section class="slide"[^>]+>/)[0];
  assert.match(projection,/background-size:contain;background-position:center;background-repeat:no-repeat/);
  for(const output of [renderPDFSource([model],''),renderDeckHTML([model],{title:'Deck',embeddedFaces:'',licenses:''})]){
    assert.ok(output.includes(projection));
    assert.match(output,/img-src data:/);
  }
  assert.match(renderHTML({...original,backgroundImage:pngData}),/background-size:cover/);
  assert.doesNotMatch(renderHTML(original),/background-image/);
  for(const url of ['https://example.invalid/photo.png','data:image/svg+xml;base64,AAAA',pngData+'A'.repeat(256_000)]){
    assert.throws(()=>validate({...original,backgroundImage:url}),/背景图片须/);
  }
  assert.throws(()=>validate({...original,backgroundFit:'contain'}),/填充方式/);
  assert.throws(()=>validate({...model,backgroundFit:'stretch'}),/填充方式/);
});

test('dashed connectors can omit the arrowhead without moving the endpoint',()=>{
  const connector={...arrow,lineOnly:true,dashed:true};
  const model={...original,objects:[...original.objects,connector]};
  const {line,to}=arrowGeometry(connector,model.objects);
  assert.deepEqual([line.x2,line.y2],[to.x,to.y]);
  assert.match(renderHTML(model),/stroke-dasharray="6 5"/);
  assert.deepEqual(readHTML(renderHTML(model),id),model);
  assert.throws(()=>validate({...model,objects:[...original.objects,{...connector,dashed:'true'}]}),/箭头样式/);
});

test('elbow connector routes, hit tests, and exports the same orthogonal path',()=>{
  const connector={...arrow,from:{x:100,y:100},to:{x:500,y:300},elbow:25};
  const model={...original,objects:[...original.objects,connector]};
  assert.equal(arrowGeometry(connector,model.objects).hitPath,'M 100 100 L 200 100 L 200 300 L 500 300');
  assert.deepEqual(boxHits([connector],{x:195,y:195,w:10,h:10}),[connector.id]);
  assert.deepEqual(boxHits([connector],{x:295,y:195,w:10,h:10}),[]);
  const html=renderHTML(model);
  assert.match(html,/<path d="M 100 100 L 200 100 L 200 300 L 482 300"/);
  for(const output of [renderPDFSource([model],''),renderDeckHTML([model],{title:'Deck',embeddedFaces:'',licenses:''})])
    assert.ok(output.includes('d="M 100 100 L 200 100 L 200 300 L 482 300"'));
  assert.deepEqual(readHTML(html,id),model);
  for(const elbow of [0,100,1.5,'25'])assert.throws(()=>validate({...model,objects:[{...connector,elbow}]}),/箭头样式/);
  assert.throws(()=>validate({...model,objects:[{...connector,lineOnly:true,doubleHead:true}]}),/箭头样式/);
  const aligned={...connector,to:{x:100,y:300}};
  assert.match(arrowGeometry(aligned,[aligned]).hitPath,/^M 100 100 L 100 300$/);
});

test('straight and elbow connectors support plain, single and double arrowheads',()=>{
  for(const elbow of [undefined,50])for(const heads of ['none','single','double']){
    const connector={...arrow,from:{x:100,y:100},to:{x:500,y:300},...(elbow?{elbow}:{}),...(heads==='none'?{lineOnly:true}:heads==='double'?{doubleHead:true}:{})};
    const model={...original,objects:[connector]};
    const html=renderHTML(model), svg=html.match(/<svg xmlns=[\s\S]*?<\/svg>/)[0];
    // The legacy plain straight line retains its existing degenerate head markup.
    assert.equal((svg.match(/<polygon /g)||[]).length,heads==='double'?2:heads==='none'&&elbow?0:1);
    assert.deepEqual(readHTML(html,id),model);
  }
});

test('review identity survives a workspace move but is not copied from the template',async()=>{
  const {reviewIdentity}=await import('./review.mjs');
  const root=await mkdtemp(join(tmpdir(),'studio-review-'));
  try{
    const a=join(root,'a'), b=join(root,'b'), fresh=join(root,'fresh');
    await Promise.all([mkdir(a),mkdir(fresh)]);
    assert.equal(await reviewIdentity(a,false),null);
    const id=await reviewIdentity(a,true);
    assert.match(id,/^[a-f0-9-]{36}$/);
    await rename(a,b);
    assert.equal(await reviewIdentity(b,false),id);
    assert.notEqual(await reviewIdentity(fresh,true),id);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('review snapshots are immutable from the caller and distinguish drafts sharing a source',async()=>{
  const {freezeReviewPage,reviewPage}=await import('../workbench/review.mjs');
  const basis={view:'draft',sourceRevision:revision(source),sourceModifiedAt:null};
  const draft=structuredClone(original);
  draft.notes='Never embed these notes';
  const frozen=freezeReviewPage(draft,basis);
  draft.objects[0].text='Later draft';
  const [old,next]=await Promise.all([reviewPage(frozen),reviewPage(freezeReviewPage(draft,basis))]);
  assert.equal(frozen.model.objects[0].text,original.objects[0].text);
  assert.equal(old.sourceModifiedAt,null);
  assert.equal(old.sourceRevision,next.sourceRevision);
  assert.notEqual(old.fingerprint,next.fingerprint);
  assert.doesNotMatch(JSON.stringify(old),/Never embed these notes|sections\//);
  assert.deepEqual(old.objects,[{id:'hero-title',label:'测试页'}]);
});

test('portable review HTML puts only the approved snapshot map in an inert, limited block',async()=>{
  const {renderReviewHTML}=await import('../workbench/review-html.mjs');
  const {freezeReviewPage,reviewPage,parseReviewFile,reviewVersion}=await import('../workbench/review.mjs');
  const model={...original,notes:'INTERNAL SPEAKER NOTES'};
  const snapshot=freezeReviewPage(model,{view:'draft',sourceRevision:revision(source)});
  const page=await reviewPage(snapshot);
  const uuid='dc44c809-2390-4ac2-a456-e67810a5f18d';
  const feedback={version:reviewVersion,workspaceId:uuid,pages:[page],seeds:[],operations:[
    {op:'add',id:uuid,threadId:uuid,pageId:id,objectId:null,createdAt:'2026-12-10T00:00:00.000Z',body:'</script><img onerror="bad()">'}
  ]};
  const options={title:'Review',embeddedFaces:'',licenses:''};
  const html=await renderReviewHTML([snapshot],options,feedback);
  assert.deepEqual(parseReviewFile(html),feedback);
  assert.doesNotMatch(html,/INTERNAL SPEAKER NOTES|slide-model|<img onerror/);
  assert.match(html,/script-src 'sha256-/);
  assert.match(html,/data-edit-id="hero-title"/);
  assert.throws(()=>parseReviewFile(html+html),/唯一/);
  assert.throws(()=>parseReviewFile(JSON.stringify({...feedback,pages:[{...page,file:'/private/model.html'}]})),/页映射/);
  assert.throws(()=>parseReviewFile(JSON.stringify({...feedback,operations:[{...feedback.operations[0],body:'x'.repeat(2001)}]})),/批注数据/);
  assert.throws(()=>parseReviewFile(JSON.stringify({data:'x'.repeat(2_000_000)})),/2 MB/);
  await assert.rejects(renderReviewHTML([freezeReviewPage(model,{view:'source',sourceRevision:revision(source)})],
    options,feedback),/页映射/);
});

test('review imports merge independently, reject stale previews, and archive missing pages without changing sources',async t=>{
  const {reviewIdentity,processReview,reviewArchive}=await import('./review.mjs');
  const {pageAnnotations}=await import('./annotations.mjs');
  const {freezeReviewPage,reviewPage,reviewVersion}=await import('../workbench/review.mjs');
  const {randomUUID}=await import('node:crypto');
  const root=await mkdtemp(join(tmpdir(),'studio-return-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,folder,'pages'),{recursive:true});
  await Promise.all([[name,source],[`${folder}/section.md`,'# Fixture'],['deck.manifest.json',JSON.stringify(manifest)],['STORYLINE.md',story]].map(([file,bytes])=>writeFile(join(root,file),bytes)));
  const ws=await openWorkspace(root), workspaceId=await reviewIdentity(root,true);
  const current=await ws.read(id), basis={view:'source',sourceRevision:current.revision,sourceModifiedAt:current.modifiedAt};
  const deletedModel={...original,id:'deleted-page',title:'已删页'};
  const maps=[await reviewPage(freezeReviewPage(original,basis)),await reviewPage(freezeReviewPage(deletedModel,{...basis,sourceRevision:revision(renderHTML(deletedModel))}))];
  const createdAt='2026-12-10T01:00:00.000Z';
  const add=(pageId,objectId,body,uuid=randomUUID())=>({id:uuid,threadId:uuid,op:'add',pageId,objectId,body,createdAt});
  const first=add(id,'hero-title','原对象反馈');
  const orphan=add(deletedModel.id,null,'缺页反馈');
  const packet={version:reviewVersion,workspaceId,pages:maps,seeds:[],operations:[first,orphan]};
  const preview=p=>processReview(ws,p);
  const confirm=(p,v)=>processReview(ws,p,v.pages.filter(p=>p.canApply).map(({id,ticket})=>({id,ticket})));
  let pending=await preview(packet);
  assert.deepEqual(pending.pages.map(p=>p.location),['current','deleted-page']);
  assert.equal((await pageAnnotations(ws,id)).threads.length,0);
  assert.equal((await preview({...packet,workspaceId:randomUUID()})).foreign,true);
  const changed=renderHTML({...original,objects:[]});
  await writeFile(join(root,name),changed);
  await assert.rejects(confirm(packet,pending),e=>e.status===409);
  assert.equal((await pageAnnotations(ws,id)).threads.length,0);
  pending=await preview(packet);
  assert.equal(pending.pages[0].location,'older');
  assert.equal(pending.pages[0].operations[0].missingObject,true);
  assert.deepEqual((await confirm(packet,pending)).pages.map(p=>p.status),['saved','saved']);
  assert.equal((await reviewArchive(ws,deletedModel.id)).threads[0].messages[0].body,'缺页反馈');
  assert.deepEqual(await reviewArchive(ws),['deleted-page']);
  assert.equal((await preview(packet)).pages[0].operations[0].result,'duplicate');
  // A restored page keeps its previous offline feedback and operation IDs.
  const restoredFile=`${folder}/pages/${deletedModel.id}.html`;
  await writeFile(join(root,restoredFile),renderHTML(deletedModel));
  const restoredManifest=structuredClone(manifest);
  restoredManifest.sections[0].pages.push({id:deletedModel.id,title:deletedModel.title,file:restoredFile});
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(restoredManifest));
  const restored=await openWorkspace(root);
  assert.deepEqual(await reviewArchive(restored),[]);
  assert.equal((await pageAnnotations(restored,deletedModel.id)).threads[0].messages[0].body,'缺页反馈');
  assert.equal((await preview(packet)).pages[1].operations[0].result,'duplicate');
  // Existing split archives are read through both stores exactly once on the next save.
  const doc=await pageAnnotations(restored,deletedModel.id);
  const legacyThread=structuredClone(doc.threads[0]);
  legacyThread.messages.push({id:randomUUID(),body:'旧归档分支',createdAt});
  legacyThread.status='resolved';legacyThread.statusUpdatedAt='2026-12-10T02:00:00.000Z';legacyThread.statusVersion=randomUUID();
  legacyThread.statusHistory=[legacyThread.statusVersion];
  const legacyPath=join(await restored.runtime('reviews'),`.archive-${deletedModel.id}.json`);
  const legacyBytes=JSON.stringify({...doc,threads:[legacyThread]});
  await writeFile(legacyPath,legacyBytes);
  const merged=await pageAnnotations(restored,deletedModel.id,{op:'reply',id:legacyThread.id,body:'恢复后回复'});
  assert.equal(merged.threads[0].status,'resolved');
  assert.deepEqual(merged.threads[0].messages.map(m=>m.body),['缺页反馈','旧归档分支','恢复后回复']);
  assert.deepEqual(await pageAnnotations(restored,deletedModel.id),merged);
  assert.equal(await readFile(legacyPath,'utf8'),legacyBytes);
  // Confirmation must not analyze an unchecked page.
  const selectedOnly={...packet,operations:[add(id,null,'所选页'),add(deletedModel.id,null,'未选页')]};
  const selection=await preview(selectedOnly);
  await writeFile(join(root,restoredFile),'<!doctype html><p>临时不可读取</p>');
  assert.deepEqual((await processReview(ws,selectedOnly,selection.pages.slice(0,1).map(({id,ticket})=>({id,ticket})))).pages,
    [{id,status:'saved'}]);
  await writeFile(join(root,'deck.manifest.json'),JSON.stringify(manifest));
  assert.equal((await reviewArchive(await openWorkspace(root),deletedModel.id)).threads[0].messages.at(-1).body,'恢复后回复');
  const event=(op,fields)=>({id:randomUUID(),threadId:first.id,pageId:id,createdAt,op,...fields});
  const close=event('status',{expected:first.id,status:'resolved'});
  const reopen=event('status',{expected:close.id,status:'open'});
  const alice={...packet,operations:[event('reply',{body:'Alice'}),close,reopen]};
  const bob={...packet,operations:[event('reply',{body:'Bob'}),event('status',{expected:first.id,status:'resolved'})]};
  await confirm(alice,await preview(alice));
  assert.deepEqual((await preview(alice)).pages[0].operations.map(o=>o.result),['duplicate','duplicate','duplicate']);
  const beforeBob=await preview(bob);
  assert.deepEqual(beforeBob.pages[0].operations.map(o=>o.result),['apply','status-conflict']);
  await confirm(bob,beforeBob);
  const [thread]=(await pageAnnotations(ws,id)).threads;
  assert.equal(thread.status,'open');
  assert.deepEqual(thread.messages.map(m=>m.body),['原对象反馈','Alice','Bob']);
  assert.equal(await readFile(join(root,name),'utf8'),changed);
  assert.equal(await readFile(join(root,'deck.manifest.json'),'utf8'),JSON.stringify(manifest));
  assert.equal(await readFile(join(root,'STORYLINE.md'),'utf8'),story);
  await assert.rejects(stat(join(root,'.runtime','sop')),{code:'ENOENT'});
});

test('picture effects are non-destructive and shared by HTML and print',()=>{
  const crop={x:10,y:5,w:60,h:40,sourceW:100,sourceH:50};
  const effects={mask:'ellipse',transparency:30,contrast:120,brightness:110,saturation:80,blur:4};
  for(const options of [{},{crop},{crop,imageFit:'stretch'}]){
    const object={...rasterObject,...options,imageEffects:effects}, model={...original,objects:[object]};
    assert.deepEqual(readHTML(renderHTML(model),id),model);
    for(const output of [renderHTML(model),renderDeckHTML([model],{title:'Effects',embeddedFaces:''}),renderPDFSource([model],'')]){
      assert.match(output,/clip-path:ellipse\(50% 50%\)/);
      assert.match(output,/filter:brightness\(110%\) contrast\(120%\) saturate\(80%\) blur\(4px\) opacity\(70%\)/);
      assert.ok(output.includes(rasterObject.image));
    }
  }
  for(const imageEffects of [{mask:'url(#fake)'},{blur:25},{contrast:'120'},{transparency:-1},{brightness:Infinity},{unused:0}]){
    assert.throws(()=>validate({...original,objects:[{...rasterObject,imageEffects}]}),/图片效果/);
  }
});

test('paragraph lists preserve literal text, soft breaks, marks and unchanged suffixes',()=>{
  const text='甲😀\r\n续行\n乙<丙>\n普通';
  const object={...original.objects[0],text,textList:[{at:0,mode:'number'},{at:5,mode:'soft'},{at:8,mode:'number'}],
    textWeights:[{start:1,end:3,bold:true}],textColors:[{start:9,end:12,color:'#c62828'}]};
  const model={...original,objects:[object]};
  const html=renderHTML(model);
  assert.deepEqual(editorTextFields(editorDocument(object),object),object);
  assert.deepEqual(readHTML(html,id),model);
  assert.match(html,/<ol[^>]*><li>甲<span style="font-weight:700">😀<\/span><br>续行<\/li><li>乙<span style="color:#c62828">&lt;丙&gt;<\/span><\/li><\/ol><div>普通<\/div>/);
  assert.match(renderPDFSource([model],''),/<ol[^>]*><li>/);
  assert.deepEqual(replaceObjectText(object,'新增'+text).textList,[{at:0,mode:'number'},{at:7,mode:'soft'},{at:10,mode:'number'}]);
  assert.throws(()=>validate({...model,objects:[{...object,textList:[{at:1,mode:'bullet'}]}]}),/文字列表/);
  assert.throws(()=>validate({...model,objects:[{...object,textList:[{at:0,mode:'soft'}]}]}),/文字列表/);
});
