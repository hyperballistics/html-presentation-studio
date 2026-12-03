import {realpath} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileState} from './storage.mjs';

export const policyName='.studio-sop.json';
export async function sopPolicy(root){
  const file=resolve(root,policyName), entry=await fileState(file);
  if(!entry){
    // A removed policy must not reopen old write endpoints after an interrupted migration.
    if(await fileState(resolve(root,'.runtime/sop-enabled')))throw new Error('Studio SOP 策略缺失，受控工作区暂停写入。');
    return null;
  }
  if(await realpath(file)!==file)throw new Error('Studio SOP 策略路径无效。');
  const data=JSON.parse(entry.text);
  if(data?.version!==1||!record(data.batches)||!record(data.tasks))throw new Error('Studio SOP 策略无效。');
  if(Object.hasOwn(data,'sections')){
    const sections=data.sections;
    if(!Array.isArray(sections)||!sections.length||new Set(sections).size!==sections.length||
      sections.some(id=>typeof id!=='string'||!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id))||
      Object.values(data.batches).some(batch=>!sections.includes(batch?.section))){
      throw new Error('Studio SOP 章节范围无效。');
    }
  }
  return data;
}
export const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export async function refuseLegacy(root, sections){
  const policy=await sopPolicy(root);
  if(policy&&(!policy.sections||!sections||sections.some(id=>policy.sections.includes(id))))throw Object.assign(new Error('此工作区已启用 Studio SOP。请使用受控任务入口。'),{status:403});
}
