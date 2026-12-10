// Workspace review UI. This does not mutate the slide model or own page navigation.
export function createAnnotations({api,context,locate}){
  const $=id=>document.getElementById(id);
  const panel=$('annotations-panel'), body=$('annotation-body'), target=$('annotation-target');
  const filter=$('annotation-filter'), list=$('annotation-threads'), empty=$('annotation-empty');
  const submit=$('annotation-submit'), retry=$('annotation-retry');
  const drafts=new Map(), pending=new Set(), date=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short'});
  let pageId, threads, replyId='', objects, loading=false, serial=0;
  const url=id=>`/api/pages/${id}/annotations`;
  const objectLabel=o=>o.text?.split('\n',1)[0].trim().slice(0,80)||o.id;
  const make=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
  const button=(text,action,className='')=>Object.assign(make('button',text,className),{type:'button',onclick:action});
  function status(text='',error=false){
    const el=$('annotation-status');
    el.toggleAttribute('data-error',error);el.textContent=text;
  }
  function composer(){
    $('annotation-form').hidden=!threads;
    $('annotation-compose-title').textContent=replyId?'回复批注':'添加批注';
    $('annotation-body-label').textContent=replyId?'回复正文':'批注正文';
    $('annotation-target-field').hidden=Boolean(replyId);
    $('annotation-cancel-reply').hidden=!replyId;
    submit.textContent=replyId?'发送回复':'添加批注';
    const saving=pending.has(pageId);
    submit.disabled=loading||saving;
    body.readOnly=saving;
    target.disabled=saving;
    $('annotation-cancel-reply').disabled=saving;
  }
  function renderThreads(){
    const selectedCard=document.activeElement?.closest('[data-annotation-thread]')?.dataset.annotationThread;
    const selectedAction=document.activeElement?.dataset.annotationAction;
    const visible=threads?.filter(thread=>filter.value==='all'||thread.status===filter.value)??[];
    list.replaceChildren();
    for(const thread of visible){
      const card=make('li','','annotation-card'), header=make('div','','annotation-thread-header');
      card.dataset.annotationThread=thread.id;
      const {objectId,objectLabel:label}=thread.anchor;
      const object=objects?.find(o=>o.id===objectId);
      if(object){
        const jump=button(label,()=>locate(objectId),'annotation-target-link');
        jump.setAttribute('aria-label',`定位对象：${label}`);
        jump.dataset.annotationAction='locate';header.append(jump);
      }else{
        const anchor=make('div');
        anchor.append(make('strong',objectId?label:'整页'));
        if(objectId)anchor.append(make('p','原对象不存在','muted'));
        header.append(anchor);
      }
      header.append(make('span',thread.status==='resolved'?'已解决':'未解决','chip'));
      const messages=make('ol','','annotation-messages');
      for(const {body,createdAt} of thread.messages){
        const row=make('li'), time=make('time',date.format(new Date(createdAt)));
        time.dateTime=createdAt;
        row.append(make('p',body),time);messages.append(row);
      }
      const controls=make('div','','annotation-actions');
      const reply=button('回复',()=>{
        if(pending.has(pageId))return;
        if(replyId!==thread.id&&body.value.trim()){status('请先提交或清空正在输入的内容。',true);body.focus();return;}
        replyId=thread.id;status();composer();body.focus();
      });
      const done=thread.status==='resolved';
      const toggle=button(done?'重新打开':'标记为已解决',()=>void mutate({op:'status',id:thread.id,status:done?'open':'resolved'}));
      reply.dataset.annotationAction='reply';toggle.dataset.annotationAction='status';
      controls.append(reply,toggle);card.append(header,messages,controls);list.append(card);
    }
    empty.hidden=!threads||visible.length>0;
    empty.textContent=threads?.length?'没有符合筛选条件的批注。':'这一页还没有批注。';
    if(selectedCard){
      const card=[...list.children].find(node=>node.dataset.annotationThread===selectedCard);
      (card?.querySelector(`[data-annotation-action="${selectedAction}"]`)??filter).focus({preventScroll:true});
    }
  }
  function syncObjects(page,selected,retarget=false,desired=undefined){
    const fieldValue=desired??(retarget&&!body.value.trim()&&!replyId?selected:target.value);
    if(objects!==page.objects||desired!==undefined){
      objects=page.objects;
      const choices=objects.map(o=>new Option(objectLabel(o),o.id));
      if(fieldValue&&!objects.some(o=>o.id===fieldValue))choices.push(new Option('原对象不存在，请重新选择',fieldValue));
      target.replaceChildren(new Option('整页',''),...choices);
      renderThreads();
    }
    if(target.value!==fieldValue)target.value=fieldValue;
    if(target.selectedIndex===-1)target.value='';
  }
  async function load(){
    const ticket=++serial;
    loading=true;retry.hidden=true;status('正在读取批注…');composer();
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
    pending.add(id);status('正在保存批注…');composer();
    try{
      const data=await api(url(id),{method:'POST',body:JSON.stringify(command)});
      if(command.op!=='status')drafts.delete(id);
      if(id!==pageId)return;
      serial++;loading=false;retry.hidden=true;
      threads=data.threads;
      if(command.op!=='status'){replyId='';body.value='';}
      status(command.op==='status'?(command.status==='resolved'?'已解决。':'已重新打开。'):'已保存批注。');
      renderThreads();
    }catch(e){
      if(id===pageId)status(e.message,true);
    }finally{
      pending.delete(id);
      if(id===pageId){composer();if(command.op!=='status'&&!panel.hidden&&panel.contains(document.activeElement))body.focus({preventScroll:true});}
    }
  }
  function update(retarget=false){
    if(panel.hidden)return;
    const {page,selected}=context();
    if(!page)return;
    $('annotation-page').textContent=`当前页 · ${page.title}`;
    if(page.id===pageId){syncObjects(page,selected,retarget);return;}
    if(pageId){
      if(body.value.trim())drafts.set(pageId,{body:body.value,target:target.value,replyId});
      else drafts.delete(pageId);
    }
    const draft=drafts.get(page.id);
    pageId=page.id;threads=undefined;
    body.setCustomValidity('');
    body.value=draft?.body??'';replyId=draft?.replyId??'';
    syncObjects(page,selected,false,draft?.target??selected);
    void load();
  }
  $('annotation-form').addEventListener('submit',e=>{
    e.preventDefault();
    if(!body.value.trim()){body.setCustomValidity('请输入批注正文。');body.reportValidity();return;}
    if(replyId){void mutate({op:'reply',id:replyId,body:body.value});return;}
    const {page,basis}=context(true);
    const object=page.objects.find(o=>o.id===target.value);
    if(target.value&&!object){status('原对象不存在，请重新选择批注位置。',true);target.focus();return;}
    void mutate({op:'add',objectId:object?.id??null,objectLabel:object?objectLabel(object):null,...basis,body:body.value});
  });
  body.addEventListener('input',()=>body.setCustomValidity(''));
  filter.addEventListener('change',renderThreads);
  retry.addEventListener('click',()=>void load());
  $('annotation-cancel-reply').addEventListener('click',()=>{
    replyId='';body.value='';body.setCustomValidity('');status();composer();body.focus();
  });
  return {update,reload:()=>{if(pageId&&!pending.has(pageId)&&!loading)void load();}};
}
