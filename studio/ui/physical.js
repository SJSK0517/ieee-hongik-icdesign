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
  return lib[item.cell].labels.map(([pin,layer,x,y])=>[pin,layer,...transform(item,x,y)])
}
// Saved cell views are immutable for the lifetime of one library response.
const boundsCache=new WeakMap();
export function bounds(item,lib){
  const view=lib[item.cell];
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
export function atCorner(cell,lib,x,y,orient='R0'){
  const item={cell,x:0,y:0,orient};
  const [l,b]=bounds(item,lib);
  return {...item,x:x-l,y:y-b}
}
export function nextRotation(orient='R0'){
  const [a,b,c,d]=matrices[orient];
  return Object.keys(matrices).find(k=>matrices[k].join()===[-c,-d,a,b].join())
}
export function shapesOf(item,lib,levels=16){
  const view=lib[item.cell],rects=[],frames=[];
  if(levels>0){
    for(const [layer,...box] of view.rects)rects.push([layer,...transformBox(item,box)]);
    for(const child of view.placements||[]){
      const sub=shapesOf(child,lib,levels-1);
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
