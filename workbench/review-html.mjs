// A review copy is a projection, never an editable slide entity.
import {renderDeckHTML,THEME} from './model.mjs';
import {reviewBlockStart,reviewFileLimit,reviewJSON,reviewPage,reviewVersion} from './review.mjs';

// Inlined verbatim with a CSP hash; keep the runtime self-contained and offline.
function startReview(limit){
  const $=id=>document.getElementById(id);
  const block=$('studio-review-v1'), panel=$('studio-review'), pristine=panel.cloneNode(true);
  const packet=JSON.parse(block.textContent), pagePicker=$('sr-page'), target=$('sr-target'), filter=$('sr-filter');
  const list=$('sr-threads'), field=$('sr-body'), form=$('sr-compose'), status=$('sr-status');
  const cancel=$('sr-cancel-reply'), jump=$('sr-locate');
  let selected, reply=null;
  const pages=new Map(packet.pages.map(page=>[page.id,page]));
  const nodes=new Map([...document.querySelectorAll('main [data-page-id]')].map(n=>[n.dataset.pageId,n]));
  const nav=document.querySelector('nav');
  const links=new Map([...nav.querySelectorAll('a')].map(a=>[a.hash.slice(6),a]));
  const fragmentPage=()=>location.hash.startsWith('#page-')?location.hash.slice(6):'';
  const make=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
  const button=(text,onclick)=>Object.assign(make('button',text),{type:'button',onclick});
  const current=()=>pages.get(selected);
  const encode=()=>JSON.stringify(packet).replace(/</g,'\\u003c');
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
    const slide=nodes.get(current().id);
    const node=[...slide.children].find(o=>o.dataset.editId===objectId)??slide;
    node.scrollIntoView({block:'center',inline:'nearest'});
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
    window.addEventListener('beforeunload',warn);
    say('有未下载的反馈。');
    render();return true;
  }
  function choosePage(id,objectId){
    if(id===selected&&(objectId===undefined||objectId===target.value))return true;
    if(reply||field.value.trim()){
      say('请先发送或清空正在输入的内容再切换位置。');
      return false;
    }
    if(id!==selected)updatePage(id);
    if(objectId!==undefined)target.value=objectId;
    return true;
  }
  function updatePage(id){
    links.get(selected)?.removeAttribute('aria-current');
    pagePicker.value=selected=id;
    links.get(selected)?.setAttribute('aria-current','page');
    document.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
    target.replaceChildren(new Option('整页',''),...current().objects.map(o=>new Option(o.label,o.id)));
    const basis=current(), time=basis.sourceModifiedAt?date.format(new Date(basis.sourceModifiedAt)):'时间未知';
    $('sr-basis').textContent=(basis.view==='draft'?'浏览器草稿':'已保存源')+' · 基线 '+time;
    $('sr-basis').title=basis.sourceRevision+' / '+basis.fingerprint;
    render();
  }
  function save(html){
    if(field.value.trim()){say('请先提交或清空正在输入的内容再下载。');field.focus();return;}
    const json=encode();
    let data=json;
    if(html){
      const copy=document.documentElement.cloneNode(true);
      copy.querySelector('#studio-review').replaceWith(pristine.cloneNode(true));
      copy.querySelector('#studio-review-v1').textContent=json;
      copy.querySelector('.sr-highlight')?.classList.remove('sr-highlight');
      copy.querySelector('nav [aria-current]')?.removeAttribute('aria-current');
      data='<!doctype html>\n'+copy.outerHTML;
    }
    const href=URL.createObjectURL(new Blob([data],{type:html?'text/html;charset=utf-8':'application/json'}));
    const link=make('a');
    const stem=(document.title.replace(/[^\p{L}\p{N} _-]/gu,'-').trim()||'slides').slice(0,80);
    link.href=href;link.download=stem+(html?'-带批注.html':'-反馈.json');document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),10_000);
    window.removeEventListener('beforeunload',warn);
    say('已发起下载。');
  }
  pagePicker.replaceChildren(...packet.pages.map((p,i)=>new Option((i+1)+'. '+p.title,p.id)));
  pagePicker.addEventListener('change',()=>{
    if(choosePage(pagePicker.value))locate(null);
    else pagePicker.value=selected;
  });
  nav.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(!link||e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(!choosePage(link.hash.slice(6)))e.preventDefault();
  });
  window.addEventListener('hashchange',()=>{
    const id=fragmentPage()||packet.pages[0].id;
    if(!links.has(id)||choosePage(id))return;
    // Back/forward changes the fragment before this event. Keep the open composer on its original page.
    history.replaceState(null,'',links.get(selected).hash);
    locate(null);
  });
  document.querySelector('main').addEventListener('click',e=>{
    if(!panel.open||e.target.closest('a'))return;
    const slide=e.target.closest('[data-page-id]');
    if(slide)choosePage(slide.dataset.pageId,e.target.closest('[data-edit-id]')?.dataset.editId??'');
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
  const initial=fragmentPage();
  updatePage(links.has(initial)?initial:packet.pages[0].id);compose();panel.hidden=false;
}

const panel=`<details id="studio-review" hidden>
<summary>审阅批注</summary>
<div class="sr-panel">
<label for="sr-page">审阅页</label><select id="sr-page"></select>
<p id="sr-basis"></p>
<form id="sr-compose">
<label for="sr-target">位置</label><div class="sr-actions"><select id="sr-target"></select><button id="sr-locate" type="button">定位</button></div>
<label for="sr-body" id="sr-body-label">批注正文</label><textarea id="sr-body" required maxlength="2000" rows="3"></textarea>
<div class="sr-actions"><button id="sr-submit">添加批注</button><button id="sr-cancel-reply" type="button" hidden>取消回复</button></div>
</form>
<div class="sr-actions"><button type="button" id="sr-copy">下载带批注副本</button><button type="button" id="sr-json">仅下载反馈 JSON</button></div>
<p id="sr-status" role="status"></p>
<label for="sr-filter">显示批注</label><select id="sr-filter"><option value="open">未解决</option><option value="all">全部</option><option value="resolved">已解决</option></select>
<p id="sr-empty">没有符合筛选条件的批注。</p><ol id="sr-threads" aria-label="批注线程"></ol>
</div></details>`;
const css=`
nav{padding-inline-end:8rem}
nav a[aria-current="page"]{border-color:currentColor;font-weight:700}
#studio-review{position:fixed;z-index:2;inset:.35rem .65rem auto auto;background:${THEME.paper};color:${THEME.text};border:1px solid ${THEME.line};border-radius:.5rem;box-shadow:0 .25rem 1rem #0002}
#studio-review summary{padding:.4rem .65rem;cursor:pointer}
.sr-panel{box-sizing:border-box;width:min(26rem,calc(100vw - 1.5rem));max-height:calc(100dvh - 4rem);overflow:auto;padding:.65rem .8rem .8rem;border-top:1px solid ${THEME.line}}
.sr-panel select,.sr-panel textarea{box-sizing:border-box;display:block;width:100%;margin:.25rem 0 .6rem}
.sr-panel button,.sr-panel select,.sr-panel textarea{font:inherit}
.sr-panel button{background:#f6f8fa;color:inherit;border:1px solid #a3adb9;border-radius:.35rem;padding:.35em .6em;cursor:pointer}
.sr-panel button:disabled{cursor:default;opacity:.65}
.sr-panel button:hover:not(:disabled){background:#eaf0f7}
.sr-actions{display:flex;align-items:baseline;gap:.4rem;flex-wrap:wrap;margin:.35rem 0}
.sr-actions select{flex:1;min-width:12rem}
#sr-basis,#sr-status{color:${THEME.muted}}
#sr-threads{padding-left:1.35rem}#sr-threads li{border-top:1px solid ${THEME.line};padding:.5rem 0}
#sr-threads p{white-space:pre-wrap;overflow-wrap:anywhere;margin:.4em 0}
#sr-threads time{font-size:.85em;color:#414d5e}
.sr-highlight{outline:3px solid ${THEME.accent};outline-offset:-3px}
@media print{#studio-review{display:none}.sr-highlight{outline:none}}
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
    .replace('</style></head><body>',()=>css+'</style></head><body>\n'+reviewBlockStart+json+'</script>\n'+panel)
    .replace(/<\/body><\/html>\n$/,()=>`<script>${runtime}</script>\n</body></html>\n`);
}
