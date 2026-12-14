import {setLanguage} from './locale.mjs';

const key='html-studio:settings:v1';
const defaults={autosave:true,period:30,dark:false,language:'zh-CN'};
const get=id=>document.getElementById(id);
function read() {
  try {
    const value=JSON.parse(localStorage.getItem(key));
    if(value&&typeof value==='object')return {
      autosave:value.autosave!==false,
      period:[10,30,60,300].includes(value.period)?value.period:defaults.period,
      dark:value.dark===true,
      language:['zh-CN','zh-Hant','en'].includes(value.language)?value.language:defaults.language,
    };
  }catch{}
  return {...defaults};
}

export function mountSettings(onChange) {
  const settings=read();
  const logo=get('studio-settings-toggle'), card=get('studio-settings');
  const autosave=get('settings-autosave'), period=get('settings-period'), dark=get('settings-dark'), language=get('settings-language');
  function apply(){
    autosave.checked=settings.autosave;
    period.value=String(settings.period);period.disabled=!settings.autosave;
    dark.checked=settings.dark;language.value=settings.language;
    document.documentElement.toggleAttribute('data-studio-dark',settings.dark);
    setLanguage(settings.language);
  }
  function set(name,value) {
    settings[name]=value;
    try{localStorage.setItem(key,JSON.stringify(settings));}catch{}
    apply();onChange(name);
  }
  autosave.onchange=()=>set('autosave',autosave.checked);
  period.onchange=()=>set('period',Number(period.value));
  dark.onchange=()=>set('dark',dark.checked);
  language.onchange=()=>set('language',language.value);
  const position=()=>{
    const rect=logo.getBoundingClientRect();
    card.style.setProperty('--settings-x',`${rect.left}px`);
    card.style.setProperty('--settings-y',`${rect.bottom+8}px`);
  };
  if('popover' in HTMLElement.prototype){
    card.addEventListener('beforetoggle',e=>{if(e.newState==='open')position();});
    window.addEventListener('resize',()=>{if(card.matches(':popover-open'))position();});
  }else{
    card.hidden=true;
    const show=open=>{
      if(open)position();
      card.hidden=!open;logo.setAttribute('aria-expanded',String(open));
    };
    logo.setAttribute('aria-controls',card.id);show(false);
    logo.addEventListener('click',()=>show(card.hidden));
    document.addEventListener('pointerdown',e=>{if(!card.contains(e.target)&&!logo.contains(e.target))show(false);});
    document.addEventListener('keydown',e=>{
      if(!card.hidden&&e.key==='Escape'){e.preventDefault();show(false);logo.focus();}
    });
    window.addEventListener('resize',()=>{if(!card.hidden)position();});
  }
  apply();
  return settings;
}
