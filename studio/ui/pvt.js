// Keep the selected voltage / temperature independent of the saved testbench.
export const dimensions={corner:'공정',vdd:'VDD',temp:'온도'};
const fields=Object.keys(dimensions);
export const unit=(axis,x)=>axis==='corner'?x.toUpperCase():x+(axis==='vdd'?' V':' °C');
export const conditionName=p=>fields.map(a=>unit(a,p[a])).join(' · ');
export const grid=s=>s.axes&&(s.axes.temp.length>1||s.axes.vdd.length>1);

export function parseAxis(input,axis){
 const parts=input.trim().split(/[,\s]+/);
 const [min,max]=axis==='vdd'?[1.2,1.98]:[-40,125];
 if(!input.trim()||parts.length>5||parts.some(p=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(p)))
  throw Error(dimensions[axis]+' 값을 숫자로 1~5개 입력하세요.');
 const nums=parts.map(Number);
 if(nums.some(v=>v<min||v>max))throw Error(dimensions[axis]+' 범위는 '+min+' ~ '+max+'입니다.');
 if(new Set(nums).size!==nums.length)throw Error(dimensions[axis]+' 값이 중복됩니다.');
 return nums.sort((a,b)=>a-b)
}

export function plan(corners,vs,ts){
 if(!corners.length)throw Error('공정 코너를 한 개 이상 선택하세요.');
 const voltages=parseAxis(vs,'vdd'),temperatures=parseAxis(ts,'temp');
 const count=corners.length*voltages.length*temperatures.length;
 if(count>45)throw Error(count+'개 조건입니다. 한 번에 45개까지 비교할 수 있습니다.');
 const points=[];
 for(const corner of corners)for(const vdd of voltages)for(const temp of temperatures)points.push({corner,vdd,temp});
 return {corners,voltages,temperatures,points}
}

export function initialSlice(sweep,test){
 if(!sweep.axes)return {axis:'corner'};
 const {corner,vdd,temp}=sweep.axes;
 const nearest=(list,target)=>list.reduce((a,b)=>Math.abs(a-target)<=Math.abs(b-target)?a:b);
 const focus={corner:corner.includes(test.corner)?test.corner:corner[0],vdd:nearest(vdd,test.vdd),temp:nearest(temp,27)};
 const axis=fields.find(a=>sweep.axes[a].length>1)||'corner';
 return {axis,focus}
}

export function sliceKeys(sweep,view){
 if(view.pair)return view.pair;
 if(!grid(sweep))return sweep.keys;
 return sweep.keys.filter(k=>fields.every(a=>a===view.axis||sweep.conditions[k][a]===view.focus[a]))
}

export function trackLabel(sweep,view,key){
 if(view.pair)return view.pair.indexOf(key)===0?'A':'B';
 if(!sweep.conditions)return key.toUpperCase();
 return unit(view.axis,sweep.conditions[key][view.axis])
}

export function slicePanel(sweep,view){
 if(!grid(sweep))return '';
 const args=sweep.axes;
 const failures=sweep.keys.filter(k=>['ERROR','FAIL'].includes(sweep[view.side][k].status)).length;
 const title='<button class="pvt-results" data-sweep="table">전체 '+sweep.keys.length+'조건 비교 ↗'+
  (failures?'<strong>실패 '+failures+'</strong>':'')+'</button>';
 const tabs=fields.map(a=>'<button data-axis="'+a+'" aria-pressed="'+(!view.pair&&view.axis===a)+'" '+
  (args[a].length===1?'disabled':'')+'>'+dimensions[a]+'</button>').join('');
 const pickers=fields.filter(a=>a!==view.axis).map(a=>'<label>'+dimensions[a]+
  '<select data-fixed="'+a+'">'+args[a].map(value=>'<option value="'+value+'" '+
  (view.focus[a]===value?'selected':'')+'>'+unit(a,value)+'</option>').join('')+'</select></label>').join('');
 const pair=view.pair?.map((k,i)=>'<div><b>'+(i?'B':'A')+'</b> '+conditionName(sweep.conditions[k])+'</div>').join('');
 return '<div class="pvt-slice">'+title+'<div class="pvt-axis" role="group" aria-label="비교 축">'+tabs+'</div>'+
  (pair?'<div class="pvt-pair">'+pair+'</div>':'<div class="pvt-fixed">'+pickers+'</div>')+'</div>'
}

export function ranked(sweep,side,i){
 return sweep.keys.filter(k=>{
  const run=sweep[side][k];
  return ['PASS','DONE'].includes(run.status)&&Number.isFinite(run.values[i])
 }).sort((a,b)=>sweep[side][a].values[i]-sweep[side][b].values[i])
}

export function extremes(sweep,side,i){
 const keys=ranked(sweep,side,i);
 return keys.length>1?[keys[0],keys.at(-1)]:keys
}

export function resultsTable(sweep,view,metrics,order){
 const runs=sweep[view.side],keys=sweep.keys.slice(),points=sweep.conditions;
 const value=k=>order.by==='status'?runs[k].status:fields.includes(order.by)?points[k][order.by]:runs[k].values[order.by];
 keys.sort((a,b)=>{
  const x=value(a),y=value(b);
  if(x==null||y==null)return Number(x==null)-Number(y==null);
  return (x<y?-1:x>y?1:0)*order.dir
 });
 const ranges=metrics.map((m,i)=>extremes(sweep,view.side,i));
 const buttons=ranges.map((pair,i)=>{
  const m=metrics[i],text=pair.map(k=>m.format(runs[k].values[i])).join(' → ');
  return '<button data-extrema="'+i+'" '+(pair.length<2?'disabled':'')+'>'+m.label+
   ' <b>'+(text?text+' '+m.unit:'—')+'</b> ↗</button>'
 }).join('');
 const head=[...fields,'status','0','1'].map(k=>{
  const label=dimensions[k]||(k==='status'?'결과':metrics[k].label+' ('+metrics[k].unit+')');
  return '<th scope="col"><button data-pvt-sort="'+k+'">'+label+
   (k===order.by?(order.dir===1?' ↑':' ↓'):'')+'</button></th>'
 }).join('');
 const shown=sliceKeys(sweep,view).filter(k=>!view.hidden.has(k));
 const rows=keys.map(k=>{
  const run=runs[k];
  const cells=metrics.map((m,i)=>{
   const [lo,hi]=ranges[i],x=run.values[i];
   const range=hi?runs[hi].values[i]-runs[lo].values[i]:0;
   const fraction=x==null||!range?0:Math.round(100*(x-runs[lo].values[i])/range);
   return '<td class="pvt-value" style="--bar:'+fraction+'%">'+m.format(x)+'</td>'
  }).join('');
  const pick='<button class="pvt-pick" data-pvt-pick="'+k+'" aria-label="'+conditionName(points[k])+' 선택" '+
   (run.tran?'':'disabled')+'>＋</button>';
  return '<tr class="'+(shown.includes(k)?'pvt-shown':'')+'"><td>'+pick+'</td>'+fields.map(a=>'<td>'+unit(a,points[k][a])+'</td>').join('')+
   '<td><small class="'+(['FAIL','ERROR'].includes(run.status)?'bad':'good')+'">'+run.status+'</small></td>'+cells+
   '<td><button data-pvt-focus="'+k+'">'+(run.tran?'단독 보기':'오류 확인')+' ↗</button></td></tr>'
 }).join('');
 return '<div id="pvtExtremes">'+buttons+'<button id="pvtCompare" data-sweep="pair" disabled>선택 비교</button></div>'+
  '<div id="pvtScroll"><table><thead><tr><th>A/B</th>'+head+
  '<th>파형</th></tr></thead><tbody>'+rows+'</tbody></table></div>'
}
