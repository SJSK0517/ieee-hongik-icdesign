import rules from './via.json' with {type:'json'};

// Dimensions are Magic paint rectangles on the lab's 0.01 µm grid.
export const viaTypes=rules.cuts;
// Body taps are standalone, outside the ordered Poly through M5 via stack.
export const tapTypes=Object.keys(rules.geometry).filter(k=>rules.geometry[k].tap);
export const contactTypes=[...viaTypes,...tapTypes];
export const routingLayers=rules.layers;
export const defaultWidths=rules.widths;
export const minWidths=rules.minWidths;
export function adjacentLayer(layer,direction){
  const i=rules.layers.indexOf(layer);
  if(i>=0)return rules.layers[i+direction]
}
export const maxSide=rules.maxSide;
export const viaLayers=type=>tapTypes.includes(type)?['locali','metal1']:
  rules.layers.slice(viaTypes.indexOf(type),viaTypes.indexOf(type)+2);
export const viaMasks=({type})=>tapTypes.includes(type)?
  [rules.geometry[type].tap,type,'locali','viali','metal1']:[...viaLayers(type),type];
// The gate shortcut places two ordinary, individually editable vias.
export function viaDraft({type,rows,cols,gateStack},x,y){
  return (gateStack&&type==='polycont'?[type,'viali']:[type]).map(type=>({type,rows,cols,x,y}))
}
export function defaultVia(layer){
  if(viaTypes.includes(layer))return layer;
  // Keep M1 ↔ M2 as the default pair. Higher metals connect down one level.
  const i=rules.layers.indexOf(layer);
  return viaTypes[i>rules.layers.indexOf('metal1')?i-1:i]||'via1'
}

export function viaStack(from,to,[x,y]){
  const a=rules.layers.indexOf(from),b=rules.layers.indexOf(to);
  if(a<0||b<0)throw Error('배선 레이어를 확인하세요.');
  const cuts=viaTypes.slice(Math.min(a,b),Math.max(a,b));
  return (a>b?cuts.reverse():cuts).map(type=>({type,x,y,rows:1,cols:1}))
}

export function viaRects({type,x,y,rows,cols}){
  const {pitch,pads,paint,tap}=rules.geometry[type];
  const dx=(cols-1)*pitch/2,dy=(rows-1)*pitch/2;
  const layers=viaLayers(type);
  if(tap)layers.push(tap);
  const boxes=layers.map((layer,j)=>{
    const h=pads[j]/2;
    return [layer,x-dx-h,y-dy-h,x+dx+h,y+dy+h]
  });
  const h=paint/2;
  for(let b=y-dy;b<=y+dy;b+=pitch)
    for(let a=x-dx;a<=x+dx;a+=pitch){
      boxes.push([type,a-h,b-h,a+h,b+h]);
      if(tap)boxes.push(['viali',a-h,b-h,a+h,b+h])
    }
  return boxes
}

export function viaBounds({type,x,y,cols,rows}){
  const {pitch,pads}=rules.geometry[type],pad=Math.max(...pads);
  const w=((cols-1)*pitch+pad)/2,h=((rows-1)*pitch+pad)/2;
  return [x-w,y-h,x+w,y+h]
}

export function checkVia(via){
  const {type,x,y,rows,cols}=via;
  if(!contactTypes.includes(type)||![x,y,rows,cols].every(Number.isInteger)||
     Math.min(rows,cols)<1||Math.max(rows,cols)>maxSide)throw Error('Via 행과 열은 1~'+maxSide+' 사이의 정수입니다.');
  if(viaBounds(via).some(v=>Math.abs(v)>20000))throw Error('Via 외곽이 ±200 µm를 벗어납니다.')
}

// Reuse a cut at the same site, including a legacy hand-drawn cut.
// Do not split or silently merge a partially overlapping array.
export function newVias(cell,candidates,skip=-1){
  const occupied=new Set(),centres=new Set(),out=[];
  const key=([type,x,y,u,v])=>[type,x+u,y+v].join();
  const centre=v=>[v.type,v.x,v.y].join();
  const cutsOf=v=>viaRects(v).slice(rules.geometry[v.type].pads.length);
  for(const r of cell.rects||[])if(contactTypes.includes(r[0]))occupied.add(key(r));
  let count=0,sites=0;
  for(const [i,via] of (cell.vias||[]).entries()){
    if(i===skip)continue;
    const cuts=cutsOf(via);
    count++;sites+=cuts.length;
    centres.add(centre(via));
    for(const r of cuts)occupied.add(key(r))
  }
  for(const via of candidates){
    checkVia(via);
    // Even-sized arrays have no cut under their centre snap point.
    if(centres.has(centre(via)))continue;
    const cuts=cutsOf(via).map(key);
    if(cuts.every(k=>occupied.has(k)))continue;
    if(cuts.some(k=>occupied.has(k)))throw Error('기존 Via와 일부 위치가 겹칩니다.');
    sites+=cuts.length;
    if(++count>rules.maxVias||sites>rules.maxCuts)throw Error('셀의 Via 개수 한도를 넘었습니다.');
    centres.add(centre(via));
    for(const k of cuts)occupied.add(k);
    out.push(via)
  }
  return out
}

// Prefer the intersection of two route centrelines over either line alone.
export function viaSnap([x,y],scale,paths,layers,radius=8){
  let px=null,py=null,dx=radius,dy=radius;
  for(const {layer,points} of paths){
    if(!layers.includes(layer))continue;
    for(let i=1;i<points.length;i++){
      const [a,b]=points[i-1],[u,v]=points[i];
      if(a===u&&y>=Math.min(b,v)&&y<=Math.max(b,v)&&Math.abs(x-a)*scale<dx){
        px=a;dx=Math.abs(x-a)*scale
      }
      if(b===v&&x>=Math.min(a,u)&&x<=Math.max(a,u)&&Math.abs(y-b)*scale<dy){
        py=b;dy=Math.abs(y-b)*scale
      }
    }
  }
  return px===null&&py===null?null:[px??Math.round(x),py??Math.round(y)]
}
