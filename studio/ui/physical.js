import {variant,partner,contactFields} from './mos.js';
// Display filters belong to the editor, never to the cell or its undo history.
// An instance frame is picked as a unit. Its masks and ports keep their own layers.
export const frameLayer='@frames';
export function itemLayer(key,item){
  if(key==='rects')return item[0];
  if(key==='labels')return item[1];
  if(key==='paths')return item.layer;
  if(key==='vias')return item.type;
  if(key==='placements')return frameLayer
}
export class LayerFilter {
  constructor(names){
    this.names=[...names,frameLayer];
    this.hidden=new Set();
    this.unselectable=new Set()
  }
  visible(name){return !this.hidden.has(name)}
  selectable(name){return this.visible(name)&&!this.unselectable.has(name)}
  setEnabled(field,name,checked){
    const group=this[field];
    for(const key of name?[name]:this.names){
      if(checked)group.delete(key);else group.add(key)
    }
  }
  isolate(name){
    this.setEnabled('hidden',null,false);
    this.hidden.delete(name)
  }
  reset(){
    this.hidden.clear();this.unselectable.clear()
  }
  filterSelection(c,list){
    return list.filter(({key,i})=>this.selectable(itemLayer(key,c[key][i])))
  }
}
// Layout coordinates are integer units of 0.01 µm, with Y pointing upwards.
// Match the transform stored by Magic in each "use" record.
export const matrices={
  R0:[1,0,0,1], R90:[0,-1,1,0], R180:[-1,0,0,-1], R270:[0,1,-1,0],
  MX:[1,0,0,-1], MY:[-1,0,0,1], MXR90:[0,1,1,0], MYR90:[0,-1,-1,0]
};
export function transform(item,x,y){
  const [a,b,c,d]=matrices[item.orient||'R0'];
  return [item.x+a*x+b*y,item.y+c*x+d*y]
}
function transformBox(item,[x,y,u,v]){
  const [a,b]=transform(item,x,y),[m,n]=transform(item,u,v);
  return [Math.min(a,m),Math.min(b,n),Math.max(a,m),Math.max(b,n)]
}
export function canUse(lib,root,name,seen=new Set()){
  if(root===name||!Object.hasOwn(lib,name))return false;
  if(seen.has(name))return true;
  seen.add(name);
  const c=lib[name],uses=c.placements||[];
  return !!(uses.length||c.rects.length)&&uses.every(p=>canUse(lib,root,p.cell,seen))
}
export function portsOf(item,lib){
  return lib[variant(item)].labels.map(([pin,layer,x,y])=>[pin,layer,...transform(item,x,y)])
}
// Optional snap guides for manual well/substrate taps. They are never ports.
export function tapSites(item,lib,type){
  const guide=lib[variant(item)].tapGuide;
  return guide&&guide.type===type?guide.points.map(([x,y])=>transform(item,x,y)):[]
}
// Saved cell views are immutable for the lifetime of one library response.
const boundsCache=new WeakMap();
export function bounds(item,lib){
  const view=lib[variant(item)];
  if(!boundsCache.has(view)){
    const shapes=view.rects.map(a=>a.slice(1));
    for(const child of view.placements||[])shapes.push(bounds(child,lib));
    const extents=shapes.reduce(([x,y,u,v],[l,b,r,t])=>
      [Math.min(x,l),Math.min(y,b),Math.max(u,r),Math.max(v,t)],[Infinity,Infinity,-Infinity,-Infinity]);
    boundsCache.set(view,extents)
  }
  return transformBox(item,boundsCache.get(view))
}
export function reorient(item,lib,orient){
  // Keep the lower left corner fixed, even on asymmetric cells.
  const [x,y]=bounds(item,lib);
  const next={...item,orient};
  const [u,v]=bounds(next,lib);
  return {...next,x:next.x+x-u,y:next.y+y-v}
}
export function atCorner(cell,lib,x,y,orient='R0',params){
  const item={cell,x:0,y:0,orient};
  if(params)item.params={...params};
  const [l,b]=bounds(item,lib);
  return {...item,x:x-l,y:y-b}
}
// Keep the placed lower-left corner fixed even after rotating or mirroring.
export function retuneMOS(c,key,i,params,lib){
  const a=c[key][i];
  const placement=key==='devices'?c.placements?.find(p=>p.name===a.layoutName&&p.cell===a.kind):
    key==='placements'?a:partner(c,a,key);
  const symbol=key==='instances'?a:placement&&partner(c,placement,'placements');
  const device=key==='devices'?a:placement&&c.devices.find(d=>d.layoutName===placement.name&&d.kind===placement.cell);
  if(placement){
    const old=placement.params||lib[placement.cell].mos;
    // Changing only contacts may shrink the box. Keep diffusion and the
    // source/drain access points fixed, including for mirrored placements.
    if(old&&old.w===params.w&&old.l===params.l&&(old.nf??1)===params.nf){
      placement.params={...params}
    }else{
      const [x,y]=bounds(placement,lib);
      Object.assign(placement,atCorner(placement.cell,lib,x,y,placement.orient,params))
    }
  }
  if(symbol)symbol.params={...params};
  if(device){
    for(const k of contactFields)delete device[k];
    Object.assign(device,params)
  }
}
export function nextRotation(orient='R0'){
  const [a,b,c,d]=matrices[orient];
  return Object.keys(matrices).find(k=>matrices[k].join()===[-c,-d,a,b].join())
}
export function shapesOf(item,lib,levels=16,depths=null,depth=1){
  const view=lib[variant(item)],rects=[],frames=[];
  if(levels>0){
    for(const [layer,...box] of view.rects){
      rects.push([layer,...transformBox(item,box)]);
      depths?.push(depth)
    }
    for(const child of view.placements||[]){
      const sub=shapesOf(child,lib,levels-1,depths,depth+1);
      for(const [layer,...box] of sub.rects)rects.push([layer,...transformBox(item,box)]);
      frames.push({name:child.name,cell:child.cell,box:transformBox(item,bounds(child,lib))});
      for(const frame of sub.frames)frames.push({...frame,box:transformBox(item,frame.box),nested:true})
    }
  }
  return {rects,frames}
}
export function unplaced(c,lib,root){
  return (c.instances||[]).filter(item=>canUse(lib,root,item.cell)&&
    !c.placements?.some(p=>p.name.toUpperCase()===item.name.toUpperCase()))
}

// Rulers use layout coordinates. Screen pixels only determine the snap radius.
export function rulerPoint([x,y],boxes,radius,start,axis=false){
  const vertical=axis&&start&&Math.abs(x-start[0])<Math.abs(y-start[1]);
  const horizontal=axis&&start&&!vertical;
  if(vertical)x=start[0];
  if(horizontal)y=start[1];
  let col,row;
  const limit=radius*radius;
  for(const [l,b,r,t] of boxes){
    if(x<l-radius||x>r+radius||y<b-radius||y>t+radius)continue;
    const a=x<(l+r)/2?l:r,c=y<(b+t)/2?b:t;
    const px=Math.max(l,Math.min(x,r)),py=Math.max(b,Math.min(y,t));
    const dx=(a-x)**2+(py-y)**2,dy=(px-x)**2+(c-y)**2;
    if(!vertical&&(!horizontal||py===y)&&dx<=limit&&(!col||dx<col.dist)){
      col={dist:dx,x:a,y:Math.round(py),b,t}
    }
    if(!horizontal&&(!vertical||px===x)&&dy<=limit&&(!row||dy<row.dist)){
      row={dist:dy,x:Math.round(px),y:c,l,r}
    }
  }
  // Combine perpendicular edges only where their finite segments meet.
  if(col&&row&&col.x>=row.l&&col.x<=row.r&&row.y>=col.b&&row.y<=col.t){
    return {point:[col.x,row.y],edge:true}
  }
  const best=col&&(!row||col.dist<=row.dist)?col:row;
  return best?{point:[best.x,best.y],edge:true}:{point:[Math.round(x),Math.round(y)],edge:false}
}
export function measure([x,y],[u,v]){
  const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
  const um=n=>(n/100).toFixed(2);
  return {length,dx:um(dx),dy:um(dy),distance:dx&&dy?(length/100).toFixed(3):um(length)}
}
// Keep the smallest tick at least ten pixels wide, in 1/2/5 decades.
export function rulerStep(scale){
  const min=Math.max(1,10/scale),decade=10**Math.floor(Math.log10(min));
  return [1,2,5,10].find(n=>n*decade>=min)*decade
}
