import {stretchPath} from './path.js';
import {newVias} from './via.js';
// Pin and geometry operations shared by the inspector, canvas and keyboard.
export const roles = {
  pulse:'입력 · 펄스', clock:'클럭 · EN', clock_b:'반전 클럭', high:'입력 · 1', low:'입력 · 0',
  probe:'출력 · 측정', out:'출력', io:'양방향', power:'전원', ground:'접지'
};
export const pinName = /^[a-z][a-z0-9_]{0,63}$/i;
const sameName = (a,b) => a.toUpperCase() === b.toUpperCase();
const match = (rows,name) => rows.find(r=>sameName(r[0],name));
export function cellUsers(name,symbols,layouts) {
  return Object.keys(symbols).filter(n=>symbols[n].children.includes(name)||
    layouts[n].placements?.some(i=>i.cell===name));
}
export function cellNameError(names,name) {
  if(!name)return '셀 이름을 입력하세요.';
  if(!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name))return '영문자로 시작하고 영문, 숫자, 밑줄만 사용해 32자 이내로 입력하세요.';
  if(names.some(n=>sameName(n,name)))return '이미 사용 중인 셀 이름입니다. 다른 이름을 입력하세요.';
  return '';
}
export function suggestCellName(names,source='') {
  const used=new Set(names.map(n=>n.toLowerCase()));
  for(let i=1;;i++){
    const suffix=i===1?'_copy':'_copy'+i;
    const name=source?source.slice(0,32-suffix.length)+suffix:'cell'+i;
    if(!used.has(name.toLowerCase()))return name;
  }
}
export function cellDraft(source,blank,kind,schematicOnly=false) {
  if(blank)return {devices:[],pins:[],wires:[],labels:[],rects:[],test:{...source.test,bench:'dc'}};
  // Preserve inferred symbols such as the inverter when the new cell has a different name.
  const draft=structuredClone({...source,symbol:source.symbol??{kind}});
  if(schematicOnly){
    draft.rects=[];draft.labels=[];
    for(const key of ['placements','paths','vias'])delete draft[key];
    for(const d of draft.devices)delete d.layoutName
  }
  return draft;
}
export function roleOf(pin,cell) {
  if(pin.length===4)return pin[1];
  const legacy = {IN:'pulse',OUT:'probe',B:cell.test.b===0?'low':'high',VDD:'power',VSS:'ground'};
  return legacy[pin[0].toUpperCase()] || 'io';
}
export function newName(rows,base) {
  if(!match(rows,base))return base;
  for(let i=1;;i++){
    const suffix='_'+i;
    const name=base.slice(0,64-suffix.length)+suffix;
    if(!match(rows,name))return name;
  }
}
export function defaultRole(c,name) {
  const free=role=>!c.pins.some(p=>roleOf(p,c)===role);
  if(/^(vdd|vcc|vpwr|avdd)$/i.test(name))return 'power';
  if(/^(vss|gnd|vgnd|avss)$/i.test(name))return 'ground';
  if(/^(out|y|z|q|vout|dout)/i.test(name))return free('probe')?'probe':'out';
  return free('pulse')?'pulse':'high';
}
export function assignRole(c,index,role) {
  // The bench drives one pulse and probes one output. Preserve other pins.
  c.pins=c.pins.map((p,i)=>{
    if(i===index)return [p[0],role,...p.slice(-2)];
    if(['pulse','probe','clock','clock_b'].includes(role) && roleOf(p,c)===role)
      return [p[0],role==='probe'?'out':'high',...p.slice(-2)];
    return p;
  });
}
export function checkName(c,key,i,name) {
  if(!pinName.test(name))return '영문자로 시작하는 영문·숫자·밑줄 1~64자를 입력하세요.';
  if(c[key].some((p,j)=>j!==i && sameName(p[0],name)))return name+' 핀이 이미 있습니다.';
  const linked=key==='pins'?'labels':'pins';
  const old=c[key][i]?.[0];
  if(old && !sameName(old,name) && match(c[linked],old) && match(c[linked],name))
    return '반대쪽 뷰에 같은 이름이 있습니다. 다른 이름을 선택하세요.';
  return '';
}
export function rename(c,key,i,name) {
  const error=checkName(c,key,i,name);
  if(error)throw Error(error);
  const old=c[key][i][0];
  const port=match(c.symbol?.pins||[],old);
  if(port)port[0]=name;
  for(const view of ['pins','labels']){
    const row=match(c[view],old);
    if(!row)continue;
    if(view==='pins' && row.length===3)row.splice(1,0,roleOf(row,c));
    row[0]=name;
  }
}
export function shift(item,key,dx,dy) {
  if(key==='devices'||key==='instances'||key==='placements'||key==='vias')return {...item,x:item.x+dx,y:item.y+dy};
  if(key==='paths')return {...item,points:item.points.map(([x,y])=>[x+dx,y+dy])};
  const a=[...item],n=['wires','rects'].includes(key)?4:2;
  for(let j=a.length-n;j<a.length;j+=2){a[j]+=dx;a[j+1]+=dy}
  return a;
}
export function handles(key,item) {
  if(key==='paths')return item.points.map(([x,y],i)=>[x,y,i]);
  if(key==='wires'){
    const [x,y,u,v]=item;
    return [[x,y,'a'],[u,v,'b']];
  }
  if(key!=='rects')return [];
  const [,x,y,u,v]=item,m=(x+u)/2,n=(y+v)/2;
  return [[x,y,'sw'],[m,y,'s'],[u,y,'se'],[u,n,'e'],[u,v,'ne'],[m,v,'n'],[x,v,'nw'],[x,n,'w']];
}
export function resize(key,item,edge,[x,y]) {
  if(key==='paths')return stretchPath(item,edge,[x,y]);
  const a=[...item];
  if(key==='wires'){
    const k=edge==='a'?0:2;
    if(a[0]===a[2])a[k+1]=y;
    else a[k]=x;
    if(a[0]===a[2]&&a[1]===a[3])return null;
  }else{
    if(edge.includes('w'))a[1]=x;
    if(edge.includes('e'))a[3]=x;
    if(edge.includes('s'))a[2]=y;
    if(edge.includes('n'))a[4]=y;
    if(a[1]>=a[3]||a[2]>=a[4])return null;
  }
  return a;
}
export function offsetRect([layer,x,y,u,v],amount) {
  if(x-amount>=u+amount||y-amount>=v+amount)return null;
  return [layer,x-amount,y-amount,u+amount,v+amount];
}
export function clipboard(c,selection,view) {
  const parts=selection.map(({key,i})=>{
    const item=c[key][i];
    const copy=key==='pins'?[item[0],roleOf(item,c),...item.slice(-2)]:structuredClone(item);
    return {key,item:copy};
  });
  const {key,item}=parts[0];
  const anchor=key==='devices'||key==='instances'||key==='placements'||key==='vias'?[item.x,item.y]:key==='wires'?item.slice(0,2):
    key==='paths'?item.points[0]:key==='rects'?item.slice(1,3):item.slice(-2);
  return {view,anchor,parts};
}
export function paste(c,clip,dx,dy) {
  const selection=[];
  const copies=clip.parts.filter(p=>p.key==='vias').map(p=>shift(p.item,'vias',dx,dy));
  if(copies.length&&newVias(c,copies).length!==copies.length)throw Error('이 위치에 같은 Via가 있습니다.');
  for(const {key,item} of clip.parts){
    const copy=shift(item,key,dx,dy);
    if(key==='instances'||key==='placements'){
      c[key]??=[];
      copy.name=instanceName(c,copy.name,-1,key)
    }
    if(key==='paths'||key==='vias')c[key]??=[];
    if(key==='devices')delete copy.layoutName;
    if(key==='pins'||key==='labels')copy[0]=newName(c[key],copy[0]);
    if(key==='pins' && ['pulse','probe','clock','clock_b'].includes(copy[1]) && c.pins.some(p=>roleOf(p,c)===copy[1]))
      copy[1]=copy[1]==='probe'?'out':'high';
    selection.push({key,i:c[key].push(copy)-1});
  }
  return selection;
}
export function removeItems(c,selection){
  for(const {key,i} of [...selection].sort((a,b)=>b.i-a.i)){
    if(key==='pins'&&c.symbol?.pins)c.symbol.pins=c.symbol.pins.filter(p=>p[0]!==c.pins[i][0]);
    if(key==='placements')for(const d of c.devices){
      if(d.layoutName===c[key][i].name)delete d.layoutName
    }
    c[key].splice(i,1)
  }
}
export function instanceName(c,base='X1',index=-1,key='instances'){
  const used=name=>(c[key]||[]).some((a,i)=>i!==index&&sameName(a.name,name));
  if(!used(base))return base;
  const root=base.replace(/\d+$/,'');
  for(let i=1;;i++){
    const suffix=String(i);
    const name=root.slice(0,32-suffix.length)+suffix;
    if(!used(name)&&!/^XM\d+$/i.test(name))return name
  }
}
export function canPlace(symbols,root,child,seen=new Set()){
  if(child===root||!Object.hasOwn(symbols,child)||!symbols[child].ports.length)return false;
  if(seen.has(child))return true;
  seen.add(child);
  return symbols[child].children.every(key=>canPlace(symbols,root,key,seen))
}
export function instancePins(item,symbols){
  return (symbols[item.cell]?.ports||[]).map(p=>({...p,x:item.x+(item.flip?-p.x:p.x),y:item.y+p.y}))
}
export function terminals(key,item,symbols={}){
  if(key==='instances')return instancePins(item,symbols).map(p=>[p.x,p.y]);
  if(key==='pins')return [item.slice(-2)];
  if(key==='devices'){
    const {x,y}=item;
    return [[x-20,y],[x+20,y],[x+20,y-30],[x+20,y+30]];
  }
  return [];
}
export function splitWires(c,symbols={}){
  // Split T junctions at endpoints. Interior to interior crossings stay separate.
  const points=c.wires.flatMap(([x,y,u,v])=>[[x,y],[u,v]]).concat(
    c.pins.map(p=>p.slice(-2)), c.devices.flatMap(d=>terminals('devices',d)),
    (c.instances||[]).flatMap(d=>terminals('instances',d,symbols)));
  const parts=new Map();
  for(const [x,y,u,v] of c.wires){
    const p=points.filter(([a,b])=>a>=Math.min(x,u)&&a<=Math.max(x,u)&&b>=Math.min(y,v)&&b<=Math.max(y,v))
      .sort(([a,b],[m,n])=>a-m||b-n);
    p.slice(1).forEach((q,i)=>{
      if(q[0]!==p[i][0]||q[1]!==p[i][1]){
        const w=p[i].concat(q);
        parts.set(w.join(),w);
      }
    });
  }
  c.wires=[...parts.values()];
}
export function moveItems(c,selection,dx,dy,stretch,symbols={}){
  const moving=new Set(selection.filter(p=>p.key==='vias').map(p=>p.i));
  if(moving.size){
    const rest=c.vias.filter((_,i)=>!moving.has(i));
    const next=[...moving].map(i=>shift(c.vias[i],'vias',dx,dy));
    if(newVias({...c,vias:rest},next).length!==moving.size)throw Error('이 위치에 같은 Via가 있습니다.')
  }
  const moved=new Set(),fixed=new Set(),selectedWires=new Set();
  for(const key of ['pins','devices','instances']){
    (c[key]||[]).forEach((item,i)=>{
      const points=selection.some(sel=>sel.key===key&&sel.i===i)?moved:fixed;
      for(const p of terminals(key,item,symbols))points.add(p.join());
    });
  }
  for(const {key,i} of selection){
    if(key==='wires'){
      selectedWires.add(i);
      moved.add(c.wires[i].slice(0,2).join());
      moved.add(c.wires[i].slice(2).join());
    }
    c[key][i]=shift(c[key][i],key,dx,dy);
  }
  if(stretch){
    c.wires=c.wires.flatMap(([x,y,u,v],i)=>{
      if(selectedWires.has(i))return [[x,y,u,v]];
      const a=moved.has([x,y].join())&&!fixed.has([x,y].join());
      const b=moved.has([u,v].join())&&!fixed.has([u,v].join());
      if(a===b)return [shift([x,y,u,v],'wires',a?dx:0,a?dy:0)];
      const [sx,sy,tx,ty]=a?[u,v,x+dx,y+dy]:[x,y,u+dx,v+dy];
      if(sx===tx||sy===ty)return [[sx,sy,tx,ty]];
      return x===u?[[sx,sy,sx,ty],[sx,ty,tx,ty]]:[[sx,sy,tx,sy],[tx,sy,tx,ty]];
    });
    for(const p of fixed)if(moved.has(p)){
      const [x,y]=p.split(',').map(Number);
      c.wires.push([x,y,x+dx,y],[x+dx,y,x+dx,y+dy]);
    }
  }
}
