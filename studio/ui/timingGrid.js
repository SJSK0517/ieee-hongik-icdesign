import {conditionName,dimensions,unit} from './pvt.js';
import {titles,unbounded} from './timing.js';

const checks=Object.keys(titles);
const axes=Object.keys(dimensions);

export function gridOrder(grid,side,by,dir){
 const value=k=>axes.includes(by)?grid.conditions[k][by]:grid[side][k].cases?.[by].safe;
 return grid.keys.slice().sort((a,b)=>{
  const x=value(a),y=value(b);
  if(x==null||y==null)return Number(x==null)-Number(y==null);
  return (x<y?-1:x>y?1:0)*dir
 })
}

export function gridComplete(grid){
 return grid?.worst&&Object.values(grid.worst).every(side=>checks.every(k=>!side[k].missing))
}

export function gridReport(grid,{side,by,dir},selected){
 const limits=grid.worst[side],points=grid.conditions;
 const open=(key,check)=>'data-condition="'+key+'" data-check="'+check+'"';
 const cards=checks.map(check=>{
  const w=limits[check],first=w.keys[0],ties=w.keys.length-1;
  const title=first?w.keys.map(k=>conditionName(points[k])).join(' / ')+' · 파형 보기':'경계 미확정';
  return '<button '+(first?open(first,check):'disabled')+' title="'+title+'">'+
   '<span>'+titles[check]+(first?' ↗':'')+'</span><b>'+(first?w.safe+' ps':'—')+'</b>'+
   '<span>'+(first?conditionName(points[first]):'경계 미확정')+'</span>'+
   (ties>0?'<small>동률 '+w.keys.length+'조건</small>':'')+
   (w.missing?'<small class="incomplete">확정 '+w.valid+'/'+grid.keys.length+'</small>':'')+'</button>'
 }).join('');
 const headers={...dimensions,...titles};
 const head=Object.entries(headers).map(([key,label])=>
  '<th scope="col"'+(by===key?' aria-sort="'+(dir>0?'ascending':'descending')+'"':'')+'>'+
  '<button data-grid-sort="'+key+'">'+label+(by===key?(dir>0?' ▲':' ▼'):'')+'</button></th>').join('');
 const rows=gridOrder(grid,side,by,dir).map(key=>{
  const data=grid[side][key],p=points[key];
  const cells=data.error?'<td colspan="4"><button class="grid-error" data-grid-error="'+key+'">해석 오류 · 원인 확인</button></td>':
   checks.map(check=>{
    const c=data.cases[check],max=limits[check].keys.includes(key);
    const info=c.status==='bounded'?'FAIL '+c.fail+' ps / PASS '+c.safe+' ps':unbounded[c.status];
    return '<td><button '+open(key,check)+' class="'+(max?'grid-max':c.safe==null?'incomplete':'')+'" '+
     'title="'+info+' · 파형 보기" aria-label="'+conditionName(p)+' '+titles[check]+' '+info+'">'+
     (c.safe??'미확정')+'</button></td>'
   }).join('');
  return '<tr'+(selected===key?' class="current"':'')+'>'+
   axes.map(a=>'<td>'+unit(a,p[a])+'</td>').join('')+cells+'</tr>'
 }).join('');
 const partial=checks.some(k=>limits[k].missing);
 return '<div class="grid-guide"><b>'+(partial?'확정된 조건 중 최대':'최악 조건')+' · Worst Case</b>'+
  '<span>통과 경계가 클수록 더 엄격합니다. 음수 Hold도 부호를 유지합니다.</span></div>'+
  '<div id="gridCards">'+cards+'</div>'+
  (partial?'<p class="incomplete">오류와 미확정 항목을 제외한 값입니다. 전체 조건의 최악값은 달라질 수 있습니다.</p>':'')+
  '<div class="grid-guide"><b>조건별 경계 (ps)</b><span>열 제목으로 정렬 · 값 선택 시 파형 보기 · 강조된 값은 열별 최대</span></div>'+
  '<div id="gridRows"><table><thead><tr>'+head+'</tr></thead><tbody>'+rows+'</tbody></table></div>'
}
