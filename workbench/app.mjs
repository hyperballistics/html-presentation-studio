import {mountSettings} from './settings.mjs';
import {bindLabel, formatDate, t} from './locale.mjs';
import {mountRichText,editorTextFields,richTextSelection,syncRichText} from './rich-text.mjs';
import {createAnnotations} from './annotations.mjs';
import {freezeReviewPage,reviewStatusVersion} from './review.mjs';
import {renderReviewHTML} from './review-html.mjs';
import {mountReviewImport} from './review-import.mjs';
import {defaultFormat,pageFormats,pageSize,defaults,objectStyle,objectCSS,THEME,fontAssets,fontFace,validate,renderHTML,renderDeckHTML,borderDefaults,styleLimits,sides,arrowCSS,anchorPoint,endpointPoint,arrowRoute,arrowGeometry,withoutObjects,pdfPageCSS,selectGroups,regroup,setReveal,revealStep,isHexColor,isSourceURL,pageBackgroundStyle,cropBoxCSS,rasterPictureStyles,isRasterImage,rasterDataLimit,pageBodyLimit,pageObjectLimit,textStyleSegments,renderTextList,textListScope,setTextList,imageAdjustments,setTextColor,textRangeIsBold,setTextBold,replaceObjectText} from './model.mjs';
import {shapePresets,renderShape,renderPageBands,bandDefaultX} from './model.mjs';
import {selectionBounds,rectBetween,boxHits,transformSelection,fitToPage,alignmentUnits,alignSelection,distributeSelection,snapMove,resizePicture} from './selection.mjs';
const $=id=>document.getElementById(id), all=q=>[...document.querySelectorAll(q)];
const make=(tag,classes='',text='')=>Object.assign(document.createElement(tag),{className:classes,textContent:text});
const objectLimitMessage=()=>t('一页最多 {0} 个对象。',pageObjectLimit);
const symbols={text:'T',rect:'□',ellipse:'○',arrow:'↗',shape:'◇'};
const selectionRatio=$('selection-lock-ratio');
const objectRatio=$('object-lock-ratio');
const shapeGallery=$('shape-gallery');
const shapesOpen=()=>typeof shapeGallery.hidePopover==='function'&&shapeGallery.matches(':popover-open');
const props=all('[data-prop]'), toggles=all('[data-toggle]');
const formatKeys=['font','size','bold','italic','underline','align','line','color','inset'];
const clamp=(v,min,max)=>Math.min(max,Math.max(min,Math.round(v)));
const copy=x=>structuredClone(x);
const same=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
const endpoint=id=>`/api/pages/${id}`;
let catalog, source, model, storageKey, baseKey, cached, draftBase, draftBaseTime, storageOK=true, forked=false, stale=false;
let history=[], future=[], group='', time=0, brush, pointer, inline, editorScale=1, busy=false, reviewAction, sampling;
let selection=new Set(), fixedZoom=null, objectClipboardEntry, clipboardFeedbackTimer;
let previewSource=false, diskRevisionKnown=true, draftPending=false, draftTimer, draftCheckpoint;
const preferences=mountSettings(name=>{
  if(name==='autosave'||name==='period')scheduleDraft(true);
  if(name==='language'&&model){
    labelCanvas();renderConflict();render();
    for(const side of panelSides)labelPanel(side);
    labelPageClipboard();
    drawOutline(null);
  }
});
const visiblePage=()=>previewSource?source.model:model;
const canvasSize=()=>pageSize(visiblePage()?.format);
const selectedItems=()=>model.objects.filter(o=>selection.has(o.id));
const active=()=>selection.size===1?model?.objects.find(o=>selection.has(o.id)):undefined;
const multiKey=()=>[...selection].sort().join(',');
const selectedGroups=()=> (model.groups??[]).filter(g=>g.some(id=>selection.has(id)));
const sameGroup=()=>selectedGroups().some(g=>g.length===selection.size);
const modifier=e=>e.shiftKey||e.metaKey||e.ctrlKey;
const dirty=()=>!same(source?.model,model);
const announce=text=>{$('announcement').textContent=text;};
const status=(text,warn=false)=>{const el=$('save-status'); if(el.textContent!==text) el.textContent=text; el.classList.toggle('warn',warn);};
const on=(id,event,func)=>$(id).addEventListener(event,func);
const action=(id,func)=>on(id,'click',func);
const toolDisabled=(id,value)=>$(id).setAttribute('aria-disabled',String(Boolean(value)));
const editToolbar=$('edit-tools');
const editButtons=[...editToolbar.querySelectorAll('button')];
if(!('focusGroup' in HTMLElement.prototype)){
  const tabStop=target=>{for(const button of editButtons)button.tabIndex=button===target?0:-1;};
  tabStop(editButtons[0]);
  editToolbar.addEventListener('focusin',e=>{if(editButtons.includes(e.target))tabStop(e.target);});
  editToolbar.addEventListener('keydown',e=>{
    if(!editButtons.includes(e.target)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const index=editButtons.indexOf(e.target), last=editButtons.length-1;
    const direction=getComputedStyle(editToolbar).direction==='rtl'?-1:1;
    const step=e.key==='ArrowRight'?direction:e.key==='ArrowLeft'?-direction:0;
    const next=e.key==='Home'?0:e.key==='End'?last:step?(index+step+editButtons.length)%editButtons.length:null;
    if(next!==null){e.preventDefault();editButtons[next].focus();}
  });
}
editToolbar.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(button&&(busy||button.getAttribute('aria-disabled')==='true')){e.preventDefault();e.stopPropagation();}
},true);
async function api(url, options={}) {
  const res=await fetch(url,{...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
  const data=await res.json();
  if(!res.ok) throw Object.assign(new Error(data.error),{status:res.status});
  return data;
}
function banner(message) {
  const el=$('banner'); el.hidden=!message; el.textContent=message||'';
}
const versionTime={
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset',
};
function renderConflict() {
  $('conflict-banner').hidden=!stale;
  if(!stale)return;
  const page=source.model;
  $('conflict-workspace').textContent=catalog.title;
  $('conflict-workspace').title=source.absolute_file??source.file;
  $('conflict-page').textContent=`${page.title}（${page.id}）`;
  $('conflict-view').textContent=previewSource?t('正在查看最新源文件（只读）'):t('正在查看旧草稿');
  for(const [id,revision,timestamp] of [
    ['conflict-base',draftBase,draftBaseTime],
    ['conflict-disk',diskRevisionKnown?source.revision:null,diskRevisionKnown?source.modified_at:null],
  ]){
    const el=$(id);
    el.textContent=typeof revision==='string'?revision.replace(/^sha256:/,'').slice(0,12):t('未能读取');
    el.title=typeof revision==='string'?revision:'';
    const time=$(`${id}-time`), known=typeof timestamp==='string'&&Number.isFinite(Date.parse(timestamp));
    time.textContent=known?formatDate(timestamp,versionTime):t('时间未知');
    if(known){time.dateTime=timestamp;time.title=timestamp;}
    else{time.removeAttribute('datetime');time.removeAttribute('title');}
  }
  $('view-conflict-draft').disabled=!previewSource;
}
action('open-conflict',()=>{
  if(busy)return;
  $('conflict-status').textContent='';
  $('conflict-dialog').showModal();
});
function contextStatus(text,warn=false,details='') {
  const el=$('context-status');el.title=details;el.classList.toggle('warn',warn);el.textContent=text;
}
function adjacentPage(offset) {
  const index=pageList.findIndex(p=>p.id===model?.id);
  return index<0?undefined:pageList[index+offset];
}
function refreshStatus() {
  if (stale) status(draftPending?t('版本冲突 · 草稿未保存'):t('版本冲突 · 草稿保留'),true);
  else if (!storageOK && draftPending) status(t('草稿未持久化'),true);
  else if (draftPending) status(t(preferences.autosave?'草稿待自动保存':'自动保存已关闭 · 有未保存修改'),!preferences.autosave);
  else if (dirty()) status(t(forked?'备用草稿已保存':'草稿已自动保存'));
  else status(t('与源文件一致'));
  toolDisabled('save',!model||busy||(!dirty()&&!hasStoredDrafts()));
  toolDisabled('sync-context',!model||busy);
  $('edit-prev-page').disabled=busy||!adjacentPage(-1);
  $('edit-next-page').disabled=busy||!adjacentPage(1);
  $('confirm-discard').disabled=busy;$('cancel-discard').disabled=busy;
}
function cancelDraftTimer(){
  clearTimeout(draftTimer);draftTimer=undefined;
}
function saveScheduledDraft(){
  draftTimer=undefined;
  if(preferences.autosave&&draftPending)persist();
}
function scheduleDraft(reset=false){
  if(reset)cancelDraftTimer();
  if(preferences.autosave&&draftPending&&draftTimer===undefined)
    draftTimer=setTimeout(saveScheduledDraft,preferences.period*1000);
  refreshStatus();
}
function draftChanged(){
  draftPending=model!==draftCheckpoint;
  scheduleDraft(!draftPending);
}
function persist() {
  cancelDraftTimer();
  try {
    const stored=localStorage.getItem(storageKey);
    if(stored!==cached && dirty()) {
      // Preserve both tabs' drafts rather than silently replacing another tab's work.
      storageKey=baseKey+':'+crypto.randomUUID(); forked=true; cached=null;
      sessionStorage.setItem(baseKey,storageKey);
      announce(t('另一个标签页已保存草稿，本标签页另存为备用草稿。'));
    }
    if(dirty()) {
      const next=JSON.stringify({base:draftBase,base_modified_at:draftBaseTime,model});
      localStorage.setItem(storageKey,next);cached=next;
    } else if(stored===cached) {localStorage.removeItem(storageKey);cached=null;}
    storageOK=true;draftPending=false;draftCheckpoint=model;
  } catch {storageOK=false;}
  refreshStatus();
}
const svg = (tag,attrs={}) => {
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
  return el;
};
function paintArrow(el,o,objects) {
  const g=arrowGeometry(o,objects), shaft=el.querySelector('.arrow-shaft'), hit=el.querySelector('.arrow-hit');
  const attrs=(node,values)=>{for(const [key,value] of Object.entries(values))node.setAttribute(key,value);};
  attrs(shaft,g.path?{d:g.path}:g.line);
  if(o.dashed)shaft.setAttribute('stroke-dasharray','6 5');
  else shaft.removeAttribute('stroke-dasharray');
  attrs(shaft,{stroke:o.stroke,'stroke-width':o.strokeWidth});
  const heads=g.heads??[g.points], polygons=[...el.querySelectorAll('polygon')];
  polygons.slice(heads.length).forEach(p=>p.remove());
  heads.forEach((points,i)=>{
    const polygon=polygons[i]??el.appendChild(svg('polygon'));
    attrs(polygon,{points,fill:o.stroke});
  });
  if(hit)attrs(hit,{...(g.hitPath?{d:g.hitPath}:{x1:g.from.x,y1:g.from.y,x2:g.to.x,y2:g.to.y}),
    'stroke-width':Math.max(o.strokeWidth,Math.min(68,16/editorScale))});
}
function arrowNode(o,edit,objects,size) {
  const el=svg('svg',{viewBox:`0 0 ${size.w} ${size.h}`,'data-edit-id':o.id,style:arrowCSS(size),role:'img','aria-label':t(o.lineOnly?'线条':'箭头')});
  const tag=o.elbow||o.doubleHead?'path':'line';
  if(edit)el.append(svg(tag,{class:'arrow-hit','aria-hidden':'true',fill:'none'}));
  el.append(svg(tag,{class:'arrow-shaft',fill:'none'}));paintArrow(el,o,objects);return el;
}
function objectNode(o,edit,objects,size,links) {
  if(o.type==='arrow')return arrowNode(o,edit,objects,size);
  const node=make('div','object'+(edit?' editable':''));
  if(o.image){
    const img=make('img');Object.assign(img,{src:o.image,alt:o.text,draggable:false});
    const styles=rasterPictureStyles(o);img.style.cssText=styles.image;
    if(styles.frame){
      const box=make('div'), frame=make('div');
      box.style.cssText=cropBoxCSS;frame.style.cssText=styles.frame;
      frame.append(img);box.append(frame);node.append(box);
    }else node.append(img);
  }else if(o.type==='shape'){
    node.insertAdjacentHTML('afterbegin',renderShape(o));
    const label=make('span','',o.text);
    label.style.position='relative';node.append(label);
  }else{
    let content=node;
    if(links&&o.href){
      content=make('a','source-link');
      Object.assign(content,{href:o.href,target:'_blank',rel:'noopener noreferrer'});
      content.title=t('新标签页打开');content.setAttribute('aria-label',t('{0}（新标签页打开）', o.text));
      node.append(content);
    }
    if(o.textList)content.innerHTML=renderTextList(o,edit);
    else if(o.textColors||o.textWeights)for(const {text,color,bold} of textStyleSegments(o)){
      if(!color&&bold===null){content.append(text);continue;}
      const span=make('span','',text);
      if(color)span.style.color=color;
      if(bold!==null)span.style.fontWeight=bold?'700':'400';
      content.append(span);
    }
    else content.textContent=o.text;
  }
  node.dataset.editId=o.id;
  Object.assign(node.style,objectStyle(o));
  node.style.cssText+=objectCSS;
  return node;
}
function populate(slide,edit=false,page=model,links=!edit) {
  const size=pageSize(page.format);
  Object.assign(slide.style,{width:`${size.w}px`,height:`${size.h}px`,...pageBackgroundStyle(page)});
  slide.replaceChildren(...page.objects.map(o=>objectNode(o,edit,page.objects,size,links)));
  if(catalog?.pageBands)slide.insertAdjacentHTML('beforeend',renderPageBands(catalog.pageBands));
  return slide;
}
function box(el,o) {Object.assign(el.style,{left:`${o.x}px`,top:`${o.y}px`,width:`${o.w}px`,height:`${o.h}px`});}
function fit(stage,frame,slide,{w,h},zoom=null) {
  const css=getComputedStyle(stage);
  const scale=zoom??Math.max(.01,Math.min((stage.clientWidth-2*parseFloat(css.paddingLeft))/w,(stage.clientHeight-2*parseFloat(css.paddingTop))/h));
  frame.style.width=`${w*scale}px`;frame.style.height=`${h*scale}px`;
  slide.style.transform=`scale(${scale})`;return scale;
}
const zoomSteps=[.01,.025,.05,.075,.1,.125,.15,.2,.25,.33,.5,.67,.8,1,1.25,1.5,2,3,4];
function resizeScene() {
  if(!model)return;
  const slide=$('slide');
  editorScale=fit($('stage'),$('frame'),slide,canvasSize(),fixedZoom);
  slide.style.setProperty('--arrow-handle',`${22/editorScale}px`);
  slide.style.setProperty('--anchor-size',`${8/editorScale}px`);
  slide.style.setProperty('--resize-handle',`${18/editorScale}px`);
  if(!previewSource)refreshArrows(pointer?.objects??model.objects);
  const percent=`${Math.round(editorScale*100)}%`;
  $('zoom').textContent=percent;
  $('zoom').setAttribute('aria-label',t('当前 {0}，恢复 100%', percent));
  $('zoom').setAttribute('aria-pressed',String(fixedZoom===1));
  $('zoom-fit').setAttribute('aria-pressed',String(fixedZoom===null));
  $('zoom-out').disabled=editorScale<=zoomSteps[0];
  $('zoom-in').disabled=editorScale>=zoomSteps.at(-1);
}
function zoomView(scale,anchor){
  if(!model||pointer)return;
  const stage=$('stage'), frame=$('frame');
  const center=()=>{
    const view=stage.getBoundingClientRect(), rect=frame.getBoundingClientRect();
    return {x:(anchor?.clientX??view.left+stage.clientWidth/2)-rect.left,y:(anchor?.clientY??view.top+stage.clientHeight/2)-rect.top,w:rect.width,h:rect.height};
  };
  const before=center();fixedZoom=scale;resizeScene();
  if(scale!==null&&before.w&&before.h){
    const after=center();
    stage.scrollLeft+=Math.min(1,Math.max(0,before.x/before.w))*after.w-after.x;
    stage.scrollTop+=Math.min(1,Math.max(0,before.y/before.h))*after.h-after.y;
  }
}
action('zoom-out',()=>zoomView(zoomSteps.findLast(step=>step<editorScale-1e-5)??zoomSteps[0]));
action('zoom-in',()=>zoomView(zoomSteps.find(step=>step>editorScale+1e-5)??zoomSteps.at(-1)));
action('zoom',()=>zoomView(1));action('zoom-fit',()=>zoomView(null));
let wheelDelta=0, wheelTime=0;
$('stage').addEventListener('wheel',e=>{
  if(!(e.ctrlKey||e.metaKey)||!model||!e.deltaY)return;
  e.preventDefault();
  if(pointer||busy||e.target.closest('.inline-editor'))return;
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?120:1);
  if(e.timeStamp-wheelTime>180||Math.sign(wheelDelta)!==Math.sign(delta))wheelDelta=0;
  wheelTime=e.timeStamp;wheelDelta+=delta;
  if(Math.abs(wheelDelta)<20)return;
  const scale=wheelDelta>0?zoomSteps.findLast(step=>step<editorScale-1e-5):zoomSteps.find(step=>step>editorScale+1e-5);
  wheelDelta=0;
  if(scale!==undefined)zoomView(scale,e);
},{passive:false});
new ResizeObserver(resizeScene).observe($('stage'));
const ends=['from','to'];
const endLabel={from:'起点',to:'终点'};
const moveHandle=(el,p)=>{
  const offset='var(--arrow-handle) / 2 + 1px';
  el.style.left=el.matches('button')?`clamp(calc(${offset}), ${p.x}px, calc(100% - ${offset}))`:`${p.x}px`;
  el.style.top=el.matches('button')?`clamp(calc(${offset}), ${p.y}px, calc(100% - ${offset}))`:`${p.y}px`;
};
function refreshArrows(objects) {
  for(const o of objects)if(o.type==='arrow') {
    const node=$('slide').querySelector(`svg[data-edit-id="${o.id}"]`);
    if(node)paintArrow(node,o,objects);
    if(active()?.id!==o.id)continue;
    for(const k of ends){
      const handle=$('slide').querySelector(`[data-end="${k}"]`);
      if(handle)moveHandle(handle,endpointPoint(o[k],objects));
    }
    const handle=$('slide').querySelector('[data-bend]');
    if(handle)positionBend(handle,arrowRoute(o,objects).bend);
  }
}
function positionBend(handle,bend){
  handle.hidden=!bend;
  if(bend)moveHandle(handle,bend.point);
}
function arrowHandles(slide,o) {
  for(const k of ends) {
    const b=make('button','arrow-handle'+(o[k].target?' attached':''),t(k==='from'?'起':'终'));b.type='button';b.dataset.end=k;
    b.title=t('拖动{0}到对象锚点或空白处', t(endLabel[k]));
    b.setAttribute('aria-label',t('箭头{0}：方向键微调或在属性中连接对象', t(endLabel[k])));
    b.onkeydown=e=>{
      const d=deltas[e.key];if(!d)return;e.preventDefault();
      const start=endpointPoint(active()[k],model.objects), step=e.shiftKey?10:1;
      const {w:width,h:height}=canvasSize();
      update({[k]:{x:clamp(start.x+d[0]*step,0,width),y:clamp(start.y+d[1]*step,0,height)}},`arrow-key-${k}`);
      $('slide').querySelector(`[data-end="${k}"]`)?.focus();
    };
    moveHandle(b,endpointPoint(o[k],model.objects));slide.append(b);
  }
  if(o.elbow){
    const handle=make('button','arrow-handle bend-handle',t('折'));handle.type='button';handle.dataset.bend='';
    handle.title=t('拖动折线中段');handle.setAttribute('aria-label',t('折线中段：拖动或用方向键调整'));
    handle.onkeydown=e=>{
      const bend=arrowRoute(active(),model.objects).bend, delta=deltas[e.key]?.[bend?.axis==='x'?0:1];
      if(!bend||!delta)return;
      e.preventDefault();e.stopPropagation();
      update({elbow:clamp(active().elbow+delta*Math.sign(bend.span)*(e.shiftKey?10:1),1,99)},'elbow-key');
      $('slide').querySelector('[data-bend]')?.focus();
    };
    positionBend(handle,arrowRoute(o,model.objects).bend);slide.append(handle);
  }
}
// Repeated keys must not use the previous rounded result as the aspect ratio.
let pictureKeyResize;
const locksObject=o=>o.image?o.imageFit!=='stretch':objectRatio.checked;
const resizeObject=(o,dimensions,size,reference=o,locked=locksObject(o))=>
  resizePicture({...o,imageFit:locked?'proportional':'stretch'},dimensions,size,reference);
function selectionScale(bounds,{w=bounds.w,h=bounds.h},lock=selectionRatio.checked){
  const x=bounds.w?w/bounds.w:1,y=bounds.h?h/bounds.h:1;
  if(!lock)return {scaleX:x,scaleY:y};
  const weights=bounds.w**2+bounds.h**2;
  return {ratio:weights?(w*bounds.w+h*bounds.h)/weights:1};
}
function selectionAxisScale(bounds,key,value,lock=selectionRatio.checked){
  const scale=bounds[key]?value/bounds[key]:1;
  return lock?{ratio:scale}:key==='w'?{scaleX:scale}:{scaleY:scale};
}
function drawSelection(slide){
  slide.querySelectorAll('.selection,.selection-item,.arrow-handle').forEach(el=>el.remove());
  for(const node of slide.querySelectorAll('svg[data-edit-id]'))node.toggleAttribute('data-selected',selection.has(node.dataset.editId));
  const o=active(), multiple=selection.size>1, bounds=selectionBounds(model.objects,selection);
  if(o?.type==='arrow'){arrowHandles(slide,o);return;}
  if(!bounds)return;
  if(multiple)for(const item of selectedItems())if(item.type!=='arrow'){
    const outline=make('div','selection-item');outline.dataset.selectionId=item.id;box(outline,item);slide.append(outline);
  }
  const selectionBox=make('div',`selection${multiple?' multi':''}`);box(selectionBox,bounds);
  const locked=multiple?selectionRatio.checked:locksObject(o);
  function addHandle(axis,label){
    const handle=make('button',axis?'resize-axis':'resize');
    handle.type='button';
    if(axis)handle.dataset.resizeAxis=axis;
    handle.title=t(label);
    handle.setAttribute('aria-label',axis?handle.title:t('{0}，使用方向键',handle.title));
    handle.onkeydown=e=>{
      const d=deltas[e.key], key=axis??(d?.[0]?'w':'h');
      const delta=d?.[key==='w'?0:1];
      if(!delta||busy||pointer)return;
      e.preventDefault();e.stopPropagation();
      const value=bounds[key]+delta*(e.shiftKey?10:1), lock=locked||e.shiftKey;
      if(multiple)transform(selectionAxisScale(bounds,key,value,lock),'resize-selection');
      else{
        const reference=pictureKeyResize?.object===o&&pictureKeyResize.lock===lock?pictureKeyResize.reference:o;
        update(resizeObject(o,{[key]:value},canvasSize(),reference,lock),'resize-key');
        pictureKeyResize={object:active(),reference,lock};
      }
      slide.querySelector(axis?`[data-resize-axis="${axis}"]`:'.resize')?.focus();
    };
    selectionBox.append(handle);
  }
  addHandle(null,locked?'等比缩放选区（方向键）':'自由缩放选区（方向键）');
  if(multiple||o?.type==='text'&&!locked){
    addHandle('w',multiple?'调整选区宽度':'调整文本框宽度');
    addHandle('h',multiple?'调整选区高度':'调整文本框高度');
  }
  slide.append(selectionBox);
}
function canvas() {
  endInline(false);
  const slide=populate($('slide'),!previewSource,visiblePage(),false);
  if(!previewSource)drawSelection(slide);
  measure();
}
function measure() {
  if(!model)return;
  const overflowing=[...$('slide').querySelectorAll('.object')].filter(el=>el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1).map(el=>el.dataset.editId);
  $('overflow').textContent=overflowing.length?t('{0} 个对象有内容溢出', overflowing.length):'';
  $('overflow').title=overflowing.join(', ');
}
document.fonts?.ready.then(measure);
const layerList=$('layers');
let layerDrag;
function layers() {
  if(layerDrag)finishLayerDrag(false);
  const {layer,grip}=document.activeElement?.dataset||{};
  const memberships=new Map();
  (model.groups??[]).forEach((members,i)=>members.forEach(id=>memberships.set(id,i+1)));
  const shownGroups=new Set();
  layerList.replaceChildren(...[...model.objects].reverse().map(o=>{
    const li=make('li','layer-row'), b=make('button','layer-select'); b.type='button'; b.dataset.layer=o.id;li.dataset.row=o.id;
    b.setAttribute('aria-pressed',String(selection.has(o.id))); b.title=o.id;
    const glyph=make('span','layer-icon',symbols[o.type]);glyph.setAttribute('aria-hidden','true');
    const name=o.type==='arrow'?t('箭头')+' · '+o.id.slice(6,14):o.text.split('\n')[0]||(o.type==='shape'?t(shapePresets[o.shape][0]):o.id);
    const label=make('span','layer-name',name);label.title=name;
    b.append(glyph,label);
    const membership=memberships.get(o.id);
    if(membership){
      li.dataset.group=membership;
      li.toggleAttribute('data-group-start',!shownGroups.has(membership));shownGroups.add(membership);
      const mark=make('span','layer-group-mark',t('组 {0}', membership));
      b.append(mark);
    }
    b.onclick=e=>selectObject(o.id,modifier(e));
    const handle=make('button','layer-grip');handle.type='button';handle.dataset.grip=o.id;
    handle.title=t('拖动排序');handle.setAttribute('aria-label',t('调整图层顺序：{0}', name));handle.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown');
    handle.onclick=e=>selectObject(o.id,modifier(e));
    handle.onkeydown=e=>{
      const dir=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
      if(!dir||e.altKey||e.ctrlKey||e.metaKey)return;
      e.preventDefault();const i=[...layerList.children].indexOf(li);
      moveLayer(o.id,i+dir);
    };
    li.append(b,handle);return li;
  }));
  if(grip)layerList.querySelector(`[data-grip="${grip}"]`)?.focus({preventScroll:true});
  else if(layer)layerList.querySelector(`[data-layer="${layer}"]`)?.focus({preventScroll:true});
  $('layer-count').textContent=model.objects.length;
}
function moveLayer(id,index) {
  const ordered=[...model.objects].reverse(), from=ordered.findIndex(o=>o.id===id);
  if(busy||from<0||index<0||index>=ordered.length||index===from)return;
  ordered.splice(index,0,ordered.splice(from,1)[0]);if(!selection.has(id))selectObject(id,false,false);sampling=null;
  commit({...model,objects:ordered.reverse()});
  const row=layerList.querySelector(`[data-row="${id}"]`);row?.scrollIntoView({block:'nearest',inline:'nearest'});
  announce(t('图层已移动到第 {0} 层（从上往下）。', index+1));
}
function markLayerDrop(d) {
  const rect=d.scroller.getBoundingClientRect(), top=Math.max(rect.top,0), bottom=Math.min(rect.bottom,window.innerHeight);
  const y=Math.max(top,Math.min(d.y,bottom));
  const i=d.rows.findIndex(row=>{const r=row.getBoundingClientRect();return y<r.top+r.height/2;});
  d.index=i<0?d.rows.length:i;d.valid=d.x>=rect.left-12&&d.x<=rect.right+12;
  const marker=d.valid&&d.index!==d.from?(d.rows[d.index]||d.rows.at(-1)):null;
  if(d.marker&&(d.marker!==marker||!d.valid))delete d.marker.dataset.drop;
  if(marker)marker.dataset.drop=i<0?'after':'before';
  d.marker=marker;
}
function dragLayerFrame(now) {
  const d=layerDrag;if(!d?.moving)return;
  const r=d.scroller.getBoundingClientRect(), top=Math.max(r.top,0), bottom=Math.min(r.bottom,window.innerHeight), zone=26;
  const direction=d.y<top+zone?-1:d.y>bottom-zone?1:0;
  if(direction&&d.valid){
    const dt=Math.min(32,now-(d.lastFrame||now-16)),edge=direction<0?top+zone:bottom-zone;
    d.scroller.scrollTop+=Math.round(direction*dt*Math.min(.7,Math.abs(d.y-edge)/55));markLayerDrop(d);
  }
  d.lastFrame=now;d.frame=requestAnimationFrame(dragLayerFrame);
}
function finishLayerDrag(keep) {
  const d=layerDrag;if(!d)return;
  layerDrag=null;cancelAnimationFrame(d.frame);
  d.row.classList.remove('dragging');if(d.marker)delete d.marker.dataset.drop;
  if(layerList.hasPointerCapture(d.pointer))layerList.releasePointerCapture(d.pointer);
  if(keep&&d.moving&&d.valid)moveLayer(d.row.dataset.row,d.index);
}
layerList.addEventListener('pointerdown',e=>{
  const handle=e.target.closest('.layer-grip');
  if(!handle||!e.isPrimary||e.button!==0||busy||layerDrag||layerList.children.length<2)return;
  const row=handle.closest('.layer-row'), allRows=[...layerList.children], from=allRows.indexOf(row);
  layerDrag={pointer:e.pointerId,row,rows:allRows.filter(n=>n!==row),from,index:from,x:e.clientX,y:e.clientY,startY:e.clientY,
    scroller:getComputedStyle(layerList).overflowY==='auto'?layerList:$('left-content')};
  e.preventDefault();handle.focus({preventScroll:true});layerList.setPointerCapture(e.pointerId);
});
layerList.addEventListener('pointermove',e=>{
  const d=layerDrag;if(d?.pointer!==e.pointerId)return;
  d.x=e.clientX;d.y=e.clientY;
  if(!d.moving&&Math.abs(d.y-d.startY)<4)return;
  if(!d.moving){d.moving=true;d.row.classList.add('dragging');d.frame=requestAnimationFrame(dragLayerFrame);}
  markLayerDrop(d);
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])layerList.addEventListener(type,e=>{
  if(layerDrag?.pointer===e.pointerId)finishLayerDrag(type==='pointerup');
});
function renderThumb(thumb,page) {
  const slide=populate(make('div','slide'),false,page,false);
  thumb.replaceChildren(slide);scaleThumb(thumb,slide);
}
function scaleThumb(thumb,slide){
  // Fit inside a stable slot so lazy previews cannot move the current row.
  const w=parseFloat(slide.style.width), h=parseFloat(slide.style.height);
  const scale=Math.min(thumb.clientWidth/w,thumb.clientHeight/h);
  const x=(thumb.clientWidth-w*scale)/2, y=(thumb.clientHeight-h*scale)/2;
  slide.style.transform=`translate(${x}px,${y}px) scale(${scale})`;
}
function refreshThumb() {
  const thumb=$('outline').querySelector('[aria-current] .thumb');
  if(thumb)renderThumb(thumb,visiblePage());
}
new ResizeObserver(()=>{
  for(const node of $('outline').querySelectorAll('.thumb>.slide'))scaleThumb(node.parentElement,node);
}).observe($('outline'));
const lazyThumbs=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries)if(isIntersecting){
    lazyThumbs.unobserve(target);
    const id=target.dataset.pageId;
    void pageSnapshot(id).then(page=>{
      if(target.isConnected&&id!==model.id)renderThumb(target,page);
    }).catch(()=>{});
  }
},{root:$('left-content')});
let outlineEdit, pageDrag, pageAnchor, pageClipboardEntry;
let outlineSelection=new Set();
const sectionKey=id=>panelKey(`section:${id}`);
function updateCatalog(next) {
  if(next.export_root!==catalog?.export_root){
    $('export-location').hidden=!next.export_root;
    if(next.export_root)exportLocation(t('导出根目录'),next.export_root);
  }
  $('sop-open').hidden=!next.sop_enabled;
  catalog=next;pageList=next.sections.flatMap(section=>section.pages);
}
async function changeOutline(body) {
  busy=true;refreshStatus();
  try {
    const next=await api('/api/outline',{method:'PATCH',headers:{'If-Match':`"${catalog.manifest_revision}"`},body:JSON.stringify(body)});
    updateCatalog(next);return next.affected;
  } finally {busy=false;refreshStatus();}
}
const pageClipboard='application/x-html-studio-page-v1';
function setPageClipboard(page, pageId){
  pageClipboardEntry={model:copy(page),page:pageId};
  toolDisabled('paste-page',false);
  clipboardFeedback(t('已复制整页，可粘贴为新页。'));
  return pageClipboardEntry;
}
function copyPage(){
  if(!model||busy||previewSource)return;
  return setPageClipboard(visiblePage(),model.id);
}
async function copyFocusedPage(pageId){
  if(!model||busy||previewSource)return;
  try{
    const page=await pageSnapshot(pageId);
    setPageClipboard(page,pageId);
    if(navigator.clipboard?.write&&typeof ClipboardItem==='function'){
      const data=new Blob([JSON.stringify(page)],{type:pageClipboard});
      await navigator.clipboard.write([new ClipboardItem({[pageClipboard]:data})]).catch(()=>{});
    }
  }catch(error){clipboardFeedback(t('无法复制整页。{0}',error.message));}
}
async function pastePage(payload=pageClipboardEntry?.model){
  if(!payload||!model||busy||previewSource){clipboardFeedback(t('无法粘贴整页：工作台正在加载或当前处于只读预览。'));return;}
  try{validate({...payload,id:model.id},model.id);}catch(error){clipboardFeedback(t('无法粘贴整页。{0}',error.message));return;}
  const section=catalog.sections.find(s=>s.pages.some(p=>p.id===model.id));
  if(!section){clipboardFeedback(t('无法粘贴整页：当前页面没有所属分节。'));return;}
  const title=`${payload.title||t('未命名页面')} · 副本`;
  try{
    const affected=await changeOutline({op:'add-page',section:section.id,title,after_page:model.id});
    const created=await openPage(affected,{selectDefault:false});
    if(!created)throw new Error(t('新页面创建后无法载入。'));
    const next={...copy(payload),id:affected,title};
    const savedPage=await api(endpoint(affected),{method:'PUT',headers:{'If-Match':`"${source.revision}"`},body:JSON.stringify(next)});
    source=savedPage;model=savedPage.model;draftCheckpoint=model;draftPending=false;cached=null;
    select(model.objects.length?[model.objects.find(o=>o.id==='hero-title')?.id||model.objects[0].id]:[],false);
    drawOutline();render();refreshStatus();
    clipboardFeedback(t('已粘贴整页：{0}。',title));
  }catch(error){clipboardFeedback(t('无法粘贴整页。{0}',error.message));}
}
action('copy-page',copyPage);
action('paste-page',()=>void pastePage());
function labelPageClipboard(){
  bindLabel($('copy-page'),'复制页');bindLabel($('paste-page'),'粘贴页');
}
labelPageClipboard();
const pageBandsForm=$('page-bands-form'), pageBandsDialog=$('page-bands-dialog');
const bandsPreview=$('page-bands-preview'), bandsSheet=$('page-bands-sheet'), bandsSlide=$('page-bands-slide');
const bandRegions=['header','footer'], bandHandle=$('band-position-handle');
let pageBandsSaving=false, bandsPreviewSize, bandsReturnFocus;
const bandField=(name,key)=>pageBandsForm.elements[`${name}-${key}`];
function readPageBands(preview=false){
  return Object.fromEntries(bandRegions.map(name=>{
    const size=bandField(name,'size').valueAsNumber, text=bandField(name,'text').value.trim();
    const band={text:preview?text.replace(/[\x00-\x1f\x7f]/g,' '):text,align:bandField(name,'align').value,
      size:preview&&!(Number.isInteger(size)&&size>=10&&size<=32)?16:size,color:bandField(name,'color').value};
    for(const key of ['x','y']){
      const field=bandField(name,key);
      if(field.value!==''&&field.validity.valid)band[key]=field.valueAsNumber;
    }
    return [name,band];
  }));
}
function refreshBandsPreview(){
  bandsSlide.querySelectorAll('.deck-header,.deck-footer').forEach(node=>node.remove());
  const bands=readPageBands(true), name=bandsSheet.dataset.activeBand;
  for(const region of bandRegions)bandField(region,'x').placeholder=String(bandDefaultX[bands[region].align]);
  bandsSlide.insertAdjacentHTML('beforeend',renderPageBands(bands));
  const band=bands[name];
  bandsSheet.style.setProperty('--band-x',`${band.x??bandDefaultX[band.align]}%`);
  bandsSheet.style.setProperty('--band-y',`${band.y??3}%`);
}
function fitBandsPreview(){
  if(!pageBandsDialog.open||!bandsPreviewSize)return;
  const {w,h}=bandsPreviewSize;
  const style=getComputedStyle(bandsPreview);
  const scale=Math.min((bandsPreview.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight))/w,
    (bandsPreview.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom))/h);
  bandsSheet.style.width=`${w*scale}px`;bandsSheet.style.height=`${h*scale}px`;
  bandsSlide.style.transform=`scale(${scale})`;
}
new ResizeObserver(fitBandsPreview).observe(bandsPreview);
function selectBand(name){
  bandsSheet.dataset.activeBand=name;
  bandHandle.setAttribute('aria-label',t(name==='header'?'移动页眉位置':'移动页脚位置'));
  bandsSheet.querySelectorAll('[data-axis="y"] span').forEach((tick,i)=>{tick.textContent=name==='header'?i*25:100-i*25;});
  refreshBandsPreview();
  for(const band of bandRegions)$('page-band-'+band).hidden=band!==name;
  for(const button of pageBandsForm.querySelectorAll('[data-band]'))button.setAttribute('aria-pressed',String(button.dataset.band===name));
  bandField(name,'text').focus({preventScroll:true});
}
function moveBandAnchor(name,x,y){
  for(const [key,value] of [['x',x],['y',y]]){
    const field=bandField(name,key);
    field.value=Math.max(Number(field.min),Math.min(Number(field.max),Math.round(value)));
  }
  refreshBandsPreview();
}
let bandDrag;
on('band-position-handle','pointerdown',e=>{
  if(e.button!==0||!e.isPrimary||pageBandsSaving)return;
  e.preventDefault();
  bandHandle.focus({preventScroll:true});
  const name=bandsSheet.dataset.activeBand, band=readPageBands(true)[name];
  bandDrag={id:e.pointerId,name,x:band.x??bandDefaultX[band.align],y:band.y??3,startX:e.clientX,startY:e.clientY,moved:false};
  bandHandle.setPointerCapture(e.pointerId);
});
on('band-position-handle','pointermove',e=>{
  if(bandDrag?.id!==e.pointerId)return;
  if(!bandDrag.moved&&Math.hypot(e.clientX-bandDrag.startX,e.clientY-bandDrag.startY)<2)return;
  bandDrag.moved=true;
  const {width,height}=bandsSheet.getBoundingClientRect(), {name,x,y,startX,startY}=bandDrag;
  moveBandAnchor(name,x+100*(e.clientX-startX)/width,y+(name==='header'?100:-100)*(e.clientY-startY)/height);
});
on('band-position-handle','lostpointercapture',()=>{bandDrag=null;});
on('band-position-handle','keydown',e=>{
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
  if(!delta)return;
  e.preventDefault();
  const name=bandsSheet.dataset.activeBand, band=readPageBands(true)[name];
  moveBandAnchor(name,(band.x??bandDefaultX[band.align])+delta[0],(band.y??3)+delta[1]*(name==='header'?-1:1));
});
function openPageBands(name='header',returnFocus=$('page-bands-open')){
  if(!model||busy||previewSource||catalog.sop_enabled||pageBandsDialog.open)return;
  for(const region of bandRegions){
    const band=catalog.pageBands?.[region]??{text:'',align:region==='header'?'left':'right',size:16,color:THEME.component};
    for(const [key,value] of Object.entries(band))bandField(region,key).value=value;
    for(const key of ['x','y'])bandField(region,key).value=band[key]??'';
  }
  $('page-bands-status').hidden=true;
  bandsReturnFocus=returnFocus;
  bandsPreviewSize=canvasSize();
  populate(bandsSlide,false,model,false);
  pageBandsDialog.showModal();
  fitBandsPreview();selectBand(name);
}
action('page-bands-open',()=>openPageBands());
action('page-bands-cancel',()=>{if(!pageBandsSaving)pageBandsDialog.close();});
on('page-bands-dialog','cancel',e=>{if(pageBandsSaving)e.preventDefault();});
on('page-bands-dialog','close',()=>{
  bandsSlide.replaceChildren();
  bandsReturnFocus?.focus({preventScroll:true});
});
on('page-bands-form','click',e=>{
  const button=e.target.closest('[data-band]');
  if(button&&!pageBandsSaving)selectBand(button.dataset.band);
});
on('page-bands-form','input',refreshBandsPreview);
pageBandsForm.addEventListener('invalid',e=>{
  const name=e.target.name?.split('-')[0];
  if(bandRegions.includes(name)&&$('page-band-'+name).hidden)selectBand(name);
},true);
on('page-bands-form','submit',async e=>{
  e.preventDefault();
  if(busy||pageBandsSaving)return;
  const pageBands=readPageBands();
  const controls=[...pageBandsForm.elements].filter(el=>el.matches('button,input,select'));
  pageBandsSaving=true;
  controls.forEach(el=>{el.disabled=true;});
  $('page-bands-status').hidden=true;
  try{
    await changeOutline({op:'page-bands',pageBands});
    pageBandsDialog.close();drawOutline(null);render();
    announce(t('已更新全稿页眉和页脚。'));
  }catch(error){
    const status=$('page-bands-status');status.textContent=error.message;status.hidden=false;
  }finally{pageBandsSaving=false;controls.forEach(el=>{el.disabled=false;});}
});
function outlineDialog(op,section,page) {
  if(busy)return;
  const remove=op==='remove-section'||op==='remove-page', field=$('outline-name');
  outlineEdit={op,section:section?.id,page:page?.id};
  $('outline-title').textContent=({
    'add-section':t('新增分节'),'rename-section':t('重命名分节'),'remove-section':t('移除「{0}」？', section?.title),'add-page':t('新增页面'),'remove-page':t('删除整页「{0}」？', page?.title),
  })[op];
  $('outline-name-field').hidden=remove;field.disabled=remove;field.value=op==='rename-section'?section.title:'';
  $('outline-details').textContent=page?t('将从演示中删除此页，源文件已写回的版本会备份。此操作不属于画布撤销。'):'';
  $('outline-status').textContent='';$('outline-submit').textContent=page?t('删除整页'):remove?t('移除'):t('确认');
  $('outline-dialog').showModal();
  if(remove)$('outline-cancel').focus();else field.select();
}
action('add-section',()=>outlineDialog('add-section'));
action('outline-cancel',()=>{if(!busy)$('outline-dialog').close();});
on('outline-dialog','cancel',e=>{if(busy)e.preventDefault();});
on('outline-form','submit',async e=>{
  e.preventDefault();if(busy)return;
  const {op,section,page}=outlineEdit, removing=op==='remove-section'||op==='remove-page';
  const deletingCurrent=op==='remove-page'&&page===model.id;
  if(deletingCurrent&&dirty()){$('outline-status').textContent=t('此页有未写回的草稿。请取消，先写回或撤销草稿，再确认删除。');return;}
  const neighbor=deletingCurrent?(adjacentPage(1)??adjacentPage(-1))?.id:null;
  const title=$('outline-name').value.trim();
  if(!removing&&!title){$('outline-status').textContent=t('名称不能为空。');$('outline-name').focus();return;}
  $('outline-submit').disabled=true;$('outline-cancel').disabled=true;$('outline-name').readOnly=true;
  try {
    const affected=await changeOutline({op,section,...(page&&{page}),...(!removing&&{title})});
    $('outline-dialog').close();
    if(op==='remove-section')try{localStorage.removeItem(sectionKey(section));}catch{}
    if(op==='remove-page'){
      drawOutline();
      if(deletingCurrent&&!await openPage(neighbor)){
        for(const id of ['workspace','top-actions','ribbon'])$(id).inert=true;
        banner(t('页面已删除，但无法载入相邻页。请刷新工作台。'));return;
      }
      const current=$('outline').querySelector(`[data-page="${model.id}"]`);
      if(current){current.closest('details').open=true;current.focus();}
      announce(t('已删除整页，源文件已备份。'));return;
    }
    if(op==='add-page'){
      const disclosure=$('outline').querySelector(`[data-section="${section}"] details`);if(disclosure)disclosure.open=true;
      try{localStorage.removeItem(sectionKey(section));}catch{}
      await openPage(affected);
      $('outline').querySelector(`[data-page="${affected}"]`)?.focus();
    }else{
      drawOutline();
      const focus=removing?$('add-section'):$('outline').querySelector(`[data-section="${affected}"] summary`);
      focus?.focus();
    }
  }catch(e){$('outline-status').textContent=e.message;}
  finally{$('outline-submit').disabled=false;$('outline-cancel').disabled=false;$('outline-name').readOnly=false;}
});
function clearPageDrag() {
  if(!pageDrag)return;
  for(const row of pageDrag.rows)delete row.dataset.dragging;
  if(pageDrag.marker)delete pageDrag.marker.dataset.drop;
  pageDrag=null;
}
function setOutlineSelection(ids=[],anchor) {
  outlineSelection=new Set(ids);pageAnchor=anchor;
  for(const button of $('outline').querySelectorAll('[data-page]')){
    const selected=outlineSelection.has(button.dataset.page);
    button.setAttribute('aria-pressed',String(selected));
    button.draggable=selected;
  }
}
function outlineMoveIds(id) {
  if(!outlineSelection.has(id))return [id];
  const selected=pageList.filter(page=>outlineSelection.has(page.id)).map(page=>page.id);
  const start=pageList.findIndex(page=>page.id===selected[0]);
  return selected.length&&selected.every((page,i)=>pageList[start+i]?.id===page)?selected:[id];
}
function pageDropTarget(element,section,target,position) {
  const valid=()=>!busy&&pageDrag&&!pageDrag.ids.includes(target)&&
    (target!==null||pageDrag.ids.length>1||pageDrag.section!==section);
  element.ondragover=e=>{
    if(!valid())return;
    e.preventDefault();e.dataTransfer.dropEffect='move';
    if(pageDrag.marker&&pageDrag.marker!==element)delete pageDrag.marker.dataset.drop;
    pageDrag.marker=element;element.dataset.drop=position(e);
  };
  element.ondragleave=e=>{if(!element.contains(e.relatedTarget))delete element.dataset.drop;};
  element.ondrop=e=>{
    if(!valid())return;
    e.preventDefault();const drag=pageDrag;clearPageDrag();
    void reorderPages(drag.section,drag.page,section,target,position(e)!=='before',drag.ids);
  };
}
async function reorderPages(section,page,targetSection,target,after,ids=[page]) {
  if(busy||ids.includes(target))return;
  try {
    const operation=ids.length===1?{op:'move-page',section,page}:{op:'move-pages',first:ids[0],last:ids.at(-1)};
    await changeOutline({...operation,target_section:targetSection,target,after});
    const destination=catalog.sections.find(s=>s.id===targetSection);
    const current=ids.includes(model.id)&&destination.pages.find(p=>p.id===model.id);
    if(current&&current.file!==source.file){
      const {file}=current;
      if(source.absolute_file?.endsWith(source.file))source.absolute_file=source.absolute_file.slice(0,-source.file.length)+file;
      source.file=file;source.context=destination.context;
      $('file-path').textContent=source.absolute_file??file;
      renderConflict();
    }
    drawOutline();
    const handle=$('outline').querySelector(`[data-page-grip="${page}"]`);
    if(handle){
      handle.closest('details').open=true;
      handle.focus({preventScroll:true});
      handle.closest('.page-row').scrollIntoView({block:'nearest',inline:'nearest'});
    }
    announce(ids.length===1?t('页面已移到「{0}」，第 {1} 页。', destination.title, pageList.findIndex(p=>p.id===page)+1)
      :t('已将 {0} 页移到「{1}」。',ids.length,destination.title));
  }catch(e){banner(e.message);}
}
function pageListItem(section,p,n) {
  const row=make('div','page-row'), b=make('button','page-select'), grip=make('button','page-grip','⠿');
  b.type=grip.type='button';b.dataset.page=p.id;grip.dataset.pageGrip=p.id;
  const thumb=make('span','thumb');thumb.setAttribute('aria-hidden','true');
  b.title=`${n} · ${p.title}`;
  thumb.dataset.pageId=p.id;b.append(thumb,make('span','page-label',b.title));
  if(p.id===model.id){b.setAttribute('aria-current','page');$('page-badge').textContent=n;}
  else lazyThumbs.observe(thumb);
  b.draggable=outlineSelection.has(p.id);
  b.setAttribute('aria-pressed',String(b.draggable));
  const extendRange=()=>{
    const anchor=pageList.findIndex(page=>page.id===pageAnchor);
    const end=pageList.findIndex(page=>page.id===p.id);
    const start=anchor<0?pageList.findIndex(page=>page.id===model.id):anchor;
    if(start<0||end<0)return;
    setOutlineSelection(pageList.slice(Math.min(start,end),Math.max(start,end)+1).map(page=>page.id),pageList[start].id);
  };
  b.onclick=e=>{
    if(busy)return;
    if(e.shiftKey){extendRange();return;}
    setOutlineSelection([],p.id);
    if(p.id!==model.id)void openPage(p.id);
  };
  b.onkeydown=e=>{
    if(e.defaultPrevented||busy)return;
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='c'){
      e.preventDefault();
      if(p.id===model?.id)copyPage();else void copyFocusedPage(p.id);
      return;
    }
    if(e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&['Enter',' '].includes(e.key)){
      e.preventDefault();if(!e.repeat)extendRange();
    }
  };
  row.onkeydown=e=>{
    if(e.key==='Escape'&&outlineSelection.size){e.preventDefault();setOutlineSelection();}
  };
  grip.title=t('拖动排序或移到其他分节');grip.draggable=pageList.length>1||catalog.sections.length>1;
  grip.disabled=!grip.draggable;grip.setAttribute('aria-label',t('移动页面：{0}', p.title));
  grip.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
  grip.onkeydown=e=>{
    const dir=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
    if(!dir||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const ids=outlineMoveIds(p.id), edge=dir<0?ids[0]:ids.at(-1);
    const neighbor=pageList[pageList.findIndex(page=>page.id===edge)+dir];
    if(!neighbor)return;
    const destination=catalog.sections.find(s=>s.pages.some(page=>page.id===neighbor.id));
    e.preventDefault();if(!outlineSelection.has(p.id))setOutlineSelection([],p.id);
    void reorderPages(section.id,p.id,destination.id,neighbor.id,dir>0,ids);
  };
  b.ondragstart=grip.ondragstart=e=>{
    if(busy){e.preventDefault();return;}
    const ids=outlineMoveIds(p.id), moved=new Set(ids);
    if(!outlineSelection.has(p.id))setOutlineSelection([],p.id);
    clearPageDrag();
    const rows=[...$('outline').querySelectorAll('[data-page]')].filter(button=>moved.has(button.dataset.page))
      .map(button=>button.closest('.page-row'));
    for(const entry of rows)entry.dataset.dragging='';
    pageDrag={section:section.id,page:p.id,ids,rows};
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-html-studio-page',p.id);
  };
  b.ondragend=grip.ondragend=clearPageDrag;
  pageDropTarget(row,section.id,p.id,e=>{
    const {top,height}=row.getBoundingClientRect();
    return e.clientY>=top+height/2?'after':'before';
  });
  const remove=make('button','page-remove','×');remove.type='button';
  remove.disabled=pageList.length===1;remove.title=remove.disabled?t('不能删除最后一页'):t('删除整页');
  remove.setAttribute('aria-label',t('删除整页：{0}', p.title));remove.setAttribute('aria-haspopup','dialog');
  remove.onclick=()=>outlineDialog('remove-page',section,p);
  row.append(b,grip,remove);return row;
}
function drawOutline(focused=document.activeElement?.dataset.page) {
  let i=0; const out=$('outline');
  const expanded=new Map([...out.querySelectorAll('[data-section]')].map(row=>[row.dataset.section,row.querySelector('details').open]));
  for(const id of outlineSelection)if(!pageList.some(page=>page.id===id))outlineSelection.delete(id);
  lazyThumbs.disconnect();out.replaceChildren();
  for(const section of catalog.sections) {
    const row=make('div','page-section'), detail=make('details'), summary=make('summary','section-tag');
    row.dataset.section=section.id;
    summary.title=section.title;summary.append(make('span','section-label',section.title));
    detail.open=expanded.get(section.id)??true;
    if(!expanded.has(section.id))try{detail.open=localStorage.getItem(sectionKey(section.id))!=='closed';}catch{}
    const remember=open=>{if(detail.isConnected)try{localStorage.setItem(sectionKey(section.id),open?'open':'closed');}catch{}};
    summary.addEventListener('click',()=>remember(!detail.open));
    detail.addEventListener('toggle',()=>remember(detail.open));
    pageDropTarget(summary,section.id,null,()=> 'section');
    detail.append(summary,...section.pages.map(p=>pageListItem(section,p,String(++i).padStart(2,'0'))));
    const controls=make('div','section-actions');
    for(const [op,label,icon] of [['add-page',t('新增页面'),'＋'],['rename-section',t('重命名分节'),'✎'],['remove-section',t('移除分节'),'−']]){
      const b=make('button','section-action',icon);b.type='button';b.title=t(label);b.setAttribute('aria-label',t('{0}：{1}',t(label),section.title));
      if(op==='remove-section'&&section.pages.length){b.disabled=true;b.title=t('只能移除空分节');}
      b.onclick=()=>outlineDialog(op,section);controls.append(b);
    }
    row.append(detail,controls);out.append(row);
  }
  $('page-count').textContent=String(i).padStart(2,'0');refreshThumb();
  if(focused)out.querySelector(`[data-page="${focused}"]`)?.focus({preventScroll:true});
}
function revealCurrentPage(focus=false) {
  const panel=$('left-content'), outline=$('outline');
  if(panel.hidden||!$('page-group').open)return;
  const current=outline.querySelector('[aria-current=page]');
  if(!current)return;
  current.closest('details').open=true;
  if(focus)current.focus({preventScroll:true});
  const row=current.closest('.page-row');
  // The thumbnail list itself also scrolls on narrow screens. Never scroll the document.
  for(const container of [outline,panel]){
    if(container.scrollHeight<=container.clientHeight)continue;
    const {top,bottom}=row.getBoundingClientRect();
    const start=container.getBoundingClientRect().top+container.clientTop, end=start+container.clientHeight;
    if(top<start&&bottom<end)container.scrollTop+=top-start;
    else if(bottom>end&&top>start)container.scrollTop+=bottom-end;
  }
}
function inspector(skip) {
  const items=selectedItems(), o=active(), first=items[0], arrow=o?.type==='arrow', multiple=items.length>1;
  const allArrows=items.length>0&&items.every(item=>item.type==='arrow');
  const allBoxes=items.length>0&&items.every(item=>item.type!=='arrow');
  const whole=multiple&&sameGroup(), includesImage=items.some(item=>item.image);
  const focused=document.activeElement;
  $('object-fields').hidden=!allBoxes;$('page-fields').hidden=!!items.length;$('arrow-fields').hidden=!allArrows;
  $('selection-fields').hidden=!multiple;$('object-geometry').hidden=multiple;$('object-text').hidden=multiple;$('object-href-row').hidden=multiple||o?.type!=='text';
  $('page-settings').hidden=Boolean(items.length)||previewSource||Boolean(catalog.sop_enabled);
  $('picture-properties').hidden=previewSource||!o?.image;
  $('picture-size-mode').value=o?.imageFit??'proportional';
  objectRatio.closest('label').hidden=Boolean(o?.image);
  $('picture-mask').value=o?.imageEffects?.mask??'';
  $('picture-reset').disabled=!o?.imageEffects;
  for(const [key,{initial}] of Object.entries(imageAdjustments))showImageAdjustment(key,o?.imageEffects?.[key]??initial);
  $('text-properties').hidden=multiple&&includesImage;
  $('text-typography').hidden=includesImage;
  $('object-color-field').hidden=includesImage;
  $('object-text-title').textContent=multiple?t('文字样式'):o?.image?t('图片替代文本'):t('文本');
  $('object-text').setAttribute('aria-label',o?.image?t('图片替代文本'):t('对象文本'));
  $('radius-row').hidden=items.some(item=>item.type==='ellipse'||item.type==='shape');
  for(const k of ends)$(`${k}-fields`).hidden=multiple;
  if(multiple){
    const bounds=selectionBounds(model.objects,selection);
    for(const key of ['x','y','w','h']){
      const field=$(`selection-${key}`);field.value=bounds[key];
      field.disabled=(key==='w'||key==='h')&&!bounds[key];
    }
  }
  $('animation-title').textContent=items.length?t('点击动画'):t('页面切换');
  $('page-animation-fields').hidden=!!items.length;
  $('object-animation-fields').hidden=!items.length;
  $('page-effect').value=model.transition??'';
  const cues=(model.clickReveal??[]).map(revealStep);
  const order=cues.findIndex(c=>c.ids.length===items.length&&c.ids.every(id=>selection.has(id)));
  $('object-effect').disabled=!items.length;
  $('object-effect').value=order>=0?cues[order].effect:cues.some(c=>c.ids.some(id=>selection.has(id)))?'mixed':'';
  $('reveal-order').hidden=order<0;
  $('reveal-order').textContent=order>=0?`${order+1} / ${cues.length}`:'';
  $('object-name').textContent=multiple?(whole?t('组合'):t('多选')):o?.image?t('图片'):o?.type==='shape'?t(shapePresets[o.shape][0]):o?{text:t('文本对象'),rect:t('矩形'),ellipse:t('圆形'),arrow:t('箭头')}[o.type]:t('页面');
  $('object-type').textContent=multiple?'▧':o?symbols[o.type]:'▤';
  const objectId=$('object-id');
  objectId.title=objectId.textContent=multiple?t('{0} 个对象', items.length):o?.id||model.id;
  if(skip!==$('swatch-background')) $('swatch-background').value=model.background;
  const hasBackground=Boolean(model.backgroundImage);
  $('choose-background').textContent=hasBackground?t('替换图片'):t('选择图片');
  $('remove-background').hidden=$('background-fit-field').hidden=!hasBackground;
  $('background-fit').value=model.backgroundFit??'cover';
  if(skip!==$('notes')) $('notes').value=visiblePage().notes;
  let hasMixed=false;
  if(first){
    const {w:width,h:height}=canvasSize();
    for(const input of props) {
      const hidden=input.closest('[hidden]');
      if(hidden&&hidden!==$('properties')&&$('properties').contains(hidden))continue;
      const k=input.dataset.prop, value=item=>k==='connectorStyle'?connectorStyle(item):item[k]??(k==='href'?'':borderDefaults[k]);
      const sameValue=items.every(item=>value(item)===value(first));
      hasMixed||=!sameValue;
      input.toggleAttribute('data-mixed',!sameValue);
      if(input.tagName==='SELECT'){
        const mixed=input.querySelector('option[data-mixed]');
        if(!sameValue&&!mixed){const option=make('option','',t('混合'));option.value='';option.disabled=true;option.dataset.mixed='';input.prepend(option);}
        else if(sameValue)mixed?.remove();
        else if(mixed)mixed.textContent=t('混合');
      }
      if(k==='href'&&input!==skip)input.setCustomValidity('');
      if(input!==skip)input.value=!sameValue&&input.type!=='color'?'':k==='fill'&&first.fill==='transparent'?THEME.card:value(first);
      if(k==='x')input.max=width-first.w;
      if(k==='y')input.max=height-first.h;
      if(k==='w')input.max=width-first.x;
      if(k==='h')input.max=height-first.y;
    }
    $('transparent').checked=items.every(item=>item.fill==='transparent');
    $('transparent').indeterminate=allBoxes&&!$('transparent').checked&&items.some(item=>item.fill==='transparent');
    hasMixed||=$('transparent').indeterminate;
    if(arrow)endFields(o);
    if(allBoxes&&!includesImage)for(const b of toggles){
      const k=b.dataset.toggle,mixed=items.some(item=>item[k]!==first[k]);
      b.setAttribute('aria-pressed',mixed?'mixed':String(first[k]));hasMixed||=mixed;
    }
  }
  syncTextRangeControls();
  $('mixed-style').hidden=!hasMixed;
  updateAlignmentControls();
  if($('properties').contains(focused)&&focused.closest('[hidden]'))$('toggle-right').focus({preventScroll:true});
  for(const [id,command] of toolbarObjectCommands)toolDisabled(id,!command.available());
  toolDisabled('paint',!o||arrow);
  toolDisabled('apply-paint',!allBoxes||!brush);
  canvasHint();
  $('paint').toggleAttribute('data-ready',!!brush);
  toolDisabled('undo',!history.length);toolDisabled('redo',!future.length);
  refreshStatus();
}
const objectText=$('object-text');
let textRangeOwner, textColorScope;
function textRangeSelection() {
  const object=active(), {value,selectionStart,selectionEnd}=objectText;
  if(inline&&object?.id===inline.id&&object.type==='text'&&!previewSource){
    const {start,end}=richTextSelection(inline.view);
    return start===end?null:{object,start,end};
  }
  if(previewSource||object?.type!=='text'||object.text.replace(/\r\n?/g,'\n')!==value||selectionStart===selectionEnd)return null;
  // A textarea normalizes CRLF to LF. Map its selection back to the source string.
  const offsets=[0];
  for(let index=0;index<object.text.length;){
    index+=object.text.startsWith('\r\n',index)?2:1;
    offsets.push(index);
  }
  return {object,start:offsets[selectionStart],end:offsets[selectionEnd]};
}
function syncTextRangeControls() {
  const object=active(), owner=object?.type==='text'?object.id:null;
  if(owner!==textRangeOwner){
    textRangeOwner=owner;
    objectText.setSelectionRange(0,0);
  }
  const range=textRangeSelection(), editable=!!owner&&!previewSource;
  $('text-color-range').hidden=!owner;
  $('text-list-actions').hidden=!editable;
  // Scope follows the selected paragraphs (or the caret in the canvas).
  if(editable){
    const {start,end}=listTextRange(object,range);
    const {lines,first,last}=textListScope(object,start,end);
    const selectedModes=lines.slice(first,last+1).filter(line=>line.mode!=='soft').map(line=>line.mode);
    for(const [id,mode] of [['bullet','bullet'],['number','number'],['plain','']])
      $(`text-list-${id}`).setAttribute('aria-pressed',String(selectedModes.every(value=>value===mode)));
  }
  $('text-color-hint').textContent=range?t('作用范围：选中的文字'):t('作用范围：整个文本框（选中文字可单独设置）');
  let bold='false';
  if(editable){
    const start=range?.start??0,end=range?.end??object.text.length;
    let offset=0;
    const segments=textStyleSegments(object).filter(({text})=>{
      const included=offset<end&&offset+text.length>start;
      offset+=text.length;return included;
    });
    const weights=new Set(segments.map(mark=>mark.bold??object.bold));
    bold=weights.size>1?'mixed':String(weights.has(true)||(!weights.size&&object.bold));
    const colors=new Set(segments.map(mark=>(mark.color??object.color).toLowerCase()));
    const scope=JSON.stringify([owner,start,end,object.color,...colors]);
    if(scope!==textColorScope){
      textColorScope=scope;
      $('text-range-color').value=colors.size===1?[...colors][0]:object.color;
    }
    $('text-range-color').toggleAttribute('data-mixed-color',colors.size>1);
  }else textColorScope=null;
  $('toggle-range-bold').disabled=!editable;
  $('toggle-range-bold').setAttribute('aria-pressed',bold);
  if(editable)$('object-fields').querySelector('[data-toggle="bold"]').setAttribute('aria-pressed',bold);
  $('text-range-color').disabled=!editable;
  $('apply-text-color').disabled=!editable;
  $('clear-text-color').disabled=!editable||!object.textColors?.some(({start,end})=>!range||start<range.end&&end>range.start);
}
function listTextRange(object,range=textRangeSelection()){
  if(inline?.id===object.id)return richTextSelection(inline.view);
  return range??{start:0,end:object.text.length+1};
}
for(const [id,mode] of [['bullet','bullet'],['number','number'],['plain','']]){
  action(`text-list-${id}`,()=>{
    const object=active();
    if(object?.type!=='text'||previewSource||busy||pointer)return;
    const {start,end}=listTextRange(object), next=setTextList(object,start,end,mode);
    const editing=inline?.id===object.id;
    if(editing)syncRichText(inline.view,next);
    commit({...model,objects:model.objects.map(item=>item===object?next:item)},'',null,!editing);
    if(editing)inline.view.focus();
  });
}
for(const event of ['select','selectionchange','pointerup','keyup','blur'])on('object-text',event,syncTextRangeControls);
on('object-text','keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='b'&&active()?.type==='text'){
    e.preventDefault();toggleTextBold(true);
  }
});
function applyTextStyle(key,value,{restore=false,input=null,refocus=false}={}) {
  const object=active();
  if(object?.type!=='text'||previewSource||busy||pointer)return;
  const range=textRangeSelection(), color=key==='color', field=color?'textColors':'textWeights';
  let next;
  if(range){
    const {start,end}=range;
    next=color?setTextColor(object,start,end,restore?null:value):setTextBold(object,start,end,value);
  }else{
    next=restore?{...object}:{...object,[key]:value};
    delete next[field];
  }
  if(inline?.id===object.id){
    const {view}=inline;
    syncRichText(view,next);
    view.dom.style.color=next.color;
    view.dom.style.fontWeight=next.bold?'700':'400';
    commit({...model,objects:model.objects.map(item=>item===object?next:item)},'',null,false);
    if(refocus)view.focus();
  }else{
    commit({...model,objects:model.objects.map(item=>item===object?next:item)},input?`${object.id}:${key}`:'',input??objectText);
    if(refocus&&range)objectText.focus({preventScroll:true});
  }
  if(!input)announce(t('{0}：{1}', t(range?'选中文字':'整个文本框'),t(color?(restore?'已恢复默认颜色。':'已应用颜色。'):(value?'已加粗。':'已取消加粗。'))));
}
function toggleTextBold(refocus=false) {
  const object=active(), range=textRangeSelection();
  if(object?.type!=='text')return;
  const bold=range?textRangeIsBold(object,range.start,range.end):
    object.text.length?textRangeIsBold(object,0,object.text.length):object.bold;
  applyTextStyle('bold',!bold,{refocus});
}
action('apply-text-color',()=>applyTextStyle('color',$('text-range-color').value,{refocus:true}));
action('clear-text-color',()=>applyTextStyle('color',null,{restore:true,refocus:true}));
action('toggle-range-bold',()=>toggleTextBold(true));
function endFields(o) {
  const options=model.objects.filter(n=>n.type!=='arrow');
  for(const k of ends) {
    const field=$(`${k}-target`), free=make('option','',t('自由端点'));free.value='';
    const nodes=options.map(n=>{const option=make('option','',`${(n.text.split('\n')[0]||n.id).slice(0,24)} · ${n.id.slice(0,16)}`);option.value=n.id;return option;});
    field.replaceChildren(free,...nodes);
    const end=o[k], p=endpointPoint(end,model.objects);
    field.value=end.target||'';$(`${k}-side-row`).hidden=!end.target;$(`${k}-coords`).hidden=!!end.target;
    $(`${k}-x`).max=canvasSize().w;$(`${k}-y`).max=canvasSize().h;
    $(`${k}-side`).value=end.side||(k==='from'?'right':'left');$(`${k}-x`).value=p.x;$(`${k}-y`).value=p.y;
  }
}
function canvasHint() {
  $('slide').classList.toggle('sampling',!!sampling);
}
function render(skip) {closeCanvasMenu();canvas();resizeScene();renderFormat();layers();inspector(skip);refreshThumb();annotations.update();}
function labelCanvas(){$('slide').setAttribute('aria-label',t(previewSource?'最新源文件预览':'编辑画布'));}
function renderPageVersion() {
  const page=visiblePage();
  $('page-title').textContent=page.title;
  backgroundStatus('');
  $('file-path').textContent=source.absolute_file??source.file;
  $('edit-tools').inert=previewSource;
  if(previewSource&&shapesOpen())shapeGallery.hidePopover();
  $('workspace').toggleAttribute('data-source-preview',previewSource);
  $('layer-group').hidden=previewSource;
  $('page-format').disabled=previewSource;
  $('page-orientation').disabled=previewSource;
  $('notes').readOnly=previewSource;
  labelCanvas();
  renderConflict();
  render();
}
const formatSelect=$('page-format'), orientationSelect=$('page-orientation');
for(const [label,items,paper] of pageFormats){
  const options=make('optgroup');bindLabel(options,label,'label');
  for(const [id,name,w,h] of items){
    const option=make('option','',paper?`${name} · ${w} × ${h}${paper==='mm'?' mm':' in'}`:name);
    if(!paper)bindLabel(option,name);
    option.value=id;options.append(option);
  }
  formatSelect.append(options);
}
function renderFormat(){
  const {id,landscape,paper,width,height,label}=canvasSize();
  formatSelect.value=id;orientationSelect.hidden=!paper;orientationSelect.value=landscape?'landscape':'portrait';
  formatSelect.title=`${t(label)} · ${width} × ${height} ${paper??'px'}`;
}
function updateFormat(format){
  if(!model||busy||pointer){if(model)renderFormat();return;}
  const previous=canvasSize(), size=pageSize(format);
  if(!size||size===previous){renderFormat();return;}
  const ids=new Set(model.objects.map(o=>o.id)), bounds=selectionBounds(model.objects,ids);
  const objects=fitToPage(model.objects,ids,size,{frame:bounds&&{x:0,y:0,w:bounds.x+bounds.w,h:bounds.y+bounds.h}});
  const next={...model,objects};
  if(format===defaultFormat)delete next.format;else next.format=format;
  commit(next);
  announce(t('页面规格已更新：{0}。', formatSelect.title));
}
on('page-format','change',()=>{
  const format=formatSelect.value;
  updateFormat(pageSize(format)?.paper&&canvasSize().landscape?`${format}-landscape`:format);
});
on('page-orientation','change',()=>updateFormat(`${canvasSize().id}${orientationSelect.value==='landscape'?'-landscape':''}`));
function select(ids=[],draw=true){
  const next=selectGroups(model,ids);
  if(next.size!==selection.size||[...next].some(id=>!selection.has(id))){group='';sampling=null;selection=next;}
  if(draw){
    const slide=$('slide');
    drawSelection(slide);layers();inspector();annotations.update(true);
  }
}
function selectObject(id,toggle=false,draw=true){
  if(busy||pointer)return;
  if(!toggle){select([id],draw);return;}
  const next=new Set(selection), unit=selectGroups(model,[id]);
  for(const member of unit){if(selection.has(id))next.delete(member);else next.add(member);}
  select(next,draw);
}
function transform(change,key){
  if(busy||pointer||!selection.size)return;
  commit({...model,objects:transformSelection(model.objects,selection,change,undefined,canvasSize())},key?`${multiKey()}:${key}`:'');
}
function commit(next,key='',skip=null,draw=true) {
  if(busy||previewSource||same(next,model))return;
  validate(next,model.id);
  const now=performance.now();
  if(!key||key!==group||now-time>750){history.push(model);if(history.length>50)history.shift();}
  group=key; time=now; future=[]; model=next;
  draftChanged(); if(draw) render(skip); else { inspector(skip); }
}
on('page-effect','change',e=>{
  if(busy||pointer){inspector();return;}
  const next={...model};
  if(e.target.value)next.transition=e.target.value;else delete next.transition;
  commit(next);
});
on('object-effect','change',e=>{
  if(busy||pointer||!selection.size){inspector();return;}
  commit(setReveal(model,selection,e.target.value));
});
for(const key of ['x','y','w','h'])on(`selection-${key}`,'change',e=>{
  const bounds=selectionBounds(model.objects,selection),value=e.target.valueAsNumber;
  if(selection.size<2||!Number.isFinite(value)){inspector();return;}
  if(key==='x'||key==='y')transform({[key==='x'?'dx':'dy']:value-bounds[key]});
  else if(bounds[key])transform(selectionAxisScale(bounds,key,value));
  inspector();
});
on('selection-lock-ratio','change',()=>{
  group='';
  if(model&&!previewSource&&!pointer)drawSelection($('slide'));
});
on('object-lock-ratio','change',()=>{
  group='';pictureKeyResize=null;
  if(model&&!previewSource&&!pointer)drawSelection($('slide'));
});
function normalized(o) {
  const {w:width,h:height}=canvasSize();
  if(o.type==='arrow'){o.strokeWidth=clamp(o.strokeWidth,1,styleLimits.strokeWidth);return o;}
  o.radius=clamp(o.radius,0,styleLimits.radius);
  if(o.borderWidth!==undefined)o.borderWidth=clamp(o.borderWidth,0,styleLimits.borderWidth);
  o.w=clamp(o.w,24,width);o.h=clamp(o.h,24,height);
  o.x=clamp(o.x,0,width-o.w);o.y=clamp(o.y,0,height-o.h);
  o.size=clamp(o.size,10,160);o.inset=clamp(o.inset,0,80); return o;
}
function update(changes,key='',skip=null,draw=true) {
  if(!selection.size||busy||pointer)return;
  const objects=model.objects.map(o=>{
    if(!selection.has(o.id))return o;
    const next={...(Object.hasOwn(changes,'text')?replaceObjectText(o,changes.text):o),...changes};
    if(Object.hasOwn(changes,'connectorStyle')){
      delete next.connectorStyle;delete next.elbow;delete next.lineOnly;delete next.doubleHead;
      Object.assign(next,connectorFields(changes.connectorStyle,o.elbow));
    }
    if(next.image&&!next.text.trim())return o;
    if(next.href&&!next.text.trim())next.href='';
    if(changes.borderColor!==undefined&&!o.borderWidth)next.borderWidth=1;
    return normalized(next);
  });
  commit({...model,objects},key?`${multiKey()}:${key}`:'',skip,draw);
}
function turnEditorPage(offset) {
  if(busy||pointer||layerDrag||pageDrag)return;
  const page=adjacentPage(offset);
  if(page)void openPage(page.id,{selectDefault:false});
}
action('edit-prev-page',()=>turnEditorPage(-1));
action('edit-next-page',()=>turnEditorPage(1));
const draftKey=id=>`html-studio:v1:${catalog.workspace_key}:${id}`;
function tabDraftKey(key){
  const alias=sessionStorage.getItem(key);
  return alias?.startsWith(key+':')?alias:key;
}
function hasStoredDrafts(){
  try {
    const keys=new Set(Object.keys(localStorage));
    return pageList.some(p=>keys.has(tabDraftKey(draftKey(p.id))));
  }catch{return false;}
}
window.addEventListener('storage',e=>{
  if(model&&(!e.key||e.key.startsWith('html-studio:v1:'+catalog.workspace_key+':')))refreshStatus();
});
async function openPage(id,{discardDraft=false,selectDefault=true,loaded}={}) {
  if(busy)return;
  if(model&&!discardDraft&&draftPending){
    if(preferences.autosave)persist();
    if(draftPending&&!window.confirm(t('当前页有未保存的修改。离开后这些修改会丢失，仍要继续吗？')))return false;
  }
  closeCanvasMenu();
  busy=true;refreshStatus();
  try {
    const result=loaded??await api(endpoint(id));
    const key=draftKey(id);
    let draft=null;
    if(discardDraft){
      // Do not clear the draft before the latest source is available, or erase another tab's bytes.
      const stored=localStorage.getItem(storageKey);
      if(stored!==null&&stored!==cached){
        sessionStorage.setItem(key,key+':'+crypto.randomUUID());
      }else if(stored!==null){
        localStorage.removeItem(storageKey);
      }
    }
    cancelDraftTimer();draftPending=false;
    baseKey=key;storageKey=key;cached=null;storageOK=true;
    try {
      storageKey=tabDraftKey(key);
      cached=localStorage.getItem(storageKey);
      if(cached){draft=JSON.parse(cached);validate(draft.model,id);}
    } catch {draft=null;storageOK=false;}
    // Initial load restores the outline preference; only navigation reveals a page.
    const changingPage=Boolean(model)&&model.id!==id;
    const followFocus=changingPage&&document.activeElement?.dataset.page===model.id;
    if(changingPage)setOutlineSelection([],id);
    source=result; draftBase=draft?.base||result.revision; model=draft?.model||result.model; draftCheckpoint=model; forked=storageKey!==key;
    draftBaseTime=draft?.base_modified_at??(draftBase===result.revision?result.modified_at:undefined);
    stale=!!draft&&draft.base!==source.revision&&dirty(); history=[];future=[];group='';sampling=null;
    previewSource=stale; diskRevisionKnown=true;
    select(!previewSource&&selectDefault&&model.objects.length?[model.objects.find(o=>o.id==='hero-title')?.id||model.objects[0].id]:[],false);
    banner();
    $('stage').scrollTo(0,0);drawOutline(followFocus?null:undefined);renderPageVersion();
    for(const id of ['workspace','top-actions','ribbon']) $(id).inert=false;
    if(changingPage)revealCurrentPage(followFocus);
    return true;
  } catch(e) {
    if(discardDraft)$('discard-status').textContent=t('未能载入最新源文件，草稿仍保留。{0}', e.message);
    else banner(e.message);
    return false;
  }
  finally {busy=false;if(model)refreshStatus();}
}
function timeTravel(from,to) {if(!from.length||busy||pointer)return;to.push(model);model=from.pop();group='';sampling=null;select(model.objects.filter(o=>selection.has(o.id)).map(o=>o.id),false);draftChanged();render();}
const connectorStyles=[['line','直线'],['elbow','折线'],['line-arrow','直线单箭头'],['elbow-arrow','折线单箭头'],['line-double','直线双箭头'],['elbow-double','折线双箭头']];
const connectorStyle=o=>`${o.elbow?'elbow':'line'}${o.lineOnly?'':o.doubleHead?'-double':'-arrow'}`;
const connectorFields=(style,elbow=50)=>({...(style.startsWith('elbow')?{elbow}:{}),
  ...(style.endsWith('-double')?{doubleHead:true}:style.endsWith('-arrow')?{}:{lineOnly:true})});
for(const id of ['insert-line-style','connector-style'])for(const [value,label] of connectorStyles){
  const option=make('option');bindLabel(option,label);option.value=value;$(id).append(option);
}
$('insert-line-style').value='line-arrow';
on('insert-line-style','change',e=>$('add-arrow').querySelector('use').setAttribute('href',e.target.value.startsWith('elbow')?'#icon-elbow':'#icon-arrow'));
function insert(type,shape) {
  if(!model||busy||pointer||previewSource)return;
  if(model.objects.length>=pageObjectLimit){banner(objectLimitMessage());return;}
  const next=copy(model), id=`${type}-${crypto.randomUUID()}`;
  const {w:width,h:height}=canvasSize(), w=type==='text'?300:150,h=type==='text'?72:110;
  const center={x:Math.round(width/2),y:Math.round(height/2)};
  next.objects.push(type==='arrow'?{id,type,stroke:THEME.accent,strokeWidth:3,...connectorFields($('insert-line-style').value),from:{x:center.x-120,y:center.y-30},to:{x:center.x+120,y:center.y+30}}:
    {...defaults,id,type,x:center.x-Math.round(w/2),y:center.y-Math.round(h/2),w,h,text:type==='text'?'输入文字':'',fill:type==='text'?'transparent':type==='shape'?THEME.accent:THEME.band,
      ...(shape?{shape,align:'center',inset:8,color:THEME.paper}:{})});
  select([id],false);
  commit(next);
}
const canMoveLayer=offset=>model.objects.some((item,i,objects)=>
  selection.has(item.id)&&objects[i+offset]&&!selection.has(objects[i+offset].id));
function mutateOrder(offset) {
  if(busy||pointer||!canMoveLayer(offset))return;
  const objects=[...model.objects], indexes=objects.map((_,i)=>i);
  for(const i of offset>0?indexes.reverse():indexes){
    const next=objects[i+offset];
    if(next&&selection.has(objects[i].id)&&!selection.has(next.id))[objects[i],objects[i+offset]]=[next,objects[i]];
  }
  commit({...model,objects});
}
function remove(){
  if(busy||pointer||!selection.size)return;
  const next=withoutObjects(model,selection);select([],false);commit(next);
}
const canGroup=()=>selection.size>1&&!sameGroup();
const canUngroup=()=>selectedGroups().length>0;
function groupSelection(makeGroup){
  if(busy||pointer||!(makeGroup?canGroup():canUngroup()))return;
  commit(regroup(model,selection,makeGroup));
  announce(makeGroup?t('已组合 {0} 个对象。', selection.size):t('已取消组合。'));
}
const alignTarget=$('align-target'), alignOptions=$('align-options');
function updateAlignmentControls(){
  const toPage=alignTarget.value==='page';
  const asUnits=alignmentUnits(model,selection,{splitSingleGroup:false}).length;
  const canAlign=toPage?asUnits>0:alignmentUnits(model,selection).length>=2;
  $('align-properties').hidden=!selection.size;
  $('align-fields').disabled=previewSource;
  for(const b of alignOptions.querySelectorAll('[data-align]'))b.disabled=!canAlign;
  for(const b of alignOptions.querySelectorAll('[data-distribute]'))b.disabled=asUnits<3;
}
on('align-target','change',updateAlignmentControls);
on('align-options','click',e=>{
  const button=e.target.closest('button[data-align],button[data-distribute]');
  if(!button||button.disabled||busy||pointer||previewSource)return;
  const axis=button.dataset.distribute;
  const objects=axis?distributeSelection(model,selection,axis):alignSelection(model,selection,button.dataset.align,alignTarget.value);
  if(objects!==model.objects){commit({...model,objects});announce(t('对齐或等距已应用。'));}
  else announce(axis?t('未移动：间距已相等或两端之间没有足够空间。'):t('对象已对齐。'));
});
action('undo',()=>timeTravel(history,future));action('redo',()=>timeTravel(future,history));
for(const type of ['text','rect','ellipse','arrow'])action(`add-${type}`,()=>insert(type));
for(const [shape,[name,path]] of Object.entries(shapePresets)){
  const button=make('button'), label=make('span');
  button.type='button';button.dataset.shape=shape;
  bindLabel(label,name);
  const icon=svg('svg',{viewBox:'-2 -2 104 104','aria-hidden':'true'});
  icon.append(svg('path',{d:path,fill:'currentColor'}));
  button.append(icon,label);
  $(shape.includes('arrow')||shape==='chevron'?'block-shapes':'basic-shapes').append(button);
  button.addEventListener('click',()=>{
    shapeGallery.hidePopover();
    insert('shape',shape);
    $('slide').focus({preventScroll:true});
  });
}
function portableSelection(){
  const end=p=>p.target&&!selection.has(p.target)?endpointPoint(p,model.objects):p;
  const objects=selectedItems().map(o=>o.type==='arrow'?{...o,from:end(o.from),to:end(o.to)}:o);
  const groups=selectedGroups();
  return {objects,...(groups.length?{groups}:{}),...(model.format?{format:model.format}:{})};
}
function clipboardFeedback(message){
  const status=$('clipboard-status');
  clearTimeout(clipboardFeedbackTimer);
  status.textContent=message;
  clipboardFeedbackTimer=setTimeout(()=>{status.textContent='';},4000);
}
const cropDialog=$('crop-dialog'), cropSource=$('crop-source'), cropSurface=$('crop-surface');
const cropSides=['left','top','right','bottom'];
const cropFields=cropSides.map(side=>$(`crop-${side}`));
let cropSession;
const objectEditingAvailable=()=>model&&!previewSource&&!busy&&!pointer&&!inline&&!layerDrag&&!pageDrag&&!sampling&&
  $('player').hidden&&!document.querySelector('dialog[open]');
function cropBounds(){
  const {sourceW,sourceH}=cropSession;
  const [x,y,right,bottom]=cropFields.map(field=>field.valueAsNumber);
  const w=sourceW-x-right,h=sourceH-y-bottom;
  return cropFields.every(field=>field.validity.valid)&&w>0&&h>0?{x,y,w,h,sourceW,sourceH}:null;
}
function renderCrop(){
  const bounds=cropBounds(), status=$('crop-status'), frame=$('crop-window');
  $('crop-apply').disabled=!bounds;
  status.hidden=!!bounds;
  status.textContent=bounds?'':t('请输入非负整数，并至少保留 1 × 1 像素。');
  if(!bounds)return;
  const {x,y,w,h,sourceW,sourceH}=bounds;
  Object.assign(frame.style,{left:`${100*x/sourceW}%`,top:`${100*y/sourceH}%`,width:`${100*w/sourceW}%`,height:`${100*h/sourceH}%`});
}
function setCropFields(values){
  cropFields.forEach((field,index)=>{field.value=values[index];});
  renderCrop();
}
async function openCrop(){
  const o=active(), startSource=source;
  if(!objectEditingAvailable()||!o?.image)return;
  cropSource.src=o.image;
  try{await cropSource.decode();}
  catch{clipboardFeedback(t('无法裁剪：图片无法解码。'));return;}
  if(!objectEditingAvailable()||source!==startSource||active()!==o)return;
  const {naturalWidth:sourceW,naturalHeight:sourceH}=cropSource;
  if(sourceW>32768||sourceH>32768){clipboardFeedback(t('无法裁剪：原图尺寸超出支持范围。'));return;}
  cropSession={o,sourceW,sourceH};
  cropSurface.style.width=`min(100%, ${42*sourceW/sourceH}dvh)`;
  cropSurface.style.aspectRatio=`${sourceW}/${sourceH}`;
  cropFields.forEach((field,index)=>{field.max=(index%2?sourceH:sourceW)-1;});
  const c=o.crop;
  setCropFields(c?[c.x,c.y,sourceW-c.x-c.w,sourceH-c.y-c.h]:[0,0,0,0]);
  cropDialog.showModal();
}
for(const field of cropFields)field.addEventListener('input',renderCrop);
cropDialog.addEventListener('close',()=>{if(!cropDialog.open)cropSession=null;});
for(const handle of all('[data-crop-handle]')){
  handle.addEventListener('pointerdown',e=>{
    if(e.button!==0||!cropSession||cropSession.drag)return;
    const bounds=cropBounds();if(!bounds)return;
    e.preventDefault();handle.setPointerCapture(e.pointerId);
    const {width,height}=cropSurface.getBoundingClientRect();
    cropSession.drag={id:e.pointerId,x:e.clientX,y:e.clientY,width,height,bounds};
  });
  handle.addEventListener('pointermove',e=>{
    const d=cropSession?.drag;if(d?.id!==e.pointerId)return;
    const {x,y,w,h,sourceW,sourceH}=d.bounds;
    const dx=(e.clientX-d.x)*sourceW/d.width,dy=(e.clientY-d.y)*sourceH/d.height;
    const [vertical,horizontal]=handle.dataset.cropHandle;
    const right=sourceW-x-w,bottom=sourceH-y-h;
    setCropFields([
      horizontal==='l'?clamp(x+dx,0,sourceW-right-1):x,
      vertical==='t'?clamp(y+dy,0,sourceH-bottom-1):y,
      horizontal==='r'?clamp(right-dx,0,sourceW-x-1):right,
      vertical==='b'?clamp(bottom-dy,0,sourceH-y-1):bottom,
    ]);
  });
  handle.addEventListener('lostpointercapture',e=>{
    if(cropSession?.drag?.id===e.pointerId)delete cropSession.drag;
  });
}
action('crop-reset',()=>setCropFields([0,0,0,0]));
action('crop-cancel',()=>cropDialog.close());
action('crop-apply',()=>{
  const crop=cropBounds();if(!crop)return;
  const {o}=cropSession, next={...o};
  if(crop.w===crop.sourceW&&crop.h===crop.sourceH)delete next.crop;
  else next.crop=crop;
  if(busy||previewSource||active()!==o){cropDialog.close();return;}
  const edited={...model,objects:model.objects.map(item=>item===o?next:item)};
  if(!fitsPageBody(edited)){
    const status=$('crop-status');status.hidden=false;status.textContent=t('本页已达到保存容量上限。');return;
  }
  cropDialog.close();commit(edited);
});
function pngBlob(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error(t('无法生成 PNG。')))));
}
async function picturePNG(o){
  const img=new Image();img.src=o.image;await img.decode();
  const {x,y,w,h}=o.crop??{x:0,y:0,w:img.naturalWidth,h:img.naturalHeight};
  if(w*h>16_777_216)throw new Error(t('图片过大，请缩小或裁剪后再复制。'));
  const canvas=make('canvas');canvas.width=w;canvas.height=h;
  canvas.getContext('2d').drawImage(img,x,y,w,h,0,0,w,h);
  return pngBlob(canvas);
}
async function copyImage(){
  const o=active();if(!objectEditingAvailable()||!o?.image)return;
  if(!navigator.clipboard?.write||typeof ClipboardItem!=='function'){
    clipboardFeedback(t('当前浏览器不支持复制图片到系统剪贴板。'));return;
  }
  try{
    await navigator.clipboard.write([new ClipboardItem({'image/png':picturePNG(o)})]);
    clipboardFeedback(t('已复制图片到系统剪贴板。'));
  }catch(error){
    clipboardFeedback(error instanceof DOMException?t('未能复制图片，请检查浏览器剪贴板权限和图片是否可打开。'):error.message);
  }
}
const clipboardImageTypes=['image/png','image/jpeg'];
const fitsPageBody=page=>new TextEncoder().encode(JSON.stringify(page)).length<=pageBodyLimit;
async function encodeRaster(blob,mime='image/png'){
  const bitmap=await createImageBitmap(blob).catch(()=>{throw new Error(t('无法解码图片。'));});
  try{
    const canvas=make('canvas');
    let scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)), image;
    // Preserve transparency for PNG and converge to the same per-image limit as the model.
    do{
      canvas.width=Math.max(1,Math.floor(bitmap.width*scale));
      canvas.height=Math.max(1,Math.floor(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      image=canvas.toDataURL(mime,.9);scale*=.75;
    }while(image.length>rasterDataLimit);
    if(!isRasterImage(image))throw new Error(t('无法生成内嵌图片。'));
    const {width,height}=canvas;
    return {image,width,height,resized:width!==bitmap.width||height!==bitmap.height};
  }finally{bitmap.close();}
}
const backgroundEditable=()=>objectEditingAvailable()&&!selection.size;
function backgroundStatus(message){
  const status=$('background-status');status.hidden=!message;status.textContent=message;
}
let backgroundTicket=0;
action('choose-background',()=>{if(backgroundEditable())$('background-file').click();});
on('background-file','change',async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||!backgroundEditable())return;
  const startSource=source, ticket=++backgroundTicket;
  const current=()=>ticket===backgroundTicket&&source===startSource&&backgroundEditable();
  try{
    const mime=file.type||(/\.png$/i.test(file.name)?'image/png':/\.jpe?g$/i.test(file.name)?'image/jpeg':'');
    if(!clipboardImageTypes.includes(mime))throw new Error(t('请选择 PNG 或 JPEG 图片。'));
    if(file.size>32*1024*1024)throw new Error(t('图片超过 32 MB，请缩小后重试。'));
    const {image}=await encodeRaster(file,mime);
    if(!current())return;
    const next={...model,backgroundImage:image};
    if(!fitsPageBody(next))throw new Error(t('本页已接近保存容量上限，请减少图片后重试。'));
    commit(next);backgroundStatus(t('已设置背景图片。'));
  }catch(error){if(current())backgroundStatus(error.message);}
});
action('remove-background',()=>{
  if(!backgroundEditable()||!model.backgroundImage)return;
  backgroundTicket++;
  const next={...model};delete next.backgroundImage;delete next.backgroundFit;
  commit(next);$('choose-background').focus();backgroundStatus(t('已移除背景图片。'));
});
on('background-fit','change',e=>{
  if(!backgroundEditable()||!model.backgroundImage){inspector();return;}
  const next={...model};
  if(e.target.value==='contain')next.backgroundFit='contain';else delete next.backgroundFit;
  commit(next);
});
async function importClipboardImage(readBlob){
  if(!objectEditingAvailable())return;
  const startSource=source;
  const current=()=>source===startSource&&objectEditingAvailable();
  try{
    const blob=await readBlob();
    if(!current())return;
    if(!clipboardImageTypes.includes(blob.type))throw new Error(t('剪贴板中没有 PNG/JPEG 图片。'));
    if(blob.size>32*1024*1024)throw new Error(t('图片超过 32 MB，请缩小后再复制。'));
    const {image,width:pixelW,height:pixelH,resized}=await encodeRaster(blob);
    if(!current())return;
    if(model.objects.length>=pageObjectLimit)throw new Error(objectLimitMessage());
    const {w:width,h:height}=canvasSize();
    const fit=Math.min(1,width*.75/pixelW,height*.75/pixelH);
    const w=Math.max(24,Math.round(pixelW*fit)),h=Math.max(24,Math.round(pixelH*fit));
    const id=`rect-${crypto.randomUUID()}`;
    const object={...defaults,id,type:'rect',x:Math.round((width-w)/2),y:Math.round((height-h)/2),w,h,text:'图片',fill:'transparent',image};
    const next={...model,objects:[...model.objects,object]};
    if(!fitsPageBody(next))throw new Error(t('当前页已接近保存容量上限，请减少本页图片后重试。'));
    select([id],false);commit(next);
    $('slide').focus({preventScroll:true});
    clipboardFeedback(resized?t('已粘贴图片，已缩至 {0} × {1} 像素。', pixelW, pixelH):t('已粘贴图片。'));
  }catch(error){
    if(current())clipboardFeedback(t('无法粘贴图片。{0}', error.message));
  }
}
function pasteImage(){
  void importClipboardImage(async()=>{
    if(!navigator.clipboard?.read)throw new Error(t('请在画布上按 Ctrl/⌘+V。'));
    const items=await navigator.clipboard.read().catch(()=>{throw new Error(t('请允许读取剪贴板，或在画布上按 Ctrl/⌘+V。'));});
    for(const item of items){
      const type=clipboardImageTypes.find(type=>item.types.includes(type));
      if(type)return item.getType(type);
    }
    throw new Error(t('剪贴板中没有 PNG/JPEG 图片。'));
  });
}
function copyObjects(){
  if(!model||busy||pointer||inline||!selection.size)return;
  const payload=copy(portableSelection());
  objectClipboardEntry={payload,page:model.id};
  toolDisabled('paste-objects',false);
  clipboardFeedback(t('已复制 {0} 个对象，可切页粘贴。', payload.objects.length));
  return payload;
}
function pasteObjects(payload,{duplicate=false,offset=0}={}){
  if(busy||pointer||inline)return;
  const count=payload.objects.length, verb=t(duplicate?'创建副本':'粘贴').toLocaleLowerCase();
  if(model.objects.length+count>pageObjectLimit){clipboardFeedback(t('无法{0}：{1}', verb, objectLimitMessage()));return;}
  const mapping=new Map(payload.objects.map(o=>[o.id,`${o.type}-${crypto.randomUUID()}`]));
  const ids=new Set(mapping.keys());
  const end=p=>p.target?{...p,target:mapping.get(p.target)}:p;
  const objects=fitToPage(payload.objects,ids,canvasSize(),{offset}).map(o=>o.type==='arrow'?
    {...o,id:mapping.get(o.id),from:end(o.from),to:end(o.to)}:{...o,id:mapping.get(o.id)});
  const groups=[...(model.groups??[]),...(payload.groups??[]).map(g=>g.map(id=>mapping.get(id)))];
  const next={...model,objects:[...model.objects,...objects],...(groups.length?{groups}:{})};
  if(!fitsPageBody(next)){
    clipboardFeedback(t('无法{0}：将超过本页写回容量上限。请减少本页图片或对象后重试。', verb));
    return;
  }
  select(mapping.values(),false);
  commit(next);
  $('slide').focus({preventScroll:true});
  clipboardFeedback(duplicate?t('已创建 {0} 个对象的副本。', count):t('已粘贴 {0} 个对象。', count));
}
function pasteCopiedObjects(){
  if(!objectClipboardEntry)return;
  const {payload,page}=objectClipboardEntry;
  pasteObjects(payload,{offset:page===model.id?18:0});
}
const hasSelection=()=>selection.size>0;
const hasPicture=()=>Boolean(active()?.image);
const objectCommands={
  'group-selection':{available:canGroup,run:()=>groupSelection(true)},
  'ungroup-selection':{available:canUngroup,run:()=>groupSelection(false)},
  'copy-objects':{available:hasSelection,run:copyObjects},
  duplicate:{available:hasSelection,run:()=>pasteObjects(portableSelection(),{duplicate:true,offset:18})},
  'paste-objects':{available:()=>Boolean(objectClipboardEntry),run:pasteCopiedObjects},
  'paste-image':{available:()=>true,run:pasteImage},
  'crop-image':{available:hasPicture,run:openCrop},
  'copy-image':{available:hasPicture,run:copyImage},
  raise:{available:()=>canMoveLayer(1),run:()=>mutateOrder(1)},
  lower:{available:()=>canMoveLayer(-1),run:()=>mutateOrder(-1)},
  delete:{available:hasSelection,run:remove},
};
const toolbarObjectCommands=Object.entries(objectCommands).filter(([id])=>editToolbar.contains($(id)));
for(const [id,command] of Object.entries(objectCommands))action(id,()=>{
  if(model&&command.available())command.run();
});
action('paint',()=>{const o=active();if(o&&o.type!=='arrow'){brush=Object.fromEntries(formatKeys.map(k=>[k,o[k]]));inspector();announce(t('已取格式。选择另一个对象后点击刷格式。'));}});
action('apply-paint',()=>{if(brush&&selection.size&&selectedItems().every(o=>o.type!=='arrow'))update(brush);});
for(const b of toggles)b.onclick=()=>{
  if(b.dataset.toggle==='bold'&&active()?.type==='text'){toggleTextBold(true);return;}
  update({[b.dataset.toggle]:b.getAttribute('aria-pressed')!=='true'});
};
function showImageAdjustment(key,value,updateInput=true){
  const input=$(`picture-${key}`);
  if(updateInput)input.value=value;
  input.nextElementSibling.value=`${value}${key==='blur'?'px':'%'}`;
}
function updatedPicture(o,key,value){
  const next={...o}, effects={...o.imageEffects};
  if(key==='mask'?!value:value===imageAdjustments[key].initial)delete effects[key];
  else effects[key]=value;
  if(Object.keys(effects).length)next.imageEffects=effects;else delete next.imageEffects;
  return next;
}
function commitPicture(update){
  const o=active();
  if(!o?.image||!objectEditingAvailable()){inspector();return;}
  const next=update(o);
  const edited={...model,objects:model.objects.map(item=>item===o?next:item)};
  if(!fitsPageBody(edited)){render();announce(t('本页已达到保存容量上限。'));return;}
  commit(edited);
}
for(const key of Object.keys(imageAdjustments)){
  on(`picture-${key}`,'input',e=>{
    const o=active();
    if(!o?.image||!objectEditingAvailable())return;
    const value=e.target.valueAsNumber;
    showImageAdjustment(key,value,false);
    const img=$('slide').querySelector(`[data-edit-id="${CSS.escape(o.id)}"] img`);
    if(img)img.style.cssText=rasterPictureStyles(updatedPicture(o,key,value)).image;
  });
  on(`picture-${key}`,'change',e=>commitPicture(o=>updatedPicture(o,key,e.target.valueAsNumber)));
}
on('picture-mask','change',e=>commitPicture(o=>updatedPicture(o,'mask',e.target.value)));
action('picture-reset',()=>commitPicture(o=>{const next={...o};delete next.imageEffects;return next;}));
on('picture-size-mode','change',e=>{
  const o=active();
  if(!o?.image||!objectEditingAvailable()){inspector();return;}
  const next={...o};
  if(e.target.value==='stretch')next.imageFit='stretch';else delete next.imageFit;
  commit({...model,objects:model.objects.map(item=>item===o?next:item)});
});
for(const input of props){
  const key=input.dataset.prop, number=input.type==='number'||key==='line';
  const change=()=>{
    if(key==='href'){
      const href=input.value.trim();
      if(href&&(!isSourceURL(href)||!active()?.text.trim())){
        input.setCustomValidity(t('请输入有效 HTTPS 地址，并保留可见的链接文字。'));input.reportValidity();return;
      }
      input.value=href;
      if(href!==(active()?.href??''))update({href},key,input);
      return;
    }
    if(input.type==='color'){applyColor(key,input.value,input);return;}
    if(number&&(input.value===''||!Number.isFinite(Number(input.value))))return;
    const value=number?Number(input.value):input.value;
    if(key==='text'&&active()?.image&&!value.trim())return;
    const o=active();
    if(o&&o.type!=='arrow'&&(key==='w'||key==='h')){
      update(resizeObject(o,{[key]:value},canvasSize()),key);
      inspector();
      return;
    }
    if(value!==''||key==='text')update({[key]:value},key,input);
  };
  input.addEventListener(input.type==='number'||key==='href'||key==='connectorStyle'?'change':'input',change);
  if(key==='text')input.addEventListener('blur',()=>{if(active()?.image&&!input.value.trim())inspector();});
  if(key==='href')input.addEventListener('input',()=>input.setCustomValidity(''));
  if(input.type==='number')input.addEventListener('blur',()=>{if(model)inspector();});
}
on('notes','input',e=>{if(!busy)commit({...model,notes:e.target.value},'notes',e.target);});
on('swatch-background','input',e=>applyColor('background',e.target.value,e.target));
on('transparent','change',e=>update({fill:e.target.checked?'transparent':$('object-fields').querySelector('[data-prop=fill]').value}));
const panelKey=side=>`html-studio:panel:${catalog.workspace_key}:${side}`;
const panelSides=['left','right'], sideLimits={left:[150,450],right:[200,480]};
const desktopPanels=matchMedia('(min-width: 821px)'), panelWidths={}, panelBounds={};
let panelResize;
function layoutPanels() {
  const workspace=$('workspace');
  if(!desktopPanels.matches||!workspace.clientWidth)return;
  const css=getComputedStyle(workspace), budget=workspace.clientWidth-340;
  const closed=side=>workspace.classList.contains(`${side}-closed`);
  const widths=Object.fromEntries(panelSides.map(side=>[side,closed(side)?32:clamp(
    panelWidths[side]??parseFloat(css.getPropertyValue(`--${side}-default`)),...sideLimits[side],
  )]));
  // The canvas keeps its minimum share when the viewport shrinks; preferences are not overwritten.
  for(const side of ['right','left'])if(!closed(side)){
    const other=side==='left'?'right':'left';
    widths[side]=Math.max(sideLimits[side][0],Math.min(widths[side],budget-widths[other]));
  }
  for(const [side,other] of [['left','right'],['right','left']]){
    if(closed(side))continue;
    const w=widths[side], min=sideLimits[side][0], max=Math.min(sideLimits[side][1],budget-widths[other]);
    panelBounds[side]={w,min,max};workspace.style.setProperty(`--${side}-width`,`${w}px`);
    const handle=$(`resize-${side}`);
    for(const [attr,value] of Object.entries({min,max,now:w,text:t('{0} 像素', w)}))handle.setAttribute(`aria-value${attr}`,value);
  }
}
function resizePanel(side,w) {
  const {min,max}=panelBounds[side];panelWidths[side]=clamp(w,min,max);layoutPanels();
}
function savePanelWidth(side) {
  if(panelWidths[side]!==undefined)try{localStorage.setItem(panelKey(`${side}:width`),String(panelWidths[side]));}catch{}
}
new ResizeObserver(layoutPanels).observe($('workspace'));
desktopPanels.addEventListener('change',layoutPanels);
for(const side of panelSides){
  const id=`resize-${side}`, sign=side==='left'?1:-1;
  on(id,'pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||panelResize||!panelBounds[side])return;
    e.preventDefault();e.currentTarget.focus({preventScroll:true});
    panelResize={side,id:e.pointerId,x:e.clientX,w:panelBounds[side].w,previous:panelWidths[side]};
    e.currentTarget.dataset.resizing='';e.currentTarget.setPointerCapture(e.pointerId);
  });
  on(id,'pointermove',e=>{
    if(panelResize?.side!==side||panelResize.id!==e.pointerId)return;
    const width=panelResize.w+sign*(e.clientX-panelResize.x);
    if(width!==panelResize.w||panelResize.moved){panelResize.moved=true;resizePanel(side,width);}
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])on(id,type,e=>{
    if(panelResize?.side!==side||panelResize.id!==e.pointerId)return;
    if(type==='pointerup')savePanelWidth(side);
    else {panelWidths[side]=panelResize.previous;layoutPanels();}
    panelResize=null;delete e.currentTarget.dataset.resizing;
  });
  on(id,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||panelResize||!panelBounds[side])return;
    const {w,min,max}=panelBounds[side], step=e.shiftKey?32:8;
    const width={ArrowLeft:w-sign*step,ArrowRight:w+sign*step,Home:min,End:max}[e.key];
    if(width===undefined)return;
    e.preventDefault();resizePanel(side,width);savePanelWidth(side);
  });
}

function labelPanel(side){
  const b=$(`toggle-${side}`), isOutline=side==='left';
  const title=isOutline?'大纲':$('annotations-panel').hidden?'属性':'批注';
  b.title=t((b.getAttribute('aria-expanded')==='true'?'收起':'展开')+title);
  b.setAttribute('aria-label',b.title);
  if(!isOutline)$('right-panel-title').textContent=t(title);
}
function setPanel(side,open,persistPreference=true) {
  const b=$(`toggle-${side}`), panel=$(b.getAttribute('aria-controls'));
  if(!open&&panel.contains(document.activeElement))b.focus();
  if(side==='left'&&!open){finishLayerDrag(false);clearPageDrag();}
  panel.hidden=!open;$('workspace').classList.toggle(`${side}-closed`,!open);
  const showAnnotations=side==='right'&&!$('annotations-panel').hidden;
  b.setAttribute('aria-expanded',String(open));labelPanel(side);
  if(side==='right'){
    $('toggle-annotations').setAttribute('aria-pressed',String(open&&showAnnotations));
    if(!open)closeAnnotationMenu();
    annotations.update();
  }
  if(persistPreference)try{localStorage.setItem(panelKey(side),open?'open':'closed');}catch{}
  layoutPanels();
  if(side==='left'&&open)revealCurrentPage();
}
for(const side of ['left','right'])action(`toggle-${side}`,()=>setPanel(side,$(`toggle-${side}`).getAttribute('aria-expanded')==='false'));
function closeAnnotationMenu(){
  const menu=$('annotation-menu');
  if(menu.matches(':popover-open'))menu.hidePopover();
}
on('annotation-menu','beforetoggle',e=>{
  if(e.newState!=='open')return;
  const rect=$('annotation-more').getBoundingClientRect();
  e.currentTarget.style.setProperty('--annotation-menu-y',`${Math.min(rect.bottom+5,window.innerHeight-90)}px`);
  e.currentTarget.style.right=`${Math.max(6,window.innerWidth-rect.right)}px`;
});
const annotations=createAnnotations({
  api,
  context(includeBasis=false){
    const page=visiblePage(), selected=previewSource?'':active()?.id??'';
    if(!includeBasis)return {page,selected};
    const isDraft=!previewSource&&dirty();
    return {page,selected,basis:{view:isDraft?'draft':'source',sourceRevision:isDraft?draftBase:source.revision}};
  },
  showPins(groups,located){
    const pins=$('annotation-pins'), slide=$('slide'), page=model&&visiblePage();
    const focused=pins.contains(document.activeElement)?document.activeElement.dataset.anchor:null;
    slide.querySelector('.annotation-located')?.classList.remove('annotation-located');
    pins.hidden=!groups.length;
    const elements=[];
    if(page){
      const {w,h}=pageSize(page.format), objects=new Map(page.objects.map(o=>[o.id,o]));
      for(const group of groups){
        const o=objects.get(group.id);
        if(!o)continue;
        const arrow=o.type==='arrow', point=arrow?arrowRoute(o,page.objects).to:{x:o.x+o.w,y:o.y};
        const button=make('button','annotation-pin',String(group.number));
        button.type='button';button.dataset.anchor=o.id;
        button.style.left=`clamp(12px, ${100*point.x/w}%, 100% - 12px)`;
        button.style.top=`clamp(12px, ${100*point.y/h}%, 100% - 12px)`;
        button.setAttribute('aria-label',t('批注 {0}：{1}（{2} 条）', group.number, group.label, group.count));
        button.setAttribute('aria-pressed',String(located===o.id));
        button.onclick=group.open;
        elements.push(button);
      }
      if(located)slide.querySelector(`[data-edit-id="${CSS.escape(located)}"]`)?.classList.add('annotation-located');
    }
    pins.replaceChildren(...elements);
    if(focused)elements.find(el=>el.dataset.anchor===focused)?.focus({preventScroll:true});
  },
  reveal(id){
    if(!id)return;
    const node=$('slide').querySelector(`[data-edit-id="${CSS.escape(id)}"]`);
    (node?.querySelector('.arrow-shaft')??node)?.scrollIntoView({block:'nearest',inline:'nearest'});
  },
});
mountReviewImport(api,annotations.reload);
function selectInspector(showAnnotations){
  if(!model||busy)return;
  const panel=$('annotations-panel');
  if(!showAnnotations)closeAnnotationMenu();
  panel.hidden=!showAnnotations;$('properties').hidden=showAnnotations;
  setPanel('right',true,false);
  if(showAnnotations)annotations.reload();
}
action('toggle-annotations',()=>selectInspector($('toggle-annotations').getAttribute('aria-pressed')!=='true'));
function restoreOutlineSections() {
  for(const section of ['page-group','layer-group']) {
    const group=$(section), key=panelKey(section);
    try{group.open=localStorage.getItem(key)!=='closed';}catch{}
    group.addEventListener('toggle',()=>{
      if(!group.open&&section==='layer-group')finishLayerDrag(false);
      if(group.open&&section==='page-group')revealCurrentPage();
      try{localStorage.setItem(key,group.open?'open':'closed');}catch{}
    });
  }
}
function restorePropertyGroups() {
  for(const group of $('properties').querySelectorAll('.property-group')){
    const key=panelKey(`properties:${group.id}`);
    try{
      const saved=localStorage.getItem(key);
      if(saved==='open'||saved==='closed')group.open=saved==='open';
    }catch{}
    group.addEventListener('toggle',()=>{
      try{localStorage.setItem(key,group.open?'open':'closed');}catch{}
    });
  }
}
for(const k of ends) {
  on(`${k}-target`,'change',e=>{
    const target=e.target.value,end=active()[k];
    update({[k]:target?{target,side:end.side||(k==='from'?'right':'left')}:endpointPoint(end,model.objects)});
  });
  on(`${k}-side`,'change',e=>update({[k]:{target:active()[k].target,side:e.target.value}}));
  for(const axis of ['x','y'])on(`${k}-${axis}`,'change',e=>{
    const end=active()[k], value=e.target.value;
    if(end.target)return;
    if(value===''){e.target.value=end[axis];return;}
    update({[k]:{...end,[axis]:clamp(Number(value),0,canvasSize()[axis==='x'?'w':'h'])}});
  });
}
function applyColor(prop,color,input=null) {
  if(!model||busy||pointer)return false;
  if(!isHexColor(color)){
    if(input)inspector(); // Restore the current model value without saving or creating undo history.
    return false;
  }
  if(prop==='background')commit({...model,background:color},input?'background':'',input);
  else if(prop==='color'&&active()?.type==='text')applyTextStyle('color',color,{input});
  else update({[prop]:color},input?prop:'',input);
  return true;
}
for(const b of all('[data-pick]'))b.onclick=async()=>{
  if(busy)return;
  const prop=b.dataset.pick,page=model.id,object=selection;
  if(sampling?.prop===prop){sampling=null;canvasHint();return;}
  if(typeof window.EyeDropper==='function')try {
    const {sRGBHex}=await new EyeDropper().open();
    if(!busy&&model.id===page&&selection===object)applyColor(prop,sRGBHex);
    return;
  }catch(e){if(e.name==='AbortError')return;}
  if(!busy&&model.id===page&&selection===object){sampling={prop};canvasHint();announce(t('画布取色：点击对象取填充、文字或线条色，点击空白取背景色。按 Esc 取消。'));}
};
function sampleColor(e) {
  const hit=e.target.closest('[data-edit-id]');
  const o=model.objects.find(n=>n.id===hit?.dataset.editId);
  if(o?.type==='arrow')return o.stroke;
  if(o) {
    const p=canvasPoint(e), w=o.borderWidth||0;
    if(w&&Math.min(p.x-o.x,o.x+o.w-p.x,p.y-o.y,o.y+o.h-p.y)<w)return o.borderColor??borderDefaults.borderColor;
    if(o.fill!=='transparent')return o.fill;
    if(o.text)return o.color;
  }
  return model.background;
}
function canvasPoint(e) {
  const {w:width,h:height}=canvasSize();
  const r=$('slide').getBoundingClientRect();
  return {x:clamp((e.clientX-r.left)/editorScale,0,width),y:clamp((e.clientY-r.top)/editorScale,0,height)};
}
function snapEndpoint(point) {
  const radius=Math.min(65,18/editorScale), candidates=[];
  for(const o of [...model.objects].reverse())if(o.type!=='arrow')for(const side of sides){
    const p=anchorPoint(o,side),dist=Math.hypot(point.x-p.x,point.y-p.y);
    if(dist<=radius*1.6)candidates.push({dist,p,end:{target:o.id,side}});
  }
  const snap=candidates.reduce((best,c)=>c.dist<=radius&&(!best||c.dist<best.dist)?c:best,null);
  $('slide').querySelectorAll('.anchor-hint').forEach(el=>el.remove());
  for(const c of candidates){const el=make('span','anchor-hint'+(c===snap?' snap':''));el.setAttribute('aria-hidden','true');moveHandle(el,c.p);$('slide').append(el);}
  return snap?.end||point;
}
const deltas={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
on('stage','pointerdown',e=>{
  if(!model||previewSource||busy||pointer||![0,1].includes(e.button)||!e.isPrimary)return;
  const slide=$('slide'), stage=e.currentTarget;
  const middle=e.button===1;
  let target=e.target;
  if(middle&&(!slide.contains(target)||!target.closest('[data-edit-id]')||sampling))return;
  if(inline){
    if(inline.view.dom.contains(target))return;
    endInline();
    target=document.elementFromPoint(e.clientX,e.clientY);
    if(!target||!stage.contains(target))return;
  }
  if(!slide.contains(target)){
    if(target!==stage||sampling||e.pointerType==='touch')return;
    const bounds=stage.getBoundingClientRect();
    if(e.clientX>=bounds.left+stage.clientWidth||e.clientY>=bounds.top+stage.clientHeight)return;
  }
  if(sampling){const value=sampleColor(e),{prop}=sampling;sampling=null;if(applyColor(prop,value))announce(t('颜色已应用。'));canvasHint();return;}
  const obj=target.closest('[data-edit-id]'), resize=target.closest('.resize,.resize-axis'), handle=target.closest('[data-end],[data-bend]');
  if(!resize&&!handle){e.preventDefault();slide.focus({preventScroll:true});}
  if(obj&&modifier(e)){selectObject(obj.dataset.editId,true);return;}
  if(obj&&!selection.has(obj.dataset.editId))selectObject(obj.dataset.editId,false);
  const {left,top}=slide.getBoundingClientRect();
  const shared={id:e.pointerId,cx:e.clientX,cy:e.clientY,x:(e.clientX-left)/editorScale,y:(e.clientY-top)/editorScale,started:false,middle};
  if(!obj&&!resize&&!handle){
    pointer={...shared,mode:'marquee',start:{x:shared.x,y:shared.y},add:modifier(e)};
  }else{
    const end=handle?.dataset.end, o=active(), mode=end?'end':handle?'bend':resize?'resize':'move';
    const rect=selectionBounds(model.objects,selection);
    if(!rect)return;
    pointer={...shared,o,end,mode,rect,resizeAxis:resize?.dataset.resizeAxis,lockRatio:o&&o.type!=='arrow'?locksObject(o):selectionRatio.checked,snap:mode==='move'&&selectedItems().some(item=>item.type!=='arrow'),hit:obj?.dataset.editId,point:end?endpointPoint(o[end],model.objects):null,bend:mode==='bend'?arrowRoute(o,model.objects).bend:null,
      nodes:new Map([...slide.querySelectorAll('.object,.selection-item')].map(el=>[el.dataset.selectionId?`outline:${el.dataset.selectionId}`:el.dataset.editId,el]))};
  }
  slide.setPointerCapture(e.pointerId);
});
on('stage','auxclick',e=>{if(e.button===1&&e.target.closest('#slide'))e.preventDefault();});
function drawMoveGuides(slide,p,positions){
  p.guides??={};
  const size=canvasSize();
  for(const [axis,position,extent] of [['x','left',size.w],['y','top',size.h]]){
    if(positions[axis]===undefined){p.guides[axis]?.remove();continue;}
    if(!p.guides[axis]){
      const guide=make('span','move-guide');guide.dataset.axis=axis;guide.setAttribute('aria-hidden','true');
      p.guides[axis]=guide;
    }
    const guide=p.guides[axis];guide.style[position]=`${Math.min(positions[axis],extent-1)}px`;
    if(!guide.isConnected)slide.append(guide);
  }
}
function marqueeRects(start,{x,y}){
  const {left,top}=$('slide').getBoundingClientRect();
  return {
    preview:rectBetween({x:left+start.x*editorScale,y:top+start.y*editorScale},{x,y}),
    selection:rectBetween(start,{x:(x-left)/editorScale,y:(y-top)/editorScale})
  };
}
on('stage','scroll',()=>{
  if(pointer?.overlay)box(pointer.overlay,marqueeRects(pointer.start,pointer.cursor).preview);
  else if(pointer?.mode==='move'&&pointer.cursor)previewMove(pointer,pointer.cursor);
});
on('slide','pointermove',e=>{
  const p=pointer;if(p?.id!==e.pointerId)return;
  const {cx,cy,o,mode,end,point}=p, slide=$('slide');
  if(!p.started&&Math.hypot(e.clientX-cx,e.clientY-cy)<3)return;
  p.started=true;
  if(mode==='marquee'){
    if(!p.overlay){
      p.overlay=make('div','marquee');p.overlay.setAttribute('aria-hidden','true');document.body.append(p.overlay);
    }
    p.cursor={x:e.clientX,y:e.clientY};
    box(p.overlay,marqueeRects(p.start,p.cursor).preview);
    return;
  }
  if(mode==='move')return previewMove(p,e);
  if(mode==='resize')return previewResize(p,e);
  const {left,top}=slide.getBoundingClientRect(), {w:width,h:height}=canvasSize();
  const dx=(e.clientX-left)/editorScale-p.x, dy=(e.clientY-top)/editorScale-p.y;
  if(end){
    const value=snapEndpoint({x:clamp(point.x+dx,0,width),y:clamp(point.y+dy,0,height)});
    p.objects=model.objects.map(item=>item.id===o.id?{...item,[end]:value}:item);
  }else if(mode==='bend'&&p.bend){
    const elbow=clamp(o.elbow+100*(p.bend.axis==='x'?dx:dy)/p.bend.span,1,99);
    p.objects=model.objects.map(item=>item.id===o.id?{...item,elbow}:item);
  }
  drawTransformPreview(slide,p);
});
function previewResize(p,{clientX,clientY,shiftKey}){
  p.cursor={clientX,clientY,shiftKey};
  const slide=$('slide'), {left,top}=slide.getBoundingClientRect(), size=canvasSize();
  const dx=(clientX-left)/editorScale-p.x, dy=(clientY-top)/editorScale-p.y;
  const {rect,o,resizeAxis:axis}=p, lock=p.lockRatio||shiftKey;
  const dimensions=axis==='w'?{w:rect.w+dx}:axis==='h'?{h:rect.h+dy}:{w:rect.w+dx,h:rect.h+dy};
  if(o){
    const next=resizeObject(o,dimensions,size,o,lock);
    p.objects=model.objects.map(item=>item.id===o.id?{...o,...next}:item);
  }else{
    const change=axis?selectionAxisScale(rect,axis,dimensions[axis],lock):selectionScale(rect,dimensions,lock);
    p.objects=transformSelection(model.objects,selection,change,rect,size);
  }
  drawTransformPreview(slide,p);
}
function drawTransformPreview(slide,p){
  if(p.mode!=='end'){
    for(const item of p.objects)if(item.type!=='arrow'&&selection.has(item.id)){
      const node=p.nodes.get(item.id), outline=p.nodes.get(`outline:${item.id}`);
      if(node){
        if(p.mode==='move')box(node,item);
        else {
          Object.assign(node.style,{boxShadow:'none',...objectStyle(item)});
          const art=node.querySelector('.shape-art');
          if(art&&Number(art.firstElementChild.getAttribute('stroke-width'))!==(item.borderWidth??0))art.outerHTML=renderShape(item);
        }
      }
      if(outline)box(outline,item);
    }
    const frame=slide.querySelector('.selection');if(frame)box(frame,selectionBounds(p.objects,selection));
  }
  refreshArrows(p.objects);
}
function previewMove(p,{clientX,clientY,altKey}){
  p.cursor={clientX,clientY,altKey};
  const slide=$('slide'), {left,top}=slide.getBoundingClientRect();
  const raw={dx:(clientX-left)/editorScale-p.x,dy:(clientY-top)/editorScale-p.y};
  const change=p.snap&&!altKey?snapMove(model,selection,p.rect,raw,editorScale,p.snapped):raw;
  p.snapped=change.guides;
  p.objects=transformSelection(model.objects,selection,change,p.rect,canvasSize());
  drawTransformPreview(slide,p);
  drawMoveGuides(slide,p,p.snapped??{});
}
for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{
  if(e.key==='Shift'&&pointer?.mode==='resize'&&pointer.cursor){
    e.preventDefault();previewResize(pointer,{...pointer.cursor,shiftKey:e.shiftKey});
  }
  if(e.key==='Alt'&&pointer?.snap&&pointer.cursor){
    e.preventDefault();previewMove(pointer,{...pointer.cursor,altKey:e.altKey});
  }
});
window.addEventListener('blur',()=>{if(pointer)finishPointer({pointerId:pointer.id},false);});
function finishPointer(e,keep){
  const p=pointer;if(p?.id!==e.pointerId)return;
  pointer=null;
  const slide=$('slide');
  if(slide.hasPointerCapture(p.id))slide.releasePointerCapture(p.id);
  for(const guide of Object.values(p.guides??{}))guide.remove();
  if(p.mode==='marquee'){
    p.overlay?.remove();
    if(!keep)return;
    if(p.started||Math.hypot(e.clientX-p.cx,e.clientY-p.cy)>=3){
      const hits=boxHits(model.objects,marqueeRects(p.start,{x:e.clientX,y:e.clientY}).selection);
      select(p.add?[...selection,...hits]:hits);
      announce(t('已选中 {0} 个对象。', selection.size));
    }else if(!p.add)select();
    return;
  }
  if(keep&&p.objects&&!same(p.objects,model.objects)){
    commit({...model,objects:p.objects});
    announce(p.mode==='end'?t('箭头端点已更新。'):p.mode==='bend'?t('折线中段已调整。'):p.mode==='resize'?t('尺寸已更新。'):t('位置已更新。'));
  }else if(p.started)canvas();
  else if(keep&&!p.middle&&p.mode==='move'&&p.hit&&selectGroups(model,[p.hit]).size!==selection.size)select([p.hit]);
}
on('slide','pointercancel',e=>finishPointer(e,false));on('slide','lostpointercapture',e=>finishPointer(e,false));
function textOffsetAtPoint(node,{clientX,clientY}) {
  const position=document.caretPositionFromPoint?.(clientX,clientY);
  const fallback=position?null:document.caretRangeFromPoint?.(clientX,clientY);
  const container=position?.offsetNode??fallback?.startContainer;
  const offset=position?.offset??fallback?.startOffset;
  const object=active();
  if(!container||!node.contains(container))return object?.text.length??node.textContent.length;
  // Semantic list elements do not preserve newline characters as DOM text.
  const line=(container.nodeType===Node.ELEMENT_NODE?container:container.parentElement)?.closest('[data-line-offset]');
  if(object?.textList&&!line)return object.text.length;
  const preceding=document.createRange();
  preceding.selectNodeContents(line??node);
  preceding.setEnd(container,offset);
  return Number(line?.dataset.lineOffset??0)+preceding.toString().length;
}
function endInline(draw=true) {
  if(!inline)return;
  const {view,original}=inline;
  const editor=view.dom;
  inline=null;
  view.destroy();
  editor.remove();
  original.classList.remove('editing-text');
  group='';
  if(draw)render();
}
const canvasTextControls='#text-list-actions, #text-color-range, [data-toggle="bold"], #swatch-color';
document.addEventListener('focusin',e=>{
  if(inline&&!inline.view.dom.contains(e.target)&&!e.target.closest(canvasTextControls))endInline();
});
const isCanvasText=o=>o&&o.type!=='arrow'&&!o.image&&(o.type==='text'||o.text);
function editInline(offset) {
  const object=active();
  if(!objectEditingAvailable()||!isCanvasText(object))return;
  const slide=$('slide');
  const original=slide.querySelector(`.object[data-edit-id="${CSS.escape(object.id)}"]`);
  if(!original)return;
  const editor=make('div','inline-editor');
  editor.setAttribute('role','textbox');
  editor.setAttribute('aria-multiline','true');
  editor.setAttribute('aria-label',t('编辑对象 {0} 的文本', object.id));
  const {height,...style}=objectStyle(object);
  Object.assign(editor.style,style);
  const pageHeight=canvasSize().h;
  const roomBelow=pageHeight-object.y, roomAbove=object.y+object.h;
  const growUp=roomBelow<pageHeight/2&&roomAbove>roomBelow;
  if(growUp){
    editor.style.top='auto';
    editor.style.bottom=`${pageHeight-roomAbove}px`;
  }
  editor.style.minHeight=height;
  editor.style.maxHeight=`${growUp?roomAbove:roomBelow}px`;
  original.classList.add('editing-text');
  slide.append(editor);
  const view=mountRichText(editor,object,offset??object.text.length,{
    change(doc){
      const current=active();
      if(current?.id!==object.id||previewSource||busy)return;
      const next=editorTextFields(doc,current);
      commit({...model,objects:model.objects.map(item=>item===current?next:item)},`${object.id}:inline`,null,false);
    },
    selection:syncTextRangeControls,
    key(event){
      const key=event.key.toLowerCase(), command=event.ctrlKey||event.metaKey;
      if(command&&key==='b'&&object.type==='text'){
        toggleTextBold(true);
        return true;
      }
      if(command&&['z','y'].includes(key)){
        endInline(false);
        if(event.shiftKey||key==='y')timeTravel(future,history);else timeTravel(history,future);
        render();$('slide').focus({preventScroll:true});
        return true;
      }
      if(key==='escape'){
        endInline();$('slide').focus({preventScroll:true});
        event.stopPropagation();
        return true;
      }
      return false;
    },
    limit:()=>announce(t('一个对象的文字最多 2000 字符。')),
  });
  inline={view,id:object.id,original};
  view.focus();syncTextRangeControls();
}
let lastTextClick, doubleTextClick;
const canvasObjectAt=e=>document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-edit-id]');
on('slide','pointerup',e=>{
  const p=pointer;
  const clicked=p?.id===e.pointerId&&!p.middle&&p.mode==='move'&&p.hit&&!p.started&&
    Math.hypot(e.clientX-p.cx,e.clientY-p.cy)<3&&!modifier(e)&&!e.altKey;
  if(p?.id===e.pointerId&&p.mode==='move'&&p.started)previewMove(p,e);
  if(p?.id===e.pointerId&&p.mode==='resize'&&p.started)previewResize(p,e);
  finishPointer(e,true);
  const o=active();
  const node=clicked&&isCanvasText(o)&&o.id===p.hit?canvasObjectAt(e):null;
  const hit=node?.dataset.editId===o?.id?node:null;
  // Pointer capture retargets clicks to the slide; pair only stationary releases on the same object.
  doubleTextClick=hit&&hit===lastTextClick?hit:null;
  lastTextClick=hit;
});
on('slide','dblclick',e=>{
  const node=doubleTextClick;
  doubleTextClick=lastTextClick=null;
  if(e.button!==0||modifier(e)||e.altKey)return;
  const hit=canvasObjectAt(e);
  if(node&&node===hit&&node.dataset.editId===active()?.id){
    e.preventDefault();editInline(textOffsetAtPoint(node,e));return;
  }
  const slide=$('slide');
  if(hit||document.elementFromPoint(e.clientX,e.clientY)!==slide)return;
  const {top,height}=slide.getBoundingClientRect();
  const fraction=(e.clientY-top)/height;
  if(fraction<.1||fraction>.9)openPageBands(fraction<.1?'header':'footer',slide);
});
const textControl=el=>el instanceof Element&&(el.isContentEditable||el.matches('input,textarea,select'));
const objectFocus=el=>el===document.body||$('slide').contains(el)||layerList.contains(el)||$('ribbon').contains(el);
const canUseObjectActions=e=>objectEditingAvailable()&&!e.defaultPrevented&&!textControl(e.target)&&window.getSelection()?.isCollapsed;
const canEditObjects=e=>canUseObjectActions(e)&&objectFocus(e.target);
// A click on the outline or page controls can retain focus after the destination page loads.
const canUseObjectClipboard=e=>canUseObjectActions(e)&&(objectFocus(e.target)||
  (e.target instanceof Element&&e.target.matches('[data-page],#edit-prev-page,#edit-next-page,#crop-image,#copy-image')));
const canUsePageClipboard=e=>canUseObjectActions(e)&&e.target instanceof Element&&
  Boolean(e.target.closest('#outline,.outline-tools')||document.activeElement?.closest?.('#outline,.outline-tools'));
const canvasMenu=$('canvas-menu'), canvasMenuItems=$('canvas-menu-items'), canvasMenuAnchor=$('canvas-menu-anchor');
const menuButtons=[...canvasMenuItems.querySelectorAll('button')];
const menuSeparators=[...canvasMenuItems.querySelectorAll('hr')];
const nativeMenuFocus='focusGroup' in HTMLElement.prototype;
const nativePopover=typeof canvasMenu.showPopover==='function';
const pointAnchor=CSS.supports('position-area:block-end')&&'source' in (window.ToggleEvent?.prototype??{});
const canvasMenuOpen=()=>nativePopover&&canvasMenu.matches(':popover-open');
const visibleMenuActions=()=>menuButtons.filter(button=>!button.hidden&&!button.disabled);
let canvasMenuReturnFocus;
if(!nativeMenuFocus){
  canvasMenuItems.setAttribute('role','menu');
  for(const button of menuButtons){button.setAttribute('role','menuitem');button.tabIndex=-1;}
}
function closeCanvasMenu(restoreFocus=false){
  if(!canvasMenuOpen())return;
  const returnTo=canvasMenuReturnFocus;
  canvasMenu.hidePopover();
  if(restoreFocus)(returnTo?.isConnected?returnTo:$('slide')).focus({preventScroll:true});
}
function openCanvasMenu(e,keyboard=false){
  const slide=$('slide');
  if(!nativePopover||!slide.contains(e.target)||!canUseObjectActions(e))return;
  e.preventDefault();
  closeCanvasMenu();
  const hit=e.target.closest('[data-edit-id]');
  if(hit&&!selection.has(hit.dataset.editId))selectObject(hit.dataset.editId);
  if(!keyboard&&!hit&&!e.target.closest('.resize,[data-end],[data-bend]'))select();
  canvasMenuReturnFocus=keyboard?e.target:slide;
  if(!keyboard)slide.focus({preventScroll:true});

  const objectMenu=selection.size>0;
  for(const button of menuButtons){
    const id=button.dataset.command, available=objectCommands[id].available();
    if(id==='paste-objects'||id==='paste-image')button.hidden=objectMenu;
    else if(['group-selection','ungroup-selection','crop-image','copy-image'].includes(id))button.hidden=!available;
    else button.hidden=!objectMenu;
    button.disabled=!available;
  }
  for(const separator of menuSeparators){
    separator.hidden=!menuButtons.some(button=>!button.hidden&&separator.dataset.after.split(' ').includes(button.dataset.command));
  }

  const bounds=slide.getBoundingClientRect();
  const selectedBounds=keyboard?slide.querySelector('.selection')?.getBoundingClientRect():null;
  const width=document.documentElement.clientWidth, height=document.documentElement.clientHeight;
  const x=keyboard?Math.max(6,Math.min(width-6,(selectedBounds??bounds).left+8)):e.clientX;
  const y=keyboard?Math.max(6,Math.min(height-6,(selectedBounds??bounds).top+8)):e.clientY;
  canvasMenu.style.left='';
  canvasMenu.style.top='';
  canvasMenu.toggleAttribute('data-anchor',pointAnchor);
  if(pointAnchor){
    canvasMenuAnchor.style.left=`${x}px`;
    canvasMenuAnchor.style.top=`${y}px`;
  }
  try{
    if(pointAnchor)canvasMenu.showPopover({source:canvasMenuAnchor});
    else canvasMenu.showPopover();
  }catch{
    canvasMenu.removeAttribute('data-anchor');
    try{canvasMenu.showPopover();}catch{}
  }
  // If anchor positioning is unavailable or neither side fits, flip and clamp to the viewport.
  const rect=canvasMenu.getBoundingClientRect();
  if(!pointAnchor||rect.left<6||rect.top<6||rect.right>width-6||rect.bottom>height-6){
    canvasMenu.removeAttribute('data-anchor');
    const fitPoint=(point,size,limit)=>Math.max(6,Math.min(limit-size-6,point+size<=limit-6?point:point-size));
    canvasMenu.style.left=`${fitPoint(x,rect.width,width)}px`;
    canvasMenu.style.top=`${fitPoint(y,rect.height,height)}px`;
  }
  visibleMenuActions()[0]?.focus({preventScroll:true});
}
canvasMenu.addEventListener('click',e=>{
  const button=e.target.closest('button[data-command]');
  if(!button||button.hidden||button.disabled||!canUseObjectActions(e))return;
  const command=objectCommands[button.dataset.command];
  if(!command.available())return;
  const returnTo=canvasMenuReturnFocus, previousSelection=multiKey();
  closeCanvasMenu(true);
  command.run();
  if(document.activeElement!==document.body&&!canvasMenu.contains(document.activeElement))return;
  const slide=$('slide');
  // Rendering replaces canvas handles. Restore the equivalent handle only for the same selection.
  const handle=returnTo?.matches('.resize')?'.resize':returnTo?.dataset.end?`[data-end="${returnTo.dataset.end}"]`:returnTo?.matches('[data-bend]')?'[data-bend]':null;
  const replacement=handle&&previousSelection===multiKey()?slide.querySelector(handle):null;
  (replacement??slide).focus({preventScroll:true});
});
canvasMenu.addEventListener('keydown',e=>{
  // Menu navigation must never move objects, clear selection, or flip slides.
  e.stopPropagation();
  if(e.key==='Escape'||e.key==='Tab'){
    if(e.key==='Escape')e.preventDefault();
    closeCanvasMenu(true);
    return;
  }
  const items=visibleMenuActions(), index=items.indexOf(document.activeElement);
  const step=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
  const next=e.key==='Home'?0:e.key==='End'?items.length-1:
    step&&!nativeMenuFocus?(index+step+items.length)%items.length:-1;
  if(next<0)return;
  e.preventDefault();
  items[next]?.focus();
});
on('slide','contextmenu',e=>openCanvasMenu(e));
on('slide','keydown',e=>{
  if(e.key==='F2'&&!modifier(e)&&!e.altKey&&e.target===e.currentTarget&&objectEditingAvailable()&&isCanvasText(active())){
    e.preventDefault();
    editInline();
  }
  if(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))openCanvasMenu(e,true);
});
document.addEventListener('focusin',e=>{
  if(!canvasMenu.contains(e.target))closeCanvasMenu();
});
on('stage','scroll',()=>closeCanvasMenu());
window.addEventListener('resize',()=>closeCanvasMenu());
window.addEventListener('pointerdown',e=>{if(canvasMenuOpen()&&!canvasMenu.contains(e.target))closeCanvasMenu();},true);

const objectClipboard='application/x-html-studio-object-v1', selectionClipboard='application/x-html-studio-selection-v2';
document.addEventListener('copy',e=>{
  if(canUsePageClipboard(e)&&e.clipboardData){
    const focused=(document.activeElement?.closest?.('[data-page]')??e.target.closest('[data-page]'))?.dataset.page;
    if(focused&&focused!==model?.id){e.preventDefault();void copyFocusedPage(focused);return;}
    const payload=copyPage();
    if(!payload)return;
    e.clipboardData.setData(pageClipboard,JSON.stringify(payload.model));
    e.preventDefault();return;
  }
  if(!canUseObjectClipboard(e)||!e.clipboardData)return;
  const payload=copyObjects();if(!payload)return;
  e.clipboardData.setData(selectionClipboard,JSON.stringify(payload));
  if(payload.objects.length===1)e.clipboardData.setData(objectClipboard,JSON.stringify(payload.objects[0]));
  const text=payload.objects.map(o=>o.text).filter(Boolean).join('\n');
  if(text)e.clipboardData.setData('text/plain',text);
  e.preventDefault();
});
document.addEventListener('paste',e=>{
  if(canUsePageClipboard(e)){
    const raw=e.clipboardData?.getData(pageClipboard);
    if(raw){
      try{e.preventDefault();void pastePage(JSON.parse(raw));return;}catch{/* Use the in-session clipboard if the payload is malformed. */}
    }
    if(pageClipboardEntry){e.preventDefault();void pastePage();return;}
  }
  if(!canUseObjectClipboard(e))return;
  const data=e.clipboardData;
  const selectionData=data?.getData(selectionClipboard);
  const raw=selectionData||data?.getData(objectClipboard);
  if(raw&&raw.length<=pageBodyLimit){
    let payload;
    try{
      const parsed=JSON.parse(raw);
      const candidate=selectionData?parsed:{objects:[parsed]};
      validate({...candidate,id:model.id,title:model.title,background:model.background,notes:''},model.id);
      if(candidate.objects.length)payload=candidate;
    }catch{/* A system image may also be available. */}
    if(payload){e.preventDefault();pasteObjects(payload);return;}
  }
  const images=Array.from(data?.files??[]);
  const image=images.find(file=>clipboardImageTypes.includes(file.type));
  if(image){e.preventDefault();void importClipboardImage(()=>image);return;}
  if(images.some(file=>file.type.startsWith('image/'))){
    clipboardFeedback(t('当前只支持粘贴 PNG/JPEG 图片。'));return;
  }
  if(!raw&&objectClipboardEntry){e.preventDefault();pasteCopiedObjects();}
});
document.addEventListener('keydown',e=>{
  const focusedPage=document.activeElement?.closest?.('[data-page]');
  if(!e.defaultPrevented&&focusedPage&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='c'&&canUseObjectActions(e)){
    e.preventDefault();
    if(focusedPage.dataset.page===model?.id)copyPage();else void copyFocusedPage(focusedPage.dataset.page);
    return;
  }
  if(!model||e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]')||
    shapesOpen()||
    e.target?.closest?.('#studio-settings')||('popover' in HTMLElement.prototype&&$('studio-settings').matches(':popover-open')))return;
  if(!$('player').hidden){playerKey(e);return;}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void confirmSave();return;}
  if(previewSource){
    if(!textControl(e.target)&&!e.shiftKey&&!e.altKey&&!e.metaKey&&!e.ctrlKey){
      const offset=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
      if(offset&&adjacentPage(offset)){e.preventDefault();turnEditorPage(offset);}
    }
    return;
  }
  if(e.key==='Escape'&&pointer){e.preventDefault();finishPointer({pointerId:pointer.id},false);return;}
  if(e.key==='Escape'&&layerDrag){e.preventDefault();finishLayerDrag(false);announce(t('已取消图层排序。'));return;}
  const editing=textControl(e.target);
  if(e.key==='Escape'&&sampling){e.preventDefault();sampling=null;canvasHint();return;}
  if(editing)return;
  if((e.metaKey||e.ctrlKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault(); if(e.shiftKey||e.key.toLowerCase()==='y')timeTravel(future,history);else timeTravel(history,future);return;}
  if(e.key==='Escape'){select();return;}
  const pageControl=e.target instanceof Element&&e.target.matches('.page-select,#edit-prev-page,#edit-next-page');
  const objectKeys=canEditObjects(e);
  if(e.altKey||(!objectKeys&&!(pageControl&&!selection.size&&canUseObjectActions(e))))return;
  if(e.metaKey||e.ctrlKey){
    if(!objectKeys)return;
    if(e.key.toLowerCase()==='a'){e.preventDefault();select(model.objects.map(o=>o.id));}
    if(e.key.toLowerCase()==='g'){e.preventDefault();groupSelection(!e.shiftKey);}
    return;
  }
  if(!selection.size){
    const offset=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if(offset&&!e.shiftKey&&!editToolbar.contains(e.target)&&!pageDrag){
      if(adjacentPage(offset)){e.preventDefault();turnEditorPage(offset);}
    }
    return;
  }
  const d=deltas[e.key];
  if(d&&!editToolbar.contains(e.target)){e.preventDefault();const s=e.shiftKey?10:1;transform({dx:d[0]*s,dy:d[1]*s},'nudge');}
  if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();remove();}
});
let exportAssets;
async function embedFonts() {
  exportAssets??=Promise.all(fontAssets.map(async asset=>{
    const [font,license]=await Promise.all([fetch(`/fonts/${asset[1]}`),fetch(`/fonts/${asset[2]}`)]);
    if(!font.ok||!license.ok)throw new Error(t('无法读取字体资产，未导出。'));
    const blob=await font.blob();
    const url=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(blob);});
    return {face:fontFace(asset,url),license:await license.text()};
  })).catch(e=>{exportAssets=null;throw e;});
  return exportAssets;
}
function exportLocation(label,file){
  $('export-location').hidden=false;
  $('export-label').textContent=label;
  $('export-path').textContent=file;
}
const exportDialog=$('export-dialog');
let choosingExport=false;
const exportTypes={html:'text/html',pdf:'application/pdf'};
function chooseExportDestination(format,filename,{allowReview=false}={}){
  const pick=$('choose-export-file'), root=$('choose-export-root'), path=$('export-root-choice');
  const downloads=$('choose-export-download'), message=$('export-dialog-status');
  const review=$('export-review'), include=$('export-include-annotations');
  $('export-review-options').hidden=!allowReview;
  review.checked=allowReview;include.checked=false;include.disabled=!review.checked;
  review.onchange=()=>{include.disabled=!review.checked;if(include.disabled)include.checked=false;};
  const native=typeof window.showSaveFilePicker==='function';
  $('export-title').textContent=t('保存 {0}', format.toUpperCase());
  pick.hidden=!native;root.hidden=path.hidden=!catalog.export_root;
  path.textContent=catalog.export_root??'';
  message.hidden=true;message.textContent='';exportDialog.returnValue='';
  return new Promise(resolve=>{
    let file,picking=false;
    const cancel=e=>{if(picking)e.preventDefault();};
    exportDialog.addEventListener('cancel',cancel);
    exportDialog.addEventListener('close',()=>{
      pick.onclick=null;exportDialog.removeEventListener('cancel',cancel);
      const choice=exportDialog.returnValue;exportDialog.returnValue='';
      const options={choice,review:allowReview&&review.checked,include:include.checked};
      resolve(choice==='file'&&file?{...options,file}:['root','download'].includes(choice)?options:null);
    },{once:true});
    pick.onclick=async()=>{
      if(picking)return;
      picking=true;
      root.disabled=downloads.disabled=$('cancel-export').disabled=true;
      try{
        // Acquire the handle while the click still carries user activation, before collecting/rendering.
        file=await window.showSaveFilePicker({id:'studio-export',suggestedName:filename,
          excludeAcceptAllOption:true,types:[{description:format.toUpperCase(),accept:{[exportTypes[format]]:[`.${format}`]}}]});
        exportDialog.close('file');
      }catch(e){
        if(e.name==='AbortError')exportDialog.close();
        else{message.textContent=t('无法打开系统保存窗口，请重试或使用其他保存方式。');message.hidden=false;}
      }finally{picking=false;root.disabled=downloads.disabled=$('cancel-export').disabled=false;}
    };
    exportDialog.showModal();
    if(!native)(root.hidden?downloads:root).focus();
  });
}
function addPageRanges(ids,range,pages){
  if(!range.trim())return;
  for(const item of range.split(/[,，、]/)){
    const match=/^\s*(\d+)\s*(?:[-–—－]\s*(\d+)\s*)?$/.exec(item);
    if(!match)throw new Error(t('页码格式有误，请输入类似 1, 3-5 的范围。'));
    const start=Number(match[1]), end=Number(match[2]??match[1]);
    if(start<1||end>pages.length||start>end)throw new Error(t('页码须在 1–{0} 之间，范围起点不得大于终点。', pages.length));
    for(let n=start;n<=end;n++)ids.add(pages[n-1].id);
  }
}
function compactPageNumbers(numbers){
  const ranges=[];
  for(const n of numbers){
    const last=ranges.at(-1);
    if(last?.[1]===n-1)last[1]=n;else ranges.push([n,n]);
  }
  return ranges.map(([start,end])=>start===end?start:`${start}–${end}`).join('、');
}
function chooseExportScope(){
  const dialog=$('select-export-dialog'), list=$('select-export-pages');
  const range=$('select-export-range'), format=$('select-export-format');
  const summary=$('select-export-summary'), next=$('select-export-next');
  const numbers=$('select-export-numbers'), draftNotice=$('select-export-drafts');
  const orderList=$('select-export-order'), orderPanel=$('select-export-order-panel');
  const resetOrder=$('select-export-reset-order'), orderRows=new Map();
  let order=null;
  const pages=pageList, manifestRevision=catalog.manifest_revision;
  const checks=new Map(), groups=[], ordinals=new Map();
  // Keep the reviewed draft snapshots through the destination chooser, even if another tab edits them.
  const snapshots=new Map(), draftIds=new Set();
  for(const {id} of pages){
    const current=id===model.id;
    const snapshot=current?visibleExportRecord():storedDraftRecord(id);
    if(snapshot)snapshots.set(id,snapshot);
    if(current?!previewSource&&dirty():!!snapshot)draftIds.add(id);
  }
  let pageNumber=0, scope;
  const checkbox=(parent,classes,text,usesDraft=false)=>{
    const label=make('label',classes), input=make('input');input.type='checkbox';
    label.append(input,make('span','',text));
    if(usesDraft)label.append(make('span','export-draft-badge',t('草稿')));
    parent.append(label);return input;
  };
  list.replaceChildren();range.value='';format.value='pdf';
  for(const section of catalog.sections){
    const group=make('fieldset'), legend=make('legend','sr',section.title);
    group.append(legend);list.append(group);
    const sectionCheck=checkbox(group,'export-scope-section',t('{0}（{1} 页）', section.title, section.pages.length));
    const pageChecks=section.pages.map(page=>{
      const {id,title}=page;ordinals.set(id,++pageNumber);
      const input=checkbox(group,'export-scope-page',`${pageNumber}. ${snapshots.get(id)?.model.title??title}`,draftIds.has(id));
      checks.set(id,input);return input;
    });
    sectionCheck.disabled=!pageChecks.length;
    sectionCheck.onchange=()=>{for(const input of pageChecks)input.checked=sectionCheck.checked;};
    groups.push({sectionCheck,pageChecks});
  }
  function movePage(id,offset){
    const ordered=scope?.pages;
    if(!ordered)return;
    const from=ordered.findIndex(page=>page.id===id), to=from+offset;
    if(from<0||to<0||to>=ordered.length)return;
    order=ordered.map(page=>page.id);
    [order[from],order[to]]=[order[to],order[from]];
    refresh();
    orderRows.get(id)?.row.scrollIntoView({block:'nearest'});
  }
  function renderOrder(selected){
    orderPanel.hidden=selected.length<2;
    const selectedIds=new Set(selected.map(page=>page.id));
    for(const [id,{row}] of orderRows){
      if(!selectedIds.has(id)){row.remove();orderRows.delete(id);}
    }
    selected.forEach(({id,title},i)=>{
      let entry=orderRows.get(id);
      if(!entry){
        const label=t('大纲第 {0} 页 · {1}', ordinals.get(id), snapshots.get(id)?.model.title??title);
        const row=make('li','export-order-row'), position=make('span','export-order-position');
        row.dataset.pageId=id;
        const moveButton=(text,offset)=>{
          const button=make('button','',text);button.type='button';
          button.setAttribute('aria-label',`${text}：${label}`);
          button.onclick=()=>movePage(id,offset);return button;
        };
        const up=moveButton(t('上移'),-1), down=moveButton(t('下移'),1), controls=make('div','export-order-controls');
        controls.append(up,down);row.append(position,make('span','export-order-name',label),controls);
        entry={row,position,up,down};orderRows.set(id,entry);
      }
      const {row,position,up,down}=entry, before=orderList.children[i]??null;
      position.textContent=`${i+1}.`;
      up.setAttribute('aria-disabled',String(i===0));
      down.setAttribute('aria-disabled',String(i===selected.length-1));
      if(before!==row){
        if(row.parentNode===orderList&&typeof orderList.moveBefore==='function')orderList.moveBefore(row,before);
        else {
          const focused=row.contains(document.activeElement)?document.activeElement:null;
          orderList.insertBefore(row,before);focused?.focus({preventScroll:true});
        }
      }
    });
    resetOrder.setAttribute('aria-disabled',String(!order||!selected.length));
  }
  function refresh(){
    for(const {sectionCheck,pageChecks} of groups){
      const count=pageChecks.filter(input=>input.checked).length;
      sectionCheck.checked=count>0&&count===pageChecks.length;
      sectionCheck.indeterminate=count>0&&!sectionCheck.checked;
    }
    const ids=new Set([...checks].filter(([,input])=>input.checked).map(([id])=>id));
    const outputFormat=format.value;
    let message, invalid=false, rangeInvalid=false;
    scope=null;
    try{addPageRanges(ids,range.value,pages);}
    catch(e){message=e.message;invalid=rangeInvalid=true;}
    if(!invalid){
      let selected=pages.filter(p=>ids.has(p.id));
      if(selected.length>120){invalid=true;message=t('每次最多导出 120 页，请缩小范围。');}
      else if(!selected.length){order=null;message=t('请选择至少一页。');}
      else {
        const kind=t(outputFormat==='pdf'?'一个 PDF':'一个离线 HTML');
        const originalOrder=selected;
        if(order){
          const remaining=new Map(selected.map(page=>[page.id,page]));
          const kept=[];
          for(const id of order)if(remaining.has(id)){kept.push(remaining.get(id));remaining.delete(id);}
          selected=[...kept,...remaining.values()];
          order=selected.map(page=>page.id);
        }
        if(!selected.some((page,i)=>page!==originalOrder[i]))order=null;
        const orderName=t(order?'临时顺序':'大纲顺序');
        message=t('将按{0}导出 {1} 页，生成{2}。', orderName, selected.length, kind);
        scope={format:outputFormat,pages:selected,manifestRevision,snapshots,draftIds};
      }
    }
    renderOrder(scope?.pages??[]);
    summary.textContent=message;summary.toggleAttribute('data-invalid',invalid);
    numbers.hidden=draftNotice.hidden=!scope;
    const selectedNumbers=scope?.pages.map(({id})=>ordinals.get(id))??[];
    const draftNumbers=scope?.pages.filter(({id})=>draftIds.has(id)).map(({id})=>ordinals.get(id)).sort((a,b)=>a-b)??[];
    numbers.textContent=scope?t('最终页码：{0}', compactPageNumbers(selectedNumbers)):'';
    draftNotice.textContent=!scope?'':draftNumbers.length?t('使用浏览器草稿：第 {0} 页', compactPageNumbers(draftNumbers)):t('不使用浏览器草稿');
    draftNotice.toggleAttribute('data-has-drafts',draftNumbers.length>0);
    range.setAttribute('aria-invalid',String(rangeInvalid));next.disabled=!scope;
  }
  function selectOnly(id){
    order=null;range.value='';for(const [key,input] of checks)input.checked=key===id;refresh();
  }
  list.onchange=range.oninput=format.onchange=refresh;
  resetOrder.onclick=()=>{if(resetOrder.getAttribute('aria-disabled')!=='true'){order=null;refresh();}};
  $('select-export-current').onclick=()=>selectOnly(model.id);
  $('select-export-clear').onclick=()=>selectOnly();
  $('select-export-cancel').onclick=()=>dialog.close();
  $('select-export-form').onsubmit=e=>{if(!scope)e.preventDefault();};
  dialog.returnValue='';refresh();
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      list.onchange=range.oninput=format.onchange=null;
      $('select-export-current').onclick=$('select-export-clear').onclick=$('select-export-cancel').onclick=null;
      $('select-export-form').onsubmit=null;
      resetOrder.onclick=null;
      list.replaceChildren();orderList.replaceChildren();
      resolve(dialog.returnValue==='export'?scope:null);
    },{once:true});
    dialog.showModal();
  });
}
async function deliverBlob(blob,filename,destination){
  if(destination.file){
    const writable=await destination.file.createWritable();
    try{await writable.write(blob);await writable.close();}
    catch(e){await writable.abort().catch(()=>{});throw e;}
    return destination.file.name;
  }
  const href=URL.createObjectURL(blob), a=make('a');
  a.href=href;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  return null;
}
async function exportHTML(snapshot,filename,destination) {
  if(destination.choice==='root'){
    const {file}=await api('/api/html',{method:'POST',body:JSON.stringify(snapshot)});
    return file;
  }
  const assets=await embedFonts();
  const html=renderHTML(snapshot,{embeddedFaces:assets.map(a=>a.face).join('\n'),licenses:assets.map(a=>a.license).join('\n\n')});
  return deliverBlob(new Blob([html],{type:'text/html;charset=utf-8'}),filename,destination);
}
const player=$('player');
let presentSize=pageSize(), pageList, playIndex=0, playTicket=0, viewportFull=false, navigationStatus='', pdfStatus='';
const fitPlayer=()=>{if(!player.hidden)fit($('present-stage'),$('present-frame'),$('present-slide'),presentSize);};
new ResizeObserver(fitPlayer).observe($('present-stage'));
function playStatus(text,channel='navigation') {
  if(channel==='pdf')pdfStatus=text;else navigationStatus=text;
  const message=navigationStatus||pdfStatus;
  const status=$('play-status');
  if(status.textContent!==message)status.textContent=message;
  status.hidden=!message;
}
function syncPlayer() {
  if(sopPreview){$('play-index').textContent=t('送审源');$('prev-page').disabled=$('next-page').disabled=true;return;}
  $('play-index').textContent=`${playIndex+1} / ${pageList.length}`;
  $('prev-page').disabled=playIndex===0;$('next-page').disabled=playIndex===pageList.length-1;
}
function storedDraftRecord(id){
  try {
    const draft=JSON.parse(localStorage.getItem(tabDraftKey(draftKey(id))));
    if(draft)return {model:validate(draft.model,id),basis:{view:'draft',sourceRevision:draft.base,sourceModifiedAt:draft.base_modified_at}};
  } catch { /* A corrupt or inaccessible browser draft must not prevent reading the saved page. */ }
  return null;
}
const storedPageDraft=id=>storedDraftRecord(id)?.model;
const savedExportRecord=result=>({model:result.model,basis:{view:'source',sourceRevision:result.revision,sourceModifiedAt:result.modified_at}});
function visibleExportRecord(){
  return !previewSource&&dirty()?{model,basis:{view:'draft',sourceRevision:draftBase,sourceModifiedAt:draftBaseTime}}:savedExportRecord(source);
}
async function pageSnapshot(id) {
  if(id===model.id)return visiblePage();
  return storedPageDraft(id)??(await api(endpoint(id))).model;
}
async function reviewedExportPage(scope,id){
  return scope.snapshots.get(id)?.model??(await api(endpoint(id))).model;
}
async function freezeHTML(scope){
  const records=scope?await Promise.all(scope.pages.map(async({id})=>
    scope.snapshots.get(id)??savedExportRecord(await api(endpoint(id))))):[visibleExportRecord()];
  return records.map(({model,basis})=>freezeReviewPage(model,basis));
}
async function exportReview(frozen,filename,destination,manifestRevision,title){
  const {workspaceId}=await api('/api/review/identity',{method:'POST'});
  const seeds=destination.include?(await Promise.all(frozen.map(async({model:{id:pageId}})=>{
    const {threads}=await api(`${endpoint(pageId)}/annotations`);
    return threads.map(thread=>({pageId,id:thread.id,objectId:thread.anchor.objectId,objectLabel:thread.anchor.objectLabel,
      status:thread.status,statusVersion:reviewStatusVersion(thread),messages:thread.messages}));
  }))).flat():[];
  if(destination.choice==='root'){
    return (await api('/api/review/export',{method:'POST',body:JSON.stringify({snapshots:frozen,workspaceId,seeds,manifest_revision:manifestRevision})})).file;
  }
  const assets=await embedFonts();
  const html=await renderReviewHTML(frozen,{title,pageBands:catalog.pageBands,embeddedFaces:assets.map(a=>a.face).join('\n'),licenses:assets.map(a=>a.license).join('\n\n')},{workspaceId,seeds});
  return deliverBlob(new Blob([html],{type:'text/html;charset=utf-8'}),filename,destination);
}
let pendingReveals=[];
function showReveals(){
  const next=$('reveal-next');
  if(!pendingReveals.length&&document.activeElement===next){
    ($('next-page').disabled?$('close-present'):$('next-page')).focus();
  }
  next.hidden=!pendingReveals.length;
  $('present-stage').toggleAttribute('data-reveals',Boolean(pendingReveals.length));
}
function revealNext(){
  if(!pendingReveals.length)return false;
  const {nodes,effect}=pendingReveals.shift();
  for(const node of nodes){node.removeAttribute('hidden');node.dataset.reveal=effect;}
  showReveals();return true;
}
function showSlide(page) {
  presentSize=pageSize(page.format);
  const old=$('present-slide'), slide=populate(old.cloneNode(false),false,page);
  if(page.transition)slide.dataset.transition=page.transition;else delete slide.dataset.transition;
  slide.setAttribute('aria-label',page.title);
  const byId=new Map([...slide.children].map(node=>[node.dataset.editId,node]));
  pendingReveals=(page.clickReveal??[]).map(revealStep).map(({ids,effect})=>({nodes:ids.map(id=>byId.get(id)),effect}));
  for(const {nodes} of pendingReveals)for(const node of nodes)node.setAttribute('hidden','');
  old.replaceWith(slide);fitPlayer();showReveals();
}

async function turnPage(offset) {
  if(sopPreview)return;
  const next=clamp(playIndex+offset,0,pageList.length-1);
  if(next===playIndex)return;
  playIndex=next;syncPlayer();
  const ticket=++playTicket;
  pendingReveals=[];showReveals();
  playStatus(t('载入中…'));
  try {
    const page=await pageSnapshot(pageList[next].id);
    if(ticket===playTicket){showSlide(page);playStatus('');}
  } catch(e) {
    if(ticket===playTicket){$('present-slide').replaceChildren();playStatus(e.message);}
  }
}
function syncFullscreen() {
  const full=viewportFull||document.fullscreenElement===player, wasFull=player.classList.contains('full');
  player.classList.toggle('full',full);$('fullscreen').setAttribute('aria-pressed',String(full));fitPlayer();
  if(!player.hidden&&full!==wasFull)(full?$('present-stage'):$('fullscreen')).focus();
}
async function toggleFullscreen() {
  if(document.fullscreenElement===player){await document.exitFullscreen().catch(()=>{});return;}
  if(viewportFull){viewportFull=false;syncFullscreen();return;}
  try {
    if(!player.requestFullscreen)throw new Error();
    await player.requestFullscreen();
    if(player.hidden&&document.fullscreenElement===player)await document.exitFullscreen();
  } catch {if(!player.hidden){viewportFull=true;syncFullscreen();}}
}
function closePlayer() {
  ++playTicket;viewportFull=false;
  const replay=sopPreview; sopPreview=false;pendingReveals=[];showReveals();
  if(document.fullscreenElement===player)void document.exitFullscreen().catch(()=>{});
  player.hidden=true;$('edit-ui').hidden=false;syncFullscreen();
  if(replay){$('sop-dialog').showModal();renderSopButtons();}else $('present').focus();
}
function playerKey(e) {
  if(e.ctrlKey||e.metaKey||e.altKey||e.defaultPrevented)return;
  if(e.key.toLowerCase()==='f'&&!e.repeat){e.preventDefault();void toggleFullscreen();}
  else if(e.key==='Escape'&&document.fullscreenElement!==player){e.preventDefault();if(viewportFull)void toggleFullscreen();else closePlayer();}
  else if(['ArrowLeft','PageUp','ArrowRight','PageDown'].includes(e.key)){e.preventDefault();void turnPage(['ArrowLeft','PageUp'].includes(e.key)?-1:1);}
  else if(e.code==='Space'&&!e.target.closest('button,a[href]')){e.preventDefault();if(!e.repeat&&(e.shiftKey||!revealNext()))void turnPage(e.shiftKey?-1:1);}
}
action('present',()=>{
  if(busy)return;
  endInline();sampling=null;canvasHint();
  playIndex=pageList.findIndex(p=>p.id===model.id);pdfStatus='';playStatus('');
  $('edit-ui').hidden=true;player.hidden=false;
  syncPlayer();showSlide(visiblePage());$('present-stage').focus();
});
action('close-present',closePlayer);
action('reveal-next',revealNext);
action('present-stage',e=>{if(!e.target.closest('a[href]'))revealNext();});
action('prev-page',()=>turnPage(-1));action('next-page',()=>turnPage(1));
action('fullscreen',toggleFullscreen);action('exit-fullscreen',toggleFullscreen);
document.addEventListener('fullscreenchange',syncFullscreen);
const printDeck=$('print-deck');
const printStyle=make('style');document.head.append(printStyle);
async function printPDF(pages) {
  printStyle.textContent=`@media print{${pdfPageCSS(pages)}}`;
  printDeck.replaceChildren(...pages.map(page=>{
    const frame=make('div','pdf-page'), slide=populate(make('div','slide'),false,page);
    frame.dataset.format=pageSize(page.format).format;slide.dataset.pageId=page.id;
    frame.append(slide);return frame;
  }));
  // Force layout so document.fonts.ready includes fonts of the print-only pages.
  document.body.classList.add('printing');void printDeck.offsetHeight;
  await document.fonts.ready;window.print();
}
window.addEventListener('afterprint',()=>{document.body.classList.remove('printing');printDeck.replaceChildren();printStyle.textContent='';});
async function exportPages(format,pages,filename,destination,scope,frozen,htmlRevision){
  const manifestRevision=scope?.manifestRevision??htmlRevision;
  const models=frozen?.map(page=>page.model)??await Promise.all(pages.map(({id})=>scope?reviewedExportPage(scope,id):pageSnapshot(id)));
  const viaRoot=destination.choice==='root';
  if(format==='html'&&!viaRoot){
    const assets=await embedFonts();
    const html=renderDeckHTML(models,{title:models.length===1?models[0].title:catalog.title,pageBands:catalog.pageBands,
      embeddedFaces:assets.map(a=>a.face).join('\n'),licenses:assets.map(a=>a.license).join('\n\n')});
    return deliverBlob(new Blob([html],{type:'text/html;charset=utf-8'}),filename,destination);
  }
  const query=new URLSearchParams({delivery:viaRoot?'root':'browser'});
  if(manifestRevision)query.set('scope','selected');
  const body=manifestRevision?{models,manifest_revision:manifestRevision}:models;
  const res=await fetch(`/api/${format}?${query}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(format==='pdf'&&destination.choice==='download'&&[413,501,503].includes(res.status)){await printPDF(models);return null;}
  if(!res.ok)throw new Error((await res.json()).error);
  if(viaRoot)return (await res.json()).file;
  return deliverBlob(await res.blob(),filename,destination);
}
const exportButtons=['export','export-all-html','export-current-pdf','edit-export-pdf','export-pdf','save-conflict-copy','select-export'];
async function requestExport(format,{conflictCopy=false,conditional=false,quickScope}={}){
  if(busy||choosingExport)return;
  endInline();
  let scope, snapshot, frozen, filename, destination, manifestRevision, title;
  choosingExport=true;
  try{
    if(conditional){
      scope=await chooseExportScope();
      if(!scope)return;
      format=scope.format;
    }else if(quickScope){
      const pages=quickScope==='current'?[{id:model.id}]:pageList;
      if(pages.length>120)throw new Error(t('每次最多导出 120 页，请缩小范围。'));
      const snapshots=new Map();
      for(const {id} of pages){
        const record=id===model.id?visibleExportRecord():storedDraftRecord(id);
        if(record)snapshots.set(id,record);
      }
      scope={pages,snapshots,manifestRevision:catalog.manifest_revision};
    }
    manifestRevision=scope?.manifestRevision??catalog.manifest_revision;
    title=catalog.title;
    if(format==='html'){
      if(conflictCopy)snapshot=model;
      else{
        frozen=await freezeHTML(scope);
        if(frozen.length===1)snapshot=frozen[0].model;
      }
    }
    const stem=catalog.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,100)||'slides';
    filename=snapshot?`${snapshot.id}${(conflictCopy||frozen?.[0].basis.view==='draft')?'-draft':''}.html`:
      `${format==='pdf'&&quickScope==='current'?scope.pages[0].id:stem}${conditional?'-选页':''}.${format}`;
    destination=await chooseExportDestination(format,filename,{allowReview:!!frozen});
  }catch(e){banner(e.message);return;}
  finally{choosingExport=false;}
  if(!destination)return;
  const label=format.toUpperCase();
  busy=true;refreshStatus();
  const buttons=exportButtons.map($);
  for(const button of buttons)button.disabled=true;
  if(player.hidden)status(t('正在导出 {0}…', label));else playStatus(t('正在导出 {0}…', label),'pdf');
  try{
    if((scope||frozen)&&!(frozen&&destination.choice==='root')&&
      (await api('/api/manifest')).manifest_revision!==manifestRevision)throw new Error(t('大纲已更新，请刷新工作台后重选导出范围。'));
    const file=destination.review?await exportReview(frozen,filename,destination,manifestRevision,snapshot?.title??title):
      conflictCopy?await exportHTML(snapshot,filename,destination):
        await exportPages(format,scope?.pages??pageList,filename,destination,scope,frozen,frozen?manifestRevision:undefined);
    if(file)exportLocation(t('已保存 {0}', label),file);
    if(!player.hidden)playStatus(file?`${t('已保存 {0}',label)} · ${file}`:'','pdf');
    announce(file?t('已保存 {0}。', label):t('{0} 导出已提交。', label));
    if(conflictCopy)$('conflict-status').textContent=file?t('已另存副本，当前草稿仍保留。'):t('已发起下载，当前草稿仍保留。请确认下载完成后再丢弃。');
  }catch(e){
    if(conflictCopy)$('conflict-status').textContent=t('另存失败，当前草稿仍保留。{0}', e.message);
    else if(player.hidden)banner(e.message);else playStatus(e.message,'pdf');
  }finally{
    busy=false;refreshStatus();
    for(const button of buttons)button.disabled=false;
  }
}
action('select-export',()=>requestExport(null,{conditional:true}));
action('export',()=>requestExport('html'));
action('export-all-html',()=>requestExport('html',{quickScope:'all'}));
action('export-current-pdf',()=>requestExport('pdf',{quickScope:'current'}));
for(const id of ['edit-export-pdf','export-pdf'])action(id,()=>requestExport('pdf'));
action('cancel-conflict',()=>{if(!busy)$('conflict-dialog').close();});
on('conflict-dialog','cancel',e=>{if(busy)e.preventDefault();});
action('view-conflict-source',async()=>{
  if(busy||!stale)return;
  busy=true;
  const button=$('view-conflict-source');
  button.disabled=true;
  $('conflict-status').textContent=t('正在读取磁盘版本…');
  try {
    source=await api(endpoint(model.id),{cache:'no-store'});
    diskRevisionKnown=true;
    changeConflictView(true);
  }catch(e){
    diskRevisionKnown=false;
    previewSource=false;
    renderPageVersion();
    $('conflict-status').textContent=t('无法读取最新源文件，草稿仍保留。{0}', e.message);
  }finally{busy=false;button.disabled=false;refreshStatus();}
});
action('view-conflict-draft',()=>{if(!busy&&stale)changeConflictView(false);});
function changeConflictView(readSource) {
  previewSource=readSource;
  sampling=null; select([],false);
  renderPageVersion();
  $('conflict-dialog').close();
  $('slide').focus({preventScroll:true});
}
action('save-conflict-copy',()=>requestExport('html',{conflictCopy:true}));
action('discard-conflict',()=>{
  if(busy||choosingExport)return;
  $('discard-status').textContent='';$('discard-dialog').showModal();
});
action('cancel-discard',()=>{if(!busy)$('discard-dialog').close();});
on('discard-dialog','cancel',e=>{if(busy)e.preventDefault();});
action('confirm-discard',async()=>{
  if(busy||!stale)return;
  if(await openPage(model.id,{discardDraft:true})){
    $('discard-dialog').close();$('conflict-dialog').close();
    $('slide').focus({preventScroll:true});announce(t('已丢弃当前草稿并载入最新源文件。'));
  }else $('cancel-discard').focus();
});
window.addEventListener('beforeunload',e=>{
  if(!draftPending)return;
  if(preferences.autosave)persist();
  if(draftPending){e.preventDefault();e.returnValue='';}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&preferences.autosave&&draftPending)persist();
});
function changes(before,after) {
  const lines=[]; const show=(v,k)=>['image','backgroundImage'].includes(k)&&v?t('内嵌图片（{0} 字符）', v.length):typeof v==='string'?v:JSON.stringify(v);
  const compare=(keys,a,b,label)=>{
    const changed=keys.filter(k=>!same(a[k],b[k]));
    if(changed.length)lines.push(label,...changed.map(k=>`  ${k}\n    − ${show(a[k],k)}\n    + ${show(b[k],k)}`));
  };
  compare(['title','format','background','backgroundImage','backgroundFit','notes','transition','clickReveal','groups'],before,after,t('页面'));
  const previousIds=new Set(before.objects.map(o=>o.id)), nextIds=new Set(after.objects.map(o=>o.id));
  const order=(page,retained)=>page.objects.filter(o=>retained.has(o.id)).map(o=>o.id).join(' → ');
  const oldOrder=order(before,nextIds), newOrder=order(after,previousIds);
  if(oldOrder!==newOrder)lines.push(`${t('对象顺序（底 → 顶）')}\n  − ${oldOrder}\n  + ${newOrder}`);
  for(const o of before.objects)if(!after.objects.some(n=>n.id===o.id))lines.push(t('− 删除 {0}',o.id));
  for(const o of after.objects){const old=before.objects.find(n=>n.id===o.id); if(!old)lines.push(t('+ 新增 {0} · {1}',o.id,o.text||o.type));else compare([...new Set([...Object.keys(old),...Object.keys(o)])],old,o,o.id);}
  return lines.join('\n\n');
}
function openReview(title,diff,label,apply) {
  $('review-title').textContent=title;$('diff').textContent=diff;
  $('cancel-review').textContent=t('取消');
  $('approve').disabled=false;$('approve').hidden=false;$('approve').textContent=label;$('dialog-status').textContent='';reviewAction=apply;
  $('review-dialog').showModal(); $('cancel-review').focus();
}
action('cancel-review',()=>{if(!busy)$('review-dialog').close();});
on('review-dialog','cancel',e=>{if(busy)e.preventDefault();});
action('approve',async()=>{
  const approve=$('approve');
  if(!reviewAction||busy||approve.disabled)return;
  const label=approve.textContent;
  approve.disabled=true;approve.textContent=t('正在写回…');$('dialog-status').textContent='';
  try {
    const onClose=await reviewAction();
    if(onClose===false){reviewAction=null;approve.hidden=true;return;}
    $('review-dialog').close();
    onClose?.();
  } catch(e){$('dialog-status').textContent=e.message;}
  finally{
    approve.textContent=label;approve.disabled=!reviewAction;
    if($('review-dialog').open)(approve.disabled?$('cancel-review'):approve).focus({preventScroll:true});
  }
});
const sopControlsPage=id=>catalog.sop_enabled&&(!catalog.sop_sections||catalog.sop_sections.includes(catalog.sections.find(section=>section.pages.some(page=>page.id===id))?.id));
function batchDrafts(){
  return pageList.flatMap(({id,title})=>{
    if(id===model.id&&dirty())
      return [{id,title,key:storageKey,base:draftBase,model,current:true}];
    try{
      const key=tabDraftKey(draftKey(id)), raw=localStorage.getItem(key);
      if(!raw)return [];
      const record=JSON.parse(raw);
      if(!/^sha256:[0-9a-f]{64}$/.test(record.base))throw new Error();
      return [{id,title,key,raw,base:record.base,model:validate(record.model,id)}];
    }catch{return [{id,title,reason:t('无法读取草稿')}];}
  });
}
const batchLine=(row,message)=>row.title+'（'+row.id+'） · '+message;
function showWriteConflict(latest){
  stale=true;
  diskRevisionKnown=Boolean(latest);
  if(latest){source=latest;previewSource=true;sampling=null;select([],false);}
  renderPageVersion();
}
async function prepareWriteback(row,grant){
  if(row.reason)return row;
  try{
    const before=await api(endpoint(row.id));
    if(same(before.model,row.model))return {...row,reason:t('与源文件一致')};
    if(row.base!==before.revision){
      if(row.current)showWriteConflict(before);
      return {...row,reason:t('源版本已更新，草稿保留')};
    }
    if(!fitsPageBody(row.model))return {...row,reason:t('本页已达到保存容量上限。')};
    if(sopControlsPage(row.id)&&!grant)
      return {...row,reason:t('请先在「任务与审阅」输入任务编号和制作凭据。')};
    return {...row,before};
  }catch(error){return {...row,reason:error.message};}
}
function clearWrittenDraft(row){
  try{
    // The active draft may have autosaved while the confirmation was open.
    const key=row.current?storageKey:row.key;
    if(localStorage.getItem(key)===(row.current?cached:row.raw))localStorage.removeItem(key);
    if(row.id===model.id&&key===storageKey)cached=null;
  }catch{ /* A storage failure cannot undo a completed source write. */ }
}
async function writeBatchPage(row,grant){
  if(row.current?model!==row.model:localStorage.getItem(row.key)!==row.raw)
    throw new Error(t('草稿在确认后变化，未写回'));
  let saved;
  if(sopControlsPage(row.id)){
    const edits=[{id:row.id,match:row.base,changes:draftFields(row.before.model,row.model)}];
    await api('/api/sop/tasks/'+encodeURIComponent(grant.task)+'/save',sopRequest(grant.token,{operation:crypto.randomUUID(),edits}));
    if(row.id===model.id){
      try {saved=await api(endpoint(row.id));}
      catch {return {warning:t('源已写回，暂无法重新载入；草稿保留')};}
    }
  }else saved=await api(endpoint(row.id),{method:'PUT',headers:{'If-Match':'"'+row.base+'"'},body:JSON.stringify(row.model)});
  clearWrittenDraft(row);
  if(row.id===model.id){
    const redraw=previewSource||!same(model,saved.model);
    source=saved;model=saved.model;draftBase=saved.revision;draftBaseTime=saved.modified_at;
    stale=false;previewSource=false;diskRevisionKnown=true;
    draftPending=false;draftCheckpoint=model;cancelDraftTimer();banner();
    renderConflict();
    if(redraw){history=[];future=[];group='';select([],false);renderPageVersion();}
  }else{
    const thumb=$('outline').querySelector('.thumb[data-page-id="'+CSS.escape(row.id)+'"]');
    if(thumb&&saved)renderThumb(thumb,saved.model);
  }
  return saved??{};
}
async function writeBatch(rows,grant){
  busy=true;$('cancel-review').disabled=true;refreshStatus();
  const lines=[];let count=0,contextFailed=false,incomplete=false;
  try{
    for(const row of rows){
      if(row.reason){incomplete=true;lines.push(batchLine(row,row.reason));continue;}
      try{
        const saved=await writeBatchPage(row,grant);
        count++;incomplete||=Boolean(saved.warning);
        lines.push(batchLine(row,saved.warning??t(saved.context_synced?'已写回 · 上下文已同步':'已写回')));
        contextFailed||=saved.context_synced===false;
      }catch(error){
        incomplete=true;
        if(error.status===412&&row.current)
          showWriteConflict(await api(endpoint(row.id),{cache:'no-store'}).catch(()=>null));
        lines.push(batchLine(row,error.status===412?t('源版本已更新，草稿保留'):error.message));
      }
    }
  }finally{busy=false;$('cancel-review').disabled=false;refreshStatus();}
  const summary=t('已写回 {0} / {1} 页',count,rows.length);
  contextStatus(contextFailed?summary+' · '+t('上下文同步失败，可重试'):summary,incomplete||contextFailed,lines.join('\n'));
  if(incomplete){
    $('cancel-review').textContent=t('关闭');
    $('review-title').textContent=summary;
    $('diff').textContent=lines.join('\n');
    return false;
  }
  return ()=>announce(summary);
}
async function confirmSave(){
  if(!model||busy||pointer||layerDrag||pageDrag||$('review-dialog').open)return;
  // Leave the in-place editor before taking the review snapshot.
  endInline();
  const drafts=batchDrafts();
  if(!drafts.length)return;
  const grant=sopGrant;
  busy=true;refreshStatus();
  const rows=[];
  try {for(const row of drafts)rows.push(await prepareWriteback(row,grant));}
  finally {busy=false;refreshStatus();}
  const ready=rows.filter(row=>row.before);
  const diff=rows.map(row=>row.reason?batchLine(row,row.reason):
    batchLine(row,t('待写回'))+'\n'+changes(row.before.model,row.model)).join('\n\n');
  const warning=ready.some(row=>sopControlsPage(row.id))?t('此操作会修改源文件。若工单允许预览写入，逐页稿未确认也可保存；这不代表任何批准。')+'\n\n':'';
  openReview(t('写回全部草稿'),warning+diff,t('确认写回 {0} 页',ready.length),()=>writeBatch(rows,grant));
  if(!ready.length){$('approve').disabled=true;$('approve').hidden=true;$('cancel-review').textContent=t('关闭');}
}
action('save',confirmSave);

const sopDialog=$('sop-dialog');
let sopPreview=false, sopBatch, sopDiff, sopGrant, sopDraft, sopNarrative;
let sopLoad=0;
const sopSeen=new Map();
const sopEvidence=new Map();
const sopMessage=text=>{$('sop-status').textContent=text;};
const sopRequest=(token,body)=>({method:'POST',headers:{Authorization:`Bearer ${token}`},body:JSON.stringify(body)});
const batchRoute=()=>`/api/sop/batches/${encodeURIComponent($('sop-batch').value)}`;
const taskRoute=()=>`/api/sop/tasks/${encodeURIComponent($('sop-task').value.trim())}`;
const draftFields=(before,after)=>{
  const delta=[];
  const diff=(target,a,b,skip=[])=>{
    for(const field of new Set([...Object.keys(a),...Object.keys(b)])){
      if(skip.includes(field)||same(a[field],b[field]))continue;
      delta.push({target,field,...(Object.hasOwn(b,field)?{value:b[field]}:{remove:true})});
    }
  };
  if(!same(before.objects.map(o=>o.id),after.objects.map(o=>o.id)))throw new Error(t('对象登记、移除或调序需要任务入口支持，当前草稿保留。'));
  diff('$page',before,after,['objects']);
  before.objects.forEach((object,i)=>diff(object.id,object,after.objects[i]));
  return delta;
};
function renderSopButtons(){
  const rows=sopBatch?.manifest.pages??[];
  for(const button of $('sop-pages').querySelectorAll('button'))button.setAttribute('aria-pressed',String(sopSeen.has(button.dataset.id)));
  const complete=rows.length>0&&rows.every(page=>sopSeen.get(page.id)===page.revision);
  $('sop-chapter').disabled=!complete||!sopBatch?.submitted||!sopBatch?.draft_approved;
  $('sop-approve-draft').disabled=!sopDraft||sopDraft.approved||sopDraft.revision!==sopBatch?.manifest.draft.revision;
  const narrativeEnabled=!!sopBatch?.narrative_review_enabled&&rows.some(row=>row.id===model?.id);
  $('sop-narrative-actions').hidden=!narrativeEnabled;
  $('sop-confirm-narrative').disabled=!narrativeEnabled||!sopNarrative||sopNarrative.reviewed;
  $('sop-final').disabled=!complete||!sopBatch?.chapter;
  $('sop-export').disabled=!sopBatch?.final;
}
function clearSopNarrative(){
  sopNarrative=null;
  $('sop-narrative-text').hidden=true;
  $('sop-narrative-text').textContent='';
  $('sop-confirm-narrative').disabled=true;
}
async function loadSopBatch(){
  const ticket=++sopLoad;
  clearSopNarrative();
  const next=$('sop-batch').value?await api(batchRoute()):null;
  if(ticket!==sopLoad)return;
  if(next?.digest!==sopBatch?.digest){sopSeen.clear();sopEvidence.clear();sopDraft=null;$('sop-draft-text').hidden=true;}
  sopBatch=next;
  $('sop-pages').replaceChildren();$('sop-related').replaceChildren();$('sop-results').replaceChildren();
  $('sop-related').hidden=!next?.manifest.related_pages?.length;
  if(!next){renderSopButtons();return;}
  function addPage({id,title,position},related=false){
    const button=make('button','',related?t('关联页（只读） · 第 {0} 页 · {1}', position, id):`${id} ${title}`);
    button.type='button';button.dataset.id=id;button.disabled=!next.submitted;
    button.onclick=()=>void sopAction(async()=>{
      if(ticket!==sopLoad)return;
      const page=await api(`${batchRoute()}/pages/${id}?digest=${encodeURIComponent(next.digest)}`);
      if(ticket!==sopLoad||!sopDialog.open)return;
      sopPreview=true;sopDialog.close();$('edit-ui').hidden=true;player.hidden=false;
      playStatus(related?t('审阅同版关联页（只读）'):t('审阅当前送审源'));syncPlayer();showSlide(page.model);$('present-stage').focus();
      if(!related)sopSeen.set(id,page.revision);
    });
    $(related?'sop-related':'sop-pages').append(button);
  }
  for(const row of next.manifest.pages)addPage(row);
  for(const row of next.manifest.related_pages??[])addPage(row,true);
  for(const row of sopBatch.checks){
    const status=t({pass:'通过',fail:'不通过',pending:'待复核','n/a':'不适用'}[row.status]);
    const location=[row.page,row.target,row.field].filter(Boolean).join(' / ');
    const paragraph=make('p','',`${status} · ${row.id} · ${location}${row.expected===undefined?'':t(' · 预期 {0} · 实见 {1}',JSON.stringify(row.expected),JSON.stringify(row.observed))}`);
    $('sop-results').append(paragraph);
    if(row.status==='pending'&&row.reason==='待提交带定位的审阅证据'){
      const group=make('fieldset'), legend=make('legend','',row.id), verdict=make('select');
      const info=sopEvidence.get(row.id)??{};
      for(const [value,label] of [['',t('选择复核结果')],['pass',t('通过')],['fail',t('不通过')]]){const option=make('option','',label);option.value=value;verdict.append(option);}
      verdict.value=info.status??'';verdict.setAttribute('aria-label',t('{0} 复核结果',row.id));
      const observed=make('textarea'), at=make('input');
      observed.value=info.observed??'';observed.setAttribute('aria-label',t('{0} 实见',row.id));observed.placeholder=t('观察结果');
      at.value=info.location??'';at.setAttribute('aria-label',t('{0} 位置',row.id));at.placeholder=t('页 / 对象或状态');
      const keep=()=>sopEvidence.set(row.id,{status:verdict.value,observed:observed.value,location:at.value});
      verdict.onchange=observed.oninput=at.oninput=keep;
      group.append(legend,verdict,observed,at);$('sop-results').append(group);
    }
  }
  renderSopButtons();
}
async function sopAction(action){
  try{sopMessage('');await action();}
  catch(error){sopMessage(error.message);}
}
action('sop-open',()=>void sopAction(async()=>{
  const list=await api('/api/sop/batches');
  const previous=$('sop-batch').value;
  $('sop-batch').replaceChildren(...list.map(({id,purpose})=>{const option=make('option','',`${id} · ${purpose}`);option.value=id;return option;}));
  if(list.some(batch=>batch.id===previous))$('sop-batch').value=previous;
  $('sop-diff').hidden=!model;
  $('sop-undo').hidden=true;
  sopDialog.showModal();await loadSopBatch();
}));
on('sop-batch','change',()=>void sopAction(loadSopBatch));
action('sop-close',()=>sopDialog.close());
sopDialog.addEventListener('close',()=>{
  if(!sopPreview&&$('sop-task').value.trim()&&$('sop-token').value)sopGrant={task:$('sop-task').value.trim(),token:$('sop-token').value};
  if(!sopPreview)$('sop-token').value='';
});
function renderSopNarrative(evidence){
  $('sop-narrative-text').textContent=`${evidence.title} · ${evidence.id}\n${t(evidence.reviewed?'与上次复核一致':'待复核')}\n\n${evidence.storyline}\n\n${evidence.section_context}`;
}
action('sop-narrative',()=>void sopAction(async()=>{
  const ticket=sopLoad;
  clearSopNarrative();
  const id=model.id, route=`${batchRoute()}/narrative/${encodeURIComponent(id)}`;
  const evidence=await api(route);
  if(ticket!==sopLoad||!sopDialog.open)return;
  if(dirty()||source.revision!==evidence.version.revision)throw new Error(t('请先处理草稿，打开最新已写回页，再核对叙事。'));
  sopNarrative={...evidence,route};
  renderSopNarrative(evidence);
  $('sop-narrative-text').hidden=false;
  $('sop-narrative-text').focus();renderSopButtons();
}));
action('sop-confirm-narrative',()=>void sopAction(async()=>{
  const evidence=sopNarrative;
  if(!evidence||evidence.reviewed)return;
  const ticket=sopLoad;
  $('sop-confirm-narrative').disabled=true;
  try{
    await api(evidence.route,sopRequest($('sop-token').value,{version:evidence.version}));
    if(ticket!==sopLoad||sopNarrative!==evidence)return;
    evidence.reviewed=true;
    renderSopNarrative(evidence);
    $('sop-token').value='';sopMessage(t('已确认本页叙事。'));
  }catch(error){if(ticket===sopLoad&&sopNarrative===evidence&&error.status===412)clearSopNarrative();throw error;}
  finally{renderSopButtons();}
}));
action('sop-draft',()=>void sopAction(async()=>{
  sopDraft=await api(`${batchRoute()}/draft`);
  $('sop-draft-text').textContent=sopDraft.text;$('sop-draft-text').hidden=false;
  renderSopButtons();
}));
action('sop-approve-draft',()=>void sopAction(async()=>{
  await api(`${batchRoute()}/draft`,sopRequest($('sop-token').value,{revision:sopDraft.revision}));
  sopDraft.approved=true;$('sop-token').value='';await loadSopBatch();sopMessage(t('已确认当前逐页稿。'));
}));
action('sop-submit',()=>void sopAction(async()=>{
  await api(`${taskRoute()}/submit`,sopRequest($('sop-token').value,{}));
  $('sop-token').value='';await loadSopBatch();sopMessage(t('已送审。打开每一页核对当前送审源。'));
}));
for(const stage of ['chapter','final'])action(`sop-${stage}`,()=>void sopAction(async()=>{
  const seen=sopBatch.manifest.pages.map(({id})=>({id,revision:sopSeen.get(id)}));
  const result=await api(`${batchRoute()}/confirm`,sopRequest($('sop-token').value,{digest:sopBatch.digest,stage,seen,evidence:Object.fromEntries(sopEvidence)}));
  $('sop-token').value='';sopSeen.clear();await loadSopBatch();sopMessage(t(result.approved?'已确认当前修订。':'已记录退回。'));
}));
action('sop-diff',()=>void sopAction(async()=>{
  sopDiff=await api(`/api/sop/pages/${model.id}/diff`);
  $('sop-undo').hidden=!sopDiff||sopDiff.group.length>0;
  sopMessage(sopDiff?sopDiff.fields.map(field=>`${field.target}.${field.field}  ${JSON.stringify(field.before)} → ${JSON.stringify(field.after)}`).join('；'):t('本页没有可撤回的写回。'));
}));
action('sop-undo',()=>void sopAction(async()=>{
  if(!sopDiff||dirty())throw new Error(t('先处理本地草稿，再撤回上次写回。'));
  await api(`${taskRoute()}/undo`,sopRequest($('sop-token').value,{ids:[model.id],match:sopDiff.after,operation:sopDiff.operation}));
  $('sop-token').value='';$('sop-undo').hidden=true;
  await openPage(model.id);await loadSopBatch();sopMessage(t('已撤回上次写回。'));
}));
action('sop-export',()=>void sopAction(async()=>{
  const options=sopRequest($('sop-token').value,{digest:sopBatch.digest,format:'html'});
  const result=await fetch(`${batchRoute()}/export`,{...options,headers:{...options.headers,'Content-Type':'application/json'}});
  if(!result.ok)throw new Error((await result.json()).error);
  $('sop-token').value='';await deliverBlob(await result.blob(),`${sopBatch.manifest.batch}-approved.html`,{choice:'download'});
}));
let sourceSyncing=false;
function canFollowSource(){
  return model&&!busy&&!dirty()&&!draftPending&&!document.hidden&&player.hidden&&
    !document.querySelector('dialog[open]')&&!inline&&!pointer&&!layerDrag&&!pageDrag;
}
async function followSource(){
  if(sourceSyncing||!canFollowSource())return;
  sourceSyncing=true;
  const initial=source, initialModel=model, {id}=model;
  const stillCurrent=()=>source===initial&&model===initialModel&&canFollowSource();
  try {
    const result=await fetch(endpoint(id),{method:'HEAD',cache:'no-store'});
    if(!result.ok||result.headers.get('ETag')==='"'+initial.revision+'"'||!stillCurrent())return;
    const loaded=await api(endpoint(id),{cache:'no-store'});
    if(loaded.revision!==initial.revision&&stillCurrent())await openPage(id,{selectDefault:false,loaded});
  }catch{}finally{sourceSyncing=false;}
}
window.addEventListener('focus',()=>void followSource());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void followSource();});
setInterval(()=>void followSource(),4000);
action('sync-context',async()=>{
  if(!model||busy)return;
  busy=true;$('sync-context').dataset.syncing='';refreshStatus();
  try {
    const {changed,pending_count}=await api('/api/context/sync',{method:'POST'});
    contextStatus(`${t(changed?'已同步':'已是最新')} · ${pending_count?t('{0} 页待复核',pending_count):t('无待复核页')}`);
  } catch(e){contextStatus(t('同步失败：{0}', e.message),true);}
  finally {busy=false;delete $('sync-context').dataset.syncing;refreshStatus();}
});
try {
  updateCatalog(await api('/api/manifest'));
  if(catalog.studio_version)$('studio-version').textContent=`v${catalog.studio_version}`;
  for(const side of panelSides) {
    let open=true;
    try {
      open=localStorage.getItem(panelKey(side))!=='closed';
      const saved=Number(localStorage.getItem(panelKey(`${side}:width`)));
      if(Number.isFinite(saved)&&saved>0)panelWidths[side]=saved;
    }catch{}
    setPanel(side,open,false);
  }
  restoreOutlineSections();
  restorePropertyGroups();
  await openPage(pageList[0].id);
} catch(e) {banner(e.message);}
