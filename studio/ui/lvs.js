// Netgen reports equivalence classes, not drawing coordinates. Use exact
// top-level names and the existing connection graph to locate candidates.
import {mosLabel,mosKey,variant} from './mos.js';
import {flatDevices} from './probe.js';

const norm=n=>n.toUpperCase().replaceAll('/','.');
const pair=(a,b)=>(a||'—')+' ↔ '+(b||'—');
const point=([,,x,y])=>[x,y,x,y];
const root=r=>r.cells.every(n=>n==='design');
const names=group=>group.map(side=>side.join(', '));
const models={pmos:'sky130_fd_pr__pfet_01v8',nmos:'sky130_fd_pr__nfet_01v8'};
const unique=items=>items.length===1?items[0]:undefined;
const value=v=>v.trim()&&Number.isFinite(+v)?String(+Number(v).toPrecision(8)):v;
const props=side=>side.values.map(([k,v])=>k+' '+value(v)).join(' · ');

// Xschem strips the X prefix when Netgen flattens a subcircuit. Magic
// keeps the placement name. A repeated master alone is never a unique hit.
function master(a,physical){
  if(!physical&&a.params){
    const {w,l,nf}=a.params;
    return 'hc_'+mosKey(a.cell,{w,l,nf})
  }
  return 'hc_'+variant(a)
}
function resolvePart(c,m,row,device,physical){
  const top=device.split('/')[0];
  return unique(m.parts.filter(p=>{
    const a=physical?c.placements?.[p.placed]:c[p.key]?.[p.i];
    if(!a)return false;
    if(!physical&&p.key==='devices')return root(row)&&norm(top)===norm(models[p.kind]+p.name);
    const cell=master(a,physical);
    if(!root(row))return norm(cell)===norm(row.cells[physical?1:0]);
    return norm(top)===norm(cell+(physical?a.name:a.name.slice(1)))
  }))
}

function dimensions(c,layouts,p){
  if(!models[p.kind]||!p.key||p.placed===undefined)return;
  const a=c[p.key][p.i],b=c.placements[p.placed],defaultSize=layouts[p.kind]?.mos;
  const sch=p.key==='devices'?a:a.params||defaultSize,mask=b.params||defaultSize;
  if(!sch||!mask)return;
  const fields=['w','l','nf'].filter(k=>(sch[k]??1)!==(mask[k]??1));
  if(fields.length)return {fields:fields.map(k=>k==='nf'?k:k.toUpperCase()).join(', '),
    description:pair(mosLabel(sch),mosLabel(mask))+' · W는 핑거당 폭, W/L 단위 µm'}
}

function physicalHint(c,p,side){
  if(p?.key!=='devices'||p.box||!side.name.startsWith(models[p.kind]))return;
  const d=c.devices[p.i],size={...d};
  for(const [key,n] of side.values)if(['W','L'].includes(key))size[key.toLowerCase()]=Number(n);
  return flatDevices(c,new Map([[d,size]])).get(d)
}

export function lvsDebug(c,layouts,m,result){
  const rows=result?.debug||[],top=rows.find(root),issues=[];
  const report={issues,nets:top?.nets};
  if(!result)return report;
  function add(type,title,sub,hint,evidence,items=[],box,edge){
    const ids=[...new Set(items.filter(Boolean).map(i=>i.id))];
    issues.push({type,title,sub,hint,evidence,ids,box,edge})
  }
  const pin=(a,b,source)=>{
    const label=c.labels.find(l=>norm(l[0])===norm(b||a));
    const net=m.items.get('pin:'+norm(a||b));
    add('Pin',a===b?a:pair(a,b),source,
      !label?'레이아웃에 같은 이름의 포트를 놓으세요.':'포트와 도체가 맞닿는지, 핀 이름과 컨택을 확인하세요.',
      '',[net],label&&point(label))
  };
  if(result.error){
    // The server checks the two port lists before starting Netgen.
    if(result.error.startsWith('핀 불일치')){
      for(const [a] of c.pins)if(!c.labels.some(([b])=>norm(a)===norm(b)))pin(a,'','레이아웃에 없음');
      for(const [b] of c.labels)if(!c.pins.some(([a])=>norm(a)===norm(b)))pin('',b,'회로도에 없음')
    }
    return report
  }

  const sizes=new Map();
  for(const p of m.parts){
    const size=dimensions(c,layouts,p);
    if(size)sizes.set(p,size)
  }
  // Equal aggregate widths can pass Netgen despite different finger counts.
  // Keep such edits visible without changing the electrical verdict.
  if(result.match){
    for(const [p,size] of sizes)add('Property',p.name+' · '+p.kind+' · '+size.fields,
      '일치 · 편집기 치수 차이',size.description,'Netgen의 병렬 소자 비교 결과는 일치합니다.',[p],p.box);
    return report
  }
  for(const row of rows){
    const scope=root(row)?'':row.cells[0].replace(/^hc_/,'')+' · ';
    for(const [a,b] of row.properties){
      const left=resolvePart(c,m,row,a.name,false),right=resolvePart(c,m,row,b.name,true);
      const p=left&&right&&left!==right?undefined:left||right;
      const size=sizes.get(p),box=physicalHint(c,p,b);
      const label=p?p.name+' · '+p.kind:scope+(a.name||b.name);
      add('Property',label+(size?' · '+size.fields:''),pair(props(a),props(b)),
        size?.description||'넷리스트에 기록된 치수를 확인하세요. 병렬 MOS의 W는 합산될 수 있습니다.',
        'Netgen · '+pair(a.name,b.name)+(box?' · 위치는 도형으로 추정':''),[p],box||p?.box);
      sizes.delete(p)
    }
    for(const group of row.badDevices){
      const [a,b]=group,sch=a.map(n=>resolvePart(c,m,row,n,false)),mask=b.map(n=>resolvePart(c,m,row,n,true));
      const diff=!b.length&&a.length===1?'레이아웃 누락':!a.length&&b.length===1?'레이아웃 추가':'소자 대응 불일치';
      const parts=[...sch,...mask].filter(Boolean);
      const caption=parts.map(p=>p.name+' · '+p.kind).join(', ');
      add('Device',caption||scope+pair(...names(group)),diff,
        '소자 종류와 개수, 각 단자에 연결된 넷을 확인하세요.',
        'Netgen · '+pair(...names(group)),parts,unique(parts)?.box)
    }
    for(const [a,b] of row.pins){
      if(root(row))pin(a,b,'Netgen · 포트 불일치');
      else{
        const p=resolvePart(c,m,row,'',false);
        add('Pin',scope+pair(a,b),'Netgen · 하위 셀 핀','하위 셀을 열어 포트와 배선을 확인하세요.','',[p],p?.box)
      }
    }
  }
  // Parameters belong to the editor. Netgen can merge fingers and cannot
  // always identify which schematic instance produced the total width.
  for(const [p,size] of sizes)add('Property',p.name+' · '+p.kind+' · '+size.fields,
    '편집기 · 치수 차이',size.description,'',[p],p.box);

  const hits=new Set();
  function evidence(labels){
    const keys=new Set(labels.map(norm));
    const related=(top?.badNets||[]).filter(group=>group.some(side=>side.some(n=>keys.has(norm(n)))));
    for(const group of related)hits.add(group);
    return related.length?'Netgen · '+related.map(g=>pair(...names(g))).join(' / '):''
  }
  for(const {net,from:a,to:b} of m.opens){
    const box=[Math.min(a.x,b.x),Math.min(a.y,b.y),Math.max(a.x,b.x),Math.max(a.y,b.y)];
    add('Open',net.name,pair(a.name,b.name),
      '빨간 점선 양 끝의 '+(a.layer===b.layer?a.layer:pair(a.layer,b.layer))+' 연결과 비아를 확인하세요.',
      evidence([net.name,a.name,b.name]),[net],box,[a,b])
  }
  for(const {from,to,layer,box} of m.shorts){
    add('Short',pair(from.name,to.name),layer+' · '+box.slice(0,2).map(n=>(n/100).toFixed(2)).join(', ')+' µm',
      '빨간 테두리 안에서 서로 다른 넷이 맞닿는지 확인하세요.',
      evidence([from.name,to.name]),[from,to],box)
  }
  for(const row of rows)for(const group of row.badNets){
    if(hits.has(group))continue;
    const nets=root(row)?m.nets.filter(n=>n.logical&&group.flat().some(name=>norm(n.name)===norm(name))):[];
    const p=!root(row)&&resolvePart(c,m,row,'',false);
    add('Net',pair(...names(group)),'Netgen · '+(root(row)?'넷 대응 불일치':row.cells[0]),
      '비교 리포트에서 연결된 소자와 단자를 대조하세요.','',p?[p]:nets,p?.box)
  }
  return report
}
