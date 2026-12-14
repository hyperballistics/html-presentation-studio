// Imported HTML is never attached to the DOM. Only the review packet crosses the API.
import {parseReviewFile} from './review.mjs';
import {formatDate, t} from './locale.mjs';

const locationLabel={current:'源版本一致',older:'旧源版本','deleted-page':'页面已删除',foreign:'外工作区'};
const resultLabel={apply:'可合并',duplicate:'已合并','id-conflict':'标识冲突','missing-thread':'原批注不存在',
  'status-conflict':'状态冲突',foreign:'仅预览'};
const operationLabel={add:'批注',reply:'回复',status:'状态'};
const maxReturnFile=128_000_000;
const date={dateStyle:'short',timeStyle:'short'};
const $=id=>document.getElementById(id);
const make=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const stamp=value=>value?formatDate(value,date):t('时间未知');

export function mountReviewImport(api,refreshAnnotations){
  const dialog=$('review-import-dialog'), file=$('review-import-file'), list=$('review-import-pages');
  const summary=$('review-import-status'), confirm=$('review-import-confirm'), recheck=$('review-import-recheck');
  const close=$('review-import-close');
  let packet, preview, choices, serial=0, saving=false;
  const post=(path,data)=>api('/api/review/'+path,{method:'POST',body:JSON.stringify(data)});
  const selected=()=>[...list.querySelectorAll('input:checked:not(:disabled)')].map(input=>input.value);
  const updateConfirm=()=>{confirm.disabled=saving||!preview||!selected().length;};
  function clear(){
    preview=null;list.replaceChildren();updateConfirm();recheck.hidden=true;
  }
  function render(result){
    const ops=new Map(packet.operations.map(op=>[op.id,op]));
    const pages=new Map(packet.pages.map(page=>[page.id,page]));
    const anchorLabel=(op,row,page)=>row.objectLabel??(op.objectId===null?t('整页'):page.objects.find(o=>o.id===op.objectId)?.label);
    list.replaceChildren(...result.pages.map(group=>{
      const page=pages.get(group.id);
      const fieldset=make('fieldset'), legend=make('legend'), label=make('label');
      fieldset.dataset.reviewPage=group.id;
      const checkbox=Object.assign(make('input'),{type:'checkbox',disabled:!group.canApply,
        checked:group.canApply&&choices.has(group.id),value:group.id});
      label.append(checkbox,' '+(page.title||page.id));
      legend.append(label);fieldset.append(legend);
      const chips=make('div','','review-chips');
      const basis=make('span',(page.view==='draft'?t('草稿'):t('源'))+' · '+stamp(page.sourceModifiedAt),'chip');
      basis.title=page.sourceRevision+' / '+page.fingerprint;
      const draftBasis=page.view==='draft'&&group.location==='current';
      chips.append(basis,make('span',draftBasis?t('源基线一致'):t(locationLabel[group.location]),'chip'));
      if(group.full)chips.append(make('span',t('批注容量已满'),'chip'));
      const rows=make('ul','','annotation-messages');
      for(const row of group.operations){
        const op=ops.get(row.id), li=make('li');
        const label=anchorLabel(op,row,page);
        const action=t(operationLabel[op.op])+(label?' · '+label:'');
        li.append(make('strong',action),' ',make('span',t(resultLabel[row.result]),'chip'));
        if(row.missingObject)li.append(' ',make('span',t('磁盘未见对象'),'chip'));
        if(op.body)li.append(make('p',op.body));
        else li.append(make('p',op.status==='resolved'?t('标记为已解决'):t('重新打开')));
        rows.append(li);
      }
      fieldset.append(chips,rows);return fieldset;
    }));
    summary.textContent=result.foreign?t('外工作区 · 仅预览'):result.pages.length?'':t('没有新增反馈。');
    updateConfirm();
  }
  async function check(){
    const token=++serial;
    clear();
    summary.textContent=t('正在预检…');
    try{
      const result=await post('preview',{packet});
      if(token!==serial)return;
      choices??=new Set(result.pages.filter(p=>p.canApply).map(p=>p.id));
      preview=result;render(result);
    }catch(e){
      if(token!==serial)return;
      summary.textContent=e.message;recheck.hidden=!packet;
    }
  }
  $('open-review-import').onclick=()=>{
    file.value='';packet=choices=null;clear();summary.textContent='';dialog.showModal();
  };
  dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
  dialog.addEventListener('close',()=>{serial++;packet=choices=null;clear();});
  file.onchange=async()=>{
    packet=choices=null;
    const token=++serial, picked=file.files?.[0];
    clear();summary.textContent='';
    if(!picked)return;
    try{
      if(picked.size>maxReturnFile)throw new Error(t('反馈文件超过 128 MB。'));
      summary.textContent=t('正在读取…');
      const data=parseReviewFile(await picked.text());
      if(token!==serial)return;
      packet=data;await check();
    }catch(e){if(token===serial)summary.textContent=e.message;}
  };
  list.addEventListener('change',()=>{
    if(!preview||saving)return;
    choices=new Set(selected());
    updateConfirm();
  });
  recheck.onclick=()=>{if(packet&&!saving)void check();};
  confirm.onclick=async()=>{
    if(!packet||!preview||saving)return;
    const ids=new Set(selected()), titles=new Map(packet.pages.map(p=>[p.id,p.title||p.id]));
    const selection=preview.pages.filter(p=>ids.has(p.id)).map(({id,ticket})=>({id,ticket}));
    if(!selection.length)return;
    saving=true;file.disabled=close.disabled=recheck.disabled=true;updateConfirm();
    list.querySelectorAll('input').forEach(input=>{input.disabled=true;});
    summary.textContent=t('正在合并…');
    try{
      const result=await post('import',{packet,selection});
      const saved=result.pages.filter(p=>p.status==='saved');
      const pending=result.pages.filter(p=>p.status!=='saved');
      const savedIds=new Set(saved.map(p=>p.id));
      for(const id of savedIds)choices.delete(id);
      preview={...preview,pages:preview.pages.map(p=>savedIds.has(p.id)?{...p,canApply:false,
        operations:p.operations.map(op=>op.result==='apply'?{...op,result:'duplicate'}:op)}:p)};
      render(preview);
      summary.textContent=pending.length?t('已合并 {0} 页；未写入：{1}。', saved.length, pending.map(p=>titles.get(p.id)).join('、')):
        t('已合并 {0} 页的反馈。', saved.length);
      if(saved.length)refreshAnnotations();
    }catch(e){preview=null;summary.textContent=e.message;recheck.hidden=false;}
    finally{
      saving=false;file.disabled=close.disabled=recheck.disabled=false;
      updateConfirm();
      (recheck.hidden?(confirm.disabled?list.querySelector('input:not(:disabled)')??close:confirm):recheck).focus();
    }
  };

  const archive=$('review-archive-dialog'), picker=$('review-archive-page'), records=$('review-archive-list');
  const state=$('review-archive-status'), choice=$('review-archive-choice');
  let request=0;
  archive.addEventListener('close',()=>{request++;});
  async function showArchive(){
    const token=++request;
    records.replaceChildren();
    state.textContent=t('正在读取…');
    try{
      const data=await api('/api/review/archive?page='+encodeURIComponent(picker.value));
      if(token!==request)return;
      state.textContent=data.title||data.id;
      records.replaceChildren(...data.threads.map(thread=>{
        const row=make('li','','annotation-card');
        row.append(make('strong',thread.anchor.objectLabel??t('整页')),make('span',t(thread.status==='open'?'未解决':'已解决'),'chip'));
        for(const m of thread.messages)row.append(make('p',m.body),make('time',stamp(m.createdAt)));
        return row;
      }));
    }catch(e){if(token===request)state.textContent=e.message;}
  }
  picker.onchange=()=>void showArchive();
  $('open-review-archive').onclick=async()=>{
    const token=++request;
    choice.hidden=true;records.replaceChildren();state.textContent=t('正在读取…');archive.showModal();
    try{
      const ids=await api('/api/review/archive');
      if(token!==request)return;
      if(!ids.length){state.textContent=t('暂无缺页批注。');return;}
      picker.replaceChildren(...ids.map(id=>new Option(id,id)));choice.hidden=false;
      await showArchive();
    }catch(e){if(token===request)state.textContent=e.message;}
  };
}
