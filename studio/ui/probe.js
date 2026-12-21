// Build the browser from the same net IDs used by flight lines and routing.
// Nothing here writes a name or a selection into the cell.
import {layoutNets} from './connectivity.js';
import {bounds,frameLayer} from './physical.js';

const upper=s=>s.toUpperCase();
export const markColors=['#ff5252','#ffbd59','#ef91ff','#80c6ff','#57ffe0','#d2f980'];

export function flatDevices(c,dimensions=new Map()){
  // Older hand-painted cells have no placement links. Only offer a visual
  // hint for a unique, isolated gate whose physical dimensions match.
  const hints=new Map(),poly=(c.rects||[]).filter(r=>r[0]==='poly');
  if(!poly.length)return hints;
  for(const kind of ['pmos','nmos']){
    const devices=(c.devices||[]).filter(d=>d.kind===kind&&!d.layoutName);
    if(devices.length!==1||(devices[0].nf??1)!==1)continue;
    const d=devices[0],size=dimensions.get(d)||d,diff=kind==='pmos'?'pdiff':'ndiff',matches=[];
    for(const [layer,x,y,u,v] of c.rects){
      if(layer!==diff)continue;
      const gates=poly.filter(([,l,b,r,t])=>l<u&&r>x&&b<v&&t>y);
      if(gates.length!==1)continue;
      const [,l,b,r,t]=gates[0],w=Math.round(size.w*100),length=Math.round(size.l*100);
      if((b<=y&&t>=v&&l>x&&r<u&&v-y===w&&r-l===length)||
         (l<=x&&r>=u&&b>y&&t<v&&u-x===w&&t-b===length))matches.push([x,y,u,v])
    }
    if(matches.length===1)hints.set(d,matches[0])
  }
  return hints
}

export function connections(cell,layouts,symbols,graph=layoutNets(cell,layouts,symbols)){
  const items=new Map(graph.groups),parts=[],missing=[],byRef=new Map(graph.drawn),pins=[];
  const placements=cell.placements||[],used=new Set(),flat=flatDevices(cell);
  const lookup=new Map(placements.map((a,i)=>[upper(a.name),i]));
  const ref=(key,i)=>byRef.get(key+':'+i);
  function part(key,i,a){
    const direct=key==='devices',kind=a.kind||a.cell;
    const name=direct?'M'+(i+1):a.name,link=direct?a.layoutName:a.name;
    const index=link?lookup.get(upper(link)):undefined;
    const placed=placements[index]?.cell===kind&&!used.has(index)?index:undefined;
    const p=placements[placed],sym=symbols[kind];
    const w=direct?23:sym?.w||36,h=direct?33:sym?.h||36;
    const box=p?bounds(p,layouts):flat.get(a);
    const item={id:key+':'+name,name,kind,key,i,placed,link:p?.name,box,estimated:!p&&!!box,
      schBox:[a.x-w,a.y-h,a.x+w,a.y+h]};
    if(p){
      used.add(placed);
      byRef.set('placements:'+placed,item)
    }else if(!box){
      item.reason=index!==undefined?'이름 충돌':direct&&cell.rects?.some(r=>r[0]===(kind==='pmos'?'pdiff':'ndiff'))?'대응 확인':'미배치';
      if(item.reason!=='대응 확인')missing.push(item)
    }
    byRef.set(key+':'+i,item);items.set(item.id,item);parts.push(item)
  }
  (cell.devices||[]).forEach((d,i)=>part('devices',i,d));
  (cell.instances||[]).forEach((a,i)=>part('instances',i,a));
  placements.forEach((p,i)=>{
    if(used.has(i))return;
    const item={id:'placements:'+p.name,name:p.name,kind:p.cell,placed:i,box:bounds(p,layouts),reason:'레이아웃만'};
    byRef.set('placements:'+i,item);items.set(item.id,item);parts.push(item)
  });
  const labels=new Map((cell.labels||[]).map(([n],i)=>[upper(n),i]));
  const nets=[];
  for(const net of graph.groups.values()){
    for(const i of net.wires)byRef.set('wires:'+i,net);
    for(const i of net.pins){
      const name=cell.pins[i][0],j=labels.get(upper(name));
      byRef.set('pins:'+i,net);
      if(j===undefined)missing.push({id:net.id,name,kind:'포트',reason:'미배치'});
      else byRef.set('labels:'+j,net)
    }
    for(const p of net.ends)pins.push({...p,net});
    // Exclude floating pieces inside a child from the parent net list.
    if(net.logical||net.shapes.some(o=>!o.depth))nets.push(net)
  }
  const opens=graph.flightLines();
  const shorts=graph.shorts;
  return {items,nets,parts,missing,opens,shorts,ref,pins,graph,wires:cell.wires||[]}
}

export function browserFor(s){
  const graph=s.layoutNets??=layoutNets(s.cell,s.layouts,s.symbols);
  if(s.browser?.graph!==graph){
    s.browser=connections(s.cell,s.layouts,s.symbols,graph);
    s.marks=s.marks.filter(id=>s.browser.items.has(id))
  }
  return s.browser
}

export function toggleMarks(marks,id,extend){
  if(!id)return extend?marks:[];
  if(!extend)return [id];
  return marks.includes(id)?marks.filter(k=>k!==id):[...marks,id]
}

// Probe the same layer and hierarchy depth that is actually visible. At
// crossings Alt-click can step through each net and the parent instance.
export function probeAt(model,layout,hit,point,radius,filters,levels,after){
  const [x,y]=point,choices=[];
  const add=a=>{if(a&&!choices.includes(a))choices.push(a)};
  const near=([l,b,r,t])=>Math.hypot(Math.max(l-x,x-r,0),Math.max(b-y,y-t,0));
  const picked=hit&&model.ref(hit.key,hit.i);
  if(!layout){
    if(hit?.key==='pins')add(picked);
    const pins=model.pins.map(p=>({net:p.net,d:Math.hypot(p.x-x,p.y-y)}));
    for(const p of pins.filter(p=>p.d<=radius).sort((a,b)=>a.d-b.d))add(p.net);
    if(hit?.key!=='wires')add(picked);
    // A horizontal and vertical wire may cross without a junction. Retain
    // both candidates so repeated Alt-clicks can inspect either side.
    const wires=model.wires.map(([l,b,r,t],i)=>({net:model.ref('wires',i),
      d:near([Math.min(l,r),Math.min(b,t),Math.max(l,r),Math.max(b,t)])}));
    for(const w of wires.filter(w=>w.d<=radius).sort((a,b)=>a.d-b.d))add(w.net)
  }else{
    if(hit?.key==='labels'||hit?.badge)add(picked);
    const candidates=[];
    for(const net of model.graph.groups.values()){
      for(const {rect:[layer,l,b,r,t],depth} of net.shapes){
        if(depth>levels||!filters.selectable(layer))continue;
        const d=near([l,b,r,t]);
        if(d>radius)continue;
        const pin=l===r&&b===t;
        candidates.push({net,d,pin,depth,rank:filters.names.indexOf(layer)})
      }
    }
    candidates.sort((a,b)=>a.d-b.d||b.pin-a.pin||a.depth-b.depth||b.rank-a.rank);
    for(const c of candidates)if(c.pin||(!c.depth&&c.d===0))add(c.net);
    for(const p of model.parts)if(p.estimated&&near(p.box)===0&&filters.selectable(p.kind==='pmos'?'pdiff':'ndiff'))add(p);
    if(hit?.key==='placements'&&filters.selectable(frameLayer))add(picked);
    for(const c of candidates)add(c.net)
  }
  if(!choices.length)return;
  const last=choices.findIndex(a=>a.id===after);
  return choices[(last+1)%choices.length]
}
