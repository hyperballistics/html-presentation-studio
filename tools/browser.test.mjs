import assert from 'node:assert/strict';
import {test, before, after} from 'node:test';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {makeServer} from './serve.mjs';
import {revision} from './workspace.mjs';
import {defaults, pageSize, readHTML, renderHTML, THEME} from '../workbench/model.mjs';

const first='p01-browser', second='p02-browser', section='01-browser';
const folder=`sections/${section}`, pageFile=id=>`${folder}/pages/${id}.html`;
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZi8AAAAASUVORK5CYII=';
const box=(id,x,y,w,h,extra={})=>({...defaults,id,type:'rect',x,y,w,h,...extra});
const source={id:first,title:'浏览器回归源页',background:THEME.paper,notes:'',objects:[
  box('picture',180,160,140,100,{text:'示例图片',image}),
  box('label',410,320,160,60,{text:'组合文字'}),
  box('edge',1130,610,150,110,{text:'贴边对象'}),
  {id:'connector',type:'arrow',stroke:THEME.accent,strokeWidth:3,from:{target:'picture',side:'right'},to:{target:'edge',side:'left'}},
],groups:[['picture','label','connector']]};
const target={id:second,title:'浏览器回归目标页',background:THEME.paper,notes:'',format:'a6',objects:[]};
const pages=[source,target];
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.STUDIO_TEST_CHROMIUM||undefined});});
after(async()=>{await browser?.close();});

function regression(name,run,{extraSection=[],setup,exportDirectory=false,liveAutosave=false,testPageLimit}={}){
  test(name,{timeout:60_000},async()=>{
    const root=await mkdtemp(join(tmpdir(),'html-studio-browser-'));
    const contexts=[], errors=[];
    let server;
    try{
      const groups=[[section,'回归测试',pages],...(extraSection.length?[['02-export','扩展分节',extraSection]]:[])];
      const sections=[];
      await cp(new URL('../workbench/',import.meta.url),join(root,'workbench'),{recursive:true});
      for(const [id,title,models] of groups){
        const dir=`sections/${id}`, context=`${dir}/section.md`;
        await mkdir(join(root,dir,'pages'),{recursive:true});
        await writeFile(join(root,context),`# ${title}\n`);
        const entries=[];
        for(const model of models){
          const file=`${dir}/pages/${model.id}.html`;
          await writeFile(join(root,file),renderHTML(model));
          entries.push({id:model.id,title:model.title,file});
        }
        sections.push({id,title,context,pages:entries});
      }
      await writeFile(join(root,'deck.manifest.json'),JSON.stringify({version:1,title:'Browser regression',sections}));
      await writeFile(join(root,'STORYLINE.md'),'# 回归测试\n\n| Page | Content | Role |\n|---|---|---|\n'+
        [...pages,...extraSection].map(({id,title})=>`| \`${id}\` | ${title} | 测试 |`).join('\n')+'\n');
      await setup?.(root);
      const exportRoot=exportDirectory?join(root,'exports'):undefined;
      if(exportRoot)await mkdir(exportRoot);
      server=await makeServer(root,{exportRoot});server.listen(0,'127.0.0.1');await once(server,'listening');
      const open=async()=>{
        const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});
        contexts.push(context);context.setDefaultTimeout(6000);
        await context.tracing.start({screenshots:true,snapshots:true});
        const page=await context.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        // Existing editing regressions inspect persisted bytes immediately; cadence is tested with
        // real scheduling and Playwright's clock in the settings regressions.
        if(!liveAutosave)await page.addInitScript(()=>{
          const schedule=window.setTimeout.bind(window);
          window.setTimeout=(fn,delay,...args)=>fn?.name==='saveScheduledDraft'?queueMicrotask(fn):schedule(fn,delay,...args);
        });
        // Exercise capacity recovery below the browser's localStorage quota.
        if(testPageLimit)await page.route('**/model.mjs',async route=>{
          const response=await route.fetch();
          const model=await response.text();
          await route.fulfill({response,body:model.replace(/pageBodyLimit=[\d_]+/, 'pageBodyLimit='+testPageLimit)});
        });
        await page.goto(`http://127.0.0.1:${server.address().port}`);
        await page.locator(`[data-page="${first}"][aria-current="page"]`).waitFor();
        await page.locator('#save-status').getByText('与源文件一致').waitFor();
        await page.evaluate(()=>document.fonts.ready.then(()=>true));
        return page;
      };
      await run({root,open});
      assert.deepEqual(errors,[]);
    }catch(e){
      const artifacts=resolve('output','browser-tests',name);
      try{
        await mkdir(artifacts,{recursive:true});
        for(const [i,context] of contexts.entries()){
          await context.tracing.stop({path:join(artifacts,`trace-${i+1}.zip`)});
        }
        console.error(`Browser failure traces: ${artifacts}`);
      }catch(traceError){console.error(`Could not save browser traces: ${traceError.message}`);}
      throw e;
    }finally{
      try{await Promise.all(contexts.map(c=>c.close()));}
      finally{
        if(server?.listening)await new Promise(resolve=>server.close(resolve));
        await rm(root,{recursive:true,force:true});
      }
    }
  });
}
const el=(page,id)=>page.locator(`#${id}`);
const layer=(page,id)=>page.locator(`#layers [data-layer="${id}"]`);
const layers=page=>page.locator('#layers [data-layer]');
const selected=page=>page.locator('#layers [aria-pressed="true"]');
const waitStatus=(page,text)=>el(page,'save-status').getByText(text,{exact:true}).waitFor();
const draft=(page,id)=>page.evaluate(id=>Object.entries(localStorage)
  .filter(([key])=>key.startsWith('html-studio:v1:')&&key.endsWith(`:${id}`))
  .map(([,value])=>JSON.parse(value).model)[0],id);
const saved=(root,id)=>readFile(join(root,pageFile(id)),'utf8');
async function go(page,id){
  await page.locator(`[data-page="${id}"]`).click();
  await page.locator(`[data-page="${id}"][aria-current="page"]`).waitFor();
}
async function drag(page,from,to){
  await page.mouse.move(...from);await page.mouse.down();await page.mouse.move(...to,{steps:8});
}

regression('studio-settings-logo-theme-and-languages',async({open})=>{
  const page=await open(), logo=el(page,'studio-settings-toggle'), settings=el(page,'studio-settings');
  const stage=el(page,'slide'), panel=el(page,'right-panel-title');
  const background=node=>node.evaluate(e=>getComputedStyle(e).backgroundColor);
  const slideColor=await background(stage), light=await background(page.locator('.topbar'));
  await logo.focus();await page.keyboard.press('Enter');
  assert.equal(await settings.isVisible(),true);
  await el(page,'settings-dark').check();
  assert.notEqual(await background(page.locator('.topbar')),light);
  assert.equal(await background(stage),slideColor);
  await el(page,'settings-language').selectOption('zh-Hant');
  assert.equal(await page.locator('html').getAttribute('lang'),'zh-Hant');
  assert.equal(await panel.textContent(),'屬性');
  await el(page,'settings-language').selectOption('en');
  assert.equal(await panel.textContent(),'Properties');
  assert.equal((await el(page,'select-export').textContent()).trim(),'Selective Export');
  assert.equal(await el(page,'save-status').textContent(),'Matches source');
  assert.equal(await el(page,'page-title').textContent(),source.title);
  assert.match(await el(page,'insert-line-style').locator('option').first().textContent(),/Straight Line/);
  await page.setViewportSize({width:375,height:812});
  const bounds=await settings.boundingBox();
  assert.ok(bounds.x>=0&&bounds.x+bounds.width<=375&&bounds.y+bounds.height<=812);
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),375);
  if(process.env.STUDIO_SETTINGS_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_SETTINGS_SCREENSHOT.replace(/\.png$/,'-mobile.png')});
  await page.setViewportSize({width:1440,height:900});
  await page.keyboard.press('Escape');
  assert.equal(await settings.isVisible(),false);
  await logo.click();await page.locator('.brand h1').click();
  assert.equal(await settings.isVisible(),false);
  await page.reload();
  await el(page,'save-status').getByText('Matches source',{exact:true}).waitFor();
  await logo.click();
  assert.equal(await el(page,'settings-dark').isChecked(),true);
  assert.equal(await el(page,'settings-language').inputValue(),'en');
  await el(page,'settings-language').selectOption('zh-CN');
  assert.equal(await panel.textContent(),'属性');
  if(process.env.STUDIO_SETTINGS_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_SETTINGS_SCREENSHOT});
},{liveAutosave:true});

regression('studio-settings-autosave-timing-and-disabled-guard',async({root,open})=>{
  const page=await open(), sourceBytes=await saved(root,first);
  await page.clock.install();
  const logo=el(page,'studio-settings-toggle'), period=el(page,'settings-period'), enabled=el(page,'settings-autosave');
  await logo.click();
  assert.equal(await period.inputValue(),'30');
  await period.selectOption('10');await page.keyboard.press('Escape');
  await page.locator('.notes summary').click();
  const field=el(page,'notes');
  await field.fill('定时草稿');
  assert.equal(await draft(page,first),undefined);
  await page.clock.fastForward(10_000);
  assert.equal((await draft(page,first)).notes,'定时草稿');
  await field.fill('换页前保存');
  await el(page,'edit-next-page').click();
  await page.locator(`[data-page="${second}"][aria-current="page"]`).waitFor();
  assert.equal((await draft(page,first)).notes,'换页前保存');
  await go(page,first);
  await field.fill('刷新前保存');await page.reload();
  await waitStatus(page,'草稿已自动保存');
  await page.locator('.notes summary').click();
  assert.equal(await field.inputValue(),'刷新前保存');
  await logo.click();await enabled.uncheck();
  assert.equal(await period.isDisabled(),true);
  await page.keyboard.press('Escape');await field.fill('未保存修改');
  await page.clock.fastForward(310_000);
  assert.equal((await draft(page,first)).notes,'刷新前保存');
  page.once('dialog',d=>d.dismiss());
  await el(page,'edit-next-page').click();
  assert.equal(await el(page,'page-title').textContent(),source.title);
  assert.equal(await field.inputValue(),'未保存修改');
  page.once('dialog',d=>d.accept());
  await el(page,'edit-next-page').click();
  await page.locator(`[data-page="${second}"][aria-current="page"]`).waitFor();
  await go(page,first);
  assert.equal(await field.inputValue(),'刷新前保存');
  assert.equal(await saved(root,first),sourceBytes);
  await page.reload();await logo.click();
  assert.equal(await enabled.isChecked(),false);
  assert.equal(await period.inputValue(),'10');
  await page.keyboard.press('Escape');
  await page.locator('.notes summary').click();await field.fill('重新开启后保存');
  await logo.click();await enabled.check();await period.selectOption('300');await page.keyboard.press('Escape');
  await page.clock.fastForward(30_000);
  assert.equal((await draft(page,first)).notes,'刷新前保存');
  await page.clock.fastForward(270_000);
  assert.equal((await draft(page,first)).notes,'重新开启后保存');
  assert.equal(await saved(root,first),sourceBytes);
},{liveAutosave:true});

regression('annotation-toolbar-toggle-preserves-selection-and-unposted-text',async({open})=>{
  const page=await open(), toggle=el(page,'toggle-annotations');
  const properties=el(page,'properties'), notes=el(page,'annotations-panel');
  const heading=el(page,'right-panel-title'), body=el(page,'annotation-body');
  assert.equal(await heading.isVisible(),true);
  assert.equal(await heading.textContent(),'属性');
  await layer(page,'edge').click();
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  assert.equal(await properties.isVisible(),false);
  assert.equal(await notes.isVisible(),true);
  assert.equal(await heading.isVisible(),true);
  assert.equal(await heading.textContent(),'批注');
  assert.equal(await el(page,'right-panel').getByRole('tab').count(),0);
  assert.equal(await body.isVisible(),false);
  await el(page,'annotation-new').click();
  await body.fill('未发送的批注');
  await toggle.press('Enter');
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.equal(await notes.isVisible(),false);
  assert.equal(await properties.isVisible(),true);
  assert.equal(await heading.isVisible(),true);
  assert.equal(await heading.textContent(),'属性');
  assert.equal(await layer(page,'edge').getAttribute('aria-pressed'),'true');
  await toggle.press('Space');
  assert.equal(await body.inputValue(),'未发送的批注');
  await el(page,'toggle-right').click();
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.equal(await el(page,'annotation-new').isVisible(),false);
  await toggle.click();
  assert.equal(await notes.isVisible(),true);
  assert.equal(await body.inputValue(),'未发送的批注');
});

regression('page-and-object-annotations-stay-separate-from-drafts',async({root,open})=>{
  const page=await open(), edge=el(page,'slide').locator('.object[data-edit-id="edge"]');
  const panel=el(page,'annotations-panel'), body=el(page,'annotation-body'), target=el(page,'annotation-target');
  const list=el(page,'annotation-threads'), toggle=el(page,'toggle-annotations');
  const comment='请和上页术语保持一致。', reply='已核对。', literal='<b>整页批注</b>';
  await edge.click();await toggle.click();
  await el(page,'annotation-new').click();
  assert.equal(await target.inputValue(),'edge');
  await body.fill(comment);await el(page,'annotation-submit').click();
  await list.getByText(comment,{exact:true}).waitFor();
  await layer(page,'picture').click();
  const pin=el(page,'annotation-pins').getByRole('button',{name:/贴边对象/});
  await pin.click();
  await page.locator('#slide [data-edit-id="edge"].annotation-located').waitFor();
  assert.equal(await layer(page,'edge').getAttribute('aria-pressed'),'false');
  const locate=list.getByRole('button',{name:/定位对象：贴边对象/});
  await locate.click();
  assert.equal(await pin.getAttribute('aria-pressed'),'false');
  await locate.click();
  assert.equal(await pin.getAttribute('aria-pressed'),'true');
  await list.getByRole('button',{name:'回复',exact:true}).click();
  await body.fill(reply);await el(page,'annotation-submit').click();
  await list.getByText(reply,{exact:true}).waitFor();
  await list.getByRole('button',{name:'标记为已解决'}).click();
  await list.getByText(comment,{exact:true}).waitFor({state:'hidden'});
  await el(page,'annotation-filter').selectOption('all');
  await list.getByText(comment,{exact:true}).waitFor();
  await list.getByRole('button',{name:/定位对象：贴边对象/}).click();
  await list.getByRole('button',{name:'重新打开'}).click();
  await list.getByRole('button',{name:'标记为已解决'}).waitFor();
  await el(page,'annotation-new').click();
  await target.selectOption('');await body.fill(literal);await el(page,'annotation-submit').click();
  await list.getByText(literal,{exact:true}).waitFor();
  assert.equal(await draft(page,first),undefined);
  assert.equal(await saved(root,first),renderHTML(source));
  if(process.env.STUDIO_ANNOTATION_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_ANNOTATION_SCREENSHOT});
  await go(page,second);await list.getByText(comment,{exact:true}).waitFor({state:'hidden'});
  await go(page,first);await list.getByText(comment,{exact:true}).waitFor();
  await page.reload();await toggle.click();await list.getByRole('button',{name:/定位对象：贴边对象/}).click();
  await list.getByText(reply,{exact:true}).waitFor();
  await edge.click();await el(page,'delete').click();
  await list.getByText('原对象不存在',{exact:true}).waitFor();
  assert.equal(await list.getByText(comment,{exact:true}).isVisible(),true);
  await toggle.click();assert.equal(await panel.isVisible(),false);
  assert.equal(await el(page,'properties').isVisible(),true);
});

regression('copy-and-paste',async({root,open})=>{
  const page=await open();
  await layer(page,'edge').click();await el(page,'duplicate').click();
  const copy=(await draft(page,first)).objects.at(-1);
  assert.notEqual(copy.id,'edge');assert.deepEqual([copy.x,copy.y],[1112,592]);
  await el(page,'undo').click();assert.equal(await layers(page).count(),source.objects.length);

  await layer(page,'edge').click();await el(page,'copy-objects').click();
  await go(page,second);
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.page),second);
  await page.keyboard.press('ControlOrMeta+v');
  assert.equal((await draft(page,second)).objects[0].text,'贴边对象');
  await el(page,'undo').click();assert.equal(await layers(page).count(),0);

  await go(page,first);await layer(page,'picture').click();
  await page.keyboard.press('ControlOrMeta+c');
  await el(page,'clipboard-status').getByText('已复制 3 个对象，可切页粘贴。').waitFor();
  await go(page,second);await el(page,'paste-objects').click();
  const pasted=await draft(page,second);
  const [picture,label,connector]=pasted.objects;
  assert.equal(pasted.objects.length,3);
  assert.equal(picture.image,image);assert.equal(label.text,'组合文字');
  assert.deepEqual(pasted.groups,[[picture.id,label.id,connector.id]]);
  assert.deepEqual(connector.from,{target:picture.id,side:'right'});
  assert.deepEqual(Object.keys(connector.to).sort(),['x','y']);
  assert.ok(pasted.objects.every(o=>!source.objects.some(old=>old.id===o.id)));
  assert.ok(picture.x+picture.w<=pageSize('a6').w);
  assert.deepEqual(readHTML(await saved(root,first),first),source);
  assert.deepEqual(readHTML(await saved(root,second),second),target);
  await el(page,'undo').click();assert.equal(await layers(page).count(),0);
});

regression('copy-and-paste-whole-page',async({root,open})=>{
  const page=await open();
  await el(page,'copy-page').click();
  await el(page,'clipboard-status').getByText('已复制整页，可粘贴为新页。').waitFor();
  await el(page,'paste-page').click();
  await page.locator('#outline [data-page]').nth(2).waitFor();
  const copied=page.locator('#outline [aria-current="page"]');
  await copied.waitFor();
  const id=await copied.getAttribute('data-page');
  assert.notEqual(id,first,await el(page,'clipboard-status').textContent());
  assert.match(await copied.innerText(),/副本/);
  const pasted=readHTML(await saved(root,id),id);
  assert.equal(pasted.title,'浏览器回归源页 · 副本');
  assert.deepEqual(pasted.objects,source.objects);
  assert.deepEqual(pasted.groups,source.groups);
  assert.equal(await page.locator('#outline [data-page]').count(),3);
  await page.locator('#outline [data-page="'+id+'"]').press('ControlOrMeta+C');
  await el(page,'clipboard-status').getByText('已复制整页，可粘贴为新页。').waitFor();
  await el(page,'paste-page').click();
  await page.locator('#outline [data-page]').nth(3).waitFor();
  await page.locator('#outline [data-page="'+id+'"]').waitFor();
  assert.equal(await page.locator('#outline [data-page]').count(),4);
});

regression('copy-whole-page-from-focused-outline-entry',async({root,open})=>{
  const page=await open();
  const focused=page.locator('#outline [data-page="'+second+'"]');
  await focused.focus();
  await focused.press('ControlOrMeta+C');
  await el(page,'clipboard-status').getByText('已复制整页，可粘贴为新页。').waitFor();
  await el(page,'paste-page').click();
  await page.locator('#outline [data-page]').nth(2).waitFor();
  await el(page,'clipboard-status').getByText('已粘贴整页：浏览器回归目标页 · 副本。').waitFor();
  const copied=page.locator('#outline [aria-current="page"]');
  await copied.waitFor();
  const id=await copied.getAttribute('data-page');
  const pasted=readHTML(await saved(root,id),id);
  assert.notEqual(id,second);
  assert.equal(pasted.title,'浏览器回归目标页 · 副本');
  assert.equal(pasted.format,'a6');
  assert.deepEqual(pasted.objects,target.objects);
});

regression('canvas-context-menu-selection-and-keyboard',async({root,open})=>{
  const page=await open(), slide=el(page,'slide'), menu=el(page,'canvas-menu');
  const command=id=>menu.locator(`[data-command="${id}"]`);
  const object=id=>slide.locator(`[data-edit-id="${id}"]`);
  const bounds=await slide.boundingBox();
  const point=(x,y)=>[bounds.x+x*bounds.width/1280,bounds.y+y*bounds.height/720];
  const rightClick=async(x,y)=>{
    await page.mouse.click(...point(x,y),{button:'right'});
    await menu.waitFor({state:'visible'});
  };
  await drag(page,point(24,24),point(1275,715));await page.mouse.up();
  assert.equal(await selected(page).count(),4);
  await rightClick(1200,660);
  assert.equal(await selected(page).count(),4);
  assert.equal(await command('crop-image').isVisible(),false);
  await page.waitForFunction(()=>document.activeElement?.dataset.command==='group-selection');
  if(process.env.STUDIO_MENU_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_MENU_SCREENSHOT});
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.command),'ungroup-selection');
  await page.keyboard.press('ArrowRight');
  assert.equal(await draft(page,first),undefined);
  await page.keyboard.press('Home');await page.keyboard.press('Enter');
  await menu.waitFor({state:'hidden'});
  assert.deepEqual((await draft(page,first)).groups,[source.objects.map(o=>o.id)]);
  await page.keyboard.press('Shift+F10');
  await command('ungroup-selection').click();
  assert.equal((await draft(page,first)).groups,undefined);
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual((await draft(page,first)).groups,[source.objects.map(o=>o.id)]);
  await page.keyboard.press('ControlOrMeta+z');
  await layer(page,'picture').click();
  await rightClick(1200,660);
  assert.deepEqual(await selected(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.layer)),['edge']);
  await command('raise').click();
  assert.equal((await draft(page,first)).objects.at(-1).id,'edge');
  await rightClick(1200,660);
  assert.equal(await command('raise').isDisabled(),true);
  await page.keyboard.press('Escape');
  const handle=slide.locator('.resize');
  await handle.press('Shift+F10');
  await command('lower').focus();
  await page.keyboard.press('Enter');
  assert.equal(await handle.evaluate(node=>node===document.activeElement),true);
  await page.keyboard.press('Shift+F10');
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await rightClick(1200,660);
  await command('duplicate').click();
  assert.equal(await layers(page).count(),5);
  await slide.press('Shift+F10');
  await command('delete').click();
  assert.equal(await layers(page).count(),4);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await layers(page).count(),5);
  await page.keyboard.press('ControlOrMeta+z');
  await rightClick(1200,660);
  await command('copy-objects').click();
  await go(page,second);
  await slide.click({button:'right'});
  await command('paste-objects').click();
  assert.equal((await draft(page,second)).objects[0].text,'贴边对象');
  await slide.press('Shift+F10');
  await page.keyboard.press('Escape');
  assert.equal(await menu.isVisible(),false);
  assert.equal(await slide.evaluate(node=>node===document.activeElement),true);
  assert.equal(await selected(page).count(),1);
  await slide.press('Shift+F10');
  await page.keyboard.press('Tab');
  assert.equal(await menu.isVisible(),false);

  await go(page,first);
  await object('edge').dblclick();
  const editor=slide.locator('.inline-editor');
  await editor.waitFor();
  assert.equal(await editor.evaluate(node=>node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}))),true);
  assert.equal(await menu.isVisible(),false);
  assert.equal(await editor.isVisible(),true);
  assert.deepEqual(readHTML(await saved(root,first),first),source);
});

regression('canvas-context-menu-image-actions-and-viewport',async({open})=>{
  const page=await open(), slide=el(page,'slide'), menu=el(page,'canvas-menu');
  const command=id=>menu.locator(`[data-command="${id}"]`);
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  const picture=slide.locator('[data-edit-id="picture"]');
  await picture.click({button:'right'});
  await command('ungroup-selection').click();
  await page.keyboard.press('Escape');
  await picture.click({button:'right'});
  await command('crop-image').click();
  await el(page,'crop-dialog').waitFor();
  assert.equal(await el(page,'crop-dialog').evaluate(dialog=>dialog.contains(document.activeElement)),true);
  await el(page,'crop-cancel').click();
  await picture.click({button:'right'});
  await command('copy-image').click();
  await el(page,'clipboard-status').getByText('已复制图片到系统剪贴板。').waitFor();
  await go(page,second);
  await slide.click({button:'right'});
  assert.equal(await command('paste-objects').isDisabled(),true);
  await command('paste-image').click();
  await el(page,'clipboard-status').getByText('已粘贴图片。',{exact:true}).waitFor();
  assert.ok((await draft(page,second)).objects[0].image.startsWith('data:image/png'));

  await slide.evaluate(node=>node.dispatchEvent(new MouseEvent('contextmenu',{
    bubbles:true,cancelable:true,button:2,clientX:innerWidth-2,clientY:innerHeight-2,
  })));
  const rect=await menu.boundingBox(), viewport=page.viewportSize();
  assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=viewport.width&&rect.y+rect.height<=viewport.height);
  await page.locator('body').click({position:{x:8,y:8}});
  assert.equal(await menu.isVisible(),false);
});

// Pad a tiny PNG to exercise JSON capacity without oversized image dimensions.
const capacityImage=`data:image/png;base64,${Buffer.concat([
  Buffer.from(image.split(',')[1],'base64'),Buffer.alloc(170_000),
]).toString('base64')}`;
const capacityPage={id:'p03-capacity',title:'写回容量',background:THEME.paper,backgroundImage:capacityImage,notes:'',
  objects:[box('large-picture',100,100,160,120,{text:'容量测试图片',image:capacityImage})]};
const smallTestPageLimit=800_000;
regression('object-clipboard-capacity-and-recovery-of-older-draft',async({open})=>{
  const page=await open(), id=capacityPage.id;
  await go(page,id);
  await layer(page,'large-picture').click();
  await el(page,'duplicate').click();
  const accepted=await draft(page,id);
  assert.equal(accepted.objects.length,2);
  assert.ok(Buffer.byteLength(JSON.stringify(accepted))<smallTestPageLimit);
  const selection=await selected(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.layer));
  await el(page,'duplicate').click();
  await el(page,'clipboard-status').getByText('无法创建副本：将超过本页写回容量上限。',{exact:false}).waitFor();
  assert.deepEqual(await draft(page,id),accepted);
  assert.deepEqual(await selected(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.layer)),selection);

  await el(page,'copy-objects').click();
  await go(page,second);
  await el(page,'paste-objects').click();
  assert.equal((await draft(page,second)).objects.length,1);
  await el(page,'copy-objects').click();
  await go(page,id);
  const menu=el(page,'canvas-menu');
  await el(page,'slide').press('Escape');
  await el(page,'slide').press('Shift+F10');
  await menu.locator('[data-command="paste-objects"]').click();
  await el(page,'clipboard-status').getByText('无法粘贴：将超过本页写回容量上限。',{exact:false}).waitFor();
  assert.deepEqual(await draft(page,id),accepted);
  assert.equal(await selected(page).count(),0);

  const legacy={...accepted,objects:[...accepted.objects,{...accepted.objects[0],id:'legacy-duplicate'}]};
  assert.ok(Buffer.byteLength(JSON.stringify(legacy))>smallTestPageLimit);
  await page.evaluate(({id,legacy})=>{
    const key=Object.keys(localStorage).find(key=>key.startsWith('html-studio:v1:')&&key.endsWith(`:${id}`));
    const saved=JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...saved,model:legacy}));
  },{id,legacy});
  await page.reload();
  await page.locator(`[data-page="${first}"][aria-current="page"]`).waitFor();
  await go(page,id);
  assert.equal(await layers(page).count(),3);
  await layer(page,'legacy-duplicate').click();
  await el(page,'delete').click();
  assert.deepEqual(await draft(page,id),accepted);
  await review(page);
  await approve(page,200,id);
  await waitStatus(page,'与源文件一致');
},{extraSection:[capacityPage],testPageLimit:smallTestPageLimit});

regression('multi-image-page-writes-back-beyond-the-old-limit',async({open})=>{
  const page=await open(), id=capacityPage.id;
  await go(page,id);
  for(let i=0;i<5;i++){
    await layer(page,'large-picture').click();
    await el(page,'duplicate').click();
    await waitStatus(page,'草稿已自动保存');
  }
  const multiple=await draft(page,id);
  assert.equal(multiple.objects.length,6);
  assert.ok(Buffer.byteLength(JSON.stringify(multiple))>smallTestPageLimit);
  await review(page);
  await approve(page,200,id);
  await waitStatus(page,'与源文件一致');
  const result=await (await page.request.get(new URL('/api/pages/'+id,page.url()).href)).json();
  assert.deepEqual(result.model,multiple);
  if(process.env.STUDIO_CAPACITY_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_CAPACITY_SCREENSHOT,animations:'disabled'});
},{extraSection:[capacityPage]});

regression('crop-picture-and-copy-visible-pixels-via-system-clipboard',async({root,open})=>{
  const page=await open();
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=120;canvas.height=80;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(0,0,60,80);ctx.fillStyle='#0000ff';ctx.fillRect(60,0,60,80);
    const png=await new Promise(resolve=>canvas.toBlob(resolve));
    await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
  });
  await layer(page,'edge').click();await el(page,'copy-objects').click();
  await go(page,second);await page.keyboard.press('ControlOrMeta+v');
  await el(page,'object-name').getByText('图片',{exact:true}).waitFor();
  const pasted=(await draft(page,second)).objects[0];
  assert.ok(pasted.image?.startsWith('data:image/png'));
  await el(page,'crop-image').click();
  await el(page,'crop-left').fill('60');
  await el(page,'crop-cancel').click();
  assert.equal((await draft(page,second)).objects[0].crop,undefined);
  await el(page,'crop-image').click();
  await el(page,'crop-left').fill('120');
  assert.equal(await el(page,'crop-apply').isDisabled(),true);
  await el(page,'crop-reset').click();
  const handle=await page.locator('[data-crop-handle=tl]').boundingBox();
  const surface=await el(page,'crop-surface').boundingBox();
  const from=[handle.x+handle.width/2,handle.y+handle.height/2];
  await drag(page,from,[from[0]+surface.width/2,from[1]]);await page.mouse.up();
  assert.equal(await el(page,'crop-left').inputValue(),'60');
  if(process.env.STUDIO_CROP_SCREENSHOT)await el(page,'crop-dialog').screenshot({path:process.env.STUDIO_CROP_SCREENSHOT});
  await el(page,'crop-apply').click();
  const cropped=(await draft(page,second)).objects[0];
  assert.equal(cropped.image,pasted.image);
  assert.deepEqual(cropped.crop,{x:60,y:0,w:60,h:80,sourceW:120,sourceH:80});
  const projection=async id=>el(page,id).locator(`[data-edit-id="${cropped.id}"] img`).evaluate(img=>{
    const frame=img.parentElement;
    return [img.offsetLeft,frame.offsetWidth,frame.offsetHeight,img.offsetWidth];
  });
  const editorProjection=await projection('slide');
  assert.equal(editorProjection[0],-editorProjection[1]);
  assert.equal(editorProjection[1]*2,editorProjection[3]);
  assert.ok(Math.abs(editorProjection[1]/editorProjection[2]-.75)<.02);
  await el(page,'picture-size-mode').selectOption('stretch');
  const stretchedProjection=await projection('slide');
  assert.deepEqual(stretchedProjection,[-120,120,80,240]);
  assert.deepEqual((await draft(page,second)).objects[0].crop,cropped.crop);
  await el(page,'present').click();assert.deepEqual(await projection('present-slide'),stretchedProjection);
  await el(page,'close-present').click();
  await el(page,'undo').click();
  assert.deepEqual(await projection('slide'),editorProjection);
  await el(page,'present').click();assert.deepEqual(await projection('present-slide'),editorProjection);
  await el(page,'close-present').click();
  await el(page,'copy-image').click();
  await el(page,'clipboard-status').getByText('已复制图片到系统剪贴板。').waitFor();
  const pixels=await page.evaluate(async()=>{
    const [item]=await navigator.clipboard.read();
    const bitmap=await createImageBitmap(await item.getType('image/png'));
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
    return [bitmap.width,bitmap.height,...ctx.getImageData(0,0,1,1).data];
  });
  assert.deepEqual(pixels,[60,80,0,0,255,255]);
  await el(page,'undo').click();assert.equal((await draft(page,second)).objects[0].crop,undefined);
  await el(page,'redo').click();assert.deepEqual((await draft(page,second)).objects[0].crop,cropped.crop);
  await el(page,'crop-image').click();await el(page,'crop-reset').click();await el(page,'crop-apply').click();
  assert.equal((await draft(page,second)).objects[0].crop,undefined);
  await el(page,'undo').click();
  await review(page);await approve(page,200,second);await waitStatus(page,'与源文件一致');
  assert.deepEqual(readHTML(await saved(root,second),second).objects[0],cropped);
  await page.reload();await go(page,second);
  assert.deepEqual(await projection('slide'),editorProjection);
  await go(page,first);await el(page,'paste-image').click();
  await el(page,'clipboard-status').getByText('已粘贴图片。',{exact:true}).waitFor();
  const inserted=(await draft(page,first)).objects.at(-1);
  assert.deepEqual([inserted.w,inserted.h,inserted.crop],[60,80,undefined]);
});

regression('picture-proportional-and-free-resize',async({root,open})=>{
  const page=await open();
  const picture={...source.objects[0],id:'sized-picture',x:900,y:450,w:160,h:100};
  const id='p03-picture-size', file=join(root,'sections','02-export','pages',`${id}.html`);
  await go(page,id);await layer(page,picture.id).click();
  const mode=el(page,'picture-size-mode'), slide=el(page,'slide');
  const dimensions=()=>draft(page,id).then(m=>{
    const {x,y,w,h}=m.objects[0];return [x,y,w,h];
  });
  const property=key=>page.locator(`#object-geometry [data-prop="${key}"]`);
  const set=async(key,value)=>{await property(key).fill(String(value));await property(key).press('Tab');};
  const resize=async(dx,dy)=>{
    const bounds=await slide.boundingBox(), handle=await slide.locator('.resize').boundingBox();
    const start=[handle.x+handle.width/2,handle.y+handle.height/2];
    await drag(page,start,[start[0]+dx*bounds.width/1280,start[1]+dy*bounds.height/720]);
    await page.mouse.up();
  };
  const projected=container=>container.locator(`[data-edit-id="${picture.id}"] img`).evaluate(img=>({
    fit:getComputedStyle(img).objectFit,w:img.offsetWidth,h:img.offsetHeight,
    frameW:img.parentElement.offsetWidth,frameH:img.parentElement.offsetHeight,
  }));
  assert.equal(await mode.inputValue(),'proportional');
  assert.equal((await projected(slide)).fit,'contain');
  await el(page,'object-geometry').locator('summary').click();
  await set('w',240);assert.deepEqual(await dimensions(),[900,450,240,150]);
  assert.equal(await property('h').inputValue(),'150');
  await set('h',999);assert.deepEqual(await dimensions(),[900,450,380,238]);
  await el(page,'undo').click();assert.deepEqual(await dimensions(),[900,450,240,150]);
  await resize(48,30);assert.deepEqual(await dimensions(),[900,450,288,180]);
  await slide.locator('.resize').press('ArrowRight');
  assert.deepEqual(await dimensions(),[900,450,289,181]);
  for(let i=0;i<3;i++)await slide.locator('.resize').press('ArrowRight');
  assert.deepEqual(await dimensions(),[900,450,292,183]);
  await el(page,'undo').click();
  assert.deepEqual(await dimensions(),[900,450,288,180]);
  await slide.locator('.resize').press('ArrowRight');

  await mode.selectOption('stretch');
  assert.deepEqual(await dimensions(),[900,450,289,181]);
  assert.equal((await projected(slide)).fit,'fill');
  await set('h',100);assert.deepEqual(await dimensions(),[900,450,289,100]);
  await resize(31,0);assert.deepEqual(await dimensions(),[900,450,320,100]);
  await el(page,'undo').click();assert.deepEqual(await dimensions(),[900,450,289,100]);
  await el(page,'redo').click();assert.deepEqual(await dimensions(),[900,450,320,100]);
  await mode.selectOption('proportional');
  assert.deepEqual(await dimensions(),[900,450,320,100]);
  assert.equal((await draft(page,id)).objects[0].imageFit,undefined);
  await el(page,'undo').click();assert.equal(await mode.inputValue(),'stretch');

  if(process.env.STUDIO_PICTURE_PREVIEW){
    await page.screenshot({path:join(process.env.STUDIO_PICTURE_PREVIEW,'picture-stretch.png')});
  }
  await review(page);await approve(page,200,id);await waitStatus(page,'与源文件一致');
  assert.equal(readHTML(await readFile(file,'utf8'),id).objects[0].imageFit,'stretch');
  await page.reload();await go(page,id);
  const canvas=await projected(slide);
  assert.equal(canvas.fit,'fill');
  await el(page,'present').click();assert.deepEqual(await projected(el(page,'present-slide')),canvas);
  await el(page,'close-present').click();
  await el(page,'export').click();
  const download=page.waitForEvent('download');await el(page,'choose-export-download').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.match(html,/object-fit:fill/);
},{extraSection:[{...target,id:'p03-picture-size',title:'图片缩放',format:'wide',
  objects:[{...source.objects[0],id:'sized-picture',x:900,y:450,w:160,h:100}]}]});

regression('marquee',async({open})=>{
  const page=await open(), slide=el(page,'slide'), stage=el(page,'stage');
  const r=await slide.boundingBox(), s=await stage.boundingBox();
  const overlay=page.locator('body > .marquee');
  const start=[r.x-8,r.y-8], outside=[s.x+s.width+12,r.y+r.height+8];
  await drag(page,start,outside);
  const visible=await overlay.boundingBox();
  assert.ok(visible.x<r.x&&visible.x+visible.width>s.x+s.width&&visible.y+visible.height>r.y+r.height);
  await page.mouse.up();assert.equal(await selected(page).count(),source.objects.length);
  assert.equal(await overlay.count(),0);
  await page.mouse.click(...start);assert.equal(await selected(page).count(),0);
  await drag(page,[r.x+r.width+8,r.y+r.height+8],start);
  await page.mouse.up();assert.equal(await selected(page).count(),source.objects.length);

  await layer(page,'edge').click();
  const point=(x,y)=>[r.x+x*r.width/1280,r.y+y*r.height/720];
  await page.keyboard.down('Shift');
  await drag(page,point(160,140),point(345,280));await page.mouse.up();
  await page.keyboard.up('Shift');assert.equal(await selected(page).count(),source.objects.length);
  await layer(page,'edge').click();
  await drag(page,start,outside);await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await overlay.count(),0);assert.equal(await selected(page).count(),1);

  await el(page,'zoom').click();await el(page,'zoom-in').click();await el(page,'zoom-in').click();
  await stage.evaluate(el=>el.scrollTo(0,0));
  const z=await slide.boundingBox();
  await drag(page,[z.x-5,z.y-5],[s.x+s.width-28,s.y+s.height-28]);
  const before=await overlay.boundingBox();
  await page.mouse.wheel(5000,5000);
  await page.waitForFunction(x=>{
    const stage=document.querySelector('#stage');
    return stage.scrollLeft>50&&stage.scrollTop>0&&document.querySelector('.marquee').getBoundingClientRect().left<x-50;
  },before.x);
  await page.mouse.up();assert.equal(await selected(page).count(),source.objects.length);
});

async function notes(page,text){
  const field=el(page,'notes');
  if(!await field.isVisible())await page.locator('.notes summary').click();
  await field.fill(text);await field.press('Tab');await waitStatus(page,'草稿已自动保存');
}
async function review(page){
  await el(page,'save').click();await page.locator('#review-dialog[open]').waitFor();
}
async function approve(page,status,id=first){
  const response=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith(`/api/pages/${id}`));
  await el(page,'approve').click();assert.equal((await response).status(),status);
}

regression('page-background-image-stays-behind-objects-and-survives-writeback',async({root,open})=>{
  const page=await open(), slide=el(page,'slide'), file=el(page,'background-file');
  const color=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundImage);
  const data=await page.evaluate(mime=>{
    const canvas=document.createElement('canvas');canvas.width=480;canvas.height=200;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#d7e9fb';ctx.fillRect(0,0,480,200);
    ctx.fillStyle='#93bfe5';ctx.fillRect(0,140,480,60);ctx.fillRect(365,24,65,100);
    return canvas.toDataURL(mime);
  },'image/png');
  await go(page,second);
  const chosen=page.waitForEvent('filechooser');await el(page,'choose-background').click();
  await (await chosen).setFiles({name:'background.png',mimeType:'image/png',buffer:Buffer.from(data.split(',')[1],'base64')});
  await waitStatus(page,'草稿已自动保存');
  const imported=await draft(page,second);
  assert.match(imported.backgroundImage,/^data:image\/png;base64,/);
  assert.deepEqual(imported.objects,[]);
  assert.match(await color(slide),/data:image\/png/);
  assert.equal(await slide.evaluate(node=>getComputedStyle(node).backgroundSize),'cover');
  assert.equal(await color(page.locator(`[data-page="${second}"] .slide`)),await color(slide));
  await el(page,'background-fit').selectOption('contain');
  assert.equal((await draft(page,second)).backgroundFit,'contain');
  await file.setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('invalid PNG')});
  await el(page,'background-status').getByText('无法解码图片。').waitFor();
  assert.equal((await draft(page,second)).backgroundImage,imported.backgroundImage);
  const jpeg=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;return canvas.toDataURL('image/jpeg');
  });
  await file.setInputFiles({name:'replacement.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpeg.split(',')[1],'base64')});
  await el(page,'background-status').getByText('已设置背景图片。').waitFor();
  assert.match((await draft(page,second)).backgroundImage,/^data:image\/jpeg/);
  await el(page,'undo').click();
  assert.equal((await draft(page,second)).backgroundImage,imported.backgroundImage);
  await el(page,'remove-background').click();
  assert.equal(await color(slide),'none');
  assert.equal(await draft(page,second),undefined);
  await el(page,'undo').click();
  await go(page,first);assert.equal(await color(slide),'none');
  await go(page,second);assert.match(await color(slide),/data:image\/png/);
  assert.equal(readHTML(await saved(root,second),second).backgroundImage,undefined);
  if(process.env.STUDIO_QA_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'page-background.png')});
  await el(page,'add-text').click();
  assert.equal(await el(page,'page-fields').isHidden(),true);
  assert.equal(await slide.locator('[data-edit-id]').count(),1);
  await el(page,'present').click();
  assert.equal(await color(el(page,'present-slide')),await color(slide));
  await el(page,'close-present').click();
  await review(page);
  assert.match(await el(page,'diff').innerText(),/backgroundImage[\s\S]*内嵌图片/);
  assert.doesNotMatch(await el(page,'diff').innerText(),/base64/);
  await approve(page,200,second);await waitStatus(page,'与源文件一致');
  await page.reload();await waitStatus(page,'与源文件一致');await go(page,second);
  const persisted=readHTML(await saved(root,second),second);
  assert.equal(persisted.backgroundImage,imported.backgroundImage);
  assert.equal(persisted.backgroundFit,'contain');
  assert.equal(await slide.evaluate(node=>getComputedStyle(node).backgroundSize),'contain');
  const htmlPath=join(root,'background-export.html');
  const download=async id=>{
    await el(page,id).click();
    const pending=page.waitForEvent('download',{timeout:30_000});
    await el(page,'choose-export-download').click();
    return pending;
  };
  await (await download('export')).saveAs(htmlPath);
  const offline=await browser.newContext({offline:true});
  try{
    const exported=await offline.newPage();await exported.goto(pathToFileURL(htmlPath).href);
    assert.equal(await color(exported.locator('.slide')),await color(slide));
    assert.equal(await exported.locator('.slide').evaluate(node=>getComputedStyle(node).backgroundSize),'contain');
  }finally{await offline.close();}
  if(process.env.STUDIO_BACKGROUND_PDF){
    await (await download('edit-export-pdf')).saveAs(process.env.STUDIO_BACKGROUND_PDF);
    const bytes=await readFile(process.env.STUDIO_BACKGROUND_PDF);
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
  }
});

const densePage={id:'p03-dense',title:'密集对象页',background:THEME.paper,notes:'',objects:Array.from({length:299},(_,i)=>
  box(`cell-${i}`,24+(i%25)*48,24+Math.floor(i/25)*48,36,36,{fill:THEME.band}))};
regression('300-object-limit-on-insert-paste-writeback-and-export',async({root,open})=>{
  const page=await open(), id=densePage.id;
  await layer(page,'picture').click();await el(page,'copy-objects').click();
  await go(page,id);
  assert.equal(await layers(page).count(),299);
  await el(page,'paste-objects').click(); // The copied group has three members.
  await el(page,'clipboard-status').getByText('无法粘贴：一页最多 300 个对象。').waitFor();
  assert.equal(await draft(page,id),undefined);
  await el(page,'add-rect').click();
  assert.equal(await layers(page).count(),300);
  await el(page,'add-rect').click();
  await el(page,'banner').getByText('一页最多 300 个对象。').waitFor();
  await el(page,'duplicate').click();
  await el(page,'clipboard-status').getByText('无法创建副本：一页最多 300 个对象。').waitFor();
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
    const png=await new Promise(resolve=>canvas.toBlob(resolve));
    await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
  });
  await el(page,'paste-image').click();
  await el(page,'clipboard-status').getByText('无法粘贴图片。一页最多 300 个对象。').waitFor();
  const expected=await draft(page,id);
  assert.equal(expected.objects.length,300);

  await review(page);await approve(page,200,id);await waitStatus(page,'与源文件一致');
  assert.deepEqual(readHTML(await readFile(join(root,'sections','02-export','pages',`${id}.html`),'utf8'),id),expected);
  const reopened=await open();await go(reopened,id);
  assert.equal(await reopened.locator('#slide [data-edit-id]').count(),300);
  if(process.env.STUDIO_DENSE_PREVIEW)await el(reopened,'slide').screenshot({path:process.env.STUDIO_DENSE_PREVIEW});
  await el(reopened,'export').click();
  const download=reopened.waitForEvent('download');
  await el(reopened,'choose-export-download').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.equal((html.match(/data-edit-id="/g)||[]).length,300);
},{extraSection:[densePage]});

regression('writeback-and-backup',async({root,open})=>{
  const page=await open(), original=await saved(root,first);
  await notes(page,'待写回的说明');await page.reload();await waitStatus(page,'草稿已自动保存');
  assert.equal(await el(page,'notes').inputValue(),'待写回的说明');
  await review(page);
  assert.match(await el(page,'diff').textContent(),/待写回的说明/);
  await el(page,'cancel-review').click();
  assert.equal(await saved(root,first),original);assert.ok(await draft(page,first));
  await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  assert.equal(await draft(page,first),undefined);
  assert.equal(readHTML(await saved(root,first),first).notes,'待写回的说明');
  const history=join(root,'.runtime','history');
  const names=await readdir(history);assert.equal(names.length,1);
  assert.equal(await readFile(join(history,names[0]),'utf8'),original);
  assert.match(await readFile(join(root,'.runtime','context','PAGE-FACTS.md'),'utf8'),new RegExp(first));
});

const ordinaryPage={...target,id:'p03-ordinary',title:'普通章节'};
regression('chapter-scoped-writebacks',async({open})=>{
  const page=await open();
  await notes(page,'受控章的草稿');
  await review(page);
  assert.equal(await el(page,'approve').isDisabled(),true);
  assert.match(await el(page,'diff').textContent(),/请先在「任务与审阅」输入任务编号和制作凭据。/);
  await el(page,'cancel-review').click();
  await el(page,'sop-open').click();
  await el(page,'sop-batch').locator('option[value="controlled"]').waitFor({state:'attached'});
  await el(page,'sop-task').fill('factory');
  await el(page,'sop-token').fill('fixture-only-browser-credential');
  await el(page,'sop-close').click();
  await review(page);
  const controlled=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/sop/tasks/factory/save'));
  await el(page,'approve').click();
  assert.equal((await controlled).status(),200);
  await waitStatus(page,'与源文件一致');
  const other=page.locator(`[data-page="${ordinaryPage.id}"]`);
  await other.evaluate(element=>{element.closest('details').open=true;});
  await go(page,ordinaryPage.id);
  await notes(page,'普通章仍按原流程保存');
  await review(page);
  await approve(page,200,ordinaryPage.id);
  await waitStatus(page,'与源文件一致');
},{extraSection:[ordinaryPage],setup:async root=>{
  const draft='# 浏览器试点\n';
  await writeFile(join(root,'contract.md'),draft);
  const policy={version:1,sections:[section],batches:{controlled:{section,purpose:'测保存路由',
    draft:{file:'contract.md',revision:revision(draft),decision:'测试夹具'},checks:[]}},
    tasks:{factory:{batch:'controlled',credential:revision('fixture-only-browser-credential'),pages:{[first]:{$page:['notes']}}}}};
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify(policy));
}});

regression('sop-narrative-and-related-review',async({open})=>{
  const page=await open();
  await el(page,'sop-open').click();
  await el(page,'sop-narrative').click();
  await el(page,'sop-narrative-text').getByText(/浏览器回归源页/).waitFor();
  await el(page,'sop-token').fill('fixture-narrative-author-credential');
  await el(page,'sop-confirm-narrative').click();
  await el(page,'sop-status').getByText('已确认本页叙事。',{exact:true}).waitFor();
  await el(page,'sop-task').fill('factory');
  await el(page,'sop-token').fill('fixture-only-browser-credential');
  await el(page,'sop-submit').click();
  await el(page,'sop-related').getByRole('button',{name:/只读.*p02-browser/}).click();
  await el(page,'present-slide').waitFor();
  assert.equal(await el(page,'present-slide').evaluate(node=>node.offsetWidth>0),true);
  await el(page,'close-present').click();
  assert.equal(await el(page,'sop-chapter').isDisabled(),true);
  await el(page,'sop-pages').getByRole('button',{name:/p01-browser/}).click();
  await el(page,'present-slide').waitFor();
  await el(page,'close-present').click();
  assert.equal(await el(page,'sop-chapter').isEnabled(),true);
},{setup:async root=>{
  await mkdir(join(root,'tools'));
  await cp(new URL('./pdf.mjs',import.meta.url),join(root,'tools/pdf.mjs'));
  const draft='# 同版审阅\n';
  await writeFile(join(root,'contract.md'),draft);
  await writeFile(join(root,'.studio-sop.json'),JSON.stringify({version:1,batches:{controlled:{section,pages:[first],purpose:'同版审阅',
    draft:{file:'contract.md',revision:revision(draft),decision:'测试夹具'},narrative_reviewer:revision('fixture-narrative-author-credential'),
    checks:[{id:'HANDOFF',source:'contract.md',kind:'human',page:first,consumers:[second]}]}},
    tasks:{factory:{batch:'controlled',credential:revision('fixture-only-browser-credential'),pages:{[first]:{$page:['notes']}}}}}));
}});

regression('batch-writeback-from-clean-page-and-cancel',async({root,open})=>{
  const page=await open();
  await notes(page,'第一页草稿');
  await go(page,second);await notes(page,'第二页草稿');
  await go(page,ordinaryPage.id);await waitStatus(page,'与源文件一致');
  await review(page);
  assert.match(await el(page,'diff').textContent(),/第一页草稿[\s\S]*第二页草稿/);
  await el(page,'cancel-review').click();
  assert.equal(await saved(root,first),renderHTML(source));
  assert.equal(await saved(root,second),renderHTML(target));
  await review(page);
  assert.equal(await el(page,'approve').textContent(),'确认写回 2 页');
  await el(page,'approve').click();
  await page.locator('#review-dialog[open]').waitFor({state:'hidden'});
  assert.equal(readHTML(await saved(root,first),first).notes,'第一页草稿');
  assert.equal(readHTML(await saved(root,second),second).notes,'第二页草稿');
  assert.equal(await draft(page,first),undefined);
  assert.equal(await draft(page,second),undefined);
  assert.equal(await el(page,'context-status').textContent(),'已写回 2 / 2 页');
},{extraSection:[ordinaryPage]});

regression('batch-writeback-skips-known-conflict-and-continues-after-late-conflict',async({root,open})=>{
  const page=await open();
  await page.emulateMedia({reducedMotion:'reduce'});
  await notes(page,'第一页待处理');await go(page,second);
  await notes(page,'第二页待处理');await go(page,ordinaryPage.id);
  await notes(page,'第三页可写回');
  const externalFirst=renderHTML({...source,notes:'Agent 已写回第一页'});
  const externalSecond=renderHTML({...target,notes:'Agent 已写回第二页'});
  await writeFile(join(root,pageFile(first)),externalFirst);
  await review(page);
  assert.match(await el(page,'diff').textContent(),/p01-browser.*源版本已更新，草稿保留/);
  assert.equal(await el(page,'approve').textContent(),'确认写回 2 页');
  if(process.env.STUDIO_BATCH_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_BATCH_SCREENSHOT,animations:'disabled'});
  await writeFile(join(root,pageFile(second)),externalSecond);
  await el(page,'approve').click();
  await el(page,'review-title').getByText('已写回 1 / 3 页',{exact:true}).waitFor();
  assert.match(await el(page,'diff').textContent(),/p02-browser.*源版本已更新，草稿保留/);
  assert.match(await el(page,'diff').textContent(),/p03-ordinary.*已写回/);
  if(process.env.STUDIO_BATCH_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_BATCH_SCREENSHOT.replace(/\.png$/,'-result.png')});
  assert.equal(await saved(root,first),externalFirst);
  assert.equal(await saved(root,second),externalSecond);
  assert.equal((await draft(page,first)).notes,'第一页待处理');
  assert.equal((await draft(page,second)).notes,'第二页待处理');
  assert.equal(await draft(page,ordinaryPage.id),undefined);
  await el(page,'cancel-review').click();
  await go(page,first);await waitStatus(page,'版本冲突 · 草稿保留');
},{extraSection:[ordinaryPage]});

regression('batch-writeback-keeps-a-draft-changed-after-review',async({root,open})=>{
  const page=await open();
  await notes(page,'准备写回');
  await go(page,second);
  await review(page);
  // Simulate a newer local draft saved by another tab before confirmation.
  await page.evaluate(id=>{
    const key=Object.keys(localStorage).find(key=>key.startsWith('html-studio:v1:')&&key.endsWith(':'+id));
    const entry=JSON.parse(localStorage.getItem(key));
    entry.model.notes='另一标签页刚保存的版本';
    localStorage.setItem(key,JSON.stringify(entry));
  },first);
  await el(page,'approve').click();
  await el(page,'review-title').getByText('已写回 0 / 1 页',{exact:true}).waitFor();
  assert.match(await el(page,'diff').textContent(),/草稿在确认后变化，未写回/);
  assert.equal((await draft(page,first)).notes,'另一标签页刚保存的版本');
  assert.equal(await saved(root,first),renderHTML(source));
});

regression('clean-page-follows-source-but-dirty-page-does-not',async({root,open})=>{
  const page=await open();
  const version=renderHTML({...source,title:'Agent 更新的页面'});
  await writeFile(join(root,pageFile(first)),version);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await el(page,'page-title').getByText('Agent 更新的页面',{exact:true}).waitFor();
  await notes(page,'我的草稿');
  const latest=renderHTML({...source,title:'Agent 又更新了页面'});
  await writeFile(join(root,pageFile(first)),latest);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await review(page);
  assert.match(await el(page,'diff').textContent(),/源版本已更新，草稿保留/);
  assert.equal(await el(page,'approve').isDisabled(),true);
  assert.equal((await draft(page,first)).notes,'我的草稿');
  assert.equal(await saved(root,first),latest);
});

regression('writeback-conflict',async({root,open})=>{
  const page=await open(), other=await open();
  const localBytes=()=>page.evaluate(id=>Object.entries(localStorage).find(([key])=>
    key.startsWith('html-studio:v1:')&&key.endsWith(`:${id}`))?.[1],first);
  const openConflict=()=>el(page,'open-conflict').click();
  const pageAPI=`/api/pages/${first}`;
  await notes(page,'应该保留的旧草稿');await review(page);
  const originalDraft=await localBytes();
  await notes(other,'获准写回的新版本');
  await el(other,'add-text').click();
  await el(other,'object-text').fill('磁盘上的新对象文字');
  await review(other);await approve(other,200);
  await waitStatus(other,'与源文件一致');const current=await saved(root,first);
  const {revision,modified_at}=await (await page.request.get(new URL(pageAPI,page.url()).href)).json();
  await approve(page,412);await waitStatus(page,'版本冲突 · 草稿保留');
  assert.equal(await el(page,'approve').isDisabled(),true);
  await el(page,'cancel-review').click();
  const assertSource=async()=>{
    await el(page,'slide').getByText('磁盘上的新对象文字',{exact:true}).waitFor();
    assert.equal(await el(page,'notes').inputValue(),'获准写回的新版本');
    assert.equal(await el(page,'notes').evaluate(node=>node.readOnly),true);
    assert.equal(await el(page,'edit-tools').evaluate(node=>node.inert),true);
    assert.equal(await el(page,'save').getAttribute('aria-disabled'),'false');
  };
  await assertSource();
  await page.reload();await waitStatus(page,'版本冲突 · 草稿保留');await assertSource();
  assert.equal(await el(page,'conflict-workspace').textContent(),'Browser regression');
  assert.equal(await el(page,'conflict-page').textContent(),`${source.title}（${first}）`);
  assert.equal(await el(page,'conflict-base').getAttribute('title'),JSON.parse(originalDraft).base);
  assert.equal(await el(page,'conflict-disk').textContent(),revision.slice(7,19));
  assert.equal(await el(page,'conflict-disk-time').getAttribute('datetime'),modified_at);
  const {base_modified_at}=JSON.parse(originalDraft);
  assert.ok(Number.isFinite(Date.parse(base_modified_at)));
  assert.equal(await el(page,'conflict-base-time').getAttribute('datetime'),base_modified_at);
  assert.equal(await el(page,'conflict-disk').getAttribute('title'),revision);
  await el(page,'slide').focus();await page.keyboard.press('Delete');
  await page.keyboard.press('ArrowRight');await page.locator(`[data-page="${second}"][aria-current]`).waitFor();
  await go(page,first);await assertSource();
  await el(page,'present').click();await el(page,'present-slide').getByText('磁盘上的新对象文字').waitFor();
  await el(page,'close-present').click();
  await el(page,'export').click();
  const sourceDownload=page.waitForEvent('download');
  await el(page,'choose-export-download').click();
  const sourceExport=await sourceDownload;
  assert.equal(sourceExport.suggestedFilename(),`${first}.html`);
  assert.match(await readFile(await sourceExport.path(),'utf8'),/磁盘上的新对象文字/);
  await page.waitForFunction(()=>!document.getElementById('export').disabled);
  await el(page,'select-export').click();await el(page,'select-export-current').click();
  assert.equal(await el(page,'select-export-drafts').innerText(),'不使用浏览器草稿');
  await el(page,'select-export-cancel').click();
  if(process.env.STUDIO_CONFLICT_SCREENSHOTS){
    await page.screenshot({path:join(process.env.STUDIO_CONFLICT_SCREENSHOTS,'studio-conflict-desktop.png')});
    await page.setViewportSize({width:320,height:760});
    await openConflict();
    await page.screenshot({path:join(process.env.STUDIO_CONFLICT_SCREENSHOTS,'studio-conflict-mobile.png')});
    await el(page,'cancel-conflict').click();
    await page.setViewportSize({width:1440,height:900});
  }
  await openConflict();await el(page,'view-conflict-draft').click();
  await el(page,'slide').getByText('磁盘上的新对象文字',{exact:true}).waitFor({state:'detached'});
  await el(page,'slide').getByText('组合文字',{exact:true}).waitFor();
  assert.equal(await el(page,'notes').inputValue(),'应该保留的旧草稿');
  assert.equal(await el(page,'notes').evaluate(node=>node.readOnly),false);
  assert.equal(await localBytes(),originalDraft);
  await el(page,'select-export').click();await el(page,'select-export-current').click();
  assert.equal(await el(page,'select-export-drafts').innerText(),'使用浏览器草稿：第 1 页');
  await el(page,'select-export-cancel').click();
  // A failed source read preserves the draft and supports retry in the same dialog.
  await openConflict();
  await page.route(`**${pageAPI}`,route=>route.fulfill({status:503,json:{error:'测试读取失败'}}),{times:1});
  await el(page,'view-conflict-source').click();
  await el(page,'conflict-status').getByText(/无法读取最新源文件/).waitFor();
  assert.equal(await localBytes(),originalDraft);
  await el(page,'view-conflict-source').click();await assertSource();
  assert.equal(await localBytes(),originalDraft);
  assert.equal(await saved(root,first),current);
  await openConflict();
  await el(page,'save-conflict-copy').click();
  const download=page.waitForEvent('download');
  await el(page,'choose-export-download').click();
  const exported=await download;
  assert.equal(exported.suggestedFilename(),`${first}-draft.html`);
  assert.match(await readFile(await exported.path(),'utf8'),/应该保留的旧草稿/);
  await el(page,'conflict-status').getByText(/当前草稿仍保留/).waitFor();
  assert.equal((await draft(page,first)).notes,'应该保留的旧草稿');
  assert.equal(await saved(root,first),current);
  await el(page,'discard-conflict').click();await el(page,'cancel-discard').click();
  assert.ok(await draft(page,first));
  await el(page,'discard-conflict').click();await el(page,'confirm-discard').click();
  await waitStatus(page,'与源文件一致');
  assert.equal(await el(page,'notes').inputValue(),'获准写回的新版本');
  assert.equal(await draft(page,first),undefined);
  assert.equal(await saved(root,first),current);
});

regression('partial-text-color',async({root,open})=>{
  const page=await open();
  await el(page,'add-text').click();
  const field=el(page,'object-text'), apply=el(page,'apply-text-color');
  await field.fill('甲重点乙');
  await field.evaluate(node=>node.setSelectionRange(1,1));
  await field.press('Shift+ArrowRight');await field.press('Shift+ArrowRight');
  await el(page,'text-range-color').fill('#c62828');
  await apply.click();
  const colored=el(page,'slide').locator('.object span').getByText('重点',{exact:true});
  await colored.waitFor();
  assert.equal(await colored.evaluate(node=>getComputedStyle(node).color),'rgb(198, 40, 40)');
  assert.equal(await colored.locator('..').textContent(),'甲重点乙');
  if(process.env.STUDIO_CONFLICT_SCREENSHOTS){
    await page.screenshot({path:join(process.env.STUDIO_CONFLICT_SCREENSHOTS,'studio-partial-text-color.png')});
  }
  await el(page,'clear-text-color').click();await colored.waitFor({state:'detached'});
  await el(page,'undo').click();await colored.waitFor();
  await page.reload();await waitStatus(page,'草稿已自动保存');await colored.waitFor();
  await el(page,'present').click();await el(page,'present-slide').locator('.object span').getByText('重点').waitFor();
  await el(page,'close-present').click();await review(page);await approve(page,200);
  await waitStatus(page,'与源文件一致');
  const html=await saved(root,first);
  assert.match(html,/甲<span style="color:#c62828">重点<\/span>乙/);
  assert.deepEqual(readHTML(html,first).objects.at(-1).textColors,[{start:1,end:3,color:'#c62828'}]);
});

regression('partial-text-bold',async({root,open})=>{
  const page=await open();
  await el(page,'add-text').click();
  const field=el(page,'object-text'), toggle=el(page,'toggle-range-bold');
  await field.fill('甲重点乙');
  assert.equal(await toggle.isEnabled(),true);
  await field.evaluate(node=>node.setSelectionRange(1,1));
  await field.press('Shift+ArrowRight');await field.press('Shift+ArrowRight');
  await toggle.click();
  const segment=el(page,'slide').locator('.object span').getByText('重点',{exact:true});
  await segment.waitFor();
  assert.deepEqual(await segment.evaluate(node=>[getComputedStyle(node).fontWeight,getComputedStyle(node.parentElement).fontWeight]),['700','400']);
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  if(process.env.STUDIO_BOLD_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_BOLD_SCREENSHOT});
  await toggle.click();await segment.waitFor({state:'detached'});
  await el(page,'undo').click();await segment.waitFor();
  await page.reload();await waitStatus(page,'草稿已自动保存');await segment.waitFor();
  await el(page,'present').click();
  assert.equal(await el(page,'present-slide').locator('.object span').getByText('重点').evaluate(node=>getComputedStyle(node).fontWeight),'700');
  await el(page,'close-present').click();await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  assert.match(await saved(root,first),/甲<span style="font-weight:700">重点<\/span>乙/);
});

async function pasteEditorText(editor,text){
  await editor.press('ControlOrMeta+a');
  await editor.evaluate((node,value)=>{
    const clipboardData=new DataTransfer();clipboardData.setData('text/plain',value);
    node.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
  },text);
}

regression('text-editors-grow-and-scroll-without-resizing-objects',async({open})=>{
  const page=await open();
  await layer(page,'edge').click();
  const field=el(page,'object-text');
  const dimensions=input=>input.evaluate(node=>({height:node.offsetHeight,scroll:node.scrollHeight,client:node.clientHeight}));
  const short=await dimensions(field);
  const paragraph=Array.from({length:8},(_,i)=>`第 ${i+1} 行文字`).join('\n');
  await field.fill(paragraph);
  const medium=await dimensions(field);
  assert.ok(medium.height>short.height);
  await field.fill(`${paragraph}\n`.repeat(4));
  const long=await dimensions(field);
  assert.ok(long.height>medium.height&&long.scroll>long.client);
  await field.fill('贴边对象');
  assert.equal((await dimensions(field)).height,short.height);
  await el(page,'fill-properties').locator('summary').click();
  await el(page,'swatch-fill').fill('#dcebf8');
  await el(page,'zoom-out').click();

  const slide=el(page,'slide'), object=slide.locator('[data-edit-id="edge"].object');
  await object.dblclick();
  const inline=slide.locator('.inline-editor');
  assert.equal(await inline.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(220, 235, 248)');
  const initial=await dimensions(inline);
  await pasteEditorText(inline,paragraph);
  assert.ok((await dimensions(inline)).height>initial.height);
  const bottomGap=await inline.evaluate(node=>node.parentElement.getBoundingClientRect().bottom-node.getBoundingClientRect().bottom);
  assert.ok(Math.abs(bottomGap)<.5);
  const pasted=`${paragraph}\n`.repeat(12);
  await pasteEditorText(inline,pasted);
  const overflow=await dimensions(inline);
  assert.equal(overflow.height,720);
  assert.ok(overflow.scroll>overflow.client);
  assert.ok(await inline.evaluate(node=>node.scrollTop>0),'long paste keeps the caret in view');
  if(process.env.STUDIO_TEXT_EDITOR_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_TEXT_EDITOR_SCREENSHOT});
  await inline.press('Escape');
  await inline.waitFor({state:'detached'});
  const savedObject=(await draft(page,first)).objects.find(o=>o.id==='edge');
  assert.deepEqual([savedObject.x,savedObject.y,savedObject.w,savedObject.h],[1130,610,150,110]);
  assert.equal(savedObject.text,pasted);
  assert.equal(await field.inputValue(),savedObject.text);
});

regression('double-click-on-canvas-text-places-caret-without-intercepting-drag-or-multi-select',async({open})=>{
  const page=await open();
  await el(page,'add-text').click();
  const field=el(page,'object-text');
  await field.fill('甲乙丙丁');
  await field.evaluate(node=>node.setSelectionRange(1,3));
  await el(page,'toggle-range-bold').click();
  const slide=el(page,'slide'), object=slide.locator('.object[data-edit-id^=text-]');
  const inline=slide.locator('.inline-editor');
  const [x,y]=await object.locator('span').evaluate(node=>{
    const range=document.createRange();
    range.setStart(node.firstChild,1);range.collapse(true);
    const rect=range.getBoundingClientRect();
    return [rect.left,rect.top+rect.height/2];
  });
  await page.mouse.click(x,y);
  assert.equal(await selected(page).count(),1);
  assert.equal(await inline.count(),0);
  const styleKeys=['backgroundColor','fontFamily','fontSize','lineHeight','textAlign','color','padding','borderRadius'];
  const computed=(locator)=>locator.evaluate((node,keys)=>keys.map(key=>getComputedStyle(node)[key]),styleKeys);
  const originalStyle=await computed(object);
  await page.mouse.dblclick(x,y);
  assert.deepEqual(await computed(inline),originalStyle);
  assert.equal(await object.isVisible(),false);
  assert.equal(await inline.evaluate(node=>{
    const selection=getSelection(), range=document.createRange();
    if(!selection.isCollapsed||!node.contains(selection.anchorNode))return -1;
    range.selectNodeContents(node);range.setEnd(selection.anchorNode,selection.anchorOffset);
    return range.toString().length;
  }),2);
  await page.keyboard.insertText('中');
  await inline.getByText('乙中丙',{exact:true}).waitFor();
  assert.equal(await inline.textContent(),'甲乙中丙丁');
  if(process.env.STUDIO_INLINE_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_INLINE_SCREENSHOT});
  await inline.press('Escape');
  assert.equal(await inline.count(),0);
  assert.equal(await slide.evaluate(node=>node===document.activeElement),true);
  assert.equal(await object.isVisible(),true);
  const bounds=await object.boundingBox();
  const point=[bounds.x+bounds.width/2,bounds.y+bounds.height/2];
  await drag(page,point,[point[0]+42,point[1]+24]);await page.mouse.up();
  assert.equal(await inline.count(),0);
  assert.ok((await object.boundingBox()).x>bounds.x+30);
  await slide.locator('[data-edit-id="edge"].object').click({modifiers:['Shift']});
  assert.equal(await selected(page).count(),2);
  assert.equal(await inline.count(),0);
  await object.dblclick({modifiers:['Shift']});
  assert.equal(await selected(page).count(),2);
  assert.equal(await inline.count(),0);
  await object.click();
  await slide.press('F2');
  assert.equal(await inline.isVisible(),true);
  await inline.press('Escape');
});

regression('rich canvas editing preserves selection marks through writeback and reload',async({root,open})=>{
  const page=await open();
  await el(page,'add-text').click();
  await el(page,'object-text').fill('甲重点乙');
  const object=el(page,'slide').locator('.object[data-edit-id^=text-]');
  const editor=el(page,'slide').locator('.ProseMirror');
  await object.dblclick();
  await editor.evaluate(node=>getSelection().setBaseAndExtent(node.firstChild,1,node.firstChild,3));
  await el(page,'text-color-hint').getByText('作用范围：选中的文字',{exact:true}).waitFor();
  await editor.press('ControlOrMeta+b');
  await el(page,'text-range-color').fill('#c62828');
  await el(page,'apply-text-color').click();
  const marked=editor.locator('span').getByText('重点',{exact:true});
  assert.deepEqual(await marked.evaluate(node=>[getComputedStyle(node).fontWeight,getComputedStyle(node).color]),['700','rgb(198, 40, 40)']);
  if(process.env.STUDIO_RICH_TEXT_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_RICH_TEXT_SCREENSHOT});
  await editor.evaluate(node=>getSelection().collapse(node.lastChild,node.lastChild.length));
  await editor.press('Enter');
  await page.keyboard.insertText('第二行');
  await editor.getByText('第二行',{exact:false}).waitFor();
  await editor.press('Escape');
  const model=(await draft(page,first)).objects.at(-1);
  assert.equal(model.text,'甲重点乙\n第二行');
  assert.deepEqual(model.textColors,[{start:1,end:3,color:'#c62828'}]);
  assert.deepEqual(model.textWeights,[{start:1,end:3,bold:true}]);
  await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  await page.reload();
  await object.dblclick();await editor.locator('span').getByText('重点',{exact:true}).waitFor();
  assert.deepEqual(readHTML(await saved(root,first),first).objects.at(-1),model);
});

regression('rich canvas Chinese composition, length guard and Studio undo',async({open})=>{
  const page=await open();
  await el(page,'add-text').click();
  const field=el(page,'object-text');
  await field.fill('甲');
  const slide=el(page,'slide'), object=slide.locator('.object[data-edit-id^=text-]');
  const editor=slide.locator('.ProseMirror');
  await object.dblclick();
  await pasteEditorText(editor,'字'.repeat(2001));
  assert.equal(await editor.textContent(),'甲');
  await editor.evaluate(node=>getSelection().collapse(node.firstChild,1));
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  await cdp.send('Input.insertText',{text:'中'});
  await page.waitForFunction(()=>document.getElementById('object-text').value==='甲中');
  await cdp.detach();
  await editor.press('ControlOrMeta+z');
  await editor.waitFor({state:'detached'});
  assert.equal(await field.inputValue(),'甲');
  await slide.press('ControlOrMeta+Shift+z');
  assert.equal(await field.inputValue(),'甲中');
});

regression('text-style-without-range',async({open})=>{
  const page=await open();
  await el(page,'add-text').click();
  const field=el(page,'object-text'), toggle=el(page,'toggle-range-bold');
  const select=async(start,end)=>{
    await field.focus();
    await field.evaluate((node,[start,end])=>node.setSelectionRange(start,end),[start,end]);
    await el(page,'text-color-hint').getByText(start===end?/整个文本框/:/选中的文字/).waitFor();
  };
  await field.fill('甲重点乙');
  const box=el(page,'slide').locator('.object[data-edit-id^=text-]');
  await select(1,3);
  await el(page,'text-range-color').fill('#c62828');
  await el(page,'apply-text-color').click();await toggle.click();
  assert.deepEqual(await box.locator('span').evaluate(node=>[getComputedStyle(node).color,getComputedStyle(node).fontWeight]),['rgb(198, 40, 40)','700']);
  await select(0,4);
  await page.locator('#toggle-range-bold[aria-pressed="mixed"]').waitFor();
  assert.equal(await toggle.getAttribute('aria-pressed'),'mixed');
  assert.equal(await el(page,'text-range-color').getAttribute('data-mixed-color'),'');
  await select(1,3);
  await page.waitForFunction(()=>document.querySelector('#text-range-color').value==='#c62828');
  assert.equal(await el(page,'text-range-color').inputValue(),'#c62828');
  await select(3,3);
  await el(page,'text-range-color').fill('#065fa9');
  await el(page,'apply-text-color').click();
  assert.deepEqual(await box.locator('span').evaluate(node=>[getComputedStyle(node).color,getComputedStyle(node).fontWeight]),['rgb(6, 95, 169)','700']);
  await toggle.click();
  assert.equal(await box.locator('span').count(),0);
  assert.deepEqual(await box.evaluate(node=>[getComputedStyle(node).color,getComputedStyle(node).fontWeight]),['rgb(6, 95, 169)','700']);
  await toggle.click();
  assert.equal(await box.evaluate(node=>getComputedStyle(node).fontWeight),'400');
  await select(1,3);
  await page.locator('[data-toggle="bold"]').click();
  await box.locator('span').waitFor();
  await select(3,3);
  await el(page,'fill-properties').locator('summary').click();
  await el(page,'swatch-color').fill('#006633');
  assert.equal(await box.evaluate(node=>getComputedStyle(node).color),'rgb(0, 102, 51)');
  if(process.env.STUDIO_BOLD_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_BOLD_SCREENSHOT});
});

const third={...target,id:'p03-browser',title:'跳过本页'};
const fourth={...target,id:'p04-browser',title:'末页'};
const laterPages=[third,fourth,...Array.from({length:6},(_,i)=>({...target,id:`p${String(i+5).padStart(2,'0')}-browser`,title:`导航测试 ${i+5}`}))];
regression('move-pages-across-sections-and-keep-the-current-draft',async({root,open})=>{
  const page=await open();
  const grip=id=>page.locator(`[data-page-grip="${id}"]`);
  const row=id=>page.locator('.page-row').filter({has:grip(id)});
  const order=section=>page.locator(`[data-section="${section}"] [data-page]`).evaluateAll(nodes=>nodes.map(n=>n.dataset.page));
  await layer(page,'edge').click();
  await el(page,'object-text').fill('跨节前保留的草稿');await el(page,'object-text').press('Tab');
  const previous=await draft(page,first);
  assert.ok(previous);
  const destination=row(third.id);
  await grip(first).dragTo(destination,{targetPosition:{x:12,y:5}});
  await page.locator(`[data-section="02-export"] [data-page="${first}"][aria-current="page"]`).waitFor();
  assert.deepEqual(await order('02-export'),[first,third.id,fourth.id]);
  assert.deepEqual(await draft(page,first),previous);
  assert.match(await el(page,'file-path').textContent(),new RegExp(`sections/02-export/pages/${first}.html$`));
  await assert.rejects(saved(root,first),{code:'ENOENT'});
  await el(page,'add-section').click();await el(page,'outline-name').fill('空分节');await el(page,'outline-submit').click();
  const empty=page.locator('.section-tag').filter({hasText:'空分节'});
  await empty.click();
  await grip(second).dragTo(empty);
  await page.locator('.page-section').filter({has:empty}).locator(`[data-page="${second}"]`).waitFor();
  assert.deepEqual(await order(section),[]);
  assert.equal(await page.locator('[aria-current="page"]').getAttribute('data-page'),first);
  await grip(third.id).press('Alt+ArrowDown');
  await page.waitForFunction(id=>[...document.querySelectorAll('[data-section="02-export"] [data-page]')].at(-1)?.dataset.page===id,third.id);
  await grip(third.id).press('Alt+ArrowDown');
  const movedSection=page.locator('.page-section').filter({has:empty});
  await movedSection.locator(`[data-page="${third.id}"]`).waitFor();
  await row(fourth.id).scrollIntoViewIfNeeded();
  const {height}=await row(fourth.id).boundingBox();
  await grip(third.id).dragTo(row(fourth.id),{targetPosition:{x:12,y:height-4}});
  await page.waitForFunction(id=>[...document.querySelectorAll('[data-section="02-export"] [data-page]')].at(-1)?.dataset.page===id,third.id);
  if(process.env.STUDIO_CROSS_SECTION_SCREENSHOT)await el(page,'left-panel').screenshot({path:process.env.STUDIO_CROSS_SECTION_SCREENSHOT});
  await page.reload();
  await page.locator(`[data-section="02-export"] [data-page="${first}"][aria-current="page"]`).waitFor();
  assert.deepEqual(await draft(page,first),previous);
  assert.equal(await el(page,'conflict-banner').isHidden(),true);
  await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  const moved=readHTML(await readFile(join(root,'sections','02-export','pages',`${first}.html`),'utf8'),first);
  assert.equal(moved.objects.find(o=>o.id==='edge').text,'跨节前保留的草稿');
},{extraSection:[third,fourth]});

regression('shift-select-and-move-page-range',async({root,open})=>{
  const page=await open();
  const thumb=id=>page.locator(`[data-page="${id}"]`);
  const grip=id=>page.locator(`[data-page-grip="${id}"]`);
  const row=id=>thumb(id).locator('..');
  const sectionAt=id=>page.locator(`[data-section="${id}"]`);
  const order=id=>sectionAt(id).locator('[data-page]').evaluateAll(nodes=>nodes.map(n=>n.dataset.page));
  const current=()=>page.locator('#outline [aria-current="page"]').getAttribute('data-page');
  const range=()=>page.locator('#outline [aria-pressed="true"]').evaluateAll(nodes=>nodes.map(n=>n.dataset.page));
  const drop=async (from,id,after)=>{
    const target=row(id);
    await target.scrollIntoViewIfNeeded();
    const {height}=await target.boundingBox();
    await from.dragTo(target,{targetPosition:{x:12,y:after?height-4:4}});
  };
  await layer(page,'edge').click();
  await el(page,'object-text').fill('批量跨节时保留的草稿');await el(page,'object-text').press('Tab');
  const before=await draft(page,first);
  assert.ok(before);
  await thumb(first).click();
  await thumb(second).click({modifiers:['Shift']});
  assert.deepEqual(await range(),[first,second]);
  await thumb(third.id).press('Shift+Enter');
  assert.deepEqual(await range(),[first,second,third.id]);
  assert.equal(await current(),first,'range selection is independent of the canvas');
  if(process.env.STUDIO_RANGE_SCREENSHOT)await el(page,'left-panel').screenshot({path:process.env.STUDIO_RANGE_SCREENSHOT});
  const manifestPath=join(root,'deck.manifest.json');
  const unchanged=await readFile(manifestPath,'utf8');
  await drop(grip(first),second,false);
  assert.equal(await readFile(manifestPath,'utf8'),unchanged);
  const patches=[];
  page.on('request',req=>{if(req.method()==='PATCH'&&req.url().endsWith('/api/outline'))patches.push(req.postDataJSON());});
  await drop(grip(second),fourth.id,true);
  await sectionAt('02-export').locator(thumb(first)).waitFor();
  assert.deepEqual(patches,[{op:'move-pages',first,last:third.id,target_section:'02-export',target:fourth.id,after:true}]);
  assert.deepEqual(await order(section),[]);
  assert.deepEqual(await order('02-export'),[fourth.id,first,second,third.id]);
  assert.deepEqual(await range(),[first,second,third.id]);
  assert.equal(await current(),first);
  assert.deepEqual(await draft(page,first),before);
  assert.match(await el(page,'file-path').textContent(),/sections\/02-export\/pages\/p01-browser\.html$/);
  await drop(thumb(second),fourth.id,false);
  await page.waitForFunction(id=>document.querySelector('[data-section="02-export"] [data-page]')?.dataset.page===id,first);
  assert.deepEqual(await order('02-export'),[first,second,third.id,fourth.id]);
  await grip(second).press('Alt+ArrowDown');
  await page.waitForFunction(id=>document.querySelector('[data-section="02-export"] [data-page]')?.dataset.page===id,fourth.id);
  assert.deepEqual(await order('02-export'),[fourth.id,first,second,third.id]);
  const empty=sectionAt(section).locator('summary');
  await empty.click();
  await grip(second).dragTo(empty);
  await sectionAt(section).locator(thumb(second)).waitFor();
  assert.deepEqual(await order(section),[first,second,third.id]);
  assert.deepEqual(await order('02-export'),[fourth.id]);
  await grip(second).press('Escape');
  assert.deepEqual(await range(),[]);
  await page.reload();
  await thumb(first).waitFor();
  assert.equal(await current(),first);
  assert.deepEqual(await order(section),[first,second,third.id]);
  assert.deepEqual(await draft(page,first),before);
},{extraSection:[third,fourth]});

regression('reload-preserves-collapsed-outline-sections',async({open})=>{
  const page=await open();
  const firstSection=page.locator(`[data-section="${section}"] details`);
  const nextSection=page.locator('[data-section="02-export"] details');
  for(const detail of [firstSection,nextSection])await detail.locator('summary').click();
  const current=id=>page.locator(`[data-page="${id}"][aria-current="page"]`);
  for(let i=0;i<2;i++){
    await page.reload();
    await current(first).waitFor({state:'attached'});
    await waitStatus(page,'与源文件一致');
    assert.equal(await current(first).isHidden(),true,'loading the canvas must not open the first section');
    assert.equal(await firstSection.evaluate(node=>node.open),false);
    assert.equal(await nextSection.evaluate(node=>node.open),false);
  }
  if(process.env.STUDIO_OUTLINE_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_OUTLINE_SCREENSHOT});
  // Deliberate navigation still reveals the destination, including across sections.
  await el(page,'edit-next-page').click();
  await current(second).waitFor({state:'visible'});
  await el(page,'edit-next-page').click();
  await current(third.id).waitFor({state:'visible'});
},{extraSection:[third]});

regression('editor-page-navigation-follows-outline',async({open})=>{
  const page=await open();
  const thumbnail=id=>page.locator(`[data-page="${id}"]`);
  const current=id=>page.locator(`[data-page="${id}"][aria-current="page"]`);
  const readScroll=id=>el(page,id).evaluate(node=>node.scrollTop);
  async function visibleIn(id,container){
    await page.waitForFunction(({id,container})=>{
      const row=document.querySelector(`[data-page="${id}"][aria-current="page"]`)?.closest('.page-row');
      if(!row?.getClientRects().length)return false;
      const scroll=document.getElementById(container), {top,bottom}=row.getBoundingClientRect();
      const start=scroll.getBoundingClientRect().top+scroll.clientTop;
      return top>=start-1&&bottom<=start+scroll.clientHeight+1;
    },{id,container});
  }
  async function arrow(key,id){
    await page.keyboard.press(key);
    await current(id).waitFor({state:'attached'});
  }

  const initial=await readScroll('left-content');
  await el(page,'slide').focus();
  await page.keyboard.press('Escape');
  await arrow('ArrowRight',second);
  assert.equal(await readScroll('left-content'),initial,'visible destination should not move the list');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'slide');
  const section=page.locator('[data-section="02-export"] details');
  await section.locator('summary').click();
  assert.equal(await section.evaluate(node=>node.open),false);
  await thumbnail(second).focus();
  await arrow('ArrowRight',third.id);
  assert.equal(await section.evaluate(node=>node.open),true);
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.page),third.id);
  for(const item of laterPages.slice(1))await arrow('ArrowRight',item.id);
  const last=laterPages.at(-1).id;
  await visibleIn(last,'left-content');
  assert.ok(await readScroll('left-content')>initial);
  await page.keyboard.press('ArrowRight');
  assert.equal(await current(last).count(),1,'must not wrap at the end');
  if(process.env.STUDIO_OUTLINE_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_OUTLINE_SCREENSHOT});
  await arrow('ArrowLeft',laterPages.at(-2).id);
  await visibleIn(laterPages.at(-2).id,'left-content');
  await el(page,'edit-next-page').click();
  await visibleIn(last,'left-content');

  // The narrow layout has its own thumbnail scrollbox; reopening a user-hidden pane
  // reveals the destination without shifting the whole page.
  await page.setViewportSize({width:500,height:820});
  await el(page,'toggle-left').click();
  await el(page,'slide').evaluate(node=>node.focus({preventScroll:true}));
  await arrow('ArrowLeft',laterPages.at(-2).id);
  assert.equal(await el(page,'left-content').isHidden(),true);
  await el(page,'toggle-left').click();
  await visibleIn(laterPages.at(-2).id,'outline');
  await el(page,'slide').evaluate(node=>node.focus({preventScroll:true}));
  const pageScroll=await page.evaluate(()=>window.scrollY);
  await arrow('ArrowRight',last);
  await visibleIn(last,'outline');
  assert.equal(await page.evaluate(()=>window.scrollY),pageScroll);
  if(process.env.STUDIO_OUTLINE_MOBILE_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_OUTLINE_MOBILE_SCREENSHOT});
  for(const id of [...laterPages.slice(0,-1).reverse().map(item=>item.id),second,first])await arrow('ArrowLeft',id);
  await visibleIn(first,'outline');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await current(first).count(),1,'must not wrap at the start');
},{extraSection:laterPages});

regression('properties-follow-selection-without-reopening',async({open})=>{
  const page=await open(), visible=async(id,expected)=>el(page,id).waitFor({state:expected?'visible':'hidden'});
  await page.keyboard.press('Escape');
  await visible('page-fields',true);await visible('page-effect',false);
  await page.locator('.animation-panel > summary').click();
  await visible('page-effect',true);await visible('object-effect',false);
  assert.equal(await draft(page,first),undefined);
  await layer(page,'picture').click();
  assert.equal(await el(page,'object-name').textContent(),'组合');
  await visible('selection-fields',true);await visible('object-fields',false);await visible('arrow-fields',false);
  await visible('page-effect',false);await visible('object-effect',true);
  await el(page,'toggle-right').click();
  await layer(page,'edge').click();await visible('properties',false);
  await el(page,'toggle-right').click();
  await visible('object-fields',true);await visible('page-fields',false);await visible('selection-fields',false);
  assert.equal(await el(page,'object-id').textContent(),'edge');
  await layer(page,'picture').click();await el(page,'ungroup-selection').click();
  await layer(page,'connector').click();
  await visible('arrow-fields',true);await visible('object-fields',false);await visible('arrow-stroke-properties',true);
  await visible('from-target',false);await el(page,'from-fields').locator('summary').click();await visible('from-target',true);
  await layer(page,'picture').click();
  assert.equal(await el(page,'object-name').textContent(),'图片');
  assert.equal(await el(page,'object-text').getAttribute('aria-label'),'图片替代文本');
  await visible('text-typography',false);
  assert.equal(await el(page,'crop-image').evaluate(node=>!!(node.compareDocumentPosition(document.querySelector('#picture-transparency'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await page.setViewportSize({width:900,height:800});
  await el(page,'resize-right').press('Home');
  await el(page,'studio-settings-toggle').click();
  await el(page,'settings-language').selectOption('en');
  await el(page,'settings-dark').check();
  await el(page,'studio-settings-toggle').click();
  const panel=el(page,'right-panel');
  assert.equal(await panel.evaluate(node=>{const content=node.querySelector('.panel-body');return content.scrollWidth<=content.clientWidth;}),true);
  if(process.env.STUDIO_QA_PREVIEW)await panel.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'properties-picture-dark.png')});
  await el(page,'studio-settings-toggle').click();
  await el(page,'settings-language').selectOption('zh-CN');
  await el(page,'studio-settings-toggle').click();
  await go(page,second);await visible('page-fields',true);await visible('arrow-fields',false);
});

regression('property-disclosures-support-keyboard-and-remember-preferences',async({open})=>{
  const page=await open(), text=el(page,'object-text'), panel=el(page,'properties');
  const summary=el(page,'text-properties').locator('summary'), geometry=el(page,'object-geometry').locator('summary');
  await layer(page,'edge').click();await text.waitFor();
  await summary.press('Space');await text.waitFor({state:'hidden'});
  assert.equal(await summary.evaluate(node=>node===document.activeElement),true);
  await geometry.press('Enter');
  const x=panel.locator('[data-prop="x"]');await x.waitFor();
  await x.fill('1100');await x.press('Tab');
  assert.equal((await draft(page,first)).objects.find(o=>o.id==='edge').x,1100);
  await text.waitFor({state:'hidden'});
  await el(page,'undo').click();
  await go(page,second);await go(page,first);await layer(page,'edge').click();
  await text.waitFor({state:'hidden'});await x.waitFor();
  await page.reload();await layer(page,'edge').click();
  await text.waitFor({state:'hidden'});await x.waitFor();
  await summary.press('Enter');await text.waitFor();
  await text.focus();await panel.evaluate(()=>document.querySelector('#toggle-right').click());
  assert.equal(await el(page,'toggle-right').evaluate(node=>node===document.activeElement),true);
  await el(page,'toggle-right').press('Enter');await text.waitFor();
  if(process.env.STUDIO_QA_PREVIEW)await el(page,'right-panel').screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'properties-desktop.png')});
  for(const width of [900,390]){
    await page.setViewportSize({width,height:800});
    if(width===900)await el(page,'resize-right').press('Home');
    assert.equal(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth),true,`properties must fit at ${width}px`);
    await el(page,'toggle-right').press('Enter');await panel.waitFor({state:'hidden'});
    await el(page,'toggle-right').press('Enter');await text.waitFor();
  }
  if(process.env.STUDIO_QA_PREVIEW)await el(page,'right-panel').screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'properties-narrow.png')});
});

regression('align-and-distribute-in-properties',async({root,open})=>{
  const page=await open(), panel=el(page,'align-fields'), targetMode=el(page,'align-target');
  const align=mode=>panel.locator(`[data-align="${mode}"]`);
  await layer(page,'picture').click();
  await el(page,'align-properties').locator('summary').click();
  assert.equal(await targetMode.inputValue(),'selection');
  await targetMode.selectOption('page');
  await align('center').click();
  const groupDraft=await draft(page,first);
  const groupBox=groupDraft.objects.filter(o=>['picture','label'].includes(o.id));
  assert.deepEqual(groupBox.map(o=>o.x),[445,675]);
  assert.deepEqual(groupDraft.groups,source.groups);
  assert.deepEqual(groupDraft.objects.find(o=>o.id==='connector'),source.objects.at(-1));
  await el(page,'undo').click();
  assert.equal(await draft(page,first),undefined);
  await layer(page,'edge').click();
  await align('left').click();
  assert.equal((await draft(page,first)).objects.find(o=>o.id==='edge').x,0);
  await el(page,'undo').click();
  await layer(page,'picture').click();
  await el(page,'ungroup-selection').click();
  await layer(page,'picture').click();
  assert.equal(await selected(page).count(),1);
  await targetMode.selectOption('selection');
  const horizontal=panel.locator('[data-distribute="x"]');
  assert.equal(await horizontal.isDisabled(),true);
  await layer(page,'label').click({modifiers:['Shift']});
  assert.equal(await horizontal.isDisabled(),true);
  await layer(page,'edge').click({modifiers:['Shift']});
  await horizontal.click();
  const spaced=(await draft(page,first)).objects;
  assert.deepEqual(spaced.slice(0,3).map(o=>o.x),[180,645,1130]);
  await el(page,'undo').click();
  assert.deepEqual((await draft(page,first)).objects.map(o=>o.x),source.objects.map(o=>o.x));
  assert.deepEqual(readHTML(await saved(root,first),first).objects,source.objects);
  if(process.env.STUDIO_QA_PREVIEW){
    await page.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'alignment.png')});
    await page.setViewportSize({width:390,height:760});
    assert.equal(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    await panel.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'alignment-narrow.png')});
  }
});

regression('layer-groups-preserve-stack-and-keyboard-reorder',async({root,open})=>{
  const page=await open(), rows=()=>layers(page).evaluateAll(nodes=>nodes.map(node=>node.dataset.layer));
  assert.deepEqual(await rows(),['connector','edge','label','picture']);
  assert.equal(await page.locator('#layers [data-group="1"]').count(),3);
  assert.equal(await page.locator('#layers [data-group-start][data-row="connector"]').count(),1);
  assert.equal(await page.locator('[data-row="edge"][data-group]').count(),0);
  await layer(page,'label').click();
  assert.equal(await selected(page).count(),3);
  const grip=page.locator('[data-grip="label"]');
  await grip.press('ArrowUp');
  assert.deepEqual(await rows(),['connector','label','edge','picture']);
  assert.equal(await grip.evaluate(node=>node===document.activeElement),true);
  assert.deepEqual((await draft(page,first)).groups,source.groups);
  if(process.env.STUDIO_QA_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'layer-groups.png')});
  await el(page,'ungroup-selection').click();
  assert.equal(await page.locator('#layers [data-group]').count(),0);
  assert.deepEqual(await rows(),['connector','label','edge','picture']);
  assert.deepEqual(readHTML(await saved(root,first),first).groups,source.groups);
});

regression('smart-drag-snaps-and-clears-guides-without-writing-source',async({root,open})=>{
  const page=await open(), slide=el(page,'slide');
  const guides=page.locator('#slide .move-guide');
  const line=slide.locator('.move-guide[data-axis="y"]');
  const rect=await slide.boundingBox(), scale=rect.width/1280;
  const from=[rect.x+1180*scale,rect.y+640*scale], to=[from[0],from[1]+(163-610)*scale];
  await drag(page,from,to);
  await line.waitFor();
  assert.equal(await line.evaluate(node=>node.style.top),'160px');
  assert.equal(await draft(page,first),undefined);
  if(process.env.STUDIO_QA_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'drag-guides.png')});
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await guides.count(),0);
  assert.equal(await draft(page,first),undefined);
  await slide.evaluate(node=>{
    node.addEventListener('gotpointercapture',e=>{node.dataset.qaPointer=e.pointerId;},{once:true});
  });
  await drag(page,from,to);await line.waitFor();
  await slide.evaluate(node=>node.dispatchEvent(new PointerEvent('pointercancel',{pointerId:Number(node.dataset.qaPointer)})));
  await page.mouse.up();
  assert.equal(await guides.count(),0);
  assert.equal(await draft(page,first),undefined);
  await drag(page,from,to);
  await line.waitFor();
  const edge=slide.locator('[data-edit-id=edge]');
  assert.equal(await edge.evaluate(node=>node.style.top),'160px');
  await page.keyboard.down('Alt');
  assert.equal(await guides.count(),0);
  assert.ok(Math.abs(parseFloat(await edge.evaluate(node=>node.style.top))-163)<=1);
  await page.keyboard.up('Alt');
  await line.waitFor();
  await page.mouse.up();
  const moved=(await draft(page,first)).objects.find(o=>o.id==='edge');
  assert.equal(moved.y,160);
  assert.equal(await guides.count(),0);
  await el(page,'undo').click();
  assert.equal(await draft(page,first),undefined);
  assert.deepEqual(readHTML(await saved(root,first),first).objects,source.objects);
});

const snapPage={...target,format:'wide',id:'p03-snap',title:'吸附测试',objects:[
  box('snap-image',95,110,100,80,{image,text:'对齐图片'}),
  box('snap-text',350,200,120,80,{type:'text',text:'对齐文字'}),
]};
regression('smart-drag-aligns-images-and-text-at-different-zoom-levels',async({open})=>{
  const page=await open(), slide=el(page,'slide'), guides=slide.locator('.move-guide');
  await go(page,snapPage.id);
  const shift=async(id,dx,dy)=>{
    const bounds=await slide.locator(`[data-edit-id="${id}"]`).boundingBox();
    const scale=(await slide.boundingBox()).width/1280;
    const from=[bounds.x+bounds.width/2,bounds.y+bounds.height/2];
    await drag(page,from,[from[0]+dx*scale,from[1]+dy*scale]);
  };
  await shift('snap-image',254,13);
  assert.equal(await guides.count(),2);
  await page.mouse.up();
  let [img,text]=(await draft(page,snapPage.id)).objects;
  assert.deepEqual([img.x,img.y],[350,120]);
  await el(page,'zoom-out').click();
  await shift('snap-text',1,-77);
  await guides.first().waitFor();
  await page.mouse.up();
  [img,text]=(await draft(page,snapPage.id)).objects;
  assert.deepEqual([text.x,text.y],[350,120]);
  assert.equal(await guides.count(),0);
  assert.equal(await slide.locator('.ProseMirror').count(),0);
},{extraSection:[snapPage]});



regression('selective-export-temporary-order',async({root,open})=>{
  const page=await open(), launch=el(page,'select-export'), range=el(page,'select-export-range');
  const order=el(page,'select-export-order'), next=el(page,'select-export-next');
  const initial=[first,second,third.id], reordered=[third.id,first,second];
  const ids=()=>order.locator('li').evaluateAll(rows=>rows.map(row=>row.dataset.pageId));
  const rowUp=()=>order.locator(`[data-page-id="${third.id}"]`).getByRole('button',{name:/上移/});
  const manifestBefore=await readFile(join(root,'deck.manifest.json'),'utf8');
  await launch.click();await range.fill('1–3');
  assert.deepEqual(await ids(),initial);
  await rowUp().click();await page.keyboard.press('Enter');
  assert.deepEqual(await ids(),reordered);
  assert.equal(await rowUp().evaluate(node=>document.activeElement===node),true);
  await el(page,'select-export-reset-order').click();
  assert.deepEqual(await ids(),initial);
  await rowUp().click();await rowUp().click();
  await range.fill('1–4');
  assert.deepEqual(await ids(),[...reordered,fourth.id]);
  await range.fill('1–3');
  assert.deepEqual(await ids(),reordered);
  if(process.env.STUDIO_EXPORT_PREVIEW){
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'temporary-export-order.png')});
    await page.setViewportSize({width:390,height:680});
    const bounds=await el(page,'select-export-dialog').boundingBox();
    assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=390&&bounds.y+bounds.height<=680);
    await order.scrollIntoViewIfNeeded();
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'temporary-export-order-narrow.png')});
    await page.setViewportSize({width:1440,height:900});
  }
  await page.keyboard.press('Escape');
  await launch.click();await range.fill('1–3');
  assert.deepEqual(await ids(),initial);
  await rowUp().click();await rowUp().click();
  await el(page,'select-export-format').selectOption('html');
  await next.click();
  const downloaded=page.waitForEvent('download');
  await el(page,'choose-export-download').click();
  const html=await readFile(await (await downloaded).path(),'utf8');
  assert.deepEqual([...html.matchAll(/data-page-id="([^"]+)"/g)].map(match=>match[1]),reordered);

  await launch.click();await range.fill('1–3');
  assert.deepEqual(await ids(),initial);
  await rowUp().click();await rowUp().click();
  if(process.env.STUDIO_REORDERED_PDF){
    await next.click();
    const downloaded=page.waitForEvent('download');
    await el(page,'choose-export-download').click();
    await (await downloaded).saveAs(process.env.STUDIO_REORDERED_PDF);
    assert.equal((await readFile(process.env.STUDIO_REORDERED_PDF)).subarray(0,5).toString(),'%PDF-');
    await launch.click();await range.fill('1–3');
    await rowUp().click();await rowUp().click();
  }
  await page.evaluate(()=>{window.print=()=>{
    window.printedPages=[...document.querySelectorAll('#print-deck .slide')].map(slide=>slide.dataset.pageId);
  };});
  await page.route('**/api/pdf?*',async route=>{
    assert.deepEqual(route.request().postDataJSON().models.map(model=>model.id),reordered);
    await route.fulfill({status:501,json:{error:'No renderer'}});
  });
  await next.click();await el(page,'choose-export-download').click();
  await page.waitForFunction(()=>window.printedPages?.length);
  assert.deepEqual(await page.evaluate(()=>window.printedPages),reordered);
  assert.equal(await readFile(join(root,'deck.manifest.json'),'utf8'),manifestBefore);
  assert.equal(await saved(root,first),renderHTML(source));
  assert.equal(await draft(page,first),undefined);
},{extraSection:[{...third,objects:[box('pdf-marker',40,40,220,60,{text:'PDF page three'})]},fourth]});

regression('toolbar exports this page or all pages in either format',async({root,open})=>{
  const {parseReviewFile}=await import('../workbench/review.mjs');
  const page=await open();
  await notes(page,'On the first page');
  await go(page,second);await el(page,'add-text').click();
  await el(page,'object-text').fill('Visible second-page draft');
  await el(page,'object-text').press('Tab');
  const downloadHTML=async(id,expected)=>{
    await el(page,id).click();
    assert.equal(await el(page,'export-review').isChecked(),true);
    const pending=page.waitForEvent('download');
    await el(page,'choose-export-download').click();
    const html=await readFile(await (await pending).path(),'utf8');
    assert.deepEqual(parseReviewFile(html).pages.map(entry=>entry.id),expected);
    assert.match(html,/Visible second-page draft/);
  };
  await downloadHTML('export',[second]);
  await downloadHTML('export-all-html',[first,second]);

  const requests=[];
  await page.route('**/api/pdf?*',async route=>{
    requests.push(route.request().postDataJSON());
    await route.fulfill({status:501,json:{error:'No renderer'}});
  });
  await page.evaluate(()=>{window.print=()=>{
    window.printedPages=[...document.querySelectorAll('#print-deck .slide')].map(node=>node.dataset.pageId);
    window.dispatchEvent(new Event('afterprint'));
  };});
  for(const [id,expected] of [['export-current-pdf',[second]],['edit-export-pdf',[first,second]]]){
    await el(page,id).click();
    await el(page,'choose-export-download').click();
    await page.waitForFunction(length=>window.printedPages?.length===length,expected.length);
    assert.deepEqual(await page.evaluate(()=>window.printedPages),expected);
    const request=requests.at(-1);
    assert.deepEqual((request.models??request).map(model=>model.id),expected);
    if(expected.length===1)assert.ok(request.manifest_revision);
  }
  assert.equal(await saved(root,first),renderHTML(source));
  assert.equal(await saved(root,second),renderHTML(target));
  if(process.env.STUDIO_QA_PREVIEW)await page.locator('.topbar').screenshot({path:join(process.env.STUDIO_QA_PREVIEW,'toolbar-export.png')});
});

regression('conditional-export',async({root,open})=>{
  const page=await open();
  const button=el(page,'select-export'), dialog=el(page,'select-export-dialog');
  const format=el(page,'select-export-format'), range=el(page,'select-export-range');
  const next=el(page,'select-export-next'), summary=el(page,'select-export-summary');
  const choose=label=>dialog.getByRole('checkbox',{name:label});
  const download=async()=>{
    await next.click();
    const pending=page.waitForEvent('download');
    await el(page,'choose-export-download').click();
    return pending;
  };
  assert.equal(await page.locator('.export-pair:has(#edit-export-pdf) + #select-export').count(),1);
  await layer(page,'edge').click();
  await el(page,'object-text').fill('条件导出的浏览器草稿');
  await el(page,'object-text').press('Tab');
  await waitStatus(page,'草稿已自动保存');
  // An off-page draft is reviewed and pinned through the separate save dialog.
  await go(page,second);await el(page,'add-text').click();
  await el(page,'object-text').fill('第二页已确认的草稿');await el(page,'object-text').press('Tab');
  await go(page,first);
  await button.click();
  assert.equal(await next.isDisabled(),true);
  assert.equal(await format.evaluate(node=>document.activeElement===node),true);
  await range.fill('3-2');
  assert.match(await summary.innerText(),/起点不得大于终点/);
  await range.fill('5');
  assert.equal(await next.isDisabled(),true);
  assert.equal(await el(page,'select-export-numbers').isHidden(),true);
  assert.equal(await el(page,'select-export-drafts').isHidden(),true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await button.evaluate(node=>document.activeElement===node),true);

  await button.click();
  await choose('回归测试（2 页）').check();
  assert.equal(await choose(/2\. 浏览器回归目标页/).isChecked(),true);
  await choose(/2\. 浏览器回归目标页/).uncheck();
  assert.equal(await choose('回归测试（2 页）').evaluate(node=>node.indeterminate),true);
  await choose('回归测试（2 页）').check();
  await range.fill('4、1-2');
  await format.selectOption('html');
  assert.match(await summary.innerText(),/3 页.*离线 HTML/);
  assert.equal(await el(page,'select-export-numbers').innerText(),'最终页码：1–2、4');
  assert.equal(await el(page,'select-export-drafts').innerText(),'使用浏览器草稿：第 1–2 页');
  if(process.env.STUDIO_EXPORT_PREVIEW){
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'conditional-export.png')});
    await page.setViewportSize({width:390,height:680});
    const bounds=await dialog.boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390&&bounds.y+bounds.height<=680);
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'conditional-export-narrow.png')});
    await page.setViewportSize({width:1440,height:900});
  }
  await next.click();await el(page,'export-dialog').waitFor();
  await page.evaluate(id=>{
    const key=Object.keys(localStorage).find(key=>key.startsWith('html-studio:v1:')&&key.endsWith(`:${id}`));
    const newer=JSON.parse(localStorage.getItem(key));
    newer.model.objects[0].text='确认后出现的另一版本';localStorage.setItem(key,JSON.stringify(newer));
  },second);
  const deckDownload=page.waitForEvent('download');await el(page,'choose-export-download').click();
  const deck=await deckDownload;
  assert.match(deck.suggestedFilename(),/选页\.html$/);
  const deckPath=join(root,'exported.html');
  await deck.saveAs(deckPath);
  const offline=await browser.newContext({offline:true});
  try {
    const exported=await offline.newPage();
    await exported.goto(pathToFileURL(deckPath).href);
    assert.deepEqual(await exported.locator('.slide').evaluateAll(nodes=>nodes.map(node=>node.dataset.pageId)),[first,second,fourth.id]);
    assert.match(await exported.locator(`#page-${first}`).innerText(),/条件导出的浏览器草稿/);
    assert.match(await exported.locator(`#page-${second}`).innerText(),/第二页已确认的草稿/);
    assert.doesNotMatch(await exported.locator(`#page-${second}`).innerText(),/确认后出现的另一版本/);
    assert.equal(await exported.locator('#font-licenses').count(),1);
    assert.equal(await exported.evaluate(async()=>{
      await document.fonts.load('14px "Source Han Sans SC"','浏览');
      return [...document.fonts].some(font=>font.family==='Source Han Sans SC'&&font.status==='loaded');
    }),true);
    await el(exported,'sr-page-trigger').click();
    await el(exported,'sr-page-choices').locator('[data-page-choice="'+fourth.id+'"]').click();
    assert.equal(new URL(exported.url()).hash,`#page-${fourth.id}`);
    assert.equal(await el(exported,'page-'+fourth.id).isVisible(),true);
    assert.equal(await el(exported,'page-'+first).isVisible(),false);
    if(process.env.STUDIO_EXPORT_PREVIEW){
      await exported.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'exported-multipage.png')});
      await deck.saveAs(join(process.env.STUDIO_EXPORT_PREVIEW,'exported-multipage.html'));
    }
  } finally {await offline.close();}

  await button.click();await format.selectOption('html');
  await choose(/4\. 末页/).check();
  const html=await download();
  assert.equal(html.suggestedFilename(),`${fourth.id}.html`);
  const htmlBytes=await readFile(await html.path(),'utf8');
  assert.match(htmlBytes,/data:font\/woff2;base64,/);
  const {parseReviewFile}=await import('../workbench/review.mjs');
  assert.deepEqual(parseReviewFile(htmlBytes).pages.map(p=>p.id),[fourth.id]);
  assert.doesNotMatch(htmlBytes,/id="slide-model"/);
  await button.click();await el(page,'select-export-current').click();
  await el(page,'select-export-clear').click();assert.equal(await next.isDisabled(),true);
  await range.fill('4, 1-2');
  if(process.env.STUDIO_QA_PDF){
    const pdf=await download();await pdf.saveAs(process.env.STUDIO_QA_PDF);
    assert.equal((await readFile(process.env.STUDIO_QA_PDF)).subarray(0,5).toString(),'%PDF-');
    await button.click();await range.fill('4, 1-2');
  }
  // Exercise the selected-page PDF fallback without needing a system PDF renderer in CI.
  await page.evaluate(()=>{window.print=()=>{window.printedPages=[...document.querySelectorAll('#print-deck .slide')].map(slide=>slide.dataset.pageId);};});
  await page.route('**/api/pdf?*',async route=>{
    const {models,manifest_revision}=route.request().postDataJSON();
    assert.deepEqual(models.map(model=>model.id),[first,second,fourth.id]);
    assert.match(manifest_revision,/^sha256:/);
    await route.fulfill({status:501,json:{error:'No renderer'}});
  });
  await next.click();await el(page,'choose-export-download').click();
  await page.waitForFunction(()=>window.printedPages?.length);
  assert.deepEqual(await page.evaluate(()=>window.printedPages),[first,second,fourth.id]);
  assert.equal(await saved(root,first),renderHTML(source));
  assert.equal((await draft(page,first)).objects.find(o=>o.id==='edge').text,'条件导出的浏览器草稿');
  assert.equal((await draft(page,second)).objects[0].text,'确认后出现的另一版本');
  assert.equal(await saved(root,second),renderHTML(target));

  // The browser HTML route also rejects a changed catalog instead of delivering the reviewed numbers under a new order.
  await button.click();await range.fill('1–2');await format.selectOption('html');await next.click();
  await page.route('**/api/manifest',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),manifest_revision:'changed-in-test'}});
  },{times:1});
  const unexpected=[];page.on('download',file=>unexpected.push(file.suggestedFilename()));
  await el(page,'choose-export-download').click();
  await page.getByText('大纲已更新，请刷新工作台后重选导出范围。',{exact:true}).waitFor();
  assert.deepEqual(unexpected,[]);
},{extraSection:[third,fourth]});

regression('line-styles-and-elbow-interaction',async({root,open})=>{
  const page=await open(), slide=el(page,'slide'), picker=el(page,'insert-line-style'), style=el(page,'connector-style');
  const styles=['line','elbow','line-arrow','elbow-arrow','line-double','elbow-double'];
  assert.deepEqual(await picker.locator('option').evaluateAll(nodes=>nodes.map(o=>o.value)),styles);
  await picker.selectOption('elbow-double');await el(page,'add-arrow').click();
  const id=(await draft(page,first)).objects.at(-1).id, object=slide.locator(`[data-edit-id="${id}"]`);
  assert.equal(await style.inputValue(),'elbow-double');
  assert.equal(await object.locator('polygon').count(),2);
  const point=async(x,y)=>{
    const bounds=await slide.boundingBox();return [bounds.x+x*bounds.width/1280,bounds.y+y*bounds.height/720];
  };
  const bendHandle=slide.locator('[data-bend]');
  await bendHandle.press('ArrowRight');
  assert.equal((await draft(page,first)).objects.at(-1).elbow,51);
  const anchor=await bendHandle.boundingBox();
  await drag(page,[anchor.x+anchor.width/2,anchor.y+anchor.height/2],await point(700,360));await page.mouse.up();
  const bent=(await draft(page,first)).objects.at(-1);
  assert.ok(bent.elbow>50);
  const bendX=bent.from.x+(bent.to.x-bent.from.x)*bent.elbow/100;
  await page.keyboard.press('Escape');
  await page.mouse.click(...await point(bendX,360));
  assert.equal(await el(page,'object-id').textContent(),id);
  await style.selectOption('elbow');assert.equal(await object.locator('polygon').count(),0);
  await style.selectOption('elbow-arrow');assert.equal(await object.locator('polygon').count(),1);
  await el(page,'from-fields').locator('summary').click();
  await el(page,'from-target').selectOption('picture');
  const oldPath=await object.locator('.arrow-shaft').getAttribute('d');
  await layer(page,'picture').click();await page.keyboard.press('ArrowDown');
  assert.notEqual(await object.locator('.arrow-shaft').getAttribute('d'),oldPath);
  await layer(page,id).click();
  if(process.env.STUDIO_ELBOW_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_ELBOW_SCREENSHOT});
  await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  const stored=readHTML(await saved(root,first),first).objects.find(o=>o.id===id);
  assert.deepEqual(stored.from,{target:'picture',side:'right'});assert.equal(stored.elbow,bent.elbow);
  await page.reload();await waitStatus(page,'与源文件一致');await layer(page,id).click();
  assert.equal(await style.inputValue(),'elbow-arrow');
});

regression('shape-gallery-insert-style-and-writeback',async({root,open})=>{
  const page=await open(), trigger=el(page,'open-shapes'), gallery=el(page,'shape-gallery'), slide=el(page,'slide');
  await trigger.click();
  await gallery.waitFor();
  assert.equal(await gallery.locator('#block-shapes button').count(),9);
  assert.equal(await gallery.locator('#basic-shapes button').count(),6);
  if(process.env.STUDIO_SHAPES_QA)await page.screenshot({path:join(process.env.STUDIO_SHAPES_QA,'shape-gallery.png')});
  await page.keyboard.press('Escape');await gallery.waitFor({state:'hidden'});
  await trigger.press('Enter');
  await gallery.getByRole('button',{name:'弧形箭头',exact:true}).press('Enter');
  await gallery.waitFor({state:'hidden'});
  const added=(await draft(page,first)).objects.at(-1);
  assert.equal(added.type,'shape');assert.equal(added.shape,'curved-arrow');
  const art=slide.locator(`[data-edit-id="${added.id}"] .shape-art path`);
  assert.equal(await art.getAttribute('fill'),THEME.accent);
  assert.equal(await el(page,'object-name').textContent(),'弧形箭头');
  await el(page,'border-properties').locator('summary').click();
  const stroke=el(page,'border-properties').locator('[data-prop="borderWidth"]');
  await stroke.fill('6');await stroke.press('Tab');
  assert.equal(await art.getAttribute('stroke-width'),'6');
  if(process.env.STUDIO_SHAPES_QA)await page.screenshot({path:join(process.env.STUDIO_SHAPES_QA,'inserted-shape.png')});
  await review(page);await approve(page,200);await waitStatus(page,'与源文件一致');
  const html=await saved(root,first);
  assert.match(html,/class="shape-art"/);
  assert.deepEqual(readHTML(html,first).objects.at(-1),{...added,borderWidth:6});
  await page.reload();await waitStatus(page,'与源文件一致');
  assert.equal(await art.getAttribute('stroke-width'),'6');
  await page.setViewportSize({width:390,height:800});
  await trigger.click();await gallery.waitFor();
  const bounds=await gallery.boundingBox();
  assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390&&bounds.y>=0&&bounds.y+bounds.height<=800,JSON.stringify(bounds));
  if(process.env.STUDIO_SHAPES_QA)await page.screenshot({path:join(process.env.STUDIO_SHAPES_QA,'shape-gallery-mobile.png')});
});

regression('group-aspect-ratio-fields-keyboard-and-drag',async({open})=>{
  const page=await open(), slide=el(page,'slide'), width=el(page,'selection-w'), height=el(page,'selection-h'), lock=el(page,'selection-lock-ratio');
  const boxSize=async()=>[Number(await width.inputValue()),Number(await height.inputValue())];
  const resize=async(field,value)=>{await field.fill(String(value));await field.press('Tab');};
  await layer(page,'picture').click();await el(page,'ungroup-selection').click();
  await layer(page,'picture').click();await layer(page,'label').click({modifiers:['Shift']});
  await el(page,'group-selection').click();
  assert.deepEqual(await boxSize(),[390,220]);
  assert.equal(await lock.isChecked(),true);
  await resize(width,468);assert.deepEqual(await boxSize(),[468,264]);
  const before=await draft(page,first);
  await lock.uncheck();assert.deepEqual(await draft(page,first),before);
  const handle=slide.locator('.resize');
  assert.match(await handle.getAttribute('aria-label'),/自由缩放/);
  await resize(width,510);assert.deepEqual(await boxSize(),[510,264]);
  await handle.press('Shift+ArrowDown');assert.deepEqual(await boxSize(),[529,274]);
  await handle.press('ControlOrMeta+z');assert.deepEqual(await boxSize(),[510,264]);
  const dragHandle=async(dx,dy)=>{
    const r=await handle.boundingBox(), bounds=await slide.boundingBox(), scale=bounds.width/1280;
    const x=r.x+r.width/2, y=r.y+r.height/2;
    await drag(page,[x,y],[x+dx*scale,y+dy*scale]);await page.mouse.up();
  };
  await dragHandle(40,-30);assert.deepEqual(await boxSize(),[550,234]);
  const resized=await draft(page,first);
  assert.deepEqual(resized.groups,[['picture','label']]);
  assert.equal(resized.objects[0].image,before.objects[0].image);
  assert.equal(resized.objects[1].size,before.objects[1].size);
  assert.deepEqual(resized.objects.at(-1),source.objects.at(-1));
  if(process.env.STUDIO_SHAPES_QA)await page.screenshot({path:join(process.env.STUDIO_SHAPES_QA,'group-resize.png')});
  await lock.check();
  await dragHandle(55,23.4);assert.deepEqual(await boxSize(),[605,257]);
  assert.deepEqual((await draft(page,first)).groups,resized.groups);
});

regression('shift-resize-and-three-handles-on-marquee-selection',async({open})=>{
  const page=await open(), slide=el(page,'slide'), lock=el(page,'selection-lock-ratio');
  const corner=slide.locator('.resize'), side=axis=>slide.locator(`[data-resize-axis="${axis}"]`);
  const size=()=>slide.locator('.selection').evaluate(el=>[parseFloat(el.style.width),parseFloat(el.style.height)]);
  const bounds=await slide.boundingBox(), scale=bounds.width/1280;
  const point=(x,y)=>[bounds.x+x*scale,bounds.y+y*scale];
  async function dragResize(handle,dx,dy){
    const r=await handle.boundingBox(), x=r.x+r.width/2,y=r.y+r.height/2;
    await drag(page,[x,y],[x+dx*scale,y+dy*scale]);
  }
  await layer(page,'picture').click();await el(page,'ungroup-selection').click();
  await layer(page,'label').click();
  const objectLock=el(page,'object-lock-ratio');
  await objectLock.uncheck();
  await dragResize(corner,40,0);
  assert.deepEqual(await size(),[200,60]);
  await page.keyboard.down('Shift');
  assert.deepEqual(await size(),[195,73]);
  await page.keyboard.up('Shift');
  assert.deepEqual(await size(),[200,60]);
  await page.keyboard.down('Shift');await page.mouse.up();await page.keyboard.up('Shift');
  assert.deepEqual(await size(),[195,73]);
  await el(page,'undo').click();
  await layer(page,'connector').click();await el(page,'delete').click();
  await drag(page,point(160,140),point(590,400));await page.mouse.up();
  assert.ok(await corner.isVisible()&&await side('w').isVisible()&&await side('h').isVisible());
  assert.deepEqual(await size(),[390,220]);
  await lock.uncheck();
  await dragResize(side('w'),39,65);await page.mouse.up();
  assert.deepEqual(await size(),[429,220]);
  await page.keyboard.down('Shift');
  await dragResize(side('h'),-50,22);await page.mouse.up();await page.keyboard.up('Shift');
  assert.deepEqual(await size(),[472,242]);
  assert.equal(await lock.isChecked(),false);
  if(process.env.STUDIO_SHAPES_QA)await page.screenshot({path:join(process.env.STUDIO_SHAPES_QA,'marquee-resize.png')});
});

regression('shared-page-bands-apply-across-sizes-without-writing-page-entities',async({root,open})=>{
  const page=await open(), openBands=el(page,'page-bands-open'), dialog=el(page,'page-bands-dialog');
  const field=name=>dialog.locator(`[name="${name}"]`);
  const bytes=await Promise.all([saved(root,first),saved(root,second)]);
  await el(page,'slide').press('Escape');
  const bandsTab=name=>dialog.locator(`.page-band-tabs [data-band="${name}"]`);
  const preview=el(page,'page-bands-slide');
  const slide=el(page,'slide'), manifest=()=>readFile(join(root,'deck.manifest.json'),'utf8');
  const initialManifest=await manifest();
  async function doubleClickMargin(fraction){
    const point=await slide.evaluate((node,fraction)=>{
      const {top,left,width,height}=node.getBoundingClientRect(), y=top+height*fraction;
      for(const x of [.1,.3,.5,.7,.9].map(part=>left+width*part))
        if(document.elementFromPoint(x,y)===node)return {x,y};
    },fraction);
    assert.ok(point,'a blank area is available at the page edge');
    await page.mouse.dblclick(point.x,point.y);
  }
  await doubleClickMargin(.05);
  await dialog.waitFor();
  assert.ok(await field('header-text').evaluate(node=>node===document.activeElement));
  await field('header-text').fill('未应用的页眉');
  assert.equal(await preview.locator('.deck-header').textContent(),'未应用的页眉');
  assert.equal(await slide.locator('.deck-header').count(),0);
  assert.equal(await manifest(),initialManifest);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await manifest(),initialManifest);
  assert.equal(await openBands.isVisible(),false);
  await el(page,'page-settings').locator('summary').click();
  await openBands.click();
  assert.equal(await field('header-text').inputValue(),'');
  await field('header-text').fill('统一页眉 <标题>');
  await field('header-align').selectOption('center');
  await field('header-size').fill('20');
  const handle=el(page,'band-position-handle'), sheet=el(page,'page-bands-sheet');
  async function dragAnchor(x,y){
    const target=await sheet.boundingBox(), grip=await handle.boundingBox();
    await drag(page,[grip.x+grip.width/2,grip.y+grip.height/2],[target.x+target.width*x,target.y+target.height*y]);
    await page.mouse.up();
  }
  await dragAnchor(.65,.12);
  assert.equal(await field('header-x').inputValue(),'65');
  assert.equal(await field('header-y').inputValue(),'12');
  await handle.press('ArrowDown');
  assert.equal(await field('header-y').inputValue(),'13');
  assert.equal(await preview.locator('.deck-header').evaluate(el=>el.style.top),'13%');
  if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'page-bands-header.png'),animations:'disabled'});
  await bandsTab('footer').click();
  assert.ok(await field('footer-text').evaluate(node=>node===document.activeElement));
  await field('footer-text').fill('统一页脚');
  await field('footer-color').fill('#065fa9');
  assert.equal(await field('footer-x').getAttribute('placeholder'),'95');
  assert.equal(await sheet.locator('.page-band-ruler:visible').count(),2);
  await dragAnchor(.84,.88);
  assert.equal(await field('footer-x').inputValue(),'84');
  assert.equal(await field('footer-y').inputValue(),'12');
  await handle.press('ArrowUp');
  assert.equal(await field('footer-y').inputValue(),'13');
  await handle.press('ArrowDown');
  assert.equal(await manifest(),initialManifest);
  const position=node=>node.evaluate(el=>[el.style.right,el.style.bottom]);
  assert.deepEqual(await position(preview.locator('.deck-footer')),['16%','12%']);
  assert.equal(await el(page,'page-bands-sheet').evaluate(el=>el.style.getPropertyValue('--band-x')),'84%');
  assert.equal(await preview.locator('.deck-header').evaluate(node=>node.style.fontSize),'20px');
  assert.equal(await preview.locator('.deck-footer').evaluate(node=>node.style.color),'rgb(6, 95, 169)');
  if(process.env.STUDIO_EXPORT_PREVIEW){
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'page-bands.png'),animations:'disabled'});
    const viewport=page.viewportSize();
    await page.setViewportSize({width:390,height:700});
    await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'page-bands-narrow.png'),animations:'disabled'});
    await page.setViewportSize(viewport);
  }
  await el(page,'page-bands-submit').click();
  await dialog.waitFor({state:'hidden'});
  const header=el(page,'slide').locator('.deck-header'), footer=el(page,'slide').locator('.deck-footer');
  const styles=el=>el.evaluate(node=>[node.textContent,node.style.textAlign,node.style.fontSize,node.style.color]);
  assert.deepEqual(await styles(header),['统一页眉 <标题>','center','20px','rgb(23, 59, 89)']);
  const footerStyle=await styles(footer);
  assert.equal(await header.evaluate(el=>el.style.top),'13%');
  assert.deepEqual(footerStyle,['统一页脚','right','16px','rgb(6, 95, 169)']);
  await go(page,second);
  assert.deepEqual(await styles(footer),footerStyle);
  assert.deepEqual(await position(footer),['16%','12%']);
  await doubleClickMargin(.95);
  await dialog.waitFor();
  assert.ok(await field('footer-text').evaluate(node=>node===document.activeElement));
  assert.equal(await field('footer-x').inputValue(),'84');
  assert.equal(await field('footer-y').inputValue(),'12');
  await field('footer-text').fill('从第二页统一修改');
  await dialog.locator('.page-band-zone[data-band=header]').click();
  assert.ok(await field('header-text').evaluate(node=>node===document.activeElement));
  await field('header-text').fill('');
  assert.equal(await preview.locator('.deck-header').count(),0);
  assert.equal(await header.textContent(),'统一页眉 <标题>');
  await el(page,'page-bands-submit').click();
  await dialog.waitFor({state:'hidden'});
  await go(page,first);
  assert.equal(await footer.textContent(),'从第二页统一修改');
  await page.reload();
  await footer.waitFor();
  assert.equal(await footer.textContent(),'从第二页统一修改');
  assert.equal(await header.count(),0);
  assert.deepEqual(await position(footer),['16%','12%']);
  assert.deepEqual(await Promise.all([saved(root,first),saved(root,second)]),bytes);
  await el(page,'export-all-html').click();
  const pending=page.waitForEvent('download');
  await el(page,'choose-export-download').click();
  const html=await readFile(await (await pending).path(),'utf8');
  assert.equal((html.match(/<footer class="deck-footer"[^>]*bottom:12%;left:5%;right:16%[^>]*>从第二页统一修改<\/footer>/g)??[]).length,2);
});

regression('wheel-zoom-and-middle-drag-object',async({open})=>{
  const page=await open(), slide=el(page,'slide'), stage=el(page,'stage');
  const scale=()=>slide.evaluate(node=>node.getBoundingClientRect().width/node.offsetWidth);
  const before=await scale();
  await stage.hover();
  await page.mouse.wheel(0,-120);
  assert.equal(await scale(),before);
  await page.keyboard.down('Control');
  try{
    await page.mouse.wheel(0,-120);
    await page.waitForFunction(value=>document.getElementById('slide').getBoundingClientRect().width/
      document.getElementById('slide').offsetWidth>value,before);
  }finally{await page.keyboard.up('Control');}
  const object=slide.locator('[data-edit-id="edge"]');
  await object.scrollIntoViewIfNeeded();
  const rect=await object.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  await page.mouse.down({button:'middle'});
  await page.mouse.move(rect.x+rect.width/2-24,rect.y+rect.height/2-16,{steps:5});
  await page.mouse.up({button:'middle'});
  const changed=(await draft(page,first)).objects.find(o=>o.id==='edge');
  assert.ok(changed.x<1130&&changed.y<610);
  await el(page,'object-geometry').locator('summary').click();
  await el(page,'object-lock-ratio').check();
  const w=page.locator('[data-prop="w"]'), h=page.locator('[data-prop="h"]');
  await w.fill('90');await w.press('Tab');
  assert.equal(await h.inputValue(),'66');
  await el(page,'object-lock-ratio').uncheck();
  await w.fill('100');await w.press('Tab');
  assert.equal(await h.inputValue(),'66');
  await el(page,'add-text').click();
  const textWidth=Number(await w.inputValue()), textHeight=await h.inputValue();
  const widthDot=slide.locator('[data-resize-axis=w]');
  await widthDot.press('ArrowRight');
  assert.equal(Number(await w.inputValue()),textWidth+1);
  assert.equal(await h.inputValue(),textHeight);
  const heightDot=slide.locator('[data-resize-axis=h]');
  await heightDot.press('Shift+ArrowDown');
  assert.equal(Number(await h.inputValue()),Number(textHeight)+10);
  assert.equal(Number(await w.inputValue()),Math.round((textWidth+1)*(Number(textHeight)+10)/Number(textHeight)));
  await el(page,'object-lock-ratio').check();
  assert.equal(await widthDot.count(),0);
  await el(page,'object-lock-ratio').uncheck();
  await el(page,'zoom-fit').click();
  if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'canvas-resize.png')});
});

regression('review-html-offline-save-current-or-all',async({root})=>{
  const {renderReviewHTML}=await import('../workbench/review-html.mjs');
  const {freezeReviewPage,parseReviewFile}=await import('../workbench/review.mjs');
  const third='p03-browser', workspaceId='dc44c809-2390-4ac2-a456-e67810a5f18d';
  const snapshots=[...pages,{...target,id:third,title:'最后一页'}].map(model=>freezeReviewPage(model,{
    view:'source',sourceRevision:revision(renderHTML(model)),sourceModifiedAt:'2026-12-10T00:00:00.000Z'
  }));
  const html=await renderReviewHTML(snapshots,{title:'Offline',embeddedFaces:'',licenses:''},{workspaceId});
  const original=join(root,'review.html'), copy=join(root,'selected.html');
  await writeFile(original,html);
  const context=await browser.newContext({offline:true,acceptDownloads:true});
  const noScript=await browser.newContext({offline:true,javaScriptEnabled:false});
  try{
    await context.addInitScript(()=>{
      window.pickerMode='cancel';
      window.showSaveFilePicker=async options=>{
        window.pickerOptions=options;
        if(window.pickerMode==='cancel')throw new DOMException('Canceled','AbortError');
        if(window.pickerMode==='blocked')throw new DOMException('Blocked','SecurityError');
        return {createWritable:async()=>({
          write:async blob=>{window.pickerHTML=await blob.text();},
          close:async()=>{window.pickerClosed=true;}
        })};
      };
    });
    const page=await context.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(pathToFileURL(original).href+'#page-'+second);
    const open=el(page,'sr-save-open'), dialog=el(page,'sr-save-dialog'), saveCurrent=el(page,'sr-save-current'), saveAll=el(page,'sr-save-all');
    const toggle=el(page,'sr-review-toggle'), body=el(page,'sr-body');
    await toggle.click();
    await body.fill('尚未提交');
    await open.click();
    assert.equal(await dialog.isVisible(),false);
    assert.equal(await body.evaluate(node=>node===document.activeElement),true);
    await body.fill('另一页的批注');
    await el(page,'sr-submit').click();
    await open.click();
    assert.equal(await saveCurrent.textContent(),'保存本页');
    assert.equal(await saveAll.textContent(),'保存全部');
    await saveAll.click();
    assert.equal(await dialog.isVisible(),true,'canceling native save keeps the selection open');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await el(page,'sr-prev').click();
    await body.fill('应保留的批注');
    await el(page,'sr-submit').click();
    await open.click();
    const preview=process.env.STUDIO_EXPORT_PREVIEW;
    if(preview)await page.screenshot({path:join(preview,'review-save-pages.png')});
    await page.setViewportSize({width:360,height:720});
    const bounds=await dialog.boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=360);
    if(preview)await page.screenshot({path:join(preview,'review-save-pages-narrow.png')});
    await page.evaluate(()=>{window.pickerMode='write';});
    await saveCurrent.click();
    await dialog.waitFor({state:'hidden'});
    const native=await page.evaluate(()=>({html:window.pickerHTML,closed:window.pickerClosed,options:window.pickerOptions}));
    assert.equal(native.closed,true);
    assert.match(native.options.suggestedName,/\.html$/);
    const packet=parseReviewFile(native.html);
    assert.equal(packet.workspaceId,workspaceId);
    assert.deepEqual(packet.pages.map(p=>p.id),[first]);
    assert.deepEqual(packet.operations.map(o=>o.body),['应保留的批注']);
    const unsaved=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
    assert.equal(await unsaved(),true,'the omitted page still has unsaved feedback');
    await page.evaluate(()=>{window.pickerMode='blocked';});
    await open.click();
    await saveCurrent.click();
    await el(page,'sr-save-status').getByText(/无法打开另存为/).waitFor();
    const download=page.waitForEvent('download');
    await saveAll.click();
    await (await download).saveAs(copy);
    const full=parseReviewFile(await readFile(copy,'utf8'));
    assert.deepEqual(full.pages.map(p=>p.id),[first,second,third]);
    assert.deepEqual(full.operations.map(o=>o.pageId),[second,first]);
    assert.equal(await unsaved(),false);
    assert.equal(await readFile(original,'utf8'),html);
    const reopened=await context.newPage();
    await reopened.goto(pathToFileURL(copy).href);
    assert.deepEqual(await reopened.locator('main > .sheet').evaluateAll(nodes=>nodes.map(node=>node.id)),
      ['page-'+first,'page-'+second,'page-'+third]);
    await el(reopened,'sr-review-toggle').click();
    assert.match(await el(reopened,'sr-threads').textContent(),/应保留的批注/);
    await el(reopened,'sr-next').click();
    assert.equal(await el(reopened,'sr-page').inputValue(),second);
    await el(reopened,'sr-save-open').click();
    assert.equal(await el(reopened,'sr-save-current').isVisible(),true);
    const plain=await noScript.newPage();
    await plain.goto(pathToFileURL(copy).href);
    assert.deepEqual(await plain.locator('#sr-fallback a').allTextContents(),['1. '+source.title,'2. '+target.title,'3. 最后一页']);
    await plain.locator('#sr-fallback a').last().click();
    assert.equal(new URL(plain.url()).hash,'#page-'+third);
    assert.equal(await el(plain,'sr-save-open').isVisible(),false);
  }finally{await Promise.all([context.close(),noScript.close()]);}
});

regression('review-html-offline-copy-and-json',async({root})=>{
  const {renderReviewHTML}=await import('../workbench/review-html.mjs');
  const {freezeReviewPage,parseReviewFile}=await import('../workbench/review.mjs');
  const snapshots=pages.map(model=>freezeReviewPage(model,{
    view:'source',sourceRevision:revision(renderHTML(model)),sourceModifiedAt:'2026-12-10T00:00:00.000Z'
  }));
  const html=await renderReviewHTML(snapshots,{title:'Offline',embeddedFaces:'',licenses:''},
    {workspaceId:'dc44c809-2390-4ac2-a456-e67810a5f18d'});
  const original=join(root,'review.html'), copy=join(root,'return.html');
  await writeFile(original,html);
  const context=await browser.newContext({offline:true,acceptDownloads:true});
  const noScript=await browser.newContext({offline:true,javaScriptEnabled:false});
  try{
    await context.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage blocked');}}));
    const page=await context.newPage();
    await page.goto(pathToFileURL(original).href);
    const firstSheet=el(page,'page-'+first), secondSheet=el(page,'page-'+second);
    const prev=el(page,'sr-prev'), next=el(page,'sr-next'), picker=el(page,'sr-page');
    const trigger=el(page,'sr-page-trigger'), menu=el(page,'sr-page-choices');
    const pick=async id=>{
      await trigger.click();
      await menu.locator('[data-page-choice="'+id+'"]').click();
      await menu.waitFor({state:'hidden'});
    };
    await next.waitFor();
    assert.equal(await prev.isDisabled(),true);
    assert.equal(await firstSheet.isVisible(),true);
    assert.equal(await secondSheet.isVisible(),false);
    const fit=await firstSheet.locator('.slide').boundingBox();
    assert.ok(Math.abs(fit.width/fit.height-1280/720)<.01);
    if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'review-player.png')});
    const fullscreen=el(page,'sr-fullscreen');
    if(await fullscreen.isVisible()){
      await fullscreen.click();
      await page.waitForFunction(()=>document.fullscreenElement?.id==='sr-reader'&&document.querySelector('#sr-fullscreen').getAttribute('aria-label')==='退出全屏');
      await fullscreen.click();
      await page.waitForFunction(()=>!document.fullscreenElement);
    }
    await next.click();
    assert.equal(await picker.inputValue(),second);
    assert.equal(await next.isDisabled(),true);
    assert.equal(await firstSheet.isVisible(),false);
    assert.equal(await secondSheet.isVisible(),true);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await picker.inputValue(),first);
    assert.equal(await trigger.count(),1,'the page chip opens the custom page list');
    await trigger.press('Enter');
    await menu.waitFor();
    const currentChoice=menu.locator('[aria-current="page"]');
    assert.equal(await currentChoice.getAttribute('data-page-choice'),first);
    assert.equal(await currentChoice.evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('ArrowDown');
    assert.equal(await menu.locator(':focus').getAttribute('data-page-choice'),second);
    assert.equal(await currentChoice.getAttribute('data-page-choice'),first);
    assert.ok((await menu.boundingBox()).y+(await menu.boundingBox()).height<(await trigger.boundingBox()).y);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.equal(await trigger.evaluate(node=>node===document.activeElement),true);
    const toggle=page.getByRole('button',{name:'审阅批注',exact:true});
    const beforeReview=await trigger.boundingBox();
    const dock=el(page,'sr-toolbar');
    const dockBox=await dock.boundingBox();
    assert.ok(dockBox.width<360,'the controls should form a compact bar, not span the viewport');
    assert.ok(Math.abs(dockBox.x+dockBox.width/2-(await page.evaluate(()=>innerWidth))/2)<2);
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await trigger.boundingBox(),beforeReview);
    assert.ok((await toggle.boundingBox()).x>(await next.boundingBox()).x);
    assert.doesNotMatch(await el(page,'studio-review').innerText(),/已保存源|基线/);
    await el(page,'sr-body').focus();
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await toggle.evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('Space');
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    await firstSheet.locator('[data-edit-id="label"]').click();
    assert.equal(await el(page,'sr-target').inputValue(),'label');
    assert.equal(await firstSheet.locator('[data-edit-id="label"].sr-highlight').count(),1);
    await el(page,'sr-body').fill('离线正文 <b>不是标签</b>');
    await el(page,'sr-submit').click();
    await page.getByRole('button',{name:'回复',exact:true}).click();
    await el(page,'sr-body').fill('这是回复');
    await el(page,'sr-submit').click();
    await page.getByRole('button',{name:'标记为已解决',exact:true}).click();
    await el(page,'sr-filter').selectOption('resolved');
    assert.match(await el(page,'sr-threads').textContent(),/这[是]回复/);
    await page.getByRole('button',{name:'重新打开',exact:true}).click();
    await el(page,'sr-body').fill('还没发送');
    await page.keyboard.press('ArrowRight');
    assert.equal(await picker.inputValue(),first);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await pick(second);
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await el(page,'sr-body').evaluate(node=>node===document.activeElement),true);
    assert.equal(await picker.inputValue(),first);
    assert.equal(new URL(page.url()).hash,'#page-'+first);
    assert.equal(await el(page,'sr-body').inputValue(),'还没发送');
    await el(page,'sr-body').fill('');
    await pick(second);
    assert.equal(await el(page,'sr-page').inputValue(),second);
    assert.equal(new URL(page.url()).hash,'#page-'+second);
    await page.goBack();
    await page.waitForFunction(id=>document.querySelector('#sr-page').value===id,first);
    await page.goForward();
    await page.waitForFunction(id=>document.querySelector('#sr-page').value===id,second);
    await el(page,'sr-body').fill('第二页反馈');
    await el(page,'sr-submit').click();
    await page.emulateMedia({media:'print'});
    assert.equal(await el(page,'studio-review').isVisible(),false);
    assert.equal(await firstSheet.isVisible(),true);
    assert.equal(await secondSheet.isVisible(),true);
    await page.emulateMedia({media:'screen'});
    const download=async button=>{
      const event=page.waitForEvent('download');
      await el(page,button).click();
      return event;
    };
    const json=await download('sr-json');
    await (await download('sr-copy')).saveAs(copy);
    const result=parseReviewFile(await readFile(copy,'utf8'));
    assert.deepEqual(parseReviewFile(await readFile(await json.path(),'utf8')),result);
    assert.equal(result.operations.length,5);
    assert.equal(result.operations[0].objectId,'label');
    assert.equal(result.operations.at(-1).pageId,second);
    assert.equal(await readFile(original,'utf8'),html);
    await page.goto(pathToFileURL(copy).href);
    await toggle.click();
    assert.match(await el(page,'sr-threads').textContent(),/不是标签/);
    assert.equal(await el(page,'sr-threads').locator('b').count(),0);
    if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'review-offline.png')});
    const plain=await noScript.newPage();
    await plain.goto(pathToFileURL(copy).href);
    assert.equal(await el(plain,'studio-review').isVisible(),false);
    assert.equal(await plain.locator('.slide').count(),2);
    await plain.locator('nav a[href="#page-'+second+'"]').click();
    assert.equal(new URL(plain.url()).hash,'#page-'+second);
    await page.goto(pathToFileURL(copy).href+'#page-'+second);
    assert.equal(await el(page,'sr-page').inputValue(),second);
    assert.equal(await secondSheet.isVisible(),true);
    const reviewPanel=el(page,'studio-review');
    if(await reviewPanel.isVisible())await toggle.click();
    await page.setViewportSize({width:360,height:720});
    await toggle.click();
    await reviewPanel.waitFor({timeout:2000});
    // The stage refits in ResizeObserver after the comments row takes its space.
    await page.waitForFunction(id=>document.getElementById('page-'+id).getBoundingClientRect().bottom<=
      document.getElementById('studio-review').getBoundingClientRect().top+1,second,{timeout:2000});
    assert.ok(await el(page,'sr-prev').isVisible());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
    const [mobileNext,mobileReview]=await Promise.all([next.boundingBox(),toggle.boundingBox()]);
    assert.ok(Math.abs(mobileNext.y+mobileNext.height/2-(mobileReview.y+mobileReview.height/2))<2,'mobile controls stay on one row');
    await trigger.click();
    const mobileMenu=await menu.boundingBox();
    assert.ok(mobileMenu.x>=0&&mobileMenu.x+mobileMenu.width<=360);
    await toggle.click();
    await menu.waitFor({state:'hidden'});
    if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'review-player-narrow.png')});
  }finally{await Promise.all([context.close(),noScript.close()]);}
});

regression('review-export-pins-off-page-source-before-destination',async({root,open})=>{
  const {parseReviewFile}=await import('../workbench/review.mjs');
  const page=await open();
  await el(page,'select-export').click();
  await el(page,'select-export-range').fill('1-2');
  await el(page,'select-export-format').selectOption('html');
  await el(page,'select-export-next').click();
  await el(page,'export-review-options').waitFor();
  assert.equal(await el(page,'export-review').isChecked(),true);
  await writeFile(join(root,pageFile(second)),renderHTML({...target,title:'Changed while choosing destination'}));
  const download=page.waitForEvent('download');
  await el(page,'choose-export-download').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.deepEqual(parseReviewFile(html).pages.map(p=>[p.id,p.sourceRevision]),pages.map(p=>[p.id,revision(renderHTML(p))]));
  assert.doesNotMatch(html,/Changed while choosing destination|slide-model/);
});

regression('studio-review-return-preflight-selection-and-archive',async({root,open})=>{
  const {freezeReviewPage,reviewPage,reviewBlockStart,reviewJSON,reviewVersion}=await import('../workbench/review.mjs');
  const page=await open();
  const {workspaceId}=await page.evaluate(async()=>await (await fetch('/api/review/identity',{method:'POST'})).json());
  const noPage={...target,id:'deleted-page',title:'已删离线页'};
  const draftSource={...source,objects:[...source.objects,box('draft-only',600,100,160,60,{text:'草稿对象'})]};
  const maps=await Promise.all([draftSource,target,noPage].map(model=>reviewPage(freezeReviewPage(model,{
    view:model===draftSource?'draft':'source',sourceRevision:revision(renderHTML(model===draftSource?source:model)),sourceModifiedAt:null
  }))));
  const add=(id,pageId,objectId,body)=>({op:'add',id,threadId:id,pageId,objectId,body,createdAt:'2026-12-10T01:00:00.000Z'});
  const packet={version:reviewVersion,workspaceId,pages:maps,seeds:[],operations:[
    add('7d44c809-2390-4ac2-a456-e67810a5f18d',first,'draft-only','外部对象反馈 <img>'),
    add('8d44c809-2390-4ac2-a456-e67810a5f18d',noPage.id,null,'需要归档的反馈'),
    add('9d44c809-2390-4ac2-a456-e67810a5f18d',second,null,'第二批反馈'),
  ]};
  const returnFile=data=>({name:'returned.html',mimeType:'text/html',buffer:Buffer.from(
    '<script>window.returnedScriptRan=true</script>'+reviewBlockStart+reviewJSON(data)+'</script>')});
  await notes(page,'此草稿应保留');
  const before=await draft(page,first);
  await el(page,'toggle-annotations').click();
  await el(page,'annotation-more').click();
  await el(page,'open-review-import').click();
  const file=el(page,'review-import-file'), confirm=el(page,'review-import-confirm');
  await file.setInputFiles(returnFile({...packet,workspaceId:'cd44c809-2390-4ac2-a456-e67810a5f18d'}));
  await page.getByText('外工作区 · 仅预览',{exact:true}).waitFor();
  assert.equal(await confirm.isDisabled(),true);
  await file.setInputFiles(returnFile(packet));
  await page.getByText('页面已删除',{exact:true}).waitFor();
  await page.getByText('源基线一致',{exact:true}).waitFor();
  await page.getByText('磁盘未见对象',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.returnedScriptRan),undefined);
  assert.equal(await el(page,'review-import-pages').locator('img').count(),0);
  const archived=page.locator('[data-review-page="deleted-page"] input');
  const secondPage=page.locator(`[data-review-page="${second}"] input`);
  await archived.uncheck();await secondPage.uncheck();
  await confirm.click();
  await page.getByText('已合并 1 页的反馈。',{exact:true}).waitFor();
  assert.equal(await page.locator(`[data-review-page="${first}"] input`).isDisabled(),true);
  assert.equal(await archived.isChecked(),false);
  assert.equal(await secondPage.isDisabled(),false);
  assert.equal(await el(page,'review-import-recheck').isVisible(),false);
  await writeFile(join(root,pageFile(second)),renderHTML({...target,notes:'磁盘版本在预检后变化'}));
  await secondPage.check();
  await confirm.click();
  await el(page,'review-import-recheck').click();
  await page.getByText('旧源版本',{exact:true}).waitFor();
  assert.equal(await archived.isChecked(),false);
  assert.equal(await secondPage.isChecked(),true);
  await confirm.click();
  await page.getByText('已合并 1 页的反馈。',{exact:true}).waitFor();
  await archived.check();
  await confirm.click();
  await page.getByText('已合并 1 页的反馈。',{exact:true}).waitFor();
  if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'review-import.png')});
  await el(page,'review-import-close').click();
  await el(page,'annotation-threads').getByText('外部对象反馈 <img>',{exact:true}).waitFor();
  await el(page,'annotation-more').click();
  await el(page,'open-review-archive').click();
  await el(page,'review-archive-list').getByText('需要归档的反馈',{exact:true}).waitFor();
  assert.equal(await saved(root,first),renderHTML(source));
  assert.deepEqual(await draft(page,first),before);
});

regression('default-review-export-shares-one-contract-across-destinations',async({root,open})=>{
  const {parseReviewFile}=await import('../workbench/review.mjs');
  const page=await open();
  await el(page,'toggle-annotations').click();
  await el(page,'annotation-new').click();
  await el(page,'annotation-body').fill('原有内部批注');
  await el(page,'annotation-submit').click();
  await el(page,'annotation-threads').getByText('原有内部批注',{exact:true}).waitFor();
  await notes(page,'不外发的讲者笔记');
  const begin=async()=>{
    await el(page,'export').click();
    await el(page,'export-review-options').waitFor();
    assert.equal(await el(page,'export-review').isChecked(),true);
    assert.equal(await el(page,'export-include-annotations').isChecked(),false);
  };
  const download=async()=>{
    const next=page.waitForEvent('download');
    await el(page,'choose-export-download').click();
    return readFile(await (await next).path(),'utf8');
  };
  await begin();
  if(process.env.STUDIO_EXPORT_PREVIEW)await page.screenshot({path:join(process.env.STUDIO_EXPORT_PREVIEW,'review-export-options.png'),animations:'disabled'});
  const bytes=await download(), fromDownload=parseReviewFile(bytes);
  assert.deepEqual(fromDownload.seeds,[]);
  assert.equal(fromDownload.pages[0].view,'draft');
  assert.doesNotMatch(bytes,/原有内部批注|不外发的讲者笔记|slide-model/);

  await page.evaluate(()=>{
    window.showSaveFilePicker=async()=>({name:'mock-system-save.html',createWritable:async()=>({
      write:async blob=>{window.mockExport=await blob.text();},close:async()=>{},abort:async()=>{}
    })});
  });
  await begin();await el(page,'choose-export-file').click();
  await page.waitForFunction(()=>!!window.mockExport);
  assert.deepEqual(parseReviewFile(await page.evaluate(()=>window.mockExport)),fromDownload);

  await begin();await el(page,'export-include-annotations').check();
  await el(page,'choose-export-root').click();
  await el(page,'export-path').getByText(/exports.*\.html/).waitFor();
  const [filename]=await readdir(join(root,'exports')), disk=join(root,'exports',filename);
  const fromDisk=parseReviewFile(await readFile(disk,'utf8'));
  assert.deepEqual(fromDisk.pages,fromDownload.pages);
  assert.equal(fromDisk.seeds[0].messages[0].body,'原有内部批注');

  const offline=await browser.newContext({offline:true,acceptDownloads:true});
  try{
    const reader=await offline.newPage();
    await reader.goto(pathToFileURL(disk).href);
    const panel=el(reader,'studio-review');
    const toggle=reader.getByRole('button',{name:'审阅批注',exact:true});
    await toggle.waitFor();
    assert.equal(await panel.isVisible(),false);
    await toggle.click();
    await reader.getByRole('button',{name:'回复',exact:true}).click();
    await el(reader,'sr-body').fill('从实际离线导出回来的回复');
    await el(reader,'sr-submit').click();
    const reply=reader.waitForEvent('download');
    await el(reader,'sr-json').click();
    const path=await (await reply).path();
    await el(page,'annotation-more').click();
    await el(page,'open-review-import').click();
    await el(page,'review-import-file').setInputFiles(path);
    await page.getByText('从实际离线导出回来的回复',{exact:true}).waitFor();
    await el(page,'review-import-confirm').click();
    await page.getByText('已合并 1 页的反馈。',{exact:true}).waitFor();
    await el(page,'review-import-close').click();
    await el(page,'annotation-threads').getByText('从实际离线导出回来的回复',{exact:true}).waitFor();
  }finally{await offline.close();}

  await begin();await el(page,'export-review').uncheck();
  assert.equal(await el(page,'export-include-annotations').isDisabled(),true);
  assert.doesNotMatch(await download(),/studio-review-v1|原有内部批注|不外发的讲者笔记|slide-model/);
  await el(page,'edit-export-pdf').click();
  await el(page,'export-dialog').waitFor();
  assert.equal(await el(page,'export-review-options').isVisible(),false);
  await el(page,'cancel-export').click();
  assert.equal(await saved(root,first),renderHTML(source));
  assert.equal((await draft(page,first)).notes,'不外发的讲者笔记');
},{exportDirectory:true});

const effectsRaster='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAPUlEQVR4nGMQTT0wIIhh1OKBsvj/ZgZK0KjFw8dihs5qMtCoxaMWj1o8avGoxaMWj1o8uC2mGxq1ePhbDACMvA6nIUmTyQAAAABJRU5ErkJggg==';
regression('picture masks and tonal adjustments live-preview, undo and export',async({open,root})=>{
  const page=await open();
  await go(page,'p03-effects');
  await layer(page,'effects').click();
  const img=el(page,'slide').locator('[data-edit-id=effects] img');
  const style=locator=>locator.evaluate(node=>[getComputedStyle(node).filter,getComputedStyle(node).clipPath]);
  await el(page,'picture-mask').selectOption('ellipse');
  await el(page,'picture-transparency').fill('25');
  await el(page,'picture-contrast').fill('130');
  await el(page,'picture-blur').fill('3');
  assert.deepEqual(await style(img),['contrast(1.3) blur(3px) opacity(0.75)','ellipse(50% 50%)']);
  const picture=(await draft(page,'p03-effects')).objects[0];
  assert.deepEqual(picture.imageEffects,{mask:'ellipse',transparency:25,contrast:130,blur:3});
  assert.equal(picture.image,effectsRaster);
  await el(page,'picture-reset').click();assert.deepEqual(await style(img),['none','none']);
  await el(page,'undo').click();
  assert.deepEqual((await draft(page,'p03-effects')).objects[0],picture);
  await el(page,'present').click();
  assert.deepEqual(await style(el(page,'present-slide').locator('[data-edit-id=effects] img')),await style(img));
  await el(page,'close-present').click();
  if(process.env.STUDIO_EFFECTS_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_EFFECTS_SCREENSHOT});
  await review(page);await approve(page,200,'p03-effects');await waitStatus(page,'与源文件一致');
  const file=join(root,'sections','02-export','pages','p03-effects.html');
  assert.deepEqual(readHTML(await readFile(file,'utf8'),'p03-effects').objects[0],picture);
  await page.reload();await go(page,'p03-effects');
  assert.deepEqual(await style(img),['contrast(1.3) blur(3px) opacity(0.75)','ellipse(50% 50%)']);
  await el(page,'export').click();
  const download=page.waitForEvent('download');await el(page,'choose-export-download').click();
  const html=await readFile(await (await download).path(),'utf8');
  assert.match(html,/filter:contrast\(130%\) blur\(3px\) opacity\(75%\);clip-path:ellipse/);
},{extraSection:[{...target,id:'p03-effects',title:'图片效果',format:'wide',
  objects:[box('effects',200,100,400,300,{image:effectsRaster,text:'效果示例'})]}]});

regression('canvas lists continue items, soft-wrap, exit and survive writeback',async({open,root})=>{
  const page=await open(), slide=el(page,'slide');
  await go(page,second);
  await el(page,'add-text').click();
  await el(page,'object-geometry').locator('summary').click();
  const height=el(page,'object-geometry').locator('[data-prop=h]');
  await height.fill('160');await height.press('Tab');
  await el(page,'object-geometry').locator('summary').click();
  await el(page,'object-text').fill('甲项');
  const object=slide.locator('.object[data-edit-id^=text-]'), editor=slide.locator('.ProseMirror');
  await object.dblclick();
  await editor.press('End');
  await el(page,'text-list-number').click();
  await editor.locator('.inline-list-marker').getByText('1.',{exact:true}).waitFor();
  await editor.press('Shift+Enter');await page.keyboard.insertText('续行');
  await editor.press('Enter');await page.keyboard.insertText('第二项');
  await editor.press('Enter');await editor.press('Enter');await page.keyboard.insertText('正文');
  assert.deepEqual(await editor.locator('.inline-list-marker').allTextContents(),['1.','','2.']);
  if(process.env.STUDIO_LIST_SCREENSHOT)await page.screenshot({path:process.env.STUDIO_LIST_SCREENSHOT});
  await editor.press('Escape');
  assert.equal(await object.locator('ol > li').count(),2);
  assert.equal(await object.locator('ol > li').first().locator('br').count(),1);
  const result=(await draft(page,second)).objects.at(-1);
  assert.equal(result.text,'甲项\n续行\n第二项\n正文');
  assert.deepEqual(result.textList,[{at:0,mode:'number'},{at:3,mode:'soft'},{at:6,mode:'number'}]);
  await el(page,'present').click();
  assert.equal(await el(page,'present-slide').locator('ol > li').count(),2);
  await el(page,'close-present').click();
  await review(page);await approve(page,200,second);await waitStatus(page,'与源文件一致');
  assert.deepEqual(readHTML(await saved(root,second),second).objects.at(-1),result);
  await page.reload();await go(page,second);await object.click();
  assert.equal(await object.locator('ol > li').count(),2);
  const run=object.locator('ol li:nth-child(2) [data-line-offset]');
  const point=await run.evaluate(node=>{
    const range=document.createRange();range.setStart(node.firstChild,0);range.setEnd(node.firstChild,1);
    const r=range.getBoundingClientRect();
    return [r.left+r.width*.8,r.top+r.height/2];
  });
  await page.mouse.dblclick(...point);
  await page.keyboard.insertText('X');
  assert.equal((await draft(page,second)).objects.at(-1).text,'甲项\n续行\n第X二项\n正文');
  await editor.press('Escape');await el(page,'undo').click();
  await el(page,'text-list-bullet').click();
  assert.equal(await object.locator('ul > li').count(),3);
  await el(page,'text-list-plain').click();
  assert.equal(await object.locator('li').count(),0);
  await el(page,'undo').click();
  assert.equal(await object.locator('ul > li').count(),3);
});
