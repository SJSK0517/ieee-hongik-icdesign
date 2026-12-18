import {mosLabel} from './mos.js';
import {instancePins,roleOf} from './edit.js';

export const kinds={block:'블록',inv:'인버터',tg:'Transmission Gate',latch:'D 래치',dff:'D 플립플롭'};
export const sides={left:'왼쪽',right:'오른쪽',top:'위',bottom:'아래'};
const palette={power:'#fb9c96',ground:'#8199b9',clock:'#c2a1ff',clock_b:'#ffbf70'};
const normal='#59e4c7';
const short=(str,length)=>str.length<=length?str:str.slice(0,length-1)+'…';
export function mosCount(c,lib){
  const cache=new Map();
  function count(name){
    if(cache.has(name))return cache.get(name);
    cache.set(name,0);
    const item=lib[name];
    const n=item?item.mos+item.children.reduce((a,i)=>a+count(i),0):0;
    cache.set(name,n);return n
  }
  return (c.instances||[]).reduce((n,i)=>n+count(i.cell),c.devices.length)
}

// Wires are already split at junctions. A crossover has no shared endpoint.
export function nets(c,lib){
  const roots=new Map(),names=new Map(),roles=new Map(),sizes=new Map(),ends=new Map();
  function root(p){
    let k=p;
    while(roots.has(k))k=roots.get(k);
    if(k!==p)roots.set(p,k);
    return k
  }
  for(const [x,y,u,v] of c.wires){
    const a=root([x,y].join()),b=root([u,v].join());
    if(a!==b)roots.set(a,b)
  }
  const key=(x,y)=>root([x,y].join());
  for(const pin of c.pins){
    const k=key(...pin.slice(-2));names.set(k,pin[0]);roles.set(k,roleOf(pin,c))
  }
  for(const [x,y,u,v] of c.wires){
    for(const p of [[x,y],[u,v]])sizes.set(p.join(),(sizes.get(p.join())||0)+1)
  }
  for(const item of c.instances||[]){
    for(const {x,y,role,name} of instancePins(item,lib)){
      const k=key(x,y);
      if(!ends.has(k))ends.set(k,[]);
      ends.get(k).push(item.name+'.'+name);
      if(!roles.has(k)&&role==='clock_b')roles.set(k,role)
    }
  }
  return {
    key,
    label:(x,y)=>names.get(key(x,y)),
    wired:(x,y)=>sizes.has([x,y].join()),
    color:(x,y)=>palette[roles.get(key(x,y))]||normal,
    name:(x,y,self)=>{
      const k=key(x,y);
      return names.get(k)||ends.get(k)?.find(p=>p!==self)||(sizes.has([x,y].join())?'내부 넷':'미배선')
    }
  }
}

// Draw in symbol coordinates. Mirror geometry while keeping every label upright.
export function artwork(cell,sym,instance,selected,k){
  if(!sym)return '';
  const {w,h,kind,ports}=sym,dir=instance?.flip?-1:1;
  const ink=selected?'#ffda79':kind==='tg'?'#66dfcc':kind==='inv'?'#bdaaff':'#87beff';
  const fill=selected?'#3a3322':'#14283e';
  const line=Math.min(4,Math.max(1.3,2/k));
  const label=(x,y,text,size=13,color='#e0f0ff',anchor='middle')=>
    '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" font-weight="600" fill="'+color+'">'+text+'</text>';
  const path=(d,color=ink,bg='none')=>'<path d="'+d+'" stroke="'+color+'" stroke-width="'+line+'" fill="'+bg+'" stroke-linejoin="round"/>';
  let b='<g><title>'+[instance?.name,cell,instance?.params&&mosLabel(instance.params)].filter(Boolean).join(' · ')+'</title>';
  const standard=ports.every(p=>['left','right'].includes(p.side)?p.y===0:p.x===0);
  if(kind==='inv'&&standard){
    b+='<g transform="scale('+dir+' 1)">';
    b+=path('M-'+w+' -'+h+' L'+(w-14)+' 0 L-'+w+' '+h+' Z',ink,fill);
    b+='<circle cx="'+(w-7)+'" cy="0" r="7" fill="#101a27" stroke="'+ink+'" stroke-width="'+line+'"/>';
    b+=path('M0 -'+h+' V-17 M0 '+h+' V17')+'</g>';
  }else{
    b+='<rect x="-'+w+'" y="-'+h+'" width="'+(2*w)+'" height="'+(2*h)+'" rx="5" fill="'+fill+'" stroke="'+ink+'" stroke-width="'+line+'"/>';
    if(kind==='tg'){
      b+=path('M-24 -22 L24 22 V-22 L-24 22 Z',ink,'#1c4450');
      b+=path('M-34 0 H-24 M24 0 H34 M0 -13 V-24 M0 13 V24');
      b+='<circle cx="0" cy="-10" r="3" stroke="'+ink+'" stroke-width="1.6" fill="'+fill+'"/>';
    }else if(instance?.params){
      const p=instance.params;
      b+=label(0,-9,cell.toUpperCase()+' ×'+p.nf,Math.min(19,Math.max(15,12/k)),ink);
      b+=label(0,21,'W '+p.w+'  L '+p.l,Math.min(16,Math.max(12,10/k)),'#c3d9ee');
    }else{
      const n=Math.max(7,Math.floor((w*2-55)/9));
      b+=label(0,4,short(cell,n),Math.min(19,Math.max(15,12/k)),ink);
      if(kind==='latch'||kind==='dff')b+=label(0,23,kind==='dff'?'DFF ↑':'LATCH',Math.min(14,Math.max(11,9/k)),'#90a9c5');
    }
  }
  if(instance)b+=label(-w,-h-10,short(instance.name,14),Math.min(17,Math.max(12,12/k)),ink,'start');
  for(const p of ports){
    const x=dir*p.x,y=p.y,ax=Math.min(w,Math.max(-w,x)),ay=Math.min(h,Math.max(-h,y));
    const color=palette[p.role]||'#c6e6ff';
    b+='<g><title>'+p.name+'</title>'+path('M'+x+' '+y+' L'+ax+' '+ay,color);
    const r=Math.min(5,Math.max(2.5,3.5/k));
    b+='<rect x="'+(x-r)+'" y="'+(y-r)+'" width="'+2*r+'" height="'+2*r+'" rx="1" fill="'+color+'"/>';
    const size=Math.min(15,Math.max(11,10.8/k));
    const vertical=y!==ay;
    if(kind==='inv'&&standard){
      if(vertical)b+=label(6,y>0?h-3:-h+10,short(p.name,6),size,color,'start');
      else if(!instance||k>1.2)b+=label(x,x<0?-7:-12,short(p.name,6),size,color,x>0?'start':'end')
    }else if(vertical)b+=label(x,y<0?-h+17:h-9,short(p.name,Math.max(4,Math.floor(72/size))),size,color);
    else b+=label(x<0?-w+8:w-8,y+4,short(p.name,5),size,color,x<0?'start':'end');
    b+='</g>'
  }
  return b+'</g>'
}
