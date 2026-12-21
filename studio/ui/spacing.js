// Fast local checks on Magic paint rectangles. All distances are in 0.01 µm.
import rules from './via.json' with {type:'json'};
import {pathRects} from './path.js';
import {viaRects} from './via.js';
import {shapesOf} from './physical.js';

const spacing={...rules.spacing,...rules.tapSpacing};
const wide=r=>Math.min(r[3]-r[1],r[4]-r[2])>rules.wideAbove;
const cut=layer=>Object.hasOwn(rules.geometry,layer);

// Keep the actual facing edges, including diagonal nearest-corner distances.
export function spacingGap(a,b){
  const layer=a[0];
  if(layer!==b[0])return;
  const isCut=cut(layer);
  let min=isCut?rules.geometry[layer].spacing:spacing[layer];
  if(!min)return;
  if(rules.wideSpacing[layer]&&(wide(a)||wide(b)))min=rules.wideSpacing[layer];
  const x=Math.max(a[1],b[1]),y=Math.max(a[2],b[2]);
  const u=Math.min(a[3],b[3]),v=Math.min(a[4],b[4]);
  const dx=x-u,dy=y-v;
  if(dx<=0&&dy<=0){
    // Joined wires and landing pads merge. A point alone is not a connection.
    if(!isCut&&(dx<0||dy<0))return;
    // A route reuses a cut already placed at the same centre.
    if(isCut&&a[1]+a[3]===b[1]+b[3]&&a[2]+a[4]===b[2]+b[4])return
  }
  const d2=Math.max(0,dx)**2+Math.max(0,dy)**2;
  if(d2>=min*min)return;
  const box=[Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)];
  return {layer,box,distance:Math.sqrt(d2),min,axis:dx>0&&dy<0?1:dy>0&&dx<0?0:-1}
}

// A wire can bridge two rectangles or cover part of their facing edges.
// Keep only the intervals where the gap is still open in the combined paint.
function exposed(issue,others){
  const {layer,box,axis}=issue;
  if(cut(layer)||!others.length)return [issue];
  const [x,y,u,v]=box;
  let spans=axis<0?null:[[box[axis],box[axis+2]]];
  for(const [,l,b,r,t] of others){
    if(l>=u||r<=x||b>=v||t<=y)continue;
    if(!spans)return [];
    const lo=axis===0?l:b,hi=axis===0?r:t;
    const next=[];
    for(const [a,z] of spans){
      if(hi<=a||lo>=z)next.push([a,z]);
      else{
        if(a<lo)next.push([a,lo]);
        if(hi<z)next.push([hi,z])
      }
    }
    if(!next.length)return [];
    spans=next
  }
  if(!spans)return [issue];
  return spans.map(([a,z])=>{
    const part=box.slice();
    part[axis]=a;part[axis+2]=z;
    return {...issue,box:part}
  })
}

function group(rects){
  const layers=new Map();
  for(const r of rects){
    const name=r[0];
    if(!spacing[name]&&!cut(name))continue;
    if(!layers.has(name))layers.set(name,[]);
    layers.get(name).push(r)
  }
  return layers
}

// Index the fixed geometry by layer and X extent once per edit. A long wire
// starting far to the left must still be found by a small query near its end.
export function makeIndex(rects){
  const layers=group(rects);
  const index=new Map();
  for(const [layer,rows] of layers){
    const right=[];
    rows.sort((a,b)=>a[1]-b[1]);
    for(const r of rows)right.push(Math.max(right.at(-1)??-Infinity,r[3]));
    const radius=rules.wideSpacing[layer]??spacing[layer]??rules.geometry[layer].spacing;
    index.set(layer,([,x,y,u,v])=>{
      let lo=0,hi=rows.length;
      while(lo<hi){
        const i=(lo+hi)>>1;
        if(right[i]<=x-radius)lo=i+1;else hi=i
      }
      const near=[];
      for(let i=lo;i<rows.length&&rows[i][1]<u+radius;i++){
        const r=rows[i];
        if(r[3]>x-radius&&r[2]<v+radius&&r[4]>y-radius)near.push(r)
      }
      return near
    })
  }
  return index
}

function inspect(index,proposed,existing){
  // Stored shapes are already in the fixed index. During pointer tracking,
  // only index the new sections and check those against both sets of shapes.
  const draft=existing&&makeIndex(proposed),seen=new Set(),issues=new Map();
  const record=(gap,near)=>{
    for(const part of exposed(gap,near)){
      const key=[part.layer,...part.box].join();
      if(!issues.has(key)||issues.get(key).min<part.min)issues.set(key,part)
    }
  };
  for(const a of proposed){
    const layer=a[0],near=index.get(layer)?.(a)||[];
    if(draft?.has(layer))near.push(...draft.get(layer)(a));
    seen.add(a);
    for(const b of near){
      if(seen.has(b))continue;
      const issue=spacingGap(a,b);
      if(issue)record(issue,near)
    }
  }
  for(const issue of existing||[])record(issue,draft.get(issue.layer)?.([issue.layer,...issue.box])||[]);
  return [...issues.values()]
}

const paint=(paths,vias)=>paths.flatMap(pathRects).concat(vias.flatMap(viaRects));

export function spacingChecker(cell,layouts){
  const context=cell.rects.slice();
  // Display depth and selection filters must not remove real obstacles.
  for(const item of cell.placements||[]){
    for(const r of shapesOf(item,layouts).rects)context.push(r)
  }
  const shapes=context.concat(paint(cell.paths||[],cell.vias||[]));
  const index=makeIndex(shapes);
  const existing=inspect(index,shapes);
  const centres=new Set((cell.vias||[]).map(v=>[v.type,v.x,v.y].join()));
  return (paths=[],vias=[])=>{
    if(!paths.length&&!vias.length)return existing;
    const fresh=vias.filter(v=>v.rows!==1||v.cols!==1||!centres.has([v.type,v.x,v.y].join()));
    return inspect(index,paint(paths,fresh),existing)
  }
}
