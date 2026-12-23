import {atSignal,crossings,difference,points,windowFor} from './wave.js';

const $=id=>document.getElementById(id);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const keys=['a','b'],ink={a:'#64e7ff',b:'#ffcb71',hover:'#bdccdc'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt=(v,digits=4)=>v==null?'—':String(+v.toFixed(digits));
const volts=v=>v==null?'—':v.toFixed(4);
const diff=(a,b)=>a==null||b==null?null:b-a;

// Positions of A/B use the displayed axis, including signed ps in Setup/Hold.
// The viewport (lo, span) is always relative to the start of that axis.
export function createWaveView(svg,draw){
 const overview=$('waveOverview'),controls=$('waveControls'),select=$('crossSignal');
 const inputs={a:$('cursorA'),b:$('cursorB')};
 const overviewCache=new WeakMap(),edgeCache=new WeakMap();
 let p,view,drag,navDrag,hover=null,signature,edges=[];
 const start=()=>p.start+view.lo;
 const screen=x=>p.x+(x-start())*p.w/view.span;
 const time=px=>start()+view.span*clamp((px-p.x)/p.w,0,1);
 const active=()=>view.active||'a';
 const precision=()=>p.unit==='ps'?3:6;
 const showWindow=(lo,span=view.span)=>{
  Object.assign(view,windowFor(p.max,lo,span));hover=null;draw()
 };
 function pan(fraction){showWindow(view.lo+fraction*view.span)}
 function reveal(x){
  if(x<start()||x>start()+view.span)showWindow(x-p.start-view.span/2);
  else refresh()
 }
 function set(key,x){
  view.active=key;
  view[key]=x==null?null:clamp(x,p.start,p.start+p.max);
  hover=null;
  if(x!=null)reveal(view[key]);else refresh()
 }
 function clear(){
  view.a=view.b=hover=null;view.active='a';refresh()
 }
 function choose(key){
  view.active=key;hover=null;
  if(view[key]!=null)reveal(view[key]);else refresh()
 }
 function neighbor(step){
  const x=view[active()];
  if(x==null){
   const from=view[active()==='a'?'b':'a'];
   return step>0?edges.find(t=>t>=(from??start()))??edges[0]:
    edges.findLast(t=>t<=(from??(start()+view.span)))??edges.at(-1)
  }
  const eps=p.max*1e-10;
  return step>0?edges.find(t=>t>x+eps):edges.findLast(t=>t<x-eps)
 }
 function jump(step){
  const x=neighbor(step);
  if(x!=null)set(active(),x)
 }
 function updateSignals(){
  const names=p.series.map(s=>s.label),id=JSON.stringify(names);
  if(id!==signature){
   const old=select.value;
   select.replaceChildren(...names.map(name=>new Option(name,name)));
   if(names.includes(old))select.value=old;
   signature=id
  }
  const s=p.series[select.selectedIndex];
  // Simulation arrays are immutable. Panning reuses their crossing times.
  const hits=edgeCache.get(s.rows)??new Map();
  const idKey=s.col+'/'+s.vdd;
  if(!hits.has(idKey))hits.set(idKey,crossings(s.rows,s.col,s.vdd/2));
  edgeCache.set(s.rows,hits);
  edges=hits.get(idKey)
 }
 function refresh(){
  for(const key of keys){
   const input=inputs[key],val=view[key];
   const button=input.previousElementSibling;
   button.setAttribute('aria-pressed',active()===key);
   input.min=p.start;input.max=p.start+p.max;
   input.nextElementSibling.textContent=p.unit;
   if(document.activeElement!==input)input.value=val==null?'':fmt(val,precision())
  }
  $('cursorFit').disabled=view.a==null||view.b==null||view.a===view.b;
  $('cursorClear').disabled=view.a==null&&view.b==null;
  $('crossPrev').disabled=neighbor(-1)==null;
  $('crossNext').disabled=neighbor(1)==null;
  readings();markers();overviewPaint()
 }
 function readings(){
  const sample=$('sample'),{a,b}=view,pair=a!=null&&b!=null;
  const x=a??b??hover,y=pair?b:(a!=null||b!=null?hover:null);
  sample.hidden=x==null;
  if(x==null){sample.replaceChildren();return}
  const first=a!=null?'A':b!=null?'B':'추적',second=pair?'B':'추적';
  const delta=difference(x,y,p.unit);
  let html=`<div class="sample-at"><strong>${first} ${fmt(x,precision())} ${p.unit}</strong>`;
  if(delta){
   const freq=delta.ghz==null?'':delta.ghz>=1?fmt(delta.ghz,4)+' GHz':fmt(delta.ghz*1000,3)+' MHz';
   html+=`<span>${second} ${fmt(y,precision())} ${p.unit}</span></div>
    <div class="sample-delta"><b>Δ${p.unit==='V'?'V':'t'} ${fmt(delta.delta,p.unit==='V'?6:4)} ${delta.unit}</b>
    <span title="1 / |Δt|">${freq?'1/|Δt| '+freq:''}</span>`
  }
  html+='</div><table><thead><tr><th>신호 (V)</th><th>'+first+'</th>'+
   (delta?'<th>'+second+'</th><th>ΔV</th>':'')+'</tr></thead><tbody>';
  function row(label,u,v,color){
   const mark=color?`<i style="background:${color}"></i>`:'';
   const d=diff(u,v);
   const short=label.replace(' · Pre-sim',' · Pre').replace(' · Post-sim',' · Post');
   return `<tr><th title="${esc(label)}">${mark}${esc(short)}</th><td>${volts(u)}</td>`+
    (delta?`<td>${volts(v)}</td><td>${volts(d)}</td>`:'')+'</tr>'
  }
  for(const s of p.series)html+=row(s.label,atSignal(s,x),atSignal(s,y),s.color);
  const pre=p.series.find(s=>s.key==='pre'),post=p.series.find(s=>s.key==='post');
  if(pre&&post){
   const gap=t=>diff(atSignal(pre,t),atSignal(post,t));
   html+=row('Post−Pre',gap(x),gap(y))
  }
  sample.innerHTML=html+'</tbody></table>'
 }
 function markers(){
  const group=$('waveMarkers');
  if(!group)return;
  let html='';
  const both=view.a!=null&&view.b!=null;
  const close=both&&Math.abs(screen(view.a)-screen(view.b))<27;
  for(const key of ['hover',...keys]){
   const x=key==='hover'?hover:view[key],fixed=key!=='hover';
   if(x==null||(!fixed&&(both||x===view.a||x===view.b)))continue;
   const u=screen(x),color=ink[key];
   if(u<p.x-.001||u>p.x+p.w+.001)continue;
   html+=`<g data-wave-cursor="${key}" data-value="${x}"><line x1="${u}" y1="${p.top}" x2="${u}" y2="${p.bottom}" stroke="${color}" stroke-width="${fixed?1.45:1}" stroke-dasharray="${fixed?'6 3':'2 4'}"/>`;
   for(const s of p.series){
    const v=atSignal(s,x);
    if(v!=null)html+=`<circle cx="${u}" cy="${s.ty(v)}" r="3.6" stroke="#091827" stroke-width="1" fill="${s.color}"/>`
   }
   if(fixed){
    const cy=close&&key==='b'?p.bottom-10:p.top+10;
    html+=`<rect x="${u-10}" y="${cy-9}" width="20" height="18" rx="4" fill="${color}"/><text x="${u}" y="${cy+4}" fill="#0c1b29" font-weight="bold" text-anchor="middle">${key.toUpperCase()}</text>`
   }
   html+='</g>'
  }
  group.innerHTML=html
 }
 function overviewPaint(){
  const w=overview.clientWidth,h=overview.clientHeight;
  if(!w||!h)return;
  const tx=x=>w*(x-p.start)/p.max;
  const left=w*view.lo/p.max,right=left+w*view.span/p.max;
  $('waveBack').disabled=view.lo<=1e-10;
  $('waveForward').disabled=view.lo+view.span>=p.max-1e-10;
  overview.setAttribute('aria-valuemin',p.start);
  overview.setAttribute('aria-valuemax',p.start+p.max-view.span);
  overview.setAttribute('aria-valuenow',start());
  overview.setAttribute('aria-valuetext',fmt(start(),precision())+' – '+fmt(start()+view.span,precision())+' '+p.unit);
  let shape='';
  for(const s of p.series.filter(s=>s.output)){
   const id=[s.col,s.vdd,w,h,p.start,p.max].join('/');
   if(overviewCache.get(s.rows)?.id!==id){
    const line=points(s.rows,s.col,p.start,p.start+p.max,tx,v=>h-5-v/s.vdd*(h-10));
    overviewCache.set(s.rows,{id,line})
   }
   const {line}=overviewCache.get(s.rows);
   shape+=`<polyline points="${line}" fill="none" stroke="${s.color}" opacity=".8" stroke-width="1.15"/>`
  }
  shape+=`<path d="M0 0H${left}V${h}H0Z M${right} 0H${w}V${h}H${right}Z" fill="#08111d80"/>
   <rect data-window="" x="${left}" y="1" width="${right-left}" height="${h-2}" fill="#69ceff24" stroke="#8bc6e5" rx="3"/>`;
  for(const u of [left,right])shape+=`<rect x="${clamp(u-2,0,w-4)}" y="4" width="4" height="${h-8}" fill="#afdcf4" rx="2"/>`;
  for(const k of keys)if(view[k]!=null)shape+=`<path d="M${tx(view[k])} 1v${h-2}" stroke="${ink[k]}" stroke-width="2"/>`;
  overview.innerHTML=shape
 }
 function navX(e){
  const r=overview.getBoundingClientRect();
  return clamp((e.clientX-r.left)/r.width,0,1)*p.max
 }
 function navPart(x){
  const l=view.lo,r=l+view.span;
  const handle=8*p.max/overview.clientWidth;
  if(view.span<3*handle&&x>=l-handle&&x<=r+handle)return 'move';
  if(Math.abs(x-l)<=handle)return 'left';
  if(Math.abs(x-r)<=handle)return 'right';
  return x>=l&&x<=r?'move':'jump'
 }
 overview.onpointerdown=e=>{
  if(e.button!==0||!p)return;
  e.preventDefault();overview.focus();overview.setPointerCapture(e.pointerId);
  const x=navX(e),part=navPart(x);
  if(part==='jump')showWindow(x-view.span/2);
  navDrag={part,x,lo:view.lo,hi:view.lo+view.span}
 };
 overview.onpointermove=e=>{
  if(!p)return;
  const x=navX(e),part=navDrag?.part??navPart(x);
  overview.style.cursor=part==='left'||part==='right'?'ew-resize':navDrag?'grabbing':part==='move'?'grab':'pointer';
  if(!navDrag)return;
  const {lo,hi}=navDrag,dx=x-navDrag.x;
  if(part==='left'){
   const lower=clamp(lo+dx,0,hi-p.max/300);
   showWindow(lower,hi-lower)
  }else if(part==='right')showWindow(lo,clamp(hi+dx,lo+p.max/300,p.max)-lo);
  else showWindow(lo+dx,hi-lo)
 };
 overview.onlostpointercapture=overview.onpointerup=overview.onpointercancel=()=>{navDrag=null};
 $('waveBack').onclick=()=>pan(-.35);
 $('waveForward').onclick=()=>pan(.35);
 $('crossPrev').onclick=()=>jump(-1);
 $('crossNext').onclick=()=>jump(1);
 select.onchange=()=>{updateSignals();refresh()};
 $('cursorClear').onclick=clear;
 $('cursorFit').onclick=()=>{
  const d=Math.abs(view.a-view.b),mid=(view.a+view.b)/2;
  const span=Math.max(p.max/300,d*1.2);
  showWindow(mid-p.start-span/2,span)
 };
 for(const key of keys){
  const input=inputs[key];
  input.previousElementSibling.onclick=()=>choose(key);
  input.onfocus=()=>input.dataset.original=input.value;
  input.onkeydown=e=>{
   if(!['Escape','Enter'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Escape')input.value=input.dataset.original;
   else if(!input.reportValidity())return;
   input.blur();svg.focus()
  };
  input.onblur=()=>{
   if(!p)return;
   if(input.value===input.dataset.original&&!input.validity.badInput)return;
   if(!input.validity.valid)input.value=input.dataset.original;
   else set(key,input.value===''?null:input.valueAsNumber)
  }
 }
 function hit(px,py){
  const visible=keys.filter(k=>view[k]!=null&&view[k]>=start()&&view[k]<=start()+view.span);
  const byX=k=>Math.abs(screen(view[k])-px);
  if(visible.length===2&&Math.abs(screen(view.a)-screen(view.b))<27){
   if(py<=p.top+20&&byX('a')<=10)return 'a';
   if(py>=p.bottom-20&&byX('b')<=10)return 'b'
  }
  return visible.sort((a,b)=>byX(a)-byX(b)||(active()===a?-1:1)).find(k=>byX(k)<=8)
 }
 function move(px,py){
  if(!p)return;
  if(drag){
   const dx=px-drag.x;
   if(!drag.moved&&Math.abs(dx)<3)return;
   drag.moved=true;
   if(drag.key){
    svg.style.cursor='ew-resize';set(drag.key,time(px))
   }else{
    svg.style.cursor='grabbing';
    showWindow(drag.lo-dx*view.span/p.w)
   }
   return
  }
  if(px<p.x||px>p.x+p.w||py<p.top-8||py>p.bottom+8){leave();return}
  svg.style.cursor=hit(px,py)?'ew-resize':'crosshair';
  hover=time(px);
  $('pos').textContent=fmt(hover,precision())+' '+p.unit;
  if(view.a==null||view.b==null){readings();markers()}
 }
 function leave(){
  if(!p||drag)return;
  hover=null;$('pos').textContent='';svg.style.cursor='crosshair';markers();readings()
 }
 function cancel(){
  drag=navDrag=null;hover=null;
  svg.style.cursor='crosshair'
 }
 return {
  render(plot,state){
   p=plot;view=state;hover=null;$('pos').textContent='';
   controls.hidden=$('waveNav').hidden=!p;
   if(!p){$('sample').hidden=true;cancel();return}
   updateSignals();refresh()
  },
  leave,cancel,
  down(e,px,py){
   if(!p||px<p.x-10||px>p.x+p.w+10)return;
   const middle=e.button===1;
   drag={x:px,lo:view.lo,middle,shift:e.shiftKey,key:middle||e.shiftKey?null:hit(px,py),moved:false}
  },
  move,
  up(px,py){
   const d=drag;
   if(!d||!p)return;
   move(px,py);drag=null;svg.style.cursor='crosshair';
   if(d.moved||d.middle)return;
   if(d.key){choose(d.key);return}
   const key=d.shift?'b':active();
   set(key,time(px));
   if(!d.shift&&key==='a'&&view.b==null)choose('b')
  },
  scroll(e){
   if(!p)return false;
   if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){
    const dx=e.deltaX||e.deltaY;
    pan(dx*(e.deltaMode===1?32:e.deltaMode===2?p.w:1)/p.w);return true
   }
   return false
  },
  key(e,k){
   if(!p||e.ctrlKey||e.metaKey||e.altKey)return false;
   if(k==='arrowleft'||k==='arrowright'){
    const dir=k==='arrowleft'?-1:1;
    if(e.shiftKey){
     const x=view[active()]??start()+view.span/2;
     set(active(),x+dir*view.span/p.w)
    }else pan(dir*.2)
   }else if(k==='home'||k==='end')showWindow(k==='home'?0:p.max);
   else if(keys.includes(k))choose(k);
   else if(k==='escape'){cancel();clear()}
   else if(k==='delete'||k==='backspace')set(active(),null);
   else return false;
   return true
  }
 }
}
