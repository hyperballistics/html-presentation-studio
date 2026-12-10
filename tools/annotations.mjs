import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {fileState,publish,withWriteLock} from './storage.mjs';
import {httpError} from './workspace.mjs';

const objectId=/^[a-z][a-z0-9-]{0,59}$/;
const sourceRevision=/^sha256:[0-9a-f]{64}$/;
const reviewLimit=512_000;
const empty=()=>({version:1,threads:[]});
const bad=()=>httpError(400,'批注字段无效。');

function message(value,createdAt){
  if(typeof value!=='string'||value.length>2000||!value.trim()||value.includes('\0'))throw httpError(400,'批注或回复须为 1–2000 字符的纯文本。');
  return {id:randomUUID(),body:value.trim(),createdAt};
}

// Page IDs come from the manifest, never from the command body or a filename.
export async function pageAnnotations(workspace,pageId,command){
  if(!workspace.pages.has(pageId))throw httpError(404,'页面不存在。');
  const dir=await workspace.runtime('reviews'), path=join(dir,`${pageId}.json`);
  const read=async()=>{
    const file=await fileState(path);
    if(!file)return empty();
    if(Buffer.byteLength(file.text)>reviewLimit)throw new Error('批注存储文件过大。');
    const document=JSON.parse(file.text);
    if(document?.version!==1||!Array.isArray(document.threads))throw new Error('批注存储格式不受支持。');
    return document;
  };
  if(command===undefined)return read();
  return withWriteLock(dir,async()=>{
    const document=await read();
    const now=new Date().toISOString();
    if(command?.op==='add'){
      const {objectId:id,objectLabel,view,sourceRevision:revision}=command;
      if((id!==null&&(typeof id!=='string'||!objectId.test(id)))||
        (id===null?objectLabel!==null:typeof objectLabel!=='string'||!objectLabel.trim()||objectLabel.length>80||objectLabel.includes('\0'))||
        !['draft','source'].includes(view)||typeof revision!=='string'||!sourceRevision.test(revision))throw bad();
      const first=message(command.body,now);
      if(view==='source'){
        const current=await workspace.read(pageId);
        if(current.revision!==revision||(id!==null&&!current.model.objects.some(o=>o.id===id))){
          throw httpError(409,'批注的源版本或对象已变化，请重新打开该页后重试。');
        }
      }
      document.threads.push({id:randomUUID(),anchor:{pageId,objectId:id,objectLabel},
        base:{view,sourceRevision:revision},status:'open',statusUpdatedAt:now,messages:[first]});
    }else if(command?.op==='reply'||command?.op==='status'){
      const thread=document.threads.find(thread=>thread.id===command.id);
      if(!thread)throw httpError(404,'批注不存在。');
      if(command.op==='reply')thread.messages.push(message(command.body,now));
      else {
        if(!['open','resolved'].includes(command.status))throw bad();
        if(thread.status===command.status)return document;
        thread.status=command.status;thread.statusUpdatedAt=now;
      }
    }else throw bad();
    const bytes=JSON.stringify(document,null,2)+'\n';
    if(Buffer.byteLength(bytes)>reviewLimit)throw httpError(413,'当前页的批注存储已达上限。');
    await publish(path,bytes);
    return document;
  },()=>httpError(409,'批注正在保存，请稍后重试。'));
}
