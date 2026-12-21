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
  const labels=new Map(c.pins.map(p=>[upper(p[0]),named(graph.label(...p.slice(-2)))]));
  const ends=[],schematic=new Map();
  function describe(signal){
    if(!schematic.has(signal.id))schematic.set(signal.id,{...signal,wires:[],pins:[],ends:[]});
    return schematic.get(signal.id)
  }
  function register(item,pins,ref=item.name){
    const table=new Map();
    for(const {name,x,y} of pins){
      const id=graph.key(x,y);
      if(!signals.has(id))signals.set(id,{id:'wire:'+id,name:ref+'.'+name,count:0});
      const signal=signals.get(id);
      signal.count++;
      ends.push({table,name,x,y,signal,ref})
    }
    if(item.name)ports.set(upper(item.name),{cell:item.cell,table})
  }
  for(const item of c.instances)register(item,instancePins(item,symbols));
  for(const [i,d] of c.devices.entries()){
    const order=d.kind==='pmos'?'GBSD':'GBDS';
    register({name:d.layoutName,cell:d.kind},
      terminals('devices',d).map(([x,y],i)=>({name:order[i],x,y})),d.layoutName||'M'+(i+1))
  }
  c.pins.forEach(([name],i)=>describe(labels.get(upper(name))).pins.push(i));
  // Two schematic terminals may coincide without a separate wire segment.
  for(const {table,name,x,y,signal,ref} of ends){
    const pin=graph.label(x,y);
    if(pin)table.set(upper(name),named(pin));
    else if(graph.wired(x,y)||signal.count>1)table.set(upper(name),signal)
    if(table.has(upper(name)))describe(table.get(upper(name))).ends.push({name:ref+'.'+name,x,y})
  }
  c.wires.forEach(([x,y],i)=>{
    const key=graph.key(x,y),pin=graph.label(x,y);
    const signal=pin?named(pin):signals.get(key)||{id:'wire:'+key,name:'W'+(i+1)};
    describe(signal).wires.push(i)
  });
  function portSignal(item,pin){
    const peer=ports.get(upper(item.name));
    if(peer?.cell===item.cell)return peer.table.get(upper(pin))
  }
  return {portSignal,labels,schematic}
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

function join(left,right){
  if(left===right)return;
  if(left.rank<right.rank)[left,right]=[right,left];
  right.parent=left;
  if(left.rank===right.rank)left.rank++;
  left.signal??=right.signal;
  left.hint||=right.hint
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

// Prim's algorithm on the disconnected physical components of each schematic
// net. Each edge uses the closest pair of actual pins, never a cell centre.
function buildFlights(terminals){
  const groups=new Map(),lines=[];
  for(const {node,net,pin} of terminals){
    if(!groups.has(net.id))groups.set(net.id,{net,components:new Map()});
    const {components}=groups.get(net.id),component=root(node);
    if(!components.has(component))components.set(component,[]);
    components.get(component).push(pin)
  }
  for(const {net,components} of groups.values()){
    if(components.size<2)continue;
    const [first,...rest]=components.values();
    const pending=rest.map(pins=>({pins,d2:Infinity}));
    let joined=first;
    while(pending.length){
      let best=0;
      for(const [i,group] of pending.entries()){
        for(const from of joined)for(const to of group.pins){
          const d2=(from.x-to.x)**2+(from.y-to.y)**2;
          if(d2<group.d2){group.d2=d2;group.from=from;group.to=to}
        }
        if(group.d2<pending[best].d2)best=i
      }
      const [{from,to,pins}]=pending.splice(best,1);
      lines.push({net,from,to});joined=pins
    }
  }
  return lines
}

export function layoutNets(cell,layouts={},symbols={}){
  const {portSignal,labels,schematic}=schematicPorts(cell,symbols),targets=[];
  const rows=[],owners=new Map(),nodes=[],shorts=[],shortContacts=[],drawn=new Map();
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
    return node
  }
  function terminal(name,layer,x,y,net,top=false){
    // Capture the schematic association before physical joins propagate a
    // signal to unrelated or manually placed shapes.
    const node=add(site(layer,x,y),0,net||(top?named(name):null),name);
    if(node&&net)targets.push({node,net,pin:{name,layer,x,y}})
  }
  for(const [name,layer,x,y] of cell.labels||[])terminal(name,layer,x,y,labels.get(upper(name)),true);
  for(const item of cell.placements||[]){
    for(const [pin,layer,x,y] of portsOf(item,layouts)){
      // Bare fingers share a schematic gate, but each poly must be wired.
      const gate=item.params?.gateContact===false&&layer==='poly'&&/^G\d*$/.test(pin);
      terminal(item.name+'.'+pin,layer,x,y,portSignal(item,gate?'G':pin))
    }
  }
  for(const item of cell.placements||[]){
    const depths=[];
    const {rects}=shapesOf(item,layouts,16,depths);
    rects.forEach((r,i)=>add(r,depths[i]))
  }
  for(const [i,r] of (cell.rects||[]).entries())drawn.set('rects:'+i,add(r));
  for(const [i,p] of (cell.paths||[]).entries()){
    pathRects(p).forEach((r,j)=>{
      const node=add(r,0,null,'',p.points[j]);
      if(!j)drawn.set('paths:'+i,node)
    })
  }
  for(const [i,v] of (cell.vias||[]).entries()){
    viaRects(v).forEach((r,j)=>{
      const node=add(r);
      if(!j)drawn.set('vias:'+i,node)
    })
  }

  const index=makeIndex(rows),seen=new Set();
  for(const a of rows){
    const near=index.get(a[0])(a),start=owners.get(a).start;
    if(start)near.sort((b,c)=>distance(b.slice(1),start)-distance(c.slice(1),start));
    for(const b of near){
      if(!seen.has(b))continue;
      const box=intersection(a,b);
      if(!box)continue;
      const left=root(owners.get(a)),right=root(owners.get(b));
      if(left===right)continue;
      if(left.signal&&right.signal&&left.signal.id!==right.signal.id){
        recordShort(shorts,left.signal,right.signal,a[0],box);
        shortContacts.push([left,right]);
        continue
      }
      join(left,right)
    }
    seen.add(a)
  }
  const groups=new Map();
  for(const [id,signal] of schematic)groups.set(id,{...signal,shapes:[],logical:true});
  let anonymous=0;
  for(const node of nodes){
    const r=root(node);
    if(!r.signal){
      const number=++anonymous;
      r.signal={id:'island:'+number,name:r.hint||'미지정 '+number,uncertain:true}
    }
    const {id}=r.signal;
    if(!groups.has(id))groups.set(id,{...r.signal,shapes:[],wires:[],pins:[],ends:[]});
    node.net=groups.get(id);
    node.net.shapes.push({rect:node.r,depth:node.depth})
  }
  // The probe keeps distinct net names on either side of a short. Flight
  // lines use physical continuity, so a short cannot create a false open.
  for(const [a,b] of shortContacts)join(root(a),root(b));
  for(const [ref,node] of drawn)drawn.set(ref,node?.net);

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
        // At a short, a pin under the cursor still has its own schematic net.
        const pin=other[1]===other[3]&&other[2]===other[4];
        hits.push({net,box,layer,d:distance(box,start),pin})
      }
      for(const hit of hits.sort((a,b)=>a.d-b.d||Number(b.pin)-Number(a.pin))){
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
  let flights;
  return {probe,shorts,groups,drawn,flightLines:()=>flights??=buildFlights(targets)}
}
