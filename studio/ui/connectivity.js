// Schematic intent and physical connectivity are separate: an unrouted pin
// can already have a net, and a bad strap must not erase two different names.
import {nets} from './symbols.js';
import {instancePins,terminals} from './edit.js';
import {portsOf,shapesOf} from './physical.js';
import {pathRects,pathLayers} from './path.js';
import {viaRects,viaLayers,viaTypes,routingLayers} from './via.js';
import {makeIndex} from './spacing.js';

const upper=name=>name.toUpperCase();
const named=name=>({id:'pin:'+upper(name),name});
const site=(layer,x,y)=>[layer,x,y,x,y];
const contacts=new Set(['ndiffc','pdiffc','nsubdiffcont','psubdiffcont']);

function schematicPorts(cell,symbols){
  const c={wires:[],pins:[],instances:[],devices:[],test:{},...cell};
  const graph=nets(c,symbols),signals=new Map(),ports=new Map();
  function register(item,pins){
    const table=new Map();
    for(const {name,x,y} of pins){
      const pin=graph.label(x,y);
      if(pin)table.set(upper(name),named(pin));
      else if(graph.wired(x,y)){
        const id='wire:'+graph.key(x,y);
        if(!signals.has(id))signals.set(id,{id,name:item.name+'.'+name});
        table.set(upper(name),signals.get(id))
      }
    }
    ports.set(upper(item.name),{cell:item.cell,table})
  }
  for(const item of c.instances)register(item,instancePins(item,symbols));
  for(const d of c.devices)if(d.layoutName){
    const order=d.kind==='pmos'?'GBSD':'GBDS';
    register({name:d.layoutName,cell:d.kind},
      terminals('devices',d).map(([x,y],i)=>({name:order[i],x,y})))
  }
  return (item,pin)=>{
    const peer=ports.get(upper(item.name));
    if(peer?.cell===item.cell)return peer.table.get(upper(pin))
  }
}

// Edge-sharing metal conducts. A single corner is a spacing issue. A zero
// area label or a cursor probe only needs to lie on the conductor.
function intersection(a,b){
  const x=Math.max(a[1],b[1]),y=Math.max(a[2],b[2]);
  const u=Math.min(a[3],b[3]),v=Math.min(a[4],b[4]);
  if(x>u||y>v||x===u&&y===v&&a[1]!==a[3]&&b[1]!==b[3])return;
  return [x,y,u,v]
}

function root(node){
  while(node.parent){
    node.parent=node.parent.parent||node.parent;
    node=node.parent
  }
  return node
}

function distance([x,y,u,v],[px,py]){
  return Math.max(x-px,px-u,0)+Math.max(y-py,py-v,0)
}

// A port, its landing pad and its cut often describe the same contact.
function recordShort(list,from,to,layer,box){
  const contains=([x,y,u,v],[l,b,r,t])=>x<=l&&y<=b&&u>=r&&v>=t;
  for(let i=list.length-1;i>=0;i--){
    const old=list[i];
    if(layer!==old.layer||from.id!==old.from.id||to.id!==old.to.id)continue;
    if(contains(old.box,box))return;
    if(contains(box,old.box))list.splice(i,1)
  }
  list.push({from,to,layer,box})
}

function conductors(layer){
  if(pathLayers.includes(layer))return [layer];
  if(viaTypes.includes(layer))return viaLayers(layer);
  // Never flood across MOS diffusion from source to drain.
  return contacts.has(layer)?['locali']:[]
}

export function layoutNets(cell,layouts={},symbols={}){
  const portSignal=schematicPorts(cell,symbols);
  const rows=[],owners=new Map(),nodes=[],shorts=[];
  function add(r,depth=0,signal=null,hint='',start=null){
    const layers=conductors(r[0]);
    if(!layers.length)return;
    const node={r,depth,signal,hint,start,rank:0};
    nodes.push(node);
    // The two projections of a cut share a node. Wires crossing on different
    // layers have no common projection unless a cut really connects them.
    for(const layer of layers){
      const row=[layer,...r.slice(1)];
      owners.set(row,node);rows.push(row)
    }
  }
  for(const [name,layer,x,y] of cell.labels||[])add(site(layer,x,y),0,named(name));
  for(const item of cell.placements||[]){
    for(const [pin,layer,x,y] of portsOf(item,layouts)){
      add(site(layer,x,y),0,portSignal(item,pin),item.name+'.'+pin)
    }
  }
  for(const item of cell.placements||[]){
    const depths=[];
    const {rects}=shapesOf(item,layouts,16,depths);
    rects.forEach((r,i)=>add(r,depths[i]))
  }
  for(const r of cell.rects||[])add(r);
  for(const p of cell.paths||[])pathRects(p).forEach((r,i)=>add(r,0,null,'',p.points[i]));
  for(const v of cell.vias||[])for(const r of viaRects(v))add(r);

  const index=makeIndex(rows),seen=new Set();
  for(const a of rows){
    const near=index.get(a[0])(a),start=owners.get(a).start;
    if(start)near.sort((b,c)=>distance(b.slice(1),start)-distance(c.slice(1),start));
    for(const b of near){
      if(!seen.has(b))continue;
      const box=intersection(a,b);
      if(!box)continue;
      let left=root(owners.get(a)),right=root(owners.get(b));
      if(left===right)continue;
      if(left.signal&&right.signal&&left.signal.id!==right.signal.id){
        recordShort(shorts,left.signal,right.signal,a[0],box);
        continue
      }
      if(left.rank<right.rank)[left,right]=[right,left];
      right.parent=left;
      if(left.rank===right.rank)left.rank++;
      left.signal??=right.signal;
      left.hint||=right.hint
    }
    seen.add(a)
  }
  const groups=new Map();
  let anonymous=0;
  for(const node of nodes){
    const r=root(node);
    if(!r.signal){
      const number=++anonymous;
      r.signal={id:'island:'+number,name:r.hint||'미지정 '+number,uncertain:true}
    }
    const {id}=r.signal;
    if(!groups.has(id))groups.set(id,{...r.signal,shapes:[]});
    node.net=groups.get(id);
    node.net.shapes.push({rect:node.r,depth:node.depth})
  }

  // In a draft, prefer the exact start point. When starting in empty space
  // use the first net reached along the path, independent of library order.
  function probe(paths=[],vias=[],hover=null){
    const touched=new Map();
    function touch(row,start){
      const layer=row[0],hits=[];
      for(const other of index.get(layer)?.(row)||[]){
        const box=intersection(row,other);
        if(!box)continue;
        const net=owners.get(other).net;
        if(touched.has(net))continue;
        hits.push({net,box,layer,d:distance(box,start)})
      }
      for(const hit of hits.sort((a,b)=>a.d-b.d)){
        if(!touched.has(hit.net))touched.set(hit.net,hit)
      }
    }
    const viaAt=v=>{
      for(const pad of viaRects(v).slice(0,2))touch(pad,[v.x,v.y])
    };
    if(hover)touch(site(...hover),hover.slice(1));
    if(paths[0]?.points.length)touch(site(paths[0].layer,...paths[0].points[0]),paths[0].points[0]);
    let cut=0;
    for(const [i,p] of paths.entries()){
      pathRects(p).forEach((row,j)=>touch(row,p.points[j]));
      const next=paths[i+1];
      if(next){
        const count=Math.abs(routingLayers.indexOf(p.layer)-routingLayers.indexOf(next.layer));
        for(let j=0;j<count&&cut<vias.length;j++)viaAt(vias[cut++])
      }
    }
    while(cut<vias.length)viaAt(vias[cut++]);
    const hits=[...touched.keys()],source=hits[0];
    // A floating stub may be the first shape hit, before two known nets.
    // It must not downgrade a definite short to an ambiguous connection.
    const from=hits.find(net=>!net.uncertain)||source;
    const conflicts=hits.filter(to=>to!==from).map(to=>{
      const {box,layer}=touched.get(to);
      return {from,to,box,layer,uncertain:!!(to.uncertain||from.uncertain)}
    });
    return {source,conflicts:conflicts.concat(shorts)}
  }
  return {probe,shorts}
}
