// All distances are integer editor units (0.01 µm). These are placement
// margins for classroom routing, not a replacement for the PDK rule deck.
import {atCorner,bounds,canUse} from './physical.js';
import {mosKey,mosParams,validParams} from './mos.js';
import {instanceName,roleOf} from './edit.js';
import {pathRects} from './path.js';
import {viaBounds} from './via.js';

const gap=220,edge=250,halfPad=30,pitch=180,limit=20000;
const upper=s=>s.toUpperCase();
const isMOS=name=>name==='nmos'||name==='pmos';
const compare=(a,b)=>a.source.x-b.source.x||a.source.y-b.source.y;
const fits=values=>values.every(x=>Number.isInteger(x)&&Math.abs(x)<=limit);

function extent(boxes){
  if(!boxes.length)return null;
  return boxes.reduce(([x,y,u,v],[l,b,r,t])=>[Math.min(x,l),Math.min(y,b),Math.max(u,r),Math.max(v,t)])
}

function occupied(c,lib){
  const boxes=c.rects.map(r=>r.slice(1));
  for(const item of c.placements||[])boxes.push(bounds(item,lib));
  for(const path of c.paths||[])for(const r of pathRects(path))boxes.push(r.slice(1));
  for(const v of c.vias||[])boxes.push(viaBounds(v));
  for(const [,,x,y] of c.labels)boxes.push([x,y,x,y]);
  return extent(boxes)
}

// Pair devices left-to-right, with the PCell gate accesses facing the channel.
// Wrap large banks by measured widths rather than the number of instances.
function pack(parts){
  const bank=kind=>parts.filter(p=>p.kind===kind).sort(compare);
  const n=bank('nmos'),p=bank('pmos'),columns=[];
  for(let i=0;i<Math.max(n.length,p.length);i++){
    columns.push({low:n[i],high:p[i],width:Math.max(n[i]?.w||0,p[i]?.w||0)})
  }
  const blocks=parts.filter(a=>!isMOS(a.kind)).sort(compare).map(a=>({low:a,width:a.w}));
  const area=parts.reduce((sum,a)=>sum+(a.w+gap)*(a.h+gap),0);
  const target=Math.min(2*(limit-edge-halfPad),Math.max(2400,Math.sqrt(area*3.5)));
  // Keep parallel schematic rows (e.g. a feedback TG below the data path).
  // A scatter of hand-placed symbols instead falls back to compact shelves.
  const rows=new Map();
  for(const col of blocks){
    const key=col.low.source.y;
    if(!rows.has(key))rows.set(key,[]);
    rows.get(key).push(col)
  }
  const banks=rows.size<=Math.ceil(Math.sqrt(blocks.length))?
    [...rows.keys()].sort((a,b)=>b-a).map(y=>rows.get(y)):[blocks];
  const rowGap=blocks.length?Math.max(gap,Math.min(1100,Math.ceil(target*.16))):gap;
  let y=0;
  function row(cols,width){
    const low=Math.max(...cols.map(a=>a.low?.h||0)),high=Math.max(...cols.map(a=>a.high?.h||0));
    let x=-Math.floor(width/2);
    for(const col of cols){
      for(const item of [col.low,col.high])if(item){
        item.x=x+Math.floor((col.width-item.w)/2);
        item.y=y+(item===col.low?low-item.h:low+(low?gap:0))
      }
      x+=col.width+gap
    }
    y+=low+high+(low&&high?gap:0)+rowGap
  }
  for(const group of [columns,...banks]){
    let width=0,line=[];
    for(const col of group){
      if(line.length&&width+gap+col.width>target){
        row(line,width);line=[];width=0
      }
      width+=(line.length?gap:0)+col.width;line.push(col)
    }
    if(line.length)row(line,width)
  }
}

function place(parts,lib,existing){
  if(!parts.length)return [];
  pack(parts);
  const [l,b,r,t]=extent(parts.map(a=>[a.x,a.y,a.x+a.w,a.y+a.h]));
  const w=r-l,h=t-b;
  let candidates=[[-Math.floor(w/2),-Math.floor(h/2)]];
  if(existing){
    const [x,y,u,v]=existing,midX=Math.floor((x+u-w)/2),midY=Math.floor((y+v-h)/2);
    candidates=[[u+gap,midY],[x-w-gap,midY],[midX,v+gap],[midX,y-h-gap]];
    // Prefer the more compact of a side bank and a new row.
    if(u-x>v-y)candidates.push(...candidates.splice(0,2))
  }
  for(const [x,y] of candidates){
    if(!fits([x,y,x+w,y+h]))continue;
    const result=parts.map(a=>({
      ...atCorner(a.kind,lib,x+a.x-l,y+a.y-b,a.source.flip?'MY':'R0',a.params),name:a.name
    }));
    if(result.every(a=>fits([a.x,a.y])))return result
  }
  throw Error('기존 도형 밖에 일괄 배치할 공간이 부족합니다. 배치 범위는 ±200 µm입니다.')
}

function portPads(c,pins,box){
  const [x,y,u,v]=box||[-150,-150,150,150],cx=Math.round((x+u)/2),cy=Math.round((y+v)/2);
  const sides={left:[],right:[],top:[],bottom:[]};
  for(const pin of pins){
    const role=roleOf(pin,c);
    const side=role==='power'?'top':role==='ground'?'bottom':
      role==='out'||role==='probe'||(role==='io'&&pin.at(-2)>0)?'right':'left';
    sides[side].push(pin)
  }
  const step=Math.max(pitch,2*Math.ceil((u-x)*.045));
  const halfWidth=Math.max(cx-x,u-cx,(Math.max(sides.top.length,sides.bottom.length)-1)*step/2);
  const halfHeight=Math.max(cy-y,v-cy,(Math.max(sides.left.length,sides.right.length)-1)*step/2);
  const supplyGap=Math.max(edge,Math.ceil((u-x)*.18));
  const labels=[],pads=[];
  for(const [side,list] of Object.entries(sides)){
    const vertical=side==='left'||side==='right',axis=vertical?-1:-2;
    list.sort((a,b)=>a.at(axis)-b.at(axis));
    for(const [i,[name]] of list.entries()){
      const offset=(i-(list.length-1)/2)*step;
      const px=cx+(vertical?(side==='left'?-1:1)*(halfWidth+edge):offset);
      const py=cy+(vertical?-offset:(side==='top'?1:-1)*(halfHeight+supplyGap));
      const rect=[px-halfPad,py-halfPad,px+halfPad,py+halfPad];
      if(!fits(rect))throw Error(name+' 포트가 ±200 µm 범위를 벗어납니다. 배치 범위를 줄이세요.');
      labels.push([name,'metal1',px,py]);pads.push(['metal1',...rect])
    }
  }
  return {labels,pads}
}

// Generate a detached candidate. Existing masks, routing, placements and
// source parameters are left untouched even when validation or a fetch fails.
export async function generateLayout(c,lib,root,loadPCell){
  const parts=[],warnings=[],links=[],variants={};
  const existing=new Map((c.placements||[]).map(p=>[upper(p.name),p]));
  const names=[...(c.instances||[]),...(c.placements||[]),
    ...c.devices.filter(d=>d.layoutName).map(d=>({name:d.layoutName}))];
  const claimed=new Set();
  const flat=c.rects.some(r=>r[0]==='ndiff'||r[0]==='pdiff');
  const handDrawn=flat&&!c.placements?.length;
  const labels=new Set(c.labels.map(p=>upper(p[0])));
  const pins=c.pins.filter(p=>!labels.has(upper(p[0])));
  let kept=c.pins.length-pins.length;
  async function add(source,kind,name,index){
    const key=upper(name),old=existing.get(key);
    const params=index!==undefined?mosParams(source):source.params;
    if(claimed.has(key)||old&&old.cell!==kind){
      warnings.push(name+' · 기존 이름 충돌');return
    }
    claimed.add(key);
    if(old){
      kept++;
      if(isMOS(kind)){
        const master=lib[kind]?.mos;
        const current=old.params||master,desired=params||master;
        if(current&&desired&&mosKey(kind,mosParams(current))!==mosKey(kind,mosParams(desired)))
          warnings.push(name+' · 기존 MOS와 W/L, nf 또는 컨택 설정이 다릅니다.')
      }
      return
    }
    if(handDrawn||index!==undefined&&!source.layoutName&&c.rects.some(r=>r[0]===(kind==='pmos'?'pdiff':'ndiff'))){
      warnings.push(name+' · 직접 그린 확산 영역의 대응 확인 필요');return
    }
    if(!canUse(lib,root,kind)){
      warnings.push(name+' · '+kind+' 레이아웃이 없거나 순환 참조입니다.');return
    }
    if(params){
      if(!validParams(params)){warnings.push(name+' · MOS 치수 또는 핑거 수 확인 필요');return}
      const id=mosKey(kind,params);
      if(!lib[id]&&!variants[id])variants[id]=await loadPCell(kind,params)
    }
    if(index!==undefined)links.push({index,name});
    parts.push({source,kind,name,params:params&&{...params}})
  }
  for(const item of c.instances||[])await add(item,item.cell,item.name);
  for(const [i,d] of c.devices.entries()){
    const name=d.layoutName||instanceName({instances:names},'X_M'+(i+1));
    names.push({name});
    await add(d,d.kind,name,i)
  }
  if(existing.size+parts.length>128||c.rects.length+pins.length>1200)
    throw Error('일괄 생성 후 인스턴스 128개 또는 사각형 1200개를 초과합니다.');
  const views={...lib,...variants};
  for(const part of parts){
    const [x,y,u,v]=bounds({cell:part.kind,x:0,y:0,params:part.params},views);
    part.w=u-x;part.h=v-y
  }
  const oldBox=occupied(c,views);
  const placements=place(parts,views,oldBox);
  const box=extent([oldBox,...placements.map(p=>bounds(p,views))].filter(Boolean));
  const ports=portPads(c,pins,box);
  const next=structuredClone(c);
  if(placements.length)(next.placements??=[]).push(...placements);
  for(const {index,name} of links)next.devices[index].layoutName=name;
  next.labels.push(...ports.labels);next.rects.push(...ports.pads);
  const mos=parts.filter(a=>isMOS(a.kind)).length;
  return {next,variants,mos,children:parts.length-mos,ports:pins.length,kept,warnings}
}
