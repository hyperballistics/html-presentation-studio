// Project one Studio object's text and range marks into an ephemeral editor document.
import {Schema,EditorState,EditorView,TextSelection,Plugin,Slice,Fragment,Decoration,DecorationSet} from './prosemirror.bundle.mjs';
import {isHexColor,textStyleSegments} from './model.mjs';

const schema=new Schema({nodes:{
  doc:{content:'inline*',attrs:{firstMode:{default:''}}},
  text:{group:'inline'},
  lineBreak:{inline:true,group:'inline',attrs:{value:{default:'\n'},mode:{default:''}},parseDOM:[{tag:'br'}],toDOM:()=>['br']},
},marks:{
  color:{attrs:{value:{}},toDOM:mark=>['span',{style:`color:${mark.attrs.value}`},0]},
  weight:{attrs:{value:{}},toDOM:mark=>['span',{style:`font-weight:${mark.attrs.value?700:400}`},0]},
}});
const readText=(doc,from=0,to=doc.content.size)=>doc.textBetween(from,to,'',node=>node.attrs.value);
const inlineNodes=(text,marks=[])=>text.split(/(\r\n|\r|\n)/).filter(Boolean).map(part=>
  /^\r?\n$|^\r$/.test(part)?schema.nodes.lineBreak.create({value:part},null,marks):schema.text(part,marks));
const listMode=mode=>mode==='number'||mode==='bullet';
export function editorDocument(object) {
  const modes=new Map((object.textList??[]).map(({at,mode})=>[at,mode]));
  let offset=0;
  const segments=textStyleSegments(object);
  return schema.nodes.doc.create({firstMode:modes.get(0)??''},segments.flatMap(({text,color,bold})=>{
    const marks=[];
    if(isHexColor(color))marks.push(schema.marks.color.create({value:color}));
    if(bold!==null)marks.push(schema.marks.weight.create({value:bold}));
    return inlineNodes(text,marks).map(node=>{
      offset+=node.isText?node.text.length:node.attrs.value.length;
      return node.isText?node:node.type.create({...node.attrs,mode:modes.get(offset)??''},null,node.marks);
    });
  }));
}
function lineBoundaries(doc) {
  const lines=[{pos:0,mode:doc.attrs.firstMode}];
  doc.forEach((node,offset)=>{
    if(!node.isText)lines.push({pos:offset+1,mode:node.attrs.mode});
  });
  return lines;
}
function listDecorations(state) {
  let ordinal=0,previous='';
  const markers=lineBoundaries(state.doc).flatMap(({pos,mode})=>{
    if(mode==='soft'){
      if(!previous)return [];
    }else{
      previous=listMode(mode)?mode:'';
      ordinal=mode==='number'?ordinal+1:0;
    }
    if(!previous)return [];
    const number=previous==='number', label=mode==='soft'?'':number?`${ordinal}.`:'•';
    return [Decoration.widget(pos,()=>{
      const marker=document.createElement('span');
      marker.className='inline-list-marker';
      if(number)marker.setAttribute('data-number','');
      marker.setAttribute('aria-hidden','true');
      marker.textContent=label;
      return marker;
    },{side:-1,key:`${previous}:${label}`})];
  });
  return DecorationSet.create(state.doc,markers);
}

export function editorTextFields(doc,object) {
  const next={...object,text:readText(doc)};
  if(next.href&&!next.text.trim())next.href='';
  delete next.textColors;
  delete next.textWeights;
  delete next.textList;
  const modes=[];
  if(doc.attrs.firstMode)modes.push({at:0,mode:doc.attrs.firstMode});
  let start=0;
  doc.forEach(node=>{
    const end=start+(node.isText?node.text.length:node.attrs.value.length);
    for(const mark of node.marks){
      const [key,property]=mark.type===schema.marks.color?['textColors','color']:['textWeights','bold'];
      const ranges=next[key]??=[];
      const last=ranges.at(-1), value=mark.attrs.value;
      if(last?.end===start&&last[property]===value)last.end=end;
      else ranges.push({start,end,[property]:value});
    }
    if(!node.isText&&node.attrs.mode)modes.push({at:end,mode:node.attrs.mode});
    start=end;
  });
  if(modes.length)next.textList=modes;
  return next;
}

export function mountRichText(element,object,offset,{change,selection,key,limit}) {
  const doc=editorDocument(object);
  // Studio uses UTF-16 offsets. Each line break occupies one editor position.
  let position=0, remaining=offset;
  doc.forEach(node=>{
    if(remaining<=0)return;
    const length=node.isText?node.text.length:node.attrs.value.length;
    position+=node.isText?Math.min(remaining,length):1;
    remaining-=length;
  });
  const view=new EditorView({mount:element},{
    state:EditorState.create({doc,selection:TextSelection.create(doc,position),plugins:[new Plugin({
      props:{decorations:listDecorations},
      filterTransaction(transaction){
        if(!transaction.docChanged)return true;
        const text=readText(transaction.doc);
        if(text.length<=2000&&!text.includes('\0'))return true;
        limit();return false;
      },
    })]}),
    dispatchTransaction(transaction){
      const state=view.state.apply(transaction);
      view.updateState(state);
      if(state.doc!==transaction.before)change(state.doc);
      else selection();
    },
    handleKeyDown(editor,event){
      if(editor.composing||event.isComposing)return false;
      const {state}=editor;
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='a'){
        editor.dispatch(state.tr.setSelection(TextSelection.create(state.doc,0,state.doc.content.size)));
        return true;
      }
      if(key(event))return true;
      if(event.key!=='Enter'&&event.key!=='Backspace')return false;
      const {from,to}=state.selection, lines=lineBoundaries(state.doc);
      const lineIndex=lines.findLastIndex(line=>line.pos<=from);
      let paragraph=lineIndex;
      while(paragraph>0&&lines[paragraph].mode==='soft')paragraph--;
      const {pos,mode}=lines[paragraph], next=lines[paragraph+1];
      const atListStart=listMode(mode)&&from===to&&from===pos;
      const exit=atListStart&&(event.key==='Backspace'||!event.shiftKey&&(next?next.pos-1===pos:pos===state.doc.content.size));
      if(exit){
        const tr=state.tr;
        if(pos===0)tr.setDocAttribute('firstMode','');
        else{
          const node=state.doc.nodeAt(pos-1);
          tr.setNodeMarkup(pos-1,undefined,{...node.attrs,mode:''},node.marks);
        }
        editor.dispatch(tr);
      }else{
        if(event.key!=='Enter')return false;
        const nextMode=listMode(mode)?(event.shiftKey?'soft':mode):'';
        editor.dispatch(state.tr.replaceSelectionWith(schema.nodes.lineBreak.create({mode:nextMode})).scrollIntoView());
      }
      return true;
    },
    handlePaste(editor,event){
      const text=event.clipboardData?.getData('text/plain');
      if(text){
        const {state}=editor, {selection}=state;
        const marks=state.storedMarks??selection.$from.marks();
        const lines=lineBoundaries(state.doc);
        let i=lines.findLastIndex(line=>line.pos<=selection.from);
        while(i>0&&lines[i].mode==='soft')i--;
        const {mode}=lines[i];
        const nodes=inlineNodes(text.replace(/\r\n?/g,'\n'),marks).map(node=>
          node.isText||!listMode(mode)?node:node.type.create({...node.attrs,mode},null,node.marks));
        editor.dispatch(state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes),0,0)).scrollIntoView());
      }
      return true;
    },
    handleDrop:()=>true,
  });
  return view;
}

export function richTextSelection(view) {
  const {doc,selection:{from,to}}=view.state;
  return {start:readText(doc,0,from).length,end:readText(doc,0,to).length};
}

export function syncRichText(view,object) {
  const doc=editorDocument(object);
  const {state}=view;
  if(doc.eq(state.doc))return;
  const {anchor,head}=state.selection;
  const transaction=state.tr.replaceWith(0,state.doc.content.size,doc.content).setDocAttribute('firstMode',doc.attrs.firstMode);
  transaction.setSelection(TextSelection.create(transaction.doc,Math.min(anchor,doc.content.size),Math.min(head,doc.content.size)));
  view.updateState(state.apply(transaction));
}
