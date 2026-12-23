// A review copy is a projection, never an editable slide entity.
import {renderDeckHTML,THEME} from './model.mjs';
import {reviewBlockStart,reviewFileLimit,reviewJSON,reviewPage,reviewVersion} from './review.mjs';

// Inlined verbatim with a CSP hash; keep the runtime self-contained and offline.
function startReview(limit){
  const $=id=>document.getElementById(id);
  const block=$('studio-review-v1'), panel=$('studio-review'), pristine=panel.cloneNode(true);
  const reader=$('sr-reader'), stage=reader.querySelector('main'), fallback=$('sr-fallback');
  const packet=JSON.parse(block.textContent), pagePicker=$('sr-page'), target=$('sr-target'), filter=$('sr-filter');
  const list=$('sr-threads'), field=$('sr-body'), form=$('sr-compose'), status=$('sr-status');
  const cancel=$('sr-cancel-reply'), jump=$('sr-locate'), reviewToggle=$('sr-review-toggle');
  const previous=$('sr-prev'), next=$('sr-next'), fullscreen=$('sr-fullscreen');
  const pageTrigger=$('sr-page-trigger'), pageChoices=$('sr-page-choices');
  const toolbar=$('sr-toolbar'), pristineToolbar=toolbar.cloneNode(true);
  const saveDialog=$('sr-save-dialog'), pristineSaveDialog=saveDialog.cloneNode(true);
  const saveCurrent=$('sr-save-current'), saveAll=$('sr-save-all');
  const saveStatus=$('sr-save-status'), saveCancel=$('sr-save-cancel');
  const choices=new Map();
  const pending=new Set();
  const unsavedNotice='有未保存的反馈。';
  let selected, reply=null, saving=false;
  const pages=new Map(packet.pages.map(page=>[page.id,page]));
  const sheets=new Map([...stage.children].map(sheet=>[sheet.firstElementChild.dataset.pageId,sheet]));
  const fragmentPage=()=>location.hash.startsWith('#page-')?location.hash.slice(6):'';
  const make=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
  const button=(text,onclick)=>Object.assign(make('button',text),{type:'button',onclick});
  const current=()=>pages.get(selected);
  const encode=(value=packet)=>JSON.stringify(value).replace(/</g,'\\u003c');
  const say=text=>{status.textContent=text;};
  const warn=e=>{e.preventDefault();e.returnValue=true;};
  const newId=()=>crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),(b,i)=>
    ([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
  const date=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
  function threads(){
    const byId=new Map(packet.seeds.map(seed=>[seed.id,{...seed,messages:[...seed.messages]}]));
    for(const {op,id,threadId,pageId,createdAt,body,objectId,status:next,expected} of packet.operations){
      const thread=byId.get(threadId);
      if(op==='add'&&!thread){
        const label=pages.get(pageId).objects.find(o=>o.id===objectId)?.label??null;
        byId.set(id,{id,pageId,objectId,objectLabel:label,status:'open',statusVersion:id,messages:[{id,body,createdAt}]});
      }else if(thread?.pageId===pageId){
        if(op==='reply')thread.messages.push({id,body,createdAt});
        else if(op==='status'&&thread.statusVersion===expected){thread.status=next;thread.statusVersion=id;}
      }
    }
    return [...byId.values()];
  }
  function locate(objectId){
    const slide=sheets.get(selected).firstElementChild;
    const node=[...slide.children].find(o=>o.dataset.editId===objectId)??slide;
    document.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
    node.classList.add('sr-highlight');
  }
  function compose(){
    target.disabled=Boolean(reply);jump.disabled=Boolean(reply);cancel.hidden=!reply;
    $('sr-body-label').textContent=reply?'回复正文':'批注正文';
    $('sr-submit').textContent=reply?'发送回复':'添加批注';
  }
  function render(){
    const visible=threads().filter(t=>t.pageId===current().id&&(filter.value==='all'||t.status===filter.value));
    list.replaceChildren(...visible.map(t=>{
      const item=make('li'), header=make('strong',t.objectLabel??'整页');
      item.append(header,make('span',t.status==='open'?' · 未解决':' · 已解决'));
      if(t.objectId){
        if(current().objects.some(o=>o.id===t.objectId))item.append(' ',button('定位',()=>locate(t.objectId)));
        else item.append(make('p','原对象不在这份稿件中'));
      }
      for(const m of t.messages){
        const time=make('time',date.format(new Date(m.createdAt)));time.dateTime=m.createdAt;
        item.append(make('p',m.body),time);
      }
      const controls=make('div');
      controls.append(button('回复',()=>{
        if(field.value.trim()&&reply!==t.id){say('请先发送或清空正在输入的内容。');field.focus();return;}
        reply=t.id;compose();field.focus();
      }),button(t.status==='open'?'标记为已解决':'重新打开',()=>{
        add('status',{expected:t.statusVersion,status:t.status==='open'?'resolved':'open'},t.id);
        filter.focus();
      }));
      item.append(controls);
      return item;
    }));
    $('sr-empty').hidden=!!visible.length;
  }
  function add(op,data,threadId){
    const id=newId();
    packet.operations.push({op,id,threadId:threadId??id,pageId:current().id,createdAt:new Date().toISOString(),...data});
    if(new TextEncoder().encode(encode()).length>limit){packet.operations.pop();say('反馈已达 2 MB，未添加这条操作。');return false;}
    pending.add(id);
    window.addEventListener('beforeunload',warn);
    say(unsavedNotice);
    render();return true;
  }
  function showReview(open){
    panel.hidden=!open;
    reviewToggle.setAttribute('aria-expanded',String(open));
    if(!open){
      document.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
      reviewToggle.focus();
    }
  }
  function choosePage(id,objectId){
    if(id===selected&&(objectId===undefined||objectId===target.value))return true;
    if(reply||field.value.trim()){
      showReview(true);
      say('请先发送或清空正在输入的内容再切换位置。');
      field.focus();
      return false;
    }
    if(id!==selected)updatePage(id);
    if(objectId!==undefined)target.value=objectId;
    return true;
  }
  function fit(){
    const slide=sheets.get(selected).firstElementChild;
    const w=slide.offsetWidth,h=slide.offsetHeight;
    const scale=Math.min((stage.clientWidth-24)/w,(stage.clientHeight-24)/h);
    if(scale>0&&Number.isFinite(scale))stage.style.setProperty('--sr-scale',scale);
  }
  function updatePage(id){
    sheets.get(selected)?.removeAttribute('data-sr-current');
    choices.get(selected)?.removeAttribute('aria-current');
    choices.get(selected)?.removeAttribute('autofocus');
    pagePicker.value=selected=id;
    sheets.get(id).setAttribute('data-sr-current','');
    previous.disabled=pagePicker.selectedIndex===0;
    next.disabled=pagePicker.selectedIndex===packet.pages.length-1;
    const pageIndex=(pagePicker.selectedIndex+1)+' / '+packet.pages.length;
    $('sr-index').textContent=pageIndex;
    pageTrigger.setAttribute('aria-label','跳转到页，'+pageIndex);
    choices.get(id)?.setAttribute('aria-current','page');
    choices.get(id)?.setAttribute('autofocus','');
    document.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
    target.replaceChildren(new Option('整页',''),...current().objects.map(o=>new Option(o.label,o.id)));
    render();fit();
  }
  function navigate(id){
    const before=selected;
    if(!choosePage(id))return false;
    if(before!==selected)history.pushState(null,'','#page-'+selected);
    return true;
  }
  function turn(offset){
    const id=packet.pages[pagePicker.selectedIndex+offset]?.id;
    if(!id)return;
    const focused=document.activeElement;
    if(navigate(id)&&((focused===previous&&previous.disabled)||(focused===next&&next.disabled))){
      (focused===previous?next:previous).focus();
    }
  }
  function reviewCopy(contents){
    const copy=document.documentElement.cloneNode(true);
    copy.querySelector('#studio-review').replaceWith(pristine.cloneNode(true));
    copy.querySelector('#studio-review-v1').textContent=encode(contents);
    copy.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
    copy.querySelector('#sr-reader').classList.remove('sr-active');
    copy.querySelector('#sr-toolbar').replaceWith(pristineToolbar.cloneNode(true));
    copy.querySelector('#sr-save-dialog').replaceWith(pristineSaveDialog.cloneNode(true));
    const main=copy.querySelector('main'), nav=copy.querySelector('#sr-fallback');
    const included=new Set(contents.pages.map(p=>'page-'+p.id));
    for(const sheet of [...main.children])if(!included.has(sheet.id))sheet.remove();
    main.removeAttribute('style');
    main.querySelector('[data-sr-current]')?.removeAttribute('data-sr-current');
    nav.hidden=false;
    nav.replaceChildren(...contents.pages.map((p,i)=>{
      const link=make('a',(i+1)+'. '+p.title);
      link.setAttribute('href','#page-'+p.id);
      return link;
    }));
    return '<!doctype html>\n'+copy.outerHTML;
  }
  const stem=(document.title.replace(/[^\p{L}\p{N} _-]/gu,'-').trim()||'slides').slice(0,80);
  const htmlBlob=contents=>new Blob([reviewCopy(contents)],{type:'text/html;charset=utf-8'});
  function download(blob,name){
    const href=URL.createObjectURL(blob);
    const link=make('a');
    link.href=href;link.download=name;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),10_000);
  }
  function markSaved(contents){
    for(const {id} of contents.operations)pending.delete(id);
    if(!pending.size){
      window.removeEventListener('beforeunload',warn);
      if(status.textContent===unsavedNotice)say('');
    }
  }
  function canSave(){
    if(!field.value.trim())return true;
    showReview(true);say('请先提交或清空正在输入的内容再保存。');field.focus();return false;
  }
  function save(html){
    if(!canSave())return;
    download(html?htmlBlob(packet):new Blob([encode()],{type:'application/json'}),
      stem+(html?'-带批注.html':'-反馈.json'));
    markSaved(packet);
    say('已发起下载。');
  }
  let nativeSave=typeof window.showSaveFilePicker==='function';
  $('sr-save-open').onclick=()=>{
    if(!canSave())return;
    saveStatus.textContent='';
    saveDialog.showModal();
  };
  saveCancel.onclick=()=>saveDialog.close();
  saveDialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
  saveDialog.addEventListener('close',()=>$('sr-save-open').focus());
  async function saveScope(all){
    if(saving||!canSave())return;
    const contents=all?packet:{...packet,pages:[current()],
      seeds:packet.seeds.filter(s=>s.pageId===selected),operations:packet.operations.filter(o=>o.pageId===selected)};
    const name=stem+(all?'-全部.html':'-第'+(pagePicker.selectedIndex+1)+'页.html');
    saving=saveCancel.disabled=saveCurrent.disabled=saveAll.disabled=true;
    saveStatus.textContent='';
    let handle;
    try{
      if(nativeSave)handle=await window.showSaveFilePicker({id:'studio-review-pages',suggestedName:name,
        types:[{description:'HTML',accept:{'text/html':['.html']}}]});
      const blob=htmlBlob(contents);
      if(handle){
        const writer=await handle.createWritable();
        try{await writer.write(blob);await writer.close();}
        catch(error){try{await writer.abort();}catch{}throw error;}
      }else download(blob,name);
      markSaved(contents);
      saveDialog.close();
      $('sr-player-status').textContent=handle?'已保存 HTML。':'已发起下载。';
    }catch(error){
      if(!handle&&error.name==='SecurityError'){
        nativeSave=false;
        saveStatus.textContent='此浏览器无法打开另存为。再次选择范围即可下载。';
      }else if(handle||error.name!=='AbortError')saveStatus.textContent='未能保存 HTML，请重试。';
    }finally{
      saving=saveCancel.disabled=saveCurrent.disabled=saveAll.disabled=false;
      if(saveDialog.open)(all?saveAll:saveCurrent).focus();
    }
  }
  saveCurrent.onclick=()=>saveScope(false);
  saveAll.onclick=()=>saveScope(true);
  pagePicker.replaceChildren(...packet.pages.map((p,i)=>new Option((i+1)+'. '+p.title,p.id)));
  if(packet.pages.length===1){
    previous.hidden=next.hidden=true;
    $('sr-page-caret').hidden=true;
  }else if(typeof pageChoices.showPopover==='function'){
    pageChoices.hidden=false;
    pageTrigger.disabled=false;
    pageChoices.replaceChildren(...packet.pages.map((p,i)=>{
      const choice=button('',()=>{
        pageChoices.hidePopover();
        navigate(p.id);
      });
      choice.dataset.pageChoice=p.id;
      choice.title=p.title;
      choice.append(make('span',String(i+1)),make('span',p.title));
      choices.set(p.id,choice);
      return choice;
    }));
    function placePageChoices(){
      const trigger=pageTrigger.getBoundingClientRect();
      pageChoices.style.setProperty('--sr-picker-x',((trigger.left+trigger.right)/2)+'px');
      pageChoices.style.setProperty('--sr-picker-bottom',(innerHeight-trigger.top+10)+'px');
    }
    pageChoices.addEventListener('beforetoggle',e=>{if(e.newState==='open')placePageChoices();});
    window.addEventListener('resize',()=>{
      if(pageChoices.matches(':popover-open'))placePageChoices();
    });
    pageChoices.addEventListener('keydown',e=>{
      const items=pageChoices.children, index=Array.prototype.indexOf.call(items,e.target);
      if(index<0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      const next=e.key==='Home'?0:e.key==='End'?items.length-1:
        e.key==='ArrowDown'?Math.min(index+1,items.length-1):e.key==='ArrowUp'?Math.max(index-1,0):-1;
      if(next>=0){e.preventDefault();items[next].focus();}
    });
  }else{
    pagePicker.hidden=false;
    pagePicker.addEventListener('change',()=>{
      if(!navigate(pagePicker.value))pagePicker.value=selected;
    });
  }
  previous.onclick=()=>turn(-1);
  next.onclick=()=>turn(1);
  reviewToggle.onclick=()=>showReview(panel.hidden);
  $('sr-review-close').onclick=()=>showReview(false);
  window.addEventListener('keydown',e=>{
    if(saveDialog.open)return;
    if(!e.defaultPrevented&&!e.isComposing&&e.key==='Escape'&&!panel.hidden&&
      (panel.contains(e.target)||e.target===reviewToggle)){
      e.preventDefault();showReview(false);return;
    }
    if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
      e.target.closest?.('input,textarea,select,[contenteditable],a,.sr-page-chip,#sr-page-choices')||
      String(getSelection()).trim())return;
    const offset=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if(offset){e.preventDefault();turn(offset);}
  });
  window.addEventListener('hashchange',()=>{
    const id=fragmentPage()||packet.pages[0].id;
    if(!sheets.has(id)||choosePage(id))return;
    // Back/forward changes the fragment before this event. Keep the open composer on its original page.
    history.replaceState(null,'','#page-'+selected);
  });
  stage.addEventListener('click',e=>{
    if(panel.hidden||e.target.closest('a')||String(getSelection()).trim())return;
    const slide=e.target.closest('[data-page-id]');
    const object=e.target.closest('[data-edit-id]')?.dataset.editId;
    if(!slide||!choosePage(slide.dataset.pageId,object??''))return;
    if(object)locate(object);
    else document.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
  });
  filter.addEventListener('change',render);
  jump.onclick=()=>locate(target.value||null);
  cancel.onclick=()=>{reply=null;field.value='';compose();field.focus();};
  form.onsubmit=e=>{
    e.preventDefault();
    const body=field.value.trim();
    if(!body){say('请输入批注正文。');return;}
    if(!add(reply?'reply':'add',reply?{body}:{body,objectId:target.value||null},reply??undefined))return;
    reply=null;field.value='';compose();field.focus();
  };
  $('sr-copy').onclick=()=>save(true);
  $('sr-json').onclick=()=>save(false);
  if(document.fullscreenEnabled&&reader.requestFullscreen){
    fullscreen.hidden=false;
    fullscreen.onclick=async()=>{
      try{
        if(document.fullscreenElement===reader)await document.exitFullscreen();
        else await reader.requestFullscreen();
      }catch{$('sr-player-status').textContent='此浏览器无法进入全屏。';}
    };
    const updateFullscreen=()=>{
      const active=document.fullscreenElement===reader;
      const label=active?'退出全屏':'全屏';
      fullscreen.title=label;
      fullscreen.setAttribute('aria-label',label);
      fullscreen.querySelector('.sr-enter').toggleAttribute('hidden',active);
      fullscreen.querySelector('.sr-exit').toggleAttribute('hidden',!active);
      $('sr-player-status').textContent='';
    };
    updateFullscreen();
    document.addEventListener('fullscreenchange',updateFullscreen);
  }
  const initial=fragmentPage();
  reader.classList.add('sr-active');fallback.hidden=true;
  toolbar.hidden=false;
  updatePage(sheets.has(initial)?initial:packet.pages[0].id);compose();
  new ResizeObserver(fit).observe(stage);
}

const icon=(d,attrs='')=>`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${attrs}><path d="${d}"/></svg>`;
const toolbar=`<div id="sr-toolbar" aria-label="放映控制" role="group" hidden>
<div class="sr-pagination" role="group" aria-label="页码导航">
<button id="sr-prev" type="button" aria-label="上一页" title="上一页">${icon('m15 6-6 6 6 6')}</button>
<div class="sr-page-chip">
<button id="sr-page-trigger" type="button" popovertarget="sr-page-choices" title="跳转到页" disabled><span id="sr-index" aria-live="polite"></span>${icon('m7 10 5 5 5-5','id="sr-page-caret"')}</button>
<select id="sr-page" aria-label="跳转到页" title="跳转到页" hidden></select>
<div id="sr-page-choices" popover="auto" role="group" aria-label="跳转到页" hidden></div>
</div>
<button id="sr-next" type="button" aria-label="下一页" title="下一页">${icon('m9 6 6 6-6 6')}</button>
</div>
<div class="sr-view-actions" role="group" aria-label="查看方式">
<button id="sr-review-toggle" type="button" aria-label="审阅批注" title="审阅批注" aria-expanded="false" aria-controls="studio-review">${icon('M6 5h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 3v-3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm2 5h8m-8 3h5')}</button>
<button id="sr-save-open" type="button" aria-label="保存 HTML" title="保存 HTML" aria-haspopup="dialog" aria-controls="sr-save-dialog">${icon('M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4')}</button>
<button id="sr-fullscreen" type="button" aria-label="全屏" title="全屏" hidden>${icon('M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5','class="sr-enter"')}${icon('M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4','class="sr-exit" hidden')}</button>
</div>
<span id="sr-player-status" role="status"></span>
</div>`;
const panel=`<aside id="studio-review" aria-labelledby="sr-review-heading" hidden>
<header class="sr-review-header"><h2 id="sr-review-heading">批注</h2><button id="sr-review-close" type="button" aria-label="关闭批注" title="关闭批注">${icon('m6 6 12 12M18 6 6 18')}</button></header>
<div class="sr-panel">
<form id="sr-compose">
<label for="sr-target">位置</label><div class="sr-actions"><select id="sr-target"></select><button id="sr-locate" type="button">定位</button></div>
<label for="sr-body" id="sr-body-label">批注正文</label><textarea id="sr-body" required maxlength="2000" rows="3"></textarea>
<div class="sr-actions"><button id="sr-submit">添加批注</button><button id="sr-cancel-reply" type="button" hidden>取消回复</button></div>
</form>
<div class="sr-actions"><button type="button" id="sr-copy">下载带批注副本</button><button type="button" id="sr-json">仅下载反馈 JSON</button></div>
<p id="sr-status" role="status"></p>
<label for="sr-filter">显示批注</label><select id="sr-filter"><option value="open">未解决</option><option value="all">全部</option><option value="resolved">已解决</option></select>
<p id="sr-empty">没有符合筛选条件的批注。</p><ol id="sr-threads" aria-label="批注线程"></ol>
</div></aside>`;
const savePanel=`<dialog id="sr-save-dialog" aria-labelledby="sr-save-heading">
<h2 id="sr-save-heading">保存 HTML</h2>
<p id="sr-save-status" role="status"></p>
<div class="sr-save-actions">
<button id="sr-save-cancel" type="button">取消</button>
<button id="sr-save-current" type="button" autofocus>保存本页</button>
<button id="sr-save-all" type="button">保存全部</button>
</div></dialog>`;
const css=`
#sr-reader[hidden],#sr-reader [hidden],#sr-fallback[hidden]{display:none}
#sr-reader.sr-active{height:100vh;height:100dvh;box-sizing:border-box;display:grid;grid-template:"stage" minmax(0,1fr) "controls" auto / minmax(0,1fr);gap:.35rem .6rem;padding:0 max(.7rem,env(safe-area-inset-right)) max(.55rem,env(safe-area-inset-bottom)) max(.7rem,env(safe-area-inset-left));background:${THEME.background}}
#sr-reader.sr-active:has(#studio-review:not([hidden])){grid-template:"stage comments" minmax(0,1fr) "controls controls" auto / minmax(0,1fr) min(24rem,35vw)}
.sr-active main{grid-area:stage;display:grid;place-items:center;min-width:0;min-height:0}
.sr-active .sheet:not([data-sr-current]){display:none}
.sr-active .sheet{margin:0;overflow:hidden;width:calc(var(--page-width) * var(--sr-scale,1));height:calc(var(--page-height) * var(--sr-scale,1));box-shadow:0 .35rem 1.6rem #0d26331f}
.sr-active .slide{transform-origin:top left;transform:scale(var(--sr-scale,1))}
#sr-toolbar{grid-area:controls;justify-self:center;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.15rem;max-inline-size:100%;box-sizing:border-box;padding:.25rem;background:${THEME.paper};border:1px solid #0d263317;border-radius:1.6rem;box-shadow:0 .15rem .4rem #0d263317,0 .4rem 1.4rem #0d26330d;color:${THEME.component};font-size:.875rem}
.sr-pagination,.sr-view-actions{display:flex;align-items:center;gap:.1rem}
.sr-view-actions{border-inline-start:1px solid ${THEME.line};padding-inline-start:.25rem}
#sr-toolbar button:not([data-page-choice]),.sr-review-header button{display:inline-flex;align-items:center;justify-content:center;gap:.2rem;min-block-size:2.5rem;min-inline-size:2.5rem;box-sizing:border-box;background:transparent;border:0;border-radius:999px;padding:.25rem .5rem;color:inherit;font:inherit}
#sr-toolbar button,.sr-review-header button{cursor:pointer}
#sr-toolbar svg,.sr-review-header svg{flex:none}
#sr-toolbar button:disabled{opacity:.38;cursor:default}
#sr-toolbar button:active:not(:disabled,[data-page-choice]),.sr-page-chip:has(select:not([hidden]):active){background:${THEME.band}}
.sr-page-chip{position:relative;font-variant-numeric:tabular-nums;white-space:nowrap}
#sr-toolbar #sr-page-trigger{padding-inline:.55rem}
#sr-toolbar #sr-page-trigger:disabled{opacity:1;pointer-events:none}
.sr-page-chip:has(#sr-page-choices:popover-open) #sr-page-trigger{background:${THEME.card}}
.sr-page-chip svg{width:.875rem;height:.875rem}
.sr-page-chip:has(select:focus-visible){outline:2px solid ${THEME.accent};outline-offset:1px}
#sr-page{position:absolute;inset:0;inline-size:100%;block-size:100%;opacity:0;cursor:pointer}
#sr-page-choices{position:fixed;inset:auto;bottom:var(--sr-picker-bottom);left:clamp(12px,calc(var(--sr-picker-x) - min(10rem,50vw - 12px)),max(12px,100vw - 20rem - 12px));box-sizing:border-box;width:min(20rem,100vw - 24px);max-height:min(22rem,100dvh - var(--sr-picker-bottom) - 12px);overflow:auto;overscroll-behavior:contain;margin:0;padding:.3rem;background:${THEME.paper};color:${THEME.component};border:1px solid ${THEME.line};border-radius:.9rem;box-shadow:0 .25rem .7rem #0d263319,0 .65rem 2rem #0d263319}
#sr-page-choices button{display:grid;grid-template-columns:2.6ch minmax(0,1fr) 1rem;align-items:center;gap:.6rem;width:100%;min-block-size:2.5rem;border:0;border-radius:.55rem;background:transparent;color:inherit;font:inherit;text-align:start;padding:.45rem .65rem}
#sr-page-choices button span:first-child{color:${THEME.muted};text-align:end}
#sr-page-choices button span:nth-child(2){overflow:hidden;text-overflow:ellipsis}
#sr-page-choices button[aria-current="page"]{background:${THEME.band};color:${THEME.accent}}
#sr-page-choices button[aria-current="page"]::after{content:"";justify-self:center;width:.35rem;height:.65rem;border:solid currentColor;border-width:0 2px 2px 0;rotate:45deg}
#sr-page-choices button:focus-visible{outline-offset:-2px}
#sr-player-status{flex-basis:100%;text-align:center;color:${THEME.muted};padding-inline:.6rem}
#sr-player-status:empty{position:absolute}
#sr-review-toggle[aria-expanded="true"]{background:${THEME.band};color:${THEME.accent};box-shadow:inset 0 0 0 1px ${THEME.accent}}
#studio-review{grid-area:comments;display:flex;flex-direction:column;min-width:0;min-height:0;margin-top:.65rem;background:${THEME.paper};border:1px solid ${THEME.line};border-radius:.8rem}
.sr-review-header{display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding:.35rem .45rem .35rem .8rem;border-bottom:1px solid ${THEME.line};color:${THEME.component}}
.sr-review-header h2{margin:0;font-size:1rem;font-weight:700}
.sr-panel{box-sizing:border-box;min-height:0;overflow:auto;padding:.65rem .8rem .8rem}
@media (hover:hover){
  #sr-toolbar button:hover:not(:disabled,[aria-expanded="true"],[data-page-choice]),.sr-page-chip:has(select:not([hidden]):hover),.sr-review-header button:hover{background:${THEME.card}}
  #sr-page-choices button:hover:not([aria-current]){background:${THEME.card}}
}
@media (forced-colors:active){
  #sr-review-toggle[aria-expanded="true"]{outline:1px solid Highlight;outline-offset:-2px}
}
.sr-active :is(button,select,textarea,.sheet):focus-visible{outline:2px solid ${THEME.accent};outline-offset:2px}
@media (max-width:720px){
  #sr-reader.sr-active:has(#studio-review:not([hidden])){grid-template:"stage" minmax(0,1fr) "comments" auto "controls" auto / minmax(0,1fr)}
  #studio-review{margin-top:0}
  .sr-panel{max-height:40dvh}
}
@media (pointer:coarse){#sr-toolbar button,.sr-page-chip,.sr-review-header button{min-block-size:44px;min-inline-size:44px}}
.sr-panel :is(select,textarea){box-sizing:border-box;display:block;width:100%;margin:.25rem 0 .6rem;background:${THEME.paper};color:inherit;border:1px solid ${THEME.line};border-radius:.45rem;padding:.35rem .5rem}
.sr-panel :is(button,select,textarea){font:inherit}
.sr-panel button{min-block-size:2rem;background:${THEME.paper};color:${THEME.component};border:1px solid ${THEME.line};border-radius:.45rem;padding:.35em .65em;cursor:pointer}
.sr-panel button:disabled{cursor:default;opacity:.55}
#sr-submit{background:${THEME.accent};border-color:${THEME.accent};color:${THEME.paper};font-weight:700}
@media (hover:hover){
  .sr-panel button:hover:not(:disabled){background:${THEME.card}}
  .sr-panel #sr-submit:hover:not(:disabled){background:${THEME.heading}}
}
@media (pointer:coarse){.sr-panel :is(button,select){min-block-size:44px}}
.sr-actions{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;margin:.35rem 0}
.sr-actions select{flex:1;min-width:min(12rem,100%);margin:0}
#sr-status{color:${THEME.muted}}
#sr-threads{padding-left:1.35rem}#sr-threads li{border-top:1px solid ${THEME.line};padding:.5rem 0}
#sr-threads p{white-space:pre-wrap;overflow-wrap:anywhere;margin:.4em 0}
#sr-threads time{font-size:.85em;color:#414d5e}
.sr-highlight{outline:3px solid ${THEME.accent};outline-offset:-3px}
#sr-save-dialog{box-sizing:border-box;width:min(20rem,100% - 1.5rem);max-height:calc(100% - 1.5rem);padding:1rem;background:${THEME.paper};color:${THEME.component};border:1px solid ${THEME.line};border-radius:1rem;box-shadow:0 .6rem 2rem #0d263333}
#sr-save-dialog::backdrop{background:#0d263350}
#sr-save-dialog h2{margin:0 0 .6rem;font-size:1.125rem}
#sr-save-status{color:${THEME.muted};font-size:.875rem}
.sr-save-actions{display:flex;align-items:center;gap:.35rem;justify-content:flex-end;margin-top:.7rem;flex-wrap:wrap}
.sr-save-actions button{min-block-size:2.5rem;border:0;border-radius:999px;padding:.35rem 1rem;background:transparent;color:inherit;font:inherit;cursor:pointer}
.sr-save-actions button:hover:not(:disabled){background:${THEME.card}}
.sr-save-actions #sr-save-current{background:${THEME.accent};color:${THEME.paper}}
.sr-save-actions #sr-save-current:hover:not(:disabled){background:${THEME.heading}}
.sr-save-actions button:disabled{opacity:.45;cursor:default}
#sr-save-status{margin:.5rem 0 0}
#sr-save-status:empty{display:none}
@media print{
  #sr-toolbar,#studio-review,#sr-save-dialog,#sr-save-dialog::backdrop{display:none!important}
  #sr-reader.sr-active,.sr-active main{display:block;height:auto;padding:0;background:transparent}
  .sr-active .sheet,.sr-active .sheet:not([data-sr-current]){display:block;width:var(--page-width);height:var(--page-height);box-shadow:none}
  .sr-active .slide{transform:none}
  .sr-highlight{outline:none}
}
`;

export async function renderReviewHTML(snapshots,options,{workspaceId,seeds=[],operations=[]}){
  // Build the mapping where the HTML is generated, from exactly the same frozen models.
  const packet={version:reviewVersion,workspaceId,pages:await Promise.all(snapshots.map(reviewPage)),seeds,operations};
  const json=reviewJSON(packet);
  const runtime=`(${startReview})(${reviewFileLimit});`;
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(runtime)));
  const hash=btoa(String.fromCharCode(...bytes));
  return renderDeckHTML(snapshots.map(page=>page.model),options)
    .replace("default-src 'none';","default-src 'none'; script-src 'sha256-"+hash+"';")
    .replace('</style></head><body>',()=>css+'</style></head><body>\n'+reviewBlockStart+json+'</script>')
    .replace('<nav aria-label="页码导航">','<nav id="sr-fallback" aria-label="页码导航">')
    .replace('<main>','<div id="sr-reader"><main>')
    .replace('</main>',()=>'</main>'+toolbar+panel+savePanel+'</div>')
    .replace(/<\/body><\/html>\n$/,()=>`<script>${runtime}</script>\n</body></html>\n`);
}
