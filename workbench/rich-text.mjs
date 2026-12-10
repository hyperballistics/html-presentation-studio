// Project one Studio object's text and range marks into an ephemeral editor document.
import {Schema,EditorState,EditorView,TextSelection,Plugin,Slice,Fragment} from './prosemirror.bundle.mjs';
import {isHexColor,textStyleSegments} from './model.mjs';

const schema=new Schema({nodes:{
  doc:{content:'inline*'},
  text:{group:'inline'},
  lineBreak:{inline:true,group:'inline',attrs:{value:{default:'\n'}},parseDOM:[{tag:'br'}],toDOM:()=>['br']},
},marks:{
  color:{attrs:{value:{}},toDOM:mark=>['span',{style:`color:${mark.attrs.value}`},0]},
  weight:{attrs:{value:{}},toDOM:mark=>['span',{style:`font-weight:${mark.attrs.value?700:400}`},0]},
}});
const readText=(doc,from=0,to=doc.content.size)=>doc.textBetween(from,to,'',node=>node.attrs.value);
const inlineNodes=(text,marks=[])=>text.split(/(\r\n|\r|\n)/).filter(Boolean).map(part=>
  /^\r?\n$|^\r$/.test(part)?schema.nodes.lineBreak.create({value:part},null,marks):schema.text(part,marks));

export function editorDocument(object) {
  return schema.nodes.doc.create(null,textStyleSegments(object).flatMap(({text,color,bold})=>{
    const marks=[];
    if(isHexColor(color))marks.push(schema.marks.color.create({value:color}));
    if(bold!==null)marks.push(schema.marks.weight.create({value:bold}));
    return inlineNodes(text,marks);
  }));
}

export function editorTextFields(doc,object) {
  const next={...object,text:readText(doc)};
  if(next.href&&!next.text.trim())next.href='';
  delete next.textColors;
  delete next.textWeights;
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
    start=end;
  });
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
      if(event.key!=='Enter')return false;
      editor.dispatch(state.tr.replaceSelectionWith(schema.nodes.lineBreak.create()).scrollIntoView());
      return true;
    },
    handlePaste(editor,event){
      const text=event.clipboardData?.getData('text/plain');
      if(text){
        const {state}=editor, {selection}=state;
        const marks=state.storedMarks??selection.$from.marks();
        const nodes=inlineNodes(text.replace(/\r\n?/g,'\n'),marks);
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
  const transaction=state.tr.replaceWith(0,state.doc.content.size,doc.content);
  transaction.setSelection(TextSelection.create(transaction.doc,Math.min(anchor,doc.content.size),Math.min(head,doc.content.size)));
  view.updateState(state.apply(transaction));
}
