import {timingRows} from './wave.js';
import {initialSlice,sliceKeys,trackLabel} from './pvt.js';

export const cornerColors={tt:'#ffbd68',ss:'#ff7891',ff:'#62c6ff',sf:'#c59bff',fs:'#a7ea78'};
export const sourceName={pre:'Pre-sim',post:'Post-sim'};

export function sweepView(sweep,test={corner:'tt',vdd:1.8}){
 return {side:sweep.post?'post':'pre',hidden:new Set(),metric:0,...initialSlice(sweep,test)}
}

function track(sweep,view,key){
 const p=sweep.conditions?.[key];
 const index=view.pair?view.pair.indexOf(key):p?sweep.axes[view.axis].indexOf(p[view.axis]):0;
 const palette=['#62c6ff','#ff7891','#ffbd68','#c59bff','#a7ea78'];
 const color=!view.pair&&view.axis==='corner'?cornerColors[p?.corner||key]:palette[index];
 return {key,color,sim:sweep[view.side][key],label:trackLabel(sweep,view,key),vdd:p?.vdd}
}

export function cornerTracks(sweep,view){
 return sliceKeys(sweep,view).filter(k=>!view.hidden.has(k)&&sweep[view.side][k].tran?.length)
  .map(key=>track(sweep,view,key))
}

export function failed(sim){
 return sim.status==='ERROR'||sim.status==='FAIL'
}

export function cornerMetrics(sweep,view,vdd){
 const tracks=cornerTracks(sweep,view).filter(t=>!failed(t.sim));
 const timed=['dc','dff'].includes(sweep.bench);
 const labels=({dc:['tPHL','tPLH'],dff:['Q ↑','Q ↓']})[sweep.bench]||['High 최저','Low 최고'];
 return labels.map((label,i)=>{
  const sorted=tracks.filter(t=>Number.isFinite(t.sim.values[i]))
   .sort((a,b)=>a.sim.values[i]-b.sim.values[i]);
  const lo=sorted[0],hi=sorted.at(-1),worst=timed||i===1?hi:lo;
  const format=v=>Number.isFinite(v)?v.toFixed(timed?2:4):'—';
  const span=sorted.length>1?hi.sim.values[i]-lo.sim.values[i]:null;
  const row=timed&&lo?timingRows(lo.sim,hi.sim,lo.vdd??vdd)[i]:null;
  if(row){
   row.colors=[lo.color,hi.color];
   row.single=sorted.length===1
  }
  return {label,unit:timed?'ps':'V',format,lo,hi,worst,span,row}
 })
}

const chip=({color,label})=>'<i class="sw" style="background:'+color+'"></i>'+label;
export function cornerLegend(sweep,view){
 const sources=Object.keys(sourceName).filter(k=>sweep[k]);
 return '<div id="waveSource" role="group" aria-label="비교 대상">'+sources.map(k=>
  '<button data-side="'+k+'" aria-pressed="'+(view.side===k)+'">'+sourceName[k]+'</button>').join('')+
  '</div><div id="cornerLegend" role="group" aria-label="표시할 조건">'+sliceKeys(sweep,view).map(k=>
  '<button data-track="'+k+'" aria-pressed="'+!view.hidden.has(k)+'" '+(!sweep[view.side][k].tran?'disabled':'')+'>'+
  chip(track(sweep,view,k))+'</button>').join('')+'</div>'
}

export function cornerTable(sweep,view,metrics){
 const cells=metrics.map(m=>'<span>'+m.label+'</span>').join('');
 const table='<div class="corner-head"><span>조건</span><span>결과</span>'+cells+'</div>'+sliceKeys(sweep,view).map(k=>{
  const sim=sweep[view.side][k];
  return '<button class="corner-row" data-track="'+k+'" aria-pressed="'+!view.hidden.has(k)+'" '+
   (sim.tran?'':'disabled')+'><span>'+chip(track(sweep,view,k))+'</span><small class="'+(failed(sim)?'bad':'good')+'">'+sim.status+'</small>'+
   metrics.map((m,i)=>'<b>'+m.format(sim.values[i])+'</b>').join('')+'</button>'
 }).join('');
 return table+'<div class="corner-range">'+metrics.map((m,i)=>{
  if(!m.worst)return '';
  const range=m.span===null?m.worst.label:m.span===0?'동일':m.lo.label+' → '+m.hi.label;
  const body='<b>'+m.label+'</b><span>'+range+'</span><strong>'+(m.span==null?'':('Δ '+m.format(m.span)+' '+m.unit))+'</strong>';
  return m.row?.delta!=null&&m.row.time!=null?
   '<button data-spread="'+i+'" title="전이 구간 확대">'+body+'</button>':'<div>'+body+'</div>'
 }).join('')+'</div>'
}

export function cornerSummary(sweep,view,metrics){
 const keys=sliceKeys(sweep,view);
 const failedCount=keys.filter(k=>failed(sweep[view.side][k])).length;
 const count=keys.length;
 return '<button data-sweep="config"><span>'+sourceName[view.side]+' · PVT 설정 ↗</span><b class="'+(failedCount?'fail':'pass')+'">'+
  (count-failedCount)+' / '+count+(sweep.bench==='dc'?' DONE':' PASS')+'</b></button>'+metrics.map((m,i)=>{
   const value=m.worst?(m.span===0?'동일':m.worst.label)+' '+m.format(m.worst.sim.values[i])+' '+m.unit:'—';
   const action=m.row?.delta!=null&&m.row.time!=null?'data-spread="'+i+'"':'disabled';
   return '<button '+action+'><span>'+m.label+(m.unit==='ps'?' 최대':'')+'</span><b>'+value+'</b></button>'
  }).join('')+'<button data-sweep="single"><span>테스트벤치 ↗</span><b>단일 코너</b></button>'
}
