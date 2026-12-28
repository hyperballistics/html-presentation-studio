import {randomUUID} from 'node:crypto';
import {link,mkdir,realpath,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileState,publish} from './storage.mjs';
import {parseStoryline} from './storyline.mjs';
import {refreshContext} from './context.mjs';
import {refuseLegacy} from './sop-policy.mjs';
import {httpError,openWorkspace,revision} from './workspace.mjs';
import {defaults,pageSize,renderHTML,THEME,validatePageBands} from '../workbench/model.mjs';

const newPageModel=(id,title,format)=>({id,title,background:THEME.paper,notes:'',...(format?{format}:{}),objects:[
  {...defaults,id:'page-heading',type:'text',x:70,y:60,w:pageSize(format).w-140,h:100,text:title,size:54,color:THEME.title,bold:true},
]});
const pageIds=manifest=>manifest.sections.flatMap(section=>section.pages.map(page=>page.id));
function reorderStoryline(text,previous,next,newPage) {
  const {rows,start,end,newline}=parseStoryline(text,previous);
  const byId=new Map(rows.map(m=>[m[1],m[0]]));
  if(newPage){
    const title=newPage.title.replaceAll('&','&amp;').replaceAll('|','&#124;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    byId.set(newPage.id,`| \`${newPage.id}\` | ${title} | 新建页，待补叙事作用和承接。 |`);
  }
  return text.slice(0,start)+next.map(id=>byId.get(id)).join(newline)+text.slice(end);
}

export const changeOutline=(workspace,match,body)=>writeOutline(workspace,match,body);
export function addPageWithId(workspace,section,id,title) {
  if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,59}$/.test(id))throw httpError(400,'页面 ID 无效。');
  return writeOutline(workspace,undefined,{op:'add-page',section,title},id);
}

async function writeOutline(workspace,match,body,explicitId) {
  const conflict=()=>httpError(412,'大纲或叙事索引已更新，未覆盖。请刷新工作台后重试。');
  return workspace.legacyWrite(async ws=>{
    const manifest=JSON.parse(ws.manifestText), previous=pageIds(manifest), op=body?.op;
    const bands=op==='page-bands';
    const batch=op==='move-pages', moving=batch||op==='move-page';
    const from=previous.indexOf(body?.first), to=previous.indexOf(body?.last);
    const range=batch&&from>=0&&to>=from?previous.slice(from,to+1):[];
    const touched=[body?.section];
    if(moving)touched.push(body?.target_section);
    for(const id of range)touched.push(ws.pages.get(id).section);
    await refuseLegacy(ws.root,bands?undefined:touched);
    if(!explicitId&&match!==`"${revision(ws.manifestText)}"`)throw conflict();
    const section=manifest.sections.find(s=>s.id===body?.section);
    if(!moving&&!bands&&!['add-section','rename-section','remove-section','add-page','remove-page'].includes(op))throw httpError(400,'大纲操作无效。');
    if(op!=='add-section'&&!batch&&!bands&&!section)throw httpError(404,'分节不存在。');
    let title, added, removed, inheritedFormat, newSection, affected=section?.id;
    const relocated=[];
    if(['add-section','rename-section','add-page'].includes(op)){
      title=typeof body.title==='string'?body.title.trim():'';
      if(!title||title.length>80||/[\x00-\x1f\x7f]/.test(title))throw httpError(400,'名称须为 1–80 字，不能换行。');
    }
    switch(op){
      case 'page-bands': {
        let next;
        try{next=validatePageBands(body.pageBands);}catch(e){throw httpError(400,e.message);}
        if(!next.header.text&&!next.footer.text)delete manifest.pageBands;
        else manifest.pageBands=next;
        if(JSON.stringify(manifest.pageBands)===JSON.stringify(ws.manifest.pageBands))return {workspace:ws};
        break;
      }
      case 'add-section': {
        affected=`section-${randomUUID()}`;
        newSection={id:affected,title,context:`sections/${affected}/section.md`,pages:[]};
        manifest.sections.push(newSection);break;
      }
      case 'rename-section': if(section.title===title)return {workspace:ws,affected};else {section.title=title;break;}
      case 'remove-section':
        if(section.pages.length)throw httpError(409,'只能移除空分节。');
        manifest.sections.splice(manifest.sections.indexOf(section),1);break;
      case 'add-page': {
        const id=explicitId??`page-${randomUUID()}`;
        const file=`sections/${section.id}/pages/${id}.html`;
        const existing=ws.pages.get(id);
        if(existing){
          if(!explicitId||existing.file!==file||existing.title!==title)throw httpError(409,'页面 ID 已被占用。');
          return {workspace:ws,affected:id,created:false};
        }
        const neighbor=section.pages.at(-1)?.id??previous[0];
        inheritedFormat=(await ws.read(neighbor)).model.format;
        added={id,title,file};
        const after=typeof body.after_page==='string'?section.pages.findIndex(page=>page.id===body.after_page):-1;
        if(body.after_page!==undefined&&after<0)throw httpError(404,'插入位置不在该分节。');
        section.pages.splice(after<0?section.pages.length:after+1,0,added);affected=id;break;
      }
      case 'remove-page': {
        const index=section.pages.findIndex(p=>p.id===body.page);
        if(index<0)throw httpError(404,'页面不在该分节。');
        if(previous.length===1)throw httpError(409,'至少保留一页，不能删除最后一页。');
        removed=await ws.read(body.page);
        affected=body.page;
        section.pages.splice(index,1);break;
      }
      case 'move-page':
      case 'move-pages': {
        const destination=body.target_section===undefined?section:manifest.sections.find(s=>s.id===body.target_section);
        if(!destination)throw httpError(404,'目标分节不存在。');
        const ids=new Set(batch?range:section.pages.filter(p=>p.id===body.page).map(p=>p.id));
        const append=body.target===null;
        if(!ids.size||(!append&&!destination.pages.some(p=>p.id===body.target))||typeof body.after!=='boolean'){
          throw httpError(400,'页面或插入位置无效。');
        }
        affected=ids.values().next().value;
        if(ids.has(body.target))return {workspace:ws,affected};
        const selected=[], destinationOrder=destination.pages.map(p=>p.id);
        for(const entry of manifest.sections){
          entry.pages=entry.pages.filter(page=>{
            if(!ids.has(page.id))return true;
            selected.push(page);
            if(entry!==destination){
              page.file=`sections/${destination.id}/pages/${page.id}.html`;
              relocated.push({id:page.id,target:resolve(ws.root,page.file)});
            }
            return false;
          });
        }
        const index=append?destination.pages.length:destination.pages.findIndex(p=>p.id===body.target)+Number(body.after);
        destination.pages.splice(index,0,...selected);
        if(!relocated.length&&destination.pages.every((page,i)=>page.id===destinationOrder[i]))return {workspace:ws,affected};
        break;
      }
    }
    const history=await ws.runtime('history');
    const backup=(kind,text,extension)=>publish(resolve(history,`${kind}.${revision(text).slice(7)}.${extension}`),text,{immutable:true});
    const storylinePath=resolve(ws.root,'STORYLINE.md');
    let story, nextStory;
    if(added||removed||moving){
      story=(await fileState(storylinePath))?.text;
      if(!story)throw httpError(409,'缺少 STORYLINE.md，未更新页码。');
      nextStory=reorderStoryline(story,previous,pageIds(manifest),added);
      await backup('storyline',story,'md');
    }
    await backup('manifest',ws.manifestText,'json');
    if(newSection){
      const sections=resolve(ws.root,'sections'), dir=resolve(sections,newSection.id);
      if(await realpath(sections)!==sections)throw httpError(409,'分节目录已变化。');
      await mkdir(dir);await mkdir(resolve(dir,'pages'));
      await publish(resolve(ws.root,newSection.context),'# 分节说明\n',{immutable:true});
    }
    if(added){
      const pages=resolve(ws.root,'sections',section.id,'pages');
      if(await realpath(pages)!==pages)throw httpError(409,'页面目录已变化。');
      const target=resolve(ws.root,added.file), html=renderHTML(newPageModel(added.id,title,inheritedFormat));
      // An identical unregistered page can be adopted on a CLI retry; never replace other bytes.
      await publish(target,html,{immutable:true});
      if((await fileState(target))?.text!==html)throw conflict();
    }
    if(removed)await ws.backup(removed);
    const checkFile=async(path,expected)=>{
      if(await realpath(path)!==path)throw conflict();
      const state=await fileState(path);
      if(!state||revision(state.text)!==expected)throw conflict();
    };
    const nextManifest=JSON.stringify(manifest,null,2)+'\n';
    const linked=[], unlinked=[];
    let storyPublished=false, manifestPublished=false;
    try {
      if(relocated.length){
        const sectionDir=resolve(ws.root,'sections',body.target_section), pagesDir=resolve(sectionDir,'pages');
        if(await realpath(sectionDir)!==sectionDir)throw httpError(409,'目标分节目录已变化。');
        await mkdir(pagesDir,{recursive:true});
        if(await realpath(pagesDir)!==pagesDir)throw httpError(409,'目标页面目录已变化。');
        for(const {id,target} of relocated){
          const source=await ws.read(id);
          await ws.backup(source);
          const {full}=source.page, expected=source.revision;
          await checkFile(full,expected);
          // Keep the original inode, including its timestamp, and never replace a destination file.
          try{await link(full,target);}
          catch(e){if(e.code==='EEXIST')throw httpError(409,'目标分节已有同名文件，未移动页面。');throw e;}
          linked.push({full,target,expected});
          await checkFile(target,expected);
        }
      }
      if(nextStory!==undefined){
        await publish(storylinePath,nextStory,{expected:story,onConflict:conflict});
        storyPublished=true;
      }
      await publish(ws.manifestPath,nextManifest,{expected:ws.manifestText,onConflict:conflict});
      manifestPublished=true;
      // Retain the original path until the new registration is durable.
      for(const entry of linked){
        await checkFile(entry.target,entry.expected);
        await checkFile(entry.full,entry.expected);
        await unlink(entry.full);
        unlinked.push(entry);
      }
      if(removed){
        await checkFile(removed.page.full,removed.revision);
        await unlink(removed.page.full);
      }
    }catch(e){
      for(const {full,target,expected} of unlinked){
        await checkFile(target,expected);
        await link(target,full);
      }
      if(manifestPublished)await publish(ws.manifestPath,ws.manifestText,{expected:nextManifest,onConflict:conflict});
      if(storyPublished)await publish(storylinePath,story,{expected:nextStory,onConflict:conflict});
      for(const {target,expected} of linked){
        await checkFile(target,expected);
        await unlink(target);
      }
      throw e;
    }
    const next=await openWorkspace(ws.root);
    return {workspace:next,affected,created:!!added,context_synced:await refreshContext(()=>next)};
  });
}
