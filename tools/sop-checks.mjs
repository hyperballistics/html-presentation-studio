import {isDeepStrictEqual} from 'node:util';
import {revealStep} from '../workbench/model.mjs';

export function checkFor(rule,models){
  const read=(page,target,field)=>{
    const model=models.get(page);
    if(!model)return undefined;
    const object=target==='$page'?model:model.objects.find(object=>object.id===target);
    return object&&Object.hasOwn(object,field)?object[field]:undefined;
  };
  const {kind,page,target,field,consumers=[],source,id}=rule;
  const row={id,kind,source,page,target,field,consumers,status:'pending',expected:rule.expected,observed:null};
  if(rule.when){
    const condition=read(rule.when.page??page,rule.when.target,rule.when.field);
    if(condition===undefined)return {...row,reason:'无法核实例外的适用条件'};
    if(!isDeepStrictEqual(condition,rule.when.equals))return {...row,status:'n/a',reason:'条件不适用',observed:condition};
  }
  if(kind==='human'||kind==='model')return {...row,reason:'待提交带定位的审阅证据'};
  let observed;
  if(kind==='field')observed=read(page,target,field);
  else if(kind==='equal'){
    observed=read(page,target,field);
    row.expected=read(rule.peer.page,rule.peer.target,rule.peer.field);
  }else if(kind==='contains'){
    observed=read(page,target,field);
    const missing=typeof observed==='string'&&Array.isArray(rule.expected)?rule.expected.filter(fragment=>!observed.includes(fragment)):rule.expected;
    return {...row,observed:observed??null,missing,status:Array.isArray(missing)&&missing.length===0?'pass':'fail'};
  }else if(kind==='reveal'){
    const model=models.get(page);
    if(model?.objects.some(object=>object.id===target)){
      const index=(model.clickReveal??[]).map(revealStep).findIndex(step=>step.ids.includes(target));
      observed=index+1;
    }
  }else throw new Error(`未知检查类型 ${kind}`);
  return {...row,observed:observed??null,status:observed!==undefined&&row.expected!==undefined&&isDeepStrictEqual(row.expected,observed)?'pass':'fail'};
}
