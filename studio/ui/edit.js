// Pin and geometry operations shared by the inspector, canvas and keyboard.
export const roles = {
  pulse:'입력 · 펄스', clock:'클럭 · EN', clock_b:'반전 클럭', high:'입력 · 1', low:'입력 · 0',
  probe:'출력 · 측정', out:'출력', io:'양방향', power:'전원', ground:'접지'
};
export const pinName = /^[a-z][a-z0-9_]{0,63}$/i;
const sameName = (a,b) => a.toUpperCase() === b.toUpperCase();
const match = (rows,name) => rows.find(r=>sameName(r[0],name));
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
  for(const view of ['pins','labels']){
    const row=match(c[view],old);
    if(!row)continue;
    if(view==='pins' && row.length===3)row.splice(1,0,roleOf(row,c));
    row[0]=name;
  }
}
export function shift(item,key,dx,dy) {
  if(key==='devices')return {...item,x:item.x+dx,y:item.y+dy};
  const a=[...item],n=['wires','rects'].includes(key)?4:2;
  for(let j=a.length-n;j<a.length;j+=2){a[j]+=dx;a[j+1]+=dy}
  return a;
}
export function handles(key,item) {
  if(key==='wires'){
    const [x,y,u,v]=item;
    return [[x,y,'a'],[u,v,'b']];
  }
  if(key!=='rects')return [];
  const [,x,y,u,v]=item,m=(x+u)/2,n=(y+v)/2;
  return [[x,y,'sw'],[m,y,'s'],[u,y,'se'],[u,n,'e'],[u,v,'ne'],[m,v,'n'],[x,v,'nw'],[x,n,'w']];
}
export function resize(key,item,edge,[x,y]) {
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
  const anchor=key==='devices'?[item.x,item.y]:key==='wires'?item.slice(0,2):
    key==='rects'?item.slice(1,3):item.slice(-2);
  return {view,anchor,parts};
}
export function paste(c,clip,dx,dy) {
  const selection=[];
  for(const {key,item} of clip.parts){
    const copy=shift(item,key,dx,dy);
    if(key==='pins'||key==='labels')copy[0]=newName(c[key],copy[0]);
    if(key==='pins' && ['pulse','probe','clock','clock_b'].includes(copy[1]) && c.pins.some(p=>roleOf(p,c)===copy[1]))
      copy[1]=copy[1]==='probe'?'out':'high';
    selection.push({key,i:c[key].push(copy)-1});
  }
  return selection;
}
export function removeItems(c,selection){
  for(const {key,i} of [...selection].sort((a,b)=>b.i-a.i))c[key].splice(i,1);
}
export function terminals(key,item){
  if(key==='pins')return [item.slice(-2)];
  if(key==='devices'){
    const {x,y}=item;
    return [[x-20,y],[x+20,y],[x+20,y-30],[x+20,y+30]];
  }
  return [];
}
export function splitWires(c){
  // Split T junctions at endpoints. Interior to interior crossings stay separate.
  const points=c.wires.flatMap(([x,y,u,v])=>[[x,y],[u,v]]).concat(
    c.pins.map(p=>p.slice(-2)), c.devices.flatMap(d=>terminals('devices',d)));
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
export function moveItems(c,selection,dx,dy,stretch){
  const moved=new Set(),fixed=new Set(),selectedWires=new Set();
  for(const key of ['pins','devices']){
    c[key].forEach((item,i)=>{
      const points=selection.some(sel=>sel.key===key&&sel.i===i)?moved:fixed;
      for(const p of terminals(key,item))points.add(p.join());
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
