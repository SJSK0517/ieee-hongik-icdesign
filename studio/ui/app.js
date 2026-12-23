import {pathLayers,pathLength,PathDraft,checkPath} from './path.js';
import {viaTypes,tapTypes,contactTypes,viaDraft,viaLayers,viaMasks,viaStack,viaBounds,defaultVia,maxSide,newVias,
 adjacentLayer,defaultWidths,minWidths} from './via.js';
import {mosKey,mosParams,totalWidth,validParams,mosInputs,mosPreview,partner} from './mos.js';
import {LayerFilter,frameLayer,matrices,retuneMOS,bounds,canUse,unplaced,atCorner,portsOf,nextRotation,reorient,measure} from './physical.js';
import {kinds,sides,mosCount,nets} from './symbols.js';
import {cellUsers,cellNameError,suggestCellName,cellDraft,instanceName,instancePins,canPlace,roles,roleOf,assignRole,newName,defaultRole,rename,checkName,clipboard,removeItems,offsetRect,splitWires} from './edit.js';
import {setup,draw,fit,reset,zoom,colors,waveReset,waveKey,focusBox,focusEdge,focusLvs,focusDelay,clearArrivals} from './canvas.js';
import {traces,timingRows} from './wave.js';
import {cornerColors,sourceName,sweepView,cornerTracks,failed,cornerMetrics,cornerLegend,cornerTable,cornerSummary} from './corners.js';
import {conditionName,grid,plan,extremes,resultsTable,sliceKeys,slicePanel,trackLabel} from './pvt.js';
import {currentTiming,timingView,timingTools,timingPanel,timingSummary} from './timing.js';
import {gridComplete,gridReport} from './timingGrid.js';
import {mountTable,parseTableAxis,tableComplete} from './characterize.js';
import {browserFor,markColors,toggleMarks} from './probe.js';
import {lvsDebug} from './lvs.js';
import {generateLayout} from './generate.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const titles={sim:'시뮬레이션',drc:'DRC',lvs:'LVS',post:'Post-layout'};
const benches={dc:'DC + 과도',tg:'TG',d_latch:'D 래치',dff:'DFF ↑'};
const description={
 tg:'EN이 1이면 A가 Y로 전달됩니다. EN이 0이면 경로가 끊기고 부하 커패시터에 전하가 남습니다.',
 d_latch:'CLK가 1일 때 D를 따라가고, 0일 때 피드백으로 값을 유지합니다.',
 dff:'마스터는 CLK가 낮을 때 열리고 슬레이브는 높을 때 열립니다. 첫 상승 에지부터 Q를 확인하세요.'
};
const engines={sim:'ngspice',drc:'Magic',lvs:'Netgen',post:'기생 C · ngspice'};
const hints={path:'클릭 후 PgUp/PgDn 층 전환 · 자동 Via · Space 꺾기 · Enter 완료 · Backspace 취소',
 mark:'넷 · 소자 클릭　Shift 추가/해제　Alt 겹침 전환　Esc 지우기　F 맞춤',
 via:'클릭으로 Via 연속 배치 · Alt 그리드만 사용 · Esc 종료',
 ruler:'Shift 수평·수직 · Alt 그리드 · Delete 최근 삭제 · Shift+K 전체 지우기 · Esc 종료',
 instance:'셀 선택 후 클릭으로 배치 · Esc 취소',select:'Shift 다중 선택 · 빈 곳 드래그 영역 선택 · C 복사 · S 늘이기',
 copy:'복사할 대상을 클릭하고 새 위치를 클릭하세요.',paste:'복사본을 놓을 위치를 클릭하세요. · Esc 취소',
 stretch:'변·모서리 또는 배선 끝을 드래그 · 소자와 핀은 배선과 함께 이동',pan:'드래그 이동 · 휠 확대',
 wire:'시작점과 끝점 클릭 · Space 꺾기 · Esc 종료',rect:'드래그로 사각형 그리기 · 0.01 µm 단위',pin:'원하는 위치를 클릭해 핀 추가',
 label:'선택한 레이어 위를 클릭해 포트 추가',wave:'휠 확대 · 드래그 / Shift+휠 이동 · 클릭 A/B · Shift+← → 커서 이동 · F 전체'};
const s={filters:new LayerFilter(Object.keys(colors)),route:new PathDraft(),via:{type:'via1',rows:1,cols:1},
 probing:false,marks:[],tab:'nets',waveSource:'both',sweepView:null,
 widths:{...defaultWidths},levels:16,orient:'R0',source:'',stack:[],view:'sch',tool:'select',mode:'tran',layer:'metal1',port:'IN',busy:false,history:[],future:[],selection:[],get sel(){return this.selection.length===1?this.selection[0]:null},
 set sel(value){
  const list=Array.isArray(value)?value:value?[value]:[];
  this.selection=this.view==='layout'?this.filters.filterSelection(this.cell,list):list
 },step:0.01,log:'',files:[],results:{}};
for(const button of $('routingOptions').querySelectorAll('button')){
 const key=button.id,preference='hongik.layout.'+key;
 s[key]=true;
 try{s[key]=localStorage.getItem(preference)!=='off'}catch{}
 button.setAttribute('aria-pressed',String(s[key]));
 button.onclick=()=>{
  if(s.busy)return;
  s[key]=!s[key];
  try{localStorage.setItem(preference,s[key]?'on':'off')}catch{}
  button.setAttribute('aria-pressed',String(s[key]));
  if(key==='flightLines'&&s.generation)generationResult();
  $('canvas').focus();draw()
 }
}
let notice,reportId=0;
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(notice);notice=setTimeout(()=>$('toast').hidden=true,4000)}
function dirty(){return s.saved!==JSON.stringify(s.cell)}
function results(){return dirty()?{}:s.results}
window.addEventListener('beforeunload',e=>{if(s.cell&&dirty()){e.preventDefault();e.returnValue=true}});
async function api(action,data){
 const r=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const obj=await r.json();if(!r.ok)throw Error(obj.error);return obj
}
function apply(data,changed=false){
 clearLvsFocus();
 s.checkSpacing=s.layoutNets=null;
 // Old geometry can still be referenced by undo, redo and the clipboard.
 for(const [k,v] of Object.entries(s.layouts||{}))if(k.startsWith('_'))data.layouts[k]??=v;
 Object.assign(s,data);s.previewSymbol=null;s.symbolKey=null;s.saved=JSON.stringify(s.cell);
 if(changed||!s.results.sweep?.keys)s.sweepView=null;
 if(changed||!currentTiming(s.results,s.timingView))s.timingView=null;
 if(changed){
  clearTimeout(notice);$('toast').hidden=true;
  s.waveSource='both';
  s.generation=null;
  s.probing=false;s.browser=null;s.marks=[];s.tab='nets';$('findConnection').value='';
  if(!measurements.has(s.name))measurements.set(s.name,[]);
  s.rulers=measurements.get(s.name);
  s.mosDraft=null;s.deviceIndex=null;s.route=new PathDraft();
  s.mode='tran';s.history=[];s.future=[];s.view='sch';s.log='';s.tool='select';s.sel=null;reset()}
 if(!s.files.includes(s.log))s.log=s.files.includes('compare.out')?'compare.out':s.files[0]||'';
}
async function wait(fn,msg='저장 중',onError=toast){
 if(mosPending)await mosPending;
 if(s.busy)return;
 if($('mosError')?.textContent&&s.sel){toast('MOS 치수를 확인하거나 Esc로 선택을 해제하세요.');return}
 s.busy=true;$('progress').hidden=false;$('progress').textContent=msg;
 document.querySelectorAll('main,header').forEach(el=>el.inert=true);
 try{await fn()}catch(e){onError(e.message)}
 finally{s.busy=false;$('progress').hidden=true;document.querySelectorAll('main,header').forEach(el=>el.inert=false);if(s.cell)render()}
}
function openCell(name,initialView,stack=[]){
 if(s.cell&&dirty()&&!confirm('저장하지 않은 변경을 버리고 셀을 열까요?'))return;
 wait(async()=>{
  apply(await api('open',{name,fallback:!s.cell}),true);s.stack=stack;
  if(initialView==='wave'&&s.results.sim?.tran)s.view='wave';
  if(initialView==='corners'&&s.results.sweep?.keys)showSweep();
  if(initialView==='timing'&&s.results.timing?.pre)showTiming();
  if(initialView==='timinggrid'&&s.results.timingGrid?.keys)showTimingGrid();
  if(initialView==='table'&&s.results.table?.config)showTable();
  if(['symbol','layout'].includes(initialView))s.view=initialView;
  if(initialView==='probe'){s.probing=true;s.view='layout';s.tool='mark'}
  $('inspector').scrollTop=0
 },'셀 여는 중')
}
const cellDialog=$('cellDialog'),cellName=$('cellName');
function discardWarning(){
 const mode=cellDialog.dataset.mode;
 let warn=mode==='new'&&dirty();
 if(mode==='clone'&&$('sourceOnly').checked&&dirty()){
  const saved=JSON.parse(s.saved);
  warn=['placements','paths','vias','rects','labels'].some(k=>
   JSON.stringify(s.cell[k]||[])!==JSON.stringify(saved[k]||[]))
 }
 $('discardWarning').hidden=!warn;
 $('discardText').textContent=mode==='clone'?'저장하지 않은 레이아웃 변경을 버립니다.':'현재 셀의 저장하지 않은 변경을 버립니다.';
 $('discardEdits').checked=false
}
function cellError(message=''){
 $('cellError').textContent=message;
 cellName.setAttribute('aria-invalid',String(!!message));
 if(message&&!cellName.disabled)cellName.select()
}
async function startCell(mode,sourceOnly=false){
 if(mosPending)await mosPending;
 if(!s.cell||s.busy||cellDialog.open||sweepDialog.open)return;
 if($('mosError')?.textContent&&s.sel){toast('MOS 치수를 확인하거나 Esc로 선택을 해제하세요.');return}
 const users=cellUsers(s.name,s.symbols,s.layouts);
 const used=users.length?'상위 셀 '+users.join(', '):'';
 const removing=mode==='delete',restoring=mode==='restore';
 const labels={
  new:['새 셀 만들기','만들기','빈 회로도와 레이아웃으로 시작합니다.'],
  clone:['셀 복제','복제하기',s.name+'의 현재 편집 내용을 새 이름으로 복제합니다. 참조하는 하위 셀은 공유합니다.'],
  rename:['셀 이름 변경','이름 변경',s.name+'의 이름을 바꿉니다. '+(used?used+'의 회로도와 레이아웃 참조도 갱신합니다.':'')],
  delete:['셀 삭제','휴지통으로 이동',used?used+'에서 사용 중입니다. 참조를 먼저 제거하세요.':
          s.name+' 셀과 실행 결과를 휴지통으로 옮깁니다. 나중에 복원할 수 있습니다.'],
  restore:['휴지통','복원','복원할 셀을 선택하세요. 같은 이름의 셀은 덮어쓰지 않습니다.']
 };
 const [title,label,info]=labels[mode],blocked=removing&&!!used;
 cellDialog.dataset.mode=mode;
 $('cellTitle').textContent=title;
 $('cellDescription').textContent=info+(!blocked&&dirty()&&!['new','clone'].includes(mode)?' 현재 변경을 먼저 저장합니다.':'');
 $('submitCell').textContent=label;
 $('submitCell').hidden=blocked;
 $('submitCell').className=removing?'remove-cell':'primary';
 $('sourceOnlyField').hidden=mode!=='clone';
 $('sourceOnly').checked=mode==='clone'&&sourceOnly;
 discardWarning();
 $('nameField').hidden=cellName.disabled=removing||restoring;
 $('trashField').hidden=!restoring;
 if(restoring){
  $('trashList').replaceChildren(...s.trash.map(({id,name})=>{
   const date=new Date(Number(id.split('-')[0])/1e6).toLocaleString('ko-KR');
   return new Option(name+' · '+date,id)
  }))
 }
 cellName.value=mode==='rename'?s.name:suggestCellName(s.cells,mode==='clone'?s.name:'');
 cellError();cellDialog.showModal();
 if(restoring)$('trashList').focus();
 else if(removing)$('cancelCell').focus();
 else cellName.select()
}
cellName.addEventListener('input',()=>cellError());
$('sourceOnly').addEventListener('change',()=>{discardWarning();cellError()});
$('trashList').addEventListener('change',()=>cellError());
$('discardEdits').addEventListener('change',()=>cellError());
$('cancelCell').addEventListener('click',()=>cellDialog.close());
cellDialog.addEventListener('cancel',e=>{if(s.busy)e.preventDefault()});
$('cellForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const button=$('submitCell');
 if(s.busy||!cellDialog.open||button.hidden||button.disabled)return;
 const mode=cellDialog.dataset.mode,name=cellName.value.trim(),source=s.name;
 if(!cellName.disabled){
  const error=cellNameError(s.cells,name);
  if(error){cellError(error);return}
 }
 if(!$('discardWarning').hidden&&!$('discardEdits').checked){
  $('cellError').textContent='현재 편집 내용을 유지하려면 취소한 뒤 먼저 저장하세요.';
  $('discardEdits').focus();return
 }
 const sourceOnly=mode==='clone'&&$('sourceOnly').checked;
 const view=sourceOnly?'sch':s.view,label=button.textContent;
 const restore=s.trash?.find(a=>a.id===$('trashList').value);
 cellName.readOnly=button.disabled=$('cancelCell').disabled=$('trashList').disabled=true;
 button.textContent='저장 중';
 try{
  await wait(async()=>{
   let data;
   if(mode==='new'||mode==='clone'){
    const cell=cellDraft(s.cell,mode==='new',currentSymbol().kind,sourceOnly);
    data=await api('save',{name,cell})
   }else{
    await save();
    data=await api(mode,mode==='restore'?restore:{name:source,newName:name,revision:s.revision});
    if(mode==='rename'){
     measurements.set(name,s.rulers);measurements.delete(source)
    }
    if(mode==='delete')measurements.delete(source);
    if(mode!=='restore')s.clip=null
   }
   apply(data,true);
   s.stack=[];
   if(view==='layout'||(mode!=='new'&&view==='symbol'))s.view=view;
   $('inspector').scrollTop=0;
   cellDialog.close()
  },'셀 저장 중',cellError)
 }finally{
  button.textContent=label;
  cellName.readOnly=button.disabled=$('cancelCell').disabled=$('trashList').disabled=false
 }
 if(!cellDialog.open){
  $('cells').querySelector('.on')?.scrollIntoView({block:'nearest'});
  $('canvas').focus();
  toast({new:name+' 셀을 만들었습니다.',clone:name+' 셀로 복제했습니다.',rename:source+' → '+name,
    delete:source+' 셀을 휴지통으로 옮겼습니다.',restore:s.name+' 셀을 복원했습니다.'}[mode])
 }
});
async function save(){
 if(!dirty())return;
 const used=parents();
 if(used.length){
  const next=await api('symbol',{name:s.name,cell:s.cell});
  const before=s.symbols[s.name].ports;
  const moved=before.some(p=>!next.ports.some(t=>t.x===p.x&&t.y===p.y&&p.name===t.name));
  if(moved&&!confirm(used.join(', ')+'에서 참조하는 핀 이름 또는 위치가 바뀝니다. 상위 배선은 그대로 유지됩니다. 저장할까요?'))throw Error('저장을 취소했습니다.')
 }
 apply(await api('save',{name:s.name,cell:s.cell,revision:s.revision}))
}
function currentSymbol(){
 return s.previewSymbol||s.symbols[s.name]
}
function updateSymbol(){
 if(s.view!=='symbol'){s.symbolKey=null;return}
 const key=s.name+JSON.stringify(s.cell);
 if(s.symbolKey===key)return;
 s.symbolKey=key;
 if(!dirty()){s.previewSymbol=null;fit();return}
 api('symbol',{name:s.name,cell:s.cell}).then(sym=>{
  if(key!==s.symbolKey||s.view!=='symbol')return;
  s.previewSymbol=sym;inspector();fit()
 }).catch(e=>toast(e.message))
}
function spec(){
 const sym=currentSymbol();
 return {kind:sym.kind,pins:sym.order.map(name=>[name,sym.ports.find(p=>p.name===name).side])}
}
function editSymbol(fn){
 const draft=spec();
 fn(draft);
 change(c=>c.symbol=draft)
}
function parents(){
 return s.cells.filter(name=>s.symbols[name].children.includes(s.name))
}
const isLayout=()=>s.view==='layout';
const uses=()=>isLayout()?'placements':'instances';
function masters(){
 return s.cells.filter(name=>isLayout()?canUse(s.layouts,s.name,name):canPlace(s.symbols,s.name,name))
}
function descend(i){
 if(isLayout()&&!filters.selectable(frameLayer)){toast('인스턴스 경계의 표시와 선택을 켜세요.');return}
 const item=s.cell[uses()][i];
 if(basicMOS(item.cell)){
  selected({key:uses(),i});$('inspector').scrollTop=0;
  $('mosEditor').querySelector('input').select();return
 }
 const target=s.probing?'probe':s.view;
 openCell(item.cell,target,[...s.stack,{name:s.name,instance:item.name,view:target}])
}
function ascend(index){
 if(!s.stack.length)return;
 const i=index??s.stack.length-1;
 openCell(s.stack[i].name,s.stack[i].view,s.stack.slice(0,i))
}
async function place(x,y){
 if(isLayout()&&!allowDrawing(frameLayer))return;
 if(!s.master||!masters().includes(s.master)){toast('오른쪽에서 배치할 셀을 고르세요.');return}
 if(s.mosDraft){
  const root=$('mosEditor');
  await mosPending;
  if(!root?.isConnected||s.busy)return;
  if($('mosError').textContent||!s.layouts[mosKey(s.master,s.mosDraft)]){toast('MOS 치수를 확인하세요.');return}
 }
 const key=uses(),i=s.cell[key]?.length||0;
 change(c=>{
  c[key]??=[];
  const base=basicMOS(s.master)?mosBase(s.master):'X1';
  const name=instanceName(c,s.source||base,-1,key);
  if(isLayout()){
   c.placements.push({...atCorner(s.master,s.layouts,x,y,s.orient,s.mosDraft),name});
   if(s.deviceIndex!==null)c.devices[s.deviceIndex].layoutName=name
  }else{
   c.instances.push({name,cell:s.master,x,y,flip:s.flip});
   splitWires(c,s.symbols)
  }
  if(s.mosDraft)retuneMOS(c,key,i,s.mosDraft,s.layouts)
 },{key,i});
 tool('select')
}
const orientation=value=>'<label class="field">방향<select id="orient">'+options(Object.keys(matrices),value||'R0')+'</select></label>';
function rotatePlacement(orient){
 if(s.tool==='instance'){
  s.orient=orient||nextRotation(s.orient);render()
 }else if(s.sel?.key==='placements'){
  const i=s.sel.i;
  change(c=>{
   const a=c.placements[i];
   c.placements[i]=reorient(a,s.layouts,orient||nextRotation(a.orient))
  })
 }
}
// Keep annotations per cell in this tab, outside saved edits and verification.
const measurements=new Map();
function addRuler(start,end){
 s.rulers.push([start,end]);
 s.start=s.preview=null;
 inspector();draw()
}
function eraseRuler(index){
 if(index===undefined)s.rulers.length=0;
 else s.rulers.splice(index,1);
 if(s.tool==='ruler')s.start=s.drag=s.preview=null;
 inspector();draw()
}
function readRuler(){
 const active=s.start&&s.preview;
 const pair=active?[s.start,s.preview]:s.rulers.at(-1);
 const m=pair&&measure(...pair);
 $('rulerValue').textContent=m?m.distance+' µm':'—';
 $('rulerDelta').textContent=m?'ΔX '+m.dx+'   ΔY '+m.dy:'ΔX —   ΔY —';
 $('rulerStatus').textContent=s.start?'끝점 선택':m?'최근 측정':'시작점 선택'
}
function rulerPanel(){
 const rows=s.rulers.map(([a,b],i)=>{
  const m=measure(a,b);
  return '<div class="ruler-row"><button data-distance="'+i+'" title="측정 구간 확대"><b>'+m.distance+' µm</b>'+
   '<small>ΔX '+m.dx+'　ΔY '+m.dy+'</small></button>'+
   '<button data-erase="'+i+'" aria-label="'+(i+1)+'번 측정선 삭제">×</button></div>'
 }).reverse().join('');
 const readout='<div class="ruler-display"><span id="rulerStatus"></span><b id="rulerValue"></b><small id="rulerDelta"></small></div>';
 return block('거리 측정',readout+note('두 점을 클릭하거나 드래그하세요. 도형 경계에 붙으면 끝점이 네모로 표시됩니다.')+
  '<div class="ruler-keys"><kbd>Shift</kbd> 수평·수직 고정<br><kbd>Alt</kbd> 그리드만 사용</div>')+
  (rows?block('측정선 · '+s.rulers.length+'<button id="clearRulers" title="Shift+K">모두 지우기</button>',
   '<div class="ruler-list">'+rows+'</div>'):'')
}
const basicMOS=name=>!!s.layouts[name]?.mos;
const mosBase=name=>name==='pmos'?'XP':'XN';
const mosOf=item=>mosParams(item.params||s.layouts[item.cell].mos);
function setMaster(name,source='',device=null){
 s.master=name;s.source=source;s.deviceIndex=device;s.preview=null;s.mosDraft=null;
 if(!basicMOS(name))return;
 const id=instanceName(s.cell,source||mosBase(name),-1,uses());
 const peer=partner(s.cell,{cell:name,name:id},uses());
 s.mosDraft=device!==null?mosParams(s.cell.devices[device]):mosOf(peer||{cell:name})
}
function contactHint(kind,p){
 const options=[];
 if(p.bodyContact===false)options.push(kind==='pmos'?'N-well 안에 N+ 탭을 놓으세요.':'기판에 P+ 탭을 놓으세요.');
 if(p.gateContact===false)options.push(p.nf>1?'각 G 폴리를 연결하고 컨택을 놓으세요.':'G 폴리에 컨택을 놓으세요.');
 if(!options.length)return '';
 const manual=isLayout()&&s.sel?.key==='placements';
 const button=(type,name)=>'<button data-contact="'+type+'">'+name+'</button>';
 const actions=(p.bodyContact===false?kind==='pmos'?button('nsubdiffcont','N+ 탭 놓기'):button('psubdiffcont','P+ 탭 놓기'):'')+
  (p.gateContact===false?button('gate','게이트 → M1'):'');
 return (manual?'<div class="contact-actions">'+actions+'</div>':'')+
  note(options.join(' ')+(manual?'':' 레이아웃에서 O로 배치합니다.'))
}
function mosPanel(kind,p,linked=false){
 const view=validParams(p)&&s.layouts[mosKey(kind,p)];
 const hint=linked?'회로도와 레이아웃이 함께 바뀝니다. 변경 후 상위 배선을 확인하세요.':
  'W는 핑거 하나의 폭입니다. D와 S는 Metal1에 연결됩니다.';
 return '<div id="mosEditor" data-kind="'+kind+'">'+mosInputs(p)+
  '<div class="field">총 W <b id="totalWidth">'+totalWidth(p)+' µm</b></div>'+
  '<div id="mosError" role="alert"></div><div id="mosPreview">'+(view?mosPreview(view,colors):'')+'</div>'+
  '<div id="contactHint">'+contactHint(kind,p)+'</div>'+note(hint)+'</div>'
}
// Keep the most recent request only. Slow previews must never edit a new selection.
let mosPending,mosRequest=0;
async function editMOS(input){
 const root=$('mosEditor'),name=root.dataset.kind,id=++mosRequest;
 const params=mosParams(Object.fromEntries([...root.querySelectorAll('[data-mos]')].map(el=>
  [el.dataset.mos,el.type==='checkbox'?el.checked:el.valueAsNumber])));
 const valid=validParams(params);
 $('totalWidth').textContent=valid?totalWidth(params)+' µm':'—';
 $('mosError').textContent=valid?'':'W 0.42~10 µm · L 0.15~8 µm (0.01 단위) · nf 1~16 정수';
 if(!valid){$('mosPreview').replaceChildren();return}
 const key=mosKey(name,params);
 try{
  if(!s.layouts[key]){
   const data=await api('pcell',{name,params});
   if(id!==mosRequest||!root.isConnected)return;
   s.layouts[key]=data.layout
  }
  $('mosPreview').innerHTML=mosPreview(s.layouts[key],colors);
  $('contactHint').innerHTML=contactHint(name,params);
  if(s.tool==='instance'){s.mosDraft=params;draw();return}
  const {key:field,i}=s.sel;
  if(input.type==='checkbox')input.editing=false;
  change(c=>retuneMOS(c,field,i,params,s.layouts),s.selection,input)
 }catch(e){
  if(id===mosRequest&&root.isConnected)$('mosError').textContent=e.message
 }
}
function mosPalette(list){
 const rows=list.filter(basicMOS).map(k=>{
  const m=s.layouts[k].mos;
  return '<button class="hier-row '+(s.master===k&&!s.source?'on':'')+'" data-master="'+k+'"><b>'+k.toUpperCase()+'</b><span>'+m.w+' / '+m.l+'</span></button>'
 }).join('');
 return rows?block('MOS 인스턴스 · W / L (µm)',rows+(s.mosDraft?
   (s.source?info('회로도',s.source):'')+mosPanel(s.master,s.mosDraft,!!s.source):'')):''
}
function mosPlacement(a){
 return a.kind?s.cell.placements?.find(p=>p.name===a.layoutName&&p.cell===a.kind):
  partner(s.cell,a,'instances')
}
function showMOS(){
 const {key,i}=s.sel,a=s.cell[key][i],placement=mosPlacement(a);
 if($('mosError').textContent){toast('먼저 MOS 치수를 확인하세요.');return}
 view('layout');
 if(placement){
  if(!filters.selectable(frameLayer))toast('인스턴스 경계의 표시와 선택을 켜세요.');
  selected({key:'placements',i:s.cell.placements.indexOf(placement)});
  focusBox(bounds(placement,s.layouts))
 }else{
  tool('instance');
  setMaster(a.kind||a.cell,a.name||directName(i),a.kind?i:null);render()
 }
}
function schematicMOS(a){
 const kind=a.kind||a.cell,placement=mosPlacement(a);
 const html=mosPanel(kind,a.kind?mosParams(a):mosOf(a),!!placement);
 if(!basicMOS(kind)||!canUse(s.layouts,s.name,kind))return html+note('원본 셀의 도형은 수동으로 편집합니다. 다른 셀에서 I로 MOS 인스턴스를 만들어 보세요.');
 if(placement)return html+'<button class="full" id="showMOS">레이아웃에서 보기 · '+placement.name+'</button>';
 if(a.name&&instanceName(s.cell,a.name,-1,'placements')!==a.name)return html+note('레이아웃에 같은 이름의 다른 셀이 있습니다.');
 return html+'<button class="full" id="showMOS">레이아웃에 배치 →</button>'+
  (a.kind&&s.cell.rects.length?note('직접 그린 도형은 유지하고 새 인스턴스를 추가합니다.'):'')
}
function directName(i){
 return instanceName({instances:[...(s.cell.instances||[]),...(s.cell.placements||[])]},'X_M'+(i+1))
}
function deviceChoices(){
 return s.cell.devices.map((d,i)=>{
  if(d.layoutName||!basicMOS(d.kind)||!validParams(mosParams(d))||!canUse(s.layouts,s.name,d.kind))return '';
  return '<button class="hier-row '+(s.deviceIndex===i?'on':'')+'" data-dev="'+i+'" data-master="'+d.kind+'" data-source="'+directName(i)+'"><b>M'+(i+1)+' · '+d.kind+'</b><span>'+d.w+' / '+d.l+' ×'+(d.nf??1)+'</span></button>'
 }).join('')
}
async function generateAll(){
 if(!s.cell||s.busy||!['sch','layout'].includes(s.view))return;
 if(s.drag||s.start||s.route.started){toast('진행 중인 편집을 완료하거나 Esc로 취소한 뒤 생성하세요.');return}
 if(!s.cell.devices.length&&!s.cell.instances?.length&&!s.cell.pins.length){
  toast('회로도에 MOS, 하위 셀 또는 핀을 먼저 추가하세요.');return
 }
 let plan;
 await wait(async()=>{
  const candidate=await generateLayout(s.cell,s.layouts,s.name,async(name,params)=>{
   const response=await api('pcell',{name,params});
   return response.layout
  });
  if(candidate.mos+candidate.children+candidate.ports){
   await api('check_layout',{name:s.name,revision:s.revision,cell:candidate.next})
  }
  plan=candidate
 },'회로도에서 레이아웃 생성 중');
 if(!plan)return;
 clearTimeout(notice);$('toast').hidden=true;
 const {next,variants,...report}=plan;
 Object.assign(s.layouts,variants);
 s.probing=true;s.view='layout';s.sel=null;s.marks=[];s.tab='nets';$('findConnection').value='';
 tool('mark');
 if(report.mos+report.children+report.ports)change(c=>Object.assign(c,next),null);
 s.generation=report;
 connectionRows();$('connectionList').scrollTop=0;fit();$('canvas').focus()
}
$('generateAll').onclick=generateAll;

function generationResult(){
 const panel=$('generationResult'),r=s.generation;
 panel.hidden=!r;
 if(!r){panel.replaceChildren();return}
 const count=r.mos+r.children+r.ports;
 const heading=count?'회로도에서 '+count+'개 추가':r.warnings.length?'배치 확인 필요':'모두 배치됨';
 const warnings=r.warnings.length?'<details><summary>확인할 항목 '+r.warnings.length+'개</summary>'+
  r.warnings.map(w=>'<div>'+esc(w)+'</div>').join('')+'</details>':'';
 panel.innerHTML='<div class="generationTitle"><strong>'+heading+'</strong><button id="closeGeneration" aria-label="생성 결과 닫기">×</button></div>'+
  (count?'<div>MOS '+r.mos+' · 하위 셀 '+r.children+' · 포트 '+r.ports+'</div>':'')+
  (r.kept?'<div>기존 배치 '+r.kept+'개 유지</div>':'')+warnings+
  (s.cell.placements?.some(a=>a.params?.bodyContact===false)?'<div>외부 바디 탭 연결은 LVS로 확인하세요.</div>':'')+
  (count?'<div>P 배선 · Ctrl+Z 일괄 취소</div>':'<button id="practiceCopy">회로도만 복제해 실습 →</button>')+
  (!s.flightLines?'<div>Flight Line 표시가 꺼져 있습니다.</div>':'')+
  (!filters.visible('metal1')||!filters.visible(frameLayer)?'<button id="revealGenerated">Metal1과 인스턴스 표시</button>':'')
}
$('generationResult').onclick=e=>{
 if(e.target.id==='practiceCopy')startCell('clone',true);
 if(e.target.id==='closeGeneration'){s.generation=null;generationResult()}
 if(e.target.id==='revealGenerated'){
  for(const name of ['metal1',frameLayer])filters.setEnabled('hidden',name,true);
  applyFilters();generationResult()
 }
};
function layoutPalette(){
 const pending=unplaced(s.cell,s.layouts,s.name),list=masters(),direct=deviceChoices();
 const button=(k,name,size)=>'<button class="hier-row '+(s.master===k&&s.source===name?'on':'')+'" data-master="'+k+'" data-source="'+name+'"><b>'+(name||k)+'</b><span>'+(name?k:size)+'</span></button>';
 const rows=list.filter(k=>!basicMOS(k)).map(k=>{
  const [x,y,u,v]=bounds({cell:k,x:0,y:0},s.layouts);
  return button(k,'',((u-x)/100).toFixed(1)+' × '+((v-y)/100).toFixed(1))
 }).join('');
 return block('레이아웃 배치',note('기준은 외곽의 왼쪽 아래입니다. R로 회전하고 클릭해 배치하세요.')+
  orientation(s.orient)+(s.master?info('참조 셀',s.master):''))+
  mosPalette(list)+
  (pending.length?block('회로도에서 가져오기',pending.map(a=>button(a.cell,a.name)).join('')):'')+
  (direct?block('회로도 MOS에서 가져오기',direct):'')+
  (rows?block('셀 라이브러리 · µm',rows):list.length?'':note('배치할 레이아웃이 없습니다.'))
}
function layoutChildren(){
 const items=s.cell.placements||[];
 const pending=unplaced(s.cell,s.layouts,s.name);
 if(!items.length&&!pending.length)return '';
 const rows=items.map((a,i)=>'<button class="hier-row" data-down="'+i+'"><b>'+a.name+'</b><span>'+a.cell+(basicMOS(a.cell)?' · 속성':' ↘')+'</span></button>').join('');
 return block('하위 레이아웃 · '+items.length,rows+
  (pending.length?'<button class="full" data-tool="instance">회로도에서 가져오기 · '+pending.length+'개</button>':'')+
  note('더블클릭으로 MOS 속성 편집 또는 하위 셀 열기 · Shift+E로 복귀'))
}
function placementProps(a,i,actions){
 const index=s.cell.devices.findIndex(d=>d.layoutName===a.name&&d.kind===a.cell);
 const matched=partner(s.cell,a,'placements')?.name||(index>=0?'M'+(index+1):'');
 return info('참조 셀',a.cell)+'<label class="field">이름<input id="instanceName" maxlength="32" value="'+a.name+'"></label>'+
  (matched?info('회로도',matched):note('같은 이름과 셀을 가진 회로도 인스턴스가 없습니다.'))+
  (basicMOS(a.cell)?mosPanel(a.cell,mosOf(a),!!matched):'<button class="full" data-down="'+i+'">하위 레이아웃 열기 ↘</button>')+
  '<div id="placementData">'+placementData(a,actions)+'</div>'
}
function placementData(a,actions){
 const [x,y,u,v]=bounds(a,s.layouts),pins=portsOf(a,s.layouts);
 return (
  orientation(a.orient)+field('원점 X (µm)','x',a.x/100,-200,200,.01)+field('원점 Y (µm)','y',a.y/100,-200,200,.01)+
  info('크기 (µm)',((u-x)/100).toFixed(2)+' × '+((v-y)/100).toFixed(2))+actions+
  (pins.length?'<h4>포트 · X, Y (µm)</h4>'+pins.map(([p,layer,px,py],j)=>'<button class="hier-row" data-focuspin="'+j+'"><b>'+p+'</b><span>'+layer+'<br>'+(px/100).toFixed(2)+', '+(py/100).toFixed(2)+'</span></button>').join(''):''))
}
function symbolPanel(){
 const sym=currentSymbol(),pins=spec().pins;
 const opts=(items,value)=>Object.entries(items).map(([key,t])=>'<option value="'+key+'" '+(value===key?'selected':'')+'>'+t+'</option>').join('');
 const list=pins.map(([name,side],i)=>'<div class="pin-row"><b title="'+name+'">'+name+'</b>'+
  '<select aria-label="'+name+' 위치" data-side="'+i+'">'+opts(sides,side)+'</select>'+
  '<button title="앞으로" data-order="'+i+'" data-dir="-1" '+(!i?'disabled':'')+'>↑</button>'+
  '<button title="뒤로" data-order="'+i+'" data-dir="1" '+(i===pins.length-1?'disabled':'')+'>↓</button></div>').join('');
 return block('심볼 속성',info('셀',s.name)+info('단자',pins.length+'핀')+
  '<label class="field">모양<select id="shape">'+opts(kinds,sym.kind)+'</select></label>'+
  '<button class="full" id="makeSymbol" '+(pins.length?'':'disabled')+'>'+(s.cell.symbol?'핀 자동 배치':'핀에서 심볼 생성')+'</button>'+
  note('저장한 셀은 상위 회로도에서 I로 불러올 수 있습니다.'))+
  block('핀 배치',list?list+note('같은 면의 핀은 위에서 아래로, 왼쪽에서 오른쪽으로 정렬됩니다.') :note('회로도에 핀을 추가하세요.'))+
  block('사용 중인 상위 셀',parents().map(n=>'<button class="hier-row" data-cell="'+n+'">'+n+' ↗</button>').join('')||note('이 심볼을 사용하는 셀이 없습니다.'))
}
function instancePanel(){
 const list=masters();
 return mosPalette(list)+block('인스턴스 배치',note('셀을 선택하고 캔버스에 놓으세요. Esc로 취소합니다.')+
  '<div class="master-list">'+(list.filter(k=>!basicMOS(k)).map(k=>'<button data-master="'+k+'" class="hier-row '+(k===s.master?'on':'')+'"><b>'+k+'</b><small>'+s.symbols[k].ports.length+'핀</small></button>').join('')||note('핀을 가진 다른 셀이 필요합니다.'))+'</div>'+
  '<button class="full" id="flip">좌우 반전 '+(s.flip?'✓':'')+'</button>')+
  (s.master?block('단자 · '+s.master,s.symbols[s.master].ports.map(p=>info(p.name,roles[p.role])).join('')):'')
}
function childrenPanel(){
 if(!s.cell.instances?.length)return '';
 return block('하위 회로',s.cell.instances.map((a,i)=>'<button class="hier-row" data-down="'+i+'"><b>'+a.name+'</b><span>'+a.cell+(basicMOS(a.cell)?' · 속성':' ↘')+'</span></button>').join('')+
  note('더블클릭으로 MOS 속성을 편집하거나 하위 회로를 엽니다.'))
}
const sweepDialog=$('sweepDialog'),sweepForm=$('sweepForm'),pvtDialog=$('pvtDialog'),pvtProgress=$('pvtProgress');
const inSweep=()=>s.view==='wave'&&s.sweepView&&results().sweep?.keys;
const conditions=t=>t.load+' fF · 입력 전이 '+t.rise+' ps';
function setPvtInputs(v,t){
 $('sweepVdd').value=v.join(', ');$('sweepTemp').value=t.join(', ');countSweeps()
}
function cornerChoices(selected){
 return Object.entries(cornerColors).map(([key,color])=>
  '<label style="--color:'+color+'"><input type="checkbox" name="model" value="'+key+'" '+
  (!selected||selected.includes(key)?'checked':'')+'>'+key.toUpperCase()+'</label>').join('')
}
function configureSweep(){
 const prev=results().sweep,axes=prev?.axes;
 $('sweepConditions').textContent=s.name+' · '+conditions(s.cell.test);
 sweepForm.elements.scope.value=prev?.post?'sweep_post':'sweep';
 $('lastSweep').hidden=!prev?.keys;
 $('cornerChoices').innerHTML=cornerChoices(axes?.corner??prev?.keys);
 setPvtInputs(axes?.vdd||[s.cell.test.vdd],axes?.temp||[27]);sweepDialog.showModal()
}
function countSweeps(){
 const fields=new FormData(sweepForm),mode=fields.get('scope'),paired=mode==='sweep_post';
 try{
  const spec=plan(fields.getAll('model'),$('sweepVdd').value,$('sweepTemp').value);
  const total=spec.points.length*(paired?2:1);
  $('submitSweep').disabled=false;
  $('sweepCount').textContent=[spec.corners.length,spec.voltages.length,spec.temperatures.length].join(' × ')+
   ' = '+spec.points.length+'조건 · 총 '+total+'회 해석'+(paired?' · LVS 일치 후 기생 C 반영':'')+
   (dirty()?' · 변경 내용 저장 후 실행':'');
  return {...spec,mode,total}
 }catch(e){
  $('submitSweep').disabled=true;
  $('sweepCount').textContent=e.message
 }
}
sweepForm.oninput=countSweeps;
$('nominalPvt').onclick=()=>setPvtInputs([s.cell.test.vdd],[27]);
$('examplePvt').onclick=()=>setPvtInputs([1.62,1.8,1.98],[-40,27,125]);
$('cancelSweep').onclick=()=>sweepDialog.close();
$('lastSweep').onclick=()=>{sweepDialog.close();showSweep()};
pvtProgress.oncancel=e=>e.preventDefault();
async function simulateGrid({mode,corners,voltages,temperatures,points,total,options}){
 const {name,revision}=s,job=crypto.randomUUID(),paired=mode.endsWith('_post');
 const batch=options&&points;
 $('pvtRunning').textContent=options?.slews?'Slew × Load 측정 중':batch?'Setup / Hold · PVT '+points.length+'조건':options?'Setup / Hold 측정 중':'PVT 해석 중';
 const stop=$('stopPvt'),step=$('pvtStep'),bar=$('pvtBar'),count=$('pvtDone');
 let active=true,timer,stopping=false,started;
 const duration=ms=>{
  const sec=Math.round(ms/1000);
  return (sec>=60?Math.floor(sec/60)+'분 ':'')+sec%60+'초'
 };
 stop.disabled=true;step.textContent=paired?'레이아웃 추출 및 LVS 중':'넷리스트 준비 중';
 bar.max=total;bar.value=0;count.textContent='0 / '+total+' 완료';
 pvtProgress.showModal();
 stop.onclick=async()=>{
  if(!active||stopping)return;
  stopping=true;stop.disabled=true;
  step.textContent='진행 중인 해석이 끝나면 중지합니다.';
  try{
   const r=await api('stop_sweep',{job});
   if(active&&!r.stopping)step.textContent='결과 정리 중'
  }catch{
   if(active){stopping=false;stop.disabled=false;step.textContent='중지 요청 실패 · 다시 시도하세요.'}
  }
 };
 async function poll(){
  try{
   const p=await (await fetch('/sweep-progress',{cache:'no-store'})).json();
   if(active&&!stopping&&p.name===name&&p.revision===revision&&p.mode===mode&&p.total===total){
    stop.disabled=false;
    if(options?.slews){
     step.textContent=sourceName[p.source]+' · Slew '+options.slews[Number(p.corner)]+' ps · 부하 '+options.loads.length+'개'
    }else if(batch){
     const [corner,v='v0',t='t0']=p.corner.split('_');
     const point={corner,vdd:voltages[Number(v.slice(1))],temp:temperatures[Number(t.slice(1))]};
     step.textContent=p.done===total?'파형과 결과표 저장 중':conditionName(point)+' · '+sourceName[p.source]
    }else step.textContent=options?sourceName[p.source]+' · '+p.corner+'단계 · '+conditionName(options):
      conditionName(points[Math.floor(p.done/(paired?2:1))])+' · '+sourceName[p.source];
    started??=performance.now();
    const remain=p.done>0?(performance.now()-started)*(total-p.done)/p.done:0;
    bar.value=p.done;count.textContent=p.done+' / '+total+' 완료'+(remain>0?' · 약 '+duration(remain)+' 남음':'')
   }
  }catch{} // A missed progress update does not interrupt the actual run.
  if(active)timer=setTimeout(poll,500)
 }
 timer=setTimeout(poll,300);
 try{return await api('run',{name,revision,mode,corners,voltages,temperatures,options,job})}
 finally{active=false;clearTimeout(timer);stop.onclick=null;pvtProgress.close()}
}
sweepForm.onsubmit=e=>{
 e.preventDefault();
 const spec=countSweeps();
 if(!spec||s.busy)return;
 sweepDialog.close();
 wait(async()=>{
  await save();
  const data=await simulateGrid(spec);
  if(data.stopped){toast('PVT 비교를 중지했습니다. 이번 해석은 저장하지 않았습니다.');return}
  apply(data);
  const r=s.results;
  if(r.net?.error){showReport('xschem.log');toast(r.net.error)}
  else if(spec.mode==='sweep_post'&&!r.lvs?.match)openLvs();
  else if(!r.sweep?.keys)toast(r.sweep?.error||r.sweep?.skipped||'PVT 해석 결과를 확인하세요.');
  else showSweep()
 },'PVT 해석 준비 중')
};
const arcDialog=$('arcDialog'),tableForm=$('tableForm'),arcResults=$('arcResults');
function tableSpec(){
 const mode=tableForm.elements.scope.value,paired=mode==='table_post';
 try{
  const options={corner:$('tableCorner').value,vdd:$('tableVdd').valueAsNumber,temp:$('tableTemp').valueAsNumber,
   slews:parseTableAxis($('tableSlews').value,'slews'),loads:parseTableAxis($('tableLoads').value,'loads')};
  if(!$('tableVdd').validity.valid||!$('tableTemp').validity.valid)throw Error('VDD 1.2~1.98 V와 온도 −40~125 °C 범위를 확인하세요.');
  const rows=options.slews.length,cols=options.loads.length,total=rows*(paired?2:1);
  $('tableCount').textContent=rows+' × '+cols+' = '+rows*cols+'조건 · 총 '+total*cols+'회 과도 해석'+
   (paired?' · LVS 일치 후 기생 C 반영':'')+(dirty()?' · 변경 내용 저장 후 실행':'');
  $('submitTable').disabled=false;
  return {mode,options,total}
 }catch(e){
  $('submitTable').disabled=true;$('tableCount').textContent=e.message
 }
}
function tableInputs(slews,loads){
 $('tableSlews').value=slews.join(', ');$('tableLoads').value=loads.join(', ');tableSpec()
}
function configureTable(){
 const previous=results().table,cfg=previous?.config,t=s.cell.test,bench=t.bench||'dc';
 const dff=bench==='dff',src=signalName(dff?'clock':'pulse');
 const info={dc:'펄스 입력',tg:'EN = 1 · ENB = 0',d_latch:'CLK = 1 · 투명 상태',dff:'CLK ↑ · D 전체 전이 '+t.rise+' ps'};
 $('tableArc').textContent=s.name+' · '+src+' → '+signalName('probe')+' · '+info[bench];
 $('tableSlewLabel').textContent=(dff?'클록':'입력')+' Slew (ps)';
 $('tableCorner').innerHTML=Object.keys(cornerColors).map(k=>'<option value="'+k+'">'+k.toUpperCase()+'</option>').join('');
 $('tableCorner').value=cfg?.corner??t.corner;
 $('tableVdd').value=cfg?.vdd??t.vdd;$('tableTemp').value=cfg?.temp??27;
 tableForm.elements.scope.value=(cfg?previous.post:s.cell.labels?.length)?'table_post':'table';
 $('lastTable').hidden=!cfg;
 tableInputs(cfg?.slews??[10,50,200],cfg?.loads??[5,20,80]);arcDialog.showModal()
}
function showTable(){
 const data=results().table;
 if(!data?.config)return;
 mountTable($('arcTable'),data,s.name,{close:()=>arcResults.close(),again:()=>{arcResults.close();configureTable()},
  liberty:s.results.liberty,verify:()=>{
   arcResults.close();
   wait(async()=>{
    apply(await api('liberty',{name:s.name,revision:s.revision,tableId:s.tableId}));
    showTable()
   },'Liberty 생성 · OpenSTA 검증 중')
  }});
 arcResults.showModal()
}
arcResults.onclose=()=>{$('arcTable').replaceChildren();$('arcTable').onclick=$('arcTable').onkeydown=null};
$('tableSmall').onclick=()=>tableInputs([10,50,200],[5,20,80]);
$('tableLarge').onclick=()=>tableInputs([10,30,50,100,200],[5,10,20,40,80]);
$('cancelTable').onclick=()=>arcDialog.close();
$('lastTable').onclick=()=>{arcDialog.close();showTable()};
tableForm.oninput=tableSpec;
tableForm.onsubmit=e=>{
 e.preventDefault();
 const spec=tableSpec();
 if(!spec||s.busy)return;
 arcDialog.close();
 wait(async()=>{
  await save();
  const data=await simulateGrid(spec);
  if(data.stopped){toast('타이밍 표 생성을 중지했습니다. 이번 측정은 저장하지 않았습니다.');return}
  apply(data);
  const r=s.results;
  if(r.net?.error){showReport('xschem.log');toast(r.net.error)}
  else if(spec.mode==='table_post'&&!r.lvs?.match)openLvs();
  else if(!r.table?.config)toast(r.table?.error||r.table?.skipped||'타이밍 표를 생성하지 못했습니다.');
  else showTable()
 },'타이밍 표 준비 중')
};
const timingDialog=$('timingDialog'),timingForm=$('timingForm');
const gridDialog=$('timingGridDialog');
const inTiming=()=>s.view==='wave'&&s.timingView&&currentTiming(results(),s.timingView);
const batching=()=>!$('gridSetup').hidden;
function timingSpec(){
 const scope=timingForm.elements.scope.value,paired=scope==='timing_post';
 const options={limit:Number($('timingLimit').value),step:Number($('timingStep').value)};
 const rounds=1+Math.ceil(Math.log2(512/options.step)/2);
 const spec={mode:scope,options};
 let caption='D 상승·하강 × Setup·Hold';
 if(batching()){
  try{
   Object.assign(spec,plan(new FormData(timingForm).getAll('model'),$('gridVdd').value,$('gridTemp').value));
  }catch(e){
   $('submitTiming').disabled=true;$('timingCount').textContent=e.message;return
  }
  spec.mode=paired?'timing_grid_post':'timing_grid';
  caption=[spec.corners.length,spec.voltages.length,spec.temperatures.length].join(' × ')+' = '+spec.points.length+'조건'
 }else Object.assign(options,{corner:$('timingCorner').value,vdd:$('timingVdd').valueAsNumber,temp:$('timingTemp').valueAsNumber});
 spec.total=rounds*(paired?2:1)*(spec.points?.length??1);
 $('submitTiming').disabled=false;
 $('timingCount').textContent=caption+' · 최대 '+spec.total+'단계'+
  (paired?' · LVS 일치 후 기생 C 반영':'')+(dirty()?' · 변경 내용 저장 후 실행':'');
 return spec
}
function setTimingAxes(axes){
 $('gridCorners').innerHTML=cornerChoices(axes.corner);
 $('gridVdd').value=axes.vdd.join(', ');$('gridTemp').value=axes.temp.join(', ');
 timingSpec()
}
function timingMode(batch){
 $('oneTiming').setAttribute('aria-pressed',String(!batch));
 $('multiTiming').setAttribute('aria-pressed',String(batch));
 $('singleSetup').hidden=batch;$('gridSetup').hidden=!batch;
 for(const input of $('singleSetup').querySelectorAll('input,select'))input.disabled=batch;
 const prev=batch?results().timingGrid:results().timing;
 $('lastTiming').hidden=!prev?.pre;
 $('lastTiming').textContent=batch?'이전 PVT 결과':'이전 결과';
 $('submitTiming').textContent=batch?'일괄 측정 실행':'측정 실행';
 if(prev?.config){
  timingForm.elements.scope.value=prev.post?'timing_post':'timing';
  $('timingStep').value=prev.config.step;$('timingLimit').value=prev.config.limit
 }
 timingSpec()
}
$('oneTiming').onclick=()=>timingMode(false);
$('multiTiming').onclick=()=>timingMode(true);
$('usePvt').onclick=()=>setTimingAxes(results().sweep.axes);
$('gridExample').onclick=()=>setTimingAxes({corner:['ss','ff'],vdd:[1.62,1.98],temp:[-40,125]});
function timingPreset(point){
 $('timingCorner').value=point.corner;
 $('timingVdd').value=point.vdd;
 $('timingTemp').value=point.temp;
 timingSpec()
}
function configureTiming(batch=!!(inTiming()&&s.timingView.gridKey)){
 const t=s.cell.test,r=results(),previous=r.timing?.config;
 if(t.bench!=='dff')return;
 $('timingCell').textContent=s.name+' · CLK ↑ · '+conditions(t);
 timingForm.elements.scope.value=(previous?r.timing.post:s.cell.labels?.length)?'timing_post':'timing';
 $('timingCorner').innerHTML=Object.keys(cornerColors).map(k=>'<option value="'+k+'">'+k.toUpperCase()+'</option>').join('');
 $('timingStep').value=previous?.step??2;$('timingLimit').value=previous?.limit??10;
 const defaults={corner:t.corner,vdd:t.vdd,temp:27},points=r.sweep?.conditions||{};
 const select=$('timingPreset');
 select.innerHTML='<option value="cell">셀 기본값</option><option value="custom">직접 설정</option>'+
  (previous?'<option value="last">이전 측정 조건</option>':'')+
  Object.entries(points).map(([k,p])=>'<option value="'+k+'">PVT · '+conditionName(p)+'</option>').join('');
 const tracks=inSweep()?cornerTracks(r.sweep,s.sweepView):[];
 select.value=tracks.length===1&&points[tracks[0].key]?tracks[0].key:previous?'last':'cell';
 select.onchange=()=>{
  const p=select.value==='cell'?defaults:select.value==='last'?previous:points[select.value];
  if(p)timingPreset(p)
 };
 $('usePvt').hidden=!r.sweep?.axes;
 setTimingAxes(r.timingGrid?.axes??{corner:['tt','ss','ff'],vdd:[t.vdd],temp:[27]});
 select.onchange();timingMode(batch);timingDialog.showModal()
}
timingForm.oninput=e=>{
 if(['timingVdd','timingTemp','timingCorner'].includes(e.target.id))$('timingPreset').value='custom';
 timingSpec()
};
$('cancelTiming').onclick=()=>timingDialog.close();
$('lastTiming').onclick=()=>{timingDialog.close();if(batching())showTimingGrid();else showTiming()};
timingForm.onsubmit=e=>{
 e.preventDefault();
 if(s.busy)return;
 const spec=timingSpec();
 if(!spec)return;
 timingDialog.close();
 wait(async()=>{
  await save();
  const data=await simulateGrid(spec);
  if(data.stopped){toast('Setup / Hold 측정을 중지했습니다. 이번 측정은 저장하지 않았습니다.');return}
  apply(data);
  const r=s.results;
  if(r.net?.error){showReport('xschem.log');toast(r.net.error)}
  else if(spec.mode.endsWith('_post')&&!r.lvs?.match)openLvs();
  else if(spec.points){
   if(!r.timingGrid?.keys)toast(r.timingGrid?.error||r.timingGrid?.skipped||'PVT 측정 결과를 확인하세요.');
   else showTimingGrid()
  }
  else if(!r.timing?.pre)toast(r.timing?.error||r.timing?.skipped||'측정 결과를 확인하세요.');
  else showTiming()
 },'Setup / Hold 측정 준비 중')
};
let gridView;
function renderGrid(){
 const g=results().timingGrid;
 $('gridSources').innerHTML=Object.entries(sourceName).filter(([k])=>g[k]).map(([k,label])=>
  '<button data-grid-side="'+k+'" aria-pressed="'+(k===gridView.side)+'">'+label+'</button>').join('');
 $('gridReport').innerHTML=gridReport(g,gridView,s.timingView?.gridKey);
}
function showTimingGrid(){
 const g=results().timingGrid;
 if(!g?.keys)return;
 const selected=s.timingView?.gridKey?s.timingView:null;
 gridView={side:selected?.side??(g.post?'post':'pre'),by:selected?.key??'setup_rise',dir:-1};
 $('gridConditions').textContent=[s.name,g.keys.length+'조건',conditions(s.cell.test),
  g.config.limit?'CLK → Q +'+g.config.limit+'%':'기능만 판정','간격 '+g.config.step+' ps'].join(' · ');
 $('gridFiles').innerHTML=['csv','zip'].map(ext=>'<a download href="/download/'+s.name+'/timinggrid.'+ext+'">'+
  (ext==='csv'?'경계 CSV':'전체 파형 ZIP')+' ↓</a>').join('');
 renderGrid();gridDialog.showModal();
 $('gridRows').querySelector('.current')?.scrollIntoView({block:'nearest'})
}
$('closeGrid').onclick=()=>gridDialog.close();
$('gridAgain').onclick=()=>{gridDialog.close();configureTiming(true)};
gridDialog.addEventListener('click',e=>{
 const d=e.target.closest('button')?.dataset;
 if(!d||s.busy)return;
 if(d.gridSide){gridView.side=d.gridSide;renderGrid()}
 if(d.gridSort){
  gridView.dir=gridView.by===d.gridSort?-gridView.dir:d.gridSort.includes('_')?-1:1;
  gridView.by=d.gridSort;renderGrid()
 }
 if(d.gridError){
  const error=results().timingGrid[gridView.side][d.gridError].error;
  e.target.textContent=error;e.target.title=error
 }
 if(d.condition){
  const run=results().timingGrid.run,gridKey=d.condition,side=gridView.side;
  gridDialog.close();
  wait(async()=>{
   const data=await api('timing_point',{name:s.name,revision:s.revision,key:gridKey,run});
   s.timingView={side,key:d.check,margin:null,gridKey,run,data};
   s.sweepView=null;s.mode='tran';waveReset();view('wave');$('inspector').scrollTop=0
  },'PVT 측정 파형 여는 중')
 }
});
function showTiming(){
 const data=results().timing;
 if(!data?.pre)return;
 s.sweepView=null;s.timingView=timingView(data);
 s.mode='tran';waveReset();view('wave')
}
function selectTiming(d){
 const state=s.timingView;
 if(d.timing==='close'){s.timingView=null;s.mode='tran';waveReset();view('wave');return}
 if(d.tcase||d.tside){
  if(d.tcase)state.key=d.tcase;
  if(d.tside)state.side=d.tside;
  state.margin=null
 }
 if(d.tpoint!==undefined)state.margin=d.tpoint==='both'?null:Number(d.tpoint);
 waveReset();render()
}
function showSweep(){
 const sweep=results().sweep;
 if(!sweep?.keys)return;
 s.timingView=null;s.sweepView=sweepView(sweep,s.cell.test);s.mode='tran';waveReset();view('wave');
 focusDelay(cornerMetrics(sweep,s.sweepView,s.cell.test.vdd)[0].row)
}
let pvtOrder,pvtPicked;
function showPicks(){
 const compare=$('pvtCompare'),runs=results().sweep[s.sweepView.side];
 compare.disabled=pvtPicked.length!==2;
 compare.textContent='선택 비교 ('+pvtPicked.length+'/2)';
 for(const el of $('pvtList').querySelectorAll('[data-pvt-pick]')){
  const i=pvtPicked.indexOf(el.dataset.pvtPick);
  el.textContent=i===-1?'＋':i===0?'A':'B';
  el.setAttribute('aria-pressed',String(i!==-1));
  el.disabled=!runs[el.dataset.pvtPick].tran||(i===-1&&pvtPicked.length===2)
 }
}
function renderPvtTable(){
 const sweep=results().sweep,state=s.sweepView;
 $('pvtTitle').textContent='PVT 전체 결과 · '+sourceName[state.side]+' '+sweep.keys.length+'조건';
 $('pvtList').innerHTML=resultsTable(sweep,state,cornerMetrics(sweep,state,s.cell.test.vdd),pvtOrder);
 showPicks()
}
$('closePvt').onclick=()=>pvtDialog.close();
function updateSweep(d,value){
 const state=s.sweepView,sweep=results().sweep;
 if(d.sweep==='table'){
  pvtOrder={by:'0',dir:-1};pvtPicked=[];renderPvtTable();pvtDialog.showModal();return
 }
 if(d.pvtPick){
  if(pvtPicked.includes(d.pvtPick))pvtPicked=pvtPicked.filter(k=>k!==d.pvtPick);
  else if(pvtPicked.length<2)pvtPicked.push(d.pvtPick);
  showPicks();return
 }
 if(d.pvtSort){
  pvtOrder={by:d.pvtSort,dir:pvtOrder.by===d.pvtSort?-pvtOrder.dir:1};renderPvtTable();return
 }
 if(d.track){
  if(state.hidden.has(d.track))state.hidden.delete(d.track);
  else{
   if(cornerTracks(sweep,state).length===1){toast('한 개 이상의 조건을 표시해야 합니다.');return}
   state.hidden.add(d.track)
  }
  if(s.mode==='dc')waveReset();else clearArrivals();
  render();return
 }
 if(d.side){
  if(state.side===d.side)return;
  state.side=d.side;
  if(!cornerTracks(sweep,state).length)state.hidden.clear()
 }else if(d.spread!==undefined){
  state.metric=Number(d.spread);s.mode='tran'
 }else{
  state.pair=null;state.hidden.clear();
  if(d.axis)state.axis=d.axis;
  if(d.fixed)state.focus[d.fixed]=d.fixed==='corner'?value:Number(value);
  if(d.pvtFocus){
   state.focus={...sweep.conditions[d.pvtFocus]};
   if(sweep[state.side][d.pvtFocus].tran)
    state.hidden=new Set(sliceKeys(sweep,state).filter(k=>k!==d.pvtFocus));
   pvtDialog.close()
  }
  if(d.sweep==='pair'){
   state.pair=pvtPicked.slice();pvtDialog.close()
  }
  if(d.extrema!==undefined){
   state.metric=Number(d.extrema);
   state.pair=extremes(sweep,state.side,state.metric);
   s.mode='tran';pvtDialog.close()
  }
 }
 waveReset();render();
 if(s.mode==='tran')focusDelay(cornerMetrics(sweep,state,s.cell.test.vdd)[state.metric].row)
}
function sweepPanel(sweep){
 const state=s.sweepView,side=state.side,metrics=cornerMetrics(sweep,state,s.cell.test.vdd);
 const tracks=cornerTracks(sweep,state),timed=metrics[0].unit==='ps',seq=tracks[0]?.sim.check;
 const keys=sliceKeys(sweep,state);
 const issues=keys.filter(k=>failed(sweep[side][k])).map(k=>
  note(trackLabel(sweep,state,k)+' · '+(sweep[side][k].error||'동작 검증 실패')+' · 집계 제외')).join('');
 const caption=sweep.bench==='dff'?'CLK → Q · 첫 상승 / 하강':timed?'입출력 50% VDD 기준':'기대값별 샘플 전압';
 const download=ext=>'<a download href="/download/'+s.name+'/corners.'+ext+'">'+ext.toUpperCase()+' ↓</a>';
 const otherSide=side==='post'?'pre':'post',other=sweep[otherSide];
 const failures=other?sweep.keys.filter(k=>failed(other[k])).length:0;
 const relative=s.mode==='tran'&&new Set(tracks.map(t=>t.vdd)).size>1;
 const fixed=grid(sweep)?'':(sweep.axes?.vdd[0]??s.cell.test.vdd)+' V · '+(sweep.axes?.temp[0]??27)+' °C · ';
 return block('PVT 비교 <small>'+sourceName[side]+'</small>',
  slicePanel(sweep,state)+note(caption+' ('+metrics[0].unit+')')+cornerTable(sweep,state,metrics)+issues+
  (failures?note(sourceName[otherSide]+'에서 '+failures+'개 조건 실패'):'')+
  note(relative?'파형은 VDD 대비 비율 · 커서는 실제 출력 전압':timed?'지연 차이를 눌러 전이 구간 확대':'표시한 조건의 전압 차이')+
  (seq&&!timed?'<div class="edge-choices">'+seq.edges.map((t,i)=>'<button data-edge="'+t+'">↑ '+(i+1)+'</button>').join('')+'</div>':''))+
  block('해석 조건',note(fixed+conditions(s.cell.test))+
   (side==='post'?note('LVS 일치 · 기생 C 포함 · 배선 R 제외'):'')+
   '<div class="corner-files">'+download('csv')+download('zip')+'</div>'+
   '<button class="full" data-sweep="config">설정 · 다시 실행</button>'+
   '<button class="full" data-sweep="single">단일 코너 보기</button>')
}
function run(mode){
 const paired=mode==='post'||mode==='all';
 wait(async()=>{
  await save();
  const data=await api('run',{name:s.name,revision:s.revision,mode});
  apply(data);waveReset();
  const r=s.results;
  if(paired||mode==='sim'){
   s.sweepView=null;s.timingView=null;
   s.waveSource=paired&&r.post?.tran?'both':'pre';
   s.mode='tran'
  }
  if(r.net?.error){showReport('xschem.log');toast(r.net.error)}
  else if(mode==='lvs'||(paired&&!r.lvs?.match))openLvs();
  else if(mode==='drc'||(mode==='all'&&r.drc?.count)){view('layout');$('inspector').scrollTop=0}
  else view('wave');
  const err=Object.values(r).find(v=>v.error);if(err)toast(err.error);
 },paired?'DRC · LVS · 회로도와 레이아웃 시뮬레이션 중':titles[mode]+' 실행 중')
}
function change(mutator,sel=s.selection,input=null){
 if(s.busy)return;
 s.checkSpacing=s.layoutNets=null;
 const previous=JSON.stringify(s.cell);
 try{
  mutator(s.cell);
  s.sel=sel;
 }catch(e){s.cell=JSON.parse(previous);toast(e.message);render();return}
 if(previous!==JSON.stringify(s.cell)){
  clearLvsFocus();
  s.generation=null;
  // Island numbers and unnamed wire coordinates are local to the old drawing.
  s.marks=s.marks.filter(id=>!id.startsWith('island:')&&(!id.startsWith('wire:')||isLayout()));
  if(!input?.editing)s.history.push(previous);
  if(input)input.editing=true;
  if(s.history.length>100)s.history.shift();s.future=[];
  waveReset()
 }
 if(!input){render();return}
 // Preserve number input focus and cursor while updating all calculated values.
 library();summary();showMarks();draw();
 if($('placementData'))$('placementData').innerHTML=placementData(s.cell.placements[s.sel.i],selectionActions);
 for(const el of document.querySelectorAll('#inspector .badge,#inspector .issue'))el.closest('section').hidden=dirty()
}
function undo(redo=false){
 const [from,to]=redo?[s.future,s.history]:[s.history,s.future];if(!from.length)return;
 clearLvsFocus();
 s.checkSpacing=s.layoutNets=s.generation=null;
 to.push(JSON.stringify(s.cell));s.cell=JSON.parse(from.pop());s.sel=null;s.marks=[];
 tool(s.tool==='mark'?'mark':'select');waveReset();render()
}
function remove(){
 if(s.selection.length)change(c=>removeItems(c,s.selection),null)
}
function view(v){
 if(v==='probe'&&s.tool==='path'&&s.route.started){
  s.probing=true;render();return
 }
 s.probing=v==='probe';
 s.view=s.probing?'layout':v;s.sel=null;$('inspector').scrollTop=0;tool(s.probing?'mark':'select')
}
function tool(mode){
 if(mode==='mark'&&s.tool==='path'&&s.route.started){
  toast('Enter로 배선을 마치거나 Esc로 취소한 뒤 M을 누르세요.');return
 }
 if(mode!=='mark')clearLvsFocus();
 if(!s.probing&&s.tab==='lvs')s.tab='nets';
 s.tool=mode;s.start=null;s.preview=null;s.drag=null;s.reverse=false;
 if(!['select','stretch'].includes(mode))s.sel=null;
 s.route=new PathDraft();s.pathSnap=false;s.mosDraft=null;s.deviceIndex=null;
 if(mode==='path'&&!pathLayers.includes(s.layer))s.layer='metal1';
 if(mode==='via')s.via={type:tapTypes.includes(s.layer)?s.layer:defaultVia(s.layer),rows:s.via.rows,cols:s.via.cols};
 if(['ruler','path','via'].includes(mode))$('inspector').scrollTop=0;
 if(mode==='instance'){
  const list=masters();
  if(!list.includes(s.master))s.master=list.find(basicMOS)||list[0];
  s.source='';s.orient='R0';
  if(isLayout()){
   const first=unplaced(s.cell,s.layouts,s.name)[0];
   if(first){s.master=first.cell;s.source=first.name}
  }
  setMaster(s.master,s.source);
  s.flip=false;$('inspector').scrollTop=0
 }
 if(mode==='pin'||mode==='label'){
  const [here,there]=mode==='pin'?['pins','labels']:['labels','pins'];
  s.available=s.cell[there].map(p=>p[0]).filter(name=>!s.cell[here].some(p=>p[0].toUpperCase()===name.toUpperCase()));
  s.roleChosen=false;s.port=s.available[0]||newName(s.cell[here],'A');
  s.pinRole=defaultRole(s.cell,s.port);
 }
 render()
}
function selected(sel){
 s.sel=sel;
 if(s.probing&&s.tool==='select'){
  const model=browserFor(s);
  s.marks=[...new Set(s.selection.map(a=>model.ref(a.key,a.i)?.id).filter(Boolean))]
 }
 render();if($('mosEditor'))$('inspector').scrollTop=0
}
function copy(place){
 if(!s.selection.length){tool('copy');return}
 s.clip=clipboard(s.cell,s.selection,s.view);
 if(place)tool('paste');
 else{toolbar();toast(s.selection.length+'개 복사됨 · Ctrl+V로 배치')}
}
function startPaste(){
 if(!s.clip||s.clip.view!==s.view){toast('이 뷰에서 먼저 복사하세요.');return}
 tool('paste')
}
function grow(sign){
 const rects=s.selection.filter(x=>x.key==='rects');
 if(!rects.length){toast('사각형을 먼저 선택하세요.');return}
 const amount=sign*Math.round(s.step*100);
 const next=rects.map(({i})=>offsetRect(s.cell.rects[i],amount));
 if(next.some(a=>!a)){toast('도형이 사라집니다. 더 작은 값을 입력하세요.');return}
 change(c=>rects.forEach(({i},j)=>c.rects[i]=next[j]))
}
function pinRoleSelect(id,role){
 return '<select '+id+'>'+Object.entries(roles).map(([key,label])=>
  '<option value="'+key+'" '+(key===role?'selected':'')+'>'+label+'</option>').join('')+'</select>'
}
function addPin(key,x,y){
 const name=s.port.trim();
 const error=checkName(s.cell,key,-1,name);
 if(error){toast(error);return}
 const other=key==='pins'?'labels':'pins';
 const canonical=s.cell[other].find(p=>p[0].toUpperCase()===name.toUpperCase())?.[0]||name;
 const i=s.cell[key].length;
 change(c=>{
  if(key==='labels')c.labels.push([canonical,s.layer,x,y]);
  else{
   c.pins.push([canonical,s.pinRole,x,y]);
   assignRole(c,i,s.pinRole);
   splitWires(c,s.symbols)
  }
 },{key,i});
 tool('select')
}
function signalName(role){
 return s.cell.pins.find(p=>roleOf(p,s.cell)===role)?.[0]||'—'
}
function showReport(file){
 s.log=s.files.includes(file)?file:['netgen.log','magic.log','xschem.log'].find(n=>s.files.includes(n))||'';
 view('report')
}
function badge(k){
 const r=results()[k];
 if(!r)return ['—',''];
 if(r.error)return ['ERROR','bad'];
 if(r.skipped)return ['보류',''];
 if(k==='sim'||k==='post')return r.check?(r.check.passed?['PASS','good']:['FAIL','bad']):['DONE','good'];
 if(k==='drc')return r.count?[r.count+' ERR','bad']:['PASS','good'];
 return r.match?['PASS','good']:['FAIL','bad']
}
function library(){
 const builtin=basicMOS(s.name);
 for(const id of ['renameCell','deleteCell']){
  $(id).disabled=builtin;
  $(id).title=builtin?'기본 MOS는 다른 셀의 소자 생성에 필요합니다.':s.name+' '+$(id).textContent
 }
 $('trashCell').disabled=!s.trash?.length;
 $('trashCell').textContent='휴지통'+(s.trash?.length?' '+s.trash.length:'');
 $('trail').innerHTML=s.stack.length?s.stack.map((p,i)=>'<button data-up="'+i+'" title="'+p.instance+' · 상위 회로">'+p.name+'</button> / ').join(''):'Analog /';
 $('name').textContent=s.name;$('changed').textContent=dirty()?'●':'';
 $('status').textContent=dirty()?'변경됨':'저장됨';
 $('save').disabled=!dirty();$('undo').disabled=!s.history.length;$('redo').disabled=!s.future.length;
 $('cells').innerHTML=s.cells.map(n=>'<button class="'+(s.name===n?'on':'')+'" data-cell="'+n+'" title="'+n+'">'+n+(s.layouts[n].placements.length?'<small class="mask-tag">LAY</small>':s.symbols[n].children.length?'<small>계층</small>':'')+'</button>').join('');
 $('actions').innerHTML=Object.keys(titles).map(k=>{
  const [status,cls]=badge(k);return '<button title="'+titles[k]+' 실행" data-run="'+k+'"><span>'+titles[k]+'<small>'+engines[k]+'</small></span><b class="badge '+cls+'">'+status+'</b></button>'
 }).join('');
 const sweep=results().sweep;
 const errors=sweep?.keys?.some(k=>failed(sweep.pre[k])||sweep.post&&failed(sweep.post[k]));
 $('actions').insertAdjacentHTML('beforeend','<button id="cornerSweep" data-sweep="config" aria-haspopup="dialog" title="공정 코너 비교 · PVT Sweep"><span>PVT 비교<small>공정 · 전압 · 온도</small></span>'+
  (sweep?.keys?'<b class="badge '+(errors?'bad':'good')+'">'+(errors?'확인':sweep.keys.length+'개')+'</b>':'<b class="badge">＋</b>')+'</button>');
 const table=results().table,complete=tableComplete(table);
 $('actions').insertAdjacentHTML('beforeend','<button id="charTable" aria-haspopup="dialog"><span>Slew × Load<small>Timing Table</small></span>'+
  (table?'<b class="badge '+(complete?'good':'bad')+'">'+(complete?table.config.slews.length+'×'+table.config.loads.length:'확인')+'</b>':'<b class="badge">＋</b>')+'</button>');
 if(s.cell.test.bench==='dff'){
  const r=results().timing,ok=r?.pre&&[r.pre,r.post].filter(Boolean).every(d=>Object.values(d.cases).every(c=>c.status==='bounded'));
  const batch=results().timingGrid,done=batch?gridComplete(batch):ok;
  $('actions').insertAdjacentHTML('beforeend','<button id="measureTiming" data-timing="config" aria-haspopup="dialog"><span>Setup / Hold<small>단일 · PVT 일괄</small></span>'+
   (batch||r?'<b class="badge '+(done?'good':'bad')+'">'+(done?batch?batch.keys.length+'개':'완료':'확인')+'</b>':'<b class="badge">＋</b>')+'</button>')
 }
 $('files').innerHTML=!s.files.length||dirty()?'<p class="detail">실행 후 파일이 표시됩니다.</p>':s.files.map(f=>{
  const a='<a href="/download/'+s.name+'/'+f+'" title="'+f+' 다운로드" download>↓</a>';
  return '<div class="entry">'+(/\.(raw|gds|zip|html)$/.test(f)?'<a style="width:100%;justify-content:start;font:12px var(--mono)" href="/download/'+s.name+'/'+f+'">'+f+'</a>':'<button data-log="'+f+'" class="'+(s.view==='report'&&s.log===f?'on':'')+'">'+f+'</button>')+a+'</div>'
 }).join('')
}
const btn=(k,t,on)=>'<button data-tool="'+k+'" class="'+(on?'on':'')+'">'+t+'</button>';
const options=(list,chosen)=>list.map(k=>'<option '+(chosen===k?'selected':'')+'>'+k+'</option>').join('');
// Keep these controls mounted so changing a selection cannot move the layer list.
const filters=s.filters;
const layerRows=$('layerRows');
layerRows.innerHTML=filters.names.map(name=>{
 const frame=name===frameLayer,title=frame?'인스턴스 경계':name;
 const control=(field,label)=>'<label title="'+title+' '+label+'"><input type="checkbox" data-filter="'+field+
   '" data-mask="'+name+'" aria-label="'+title+' '+label+'"></label>';
 const swatch='<i class="sw" style="background:'+(frame?'transparent':colors[name])+'"></i>';
 const layer=frame?'<span class="frames" title="하위 셀의 경계와 이름을 표시하고 인스턴스 전체를 선택합니다.">'+swatch+title+'</span>':
  '<button class="layer" data-layer="'+name+'" title="'+name+' 작업 레이어로 지정">'+swatch+title+'</button>';
 return '<div class="layer-row">'+layer+control('hidden','표시')+control('unselectable','선택 허용')+'</div>'
}).join('');
function layerPanel(){
 $('layers').hidden=!isLayout()||s.tool==='mark';
 if(!isLayout())return;
 for(const btn of layerRows.querySelectorAll('[data-layer]')){
  const active=(s.tool==='via'?s.via.type:s.layer)===btn.dataset.layer;
  btn.classList.toggle('on',active);
  btn.setAttribute('aria-pressed',String(active))
 }
 for(const box of $('layerTable').querySelectorAll('[data-filter]')){
  const {filter,mask}=box.dataset,off=filters[filter];
  box.checked=mask?!off.has(mask):!off.size;
  box.indeterminate=!mask&&off.size>0&&off.size<filters.names.length;
  if(mask&&filter==='hidden')box.closest('.layer-row').classList.toggle('is-hidden',!box.checked)
 }
}
function applyFilters(){
 s.drag=s.preview=null;
 const n=s.selection.length;
 s.sel=s.selection;
 if(n!==s.selection.length){inspector();$('inspector').scrollTop=0}
 layerPanel();toolbar();draw()
}
$('layerTable').addEventListener('change',e=>{
 const {filter,mask}=e.target.dataset;
 if(!filter)return;
 filters.setEnabled(filter,mask,e.target.checked);
 applyFilters()
});
$('isolateLayer').onclick=()=>{
 if(s.tool==='via'){
  filters.isolate(s.via.type);
  for(const v of viaDraft(s.via,0,0))for(const layer of viaMasks(v))filters.setEnabled('hidden',layer,true)
 }else filters.isolate(s.layer);
 applyFilters()
};
$('resetLayers').onclick=()=>{filters.reset();applyFilters()};
$('foldLayers').onclick=()=>{
 const el=$('foldLayers'),table=$('layerTable');
 table.hidden=!table.hidden;
 el.setAttribute('aria-expanded',String(!table.hidden));
 el.setAttribute('aria-label',table.hidden?'레이어 펼치기':'레이어 접기');
};
function allowDrawing(name){
 if(filters.visible(name))return true;
 toast((name===frameLayer?'인스턴스 경계':name)+'의 표시 체크박스를 먼저 켜세요.');
 return false
}
function toolbar(){
 $('mainPane').classList.toggle('wave-pane',s.view==='wave');
 if(s.view!=='wave')$('waveControls').hidden=$('waveNav').hidden=$('sample').hidden=true;
 $('generateAll').hidden=!['sch','layout'].includes(s.view);
 document.querySelectorAll('nav [data-view]').forEach(b=>b.classList.toggle('on',(s.probing?'probe':s.view)===b.dataset.view));
 $('board').classList.toggle('split',s.probing);
 $('schematicPane').hidden=$('layoutTitle').hidden=!s.probing;
 if(!s.probing)$('peer').replaceChildren();
 const layout=s.view==='layout',wave=s.view==='wave',report=s.view==='report';
 $('routingOptions').hidden=$('routeNotices').hidden=!layout;
 $('report').hidden=!report;$('zoom').hidden=report;$('canvas').style.cursor=s.tool==='select'&&!wave?'default':s.tool==='pan'?'grab':'crosshair';
 $('pos').textContent='';$('hint').textContent=report?'결과 파일을 선택해 원본 로그와 넷리스트 확인':wave?hints.wave:hints[s.tool]||'캔버스를 클릭해 소자 추가';
 let t='';
 if(report){
  if(!dirty()&&s.files.length){
   const files=s.files.filter(f=>!/\.(raw|gds|zip)$/.test(f));
   if(!files.includes(s.log))s.log=files[0];
   t='<select id="logfile">'+options(files,s.log)+'</select><a style="color:#b7e7ff" href="/download/'+s.name+'/'+s.log+'">다운로드 ↓</a>'
  }
  loadReport()
 }else if(s.view==='symbol'){
  t='<b>'+s.name+'.sym</b><div class="space"></div>'+
   (dirty()?'<b>저장 후 내보내기</b>':'<a style="color:#b7e7ff" href="/symbol/'+s.name+'.sym" download>심볼 다운로드 ↓</a>')+
   '<button data-view="sch">회로도 ↗</button>';
  $('hint').textContent='오른쪽에서 모양과 핀 위치 편집 · 위쪽 저장 버튼으로 적용'
 }else if(inTiming()){
  t=timingTools(inTiming(),s.timingView);
  $('hint').textContent=hints.wave
 }else if(wave){
  const {post,sweep,timing}=results(),timed=s.cell.test.bench&&s.cell.test.bench!=='dc';
  if(timed){
   s.mode='tran';
   t=btn('tran','과도 해석',true)+'<b>'+benches[s.cell.test.bench]+' · 21.5 ns</b>'
  }else t=btn('tran','과도 해석',s.mode==='tran')+btn('dc','DC 스윕',s.mode==='dc');
  const pulse=timed?'':'<b style="color:#57d9c0">━ '+esc(signalName('pulse'))+'</b>';
  const name=esc(signalName('probe'));
  if(inSweep()){
   t+=cornerLegend(sweep,s.sweepView)+'<div class="space"></div>'+pulse;
   if(!timed)t+='<b>'+name+' · 조건별</b>';
   if(s.mode==='tran'&&new Set(cornerTracks(sweep,s.sweepView).map(t=>t.vdd)).size>1)t+='<b class="pvt-relative">% VDD</b>';
   $('hint').textContent=hints.wave
  }else{
   if(sweep?.keys)t+='<button data-sweep="show">PVT 비교 ↗</button>';
   if(timing?.pre)t+='<button data-timing="show">Setup / Hold ↗</button>';
   if(results().timingGrid?.keys)t+='<button data-timing="grid">PVT 타이밍 ↗</button>';
   if(post?.tran){
    t+='<span class="separator"></span><div id="waveSource" role="group" aria-label="파형 비교">'+
     [['pre','Pre-sim'],['both','겹쳐 보기'],['post','Post-sim']].map(([key,label])=>
      '<button data-source-view="'+key+'" aria-pressed="'+(s.waveSource===key)+'">'+label+'</button>').join('')+'</div>'
   }
   t+='<div class="space"></div>'+pulse;
   if(!post?.tran||s.waveSource!=='post')t+='<b style="color:#ffbd68">━ '+name+' · Pre-sim</b>';
   if(post?.tran&&s.waveSource!=='pre')t+='<b style="color:#ff8fcb">'+(s.waveSource==='both'?'┅':'━')+' '+name+' · Post-sim</b>'
  }
  t+='<button data-zoom="fit">전체 구간</button>'
 }else{
  const list=layout?{select:'선택',pan:'이동',ruler:'Ruler K',path:'Path P',via:'Via O',instance:'인스턴스 I',rect:'사각형',label:'포트'}:{select:'선택',pan:'이동',instance:'인스턴스 I',wire:'배선 W',pmos:'PMOS',nmos:'NMOS',pin:'핀'};
  for(const [k,v] of Object.entries(list)){
   t+=btn(k,v,s.tool===k);
   if(k==='select')t+=btn('mark','Mark Net M',s.tool==='mark')
  }
  t+='<span class="separator"></span>'+btn('copy','복사 C',['copy','paste'].includes(s.tool))+btn('stretch','늘이기 S',s.tool==='stretch');
  if(s.clip?.view===s.view)t+=btn('paste','붙여넣기',s.tool==='paste');
  if(layout){
   t+='<div class="space"></div>';
   if(s.cell.placements?.length){
    t+='<select aria-label="계층 표시" id="levels">'+[[16,'전체 계층'],[1,'한 단계'],[0,'경계만']].map(([i,name])=>'<option value="'+i+'" '+(i===s.levels?'selected':'')+'>'+name+'</option>').join('')+'</select>';
    if(s.tool==='select')$('hint').textContent='P 배선 · O Via · I 배치 · Q MOS 속성 · R 회전 · 더블클릭 하위 셀 · Shift+E 상위 셀'
   }
   const layer=s.tool==='via'?s.via.type:s.layer;
   t+='<i class="sw" style="background:'+colors[layer]+'"></i><b>'+layer+(filters.visible(layer)?'':' · 숨김')+'</b>'
  }
 }
 $('tools').innerHTML=t
}
async function loadReport(){
 const id=++reportId,pre=$('report').firstElementChild;pre.textContent='';
 if(dirty()||!s.log){pre.textContent='실행 결과가 없습니다. 전체 실행을 눌러 주세요.';return}
 try{
  const r=await fetch('/view/'+s.name+'/'+s.log);if(!r.ok)throw Error('파일을 찾을 수 없습니다.');
  const txt=await r.text();if(id===reportId){pre.textContent=txt;$('report').scrollTop=0}
 }catch(e){pre.textContent=e.message}
}
const block=(title,body)=>'<section class="block"><h3>'+title+'</h3>'+body+'</section>';
const info=(k,v)=>'<div class="field">'+k+'<b>'+esc(v)+'</b></div>';
const note=v=>'<div class="detail">'+esc(v)+'</div>';
const field=(title,id,val,min,max,step)=>'<label class="field">'+title+'<input type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+val+'" data-field="'+id+'"></label>';
function viaPanel(v,editing=false){
 const [left,bottom,right,top]=viaBounds({...v,x:0,y:0});
 const swatch=layer=>'<span title="'+layer+'"><i class="sw" style="background:'+colors[layer]+'"></i>'+
   ({psubdiff:'P+',nsubdiff:'N+'}[layer]||layer)+'</span>';
 const count=(k,label)=>'<label>'+label+'<input type="number" data-via="'+k+'" min="1" max="'+maxSide+
   '" step="1" required value="'+v[k]+'"></label>';
 const names={metal1:'M1',metal2:'M2',metal3:'M3',metal4:'M4',metal5:'M5',locali:'LI',poly:'Poly'};
 const special={gate:'게이트 · Poly → M1',psubdiffcont:'NMOS 바디 · P+ → M1',nsubdiffcont:'PMOS 바디 · N+ → M1'};
 const choice=v.gateStack?'gate':v.type;
 const option=type=>'<option value="'+type+'" '+(type===choice?'selected':'')+'>'+
  (special[type]||type+' · '+viaLayers(type).map(l=>names[l]).join(' ↔ '))+'</option>';
 const types=viaTypes.slice().reverse().map(option).join('')+'<optgroup label="MOS 컨택">'+
  (editing?'':option('gate'))+tapTypes.map(option).join('')+'</optgroup>';
 const stacked=editing?contactTypes.filter(type=>s.cell.vias.some(a=>a.x===v.x&&a.y===v.y&&a.type===type)):[];
 const tap=tapTypes.includes(v.type),layers=v.gateStack?['poly','locali','metal1']:viaLayers(v.type);
 if(tap)layers.unshift(viaMasks(v)[0]);
 const help=tap?(v.type==='psubdiffcont'?'N-well 바깥 P형 기판':'PMOS의 N-well 안')+
  '에 놓으세요. 점선은 탭 추천 위치입니다. Alt로 스냅을 끕니다.':
  v.gateStack?'G 폴리 위를 클릭하면 polycont와 viali가 함께 생깁니다. 여러 게이트는 직접 연결하세요.':
  '양쪽 레이어의 패드도 함께 배치합니다. 배선과 포트에 자동으로 붙습니다.';
 return '<select id="viaType" data-via="type" aria-label="Via 종류">'+types+'</select>'+
  '<div class="via-stack">'+layers.map(swatch).join('<b>↔</b>')+'</div>'+
  (stacked.length>1?note(stacked.join(' · ')+'\nAlt+클릭으로 겹친 도형을 차례로 선택하세요.'):'')+
  '<div class="via-grid">'+count('rows','행')+count('cols','열')+'</div>'+
  info('외곽 크기',((right-left)/100).toFixed(2)+' × '+((top-bottom)/100).toFixed(2)+' µm')+
  (editing?field('중심 X (µm)','x',v.x/100,-200,200,.01)+field('중심 Y (µm)','y',v.y/100,-200,200,.01):
   note(help))
}
function viaEditable(via){return viaDraft(via,0,0).every(v=>viaMasks(v).every(allowDrawing))}
function editVia(key,value){
 const placing=s.tool==='via',i=s.sel?.i;
 const via={...(placing?s.via:s.cell.vias[i]),[key]:value};
 if(placing&&key==='type'){
  via.gateStack=value==='gate';
  if(via.gateStack)via.type='polycont'
 }
 if(!viaEditable(via)){render();return}
 if(placing){
  s.via=via;s.preview=null;render()
 }else change(c=>{
  if(!newVias(c,[via],i).length)throw Error('이 위치에 같은 Via가 있습니다.');
  c.vias[i]=via
 })
}
function placeVia(x,y){
 if(!viaEditable(s.via))return;
 change(c=>{
  const additions=newVias(c,viaDraft(s.via,x,y));
  if(!additions.length)throw Error('이 위치에 같은 Via가 있습니다.');
  c.vias??=[];c.vias.push(...additions);s.preview=null
 },null)
}
function useVia(){
 if(s.tool==='path'&&s.route.started){
  const pair=viaLayers(defaultVia(s.layer));
  editPath('layer',pair.find(layer=>layer!==s.layer))
 }else if(s.tool!=='via')tool('via')
}
function pathPanel(path){
 const layer=path?.layer||s.layer,width=path?.width??s.widths[layer],points=path?.points||s.route.points;
 const fields='<label class="field">배선 레이어<select id="pathLayer">'+options(pathLayers,layer)+'</select></label>'+
  '<label class="field">배선 폭 (µm)<input id="pathWidth" type="number" value="'+(width/100).toFixed(2)+'" min="0.01" max="100" step="0.01" required aria-describedby="pathMinimum"></label>'+
  '<div id="pathMinimum" class="detail" data-narrow="'+(width<minWidths[layer])+'">최소 폭 '+(minWidths[layer]/100).toFixed(2)+' µm</div>';
 if(path)return fields+info('중심선 길이',(pathLength(points)/100).toFixed(2)+' µm')+info('선분',points.length-1+'개')+
  note('노란 핸들을 끌어 끝점이나 꺾이는 위치를 옮기세요.');
 return block('Path 배선',fields+
  '<div id="pathLength" class="route-state"></div>'+
  '<div class="pair route-actions"><button id="backPath" title="Backspace">한 점 취소</button><button id="finishPath" title="Enter">배선 완료</button></div>'+
  note('전환점을 클릭하고 PgUp/PgDn으로 한 층씩 이동하거나 원하는 레이어를 고르세요. 중간 Via가 모두 생깁니다.')+
  note('같은 레이어의 포트와 꼭짓점에 붙습니다. Shift는 한 축 고정, Alt는 그리드만 사용합니다.'))
}
function routeStatus(points,viaCount){
 const length=s.route.legs.reduce((n,p)=>n+pathLength(p.points),pathLength(points));
 $('pathLength').textContent=s.route.started?'중심선  '+(length/100).toFixed(2)+' µm'+(viaCount?' · Via '+viaCount:''):'시작점 선택';
 $('backPath').disabled=!s.route.started;
 $('finishPath').disabled=!s.route.ready
}
function backPath(){
 const prev=s.route.back();s.preview=null;
 if(prev){s.layer=prev.layer;s.widths[s.layer]=prev.width;render()}else draw()
}
function finishPath(){
 if(!allowDrawing(s.layer))return;
 let plan;
 try{plan=s.route.finish(s.cell,s.layer,s.widths[s.layer])}catch(e){toast(e.message);return}
 if(!plan.paths.every(p=>allowDrawing(p.layer))||!plan.vias.every(viaEditable))return;
 const selection=[];
 tool('select');
 change(c=>{
  for(const key of ['paths','vias'])for(const item of plan[key]){
   c[key]??=[];
   selection.push({key,i:c[key].push(item)-1})
  }
 },selection)
}
function editPath(key,value){
 if(key==='layer'&&!allowDrawing(value)){inspector();return}
 if(s.tool==='path'){
  if(key==='layer'){
   if(s.route.started&&!viaStack(s.layer,value,s.route.last).every(viaEditable)){render();return}
   const restored=s.route.switchLayer(s.layer,s.widths[s.layer],value);
   if(restored)s.widths[value]=restored.width;
   s.layer=value;s.preview=null;s.pathSnap=false;render()
  }
  else{
   s.widths[s.layer]=value;
   $('pathMinimum').dataset.narrow=value<minWidths[s.layer];
   draw()
  }
 }else if(s.sel?.key==='paths'){
  change(c=>{
   const p=c.paths[s.sel.i];
   p[key]=value;checkPath(p)
  })
 }
}
const selectionActions='<div class="pair selection-actions"><button data-tool="copy">복사 C</button><button class="danger" id="remove">선택 삭제</button></div>';
function properties(){
 const c=s.cell,z=s.sel;
 if(s.tool==='pin'||s.tool==='label'){
  const list=s.available.map(name=>'<option value="'+esc(name)+'"></option>').join('');
  return '<label class="field">새 핀 이름<input id="port" maxlength="64" list="available" value="'+esc(s.port)+'" autocomplete="off"></label><datalist id="available">'+list+'</datalist>'+
   (s.tool==='pin'?'<label class="field">역할'+pinRoleSelect('id="pinRole"',s.pinRole)+'</label>':info('레이어',s.layer))+
   note('이름 입력 후 캔버스를 클릭하세요. 영문자로 시작하고 숫자·밑줄을 사용할 수 있습니다.')+
   (s.available.length?'<p>미배치 핀</p><div class="choices">'+s.available.map(n=>'<button data-suggest="'+esc(n)+'">'+esc(n)+'</button>').join('')+'</div>':'')
 }
 const actions=selectionActions;
 const sizing=s.selection.some(x=>x.key==='rects')?
  '<label class="field">각 변 (µm)<input id="step" type="number" min="0.01" max="100" step="0.01" value="'+s.step+'"></label>'+
  '<div class="pair"><button id="shrink">− Shrink</button><button id="grow">＋ Grow</button></div>':'';
 if(s.selection.length>1)return info('선택',s.selection.length+'개')+sizing+actions;
 if(!z)return s.view==='layout'?info('직접 그린 도형',c.rects.length+'개')+(c.paths?.length?info('Path',c.paths.length+'개'):'')+(c.vias?.length?info('Via',c.vias.length+'개'):'')+info('포트',c.labels.length+'개')+note('I로 소자나 하위 셀을 배치하고 P로 배선하세요. O로 Via를 놓습니다.'):
  info('소자',mosCount(c,s.symbols)+' MOS')+info('핀',c.pins.length)+(c.instances?.length?info('인스턴스',c.instances.length+'개'):note('I로 하위 셀을 배치하거나 소자를 선택해 W, L, 핑거 수를 조정하세요.'));
 const a=c[z.key][z.i],d=z.key==='devices',l=z.key==='rects'||z.key==='labels';
 if(z.key==='paths')return pathPanel(a)+actions;
 if(z.key==='vias')return viaPanel(a,true)+actions;
 if(z.key==='placements')return placementProps(a,z.i,actions);
 if(z.key==='instances'){
  const g=nets(c,s.symbols);
  return info('참조 셀',a.cell)+'<label class="field">이름<input id="instanceName" maxlength="32" value="'+a.name+'"></label>'+
   (basicMOS(a.cell)?schematicMOS(a):'<button class="full" data-down="'+z.i+'">하위 회로 열기 ↘</button>')+
   '<button class="full" id="flip">좌우 반전 '+(a.flip?'✓':'')+'</button>'+
   instancePins(a,s.symbols).map(p=>info(p.name,g.name(p.x,p.y,a.name+'.'+p.name))).join('')+actions
 }
 const title=d?'M'+(z.i+1)+' · '+a.kind.toUpperCase():z.key==='wires'?'WIRE':a[0];
 let html=info('선택됨',title);
 if(z.key==='pins'||z.key==='labels'){
  html+='<label class="field">핀 이름<input id="rename" maxlength="64" value="'+esc(a[0])+'" autocomplete="off"></label>';
  if(z.key==='pins')html+='<label class="field">역할'+pinRoleSelect('data-role="'+z.i+'"',roleOf(a,c))+'</label>';
  html+=note('Enter 또는 포커스 이동으로 적용합니다. 반대 뷰의 같은 이름도 바뀝니다.')
 }
 if(z.key==='wires')html+=note('끝점의 노란 핸들을 드래그해 길이를 조절하세요.');
 if(z.key==='rects')html+=info('가로 × 세로',((a[3]-a[1])/100).toFixed(2)+' × '+((a[4]-a[2])/100).toFixed(2)+' µm')+sizing;
 if(d)html+=schematicMOS(a);
 if(l){
  const rect=z.key==='rects';
  for(const [j,key] of (rect?['X₁','Y₁','X₂','Y₂']:['X','Y']).entries()){
   const idx=rect?j+1:j+2;html+=field(key+' (µm)',idx,a[idx]/100,-200,200,.01)
  }
 }
 return html+actions
}
function comparisonPanel(r){
 const p=r.post.parasitics,signal=esc(r.post.signals.probe);
 const rows=timingRows(r.sim,r.post,s.cell.test.vdd);
 const ps=n=>Number.isFinite(n)?n.toFixed(2):'—';
 const delta=n=>n==null?'—':(n>0?'+':'')+ps(n);
 const timing=rows.length?'<div class="delay-head"><span>ps</span><span>Pre-sim</span><span>Post-sim</span><span>Δ</span></div>'+
  rows.map(({name,time,pre,post,delta:d},i)=>
   '<button class="delay-row" data-delay="'+i+'" title="두 출력의 50% VDD 교차점 확대" '+(d==null||time==null?'disabled':'')+'>'+
   '<span>'+name+'</span><span>'+ps(pre)+'</span><span>'+ps(post)+'</span><b>'+delta(d)+'</b></button>').join('')+
  note((r.sim.check?'CLK → Q · 첫 클록 제외':'입력 → 출력')+' · 50% VDD 기준 · 행 클릭으로 확대'):'';
 const caps='<details class="cap-summary"><summary>'+signal+' 기생 C <b>'+p.outputFf.toFixed(3)+' fF</b></summary>'+
  note('출력에 연결된 추출 커패시터의 합입니다. 외부 부하와 MOS 내부 모델 성분은 제외합니다.')+
  p.terms.map(([n,v])=>'<div><span>'+esc(n)+'</span><b>'+v.toFixed(4)+' fF</b></div>').join('')+'</details>';
 return block('Post-layout <small>기생 C</small>',timing+caps+
  '<div class="pex-links"><button data-log="post.spice">post.spice ↗</button><a href="/download/'+s.name+'/post.tran.raw">파형 RAW ↓</a></div>'+
  note('커패시터 '+p.count+'개 · 배선 저항 제외')+(r.drc?.count?note('DRC 오류 '+r.drc.count+'건을 확인하세요.'):''))
}
function checkedWave(check,other,postOnly){
 const isFF=check.bench==='dff';
 const passed=check.passed&&(!other||other.passed);
 const badge='<b class="badge '+(passed?'good':'bad')+'">'+(passed?'PASS':'FAIL')+'</b>';
 const values=check.edges.map((t,i)=>{
  const [a,b,c]=check.samples.slice(i*3,i*3+3);
  const good=[check,other].filter(Boolean).every(x=>x.stable[i]&&!x.unexpected.includes(i+1)&&
   x.samples.slice(i*3,i*3+3).every(p=>p.actual!=null&&p.actual===p.expected));
  const value=x=>x==null?'?':x;
  return '<button data-edge="'+t+'" class="edge-row '+(good?'':'miss')+'" title="이 구간 확대"><span>'+t.toFixed(3)+'</span><b>'+value(a.expected)+'</b><b>'+value(a.actual)+'</b><b>'+value(other?other.samples[i*3].actual:c.actual)+'</b></button>'
 }).join('');
 const timing=isFF&&!results().post?.tran?info('CLK → Q ↑',delay(check.risePs[0]))+info('CLK → Q ↓',delay(check.fallPs[0]))+note('첫 상승 에지는 제외 · 50% VDD 기준'):'';
 return block((other?'출력 비교':(postOnly?'Post-sim':'Pre-sim')+' 동작 검증')+' '+badge,
  '<div class="edge-row titles"><span>↑ ns</span><span>입력</span>'+(other?'<span>Pre-sim</span><span>Post-sim</span>':'<span>출력</span><span>유지</span>')+'</div>'+values+
  note(other?'행 클릭으로 확대 · 각 파형을 따로 선택하면 유지 값도 확인할 수 있습니다.':'행 클릭으로 확대 · 출력은 ↑ 후 0.9 ns 부근, 유지는 3 ns 후의 값입니다.')+timing)
}
const categories={nets:'넷',parts:'소자',opens:'미배선',missing:'미배치',shorts:'Short'};
let connectionChoices=[];
function mark(id,extend=false,fromList=false){
 const model=browserFor(s);
 s.lvsFocus=null;
 s.marks=toggleMarks(s.marks,id,extend);
 if(s.tool==='mark'){
  if(id&&!fromList){
   s.tab=model.items.get(id)?.kind?'parts':'nets';
   $('findConnection').value=''
  }
  connectionRows();
  if(!fromList&&id)$('connectionList').querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})
 }
 showMarks();draw()
}
function showMarks(){
 const bar=$('marks');
 bar.hidden=!s.marks.length||!['sch','layout'].includes(s.view);
 if(bar.hidden){bar.replaceChildren();return}
 const model=browserFor(s);
 bar.hidden=!s.marks.length;
 bar.innerHTML=s.marks.map((id,i)=>'<button data-unmark="'+i+'" title="강조 해제" style="--signal:'+markColors[i%markColors.length]+'">'+
  esc(model.items.get(id).name)+' <span>×</span></button>').join('')+
  (s.marks.length>1?'<button id="clearMarks">모두 지우기</button>':'')
}
$('marks').onclick=e=>{
 const b=e.target.closest('button');
 if(!b)return;
 if(b.id==='clearMarks')mark();else mark(s.marks[Number(b.dataset.unmark)],true,true)
};
function clearLvsFocus(){
 if(s.lvsFocus)s.marks=[];
 s.lvsFocus=null
}
function openLvs(){
 if(!results().lvs){toast('먼저 LVS를 실행하세요.');return}
 if(s.tool==='path'&&s.route.started){toast('Enter로 배선을 마치거나 Esc로 취소하세요.');return}
 s.lvsFocus=s.generation=null;s.marks=[];s.tab='lvs';
 $('findConnection').value='';$('connectionList').scrollTop=0;
 view('probe');
 // Let both panes receive their new size before centring the first location.
 const first=browserFor(s).debug?.issues[0];
 if(first)requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(s.tab==='lvs'&&s.tool==='mark'&&!s.lvsFocus&&s.browser?.debug?.issues[0]===first)selectLvs(first)
 }))
}
function selectLvs(issue){
 s.lvsFocus=issue;s.marks=issue.ids;
 connectionRows();showMarks();focusLvs(issue)
}
function lvsRows(m,lvs,q){
 const {issues,nets}=m.debug??=lvsDebug(s.cell,s.layouts,m,lvs);
 const file=['compare.out','netgen.log','magic.log'].find(f=>s.files.includes(f));
 $('lvsInfo').innerHTML='<div><strong>'+(lvs.match?'일치':lvs.error?'비교 중단':'불일치')+
  '</strong> · 회로도 ↔ 레이아웃'+(nets?' · 넷 '+nets.join(' ↔ '):'')+'</div>'+
  (file?'<button data-log="'+file+'">'+(file==='compare.out'?'비교 리포트 ↗':'실행 로그 ↗')+'</button>':'')+
  (issues.length?'<span>'+(lvs.match?'치수 참고 ':'확인 항목 ')+issues.length+'개</span>':'');
 const rows=[];
 for(const [i,item] of issues.entries()){
  const {type,title,sub}=item;
  if(q&&![type,title,sub].join(' ').toUpperCase().includes(q))continue;
  const selected=s.lvsFocus===item;
  rows.push('<button data-lvs-row="'+i+'" aria-current="'+selected+'" class="'+(selected?'marked':'')+
   '" title="'+esc(title+' · '+sub)+'"><strong>'+esc(title)+'</strong><small>'+esc(sub)+'</small><em class="error">'+type+'</em></button>')
 }
 const empty=lvs.match?'Netgen에서 핀, 연결, 소자 속성이 일치합니다.':lvs.error||(!lvs.debug?.length?
  '상세 결과가 없습니다. LVS를 다시 실행하거나 비교 리포트를 확인하세요.':lvs.detail);
 $('connectionList').innerHTML=rows.join('')||note(q?'검색 결과가 없습니다.':empty);
 const item=s.lvsFocus;
 const detail=$('connectionDetail');
 if(!item){
  detail.innerHTML=note(issues.length?'항목을 클릭하면 관련 넷이나 소자를 양쪽에서 강조합니다.':'설계를 수정한 뒤 LVS를 다시 실행하세요.');
  if(lvs.match)detail.innerHTML=note('넷과 소자 탭에서 양쪽 설계를 추적할 수 있습니다.');
  return
 }
 const hasLocation=item.ids.length||item.box;
 const location=hasLocation?(['Open','Short'].includes(item.type)?'편집기에서 찾은 연결 후보':''):'위치가 불분명합니다. 비교 리포트를 확인하세요.';
 detail.innerHTML='<b>'+item.type+' · '+esc(item.title)+'</b><div>'+esc(item.sub)+'</div>'+
  '<p>'+esc(item.hint)+'</p>'+(location?note(location):'')+(item.evidence?note(item.evidence):'');
 detail.scrollTop=0
}
function connectionRows(){
 const m=browserFor(s),q=$('findConnection').value.trim().toUpperCase(),lvs=results().lvs;
 if(s.tab==='lvs'&&!lvs)s.tab='nets';
 const tab=s.tab;
 generationResult();
 const active=s.marks.at(-1),current=m.items.get(active);
 const highlighted=new Set(m.shorts.flatMap(a=>[a.from.id,a.to.id]));
 const open=new Set(m.opens.map(a=>a.net.id));
 $('connectionTabs').innerHTML=Object.entries(categories).map(([key,title])=>
  '<button data-category="'+key+'" aria-pressed="'+(tab===key)+'" class="'+
  (m[key].length&&['opens','missing','shorts'].includes(key)?'pending':'')+'">'+title+' <b>'+m[key].length+'</b></button>').join('')+
  (lvs?'<button data-category="lvs" aria-pressed="'+(tab==='lvs')+'" class="'+(lvs.match?'':'pending')+'">LVS Debug <b>'+badge('lvs')[0]+'</b></button>':'');
 const list=$('connectionList');
 connectionChoices=[];
 $('lvsInfo').hidden=tab!=='lvs';
 if(tab==='lvs')return lvsRows(m,lvs,q);
 const rows=[];
 for(const item of m[tab]){
  let id=item.id,name=item.name,sub='',extra='',state='',box,other;
  if(tab==='nets'){
   extra=item.ends.map(e=>e.name).join(' ');
   sub=item.logical?(item.ends.length+item.pins.length)+'핀':'레이아웃';
   state=highlighted.has(id)?'Short':open.has(id)?'미배선':!item.shapes.length?'도형 없음':''
  }else if(tab==='opens'){
   id=item.net.id;name=item.net.name;sub=item.from.name+' ↔ '+item.to.name;
   const {from:a,to:b}=item;
   box=[Math.min(a.x,b.x),Math.min(a.y,b.y),Math.max(a.x,b.x),Math.max(a.y,b.y)]
  }else if(tab==='shorts'){
   id=item.from.id;other=item.to.id;name=item.from.name+' ↔ '+item.to.name;
   sub=item.layer+' · '+item.box.slice(0,2).map(n=>(n/100).toFixed(2)).join(', ')+' µm';
   box=item.box;state='Short'
  }else{
   sub=item.kind+(item.link&&item.name!==item.link?' · '+item.link:'');
   state=item.reason||(item.estimated?'도형 추정':'')
  }
  if(q&&![name,sub,extra,state].join(' ').toUpperCase().includes(q))continue;
  const index=connectionChoices.push({id,other,box})-1;
  const i=s.marks.indexOf(id),selected=i!==-1;
  rows.push('<button data-row="'+index+'" aria-current="'+(active===id)+'" class="'+(selected?'marked':'')+
   '" style="--signal:'+(selected?markColors[i%markColors.length]:'#c6d1e0')+'"><strong>'+esc(name)+'</strong><small>'+esc(sub)+'</small>'+
   (state?'<em class="'+(state==='Short'?'error':'')+'">'+esc(state)+'</em>':'')+'</button>')
 }
 list.innerHTML=rows.join('')||note(q?'검색 결과가 없습니다.':categories[tab]+' 항목이 없습니다.');
 const detail=$('connectionDetail');
 if(!current){
  detail.innerHTML=note('배선이나 소자를 클릭해 추적하세요. Shift를 누르면 여러 항목을 함께 표시합니다.');
  return
 }
 let info='';
 if(current.kind){
  info=esc(current.kind)+(current.link?' · '+esc(current.link):'')+
   (current.estimated?' · 도형과 W/L로 추정한 위치입니다. LVS로 확인하세요.':current.reason?' · '+current.reason:'');
  if(current.reason==='미배치'&&canUse(s.layouts,s.name,current.kind)&&
    (current.key!=='devices'||validParams(mosParams(s.cell.devices[current.i])))){
   info+='<button class="full" id="placeLinked">레이아웃에 배치 →</button>'
  }
 }else{
  const ends=[...current.pins.map(i=>s.cell.pins[i][0]),...current.ends.map(p=>p.name)];
  info=esc(ends.join(' · ')||'회로도에 대응하는 단자 없음');
  if(!current.shapes.length)info+=note('대응하는 레이아웃 도형이 없습니다.');
  else if(!current.shapes.some(o=>o.depth<=s.levels&&filters.visible(o.rect[0])))info+=note('레이어 또는 계층 보기에 가려져 있습니다.');
  if(m.missing.some(a=>a.kind==='포트'&&a.id===current.id))info+=note('레이아웃 포트 미배치')
 }
 detail.innerHTML='<b>'+esc(current.name)+'</b><div>'+info+'</div>'
}
$('findConnection').oninput=connectionRows;
$('connectionTabs').onclick=e=>{
 const tab=e.target.closest('button')?.dataset.category;if(!tab)return;
 if(tab==='lvs')return openLvs();
 clearLvsFocus();
 s.tab=tab;$('findConnection').value='';$('connectionList').scrollTop=0;connectionRows();showMarks();draw()
};
$('connectionList').onclick=e=>{
 const i=e.target.closest('button')?.dataset.lvsRow;
 if(i!==undefined)return selectLvs(browserFor(s).debug.issues[Number(i)]);
 const index=e.target.closest('button')?.dataset.row;
 if(index===undefined)return;
 const {id,other,box}=connectionChoices[index];
 if(other){s.marks=[other,id];connectionRows();showMarks();draw()}
 else mark(id,e.shiftKey,true);
 if(box&&isLayout())focusBox(box)
};
$('connectionDetail').onclick=e=>{
 if(e.target.id!=='placeLinked')return;
 const item=browserFor(s).items.get(s.marks.at(-1)),direct=item.key==='devices';
 if(!isLayout())view('layout');
 tool('instance');
 setMaster(item.kind,direct?directName(item.i):item.name,direct?item.i:null);
 render()
};
function inspector(){
 const browsing=s.tool==='mark';
 $('connections').hidden=!browsing;$('inspector').hidden=browsing;
 if(browsing){$('inspector').replaceChildren();connectionRows();return}
 let h='',c=s.cell,r=results(),t=c.test;
 if(inTiming()){
  $('inspector').innerHTML=timingPanel(inTiming(),s.timingView,s.name,t);
  return
 }
 if(inSweep()){
  $('inspector').innerHTML=sweepPanel(r.sweep);
  return
 }
 if(s.view==='symbol')h+=symbolPanel();
 if(s.view==='sch')h+=s.tool==='instance'?instancePanel():block('회로 속성',properties())+(!s.selection.length?childrenPanel():'');
 if(['sch','wave'].includes(s.view)&&s.tool!=='instance'){
  if(t.bench&&t.bench!=='dc'&&!s.selection.length)h+=block(benches[t.bench]+' · '+mosCount(c,s.symbols)+' MOS',note(description[t.bench]));
  if(s.view==='wave'){
   const {main,other,postOnly}=traces(r,s.waveSource);
   if(r.post?.tran)h+=comparisonPanel(r);
   else if(r.post?.error||r.post?.skipped)h+=block('Post-layout',note(r.post.error||r.post.skipped));
   if(main?.check)h+=checkedWave(main.check,other?.check,postOnly);
   else if(!r.post?.tran&&(!t.bench||t.bench==='dc'))h+=block('지연 측정',info('tPHL',delay(main?.tphl))+info('tPLH',delay(main?.tplh))+note('입력과 출력의 50% VDD 교차 기준'));
  }
  const pinConfig=c.pins.map((p,i)=>'<label class="field">'+esc(p[0])+pinRoleSelect('data-role="'+i+'"',roleOf(p,c))+'</label>').join('');
  const benchSelect='<label class="field">해석<select id="bench">'+Object.entries(benches).map(([key,name])=>'<option value="'+key+'" '+((t.bench||'dc')===key?'selected':'')+'>'+name+'</option>').join('')+'</select></label>';
  h+=block('테스트벤치',benchSelect+'<label class="field">공정 코너<select id="corner">'+options(['tt','ss','ff','sf','fs'],t.corner)+'</select></label>'+
   field('VDD (V)','vdd',t.vdd,1.2,1.98,.01)+field('부하 (fF)','load',t.load,.1,1000,.1)+field('입력 전이 (ps)','rise',t.rise,5,500,1)+pinConfig+note('펄스 입력과 측정 출력은 각각 1개입니다.')+note('27 °C · 4 ns 주기 · '+(t.bench&&t.bench!=='dc'?'21.5':'9')+' ns 해석')+
   '<button class="full" data-run="sim">▶ 시뮬레이션</button>');
 }
 if(s.view==='layout'){
  if(s.tool==='ruler')h+=rulerPanel();
  if(s.tool==='path')h+=pathPanel();
  if(s.tool==='via')h+=block('Via 배치',viaPanel(s.via));
  if(s.tool==='instance')h+=layoutPalette();
  else if(!['ruler','path','via'].includes(s.tool))h+=block(s.sel?.key==='paths'?'Path 속성':s.sel?.key==='vias'?'Via 속성':s.sel?.key==='placements'?'인스턴스 속성':'레이아웃 속성',properties())+
   (!s.selection.length&&s.tool==='select'?layoutChildren():'');
  if(r.drc?.count&&s.tool!=='instance')h+=block('DRC · '+r.drc.count+'건',r.drc.issues.map((i,j)=>'<button class="issue" data-issue="'+j+'">'+esc(i.reason)+'</button>').join('')||note('magic.log 확인'));
 }
 if(s.view==='report'){
  h+=block('검증 결과',Object.keys(titles).map(k=>info(titles[k],badge(k)[0])+note(r[k]?.error||r[k]?.skipped||r[k]?.detail||'')).join(''));
  if(r.post?.tran)h+=comparisonPanel(r);
  if(r.net?.error)h+=block('Xschem',note(r.net.error));
  h+=block('내보내기',s.files.filter(f=>!dirty()&&/\.(sch|mag|gds|raw|spice|sym|lib|zip)$/.test(f)).map(f=>'<p><a href="/download/'+s.name+'/'+f+'">'+f+' ↓</a></p>').join('')||note('먼저 설계를 실행하세요.'))
 }
 if(r.lvs)h+=block('LVS <span class="badge '+badge('lvs')[1]+'">'+badge('lvs')[0]+'</span>',
  (s.view==='report'?'':note(r.lvs.error||r.lvs.detail))+'<button class="full" data-result="lvs">LVS Debug ↗</button>'+
  (s.view!=='report'&&s.files.includes('compare.out')?'<button class="full" data-log="compare.out">비교 리포트</button>':''));
 $('inspector').innerHTML=h
}
const delay=v=>v==null?'—':v+' ps';
function summary(){
 const r=results();
 if(inTiming()){
  $('summary').innerHTML=timingSummary(inTiming(),s.timingView);
  return
 }
 if(inSweep()){
  $('summary').innerHTML=cornerSummary(r.sweep,s.sweepView,cornerMetrics(r.sweep,s.sweepView,s.cell.test.vdd));
  return
 }
 $('summary').innerHTML=Object.keys(titles).map(k=>{
  const [v,cls]=badge(k);
  const seq=r[k]?.check;
  const text=seq?(seq.passed?'PASS · 5주기':'FAIL'):r[k]?.tran?delay(r[k].tphl)+' / '+delay(r[k].tplh):k==='drc'&&r.drc?.count===0?'0 errors':k==='lvs'&&r.lvs?.match?'Match':v;
  const timed=s.cell.test.bench&&s.cell.test.bench!=='dc';
  const title={sim:timed?'Pre-sim · 동작 검증':'Pre-sim · tPHL / tPLH',drc:'DRC · Magic',lvs:'LVS · Netgen',post:timed?'Post-sim':'Post-sim · tPHL / tPLH'}[k];
  return '<button data-result="'+k+'"><span>'+title+' ↗</span><b class="'+(cls==='bad'?'fail':(seq||!r[k]?.tran)&&cls?'pass':'')+'">'+text+'</b></button>'
 }).join('')
}
function render(){
 if(!s.cell)return;
 const hash='#'+s.name+(s.probing?'/probe':inTiming()?(s.timingView.gridKey?'/timinggrid':'/timing'):inSweep()?'/corners':['symbol','wave','layout'].includes(s.view)?'/'+s.view:'');
 if(location.hash!==hash)history.replaceState(null,'',hash);
 updateSymbol();library();toolbar();inspector();layerPanel();summary();showMarks();draw()
}
document.addEventListener('click',async e=>{
 const el=e.target.closest('button');if(!el||s.busy)return;
 const d=el.dataset;
 if(d.timing==='config'){configureTiming();return}
 if(el.id==='charTable'){configureTable();return}
 if(d.timing==='show'){showTiming();return}
 if(d.timing==='grid'){showTimingGrid();return}
 if(inTiming()&&(d.timing||d.tcase||d.tside||d.tpoint!==undefined)){selectTiming(d);return}
 if(d.sweep==='config'){configureSweep();return}
 if(d.sweep==='show'){showSweep();return}
 if(d.sweep==='single'){s.sweepView=null;s.mode='tran';waveReset();view('wave');return}
 if(inSweep()&&(d.side||d.track||d.spread!==undefined||d.axis||d.sweep||d.pvtSort||d.pvtFocus||d.pvtPick||d.extrema!==undefined)){
  updateSweep(d);return
 }
 if(el.id==='showMOS'){await mosPending;if(el.isConnected)showMOS();return}
 if(d.contact){
  await mosPending;if(!el.isConnected||s.busy||$('mosError')?.textContent)return;
  const via={type:d.contact==='gate'?'polycont':d.contact,gateStack:d.contact==='gate',rows:1,cols:1};
  if(!viaEditable(via))return;
  tool('via');s.via=via;render();$('canvas').focus();return
 }
 if(d.view==='probe'&&s.probing){tool('mark');return}
 if(d.view)view(d.view);
 if(d.editor)view(d.editor);
 if(el.id==='clearRulers')eraseRuler();
 if(d.erase!==undefined)eraseRuler(Number(d.erase));
 if(d.distance!==undefined){
  const [[x,y],[u,v]]=s.rulers[Number(d.distance)];
  s.start=s.preview=null;
  focusBox([Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)])
 }
 if(d.down!==undefined)descend(Number(d.down));
 if(d.up!==undefined)ascend(Number(d.up));
 if(d.master){setMaster(d.master,d.source||'',d.dev===undefined?null:Number(d.dev));render();$('inspector').scrollTop=0}
 if(d.focuspin!==undefined&&s.sel?.key==='placements'){
  const [,,x,y]=portsOf(s.cell.placements[s.sel.i],s.layouts)[Number(d.focuspin)];
  focusBox([x-140,y-140,x+140,y+140])
 }
 if(d.order!==undefined)editSymbol(o=>{
  const i=Number(d.order),j=i+Number(d.dir);
  [o.pins[i],o.pins[j]]=[o.pins[j],o.pins[i]]
 });
 if(el.id==='makeSymbol')change(c=>c.symbol=c.symbol?{kind:currentSymbol().kind}:spec());
 if(el.id==='flip'){
  if(s.tool==='instance'){s.flip=!s.flip;render()}
  else if(s.sel?.key==='instances')change(c=>{const a=c.instances[s.sel.i];a.flip=!a.flip})
 }
 if(d.cell)openCell(d.cell,s.probing?'probe':isLayout()?'layout':'sch');
 if(d.run)run(d.run);
 if(d.tool){
  if(d.tool==='copy')copy(true);
  else if(d.tool==='paste')startPaste();
  else if(d.tool==='via')useVia();
  else if(d.tool==='path'&&s.tool==='path')return;
  else if(['tran','dc'].includes(d.tool)){s.mode=d.tool;waveReset();render()}else tool(d.tool)
 }
 if(el.id==='finishPath')finishPath();
 if(el.id==='backPath')backPath();
 if(d.layer){
  if(!allowDrawing(d.layer))return;
  if(s.tool==='path'){
   if(pathLayers.includes(d.layer))editPath('layer',d.layer);
   else toast('Path에는 metal1~metal5, locali, poly를 사용하세요. Esc로 종료합니다.')
  }else if(s.tool==='via'&&contactTypes.includes(d.layer)){
   editVia('type',d.layer)
  }else{s.layer=d.layer;if(s.tool==='label')render();else tool('rect')}
 }
 if(d.suggest){s.port=d.suggest;s.pinRole=defaultRole(s.cell,s.port);render()}
 if(d.edge)focusEdge(Number(d.edge));
 if(d.sourceView){s.waveSource=d.sourceView;render()}
 if(d.delay!==undefined){
  const r=results(),row=timingRows(r.sim,r.post,s.cell.test.vdd)[Number(d.delay)];
  s.sweepView=null;s.timingView=null;s.mode='tran';s.waveSource='both';waveReset();
  if(s.view!=='wave')view('wave');else render();
  focusDelay(row)
 }
 if(d.issue)focusBox(results().drc.issues[d.issue].box);
 if(d.log)showReport(d.log);
 if(d.result==='sim'||d.result==='post'){
  if(d.result==='post'&&results().post?.skipped&&!results().lvs?.match)openLvs();
  else{
   if(s.sweepView||s.timingView){s.sweepView=null;s.timingView=null;s.mode='tran';waveReset()}
   s.waveSource=d.result==='post'?'both':'pre';view('wave');
   if(d.result==='post'&&!results().post)toast('실행 및 검증에서 Post-layout을 누르세요.')
  }
 }
 if(d.result==='drc')view('layout');if(d.result==='lvs')openLvs();
 if(d.zoom)d.zoom==='fit'?fit():zoom(d.zoom==='in'?1.3:1/1.3);
 const fn={shrink:()=>grow(-1),grow:()=>grow(1),help:()=>$('modal').showModal(),new:()=>startCell('new'),clone:()=>startCell('clone'),
  renameCell:()=>startCell('rename'),deleteCell:()=>startCell('delete'),trashCell:()=>startCell('restore'),run:()=>run('all'),save:()=>wait(save),undo:()=>undo(),redo:()=>undo(true),remove};
 if(el.id&&Object.hasOwn(fn,el.id))fn[el.id]()
});
document.addEventListener('focusout',e=>{
 if(e.target.dataset.mos)e.target.editing=false
});
document.addEventListener('input',e=>{
 if(e.target.dataset.mos&&!s.busy)mosPending=editMOS(e.target);
 if(s.tool==='path'&&e.target.id==='pathWidth'&&e.target.validity.valid){
  editPath('width',Math.round(e.target.valueAsNumber*100))
 }
 if(e.target.id==='port'){
  s.port=e.target.value;
  if($('pinRole')&&!s.roleChosen){
   s.pinRole=defaultRole(s.cell,s.port.trim());$('pinRole').value=s.pinRole
  }
 }
});
document.addEventListener('change',e=>{
 const el=e.target,k=el.dataset.field;
 if(el.id==='timingTrial'&&inTiming()){selectTiming({tpoint:el.value});return}
 if(el.dataset.fixed&&inSweep()){updateSweep(el.dataset,el.value);return}
 if(el.dataset.via){
  if(!el.validity.valid){toast('Via 행과 열은 1~'+maxSide+' 사이의 정수입니다.');render();return}
  editVia(el.dataset.via,el.dataset.via==='type'?el.value:el.valueAsNumber)
 }
 if(el.id==='pathLayer')editPath('layer',el.value);
 if(el.id==='pathWidth'){
  if(el.validity.valid&&Number.isFinite(el.valueAsNumber))editPath('width',Math.round(el.valueAsNumber*100));
  else{toast('배선 폭은 0.01~100 µm에서 0.01 µm 단위로 지정하세요.');inspector();draw()}
 }
 if(el.id==='levels'){s.levels=Number(el.value);draw()}
 if(el.id==='orient')rotatePlacement(el.value);
 if(el.id==='shape')editSymbol(o=>o.kind=el.value);
 if(el.dataset.side!==undefined)editSymbol(o=>o.pins[Number(el.dataset.side)][1]=el.value);
 if(el.id==='instanceName'&&s.sel?.key===uses()){
  const i=s.sel.i,name=el.value.trim(),key=uses();
  if(!/^X[A-Za-z0-9_]{1,31}$/.test(name)||/^XM\d+$/i.test(name)||instanceName(s.cell,name,i,key)!==name){
   toast('중복되지 않는 X로 시작하는 이름을 입력하세요. XM + 숫자는 MOS 전용입니다.');render()
  }else change(c=>{
   const item=c[key][i];
   const peer=basicMOS(item.cell)&&partner(c,item,key);
   if(peer){
    const other=key==='placements'?'instances':'placements';
    if(instanceName(c,name,c[other].indexOf(peer),other)!==name)throw Error('반대 뷰에서 이미 쓰는 인스턴스 이름입니다.');
    peer.name=name
   }
   if(key==='placements'){
    for(const d of c.devices)if(d.layoutName===item.name)d.layoutName=name
   }
   item.name=name
  })
 }
 if(el.id==='pinRole'){s.pinRole=el.value;s.roleChosen=true}
 if(el.id==='step'){
  if(el.validity.valid&&Number.isFinite(el.valueAsNumber))s.step=el.valueAsNumber;
  else{el.value=s.step;toast('0.01 µm 단위의 양수를 입력하세요.')}
 }
 if(el.dataset.role!==undefined)change(c=>assignRole(c,Number(el.dataset.role),el.value));
 if(el.id==='rename'&&s.sel){
  const {key,i}=s.sel;
  const name=el.value.trim();
  if(s.cell[key][i][0]!==name)change(c=>rename(c,key,i,name))
 }
 if(el.id==='bench'){s.mode='tran';change(c=>c.test.bench=el.value)}
 if(el.id==='corner')change(c=>c.test.corner=el.value);
 if(el.id==='port')s.port=el.value;
 if(el.id==='logfile')showReport(el.value);
 if(k){
  const v=el.valueAsNumber;
  if(!el.validity.valid||!Number.isFinite(v)){toast('입력 범위와 단위를 확인하세요.');render();return}
  if(Object.hasOwn(s.cell.test,k))change(c=>c.test[k]=v);
  else if(s.sel){
   const {key,i}=s.sel;
   if(key==='placements')change(c=>c.placements[i][k]=Math.round(v*100));
   else if(key==='vias')editVia(k,Math.round(v*100));
   else{
    const copy=[...s.cell[key][i]];copy[k]=Math.round(v*100);
    if(key==='rects'&&(copy[1]>=copy[3]||copy[2]>=copy[4])){toast('끝 좌표가 시작 좌표보다 커야 합니다.');render();return}
    change(c=>c[key][i]=copy)
   }
  }
 }
});
document.addEventListener('keydown',e=>{
 if(cellDialog.open||sweepDialog.open||pvtDialog.open||timingDialog.open||gridDialog.open||arcDialog.open||arcResults.open||$('releaseNotes').open){
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyS')e.preventDefault();
  return
 }
 if(s.busy||!s.cell||$('modal').open)return;
 const k=/^Key[A-Z]$/.test(e.code)?e.code.slice(3).toLowerCase():e.key.toLowerCase();
 if(e.ctrlKey&&['s','enter'].includes(k)){e.preventDefault();e.target.blur();k==='s'?wait(save):run('all');return}
 if(e.target.dataset.filter&&k===' ')return;
 if(!e.target.dataset.filter&&e.target.type!=='checkbox'&&['INPUT','SELECT'].includes(e.target.tagName)){
  if(k==='enter'||k==='escape'){
   e.preventDefault();
   if(k==='escape'&&e.target.id==='rename')e.target.value=s.cell[s.sel.key][s.sel.i][0];
   e.target.blur();$('canvas').focus()
  }
  return
 }
 if(s.view==='wave'&&waveKey(e,k)){e.preventDefault();return}
 const editing=['sch','layout'].includes(s.view);
 if(s.tool==='path'&&!e.altKey){
  if(!e.ctrlKey&&!e.metaKey&&(k==='pageup'||k==='pagedown')){
   e.preventDefault();
   if(e.repeat)return;
   const next=adjacentLayer(s.layer,k==='pageup'?1:-1);
   if(next)editPath('layer',next);
   else toast(s.layer+'에서 더 이동할 수 없습니다.');
   return
  }
  if(k==='enter'){e.preventDefault();finishPath();return}
  if(k===' '){e.preventDefault();if(!e.repeat){s.reverse=!s.reverse;draw()}return}
  if(k==='backspace'||(e.ctrlKey&&k==='z'&&s.route.started)){
   e.preventDefault();backPath();return
  }
 }
 if(editing&&(e.ctrlKey||e.metaKey)&&['c','v'].includes(k)){
  if(k==='c'&&!s.selection.length)return;
  e.preventDefault();k==='c'?copy(false):startPaste();return
 }
 if(e.ctrlKey&&['z','y'].includes(k)){e.preventDefault();undo(k==='y'||e.shiftKey);return}
 if(e.ctrlKey||e.altKey)return;
 if(editing&&k==='g'&&!e.metaKey){e.preventDefault();if(!e.repeat)generateAll();return}
 if(editing&&k==='m'&&!e.metaKey){e.preventDefault();if(!e.repeat)tool('mark');return}
 if(isLayout()&&k==='p'&&!e.metaKey){e.preventDefault();if(s.tool!=='path')tool('path');return}
 if(isLayout()&&k==='o'&&!e.metaKey){e.preventDefault();if(!e.repeat)useVia();return}
 if(isLayout()&&k==='k'&&!e.metaKey){
  e.preventDefault();
  if(!e.repeat)e.shiftKey?eraseRuler():tool('ruler');
  return
 }
 if(s.tool==='ruler'&&(k==='delete'||k==='backspace')){
  e.preventDefault();
  if(s.start)tool('ruler');else if(!e.repeat&&s.rulers.length)eraseRuler(-1);
  return
 }
 if(editing&&k==='q'&&$('mosEditor')){$('mosEditor').querySelector('input').select();e.preventDefault();return}
 if(editing&&k==='i')tool('instance');
 if(isLayout()&&k==='r')rotatePlacement();
 if(s.view==='sch'&&k==='w')tool('wire');
 if(k==='e'&&e.shiftKey)ascend();
 else if(k==='e'&&s.sel?.key===uses())descend(s.sel.i);
 if(editing&&k==='c')copy(true);
 if(editing&&k==='s')tool('stretch');
 if(k==='escape'){
  s.sel=null;s.marks=[];clearLvsFocus();
  if(s.probing&&s.tool==='path')s.route=new PathDraft();
  tool(s.probing?'mark':'select')
 }
 if(k==='delete')remove();if(k==='f')fit();
 if(k===' '&&s.tool==='wire'){e.preventDefault();s.reverse=!s.reverse;draw()}
});
async function loadNotes(){
 const response=await fetch('/changelog');
 if(!response.ok)return;
 const entries=(await response.text()).replaceAll('\r','').split('\n## ').slice(1);
 const notes=entries.map(entry=>{
  const [heading,...lines]=entry.split('\n');
  const [version,date,title]=heading.replace(/\[([\d.]+)\]\([^)]+\)/,'$1').split(' · ');
  const changes=lines.filter(l=>l.startsWith('- ')).map(l=>{
   const [,kind,item]=l.match(/^- \*\*(.+?)\*\* (.+)$/)||['','',l.slice(2)];
   return `<li><b>${esc(kind)}</b>${esc(item)}</li>`
  }).join('');
  return `<section><h3><span>v${esc(version)}</span> ${esc(title)}<time>${esc(date)}</time></h3><ul>${changes}</ul></section>`
 });
 if(!notes.length)return;
 $('releaseList').innerHTML=notes.join('');
 const button=$('version');
 button.textContent=$('releaseList').querySelector('h3 span').textContent;
 button.hidden=false;
 button.onclick=()=>{$('releaseNotes').showModal();$('releaseList').scrollTop=0}
}
loadNotes().catch(e=>console.warn('버전 기록을 불러오지 못했습니다.',e));
setup(s,{mark,change,allowDrawing,routeStatus,finishPath,placeVia,addRuler,readRuler,selected,tool,results,toast,addPin,copy,signalName,descend,place,currentSymbol});
function fromLink(){
 const entry=location.hash.match(/^#([A-Za-z][A-Za-z0-9_]{0,31})(?:\/(wave|corners|timing|timinggrid|table|symbol|layout|probe))?$/);
 openCell(entry?.[1]||'inv',entry?.[2])
}
window.addEventListener('hashchange',fromLink);
fromLink();
