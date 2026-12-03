import {fileURLToPath} from 'node:url';
import {openWorkspace} from './workspace.mjs';
import {openSop} from './sop.mjs';
import {refuseLegacy} from './sop-policy.mjs';
import {updateContext} from './context.mjs';

try{
  const [mode,id,...extra]=process.argv.slice(2);
  if(!(((mode==='check'||mode==='sync')&&id===undefined)||(mode==='review'&&id&&!extra.length)))
    throw new Error('用法：npm run context -- check | sync | review <页ID>');
  const root=fileURLToPath(new URL('..',import.meta.url)), ws=await openWorkspace(root);
  const sop=mode==='sync'?await openSop(root):null;
  let result;
  try{
    const run=current=>updateContext(current,{check:mode==='check'});
    if(sop)result=await sop.run(run);
    else if(mode==='check')result=await run(ws);
    else result=await ws.legacyWrite(async current=>{
      if(mode==='review'){
        const page=current.pages.get(id);
        if(!page)throw new Error('复核页不存在。');
        try{await refuseLegacy(root,[page.section]);}
        catch(error){if(error.status===403)throw new Error('受控页请在「任务与审阅」确认本页叙事。');throw error;}
      }
      return updateContext(current,{review:mode==='review'?id:undefined});
    });
  }finally{sop?.close();}
  if(!result.current){
    console.error('页面事实索引缺失或过期。请运行 npm run context -- sync，再读索引。');
    process.exitCode=1;
  }else{
    if(mode==='review')console.log(`已记录逐页叙事复核：${id}`);
    console.log(`${result.changed?'已更新':'已是最新'}：.runtime/context/PAGE-FACTS.md`);
  }
  console.log(result.pending.length?`待复核（${result.pending.length}）：${result.pending.join('、')}`:'无待复核页面。');
}catch(e){console.error(e.message);process.exitCode=1;}
