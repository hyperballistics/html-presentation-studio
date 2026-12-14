import {currentLanguage, formatDate, t} from './locale.mjs';

// Workspace review UI. This does not mutate the slide model or own page navigation.
export function createAnnotations({api,context,showPins,reveal}){
  const $=id=>document.getElementById(id);
  const panel=$('annotations-panel'), body=$('annotation-body'), target=$('annotation-target');
  const filter=$('annotation-filter'), list=$('annotation-threads'), empty=$('annotation-empty');
  const submit=$('annotation-submit'), retry=$('annotation-retry'), form=$('annotation-form');
  const newButton=$('annotation-new'), slot=$('annotation-compose-slot');
  const drafts=new Map(), pending=new Set(), date={dateStyle:'short',timeStyle:'short'};
  let renderedLanguage;
  let pageId, threads, replyId='', activeId='', composing=false, objects, loading=false, serial=0;
  const isVisible=()=>!panel.hidden&&!$('right-content').hidden;
  const url=id=>`/api/pages/${id}/annotations`;
  const objectLabel=o=>o.text?.split('\n',1)[0].trim().slice(0,80)||o.id;
  const make=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
  const button=(text,action,className='')=>Object.assign(make('button',text,className),{type:'button',onclick:action});
  function status(text='',error=false){
    const el=$('annotation-status');
    el.toggleAttribute('data-error',error);el.textContent=text;
  }
  function composer(){
    const replySlot=replyId&&list.querySelector('.annotation-reply-slot');
    const destination=replySlot||slot;
    if(form.parentNode!==destination)destination.append(form);
    form.hidden=!threads||!composing||Boolean(replyId&&(!replySlot||replyId!==activeId));
    $('annotation-body-label').textContent=replyId?t('回复正文'):t('批注正文');
    $('annotation-target-field').hidden=Boolean(replyId);
    submit.textContent=replyId?t('发送回复'):t('添加批注');
    const saving=pending.has(pageId);
    newButton.disabled=!threads||saving;
    newButton.setAttribute('aria-expanded',String(composing&&!replyId));
    submit.disabled=loading||saving;
    body.readOnly=saving;
    target.disabled=saving;
    $('annotation-cancel-reply').disabled=saving;
  }
  const visibleThreads=()=>threads?.filter(thread=>filter.value==='all'||thread.status===filter.value)??[];
  function renderPins(){
    if(!isVisible()){showPins([],null);return;}
    const visible=new Set(visibleThreads()), groups=new Map();
    const ids=new Set(objects?.map(o=>o.id));
    for(const [index,thread] of (threads??[]).entries()){
      const {objectId:id,objectLabel:label}=thread.anchor;
      if(!ids.has(id)||!visible.has(thread))continue;
      if(!groups.has(id))groups.set(id,{id,label,number:index+1,items:[]});
      const group=groups.get(id);
      group.items.push(thread);
      if(thread.id===activeId)group.number=index+1;
    }
    showPins([...groups.values()].map(g=>({...g,count:g.items.length,open:()=>{
      const thread=g.items.find(t=>t.id===activeId)??g.items[0];
      openThread(thread,true);
    }})),threads?.find(t=>t.id===activeId&&visible.has(t))?.anchor.objectId);
  }
  function openThread(thread,fromPin=false){
    activeId=fromPin||activeId!==thread.id?thread.id:'';
    renderThreads();
    if(activeId)reveal(thread.anchor.objectId);
    if(fromPin){
      const card=[...list.children].find(el=>el.dataset.annotationThread===thread.id);
      card?.scrollIntoView({block:'nearest',inline:'nearest'});
      card?.querySelector('.annotation-target-link')?.focus({preventScroll:true});
    }
  }
  function resumeDraft(){
    if(replyId){
      if(!visibleThreads().some(t=>t.id===replyId))filter.value='all';
      activeId=replyId;renderThreads();
    }
    body.focus();
  }
  function beginReply(thread){
    if(pending.has(pageId))return;
    if(replyId!==thread.id&&body.value.trim()){
      resumeDraft();status(t('请先发送或取消正在输入的批注。'),true);return;
    }
    replyId=activeId=thread.id;composing=true;status();composer();body.focus();
  }
  function renderThreads(){
    const focused=document.activeElement, inForm=form.contains(focused);
    const selectedCard=focused?.closest('[data-annotation-thread]')?.dataset.annotationThread;
    const selectedAction=focused?.dataset.annotationAction;
    const visible=visibleThreads();
    if(threads&&!visible.some(t=>t.id===activeId))activeId='';
    const count=threads?.filter(t=>t.status==='open').length;
    filter.options[0].textContent=t('未解决')+(count?' '+count:'');
    if(list.contains(form))slot.append(form);
    list.replaceChildren();
    const numbers=new Map((threads??[]).map((thread,index)=>[thread.id,index+1]));
    const objectIds=new Set(objects?.map(o=>o.id));
    for(const thread of visible){
      const expanded=activeId===thread.id;
      const card=make('li','','annotation-card');
      card.dataset.annotationThread=thread.id;card.toggleAttribute('data-active',expanded);
      const {objectId,objectLabel:label}=thread.anchor;
      const live=objectIds.has(objectId), name=objectId?label:t('整页');
      const heading=button('',()=>openThread(thread),'annotation-target-link');
      heading.setAttribute('aria-label',live?t('定位对象：{0}', name):t('查看批注：{0}', name));
      heading.setAttribute('aria-expanded',String(expanded));
      heading.dataset.annotationAction='locate';
      const tag=make('span',String(numbers.get(thread.id)).padStart(2,'0'),'annotation-index');
      heading.append(tag,make('span',name,'annotation-label'));
      if(thread.status==='resolved')heading.append(make('span',t('已解决'),'annotation-resolved'));
      card.append(heading);
      if(objectId&&!live)card.append(make('p',t('原对象不存在'),'muted'));
      const messages=make('ol','','annotation-messages');
      const shown=expanded?thread.messages:thread.messages.slice(0,1);
      for(const {body,createdAt} of shown){
        const row=make('li'), time=make('time',formatDate(createdAt,date));
        time.dateTime=createdAt;
        const content=make('p',body);
        if(!expanded)content.className='annotation-excerpt';
        row.append(content,time);messages.append(row);
      }
      card.append(messages);
      if(expanded){
        const controls=make('div','','annotation-actions');
        const reply=button(t('回复'),()=>beginReply(thread));
        const done=thread.status==='resolved';
        const toggle=button(done?t('重新打开'):t('标记为已解决'),()=>void mutate({op:'status',id:thread.id,status:done?'open':'resolved'}));
        reply.dataset.annotationAction='reply';toggle.dataset.annotationAction='status';
        controls.append(reply,toggle);card.append(controls,make('div','','annotation-reply-slot'));
      }else if(thread.messages.length>1)card.append(make('span',t('{0} 条回复', thread.messages.length-1),'annotation-reply-count'));
      list.append(card);
    }
    empty.hidden=!threads||visible.length>0||composing;
    empty.textContent=threads?.length?t('没有符合筛选条件的批注。'):t('这一页还没有批注。');
    composer();renderPins();
    if(inForm&&!form.hidden&&isVisible())focused.focus({preventScroll:true});
    else if(selectedCard&&isVisible()){
      const card=[...list.children].find(node=>node.dataset.annotationThread===selectedCard);
      (card?.querySelector(`[data-annotation-action="${selectedAction||'locate'}"]`)??card?.querySelector('.annotation-target-link')??filter).focus({preventScroll:true});
    }
  }
  function syncObjects(page,selected,retarget=false,desired=undefined){
    const fieldValue=desired??(retarget&&!body.value.trim()&&!replyId?selected:target.value);
    const changed=objects!==page.objects||desired!==undefined||renderedLanguage!==currentLanguage();
    if(changed){
      objects=page.objects;renderedLanguage=currentLanguage();
      const choices=objects.map(o=>new Option(objectLabel(o),o.id));
      if(fieldValue&&!objects.some(o=>o.id===fieldValue))choices.push(new Option(t('原对象不存在，请重新选择'),fieldValue));
      target.replaceChildren(new Option(t('整页'),''),...choices);
      renderThreads();
    }
    if(target.value!==fieldValue)target.value=fieldValue;
    if(target.selectedIndex===-1)target.value='';
    return changed;
  }
  async function load(){
    const ticket=++serial;
    loading=true;retry.hidden=true;status(t('正在读取批注…'));composer();
    try{
      const data=await api(url(pageId));
      if(ticket!==serial)return;
      threads=data.threads;status();renderThreads();
    }catch(e){
      if(ticket!==serial)return;
      retry.hidden=false;status(e.message,true);
    }finally{
      if(ticket===serial){loading=false;composer();}
    }
  }
  async function mutate(command){
    if(pending.has(pageId)||loading||!threads)return;
    const id=pageId;
    pending.add(id);status(t('正在保存批注…'));composer();
    try{
      const data=await api(url(id),{method:'POST',body:JSON.stringify(command)});
      if(command.op!=='status')drafts.delete(id);
      if(id!==pageId)return;
      serial++;loading=false;retry.hidden=true;
      threads=data.threads;
      if(command.op!=='status'){
        const saved=command.op==='reply'?command.id:threads.at(-1)?.id;
        if(saved)activeId=saved;
        replyId='';body.value='';composing=false;
      }
      status(command.op==='status'?(command.status==='resolved'?t('已解决。'):t('已重新打开。')):t('已保存批注。'));
      renderThreads();
    }catch(e){
      if(id===pageId)status(e.message,true);
    }finally{
      pending.delete(id);
      if(id===pageId){composer();if(command.op!=='status'&&!composing&&isVisible()&&document.activeElement===document.body){
        (list.querySelector('[data-active] .annotation-target-link')??newButton).focus({preventScroll:true});
      }}
    }
  }
  function update(retarget=false){
    if(!isVisible()){renderPins();return;}
    const {page,selected}=context();
    if(!page)return;
    if(page.id===pageId){if(!syncObjects(page,selected,retarget))renderPins();return;}
    if(pageId){
      if(body.value.trim())drafts.set(pageId,{body:body.value,target:target.value,replyId});
      else drafts.delete(pageId);
    }
    const draft=drafts.get(page.id);
    pageId=page.id;threads=undefined;
    body.setCustomValidity('');
    body.value=draft?.body??'';replyId=draft?.replyId??'';activeId=replyId;composing=Boolean(draft);
    syncObjects(page,selected,false,draft?.target??selected);
    void load();
  }
  $('annotation-form').addEventListener('submit',e=>{
    e.preventDefault();
    if(!body.value.trim()){body.setCustomValidity(t('请输入批注正文。'));body.reportValidity();return;}
    if(replyId){void mutate({op:'reply',id:replyId,body:body.value});return;}
    const {page,basis}=context(true);
    const object=page.objects.find(o=>o.id===target.value);
    if(target.value&&!object){status(t('原对象不存在，请重新选择批注位置。'),true);target.focus();return;}
    void mutate({op:'add',objectId:object?.id??null,objectLabel:object?objectLabel(object):null,...basis,body:body.value});
  });
  body.addEventListener('input',()=>body.setCustomValidity(''));
  filter.addEventListener('change',renderThreads);
  retry.addEventListener('click',()=>void load());
  newButton.addEventListener('click',()=>{
    if(replyId&&body.value.trim()){resumeDraft();return;}
    if(!composing||replyId){const {page,selected}=context();syncObjects(page,selected,true);replyId='';}
    composing=true;status();renderThreads();body.focus();
  });
  $('annotation-cancel-reply').addEventListener('click',()=>{
    const wasReply=Boolean(replyId);
    replyId='';composing=false;body.value='';body.setCustomValidity('');status();renderThreads();
    (wasReply?list.querySelector('[data-active] [data-annotation-action="reply"]')??newButton:newButton).focus();
  });
  return {update,reload:()=>{if(pageId&&!pending.has(pageId)&&!loading)void load();}};
}
