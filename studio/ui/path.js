import {viaStack,newVias,defaultWidths} from './via.js';
// Layout paths are open Manhattan polylines. One grid unit is 0.01 µm.
export const pathLayers=Object.keys(defaultWidths);
const same=([x,y],[u,v])=>x===u&&y===v;

export function extendPath(points,end,reverse=false){
  if(!points.length)return [end];
  const last=points.at(-1);
  if(same(last,end))return points;
  const [x,y]=last,[u,v]=end;
  if(x===u||y===v)return [...points,end];
  return [...points,reverse?[x,v]:[u,y],end]
}

export function compactPath(points){
  const out=[];
  for(const p of points){
    if(out.length&&same(p,out.at(-1)))continue;
    if(out.length>=2){
      const [x,y]=out.at(-2),[u,v]=out.at(-1);
      if((x===u&&u===p[0]&&(v-y)*(p[1]-v)>0)||(y===v&&v===p[1]&&(u-x)*(p[0]-u)>0))out.pop()
    }
    out.push(p)
  }
  return out
}

export function pathRects({layer,points,width}){
  // Match engine.path_rects, including the extra positive grid unit for odd widths.
  const lo=Math.floor(width/2),hi=width-lo;
  return points.slice(1).map(([u,v],i)=>{
    const [x,y]=points[i];
    return [layer,Math.min(x,u)-lo,Math.min(y,v)-lo,Math.max(x,u)+hi,Math.max(y,v)+hi]
  })
}

export function pathLength(points){
  return points.slice(1).reduce((sum,[x,y],i)=>sum+Math.abs(x-points[i][0])+Math.abs(y-points[i][1]),0)
}

export function stretchPath(path,i,p){
  const points=path.points.map(q=>[...q]);
  const old=points[i];
  const next=[...p];
  for(const j of [i-1,i+1]){
    if(!points[j])continue;
    const axis=old[0]===points[j][0]?0:1;
    if(i===0||i===points.length-1)next[axis]=old[axis];
    else points[j][axis]=next[axis]
  }
  points[i]=next;
  for(let j=1;j<points.length;j++){
    const [a,b]=points[j-1],[x,y]=points[j];
    if((a===x)===(b===y))return null
  }
  return {...path,points}
}

export function pathPin(raw,scale,ports,paths,layer,radius=8){
  let point=null,nearest=radius;
  function consider(x,y){
    const d=Math.hypot(x-raw[0],y-raw[1])*scale;
    if(d<nearest){nearest=d;point=[x,y]}
  }
  for(const [,l,x,y] of ports)if(l===layer)consider(x,y);
  if(point)return point;
  for(const p of paths)if(p.layer===layer)for(const [x,y] of p.points)consider(x,y);
  return point
}

// Keep free clicks near a horizontal or vertical run from making a tiny jog.
export function pathPoint([x,y],last,scale,axis=false,free=false){
  const p=[Math.round(x),Math.round(y)];
  if(!last||free&&!axis)return p;
  const i=Math.abs(x-last[0])<Math.abs(y-last[1])?0:1;
  if(axis||Math.abs(p[i]-last[i])*scale<=4)p[i]=last[i];
  return p
}

export function checkPath(path){
  if(!Number.isInteger(path.width)||path.width<1||path.width>10000)throw Error('배선 폭은 0.01~100 µm입니다.');
  if(path.points.length<2||path.points.length>601)throw Error('배선은 1~600개 선분으로 그리세요.');
  if(pathRects(path).some(r=>r.slice(1).some(n=>Math.abs(n)>20000)))throw Error('배선 외곽이 ±200 µm를 벗어납니다.')
}

// Keep every section provisional until a single commit. A section with
// only a start point can anchor a via but never becomes an empty Path.
export class PathDraft {
  legs=[];
  points=[];
  get last(){return this.points.at(-1)}
  get started(){return !!this.points.length}
  get ready(){return this.points.length>1||this.legs.some(p=>p.points.length>1)}
  extend(point,reverse){this.points=extendPath(this.points,point,reverse)}
  switchLayer(from,width,to){
    if(from===to||!this.started)return;
    // Changing one's mind at the same vertex replaces the pending switch.
    if(this.points.length===1&&this.legs.length){
      if(this.legs.at(-1).layer===to)return this.back();
      return
    }
    this.legs.push({layer:from,width,points:this.points});
    this.points=[this.last]
  }
  back(){
    if(this.points.length>1||!this.legs.length){this.points.pop();return}
    const prev=this.legs.pop();
    this.points=prev.points;
    return prev
  }
  vias(layer){
    return this.legs.flatMap((p,i)=>viaStack(p.layer,this.legs[i+1]?.layer||layer,p.points.at(-1)))
  }
  finish(cell,layer,width){
    if(!this.ready)throw Error('시작점과 끝점을 클릭하세요.');
    const paths=[...this.legs,{layer,width,points:this.points}]
      .filter(p=>p.points.length>1).map(p=>({...p,points:compactPath(p.points)}));
    for(const p of paths)checkPath(p);
    const all=(cell.paths||[]).concat(paths);
    if(all.length>600||all.reduce((n,p)=>n+p.points.length-1,0)>2400)throw Error('셀의 배선 개수 한도를 넘었습니다.');
    const vias=newVias(cell,this.vias(layer));
    return {paths,vias}
  }
}
