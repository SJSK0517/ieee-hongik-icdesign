import {setup,draw,fit,reset,zoom,colors,waveReset,focusBox} from './canvas.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const titles={sim:'시뮬레이션',drc:'DRC',lvs:'LVS'};
const engines={sim:'ngspice',drc:'Magic',lvs:'Netgen'};
const hints={select:'도형 선택 · 드래그 이동 · 휠 확대 · F 맞춤',pan:'드래그 이동 · 휠 확대',
 wire:'시작점과 끝점 클릭 · Space 꺾기 · Esc 종료',rect:'드래그로 사각형 그리기 · 0.01 µm 단위',pin:'원하는 위치를 클릭해 핀 추가',
 label:'선택한 레이어 위를 클릭해 포트 추가',wave:'휠 확대 · 클릭 기준선 고정 · 더블클릭 초기화'};
const s={view:'sch',tool:'select',mode:'tran',layer:'metal1',port:'IN',busy:false,history:[],future:[],sel:null,log:'',files:[],results:{}};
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
 Object.assign(s,data);s.saved=JSON.stringify(s.cell);
 if(changed){s.history=[];s.future=[];s.view='sch';s.log='';s.tool='select';s.sel=null;reset()}
 if(!s.files.includes(s.log))s.log=s.files.includes('compare.out')?'compare.out':s.files[0]||'';
}
async function wait(fn,msg='저장 중'){
 if(s.busy)return;
 s.busy=true;$('progress').hidden=false;$('progress').textContent=msg;
 document.querySelectorAll('main,header').forEach(el=>el.inert=true);
 try{await fn()}catch(e){toast(e.message)}
 finally{s.busy=false;$('progress').hidden=true;document.querySelectorAll('main,header').forEach(el=>el.inert=false);if(s.cell)render()}
}
function openCell(name){
 if(s.cell&&dirty()&&!confirm('저장하지 않은 변경을 버리고 셀을 열까요?'))return;
 wait(async()=>{apply(await api('open',{name}),true);$('inspector').scrollTop=0},'셀 여는 중')
}
function copyCell(blank){
 const name=prompt(blank?'새 셀 이름':'복제할 셀 이름',blank?'cell1':s.name+'_copy');if(!name)return;
 if(blank&&dirty()&&!confirm('저장하지 않은 변경을 버릴까요?'))return;
 const cell=blank?{devices:[],pins:[],wires:[],labels:[],rects:[],test:s.cell.test}:s.cell;
 wait(async()=>apply(await api('save',{name,cell}),true))
}
async function save(){
 if(dirty())apply(await api('save',{name:s.name,cell:s.cell,revision:s.revision}))
}
function run(mode){
 wait(async()=>{
  await save();
  const data=await api('run',{name:s.name,revision:s.revision,mode});
  apply(data);waveReset();
  const r=s.results;
  if(r.net?.error){showReport('xschem.log');toast(r.net.error)}
  else if(mode==='drc'||(mode==='all'&&r.drc?.count)){view('layout');$('inspector').scrollTop=0}
  else if(mode==='lvs'||(mode==='all'&&!r.lvs?.match))showReport('compare.out');
  else view('wave');
  const err=Object.values(r).find(v=>v.error);if(err)toast(err.error);
 },mode==='all'?'Xschem · Magic · Netgen · ngspice 실행 중':titles[mode]+' 실행 중')
}
function change(mutator,sel=s.sel){
 if(s.busy)return;
 const previous=JSON.stringify(s.cell);
 mutator(s.cell);s.sel=sel;
 if(previous!==JSON.stringify(s.cell)){
  s.history.push(previous);if(s.history.length>100)s.history.shift();s.future=[];
  waveReset()
 }
 render()
}
function undo(redo=false){
 const [from,to]=redo?[s.future,s.history]:[s.history,s.future];if(!from.length)return;
 to.push(JSON.stringify(s.cell));s.cell=JSON.parse(from.pop());s.sel=null;tool('select');waveReset();render()
}
function remove(){
 if(s.sel){const {key,i}=s.sel;change(c=>c[key].splice(i,1),null)}
}
function view(v){
 s.view=v;s.sel=null;$('inspector').scrollTop=0;tool('select')
}
function tool(mode){
 s.tool=mode;s.start=null;s.preview=null;s.drag=null;s.reverse=false;
 if(mode!=='select')s.sel=null;
 render()
}
function selected(sel){s.sel=sel;render()}
function showReport(file){
 s.log=s.files.includes(file)?file:['netgen.log','magic.log','xschem.log'].find(n=>s.files.includes(n))||'';
 view('report')
}
function badge(k){
 const r=results()[k];
 if(!r)return ['—',''];
 if(r.error)return ['ERROR','bad'];
 if(k==='sim')return ['DONE','good'];
 if(k==='drc')return r.count?[r.count+' ERR','bad']:['PASS','good'];
 return r.match?['PASS','good']:['FAIL','bad']
}
function library(){
 $('name').textContent=s.name;$('changed').textContent=dirty()?'●':'';
 $('status').textContent=dirty()?'변경됨':'저장됨';
 $('save').disabled=!dirty();$('undo').disabled=!s.history.length;$('redo').disabled=!s.future.length;
 $('cells').innerHTML=s.cells.map(n=>'<button class="'+(s.name===n?'on':'')+'" data-cell="'+n+'" title="'+n+'">'+n+'</button>').join('');
 $('actions').innerHTML=Object.keys(titles).map(k=>{
  const [status,cls]=badge(k);return '<button title="'+titles[k]+' 실행" data-run="'+k+'"><span>'+titles[k]+'<small>'+engines[k]+'</small></span><b class="badge '+cls+'">'+status+'</b></button>'
 }).join('');
 $('files').innerHTML=!s.files.length||dirty()?'<p class="detail">실행 후 파일이 표시됩니다.</p>':s.files.map(f=>{
  const a='<a href="/download/'+s.name+'/'+f+'" title="'+f+' 다운로드" download>↓</a>';
  return '<div class="entry">'+(/\.(raw|gds)$/.test(f)?'<a style="width:100%;justify-content:start;font:12px var(--mono)" href="/download/'+s.name+'/'+f+'">'+f+'</a>':'<button data-log="'+f+'" class="'+(s.view==='report'&&s.log===f?'on':'')+'">'+f+'</button>')+a+'</div>'
 }).join('')
}
const btn=(k,t,on)=>'<button data-tool="'+k+'" class="'+(on?'on':'')+'">'+t+'</button>';
const options=(list,chosen)=>list.map(k=>'<option '+(chosen===k?'selected':'')+'>'+k+'</option>').join('');
function toolbar(){
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('on',s.view===b.dataset.view));
 const layout=s.view==='layout',wave=s.view==='wave',report=s.view==='report';
 $('report').hidden=!report;$('zoom').hidden=report;$('canvas').style.cursor=s.tool==='select'&&!wave?'default':s.tool==='pan'?'grab':'crosshair';
 $('pos').textContent='';$('hint').textContent=report?'결과 파일을 선택해 원본 로그와 넷리스트 확인':wave?hints.wave:hints[s.tool]||'캔버스를 클릭해 소자 추가';
 let t='';
 if(report){
  if(!dirty()&&s.files.length){
   const files=s.files.filter(f=>!/\.(raw|gds)$/.test(f));
   if(!files.includes(s.log))s.log=files[0];
   t='<select id="logfile">'+options(files,s.log)+'</select><a style="color:#b7e7ff" href="/download/'+s.name+'/'+s.log+'">다운로드 ↓</a>'
  }
  loadReport()
 }else if(wave){
  t=btn('tran','과도 해석',s.mode==='tran')+btn('dc','DC 스윕',s.mode==='dc')+'<div class="space"></div><b style="color:#57d9c0">━ IN</b>　<b style="color:#ffbd68">━ OUT</b>'
 }else{
  const list=layout?{select:'선택',pan:'이동',rect:'사각형',label:'포트'}:{select:'선택',pan:'이동',wire:'배선',pmos:'PMOS',nmos:'NMOS',pin:'핀'};
  for(const [k,v] of Object.entries(list))t+=btn(k,v,s.tool===k);
  if(['pin','label'].includes(s.tool))t+='<select id="port">'+options(['IN','OUT','VDD','VSS','B'],s.port)+'</select>';
  if(layout)t+='<div class="space"></div><i class="sw" style="background:'+colors[s.layer]+'"></i><b>'+s.layer+'</b>';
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
function properties(){
 const c=s.cell,z=s.sel;
 if(!z)return s.view==='layout'?note('도형을 선택해 좌표를 조정하거나 레이어를 골라 드래그하세요.'):info('소자',c.devices.length+' MOS')+info('핀',c.pins.length)+note('소자를 선택하면 W와 L을 조정할 수 있습니다.');
 const a=c[z.key][z.i],d=z.key==='devices',l=z.key==='rects'||z.key==='labels';
 const title=d?'M'+(z.i+1)+' · '+a.kind.toUpperCase():z.key==='wires'?'WIRE':a[0];
 let html=info('선택됨',title);
 if(d)html+=field('W (µm)','w',a.w,.42,10,.01)+field('L (µm)','l',a.l,.15,8,.01);
 if(l){
  const rect=z.key==='rects';
  for(const [j,key] of (rect?['X₁','Y₁','X₂','Y₂']:['X','Y']).entries()){
   const idx=rect?j+1:j+2;html+=field(key+' (µm)',idx,a[idx]/100,-200,200,.01)
  }
 }
 return html+'<button class="danger full" id="remove">선택 삭제</button>'
}
function inspector(){
 let h='',c=s.cell,r=results(),t=c.test;
 if(s.view==='sch')h+=block('회로 속성',properties());
 if(['sch','wave'].includes(s.view)){
  if(s.view==='wave')h+=block('지연 측정',info('tPHL',delay(r.sim?.tphl))+info('tPLH',delay(r.sim?.tplh))+note('입력과 출력의 50% VDD 교차 기준')+'<div id="sample"></div>');
  h+=block('테스트벤치','<label class="field">공정 코너<select id="corner">'+options(['tt','ss','ff','sf','fs'],t.corner)+'</select></label>'+
   field('VDD (V)','vdd',t.vdd,1.2,1.98,.01)+field('부하 (fF)','load',t.load,.1,1000,.1)+field('입력 전이 (ps)','rise',t.rise,5,500,1)+(c.pins.some(p=>p[0]==='B')?'<label class="field">입력 B<select id="second">'+options(['0 · VSS','1 · VDD'],t.b===0?'0 · VSS':'1 · VDD')+'</select></label>':'')+note('27 °C · 4 ns 주기 · 9 ns 해석')+
   '<button class="full" data-run="sim">▶ 시뮬레이션</button>');
 }
 if(s.view==='layout'){
  if(r.drc?.count)h+=block('DRC · '+r.drc.count+'건',r.drc.issues.map((i,j)=>'<button class="issue" data-issue="'+j+'">'+esc(i.reason)+'</button>').join('')||note('magic.log 확인'));
  h+=block('레이어','<div class="pair">'+Object.entries(colors).map(([k,v])=>'<button class="layer '+(k===s.layer?'on':'')+'" data-layer="'+k+'" title="'+k+'"><i class="sw" style="background:'+v+'"></i>'+k+'</button>').join('')+'</div>');
  h+=block('도형 속성',properties());
 }
 if(s.view==='report'){
  h+=block('검증 결과',Object.keys(titles).map(k=>info(titles[k],badge(k)[0])+note(r[k]?.error||r[k]?.detail||'')).join(''));
  if(r.net?.error)h+=block('Xschem',note(r.net.error));
  h+=block('내보내기',s.files.filter(f=>!dirty()&&/\.(sch|mag|gds|raw|spice)$/.test(f)).map(f=>'<p><a href="/download/'+s.name+'/'+f+'">'+f+' ↓</a></p>').join('')||note('먼저 설계를 실행하세요.'))
 }
 if(s.view!=='report'&&r.lvs)h+=block('LVS <span class="badge '+badge('lvs')[1]+'">'+badge('lvs')[0]+'</span>',note(r.lvs.error||r.lvs.detail)+'<button class="full" data-log="compare.out">비교 리포트</button>');
 $('inspector').innerHTML=h
}
const delay=v=>v==null?'—':v+' ps';
function summary(){
 const r=results();
 $('summary').innerHTML=Object.keys(titles).map(k=>{
  const [v,cls]=badge(k);
  const text=k==='sim'&&r.sim?.tran?delay(r.sim.tphl)+' / '+delay(r.sim.tplh):k==='drc'&&r.drc?.count===0?'0 errors':k==='lvs'&&r.lvs?.match?'Match':v;
  return '<button data-result="'+k+'"><span>'+({sim:'tPHL / tPLH',drc:'DRC · Magic',lvs:'LVS · Netgen'}[k])+' ↗</span><b class="'+(cls==='bad'?'fail':k!=='sim'&&cls?'pass':'')+'">'+text+'</b></button>'
 }).join('')
}
function render(){
 if(!s.cell)return;library();toolbar();inspector();summary();draw()
}
document.addEventListener('click',e=>{
 const el=e.target.closest('button');if(!el||s.busy)return;
 const d=el.dataset;
 if(d.view)view(d.view);
 if(d.cell)openCell(d.cell);
 if(d.run)run(d.run);
 if(d.tool){
  if(['tran','dc'].includes(d.tool)){s.mode=d.tool;waveReset();render()}else tool(d.tool)
 }
 if(d.layer){s.layer=d.layer;tool(s.tool==='label'?'label':'rect')}
 if(d.issue)focusBox(results().drc.issues[d.issue].box);
 if(d.log)showReport(d.log);
 if(d.result==='sim')view('wave');if(d.result==='drc')view('layout');if(d.result==='lvs')showReport('compare.out');
 if(d.zoom)d.zoom==='fit'?fit():zoom(d.zoom==='in'?1.3:1/1.3);
 const fn={help:()=>$('modal').showModal(),new:()=>copyCell(true),clone:()=>copyCell(false),run:()=>run('all'),save:()=>wait(save),undo:()=>undo(),redo:()=>undo(true),remove};
 if(el.id&&Object.hasOwn(fn,el.id))fn[el.id]()
});
document.addEventListener('change',e=>{
 const el=e.target,k=el.dataset.field;
 if(el.id==='second')change(c=>c.test.b=el.selectedIndex);
 if(el.id==='corner')change(c=>c.test.corner=el.value);
 if(el.id==='port')s.port=el.value;
 if(el.id==='logfile')showReport(el.value);
 if(k){
  const v=el.valueAsNumber;
  if(!el.validity.valid||!Number.isFinite(v)){toast('입력 범위와 단위를 확인하세요.');render();return}
  if(Object.hasOwn(s.cell.test,k))change(c=>c.test[k]=v);
  else if(s.sel){
   const {key,i}=s.sel;
   if(key==='devices')change(c=>c.devices[i][k]=v);
   else{
    const copy=[...s.cell[key][i]];copy[k]=Math.round(v*100);
    if(key==='rects'&&(copy[1]>=copy[3]||copy[2]>=copy[4])){toast('끝 좌표가 시작 좌표보다 커야 합니다.');render();return}
    change(c=>c[key][i]=copy)
   }
  }
 }
});
document.addEventListener('keydown',e=>{
 if(s.busy||!s.cell||$('modal').open)return;
 const k=e.key.toLowerCase();
 if(e.ctrlKey&&['s','enter'].includes(k)){e.preventDefault();e.target.blur();k==='s'?wait(save):run('all');return}
 if(['INPUT','SELECT'].includes(e.target.tagName))return;
 if(e.ctrlKey&&['z','y'].includes(k)){e.preventDefault();undo(k==='y'||e.shiftKey);return}
 if(e.ctrlKey||e.altKey)return;
 if(k==='escape')tool('select');if(k==='delete')remove();if(k==='f')fit();
 if(k===' '&&s.tool==='wire'){e.preventDefault();s.reverse=!s.reverse;draw()}
});
setup(s,{change,selected,tool,results,toast});
openCell('inv');
