import {mosLabel} from './mos.js';
import {points,sampleAt,timingWindow,traces} from './wave.js';
import {cornerTracks} from './corners.js';
import {currentTiming,timingChoice,captureWindow,timingStart,timingSpan} from './timing.js';
import {pathRects,extendPath,pathPin,pathPoint} from './path.js';
import {spacingChecker} from './spacing.js';
import {layoutNets} from './connectivity.js';
import {browserFor,connections,markColors,probeAt} from './probe.js';
import {viaTypes,tapTypes,viaDraft,viaLayers,viaMasks,viaRects,viaBounds,viaSnap} from './via.js';
import {frameLayer,itemLayer,atCorner,bounds,shapesOf,portsOf,tapSites,canUse,measure,rulerPoint,rulerStep} from './physical.js';
import {nets,artwork} from './symbols.js';
import {shift,handles,resize,roleOf,moveItems,paste,splitWires,instancePins,canPlace} from './edit.js';
// World coordinates: Xschem units (Y down) and Magic lambda (Y up).
export const colors={
 nwell:'#8597fc',ndiff:'#51dd92',pdiff:'#ff786a',poly:'#ffae45',psubdiff:'#ff9ebb',nsubdiff:'#90dbc9',locali:'#6dcaf8',
 metal1:'#608aff',metal2:'#b980ff',metal3:'#14d6c0',metal4:'#ff609e',metal5:'#ffdc52',
 ndiffc:'#b5ffe4',pdiffc:'#ffcfb8',polycont:'#ffe58f',psubdiffcont:'#ffcee2',nsubdiffcont:'#acfff2',
 viali:'#e0f0ff',via1:'#f1caff',via2:'#99fff5',via3:'#ffbbdb',via4:'#fff4b3'
};
const cutLayers=new Set(['ndiffc','pdiffc','psubdiffcont','nsubdiffcont',...viaTypes]);
const $=id=>document.getElementById(id);
const svg=$('canvas'),teal='#59e4c7',amber='#ffbd68',white='#eff6ff',red='#ff647c';
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const line=(x,y,u,v,color=teal,w=2,extra='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="'+color+'" stroke-width="'+w+'" '+extra+'/>';
const rect=(x,y,w,h,fill,stroke='none',extra='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" stroke="'+stroke+'" '+extra+'/>';
const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
const text=(x,y,t,c=white,size=13,align='start')=>'<text x="'+x+'" y="'+y+'" fill="'+c+'" font-size="'+size+'" text-anchor="'+align+'">'+t+'</text>';
const same=(a,b)=>a&&b&&a[0]===b[0]&&a[1]===b[1];
let s,ui,W,H,z,views={},wave={},hits=[],plot,lastClick;
const peer=$('peer');
let peerView,peerPan;
const layout=()=>s.view==='layout';
const unit=()=>layout()?1:10;
const X=x=>(x-z.x)*z.k+W/2;
const Y=y=>(y-z.y)*z.k*(layout()?-1:1)+H/2;
const world=(x,y)=>[z.x+(x-W/2)/z.k,z.y+(y-H/2)/z.k*(layout()?-1:1)];
const snap=p=>p.map(v=>Math.round(v/unit())*unit());
const xy=e=>{const r=svg.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
export function setup(state,actions){
 s=state;ui=actions;
 const observer=new ResizeObserver(()=>{views={};peerView=null;draw()});
 observer.observe(svg);observer.observe(peer);
 setupPeer();
 svg.addEventListener('pointerdown',down);svg.addEventListener('pointermove',move);svg.addEventListener('pointerup',up);
 svg.addEventListener('pointercancel',()=>{
  if(s.drag?.type==='ruler')s.start=null;
  s.drag=null;s.preview=null;draw()
 });
 svg.addEventListener('pointerleave',()=>{
  if(!s.drag&&s.tool==='ruler'){rulerCursor=s.preview=null;drawRulers()}
  if(!s.drag&&['path','via'].includes(s.tool)){s.preview=null;drawRouting()}
  if(!s.drag&&s.tool==='rect'){s.preview=null;draw()}
 });
 for(const event of ['keydown','keyup'])document.addEventListener(event,e=>{
  if(s.tool==='ruler'&&s.preview&&rulerCursor&&['Shift','Alt'].includes(e.key))trackRuler(rulerCursor,e)
 });
 svg.addEventListener('wheel',e=>{
  e.preventDefault();zoom(e.deltaY>0?1/1.22:1.22,...xy(e));
  if(s.tool==='ruler')trackRuler(xy(e),e)
 },{passive:false});
 svg.addEventListener('dblclick',()=>{if(s.view==='wave')fit()});
}
export function reset(){lastClick=peerView=peerPan=null;views={};waveReset();s.drag=s.preview=s.start=null}
export function waveReset(){wave={};plot=null}
export function clearArrivals(){wave.arrival=null}
function boxFit([x,y,u,v]){
 const k=clamp(Math.min((W-136)/Math.max(100,u-x),(H-110)/Math.max(100,v-y)),.03,8);
 z=views[s.view]={x:(x+u)/2,y:(y+v)/2,k,base:k}
}
function fitCell(){
 const c=s.cell;
 if(s.view==='symbol'){
  const sym=ui.currentSymbol();
  return boxFit([-sym.w-55,-sym.h-42,sym.w+55,sym.h+42])
 }
 const pairs=layout()?[...c.rects.flatMap(([,x,y,u,v])=>[[x,y],[u,v]]),...c.labels.map(a=>a.slice(-2))]:
  [...c.pins.map(a=>a.slice(-2)),...c.devices.flatMap(d=>[[d.x-45,d.y-35],[d.x+70,d.y+35]]),...c.wires.flatMap(([x,y,u,v])=>[[x,y],[u,v]])];
 if(layout())for(const path of c.paths||[]){
  for(const [,x,y,u,v] of pathRects(path))pairs.push([x,y],[u,v])
 }
 if(layout())for(const via of c.vias||[]){
  const [x,y,u,v]=viaBounds(via);
  pairs.push([x,y],[u,v])
 }
 if(layout())for(const item of c.placements||[]){
  const [x,y,u,v]=bounds(item,s.layouts);
  pairs.push([x,y],[u,v])
 }
 if(!layout())for(const {cell,x,y} of c.instances||[]){
  const {w,h}=s.symbols[cell];
  pairs.push([x-w-20,y-h-30],[x+w+20,y+h+20])
 }
 if(!pairs.length)return boxFit(layout()?[0,0,350,740]:[0,-270,360,10]);
 const x=pairs.map(p=>p[0]),y=pairs.map(p=>p[1]);
 boxFit([Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)])
}
export function focusBox([x,y,u,v]){boxFit([x-45,y-45,u+45,v+45]);draw()}
export function focusLvs(issue){
 const m=browserFor(s),points=[];
 const owners=new Set();
 for(const id of issue.ids){
  const a=m.items.get(id);
  if(a?.schBox)points.push(a.schBox.slice(0,2),a.schBox.slice(2));
  if(!a||a.kind)continue;
  for(const end of a.ends){
   points.push([end.x,end.y]);
   owners.add(end.name.split('.')[0])
  }
  for(const pin of a.pins)points.push(s.cell.pins[pin].slice(-2));
  for(const i of a.wires){
   const [x,y,u,v]=s.cell.wires[i];points.push([x,y],[u,v])
  }
 }
 // Include the symbols at both ends so the wire has visible context.
 for(const p of m.parts)if(p.schBox&&owners.has(p.link||p.name)){
  points.push(p.schBox.slice(0,2),p.schBox.slice(2))
 }
 peerView=points.length?peerFit(points):null;
 if(issue.box){
  const [x,y,u,v]=issue.box;
  const margin=issue.type==='Short'||issue.type==='Pin'?135:70;
  boxFit([x-margin,y-margin,u+margin,v+margin])
 }else delete views[s.view];
 draw()
}
export function fit(){if(s.view==='wave'){waveReset();wave.full=true}else delete views[s.view];peerView=null;draw()}
export function zoom(f,x=W/2,y=H/2){
 if(s.view==='wave'&&plot){
  const p=clamp((x-plot.x)/plot.w,0,1),span=clamp(wave.span/f,plot.max/300,plot.max);
  wave.lo=clamp(wave.lo+(wave.span-span)*p,0,plot.max-span);wave.span=span;
 }else if(z){
  const [a,b]=world(x,y);z.k=clamp(z.k*f,.02,layout()?24:15);
  const [u,v]=world(x,y);z.x+=a-u;z.y+=b-v
 }
 draw()
}
function grid(ctx=editorProjection(),w=W,h=H,id='grid',step=unit()){
 let pitch=ctx.z.k*step;while(pitch<8)pitch*=5;
 return '<defs><pattern id="'+id+'" x="'+ctx.X(0)+'" y="'+ctx.Y(0)+'" width="'+pitch+'" height="'+pitch+'" patternUnits="userSpaceOnUse">'+dot(1,1,1,'#304056')+'</pattern></defs>'+rect(0,0,w,h,'url(#'+id+')')
}
const chosen=(key,i)=>s.selection.some(item=>item.key===key&&item.i===i);
function hit(key,i,x,y,u,v,badge=false){hits.push({badge,x:Math.min(x,u),y:Math.min(y,v),u:Math.max(x,u),v:Math.max(y,v),key,i})}
function pick([x,y],cycle,list=hits){
 const inside=d=>x>=d.x-4&&x<=d.u+4&&y>=d.y-4&&y<=d.v+4;
 const a=list.filter(d=>inside(d)&&(!d.parts||d.parts.some(inside))).reverse();
 if(!a.length)return null;
 const {key,i}=a[cycle?(a.findIndex(d=>chosen(d.key,d.i))+1)%a.length:0];return {key,i}
}
function editorProjection(){return {X,Y,z,hit,chosen,translated,tool:s.tool}}
function translated(key,i,item){
 const d=s.drag;
 if(!chosen(key,i))return item;
 if(d?.type==='resize'&&d.next)return d.next;
 if(d?.type!=='move'||!d.delta)return item;
 return shift(item,key,...d.delta)
}
function mos({x,y,kind,w,l},i,ctx=editorProjection()){
 const {X,Y,z,chosen,hit}=ctx;
 const p=kind==='pmos',color=chosen('devices',i)?'#ffed76':p?'#bcabff':'#71baff';
 const k=z.k,sz=clamp(10*k,10,17);
 hit('devices',i,X(x-19),Y(y-24),X(x+23),Y(y+24));
 const spec=mosLabel(s.cell.devices[i]||{w,l});
 let b='<g transform="translate('+X(x)+' '+Y(y)+') scale('+k+')" fill="none" stroke="'+color+'" stroke-width="'+clamp(2.3/k,1.1,3.3)+'" stroke-linejoin="round">'+
 '<path d="M20 -30V-16H0V16H20V30 M0 0H20 M-6 -15V15 M-20 0H'+(p?-14:-6)+'"/>'+
 (p?'<circle cx="-10" cy="0" r="4"/>':'')+
 '<path fill="'+color+'" stroke="none" d="'+(p?'M14 0L6 -4V4Z':'M4 0L12 -4V4Z')+'"/></g>';
 for(const [dx,dy] of [[20,30],[20,-30],[-20,0],[20,0]])b+=dot(X(x+dx),Y(y+dy),clamp(3.2*k,1,3.2),color);
 if(k>.64){
  b+=text(X(x+29),Y(y-9),'M'+(i+1)+'  '+kind.toUpperCase(),color,sz);
  b+=text(X(x+29),Y(y+10),spec,'#c4d4e7',sz-1)
 }
 return b
}
function instance(item,i,ghost=false,ctx=editorProjection()){
 const {X,Y,z,chosen,hit}=ctx;
 const {x,y,cell}=item,sym=s.symbols[cell];
 if(!sym)return '';
 if(!ghost)hit('instances',i,X(x-sym.w),Y(y-sym.h),X(x+sym.w),Y(y+sym.h));
 return '<g transform="translate('+X(x)+' '+Y(y)+') scale('+z.k+')" opacity="'+(ghost?.65:1)+'">'+
  artwork(cell,sym,item,ghost||chosen('instances',i),z.k)+'</g>'
}
function standalone(){
 return '<g transform="translate('+X(0)+' '+Y(0)+') scale('+z.k+')">'+artwork(s.name,ui.currentSymbol(),null,false,z.k)+'</g>'
}
function circuit(ctx=editorProjection()){
 const {X,Y,z,chosen,hit,translated,tool}=ctx;
 const c=s.cell;let b='';const joins={};
 const graph=c.instances?.length?nets(c,s.symbols):null;
 c.wires.forEach((w,i)=>{
  const [x,y,u,v]=translated('wires',i,w);
  b+=line(X(x),Y(y),X(u),Y(v),chosen('wires',i)?amber:(graph?.color(x,y)||teal),chosen('wires',i)?4:clamp(z.k*2.4,.9,2.1));
  hit('wires',i,X(x),Y(y),X(u),Y(v));
  for(const p of [[x,y],[u,v]])joins[p]=(joins[p]||0)+1
 });
 for(const [k,n] of Object.entries(joins))if(n>2){const [x,y]=k.split(',').map(Number);b+=dot(X(x),Y(y),clamp(4.1*z.k,1.8,4.1),graph?.color(x,y)||teal)}
 c.devices.forEach((d,i)=>b+=mos(translated('devices',i,d),i,ctx));
 (c.instances||[]).forEach((item,i)=>b+=instance(translated('instances',i,item),i,false,ctx));
 c.pins.forEach((pin,i)=>{
  const item=translated('pins',i,pin),name=item[0],[x,y]=item.slice(-2),role=roleOf(item,c);
  const supply=['power','ground'].includes(role),right=['probe','out'].includes(role),a=X(x),t=Y(y);
  const col=chosen('pins',i)?amber:(graph?.color(x,y)||white);
  if(supply){
   b+=line(a-14,t,a+14,t,col,2.7)+text(a,t+(role==='ground'?23:-12),name,col,15,'middle');
   if(role==='ground')b+=line(a-8,t+5,a+8,t+5,col,2);
  }else{
   const sign=right?1:-1;
   const compact=z.k<.62;
   b+=dot(a,t,compact?2.5:4,col)+text(a+sign*(compact?5:12),t+(compact?-6:5),name,col,compact?11:15,right?'start':'end')
  }
  const w=12+name.length*9;
  if(supply)hit('pins',i,a-w/2,t-(role==='ground'?5:26),a+w/2,t+(role==='ground'?26:5));
  else hit('pins',i,a-(right?6:w),t-8,a+(right?w:6),t+8)
 });
 if(tool==='instance'&&s.master&&s.preview){
  b+=instance({cell:s.master,x:s.preview[0],y:s.preview[1],flip:s.flip,name:'X…',params:s.mosDraft},-1,true)
 }
 if(tool==='wire'&&s.preview&&s.start)for(const [x,y,u,v] of route(s.start,s.preview))b+=line(X(x),Y(y),X(u),Y(v),amber,2,'stroke-dasharray="6 4"');
 return b+markedObjects(false,ctx)
}
function ring(x,y,color){
 return '<circle cx="'+x+'" cy="'+y+'" r="6" fill="none" stroke="'+color+'" stroke-width="2"/>'
}
function markedObjects(physical,ctx,checks=s){
 if(!s.marks.length)return '';
 const model=checks===s?browserFor(s):connections(checks.cell,s.layouts,s.symbols,
  checks.layoutNets??=layoutNets(checks.cell,s.layouts,s.symbols));
 const {X,Y}=ctx;
 return s.marks.map((id,index)=>{
  const item=model.items.get(id),color=markColors[index%markColors.length];
  if(!item)return '';
  let b='';
  if(item.kind){
   const box=physical?item.box:item.schBox;
   if(!box)return '';
   if(physical&&!s.filters.visible(item.estimated?(item.kind==='pmos'?'pdiff':'ndiff'):frameLayer))return '';
   const [x,y,u,v]=box;
   b+=rect(X(x)-5,Math.min(Y(y),Y(v))-5,X(u)-X(x)+10,Math.abs(Y(v)-Y(y))+10,color,color,
    'stroke-width="2.5" fill-opacity=".14" rx="4"'+(item.estimated?' stroke-dasharray="6 3"':''))
  }else if(physical){
   if(!item.shapes.length)return '';
   b=highlightNet(item,color)
  }else{
   for(const i of item.wires){
    const [x,y,u,v]=s.cell.wires[i];
    b+=line(X(x),Y(y),X(u),Y(v),color,8,'opacity=".22"')+
       line(X(x),Y(y),X(u),Y(v),color,3.2,'stroke-linecap="round"')
   }
   for(const p of item.ends)b+=ring(X(p.x),Y(p.y),color);
   for(const i of item.pins){
    const [x,y]=s.cell.pins[i].slice(-2);
    b+=ring(X(x),Y(y),color)
   }
  }
  return b?'<g data-mark="'+encodeURIComponent(id)+'" pointer-events="none">'+b+'</g>':''
 }).join('')
}
function probeClick(e,isLayout,screen,point,k,list){
 const hit=pick(screen,false,list);
 if(hit?.key==='placements')hit.badge=list.some(a=>a.badge&&a.key===hit.key&&a.i===hit.i&&
   screen[0]>=a.x-4&&screen[0]<=a.u+4&&screen[1]>=a.y-4&&screen[1]<=a.v+4);
 const item=probeAt(browserFor(s),isLayout,hit,point,6/k,s.filters,s.levels,e.altKey?s.marks.at(-1):undefined);
 ui.mark(item?.id,e.shiftKey)
}

function peerFit(points){
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const x=Math.min(...xs),u=Math.max(...xs),y=Math.min(...ys),v=Math.max(...ys);
 const k=clamp(Math.min((peer.clientWidth-104)/Math.max(100,u-x),(peer.clientHeight-105)/Math.max(100,v-y)),.025,3);
 return {x:(x+u)/2,y:(y+v)/2,k,base:k}
}
// The reference schematic uses the editor artwork, with a separate projection
// and hit list. Its pointer events can never move devices or edit wires.
function drawPeer(){
 const w=peer.clientWidth,h=peer.clientHeight;
 if(!w||!h)return;
 if(!peerView){
  const c=s.cell,points=[...c.pins.map(p=>p.slice(-2)),...c.wires.flatMap(([x,y,u,v])=>[[x,y],[u,v]])];
  for(const {schBox} of browserFor(s).parts)if(schBox)points.push(schBox.slice(0,2),schBox.slice(2));
  if(!points.length)points.push([-200,-200],[200,200]);
  peerView=peerFit(points)
 }
 const view=peerView;
 view.hits=[];
 const ctx={z:view,X:x=>(x-view.x)*view.k+w/2,Y:y=>(y-view.y)*view.k+h/2,
  hit:(key,i,x,y,u,v)=>view.hits.push({key,i,x:Math.min(x,u),y:Math.min(y,v),u:Math.max(x,u),v:Math.max(y,v)}),
  chosen:()=>false,translated:(_,i,item)=>item};
 peer.innerHTML=grid(ctx,w,h,'peerGrid',10)+circuit(ctx);
 $('peerScale').textContent=Math.round(view.k/view.base*100)+'%'
}
function peerZoom(f,dx=0,dy=0){
 if(!f)peerView=null;
 else if(peerView){
  const v=peerView,k=clamp(v.k*f,.015,15);
  v.x+=dx*(1/v.k-1/k);v.y+=dy*(1/v.k-1/k);v.k=k
 }
 drawPeer()
}
function setupPeer(){
 const location=e=>{const r=peer.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
 peer.addEventListener('wheel',e=>{
  e.preventDefault();
  const [x,y]=location(e);
  peerZoom(e.deltaY>0?1/1.22:1.22,x-peer.clientWidth/2,y-peer.clientHeight/2)
 },{passive:false});
 $('peerZoom').onclick=e=>{
  const m=e.target.closest('button')?.dataset.peer;
  if(m)peerZoom(m==='fit'?0:m==='in'?1.3:1/1.3)
 };
 peer.onpointerdown=e=>{
  if(!peerView||s.busy||e.button===2)return;
  e.preventDefault();peer.focus();
  const screen=location(e),[x,y]=screen,v=peerView;
  if(e.button===1||s.tool==='pan'){
   peer.setPointerCapture(e.pointerId);peerPan={x,y,u:v.x,b:v.y};return
  }
  probeClick(e,false,screen,[v.x+(x-peer.clientWidth/2)/v.k,v.y+(y-peer.clientHeight/2)/v.k],v.k,v.hits)
 };
 peer.onpointermove=e=>{
  if(!peerPan||!peerView)return;
  const [x,y]=location(e);
  peerView.x=peerPan.u-(x-peerPan.x)/peerView.k;
  peerView.y=peerPan.b-(y-peerPan.y)/peerView.k;
  drawPeer()
 };
 peer.onpointerup=peer.onpointercancel=peer.onlostpointercapture=()=>{peerPan=null}
}
// Paint the larger upper vias first so a stack looks the same in both routing directions.
const order=[...Object.keys(colors).filter(l=>!viaTypes.includes(l)),...viaTypes.slice().reverse()];
function painted([layer,x,y,u,v],selected=false,child=false){
 if(!s.filters.visible(layer))return '';
 const a=X(x),t=Y(v),w=(u-x)*z.k,h=(v-y)*z.k,col=colors[layer],cut=cutLayers.has(layer);
 if(a>W||t>H||a+w<0||t+h<0)return '';
 if(s.tool==='ruler')rulerBoxes.push([x,y,u,v]);
 const opacity=cut?.9:layer==='nwell'?.12:child?.38:.5;
 let b=rect(a,t,w,h,col,selected?'#fff':col,'fill-opacity="'+opacity+'" stroke-width="'+(selected?2.5:clamp(z.k*4,.7,1.25))+'"'+(layer==='nwell'?' stroke-dasharray="6 3"':''));
 if(cut&&w>=2&&h>=2)b+=line(a,t,a+w,t+h,'#132338',1)+line(a+w,t,a,t+h,'#132338',1);
 return b
}
function mask(item,i,ghost=false,rowTop=null,side=null){
 if(!s.layouts[item.cell])return '';
 const selected=ghost||chosen('placements',i),[x,y,u,v]=bounds(item,s.layouts);
 const a=X(x),t=Y(v),w=(u-x)*z.k,h=(v-y)*z.k;
 const {rects,frames}=shapesOf(item,s.layouts,s.levels);
 const masks=rects.sort((p,q)=>order.indexOf(p[0])-order.indexOf(q[0])).map(r=>painted(r,false,true)).join('');
 if(!s.filters.visible(frameLayer))return ghost?'':masks;
 const pickable=!ghost&&s.filters.selectable(frameLayer);
 if(pickable)hit('placements',i,a,t,a+w,t+h);
 if(s.tool==='ruler')rulerBoxes.push([x,y,u,v]);
 const color=selected?amber:'#7edeca';
 let b='<g opacity="'+(ghost?.6:1)+'"><title>'+item.name+' · '+item.cell+(item.params?' · '+mosLabel(item.params):'')+'</title>';
 b+=rect(a,t,w,h,'#1a3442',color,'fill-opacity="'+(s.levels?.16:.58)+'" stroke-opacity=".8" stroke-dasharray="4 3"');
 b+=masks;
 for(const frame of frames){
  const [l,bottom,right,top]=frame.box;
  if(s.tool==='ruler')rulerBoxes.push(frame.box);
  const width=(right-l)*z.k;
  b+=rect(X(l),Y(top),width,(top-bottom)*z.k,'none','#8ca9cf','stroke-opacity=".65" stroke-dasharray="3 4"');
  if(!frame.nested&&width>22){
   const label=width>87?frame.name+' · '+frame.cell:frame.cell.toUpperCase();
   if(label.length*6<width+4)b+=text(X((l+right)/2),t+h+21,label,'#a6bddd',11,'middle')
  }
 }
 const full=item.name+' / '+item.cell+(item.params?' ×'+item.params.nf:'');
 const label=side!==null||w>full.length*7+14?full:item.name;
 const mid=a+w/2,tw=label.length*7.2+12;
 if(side!==null&&w>18){
  const cy=t+h/2;
  if(pickable)hit('placements',i,side-tw,cy-11,side,cy+11,true);
  b+=line(side,cy,a,cy,color,1,'stroke-dasharray="3 3"')+
   rect(side-tw,cy-11,tw,22,selected?'#48391c':'#133636',color,'rx="4" stroke-opacity=".65"')+
   text(side-tw/2,cy+4,label,color,12,'middle')
 }else if(w>18){
  const y=rowTop??t,top=y-31;
  if(pickable)hit('placements',i,mid-tw/2,top,mid+tw/2,top+21,true);
  b+=line(a,y-6,a,y-12,color,1)+line(a+w,y-6,a+w,y-12,color,1);
  b+=line(a,y-9,a+w,y-9,color,1,'stroke-opacity=".55"');
  if(t-y>6)b+=line(mid,y-9,mid,t,color,1,'stroke-dasharray="3 4" stroke-opacity=".7"');
  b+=rect(mid-tw/2,top,tw,21,selected?'#48391c':'#133636',color,'rx="4" stroke-opacity=".55"');
  b+=text(mid,top+14,label,color,12,'middle')
 }
 if(selected)b+=rect(a-2,t-2,w+4,h+4,'none',amber,'stroke-width="2"');
 if(!s.levels&&h>60&&w>100)b+=text(mid,t+h/2+5,item.cell,'#bfd6ee',14,'middle');
 return b+'</g>'
}
function maskPorts(item){
 let b='';
 const [l,,r]=bounds(item,s.layouts);
 for(const [name,layer,x,y] of portsOf(item,s.layouts)){
  if(!s.filters.visible(layer))continue;
  const px=X(x),py=Y(y),color=colors[layer];
  b+=rect(px-3.5,py-3.5,7,7,color,white);
  if(z.k>=.24||s.levels===0){
   const w=name.length*7.3+6;
   const left=px+((r-l)*z.k>100&&x>(l+r)/2?-w-5:5);
   b+=rect(left,py-9,w,18,'#0d1b2e',color,'rx="2"')+text(left+3,py+4,name,white,11)
  }
 }
 return b
}
function tracePath(path,i,preview=false){
 const {points,layer,width}=path;
 if(points.length<2||!s.filters.visible(layer))return '';
 const selected=i>=0&&chosen('paths',i);
 const boxes=pathRects(path);
 if(i>=0&&s.tool==='ruler')for(const box of boxes)rulerBoxes.push(box.slice(1));
 if(i>=0&&s.filters.selectable(layer)){
  const parts=boxes.map(([,x,y,u,v])=>({x:X(x),y:Y(v),u:X(u),v:Y(y)}));
  const xs=parts.flatMap(p=>[p.x,p.u]),ys=parts.flatMap(p=>[p.y,p.v]);
  hits.push({key:'paths',i,parts,x:Math.min(...xs),y:Math.min(...ys),u:Math.max(...xs),v:Math.max(...ys)});
 }
 const color=colors[layer],offset=width%2/2;
 const d='M'+points.map(([x,y])=>X(x+offset)+' '+Y(y+offset)).join(' L');
 const stroke=(ink,thick,opacity)=>'<path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="'+thick+
  '" stroke-opacity="'+opacity+'" stroke-linecap="square" stroke-linejoin="miter"/>';
 const size=Math.max(.8,width*z.k);
 let b=selected?stroke(amber,size+3,.87):'';
 b+=stroke(color,size,selected?1:preview?.74:.62);
 if(preview||selected)b+='<path d="'+d+'" fill="none" stroke="'+(preview?white:amber)+'" stroke-width="1.3" stroke-dasharray="6 4"/>';
 return b
}
function traceVia(via,i=-1){
 const [x,y,u,v]=viaBounds(via),selected=i>=0&&chosen('vias',i);
 if(i>=0&&s.filters.selectable(via.type))hit('vias',i,X(x),Y(v),X(u),Y(y));
 const masks=viaRects(via);
 if(tapTypes.includes(via.type))masks.unshift(...masks.splice(2,1));
 let b=masks.map(box=>painted(box)).join('');
 if((i<0||selected)&&s.filters.visible(via.type)){
  const ink=selected?amber:teal;
  b+=rect(X(x)-2,Y(v)-2,(u-x)*z.k+4,(v-y)*z.k+4,'none',ink,
   'stroke-width="1.6" '+(selected?'':'stroke-dasharray="5 3"'))
 }
 return b
}
function traceVias(vias,stored=false){
 return vias.map((v,i)=>[stored?translated('vias',i,v):v,stored?i:-1])
  .sort(([a],[b])=>order.indexOf(a.type)-order.indexOf(b.type))
  .map(([v,i])=>traceVia(v,i)).join('')
}
function boxBetween([x,y],[u,v]){
 return [s.layer,Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)]
}
// Use one temporary cell for all overlays during a drag. On release or
// cancel the cached checks for the committed cell are still independent.
function layoutChecks(){
 if(s.drag?.delta||s.drag?.next){
  const cell={...s.cell};
  for(const key of ['placements','rects','paths','vias','labels']){
   cell[key]=(s.cell[key]||[]).map((a,i)=>translated(key,i,a))
  }
  return {cell}
 }
 if(s.drag?.type==='rect'&&s.preview){
  const box=boxBetween(s.drag.start,s.preview);
  if(box[1]<box[3]&&box[2]<box[4])return {cell:{...s.cell,rects:[...s.cell.rects,box]}}
 }
 return s
}
function spacingMarks(paths,vias,checks){
 const alert=$('spacingAlert');
 if(!s.liveDrc){alert.hidden=true;return ''}
 checks.checkSpacing??=spacingChecker(checks.cell,s.layouts);
 const issues=checks.checkSpacing(paths,vias).filter(i=>s.filters.visible(i.layer));
 alert.hidden=!issues.length;
 if(!issues.length)return '';
 const cursor=checks!==s?s.preview:s.tool==='via'||s.tool==='path'?s.preview||s.route.last:null;
 let b='',nearest=Infinity,primary,count=0;
 for(const issue of issues){
  const {layer,box:[x,y,u,v]}=issue;
  const w=Math.max(6,(u-x)*z.k),h=Math.max(6,(v-y)*z.k);
  const a=X((x+u)/2)-w/2,t=Y((y+v)/2)-h/2;
  if(a>W||a+w<0||t>H||t+h<0)continue;
  count++;primary??=issue;
  if(cursor){
   const [px,py]=cursor,d=Math.hypot(px-clamp(px,x,u),py-clamp(py,y,v));
   if(d<nearest){nearest=d;primary=issue}
  }
  b+=rect(a,t,w,h,'#ff3856','#4e0014','stroke-width="4" fill-opacity=".46"')+
     rect(a,t,w,h,'none','#ff7389','stroke-width="2" data-spacing="'+layer+'"')
 }
 if(!primary){alert.hidden=true;return ''}
 const {layer,distance,min}=primary;
 // Avoid rounding a failing diagonal up to the displayed minimum.
 const actual=Number.isInteger(distance)?(distance/100).toFixed(2):(Math.floor(distance*10)/1000).toFixed(3);
 const msg=layer+'  '+actual+' < '+(min/100).toFixed(2)+' µm'+(count>1?'  외 '+(count-1)+'곳':'');
 if(alert.lastElementChild.textContent!==msg)alert.lastElementChild.textContent=msg;
 return b
}
function lvsMarker(){
 const issue=s.lvsFocus;
 if(!issue?.box)return '';
 const color=markColors[0],[x,y,u,v]=issue.box;
 let b='';
 if(issue.edge){
  const [a,d]=issue.edge,ends=[X(a.x),Y(a.y),X(d.x),Y(d.y)];
  b=line(...ends,'#27060a',6,'opacity=".7"')+line(...ends,color,3,'stroke-dasharray="8 4"');
  for(const [i,p] of issue.edge.entries()){
   const x=X(p.x),y=Y(p.y),w=p.name.length*7.4+14;
   const offset=i&&Math.abs(ends[0]-ends[2])<w?38:-28;
   b+=ring(x,y,color)+rect(x-w/2,y+offset-15,w,21,'#36181f',color,'rx="4"')+
      text(x,y+offset,p.name,white,12,'middle')
  }
 }else{
  const pad=issue.type==='Pin'?12:6;
  b=rect(X(x)-pad,Y(v)-pad,X(u)-X(x)+2*pad,Y(y)-Y(v)+2*pad,color,color,
    'rx="4" fill-opacity=".12" stroke-width="3" stroke-dasharray="8 3"')
 }
 return '<g data-lvs-focus="'+issue.type+'" pointer-events="none">'+b+'</g>'
}
function flightWires(checks){
 const button=$('flightLines'),count=$('flightCount');
 if(!s.flightLines){
  button.title='회로도에 연결된 미배선 핀 표시 켜기';
  return ''
 }
 const graph=checks.layoutNets??=layoutNets(checks.cell,s.layouts,s.symbols);
 const links=graph.flightLines().filter(({from,to})=>s.filters.visible(from.layer)&&s.filters.visible(to.layer));
 count.textContent=String(links.length);
 count.classList.toggle('pending',links.length>0);
 button.title=['표시 중인 미배선 연결 '+links.length+'개',
  ...links.slice(0,10).map(({net,from,to})=>net.name+'  ·  '+from.name+' ↔ '+to.name),
  ...(links.length>10?['외 '+(links.length-10)+'개']:[]),
  ...(checks.cell.placements?.some(p=>p.params?.bodyContact===false)?['외부 바디 탭은 점선에서 제외됩니다. LVS로 확인하세요.']:[])].join('\n');
 let b='';
 for(const {net,from,to} of links){
  const x=X(from.x),y=Y(from.y),u=X(to.x),v=Y(to.y);
  const style='stroke-dasharray="6 5" stroke-linecap="round"';
  const ring=(a,t,r)=>'<circle cx="'+a+'" cy="'+t+'" r="'+r+'" fill="none" stroke="#ffdb67" stroke-width="1.8"/>';
  b+='<g data-flight="'+encodeURIComponent(net.name)+'">';
  if(Math.hypot(x-u,y-v)<8){
   b+=ring(x,y,6)+ring(x,y,10)
  }else{
   b+=line(x,y,u,v,'#101626',4,style)+line(x,y,u,v,'#ffdb67',1.8,style)+ring(x,y,6)+ring(u,v,6)
  }
  b+='</g>'
 }
 return '<g id="flightWires" pointer-events="none">'+b+'</g>'
}
function focusFlights(net){
 const group=$('flightWires');
 if(!group)return;
 const name=net?encodeURIComponent(net.name):'';
 if(group.dataset.focus===name)return;
 group.dataset.focus=name;
 const links=Array.from(group.children),matched=links.some(el=>el.dataset.flight===name);
 for(const el of links)el.classList.toggle('dim',matched&&el.dataset.flight!==name)
}
function highlightNet(net,color){
 let pins='',outline='';
 for(const {rect:[layer,x,y,u,v],depth} of net.shapes){
  if(depth>s.levels||!s.filters.visible(layer))continue;
  const a=X(x),t=Y(v),w=(u-x)*z.k,h=(v-y)*z.k;
  if(a>W||a+w<0||t>H||t+h<0)continue;
  if(x===u&&y===v){
   pins+=ring(a,t,color||'#aafff1')
  }else outline+='M'+a+' '+t+'h'+w+'v'+h+'h-'+w+'Z'
 }
 // One fill keeps pads visible even with several cuts at the same position.
 return '<g data-net-highlight=""><path d="'+outline+'" fill="'+(color||'#00ffdf')+'" fill-opacity=".26" stroke="'+(color||'#66ffea')+'" stroke-width="1.8"/>'+pins+'</g>'
}
function shortMarks(conflicts){
 const alert=$('shortAlert');
 const seen=new Set();
 let b='',primary;
 for(const issue of conflicts){
  const {box:[x,y,u,v],layer,uncertain}=issue;
  const key=[layer,x,y,u,v].join();
  if(seen.has(key))continue;
  const w=Math.max(14,(u-x)*z.k),h=Math.max(14,(v-y)*z.k);
  const a=X((x+u)/2)-w/2,t=Y((y+v)/2)-h/2;
  if(a>W||a+w<0||t>H||t+h<0)continue;
  seen.add(key);
  if(!primary||primary.uncertain&&!uncertain)primary=issue;
  const color=uncertain?'#ffaf42':'#ff3654';
  b+=rect(a,t,w,h,color,color,'stroke-width="3" fill-opacity=".8" rx="2" data-short="'+layer+'"')+
     line(a+2,t+2,a+w-2,t+h-2,white,2.2)+line(a+2,t+h-2,a+w-2,t+2,white,2.2)
 }
 alert.hidden=!primary;
 if(primary){
  const {from,to,layer,uncertain}=primary;
  alert.classList.toggle('uncertain',!!uncertain);
  alert.firstElementChild.textContent=uncertain?'연결 확인':'SHORT';
  alert.lastElementChild.textContent=from.name+' ↔ '+to.name+' · '+layer+(seen.size>1?' 외 '+(seen.size-1)+'곳':'')
 }
 return b
}
function netMarks(paths,vias,checks){
 const badge=$('activeNet'),glow=$('netGlow');
 const highlight=s.netHighlight&&['path','via','rect'].includes(s.tool);
 if(!highlight&&!s.shortCheck){
  badge.hidden=$('shortAlert').hidden=true;
  glow.replaceChildren();
  return ''
 }
 const graph=checks.layoutNets??=layoutNets(checks.cell,s.layouts,s.symbols);
 const point=s.tool==='rect'?s.drag?.start||s.preview:s.tool==='path'&&!s.route.started?s.preview:null;
 const {source,conflicts}=graph.probe(paths,vias,point?[s.layer,...point]:null);
 badge.hidden=!highlight||!source;
 focusFlights(badge.hidden?null:source);
 if(!badge.hidden)badge.lastElementChild.textContent=source.name;
 glow.innerHTML=badge.hidden?'':highlightNet(source);
 return shortMarks(s.shortCheck?conflicts:[])
}
// Mouse tracking replaces only this overlay. The preview and spacing check
// share the same snapped endpoint, bend order, widths and auto-via stack.
function drawRouting(checks=s){
 const overlay=$('routing');
 if(!layout()||!overlay)return;
 let b='',paths=[],vias=[];
 if(s.tool==='path'){
  const draft=s.route,points=s.preview&&draft.started?extendPath(draft.points,s.preview,s.reverse):draft.points;
  paths=[...draft.legs,{layer:s.layer,width:s.widths[s.layer],points}];
  vias=draft.vias(s.layer);
  ui.routeStatus(points,vias.length);
  b+=paths.map(p=>tracePath(p,-1,true)).join('');
  if(s.filters.visible(s.layer))for(const [x,y] of draft.points)b+=rect(X(x)-3,Y(y)-3,6,6,amber,'#122132');
  b+=traceVias(vias);
  if(s.preview&&s.pathSnap)b+=rect(X(s.preview[0])-7,Y(s.preview[1])-7,14,14,'none',teal,'stroke-width="2"');
  if(s.preview)b+=dot(X(s.preview[0]),Y(s.preview[1]),4,amber)
 }else if(s.tool==='via'&&s.preview){
  const [x,y]=s.preview;
  vias=viaDraft(s.via,x,y);
  b+=traceVias(vias);
  if(s.pathSnap)b+=line(X(x)-9,Y(y),X(x)+9,Y(y),teal)+line(X(x),Y(y)-9,X(x),Y(y)+9,teal)
 }
 overlay.innerHTML=b+spacingMarks(paths,vias,checks)+netMarks(paths,vias,checks)
}
function physical(checks){
 rulerBoxes=[];
 const c=s.cell;let b='';
 const items=(c.placements||[]).map((p,i)=>translated('placements',i,p));
 // Align titles across each row so routing above short cells stays visible.
 const rows=new Map();
 for(const p of items){
  const [,bottom,,top]=bounds(p,s.layouts);
  rows.set(bottom,Math.max(top,rows.get(bottom)??top))
 }
 // Put labels beside stacked devices to keep gate routing visible between rows.
 const boxes=items.map(p=>bounds(p,s.layouts));
 const left=boxes.length?X(Math.min(...boxes.map(box=>box[0])))-20:0;
 items.forEach((p,i)=>{
  const [x,bottom,,top]=boxes[i],max=rows.get(bottom);
  const side=s.layouts[p.cell].mos&&X(x)-left<90&&left>(p.name.length+p.cell.length+(p.params?9:5))*7.2+20;
  b+=mask(p,i,false,(max-top)*z.k<180?Y(max):null,side?left:null)
 });
 c.rects.map((r,i)=>[r,i]).sort((a,b)=>order.indexOf(a[0][0])-order.indexOf(b[0][0])).forEach(([r,i])=>{
  const box=translated('rects',i,r),[,x,y,u,v]=box;
  if(s.filters.selectable(r[0]))hit('rects',i,X(x),Y(v),X(u),Y(y));
  b+=painted(box,chosen('rects',i))
 });
 (c.paths||[]).forEach((p,i)=>b+=tracePath(translated('paths',i,p),i));
 b+=traceVias(c.vias||[],true);
 b+=markedObjects(true,editorProjection(),checks);
 b+='<g id="netGlow" pointer-events="none"></g>';
 b+=flightWires(checks);
 items.forEach((p,i)=>{
  if(chosen('placements',i)||s.levels===0||z.k>.56||s.tool==='path'||s.tool==='via'||(s.layouts[p.cell].mos&&z.k>=.38))b+=maskPorts(p)
  if(s.tool==='via'&&tapTypes.includes(s.via.type)&&s.filters.visible(s.via.type)){
   for(const [x,y] of tapSites(p,s.layouts,s.via.type)){
    b+=rect(X(x)-7,Y(y)-7,14,14,'#102230',teal,'data-tap-site="" fill-opacity=".45" stroke-width="1.6" stroke-dasharray="3 2"')
   }
  }
 });
 if(s.tool==='instance'&&s.master&&s.preview){
  const draft=atCorner(s.master,s.layouts,...s.preview,s.orient,s.mosDraft);
  b+=mask({...draft,name:s.source||'X…'},-1,true)
 }
 c.labels.forEach((p,i)=>{
  if(!s.filters.visible(p[1]))return;
  const [name,,x,y]=translated('labels',i,p),a=X(x),t=Y(y),col=chosen('labels',i)?amber:white;
  const w=Math.max(32,name.length*7.6+10);
  const offset=items.length?(a>W/2?1:-1)*(w/2+12):0;
  if(offset)b+=dot(a,t,2.5,col)+line(a,t,a+offset,t,col,1);
  if(s.filters.selectable(p[1]))hit('labels',i,a+offset-w/2,t-10,a+offset+w/2,t+10);
  b+=rect(a+offset-w/2,t-10,w,20,'#101c30',col,'rx="3"')+text(a+offset,t+4,name,col,12,'middle')
 });
 const drag=s.drag;
 if(drag?.type==='rect'&&s.preview){
  const [x,y]=drag.start,[u,v]=s.preview;
  b+=rect(Math.min(X(x),X(u)),Math.min(Y(y),Y(v)),Math.abs(X(x)-X(u)),Math.abs(Y(y)-Y(v)),colors[s.layer],white,'fill-opacity=".4"')
 }
 for(const {box:[x,y,u,v]} of ui.results().drc?.issues||[]){
  b+=rect(X(x)-3,Y(v)-3,(u-x)*z.k+6,(v-y)*z.k+6,red,red,'fill-opacity=".26" stroke-width="2.5" stroke-dasharray="5 2"')
 }
 const dist=[1,2,5,10,20,50,100,200,500,1000].find(v=>v*z.k>45)||1000;
 const base=H-(!s.probing&&s.marks.length?64:24);
 return b+line(23,base,23+dist*z.k,base,white,2)+text(23,base-9,dist/100+' µm',white,12)
}
// Only replace the overlay while tracking. Measurements never become cell geometry.
const rulerColor='#ffda76';
let rulerBoxes=[],rulerCursor=null;
function dimension(a,b,live,labels){
 const {length,distance}=measure(a,b);
 if(!length)return '';
 const x=X(a[0]),y=Y(a[1]),u=X(b[0]),v=Y(b[1]),size=length*z.k;
 const cx=(u-x)/size,cy=(v-y)/size,color=live?'#fff2ba':rulerColor;
 // Clip the tick range before generating SVG, including when deeply zoomed.
 let lo=0,hi=size;
 for(const [p,d,limit] of [[x,cx,W],[y,cy,H]]){
  if(!d){if(p<0||p>limit)return '';continue}
  const m=-p/d,n=(limit-p)/d;
  lo=Math.max(lo,Math.min(m,n));hi=Math.min(hi,Math.max(m,n))
 }
 if(lo>hi)return '';
 let html='';
 if(x!==u&&y!==v){
  html+=line(x,y,u,y,color,1,'stroke-dasharray="4 4" opacity=".64"')+
   line(u,y,u,v,color,1,'stroke-dasharray="4 4" opacity=".64"')
 }
 const tick=(s,h)=>{
  const px=x+cx*s,py=y+cy*s;
  return line(px-cy*h,py+cx*h,px+cy*h,py-cx*h,color,h>6?2:1)
 };
 html+=line(x,y,u,v,'#0a1625',4,'opacity=".85"')+line(x,y,u,v,color,1.7);
 const step=rulerStep(z.k)*z.k;
 for(let i=Math.max(1,Math.ceil(lo/step));i*step<=hi&&i*step<size-5;i++){
  html+=tick(i*step,i%5===0?5:2.5)
 }
 html+=tick(0,8)+tick(size,8);
 const label=distance+' µm',width=label.length*7.6+16,mid=(lo+hi)/2;
 const side=Math.abs(cx)<.55,mx=x+mid*cx,my=y+mid*cy;
 // Leave instance names, port names and previous measurements readable.
 const positions=side?[[width/2+12,0],[-width/2-12,0]]:[[0,-21],[0,-49],[0,21],[0,49]];
 const [lx,ly]=positions.map(([dx,dy])=>[mx+dx,my+dy]).find(([px,py])=>
  px>=width/2+4&&px<=W-width/2-4&&py>=15&&py<=H-15&&
  !labels.some(h=>px+width/2+3>h.x&&px-width/2-3<h.u&&py+14>h.y&&py-14<h.v))||
  [clamp(mx+positions[0][0],width/2+4,W-width/2-4),clamp(my+positions[0][1],15,H-15)];
 labels.push({x:lx-width/2,y:ly-11,u:lx+width/2,v:ly+11});
 return html+rect(lx-width/2,ly-11,width,22,'#251f17',color,'rx="4"')+text(lx,ly+4,label,color,13,'middle')
}
function drawRulers(){
 const overlay=$('rulers');
 if(!overlay)return;
 const labels=hits.filter(h=>h.badge||h.key==='labels');
 let b=s.rulers.map(([a,p])=>dimension(a,p,false,labels)).join('');
 if(s.tool==='ruler'){
  if(s.start){
   if(s.preview)b+=dimension(s.start,s.preview,true,labels);
   b+=dot(X(s.start[0]),Y(s.start[1]),3,rulerColor)
  }
  if(s.preview){
   const x=X(s.preview[0]),y=Y(s.preview[1]);
   b+=s.onEdge?rect(x-4,y-4,8,8,'#152235',rulerColor,'stroke-width="2"'):dot(x,y,3,rulerColor)
  }
  ui.readRuler()
 }
 overlay.innerHTML=b
}
function rulerTarget(screen,e){
 const raw=world(...screen);
 const {point,edge}=rulerPoint(raw,e.altKey?[]:rulerBoxes,6/z.k,s.start,e.shiftKey);
 rulerCursor=screen;s.onEdge=edge;
 return point
}
function trackRuler(screen,e){
 s.preview=rulerTarget(screen,e);
 $('pos').textContent=s.preview.map(n=>(n/100).toFixed(2)).join(', ')+' µm';
 drawRulers()
}
export function focusEdge(time){
 if(!plot)return;
 wave.arrival=null;
 wave.lo=Math.max(0,time-.65);
 wave.span=Math.min(4.2,plot.max-wave.lo);
 wave.cursor=time;wave.mark=time;draw();
}
export function focusDelay(row){
 if(!plot)return;
 const win=timingWindow(row,plot.max);
 if(win){
  wave={...win,colors:row.colors};
  if(row.single)clearArrivals();
  draw()
 }
}
const pink='#ff8fcb';
function waveLine(data,col,tx,ty,color,source){
 const coords=points(data,col,wave.lo,wave.lo+wave.span,tx,ty);
 const dash=source==='post'&&s.waveSource==='both'?' stroke-dasharray="6 3"':'';
 return '<polyline data-wave="'+source+'" points="'+coords+'" stroke="'+color+'" fill="none" stroke-linejoin="round" stroke-width="2.2"'+dash+'/>'
}
function arrivals(tx,ty,vdd){
 if(!wave.arrival||!wave.colors&&s.waveSource!=='both')return '';
 const [first,last]=wave.colors||[amber,pink];
 const [a,b]=wave.arrival.map(tx),y=ty(vdd/2);
 const delta=(wave.arrival[1]-wave.arrival[0])*1000;
 const label='Δ '+(delta>0?'+':'')+delta.toFixed(2)+' ps';
 const cx=plot.x+plot.w-60;
 const tag=Math.min(a,b)>=plot.x&&Math.max(a,b)<=plot.x+plot.w?
  rect(cx-58,5,116,23,'#15273d','#6b8199','rx="5"')+text(cx,21,label,white,12,'middle'):'';
 if(!tag)return '';
 return '<g data-arrivals="">'+line(a,y,b,y,white,1.5,'stroke-dasharray="3 3"')+
  dot(a,y,5,'#0c1420')+dot(b,y,5,'#0c1420')+dot(a,y,3.6,first)+dot(b,y,3.6,last)+tag+'</g>'
}
function cursorValues(t,row,signals,outputs,relative){
 const unit=s.mode==='dc'?' V':' ns',sample=$('sample');
 const value=(name,v,cls='')=>'<div class="field '+cls+'">'+name+'<b>'+v.toFixed(4)+' V</b></div>';
 const input=(name,v)=>relative?'<div class="field">'+name+'<b>'+(100*v/outputs[0].vdd).toFixed(2)+'% VDD</b></div>':value(name,v);
 $('pos').textContent=t.toFixed(4)+unit;
 if(!sample)return;
 let html='<b>'+t.toFixed(4)+unit+'</b>';
 if(wave.mark!=null)html+='<span>Δ '+Math.abs(t-wave.mark).toFixed(4)+unit+'</span>';
 if(signals.clock)html+=input(signals.clock,row[3]);
 if(signals.clock_b)html+=input(signals.clock_b,row[4]);
 html+=input(signals.pulse,row[1]);
 for(const {key,color,v,label} of outputs){
  const source=({pre:'회로도',post:'레이아웃'})[key];
  const tag=source||'<i class="sw" style="background:'+color+'"></i> '+label;
  html+=value(signals.probe+' · '+tag,v,key)
 }
 if(outputs.length===2&&outputs[1].key==='post')html+=value('ΔV',outputs[1].v-outputs[0].v);
 sample.innerHTML=html
}
function sampleOutputs(outputs,t){
 // A DC curve ends at its own supply. Never extrapolate its last sample.
 return outputs.filter(o=>s.mode!=='dc'||t<=o.sim.dc.at(-1)[0]).map(o=>({...o,v:sampleAt(o.sim[s.mode],t)[2]}))
}
function lanes(sim,outputs,v,relative){
 const data=sim.tran,check=sim.check,max=data.at(-1)[0];
 const channels=[[3,'clock','#b9a3ff']];
 if(sim.signals.clock_b)channels.push([4,'clock_b','#72b6ff']);
 channels.push([1,'pulse',teal],[2,'probe',outputs.length>1?white:outputs[0].color]);
 wave.span??=max;wave.lo??=0;
 const left=W<600?48:72,w=W-left-19,top=42,h=(H-top-71)/channels.length;
 const hi=wave.lo+wave.span,tx=t=>left+w*(t-wave.lo)/wave.span;
 plot={x:left,w,max};$('scale').textContent=Math.round(max/wave.span*100)+'%';
 const label=role=>sim.signals[role];
 const ty=(i,value)=>top+i*h+h*(.82-.64*value/v);
 const endY=top+h*channels.length;
 let b='<defs><clipPath id="lanes">'+rect(left,top,w,endY-top,'white')+'</clipPath></defs>';
 for(let i=0;i<channels.length;i++){
  const [col,role,color]=channels[i],name=label(role);
  b+=rect(left,top+i*h,w,h,i%2?'#101a27':'#142233');
  b+=text(left-8,ty(i,v)+4,relative?'100%':v+'V','#8da4ba',10,'end');
  b+=text(left-8,ty(i,0)+4,'0','#8da4ba',10,'end');
  b+=text(left-8,ty(i,v/2)+4,name.length>6?name.slice(0,5)+'…':name,color,12,'end');
  for(const level of [0,v])b+=line(left,ty(i,level),left+w,ty(i,level),'#2e4053',1)
 }
 const ticks=w<480?5:10;
 for(let i=0;i<=ticks;i++){
  const t=wave.lo+wave.span*i/ticks;
  b+=line(tx(t),top,tx(t),endY,'#304254',1);
  b+=text(tx(t),endY+18,t.toFixed(wave.span<1?3:2),'#afc3dc',11,'middle')
 }
 b+=text(left+w/2,H-20,'Time (ns)','#afc3dc',12,'middle');
 check.edges.forEach((edge,i)=>{
  const a=Math.max(wave.lo,edge),z=Math.min(hi,edge+2);
  if(z>a)b+=rect(tx(a),top,tx(z)-tx(a),endY-top,'#9483fa','none','fill-opacity=".07"');
  if(edge<wave.lo||edge>hi)return;
  const good=outputs.map(t=>t.sim.check).every(c=>c.stable[i]&&!c.unexpected.includes(i+1)&&c.samples.slice(3*i,3*i+3).every(p=>p.actual!==null&&p.actual===p.expected));
  const color=good?'#bcadff':red;
  b+=line(tx(edge),top-9,tx(edge),endY,color,1.2,'stroke-dasharray="4 5"');
  const a0=check.samples[3*i];
  const tag=check.bench==='dff'?'↑ '+(a0.expected??'?'):'↑ '+(i+1);
  b+=text(tx(edge),top-17,tag,color,13,'middle')
 });
 b+='<g clip-path="url(#lanes)">';
 channels.forEach(([col,role,color],i)=>{
  const project=value=>ty(i,value);
  if(col===2){
   for(const t of outputs)b+=waveLine(t.sim.tran,2,tx,y=>project(y*t.scale),t.color,t.key)
  }else b+=waveLine(data,col,tx,y=>project(y*outputs[0].scale),color,role)
 });
 b+='</g>';
 b+=arrivals(tx,value=>ty(channels.length-1,value),v);
 for(const t of new Set([wave.mark,wave.cursor])){
  if(t==null||t<wave.lo||t>hi)continue;
  const row=sampleAt(data,t),samples=sampleOutputs(outputs,t),px=tx(t);
  b+=line(px,top,px,endY,white,1,'stroke-dasharray="3 3"');
  channels.forEach(([col,role,color],i)=>{if(col!==2)b+=dot(px,ty(i,row[col]*outputs[0].scale),3.6,color)});
  for(const sample of samples)b+=dot(px,ty(channels.length-1,sample.v*sample.scale),3.6,sample.color);
  cursorValues(t,row,sim.signals,samples,relative)
 }
 return b
}
function timingPlot(r,state){
 const {item,main,other}=timingChoice(r,state),v=r.config.vdd;
 if(wave.span==null)Object.assign(wave,captureWindow(main,other,wave.full));
 const lo=wave.lo+timingStart,hi=lo+wave.span;
 const left=W<580?48:68,w=W-left-24,top=55,bottom=H-68,h=(bottom-top)/3;
 const tx=t=>left+w*(t-lo)/wave.span;
 const ty=(i,y)=>top+i*h+h*(.81-.62*y/v);
 const inside=t=>t!=null&&t>=lo&&t<=hi;
 const clk='#b9a3ff',pass='#61e6b3',fail='#ff7d92',muted='#a2b8d0';
 const signals=r[state.side].signals;
 const traces=other?[main,other]:[main];
 plot={x:left,w,max:timingSpan};
 $('scale').textContent=Math.round(timingSpan/wave.span*100)+'%';
 const name=(state.key.startsWith('setup')?'Setup':'Hold')+' · D '+(state.key.endsWith('rise')?'↑':'↓');
 let b='<defs><clipPath id="timingClip">'+rect(left,top,w,bottom-top,'white')+'</clipPath></defs>';
 b+=text(15,21,name,white,13);
 traces.forEach((p,i)=>{
  const color=p.passed?pass:fail,x=left+w-111-(traces.length-1-i)*147;
  b+=line(x-19,16,x-4,16,color,2.3,p.passed?'':'stroke-dasharray="4 2"')+
   text(x,21,(p.passed?'PASS ':'FAIL ')+p.margin+' ps',color,12)
 });
 const rows=[[3,signals.clock,clk],[1,signals.pulse,teal],[2,signals.probe,amber]];
 rows.forEach(([,label,color],i)=>{
  b+=rect(left,top+i*h,w,h,i===1?'#101a27':'#142233');
  for(const y of [0,v])b+=line(left,ty(i,y),left+w,ty(i,y),'#2e435a',1);
  b+=text(left-7,ty(i,v)+4,v+'V',muted,10,'end')+text(left-7,ty(i,0)+4,'0',muted,10,'end');
  b+=text(left-7,ty(i,v/2)+4,label.slice(0,6),color,12,'end')
 });
 const rough=wave.span/(w<500?6:10),mag=10**Math.floor(Math.log10(rough));
 const step=mag*[1,2,5,10].find(n=>n*mag>=rough);
 for(let k=Math.ceil(lo/step);k<=Math.floor(hi/step);k++){
  const t=k*step;
  b+=line(tx(t),top,tx(t),bottom,'#334659',1)+text(tx(t),bottom+16,Number(t.toFixed(2)),muted,11,'middle')
 }
 b+=text(left+w/2,H-19,'CLK ↑ 기준 시간 (ps)',muted,12,'middle');
 if(inside(0))b+=line(tx(0),top-7,tx(0),bottom,clk,1.4,'stroke-dasharray="4 4"')+
  text(clamp(tx(0),left+41,left+w-41),top-12,'CLK ↑ 0 ps',clk,12,'middle');
 if(inside(item.maximum))b+=line(tx(item.maximum),top+2*h,tx(item.maximum),bottom,fail,1,'stroke-dasharray="3 4"')+
  text(clamp(tx(item.maximum)+5,left+2,left+w-96),top+2*h+13,'한계 '+item.maximum.toFixed(1)+' ps',fail,10);
 b+='<g clip-path="url(#timingClip)">';
 rows.forEach(([col,,color],i)=>{
  for(const p of (col===3?[main]:traces)){
   const stroke=col===3?clk:!p.passed?fail:other?pass:color;
   const coords=points(p.trace,col,lo,hi,tx,y=>ty(i,y));
   b+='<polyline data-timing-wave="'+col+'" data-verdict="'+(p.passed?'pass':'fail')+'" points="'+coords+
    '" stroke="'+stroke+'" fill="none" stroke-linejoin="round" stroke-width="2.1"'+
    (col!==3&&!p.passed&&other?' stroke-dasharray="5 4"':'')+'/>';
   const x=col===3?0:col===1?p.dataPs:p.delay,y=ty(i,v/2);
   if(inside(x)){
    if(col!==3)b+=line(tx(x),top+i*h,tx(x),top+(i+1)*h,stroke,1,'stroke-dasharray="2 4"');
    b+=dot(tx(x),y,4.5,'#0b1724')+dot(tx(x),y,3.3,stroke)
   }
  }
 });
 // Both distances share the clock midpoint. Keep labels outside the
 // bracket when a small or negative hold window leaves no room inside.
 function distance(time,y,label){
  if(!inside(time)||!inside(0))return;
  const a=Math.min(tx(0),tx(time)),b=Math.max(tx(0),tx(time)),width=label.length*6.8+10;
  const x=b-a>width+7?(a+b)/2:b+width+10<left+w?b+width/2+8:a-width/2-8;
  const color=main.passed?pass:fail;
  const tick=p=>line(p,y-4,p,y+4,color,1.25);
  return line(a,y,b,y,color,1.1)+tick(a)+tick(b)+rect(x-width/2,y-8,width,16,'#142c39','none','rx="3"')+
   text(x,y+4,label,color,11,'middle')
 }
 b+=distance(main.dataPs,top+h+13,(state.key.startsWith('setup')?'Setup ':'Hold ')+main.margin+' ps')||'';
 b+=distance(main.delay,top+3*h-13,'CLK → Q '+(main.delay??0).toFixed(2)+' ps')||'';
 for(const x of new Set([wave.mark,wave.cursor])){
  if(x==null)continue;
  const t=x+timingStart;
  if(!inside(t))continue;
  const px=tx(t);
  b+=line(px,top,px,bottom,white,1,'stroke-dasharray="4 3"');
  $('pos').textContent=t.toFixed(2)+' ps';
  let sample='<b>'+t.toFixed(2)+' ps</b>'+(wave.mark==null?'':'<span>Δ '+Math.abs(wave.mark-x).toFixed(2)+' ps</span>');
  for(const p of traces){
   const row=sampleAt(p.trace,t);
   rows.forEach(([col,,color],i)=>{if(col!==3||p===main)b+=dot(px,ty(i,row[col]),3.5,col===3?clk:p.passed?pass:fail)});
   sample+='<div class="field">'+(p.passed?'PASS':'FAIL')+'<b>D '+row[1].toFixed(3)+' · Q '+row[2].toFixed(3)+' V</b></div>'
  }
  if($('sample'))$('sample').innerHTML=sample
 }
 return b+'</g>'
}
function wavePlot(){
 const r=ui.results(),{main,other,postOnly}=traces(r,s.waveSource);
 const timing=currentTiming(r,s.timingView);
 if(s.timingView&&timing){
  if($('sample'))$('sample').replaceChildren();
  return timingPlot(timing,s.timingView)
 }
 const comparing=s.sweepView&&r.sweep?.keys;
 const outputs=comparing?cornerTracks(r.sweep,s.sweepView):
  [{key:postOnly?'post':'pre',color:postOnly?pink:amber,sim:main}];
 if(!comparing&&other)outputs.push({key:'post',color:pink,sim:other});
 // Compare transitions at 50% of each supply. Keep actual volts for DC and cursor readouts.
 for(const o of outputs)o.vdd??=s.cell.test.vdd;
 const vMax=Math.max(...outputs.map(o=>o.vdd));
 const relative=s.mode==='tran'&&outputs.some(o=>o.vdd!==vMax);
 const v=relative?1:vMax;
 for(const o of outputs)o.scale=relative?1/o.vdd:1;
 const ref=s.mode==='dc'?outputs.find(o=>o.vdd===vMax):outputs[0];
 const sim=ref?.sim;
 if($('sample'))$('sample').replaceChildren();
 if(sim?.check)return lanes(sim,outputs,v,relative);
 const data=sim?.[s.mode];
 if(!data){
  plot=null;$('scale').textContent='—';
  return text(W/2,H/2,comparing?'표시할 파형이 없습니다. 코너별 결과를 확인하세요.':'시뮬레이션을 실행하면 파형이 표시됩니다.','#b0c5dc',14,'middle')
 }
 const max=data.at(-1)[0];
 wave.span??=max;wave.lo??=0;
 const x=60,y=32,w=W-92,h=H-105,hi=wave.lo+wave.span;
 let low=-.08,high=v+.08;
 for(const t of outputs)for(const row of t.sim[s.mode]){low=Math.min(low,row[2]*t.scale);high=Math.max(high,row[2]*t.scale)}
 const tx=t=>x+w*(t-wave.lo)/wave.span,ty=a=>y+h*(high-a)/(high-low),label=s.mode==='dc'?sim.signals.pulse+' (V)':'Time (ns)';
 plot={x,w,max};$('scale').textContent=Math.round(max/wave.span*100)+'%';
 let b='<defs><clipPath id="frame">'+rect(x,y,w,h,'white')+'</clipPath></defs>'+text(12,20,relative?'% VDD':'V','#acc4df')+text(x+w/2,H-21,label,'#acc4df',13,'middle');
 for(let i=0;i<=6;i++){
  const a=v*i/6;b+=line(x,ty(a),x+w,ty(a),'#314051',1)+text(x-11,ty(a)+4,relative?(a*100).toFixed(1):a.toFixed(2),'#acc4df',12,'end')
 }
 const n=w>490?9:5;
 for(let i=0;i<=n;i++){
  const t=wave.lo+wave.span*i/n;b+=line(tx(t),y,tx(t),y+h,'#314051',1)+text(tx(t),y+h+21,t.toFixed(wave.span<.3?3:2),'#acc4df',12,'middle')
 }
 b+='<g clip-path="url(#frame)">';
 b+=waveLine(data,1,tx,y=>ty(y*ref.scale),teal,'pulse');
 for(const t of outputs)b+=waveLine(t.sim[s.mode],2,tx,y=>ty(y*t.scale),t.color,t.key);
 b+='</g>';
 b+=arrivals(tx,ty,v);
 for(const t of new Set([wave.mark,wave.cursor])){
  if(t==null||t<wave.lo||t>hi)continue;
  const row=sampleAt(data,t),samples=sampleOutputs(outputs,t),px=tx(t);
  b+=line(px,y,px,y+h,white,1,'stroke-dasharray="4 4"')+dot(px,ty(row[1]*ref.scale),4,teal);
  for(const sample of samples)b+=dot(px,ty(sample.v*sample.scale),4,sample.color);
  cursorValues(t,row,sim.signals,samples,relative)
 }
 return b
}
export function draw(){
 if(!s?.cell||s.view==='report')return;
 W=svg.clientWidth;H=svg.clientHeight;if(!W||!H)return;
 if(s.view==='wave'){svg.innerHTML=wavePlot();return}
 z=views[s.view];if(!z)fitCell();hits=[];
 const checks=layout()?layoutChecks():null;
 let b=grid()+(layout()?physical(checks):s.view==='symbol'?standalone():circuit());
 if(s.drag?.type==='marquee' && s.preview){
  const [a,t]=s.drag.start,[u,v]=s.preview;
  b+=rect(Math.min(X(a),X(u)),Math.min(Y(t),Y(v)),Math.abs(X(a)-X(u)),Math.abs(Y(t)-Y(v)),teal,teal,'fill-opacity=".1" stroke-dasharray="5 4"')
 }
 if(s.tool==='paste'&&s.preview)b+=ghost();
 if(s.sel && !s.drag?.delta){
  const {key,i}=s.sel;
  for(const [x,y] of handles(key,translated(key,i,s.cell[key][i]))){
   b+=rect(X(x)-4,Y(y)-4,8,8,amber,'#09182b','rx="1"')
  }
 }
 if(s.preview&&!['pan','select','ruler','via','path','mark'].includes(s.tool)){
  const [x,y]=s.preview;b+=dot(X(x),Y(y),4,amber)
 }
 if(layout())b+=lvsMarker()+'<g id="routing" pointer-events="none"></g><g id="rulers" pointer-events="none"></g>';
 $('scale').textContent=Math.round(z.k/z.base*100)+'%';svg.innerHTML=b;
 if(layout()){drawRouting(checks);drawRulers();if(s.probing)drawPeer()}
}
function route([x,y],[u,v]){
 const [a,b]=s.reverse?[x,v]:[u,y];
 return [[x,y,a,b],[a,b,u,v]].filter(([x,y,u,v])=>x!==u||y!==v)
}
function hiddenCopyLayer(){
 if(layout())return s.clip.parts.flatMap(({key,item})=>key==='vias'?viaMasks(item):[itemLayer(key,item)]).find(name=>!s.filters.visible(name))
}
function ghost(){
 if(hiddenCopyLayer())return '';
 const [x,y]=s.preview,[u,v]=s.clip.anchor;
 const vias=[];
 let b='<g opacity=".76" stroke-dasharray="5 3">';
 for(const {key,item} of s.clip.parts){
  const row=shift(item,key,x-u,y-v);
  if(key==='rects'){
   const [k,a,t,p,q]=row;
   b+=rect(X(a),Y(q),(p-a)*z.k,(q-t)*z.k,colors[k],white,'fill-opacity=".48"')
  }else if(key==='wires'){
   b+=line(X(row[0]),Y(row[1]),X(row[2]),Y(row[3]),amber,2)
  }else if(key==='paths'){
   b+=tracePath(row,-1,true)
  }else if(key==='vias'){
   vias.push(row)
  }else if(key==='placements'){
   b+=mask(row,-1,true)
  }else if(key==='instances'){
   b+=instance(row,-1,true)
  }else if(key==='devices'){
   b+=rect(X(row.x-20),Y(row.y-30),40*z.k,60*z.k,'none',amber)+text(X(row.x),Y(row.y),row.kind,amber,12,'middle')
  }else{
   const [a,t]=row.slice(-2);b+=dot(X(a),Y(t),4,amber)+text(X(a)+6,Y(t),row[0],amber);
  }
 }
 return b+traceVias(vias)+'</g>'
}
function findHandle(sel,[x,y],nearest=false){
 if(!sel)return;
 const {key,i}=sel;
 const h=handles(key,s.cell[key][i]).map(([a,b,edge])=>({a,b,edge,dist:Math.hypot(X(a)-x,Y(b)-y)})).sort((a,b)=>a.dist-b.dist)[0];
 if(h&&(nearest||h.dist<=8))return h
}
function cursorAt(p){
 const h=findHandle(s.sel,p);
 if(!h)return s.tool==='stretch'?'crosshair':'default';
 if(s.sel.key==='paths')return 'move';
 if(s.sel.key==='wires'){
  const a=s.cell.wires[s.sel.i];
  return a[0]===a[2]?'ns-resize':'ew-resize'
 }
 return h.edge+'-resize'
}
function placed(selection){
 // Normalizing T junctions may replace wire indices.
 return selection.filter(a=>a.key!=='wires')
}
function tracking(px,click){
 if(!plot)return;
 wave.cursor=wave.lo+clamp((px-plot.x)/plot.w,0,1)*wave.span;
 if(click)wave.mark=wave.cursor;
 draw()
}
function snapped(screen,e){
 if(layout()&&s.tool!=='via'&&!s.filters.visible(s.layer))return snap(world(...screen));
 if(layout()&&(s.tool==='path'||s.tool==='via')){
  const raw=world(...screen),c=s.cell;
  const ports=c.labels.concat((c.placements||[]).flatMap(p=>portsOf(p,s.layouts)));
  if(s.tool==='via'&&tapTypes.includes(s.via.type)&&s.filters.visible(s.via.type)){
   for(const p of c.placements||[])for(const [x,y] of tapSites(p,s.layouts,s.via.type))ports.push(['','metal1',x,y])
  }
  for(const via of c.vias||[])if(s.filters.visible(via.type)){
   for(const layer of viaLayers(via.type))ports.push(['',layer,via.x,via.y])
  }
  const layers=(s.tool==='via'?s.via.gateStack?['poly','locali','metal1']:viaLayers(s.via.type):[s.layer]).filter(l=>s.filters.visible(l));
  let near=null;
  if(!e?.altKey)for(const layer of layers){
   const point=pathPin(raw,z.k,ports,c.paths||[],layer);
   const dist=([x,y])=>Math.hypot(x-raw[0],y-raw[1]);
   if(point&&(!near||dist(point)<dist(near)))near=point
  }
  if(s.tool==='via'){
   if(!e?.altKey)near??=viaSnap(raw,z.k,c.paths||[],layers);
   s.pathSnap=!!near;return near||snap(raw)
  }
  const last=s.route.last;
  const p=near&&!e?.shiftKey?near:pathPoint(near||raw,last,z.k,e?.shiftKey,e?.altKey);
  s.pathSnap=!!same(near,p);
  return p
 }
 if(layout()&&['label','rect'].includes(s.tool)){
  let best=null,dist=7;
  for(const item of s.cell.placements||[]){
   for(const [,layer,x,y] of portsOf(item,s.layouts)){
    if(layer!==s.layer)continue;
    const d=Math.hypot(X(x)-screen[0],Y(y)-screen[1]);
    if(d<dist){best=[x,y];dist=d}
   }
  }
  if(best)return best
 }
 if(s.view==='sch'&&['wire','pin'].includes(s.tool)){
  let best=null,dist=10;
  for(const item of s.cell.instances||[]){
   for(const {x,y} of instancePins(item,s.symbols)){
    const d=Math.hypot(X(x)-screen[0],Y(y)-screen[1]);
    if(d<dist){best=[x,y];dist=d}
   }
  }
  if(best)return best
 }
 return snap(world(...screen))
}
function down(e){
 if(s.busy||e.button===2)return;e.preventDefault();svg.focus();svg.setPointerCapture(e.pointerId);
 const screen=xy(e);
 if(s.view==='wave'){tracking(screen[0],true);return}
 if(s.tool==='pan'||s.view==='symbol'||e.button===1){s.drag={type:'pan',screen,x:z.x,y:z.y};return}
 if(s.tool==='mark'){
  probeClick(e,layout(),screen,world(...screen),z.k,hits);
  return
 }
 if(s.tool==='ruler'){
  s.drag={type:'ruler',screen,second:!!s.start};
  s.start??=rulerTarget(screen,e);
  trackRuler(screen,e);return
 }
 if(layout()&&['path','label','rect'].includes(s.tool)&&!ui.allowDrawing(s.layer))return;
 const p=snapped(screen,e),[x,y]=p;s.preview=p;
 if(s.tool==='via'){ui.placeVia(x,y);return}
 if(s.tool==='instance'){ui.place(x,y);return}
 if(s.tool==='copy'){
  const hit=pick(screen,e.altKey);
  if(hit){ui.selected(hit);ui.copy(true)}
  return
 }
 if(s.tool==='paste'){
  const hidden=hiddenCopyLayer();
  if(hidden&&!ui.allowDrawing(hidden))return;
  const [u,v]=s.clip.anchor,selection=[];
  if(u===x&&v===y){ui.toast('원본과 다른 위치를 클릭하세요.');return}
  ui.change(c=>{
   if(s.clip.parts.some(p=>p.key==='instances'&&!canPlace(s.symbols,s.name,p.item.cell)))throw Error('순환 참조 또는 없는 심볼입니다.');
   if(s.clip.parts.some(p=>p.key==='placements'&&!canUse(s.layouts,s.name,p.item.cell)))throw Error('순환 참조 또는 없는 레이아웃입니다.');
   const placedItems=paste(c,s.clip,x-u,y-v);
   if(!layout())splitWires(c,s.symbols);
   selection.push(...placed(placedItems))
  },selection);
  ui.tool('select');return
 }
 if(s.tool==='select'||s.tool==='stretch'){
  const handle=!e.shiftKey&&!e.altKey&&findHandle(s.sel,screen);
  const hit=handle?s.sel:pick(screen,e.altKey);
  if(!hit){
   s.drag={type:'marquee',start:p,base:e.shiftKey?s.selection:[]};
   ui.selected(s.drag.base);return
  }
  const active=chosen(hit.key,hit.i);
  if(e.shiftKey){
   ui.selected(active?s.selection.filter(a=>a.i!==hit.i||a.key!==hit.key):[...s.selection,hit]);return
  }
  const edge=handle||(s.tool==='stretch'&&(!active||s.selection.length===1)&&findHandle(hit,screen,hit.key==='rects'));
  if(edge){
   s.drag={type:'resize',edge:edge.edge,start:p,origin:[edge.a,edge.b]};
   ui.selected(hit);return
  }
  s.drag={type:'move',start:p};
  if(!active)ui.selected(hit);
  return
 }
 if(s.tool==='path'){
  const previous=s.route.last;
  if(previous&&same(previous,p)){
   if(s.route.ready)ui.finishPath();
   return
  }
  s.route.extend(p,s.reverse);draw();return
 }
 if(s.tool==='rect'){s.drag={type:'rect',start:p};return}
 if(s.tool==='wire'){
  if(!s.start){s.start=p;draw();return}
  const segments=route(s.start,p);s.start=null;
  ui.change(c=>{c.wires.push(...segments);splitWires(c,s.symbols)});return
 }
 if(['pmos','nmos'].includes(s.tool)){
  ui.change(c=>{c.devices.push({kind:s.tool,x,y,w:s.tool==='pmos'?2:1,l:.15});splitWires(c,s.symbols)},{key:'devices',i:s.cell.devices.length});
  ui.tool('select');return
 }
 ui.addPin(layout()?'labels':'pins',x,y)
}
function target(d,p){
 const {key,i}=s.sel;
 return resize(key,s.cell[key][i],d.edge,p.map((v,j)=>Math.round(d.origin[j]+v-d.start[j])))
}
function move(e){
 if(!s.cell||s.busy)return;
 const [px,py]=xy(e);
 if(s.view==='wave'){tracking(px,false);return}
 if(s.tool==='ruler'&&s.drag?.type!=='pan'){trackRuler([px,py],e);return}
 const p=snapped([px,py],e),d=s.drag;
 $('pos').textContent=layout()?p.map(v=>(v/100).toFixed(2)).join(', ')+' µm':p.join(', ');
 if(d?.type==='pan'){
  z.x=d.x-(px-d.screen[0])/z.k;z.y=d.y-(py-d.screen[1])/z.k*(layout()?-1:1);
  if(s.tool==='ruler'){s.preview=rulerTarget([px,py],e);draw();return}
 }else if(d?.type==='move')d.delta=[p[0]-d.start[0],p[1]-d.start[1]];
 else if(d?.type==='resize'){
  d.next=target(d,p);
  if(d.next&&s.sel.key==='rects'){
   const [,x,y,u,v]=d.next;
   $('pos').textContent=((u-x)/100).toFixed(2)+' × '+((v-y)/100).toFixed(2)+' µm';
  }
 }else if(!d&&['select','stretch'].includes(s.tool)){
  svg.style.cursor=cursorAt([px,py]);return
 }else if(s.tool==='pan'||same(p,s.preview))return;
 s.preview=p;
 if(!d&&s.tool==='mark')return;
 if(!d&&(s.tool==='path'||s.tool==='via'))drawRouting();else draw()
}
function up(e){
 const d=s.drag;s.drag=null;
 if(!d||d.type==='pan')return;
 if(d.type==='ruler'){
  const screen=xy(e),end=rulerTarget(screen,e);
  const dragged=Math.hypot(screen[0]-d.screen[0],screen[1]-d.screen[1])>=3;
  if((d.second||dragged)&&!same(s.start,end))ui.addRuler(s.start,end);
  else trackRuler(screen,e);
  return
 }
 const [x,y]=d.start,[u,v]=snapped(xy(e));
 if(d.type==='marquee'){
  const left=Math.min(X(x),X(u)),top=Math.min(Y(y),Y(v)),right=Math.max(X(x),X(u)),bottom=Math.max(Y(y),Y(v));
  const list=hits.filter(h=>!h.badge&&h.x>=left&&h.y>=top&&h.u<=right&&h.v<=bottom&&!chosen(h.key,h.i));
  ui.selected([...d.base,...list.map(({key,i})=>({key,i}))]);return
 }
 if(x===u&&y===v){
  // Selection redraws replace SVG children, so native dblclick can lose its target.
  const [px,py]=xy(e);
  const child=layout()?hits.find(h=>h.key==='placements'&&px>=h.x&&px<=h.u&&py>=h.y&&py<=h.v):
   s.sel?.key==='instances'?s.sel:null;
  if(d.type==='move'&&s.tool==='select'&&child&&!['paths','vias'].includes(s.sel?.key)){
   const i=child.i;
   const enter=lastClick?.i===i&&e.timeStamp-lastClick.time<500&&Math.hypot(px-lastClick.px,py-lastClick.py)<6;
   lastClick=enter?null:{i,time:e.timeStamp,px,py};
   if(enter){ui.descend(i);return}
  }else lastClick=null;
  draw();return
 }
 lastClick=null;
 if(d.type==='resize'&&s.sel){
  const {key,i}=s.sel,next=target(d,[u,v]);
  if(!next){ui.toast(key==='paths'?'Path 선분의 길이는 0보다 커야 합니다.':'길이와 폭은 0보다 커야 합니다.');draw();return}
  const selection=[];
  ui.change(c=>{
   c[key][i]=next;
   if(key==='wires'){
    splitWires(c,s.symbols);
    const j=c.wires.findIndex(w=>same(w,next)&&same(w.slice(2),next.slice(2)));
    if(j!==-1)selection.push({key,i:j});
   }else selection.push({key,i})
  },selection);
 }else if(d.type==='rect'&&x!==u&&y!==v){
  ui.change(c=>c.rects.push(boxBetween([x,y],[u,v])),{key:'rects',i:s.cell.rects.length});
  ui.tool('select')
 }else if(d.type==='move'&&s.selection.length){
  ui.change(c=>{
   moveItems(c,s.selection,u-x,v-y,s.tool==='stretch'&&!layout(),s.symbols);
   if(!layout())splitWires(c,s.symbols)
  },placed(s.selection))
 }else draw()
}
