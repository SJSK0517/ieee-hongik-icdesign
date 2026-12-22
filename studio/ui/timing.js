import {sourceName} from './corners.js';
import {conditionName} from './pvt.js';

export const titles={setup_rise:'Setup D ↑',setup_fall:'Setup D ↓',hold_rise:'Hold D ↑',hold_fall:'Hold D ↓'};
const reasons={ok:'정상 캡처',slow:'CLK → Q 지연 초과',initial:'Q 초기화 실패',miss:'기대 전환 없음',
 glitch:'추가 전환 검출',unstable:'Q 안정화 실패'};
export const unbounded={below:'하한에서도 통과',invalid:'기준 파형 오류',nonmonotonic:'통과·실패가 교차함'};
const fmt=v=>v==null?'—':Number(v).toFixed(2)+' ps';
const label=v=>v==null?'—':v+' ps';
const verdict=p=>p.passed?'PASS':'FAIL';

export function timingView(result){
 return {side:result.post?'post':'pre',key:'setup_rise',margin:null}
}
export function currentTiming(results,state){
 if(state?.gridKey)return state.run===results.timingGrid?.run?state.data:null;
 return results.timing?.pre?results.timing:null
}
export function timingChoice(r,state){
 const item=r[state.side].cases[state.key];
 const find=m=>item.trials.find(p=>p.margin===m);
 const main=find(state.margin)??find(item.safe)??item.trials.at(-1);
 const other=state.margin==null?find(item.fail):null;
 return {item,main,other}
}
export function timingTools(r,state){
 const {item,main}=timingChoice(r,state);
 const sides=Object.keys(sourceName).filter(k=>r[k]?.cases).map(k=>
  '<button data-tside="'+k+'" aria-pressed="'+(state.side===k)+'">'+sourceName[k]+'</button>').join('');
 const controls=item.status==='bounded'?[['both','경계 겹치기'],[item.safe,'PASS'],[item.fail,'FAIL']].map(([m,txt])=>
  '<button data-tpoint="'+m+'" class="'+((state.margin??'both')===m?'on':'')+'">'+txt+'</button>').join(''):'';
 return '<div id="waveSource" role="group" aria-label="타이밍 측정 대상">'+sides+'</div>'+controls+
  '<select id="timingTrial" aria-label="개별 시험 선택">'+
  (item.status==='bounded'?'<option value="both">통과 / 실패 경계</option>':'')+
  item.trials.map(p=>'<option value="'+p.margin+'" '+(p===main&&(state.margin!=null||item.status!=='bounded')?'selected':'')+'>'+
   label(p.margin)+' · '+verdict(p)+'</option>').join('')+'</select>'+
  '<div class="space"></div><button data-timing="refocus">전이 확대</button><button data-zoom="fit">전체 구간</button>'
}
export function timingSummary(r,state){
 return Object.entries(titles).map(([key,title])=>{
  const pre=r.pre?.cases?.[key],post=r.post?.cases?.[key];
  const text=r.post?(pre?.safe??'—')+' → '+(post?.safe??'—')+' ps':label(pre.safe);
  return '<button data-tcase="'+key+'" aria-pressed="'+(state.key===key)+'" title="'+(r.post?'회로도 → 레이아웃':'회로도')+'">'+
   '<span>'+title+'</span><b>'+text+'</b></button>'
 }).join('')
}
export function timingPanel(r,state,name,t){
 const {item,main,other}=timingChoice(r,state),cfg=r.config;
 const rows=Object.entries(titles).map(([key,title])=>{
  const m=r[state.side].cases[key];
  return '<button class="timing-row" data-tcase="'+key+'" aria-pressed="'+(key===state.key)+'">'+
   '<span>'+title+'</span><b>'+(m.fail??'—')+'</b><b>'+(m.safe??'—')+'</b></button>'
 }).join('');
 const detail=(p)=>'<div class="trial-result"><b class="'+(p.passed?'good':'bad')+'">'+verdict(p)+'</b>'+
  '<b>'+label(p.margin)+'</b><span>'+fmt(p.delay)+'</span></div><div class="detail">'+reasons[p.reason]+'</div>';
 const base=state.key.startsWith('setup')?'tCLK − tD':'tD − tCLK';
 const link=ext=>'<a download href="/download/'+name+'/'+(state.gridKey?'timinggrid':'timing')+'.'+ext+'">'+ext.toUpperCase()+' ↓</a>';
 const back=state.gridKey?'<button class="grid-back" data-timing="grid">‹ PVT 전체 결과'+
  '<span>'+conditionName(cfg)+'</span></button>':'';
 return back+'<section class="block timing-panel"><h3>Setup / Hold <small>'+sourceName[state.side]+' · ps</small></h3>'+
  '<div class="timing-row"><span>D 전이</span><b>FAIL</b><b>PASS</b></div>'+rows+
  '<div class="detail">통과 쪽 경계값 · '+cfg.step+' ps 간격'+(r.post?'<br>하단 수치는 회로도 → 레이아웃':'')+'</div></section>'+
  '<section class="block"><h3>'+titles[state.key]+'<small>'+base+'</small></h3>'+
  (item.status==='bounded'?'':'<div class="detail danger">'+unbounded[item.status]+' · 경계 미확정</div>')+
  '<div class="trial-head"><span>판정</span><span>시간차</span><span>CLK → Q</span></div>'+detail(main)+(other?detail(other):'')+
  '<div class="field">기준 CLK → Q<b>'+fmt(item.nominal)+'</b></div>'+
  (cfg.limit?'<div class="field">허용 (+'+cfg.limit+'%)<b>'+fmt(item.maximum)+'</b></div>':'<div class="detail">기능만 판정 · 지연 제한 없음</div>')+
  (state.key.startsWith('hold')?'<div class="detail">음수 Hold는 D가 CLK보다 먼저 바뀌어도 이전 값을 캡처한 경우입니다.</div>':'')+
  '</section><div id="sample" class="wave-sample"></div>'+
  '<section class="block"><div class="detail">'+conditionName(cfg)+'<br>부하 '+t.load+' fF · 전이 '+t.rise+' ps'+
  (state.side==='post'?'<br>LVS 일치 · 기생 C 포함 · 배선 R 제외':'')+'</div>'+
  '<div class="corner-files">'+link('csv')+link('zip')+'</div>'+
  '<button class="full" data-timing="config">측정 설정 · 다시 실행</button>'+
  '<button class="full" data-timing="close">일반 파형 보기</button></section>'
}

// All trace timestamps are relative to the measured CLK midpoint. Use a
// positive internal range so wheel zoom and fit share the waveform controls.
export const timingStart=-1300,timingSpan=4400;
export function captureWindow(main,other,full){
 if(full)return {lo:0,span:timingSpan};
 const times=[0,main.dataPs,main.delay,other?.dataPs,other?.delay].filter(Number.isFinite);
 const from=Math.min(...times),to=Math.max(...times),pad=Math.max(110,(to-from)*.3);
 const lo=Math.max(0,from-pad-timingStart);
 return {lo,span:Math.min(timingSpan,to+pad-timingStart)-lo}
}
