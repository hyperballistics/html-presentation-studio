import {pageSize,endpointPoint,arrowRoute,styleLimits} from './model.mjs';

const limit=(v,min,max)=>Math.min(max,Math.max(min,v));
const int=(v,min,max)=>Math.round(limit(v,min,max));
// Anchor at the top-left. Clamp one scale before rounding either axis.
export function resizePicture(o,dimensions,size,reference=o){
  const maxW=size.w-o.x, maxH=size.h-o.y;
  const {w=o.w,h=o.h}=dimensions;
  if(o.imageFit==='stretch')return {w:int(w,24,maxW),h:int(h,24,maxH)};
  const {w:baseW,h:baseH}=reference;
  const requested=dimensions.w===undefined?h/baseH:dimensions.h===undefined?w/baseW:
    (w*baseW+h*baseH)/(baseW**2+baseH**2);
  const scale=limit(requested,Math.max(24/baseW,24/baseH),Math.min(maxW/baseW,maxH/baseH));
  return {w:int(baseW*scale,24,maxW),h:int(baseH*scale,24,maxH)};
}
export const rectBetween = (a,b) => ({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)});
const line = (o,objects) => [endpointPoint(o.from,objects),endpointPoint(o.to,objects)];
const bounds = (o,objects) => o.type==='arrow'?rectBetween(...line(o,objects)):o;
export function selectionBounds(objects,ids){
  const selected=objects.filter(o=>ids.has(o.id)).map(o=>bounds(o,objects));
  if(!selected.length)return null;
  const x=Math.min(...selected.map(r=>r.x)),y=Math.min(...selected.map(r=>r.y));
  return {x,y,w:Math.max(...selected.map(r=>r.x+r.w))-x,h:Math.max(...selected.map(r=>r.y+r.h))-y};
}

// Selected-object alignment keeps its legacy behavior of aligning members within a lone group.
export function alignmentUnits(model,ids,{splitSingleGroup=true}={}){
  const groups=(model.groups??[]).filter(g=>g.every(id=>ids.has(id)));
  const units=splitSingleGroup&&groups.length===1&&groups[0].length===ids.size?[]:groups.map(g=>new Set(g));
  const grouped=new Set(units.flatMap(unit=>[...unit]));
  for(const id of ids)if(!grouped.has(id))units.push(new Set([id]));
  return units.map(unit=>new Set(model.objects.filter(o=>unit.has(o.id)&&
    (o.type!=='arrow'||[o.from,o.to].every(p=>!p.target||unit.has(p.target)))).map(o=>o.id))).filter(unit=>unit.size);
}
const alignment={left:['x','w',0],center:['x','w',.5],right:['x','w',1],top:['y','h',0],middle:['y','h',.5],bottom:['y','h',1]};
export function alignSelection(model,ids,mode,target='selection'){
  if(!Object.hasOwn(alignment,mode)||!['page','selection'].includes(target))return model.objects;
  const toPage=target==='page', units=alignmentUnits(model,ids,{splitSingleGroup:!toPage});
  if(units.length<(toPage?1:2))return model.objects;
  const [axis,size,ratio]=alignment[mode];
  const frames=units.map(unit=>selectionBounds(model.objects,unit));
  const start=toPage?0:Math.min(...frames.map(r=>r[axis]));
  const end=toPage?pageSize(model.format)[size]:Math.max(...frames.map(r=>r[axis]+r[size]));
  const offsets=frames.map(r=>Math.round(start+(end-start-r[size])*ratio-r[axis]));
  return moveUnits(model.objects,axis,units,offsets);
}

export function distributeSelection(model,ids,axis){
  if(axis!=='x'&&axis!=='y')return model.objects;
  const units=alignmentUnits(model,ids,{splitSingleGroup:false});
  if(units.length<3)return model.objects;
  const size=axis==='x'?'w':'h';
  const items=units.map(unit=>({unit, ...selectionBounds(model.objects,unit)}))
    .sort((a,b)=>a[axis]-b[axis]||a[size]-b[size]);
  const start=items[0][axis], last=items.at(-1), end=last[axis]+last[size];
  const total=items.reduce((sum,item)=>sum+item[size],0);
  if(end-start<total||items.some(item=>item[axis]+item[size]>end))return model.objects;
  const gap=(end-start-total)/(items.length-1);
  let cursor=start;
  const offsets=items.map((item,i)=>{
    const delta=i===0||i===items.length-1?0:Math.round(cursor)-item[axis];
    cursor+=item[size]+gap;
    return delta;
  });
  return moveUnits(model.objects,axis,items.map(item=>item.unit),offsets);
}

function moveUnits(objects,axis,units,offsets){
  const moves=new Map();
  units.forEach((unit,i)=>{if(offsets[i])for(const id of unit)moves.set(id,offsets[i]);});
  const move=(p,delta)=>({...p,[axis]:p[axis]+delta});
  return moves.size?objects.map(o=>{
    const delta=moves.get(o.id);
    if(!delta)return o;
    if(o.type!=='arrow')return move(o,delta);
    return {...o,from:o.from.target?o.from:move(o.from,delta),to:o.to.target?o.to:move(o.to,delta)};
  }):objects;
}

// Use the raw drag position, not the previous snapped preview, so the pointer stays anchored.
// A wider release threshold prevents an acquired guide from flickering near the boundary.
export function snapMove(model,ids,frame,{dx,dy},scale,locked={}){
  const page=pageSize(model.format), stationary=model.objects.filter(o=>!ids.has(o.id)&&o.type!=='arrow');
  const guides={}, change={dx,dy,guides};
  for(const [axis,size,delta] of [['x','w','dx'],['y','h','dy']]){
    const max=page[size]-frame[size], origin=limit(frame[axis]+change[delta],0,max);
    const references=[0,page[size]/2,page[size],...stationary.flatMap(r=>[r[axis],r[axis]+r[size]/2,r[axis]+r[size]])];
    let best;
    for(const ref of references)for(const offset of [0,frame[size]/2,frame[size]]){
      const target=ref-offset, retained=ref===locked[axis], distance=Math.abs(target-origin)*scale;
      if(target<0||target>max||distance>(retained?8:6))continue;
      if(!best||(retained&&!best.retained)||(retained===best.retained&&distance<best.distance))best={ref,target,retained,distance};
    }
    if(best){change[delta]=Math.round(best.target)-frame[axis];guides[axis]=best.ref;}
  }
  return change;
}

// Clip the segment to both axes; the SVG overlay itself covers the entire slide.
function segmentHits([a,b],r){
  let lo=0,hi=1;
  for(const [axis,size] of [['x','w'],['y','h']]){
    const d=b[axis]-a[axis], start=r[axis]-a[axis], end=start+r[size];
    if(!d){if(start>0||end<0)return false;continue;}
    lo=Math.max(lo,Math.min(start/d,end/d));hi=Math.min(hi,Math.max(start/d,end/d));
    if(lo>hi)return false;
  }
  return true;
}
function arrowHits(o,objects,r){
  const {points}=arrowRoute(o,objects);
  return points.slice(1).some((p,i)=>segmentHits([points[i],p],r));
}
export function boxHits(objects,r){
  return objects.filter(o=>o.type==='arrow'?arrowHits(o,objects,r):
    o.x<r.x+r.w&&o.x+o.w>r.x&&o.y<r.y+r.h&&o.y+o.h>r.y).map(o=>o.id);
}

// Keep all freely positioned parts in bounds; attached endpoints follow their target even when it is not selected.
export function transformSelection(objects,ids,{dx=0,dy=0,ratio=1,scaleX,scaleY}={},frame=selectionBounds(objects,ids),size=pageSize()){
  const {w:width,h:height}=size;
  if(!frame)return objects;
  let minX=.01,minY=.01;
  for(const o of objects)if(ids.has(o.id)&&o.type!=='arrow'){
    minX=Math.max(minX,24/o.w);minY=Math.max(minY,24/o.h);
  }
  const maxX=frame.w?(width-frame.x)/frame.w:Infinity, maxY=frame.h?(height-frame.y)/frame.h:Infinity;
  const proportional=scaleX===undefined&&scaleY===undefined;
  const s=proportional?limit(ratio,Math.max(minX,minY),Math.min(maxX,maxY)):1;
  const sx=proportional?s:frame.w?limit(scaleX??1,minX,maxX):1;
  const sy=proportional?s:frame.h?limit(scaleY??1,minY,maxY):1;
  const x=int(frame.x+dx,0,width-Math.round(frame.w*sx)),y=int(frame.y+dy,0,height-Math.round(frame.h*sy));
  // Independent axes change boxes, not font sizes, stroke weights or bitmap fit modes.
  return mapSelection(objects,ids,frame,size,sx,sy,s,x,y);
}

// A page-format change fits the content from the paper’s top-left corner. A paste fits just
// the copied group, preserves its offset when possible, and relocates free endpoints.
export function fitToPage(objects,ids,size,{frame=selectionBounds(objects,ids),offset=0}={}){
  if(!frame)return objects;
  const {w,h}=size, s=Math.min(1,frame.w?w/frame.w:1,frame.h?h/frame.h:1);
  const origin=(start,max)=>int(start+(offset>0&&start===max?-offset:offset),0,max);
  return mapSelection(objects,ids,frame,size,s,s,s,origin(frame.x,w-Math.round(frame.w*s)),origin(frame.y,h-Math.round(frame.h*s)));
}
function mapSelection(objects,ids,frame,{w:width,h:height},sx,sy,s,x,y){
  if(sx===1&&sy===1&&x===frame.x&&y===frame.y)return objects;
  const px=n=>x+Math.round((n-frame.x)*sx),py=n=>y+Math.round((n-frame.y)*sy);
  const end=p=>p.target?p:{x:px(p.x),y:py(p.y)};
  return objects.map(o=>{
    if(!ids.has(o.id))return o;
    if(o.type==='arrow')return {...o,from:end(o.from),to:end(o.to),strokeWidth:int(o.strokeWidth*s,1,styleLimits.strokeWidth)};
    const left=px(o.x),top=py(o.y),w=Math.max(24,px(o.x+o.w)-left),h=Math.max(24,py(o.y+o.h)-top);
    const next={...o,x:Math.min(left,width-w),y:Math.min(top,height-h),w,h,
      size:int(o.size*s,10,160),inset:int(o.inset*s,0,80),radius:int(o.radius*s,0,styleLimits.radius)};
    if(o.borderWidth!==undefined)next.borderWidth=int(o.borderWidth*s,0,styleLimits.borderWidth);
    return next;
  });
}
