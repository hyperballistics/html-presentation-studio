import {resolve} from 'node:path';
import {realpath} from 'node:fs/promises';
import {renderHTML} from '../workbench/model.mjs';
import {fileState} from './storage.mjs';
import {parseStoryline} from './storyline.mjs';
import {httpError,revision} from './workspace.mjs';
import {record} from './sop-policy.mjs';

const field=text=>text.replaceAll('&','&amp;').replaceAll('|','&#124;').replace(/[\r\n]/g,' ');
const fullOrder=manifest=>manifest.sections.flatMap(section=>section.pages.map(page=>page.id));
export async function planStructure(ws, batch, plan){
  const blocked=message=>httpError(409,message);
  const story=(await fileState(resolve(ws.root,'STORYLINE.md')))?.text;
  if(story===undefined||revision(story)!==plan.story||revision(ws.manifestText)!==plan.manifest)throw blocked('大纲或叙事已变化，结构计划需要复核。');
  const manifest=JSON.parse(ws.manifestText), section=manifest.sections.find(section=>section.id===batch.section);
  if(!section||!Array.isArray(plan.order)||!Array.isArray(plan.add??[]))throw blocked('结构计划缺分节、新页或页序。');
  const oldIds=fullOrder(manifest), existing=new Map(section.pages.map(page=>[page.id,page]));
  const {rows,start,end,newline}=parseStoryline(story,oldIds);
  const fragments=new Map(rows.map(row=>[row[1],row[0]]));
  const files=[];
  for(const {model,narrative} of plan.add??[]){
    const id=model?.id;
    if(!/^[a-z][a-z0-9-]{0,59}$/.test(id)||oldIds.includes(id)||existing.has(id)||typeof narrative!=='string'||!narrative.trim())throw blocked('结构计划的新页或叙事无效。');
    const parent=`sections/${section.id}/pages`, file=`${parent}/${id}.html`;
    if(await realpath(resolve(ws.root,parent))!==resolve(ws.root,parent)||await fileState(resolve(ws.root,file)))throw blocked(`新页路径不可用：${id}。`);
    const afterText=renderHTML(model);
    files.push({file,before:null,after:revision(afterText),afterText});
    fragments.set(id,`| \`${id}\` | ${field(model.title)} | ${field(narrative)} |`);
    existing.set(id,{id,title:model.title,file});
  }
  if(plan.order.length!==existing.size||new Set(plan.order).size!==existing.size||plan.order.some(id=>!existing.has(id)))throw blocked('整批页序须覆盖当前分节和全部预登记新页。');
  section.pages=plan.order.map(id=>existing.get(id));
  const narratives=plan.narratives??{};
  if(!record(narratives))throw blocked('叙事计划无效。');
  for(const [id,{title,description}={}] of Object.entries(narratives)){
    if(!existing.has(id)||(batch.pages&&!batch.pages.includes(id))||typeof title!=='string'||!title.trim()||typeof description!=='string'||!description.trim())throw blocked('叙事计划含批次外页面或空字段。');
    fragments.set(id,`| \`${id}\` | ${field(title)} | ${field(description)} |`);
  }
  const nextOrder=fullOrder(manifest);
  const nextStory=story.slice(0,start)+nextOrder.map(id=>fragments.get(id)).join(newline)+story.slice(end);
  parseStoryline(nextStory,nextOrder);
  const nextManifest=nextOrder.every((id,index)=>id===oldIds[index])&&nextOrder.length===oldIds.length
    ?ws.manifestText:JSON.stringify(manifest,null,2)+'\n';
  for(const [file,beforeText,afterText] of [['STORYLINE.md',story,nextStory],['deck.manifest.json',ws.manifestText,nextManifest]]){
    if(beforeText!==afterText)files.push({file,before:revision(beforeText),after:revision(afterText),afterText});
  }
  return files;
}
