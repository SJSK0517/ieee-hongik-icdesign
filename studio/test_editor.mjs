import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {mosKey,mosParams,validParams,totalWidth,variant} from './ui/mos.js';
import {
  retuneMOS,atCorner,bounds,canUse,matrices,nextRotation,portsOf,reorient,shapesOf,transform,unplaced,
  measure,rulerPoint,rulerStep,LayerFilter,frameLayer,tapSites
} from './ui/physical.js';
import {extendPath,compactPath,pathRects,pathLength,pathPin,pathPoint,checkPath,PathDraft} from './ui/path.js';
import {viaStack,viaRects,newVias,viaSnap,viaBounds,defaultVia,checkVia,defaultWidths,adjacentLayer,minWidths,viaMasks,viaDraft} from './ui/via.js';
import {nets,mosCount} from './ui/symbols.js';
import {spacingGap,spacingChecker} from './ui/spacing.js';
import {layoutNets} from './ui/connectivity.js';
import {connections,browserFor,probeAt,toggleMarks} from './ui/probe.js';
import {lvsDebug} from './ui/lvs.js';
import {points,sampleAt,timingRows,timingWindow,traces,windowFor,zoomWindow,crossings,atSignal,difference} from './ui/wave.js';
import {cornerMetrics,cornerTracks,sweepView,cornerColors} from './ui/corners.js';
import {plan,extremes,resultsTable,sliceKeys} from './ui/pvt.js';
import {currentTiming,timingView,timingChoice,timingTools,captureWindow,timingStart,timingSpan,titles} from './ui/timing.js';
import {gridComplete,gridOrder,gridReport} from './ui/timingGrid.js';
import {parseTableAxis,arcValue,arcRange,tableComplete,libertyPanel} from './ui/characterize.js';

test('Liberty distinguishes saved, verified, unavailable and failed models',()=>{
  const saved=libertyPanel('inv',null,false);
  assert.match(saved,/data-arc-liberty/);
  assert.doesNotMatch(saved,/\.lib|opensta.zip/);
  const pre={status:'verified',grid:25,midpoints:16,maxError:.000024};
  const post={status:'failed',message:'<invalid>'};
  const view=libertyPanel('dff',{pre,post},true);
  assert.match(view,/OpenSTA.*25.*16.*0\.000024 ps/);
  assert.match(view,/Setup\/Hold/);
  assert.match(view,/&lt;invalid&gt;/);
  assert.match(view,/\/download\/dff\/pre\.lib/);
  assert.match(view,/\/download\/dff\/opensta.zip/);
  assert.doesNotMatch(view,/post\.lib/);
  const offline=libertyPanel('inv',{pre:{status:'unverified',message:'OpenSTA 미설치'}},false);
  assert.match(offline,/미설치/);
  assert.doesNotMatch(offline,/통과/);
});
import {generateLayout} from './ui/generate.js';
import {
  cellUsers,cellDraft,cellNameError,suggestCellName,canPlace,instancePins,instanceName,assignRole, checkName, clipboard, handles, moveItems, offsetRect,
  paste, removeItems, rename, resize, roleOf, splitWires
} from './ui/edit.js';

const cell = () => JSON.parse(readFileSync(new URL('./cells/inv.json',import.meta.url)));
const ref = (key,i) => ({key,i});

test('wave zoom preserves the point under the mouse and limits scrolling to the axis',()=>{
  const full={lo:0,span:12};
  const zoom=zoomWindow(full,12,4,.75);
  assert.deepEqual(zoom,{lo:6.75,span:3});
  assert.equal(zoom.lo+zoom.span*.75,9);
  assert.deepEqual(windowFor(12,-1,3),{lo:0,span:3});
  assert.deepEqual(windowFor(12,20,3),{lo:9,span:3});
  assert.deepEqual(zoomWindow(zoom,12,.05,.75),full);
  assert.equal(windowFor(12,1,0).span,.04)
});
test('wave cursors distinguish negative timing, signed delta, frequency, and DC volts',()=>{
  assert.deepEqual(difference(-25,15,'ps'),{delta:40,unit:'ps',ghz:25});
  assert.deepEqual(difference(2.5,1.5,'ns'),{delta:-1000,unit:'ps',ghz:1});
  assert.deepEqual(difference(1.5,.75,'V'),{delta:-.75,unit:'V'});
  assert.equal(difference(0,0,'ns').ghz,null);
  assert.equal(difference(null,1,'ps'),null)
});
test('measurement interpolation never extrapolates a shorter DC sweep',()=>{
  const signal={rows:[[0,0,1.6],[.5,.5,1.2],[1.6,1.6,0]],col:2};
  assert.equal(atSignal(signal,.25),1.4);
  assert.equal(atSignal(signal,0),1.6);
  assert.equal(atSignal(signal,1.6),0);
  for(const x of [null,-.1,1.61])assert.equal(atSignal(signal,x),null)
});
test('50 percent seek detects both directions, skips tangencies and disambiguates a plateau',()=>{
  const rows=[[-4,0],[-2,2],[0,1],[1,1],[3,0],[4,1],[5,0],[7,2]];
  assert.deepEqual(crossings(rows,1,1),[-3,0,6]);
  assert.deepEqual(crossings([[0,1],[1,1],[2,0]],1,1),[]);
  assert.deepEqual(crossings([[0,0],[1,.5],[2,1.5]],1,.9),[1.4])
});
test('waveform comparison aligns independent time grids and preserves narrow glitches',()=>{
  const a=[[0,1,0],[1,2,1]],b=[[0,1,0],[.25,1.25,1],[.5,1.5,2],[1,2,1]];
  assert.deepEqual(sampleAt(a,.25),[.25,1.25,.25]);
  assert.deepEqual(sampleAt(b,.25),[.25,1.25,1]);
  assert.deepEqual(sampleAt(b,.75),[.75,1.75,1.5]);
  assert.deepEqual(sampleAt(b,1.01),[1,2,1]);
  const line=points(b,2,0,1,x=>x/10,y=>y);
  assert.match(line,/0.00,0.00 0.05,2.00/);
  const r={sim:{tran:a},post:{tran:b}};
  assert.equal(traces(r,'pre').main,r.sim);
  assert.equal(traces(r,'post').main,r.post);
  assert.equal(traces(r,'both').other,r.post);
  assert.equal(traces({sim:r.sim,post:{skipped:'LVS'}},'post').main,r.sim)
});

test('inverter delay compares the correct input edge and skips missing output transitions',()=>{
  const tran=[[0,0,1],[.5,1,0],[1,0,1]];
  const a={tran,tphl:59,tplh:52.87},b={tran,tphl:62.81,tplh:49.2};
  const [fall,rise]=timingRows(a,b,1);
  assert.deepEqual([fall.time,rise.time],[.25,.75]);
  assert.deepEqual([fall.delta,rise.delta],[3.81,-3.67]);
  const win=timingWindow(fall,1);
  assert.ok(win.lo<fall.time&&win.lo+win.span>.313);
  assert.ok(Math.abs(win.arrival[0]-.309)<1e-10&&Math.abs(win.arrival[1]-.31281)<1e-10);
  const missing=timingRows(a,{tran,tphl:null,tplh:null},1);
  assert.equal(timingWindow(missing[0],1),undefined);
  assert.deepEqual(timingRows(a,{skipped:'LVS'},1),[])
});

test('DFF delay zoom follows the first valid change after initialization on each side',()=>{
  const check={bench:'dff',edges:[2,6,10,14,18],passed:true,risePs:[150],fallPs:[125,125],
    samples:[1,0,1,1,0].flatMap(expected=>Array(3).fill({expected}))};
  const a={tran:[],check},b={tran:[],check:{...check,risePs:[259],fallPs:[181,181]}};
  assert.deepEqual(timingRows(a,b,1.8).map(r=>[r.time,r.delta]),[[10,109],[6,56]]);
  b.check.passed=false;
  assert.ok(timingRows(a,b,1.8).every(r=>r.delta===null));
  assert.deepEqual(timingRows({tran:[],check:{bench:'tg'}},b,1.8),[])
});
test('corner comparison uses independent extrema per direction and visible set',()=>{
  const tran=[[0,0,1],[1,1,0],[2,0,1]];
  const run=(tphl,tplh)=>({tran,tphl,tplh,values:[tphl,tplh],status:'DONE'});
  const pre={tt:run(20,25),ss:run(30,41),fs:run(32,19)};
  const sweep={bench:'dc',keys:Object.keys(pre),pre,post:{...pre,fs:run(27,40)}};
  const view=sweepView(sweep);
  assert.equal(view.side,'post');
  assert.equal(cornerMetrics(sweep,view,1)[0].worst.key,'ss');
  view.side='pre';
  const [fall,rise]=cornerMetrics(sweep,view,1);
  assert.deepEqual([fall.worst.key,rise.worst.key,fall.row.delta,rise.row.delta],['fs','ss',12,22]);
  assert.deepEqual(rise.row.colors,[cornerColors.fs,cornerColors.ss]);
  assert.equal(rise.row.time,1.5);
  view.hidden.add('fs');
  assert.deepEqual(cornerTracks(sweep,view).map(t=>t.key),['tt','ss']);
  assert.equal(cornerMetrics(sweep,view,1)[0].row.delta,10);
  assert.deepEqual(sweep.keys,['tt','ss','fs'])
});
test('failed checks are visible but never rank, missing delays stay blank',()=>{
  const pre={tt:{status:'ERROR',error:'missing'},ss:{status:'FAIL',tran:[[0]],values:[1,2]},
    ff:{status:'DONE',tran:[[0]],values:[null,null]}};
  const sweep={keys:Object.keys(pre),bench:'dc',pre},view=sweepView(sweep);
  assert.deepEqual(cornerTracks(sweep,view).map(t=>t.key),['ss','ff']);
  for(const m of cornerMetrics(sweep,view,1.8)){
    assert.equal(m.worst,undefined);
    assert.equal(m.format(m.span),'—');
    assert.equal(m.row,null)
  }
});
test('pass gates and latches compare minimum high and maximum low in volts',()=>{
  const pre={tt:{status:'PASS',tran:[[0]],values:[1.78,.08]},
    ss:{status:'PASS',tran:[[0]],values:[1.7,.03]}};
  for(const bench of ['tg','d_latch']){
    const sweep={keys:Object.keys(pre),bench,pre},view=sweepView(sweep);
    const [high,low]=cornerMetrics(sweep,view,1.8);
    assert.deepEqual([high.worst.key,low.worst.key],['ss','tt']);
    assert.deepEqual([high.unit,high.format(high.span),low.row],['V','0.0800',null]);
    view.hidden.add('ss');
    assert.equal(cornerMetrics(sweep,view,1.8)[1].span,null)
  }
});
test('PVT plans expand selected axes in simulation order and reject invalid lists',()=>{
  const {points}=plan(['tt','ss'],'1.98, 1.62','125, -40, 27');
  assert.equal(points.length,12);
  assert.deepEqual(points[0],{corner:'tt',vdd:1.62,temp:-40});
  assert.deepEqual(points[7],{corner:'ss',vdd:1.62,temp:27});
  assert.deepEqual(points.at(-1),{corner:'ss',vdd:1.98,temp:125});
  assert.equal(plan(Object.keys(cornerColors),'1.62 1.8 1.98','-40 27 125').points.length,45);
  for(const [v,t] of [['','27'],['1.8','27,27.0'],['1.8','NaN'],['2','27'],['1.5','126'],
   ['1.8',''],['1.3','-41'],['1.2,1.3,1.4','-40,0,27,125']])
   assert.throws(()=>plan(Object.keys(cornerColors),v,t));
  assert.throws(()=>plan([],'1.8','27'))
});
function fixturePvt(){
  const axes={corner:['ss','ff'],vdd:[1.2,1.8],temp:[-40,27,125]};
  const {points}=plan(axes.corner,axes.vdd.join(','),axes.temp.join(','));
  const pre={},conditions={};
  for(const [i,p] of points.entries()){
    const key='run'+i;
    const tphl=32-i,tplh=54+i;
    conditions[key]=p;
    pre[key]={tran:[[0,0,p.vdd],[1,p.vdd,0],[2,0,p.vdd]],status:'DONE',tphl,tplh,values:[tphl,tplh]}
  }
  return {bench:'dc',axes,keys:Object.keys(pre),conditions,pre}
}
test('PVT slice changes one axis while holding the others fixed',()=>{
  const s=fixturePvt(),view=sweepView(s,{corner:'ss',vdd:1.8});
  assert.deepEqual(sliceKeys(s,view),['run4','run10']);
  view.axis='vdd';
  assert.deepEqual(cornerTracks(s,view).map(t=>t.label),['1.2 V','1.8 V']);
  view.axis='temp';
  view.focus.vdd=1.2;
  assert.deepEqual(sliceKeys(s,view),['run0','run1','run2']);
  assert.deepEqual(cornerTracks(s,view).map(t=>t.vdd),[1.2,1.2,1.2]);
  assert.equal(cornerMetrics(s,view,1.8)[0].row.time,.5);
  assert.equal(cornerMetrics(s,view,1.8)[1].row.time,1.5)
});
test('global PVT extrema exclude failures and missing crossings on the chosen side',()=>{
  const s=fixturePvt(),view=sweepView(s);
  s.post=structuredClone(s.pre);
  s.post.run11.status='FAIL';
  s.post.run0.status='ERROR';
  s.post.run1.values[0]=null;
  assert.deepEqual(extremes(s,'pre',0),['run11','run0']);
  assert.deepEqual(extremes(s,'post',0),['run10','run2']);
  assert.deepEqual(extremes(s,'post',1),['run1','run10']);
  view.side='post';view.pair=extremes(s,'post',0);
  const [a,b]=cornerTracks(s,view);
  assert.deepEqual([a.label,b.label],['A','B']);
  assert.notEqual(a.color,b.color);
  assert.equal(cornerMetrics(s,view,1.8)[0].span,8);
  const table=resultsTable(s,view,cornerMetrics(s,view,1.8),{by:'0',dir:1});
  assert.equal((table.match(/data-pvt-focus=/g)||[]).length,12)
});
test('slew and load axes are sorted, finite, unique and bounded independently',()=>{
  assert.deepEqual(parseTableAxis('500, 30 5','slews'),[5,30,500]);
  assert.deepEqual(parseTableAxis('1000, .1, 2.5','loads'),[.1,2.5,1000]);
  for(const value of ['','10,','10 10.0','Infinity','-9','0','502','5,6,7,8,9,10,11,12','50p'])
    assert.throws(()=>parseTableAxis(value,'slews'));
  for(const value of ['.099','1001','10 fF'])assert.throws(()=>parseTableAxis(value,'loads'))
});

test('four timing tables keep source and sign, ignore missing values and retain ties',()=>{
  const row=(a,b,c,d)=>({rise:{delay:a,transition:c},fall:{delay:b,transition:d}});
  const t={config:{},pre:{a:row(2,1,5,4),b:row(4,0,2,1),c:{error:'no edge'}},
    post:{a:row(-1,3,10,0),b:row(1,2,3,3),c:row(10,7,11,2)}};
  assert.deepEqual([0,1,2,3].map(i=>arcValue(t,'a','delta',i)),[-3,2,5,-4]);
  assert.equal(arcValue(t,'c','delta',1),null);
  assert.equal(arcValue(t,'a','post',3),0);
  assert.equal(arcRange(t,'post',2).max,11);
  assert.deepEqual(arcRange(t,'delta',0),{max:-3,min:-3,keys:['a','b'],count:2});
  assert.equal(tableComplete(t),false);
  delete t.post;
  assert.deepEqual(arcRange(t,'delta',2),{max:null,min:null,keys:[],count:0});
  t.pre.c=row(0,0,0,0);assert.equal(tableComplete(t),true)
});

test('PVT timing sorts signed constraints and puts unavailable entries last in either direction',()=>{
  const keys=['tt','ss','ff','sf'];
  const row=safe=>({cases:{hold_rise:{safe}}});
  const grid={keys,pre:{tt:row(-4),ss:row(-28),ff:row(null),sf:{error:'missing'}}};
  assert.deepEqual(gridOrder(grid,'pre','hold_rise',-1),['tt','ss','ff','sf']);
  assert.deepEqual(gridOrder(grid,'pre','hold_rise',1),['ss','tt','ff','sf']);
  assert.deepEqual(grid.keys,['tt','ss','ff','sf'])
});

test('PVT timing shows every tied constraint, zero margins and missing coverage',()=>{
  const keys=['ss','ff','tt'];
  const conditions=Object.fromEntries(keys.map(corner=>[corner,{corner,vdd:1.8,temp:27}]));
  const all=f=>Object.fromEntries(Object.keys(titles).map(k=>[k,f()]));
  const cases=all(()=>({status:'bounded',fail:-2,safe:0}));
  const pre={ss:{cases},ff:{cases},tt:{error:'<b>missing</b>'}};
  const worst={pre:all(()=>({keys:['ss','ff'],safe:0,valid:2,missing:1}))};
  const grid={keys,pre,worst,conditions};
  const report=gridReport(grid,{side:'pre',by:'setup_fall',dir:-1},'ss');
  assert.equal(gridComplete(grid),false);
  assert.equal((report.match(/class="grid-max"/g)||[]).length,8);
  assert.equal((report.match(/동률 2조건/g)||[]).length,4);
  assert.match(report,/확정 2\/3/);assert.match(report,/0 ps/);
  assert.match(report,/data-grid-error="tt"/);assert.doesNotMatch(report,/<b>missing/);
  worst.pre=all(()=>({keys:[],safe:null,valid:0,missing:3}));
  assert.match(gridReport(grid,{side:'pre',by:'temp',dir:1}),/경계 미확정/)
});

test('replacing a grid invalidates its selected waveform while keeping single-point results',()=>{
  const results={timing:{pre:{}},timingGrid:{run:'next'}};
  const selection={gridKey:'ff',run:'first',data:{pre:{}}};
  assert.equal(currentTiming(results,selection),null);
  assert.equal(currentTiming(results,{}),results.timing);
  selection.run='next';assert.equal(currentTiming(results,selection),selection.data);
  assert.equal(currentTiming({},selection),null)
});

test('timing viewer keeps adjacent signed trials and the two sources distinct',()=>{
  const result={pre:{cases:{}},post:{cases:{}}};
  for(const [source,margin] of [['pre',-28],['post',10]]){
    result[source].cases.hold_rise={safe:margin,fail:margin-2,trials:[
      {margin:margin-2,passed:false},{margin,passed:true},{margin:1024,passed:true}]}
  }
  const state=timingView(result);state.key='hold_rise';
  assert.equal(state.side,'post');
  let selected=timingChoice(result,state);
  assert.equal(selected.main.margin,10);assert.equal(selected.other.margin,8);
  state.side='pre';selected=timingChoice(result,state);
  assert.equal(selected.main.margin,-28);assert.equal(selected.other.margin,-30);
  state.margin=-30;selected=timingChoice(result,state);
  assert.equal(selected.main.passed,false);assert.equal(selected.other,null);
  state.margin=0;result.pre.cases.hold_rise.trials.push({margin:0,passed:true});
  assert.equal(timingChoice(result,state).main.margin,0)
});
test('timing focus frames D, clock and both Q edges without clipping at sweep limits',()=>{
  const full=captureWindow({dataPs:0,delay:null},null,true);
  assert.deepEqual(full,{lo:0,span:timingSpan});
  for(const dataPs of [-1024,0,1024]){
    const {lo,span}=captureWindow({dataPs,delay:259},{dataPs:dataPs+2,delay:840},false);
    for(const t of [dataPs,dataPs+2,0,259,840]){
      assert(t>=lo+timingStart&&t<=lo+timingStart+span)
    }
    assert(lo>=0&&lo+span<=timingSpan)
  }
});
test('an unresolved limit presents a measured trial without a made-up pass/fail pair',()=>{
  const trials=[{margin:1024,delay:null,reason:'miss',passed:false}];
  const r={pre:{cases:{setup_rise:{trials,status:'invalid',safe:null,fail:null}}}};
  const state=timingView(r);
  assert.equal(timingChoice(r,state).main,trials[0]);
  assert.equal(timingChoice(r,state).other,undefined);
  assert(!timingTools(r,state).includes('data-tpoint'))
});
test('pin rename follows both views and preserves the legacy role',()=>{
  const c=cell();
  rename(c,'pins',0,'CLK_1');
  assert.equal(c.labels[0][0],'CLK_1');
  assert.equal(roleOf(c.pins[0],c),'pulse');
  rename(c,'labels',1,'data');
  assert.equal(c.pins[1][0],'data');
  assert.equal(roleOf(c.pins[1],c),'probe');
  for(const n of ['clk_1','A B','1bad','X;exit','a'.repeat(65)])
    assert.ok(checkName(c,'pins',1,n));
  assert.throws(()=>rename(c,'pins',0,'DATA'));
  assert.equal(c.pins[0][0],'CLK_1');
});

test('pin copies beyond five have unique names and no duplicate stimulus',()=>{
  const c=cell(),clip=clipboard(c,[ref('pins',0),ref('pins',1)],'sch');
  paste(c,clip,400,0);
  paste(c,clip,800,0);
  assert.deepEqual(c.pins.slice(4).map(p=>p[0]),['IN_1','OUT_1','IN_2','OUT_2']);
  assignRole(c,6,'pulse');
  assignRole(c,7,'probe');
  assert.deepEqual(c.pins.map(p=>roleOf(p,c)),['high','out','power','ground','high','out','pulse','probe']);
});

test('TG clocks stay independent through rename, copy and reassignment',()=>{
  const c=JSON.parse(readFileSync(new URL('./cells/tg.json',import.meta.url)));
  rename(c,'pins',2,'GATE');
  rename(c,'labels',3,'GATE_B');
  assert.deepEqual(c.pins.slice(2,4).map(p=>p.slice(0,2)),[['GATE','clock'],['GATE_B','clock_b']]);
  const clip=clipboard(c,[ref('pins',2),ref('pins',3)],'sch');
  paste(c,clip,400,0);
  assert.deepEqual(c.pins.slice(-2).map(p=>p[1]),['high','high']);
  assignRole(c,6,'clock');
  assignRole(c,7,'clock_b');
  assert.deepEqual(c.pins.map(p=>roleOf(p,c)),['pulse','probe','high','high','power','ground','clock','clock_b']);
});

test('copy preserves group offsets and does not alter source geometry',()=>{
  const c=cell(),before=structuredClone(c);
  const clip=clipboard(c,[ref('rects',0),ref('rects',2),ref('labels',0)],'layout');
  const selection=paste(c,clip,500,100);
  assert.deepEqual(c.rects.at(-2),['nwell',520,445,820,945]);
  assert.deepEqual(c.labels.at(-1),['IN_1','metal1',552,405]);
  removeItems(c,selection);
  assert.deepEqual(c,before);
});

test('all eight resize handles, inset, outset and invalid geometry',()=>{
  const box=['metal1',10,20,70,100];
  for(const [x,y,d] of handles('rects',box)){
    const result=resize('rects',box,d,[x+2,y+3]);
    assert.deepEqual(result,['metal1',d.includes('w')?12:10,d.includes('s')?23:20,
      d.includes('e')?72:70,d.includes('n')?103:100]);
  }
  assert.deepEqual(offsetRect(offsetRect(box,-5),5),box);
  assert.equal(offsetRect(box,-30),null);
  assert.equal(resize('rects',box,'se',[5,200]),null);
});

test('wire stretch stays orthogonal and preserves T junctions',()=>{
  assert.deepEqual(resize('wires',[0,10,30,10],'b',[60,25]),[0,10,60,10]);
  assert.deepEqual(resize('wires',[0,10,0,30],'a',[60,20]),[0,20,0,30]);
  assert.equal(resize('wires',[0,10,0,30],'a',[0,30]),null);
  const c=cell();
  moveItems(c,[ref('pins',0)],-20,-40,true);
  splitWires(c);
  assert.deepEqual(c.pins[0],['IN',40,-170]);
  assert.ok(c.wires.some(w=>w.join()==='40,-170,40,-130'));
  assert.ok(c.wires.some(w=>w.join()==='40,-130,120,-130'));
  assert.ok(c.wires.every(([x,y,u,v])=>(x===u)!==(y===v)));
});

test('stretch moves the four MOS terminals while ordinary move leaves wires alone',()=>{
  const c=cell(),d=ref('devices',0),orig=structuredClone(c.wires);
  moveItems(c,[d],0,10,false);
  assert.deepEqual(c.wires,orig);
  moveItems(c,[d],0,-10,false);
  moveItems(c,[d],10,0,true);
  splitWires(c);
  const ends=c.wires.flatMap(([x,y,u,v])=>[[x,y].join(),[u,v].join()]);
  for(const p of ['170,-200','210,-200','210,-170','210,-230'])assert.ok(ends.includes(p));
});

const library={
  inv:{ports:[{name:'IN',x:-70,y:0},{name:'OUT',x:70,y:0}],children:[],mos:2},
  tg:{ports:[{name:'A',x:-100,y:0},{name:'Y',x:100,y:0}],children:[],mos:2},
  tg_latch:{ports:[{name:'D',x:-110,y:0},{name:'Q',x:110,y:0}],children:['inv','inv','tg','tg'],mos:0},
  tg_dff:{ports:[{name:'D',x:-110,y:0}],children:['tg_latch','tg_latch','inv'],mos:0}
};
const drawing=name=>JSON.parse(readFileSync(new URL('./cells/'+name+'.json',import.meta.url)));

test('hierarchy counts repeated leaf cells and excludes cyclic placement',()=>{
  const c=drawing('tg_dff');
  assert.equal(mosCount(c,library),18);
  assert.equal(mosCount(drawing('tg_latch'),library),8);
  assert.ok(canPlace(library,'tg_dff','tg_latch'));
  assert.ok(!canPlace(library,'inv','tg_dff'));
  assert.ok(!canPlace(library,'tg_latch','tg_latch'));
  assert.ok(!canPlace(library,'tg','missing'));
  const g=nets(c,library);
  assert.equal(g.name(190,0,'XMASTER.D'),'D');
  assert.equal(g.name(410,0,'XMASTER.Q'),'XSLAVE.D');
  assert.equal(g.name(790,0,'XSLAVE.Q'),'Q');
});

test('mirrored symbol pins, unique names, copying and stretch',()=>{
  const c=drawing('tg_latch');
  assert.deepEqual(instancePins(c.instances[3],library).map(p=>p.x),[360,160]);
  assert.equal(instanceName(c,'XIN'),'XIN1');
  const clip=clipboard(c,[ref('instances',0)],'sch');
  const placed=paste(c,clip,0,700);
  assert.equal(c.instances.at(-1).name,'XIN1');
  assert.equal(c.instances.at(-1).cell,'tg');
  removeItems(c,placed);
  moveItems(c,[ref('instances',0)],-30,50,true,library);
  splitWires(c,library);
  assert.equal(nets(c,library).name(-130,50,'XIN.A'),'D');
  assert.ok(c.wires.every(([x,y,u,v])=>(x===u)!==(y===v)));
});

test('custom symbol follows renamed and removed pins',()=>{
  const c=cell();
  c.symbol={kind:'block',pins:[['IN','left'],['OUT','right']]};
  rename(c,'labels',0,'DATA');
  assert.deepEqual(c.symbol.pins[0],['DATA','left']);
  removeItems(c,[ref('pins',0)]);
  assert.deepEqual(c.symbol.pins,[['OUT','right']]);
});

const layouts=Object.fromEntries(['tg','inv','hier_latch','hier_dff'].map(k=>[k,drawing(k)]));

test('cross probe links the two distinct latch instances and their internal DFF data net',()=>{
  const c=drawing('hier_dff'),before=structuredClone(c);
  const symbols={hier_latch:library.tg_latch,inv:library.inv};
  const m=connections(c,layouts,symbols);
  const master=m.ref('instances',0),slave=m.ref('instances',1);
  assert.equal(master,m.ref('placements',0));
  assert.equal(slave,m.ref('placements',1));
  assert.notDeepEqual(master.box,slave.box);
  assert.deepEqual(master.box,bounds(c.placements[0],layouts));
  const wire=m.ref('wires',1);
  assert.deepEqual(wire.ends.map(p=>p.name),['XMASTER.Q','XSLAVE.D']);
  assert(wire.shapes.length>2);
  const [,layer,x,y]=portsOf(c.placements[0],layouts).find(p=>p[0]==='Q');
  assert.equal(m.graph.probe([],[],[layer,x,y]).source,wire);
  assert.equal(m.ref('labels',0).name,c.labels[0][0]);
  assert.deepEqual(c,before);
});

test('cross probe distinguishes schematic wire crossings and honours layout visibility and selection',()=>{
  const c={pins:[['A',0,50],['B',50,0]],wires:[[0,50,100,50],[50,0,50,100]],
    labels:[['A','metal1',0,50],['B','metal2',50,0]],
    rects:[['metal1',-10,40,110,60],['metal2',40,-10,60,110]]};
  const m=connections(c,{},{}),filters=new LayerFilter(['metal1','metal2']);
  const at=(layout,after)=>probeAt(m,layout,null,[50,50],3,filters,16,after);
  assert.equal(at(false),m.ref('wires',0));
  assert.equal(at(false,at(false).id),m.ref('wires',1));
  assert.equal(at(true).name,'B');
  assert.equal(at(true,at(true).id).name,'A');
  filters.setEnabled('hidden','metal2',false);
  assert.equal(at(true).name,'A');
  filters.setEnabled('unselectable','metal1',false);
  assert.equal(at(true),undefined);
  assert.equal(m.ref('rects',0),m.ref('pins',0));
  assert.deepEqual(m.shorts,[]);
  const short=connections({...c,vias:[{type:'via1',rows:1,cols:1,x:50,y:50}]},{},{});
  assert(short.shorts.length);
  assert(['A','B'].includes(short.ref('vias',0).name));
  assert.notEqual(short.ref('pins',0),short.ref('pins',1));
});

test('browser includes unplaced devices, ports and internal schematic nets without inventing connections',()=>{
  const c={devices:[{kind:'nmos',x:20,y:0,w:1,l:.15}],labels:[],
    pins:[['IN',-100,0]],wires:[[-100,0,0,0],[40,30,130,30]],
    instances:[{name:'X1',cell:'pad',x:130,y:30}],placements:[{name:'X1',cell:'other',x:0,y:0}]};
  const layout={rects:[['metal1',0,0,10,10]],labels:[]};
  const m=connections(c,{other:layout},{pad:{ports:[{name:'A',x:0,y:0}]}});
  assert.deepEqual(m.missing.map(p=>p.name),['M1','X1','IN']);
  assert.equal(m.ref('instances',0).reason,'이름 충돌');
  assert.notEqual(m.ref('instances',0),m.ref('placements',0));
  assert.deepEqual(m.ref('wires',0).ends.map(p=>p.name),['M1.G']);
  assert.deepEqual(m.ref('wires',1).ends.map(p=>p.name),['X1.A','M1.S']);
  assert.equal(m.opens.length,0);
});

test('flat MOS position is only inferred for unique geometry and explicit associations win',()=>{
  const c=drawing('inv');
  const m=connections(c,{},{});
  assert.equal(m.parts.filter(a=>a.estimated).length,2);
  assert.equal(m.missing.length,0);
  c.devices[0].w=4;
  assert.equal(connections(c,{},{}).parts[0].box,undefined);
  c.devices[0].layoutName='XM';
  c.placements=[{cell:'pmos',x:900,y:40,orient:'MY',name:'xm'}];
  const lib={pmos:drawing('pmos')},linked=connections(c,lib,{});
  assert.equal(linked.ref('devices',0),linked.ref('placements',0));
  assert.deepEqual(linked.parts[0].box,bounds(c.placements[0],lib));
  assert(!linked.parts[0].estimated);
});

test('marks and connection lists are view state and refresh on edits',()=>{
  const s={cell:drawing('inv'),layouts:{},symbols:{},marks:[]};
  const a=browserFor(s);
  assert.equal(a,browserFor(s));
  const input=a.ref('pins',0).id,output=a.ref('pins',1).id;
  s.marks=toggleMarks(toggleMarks([],input),output,true);
  assert.deepEqual(s.marks,[input,output]);
  assert.deepEqual(toggleMarks(s.marks,input,true),[output]);
  assert.deepEqual(toggleMarks(s.marks),[]);
  s.layoutNets=null;s.cell.pins.shift();s.cell.labels=s.cell.labels.filter(p=>'pin:'+p[0]!==input);
  assert.notEqual(browserFor(s),a);
  assert.deepEqual(s.marks,[output]);
  assert(!('marks' in s.cell));
});
test('schematic-only practice copy retains source data and releases device bindings',()=>{
  const original=drawing('inv');
  original.devices[0].layoutName='X_M1';
  original.paths=[{}];original.vias=[{}];original.placements=[{}];
  const c=cellDraft(original,false,'inv',true);
  for(const key of ['pins','wires','test'])assert.deepEqual(c[key],original[key]);
  assert.equal(c.symbol.kind,'inv');
  assert.equal(c.devices[0].layoutName,undefined);
  assert.deepEqual(c.rects,[]);assert.deepEqual(c.labels,[]);
  for(const key of ['placements','paths','vias'])assert(!(key in c));
  assert.equal(original.devices[0].layoutName,'X_M1');
  assert(original.rects.length);
});

test('generation uses source dimensions once per variant and stable collision-free device names',async()=>{
  const mos={w:1.2,l:.18,nf:4},key=mosKey('nmos',mos);
  const c={instances:[{name:'X_M1',cell:'inv',x:0,y:400}],
    devices:[0,100].map(x=>({kind:'nmos',x,y:0,...mos})),pins:[],rects:[],labels:[]};
  const lib={...layouts,nmos:drawing('nmos')},before=structuredClone(c);
  let calls=0;
  const plan=await generateLayout(c,lib,'lab',async(kind,p)=>{
    calls++;assert.equal(kind,'nmos');assert.deepEqual(p,mos);return drawing('nmos')
  });
  assert.equal(calls,1);assert.deepEqual(c,before);assert(!lib[key]);
  assert.deepEqual([plan.mos,plan.children,plan.ports],[2,1,0]);
  const a=plan.next;
  assert.deepEqual(a.devices.map(d=>d.layoutName),['X_M2','X_M3']);
  assert.deepEqual(a.placements.slice(1).map(p=>p.params),[mos,mos]);
  const again=await generateLayout(a,{...lib,...plan.variants},'lab');
  assert.deepEqual(again.next,a);assert.equal(again.kept,3);assert.equal(again.mos,0)
});

test('ports have isolated M1 pads, retain roles and produce the expected inverter flights',async()=>{
  const c=cellDraft(drawing('path_inv'),false,'inv',true);
  const lib={nmos:drawing('nmos'),pmos:drawing('pmos')};
  const plan=await generateLayout(c,lib,'lab'),a=plan.next;
  const [p,n]=a.placements;
  assert(bounds(p,lib)[1]>bounds(n,lib)[3]);
  assert.equal(a.labels.length,4);
  for(const [name,layer,x,y] of a.labels){
    assert.equal(layer,'metal1');
    assert(a.rects.some(([k,l,b,r,t])=>k===layer&&l<x&&x<r&&b<y&&y<t));
    if(name==='IN')assert(x<bounds(n,lib)[0]);
    if(name==='OUT')assert(x>bounds(n,lib)[2]);
    if(name==='VDD')assert(y>bounds(p,lib)[3]);
    if(name==='VSS')assert(y<bounds(n,lib)[1])
  }
  const sym=sign=>({ports:[{name:'D',x:0,y:sign*90},{name:'G',x:-110,y:0},
    {name:'B',x:110,y:0},{name:'S',x:0,y:-sign*90}]});
  const g=layoutNets(a,lib,{nmos:sym(-1),pmos:sym(1)});
  assert.equal(g.flightLines().length,8);assert.deepEqual(g.shorts,[]);
  assert.deepEqual(spacingChecker(a,lib)(),[]);
  // Route the generated copy as in the Metal1 exercise. The two layouts
  // differ in width by one grid unit, so use a single x for each vertical.
  const pins=labels=>Object.fromEntries(labels.map(([name,,x,y])=>[name,[x,y]]));
  const top=pins(portsOf(p,lib)),bottom=pins(portsOf(n,lib)),pad=pins(a.labels);
  a.paths=[];
  const wire=(...points)=>a.paths.push({layer:'metal1',width:40,points});
  for(const [pin,port] of [['G','IN'],['D','OUT']]){
    const [x]=top[pin];
    wire(top[pin],[x,bottom[pin][1]]);
    wire(pad[port],[x,pad[port][1]])
  }
  for(const [device,rail] of [[top,pad.VDD],[bottom,pad.VSS]])
    wire(device.S,[device.S[0],rail[1]],rail);
  const routed=layoutNets(a,lib,{nmos:sym(-1),pmos:sym(1)});
  assert.deepEqual(routed.flightLines(),[]);assert.deepEqual(routed.shorts,[]);
  assert.deepEqual((await generateLayout(a,lib,'lab')).next,a)
});

test('failure to fetch a later PCell leaves all earlier device bindings and masks intact',async()=>{
  const c=cellDraft(drawing('inv'),false,'inv',true),before=structuredClone(c);
  const lib={nmos:drawing('nmos'),pmos:drawing('pmos')};
  let calls=0;
  await assert.rejects(generateLayout(c,lib,'lab',async kind=>{
    if(++calls===2)throw Error('preview failed');
    return drawing(kind)
  }),/preview failed/);
  assert.equal(calls,2);
  assert.deepEqual(c,before);assert.deepEqual(Object.keys(lib),['nmos','pmos'])
});

test('hierarchical generation keeps mirrors, references and disjoint transformed bounds',async()=>{
  for(const name of ['hier_latch','hier_dff']){
    const c=cellDraft(drawing(name),false,'block',true);
    const {next,children,warnings}=await generateLayout(c,layouts,'lab');
    assert.equal(children,c.instances.length);assert.deepEqual(warnings,[]);
    const boxes=[];
    next.placements.forEach((p,i)=>{
      const src=c.instances[i];
      assert.equal(p.cell,src.cell);assert.equal(p.name,src.name);
      assert.equal(p.orient,src.flip?'MY':'R0');
      const box=bounds(p,layouts),[x,y,u,v]=box;
      assert(boxes.every(([l,b,r,t])=>x>r||u<l||y>t||v<b));
      boxes.push(box)
    });
    assert.deepEqual(spacingChecker(next,layouts)(),[]);
    const repeat=await generateLayout(next,layouts,'lab');
    assert.deepEqual(repeat.next,next);
    assert.equal(repeat.children+repeat.ports,0)
  }
});

test('partial generation respects old masks, rotated instances, labels, paths and via arrays',async()=>{
  const original=drawing('hier_latch');
  original.placements=original.placements.slice(0,1);
  original.placements[0].orient='R90';
  original.labels=original.labels.slice(0,2);
  original.paths=[{layer:'metal3',width:50,points:[[-4400,0],[-2500,0]]}];
  original.vias=[{type:'via2',x:3600,y:1300,rows:4,cols:3}];
  const before=structuredClone(original);
  const {next}=await generateLayout(original,layouts,'lab');
  assert.deepEqual(original,before);
  assert.deepEqual(next.placements[0],original.placements[0]);
  assert.deepEqual(next.labels.slice(0,2),original.labels);
  assert.deepEqual(next.rects.slice(0,original.rects.length),original.rects);
  assert.deepEqual(next.paths,original.paths);assert.deepEqual(next.vias,original.vias);
  const top=viaBounds(original.vias[0])[3];
  assert(next.placements.slice(1).every(p=>bounds(p,layouts)[1]>top));
});

test('generation reports missing or conflicting masters and never duplicates a hand-painted MOS',async()=>{
  const c=drawing('inv');
  const plan=await generateLayout(c,{nmos:drawing('nmos'),pmos:drawing('pmos')},'inv');
  assert.deepEqual(plan.next,c);assert.equal(plan.warnings.length,2);
  const a=cellDraft(drawing('hier_dff'),false,'dff',true);
  a.placements=[{name:'XMASTER',cell:'inv',x:0,y:0}];
  a.instances.push({name:'XNONE',cell:'blank',x:100,y:0});
  const result=await generateLayout(a,{...layouts,blank:{rects:[],labels:[]}},'lab');
  assert.equal(result.warnings.length,2);assert.equal(result.children,2);
  assert.deepEqual(result.next.placements[0],a.placements[0]);
  const full={...a,rects:[['metal1',-20000,-20000,20000,20000]]};
  await assert.rejects(generateLayout(full,layouts,'lab'),/공간/);
  assert.equal(full.placements.length,1)
});
test('hierarchical layout shows routed geometry, transformed ports and child boundaries',()=>{
  const [master,slave]=layouts.hier_dff.placements;
  assert.deepEqual(bounds(master,layouts),[600,21,3000,1320]);
  assert.deepEqual(bounds(slave,layouts),[3360,21,5760,1320]);
  assert.deepEqual(portsOf(master,layouts).find(p=>p[0]==='D'),['D','metal1',632,540]);
  const latch=layouts.hier_latch,fb=latch.placements[3];
  assert.deepEqual(portsOf(fb,layouts)[0],['A','metal1',2176,540]);
  const en=portsOf(fb,layouts).find(([pin])=>pin==='EN');
  assert.deepEqual(en,['EN','metal1',2040,380]);
  assert.deepEqual(pathPin([2039,380],2,[en],[],'metal1'),[2040,380]);
  assert.equal(pathPin([2039,380],2,[en],[],'metal2'),null);
  assert.deepEqual(shapesOf(master,layouts,0),{rects:[],frames:[]});
  const shallow=shapesOf(master,layouts,1);
  assert.equal(shallow.rects.length,latch.rects.length);
  assert.deepEqual(shallow.frames[3].box,[2480,21,2800,1320]);
  assert.equal(shapesOf(master,layouts).rects.length,latch.rects.length+
    2*(layouts.tg.rects.length+layouts.inv.rects.length));
});

test('all Magic placement transforms keep the chosen corner fixed when rotating',()=>{
  const xy=[[2,3],[-3,2],[-2,-3],[3,-2],[2,-3],[-2,3],[3,2],[-3,-2]];
  for(const [i,orient] of Object.keys(matrices).entries()){
    assert.deepEqual(transform({orient,x:0,y:0},2,3).map(Math.round),xy[i]);
    const original=atCorner('inv',layouts,-250,750,orient);
    let p=original;
    for(let k=0;k<4;k++){
      const [left,bottom,right,top]=bounds(p,layouts);
      assert.deepEqual([left,bottom],[-250,750]);
      assert.deepEqual([right-left,top-bottom].sort((a,b)=>a-b),[300,824]);
      p=reorient(p,layouts,nextRotation(p.orient))
    }
    assert.deepEqual(p,original);
  }
});

test('layout copy and re-placement keep schematic instances independent and reject cycles',()=>{
  const c=drawing('hier_dff'),before=structuredClone(c.instances);
  assert.ok(canUse(layouts,'hier_dff','hier_latch'));
  assert.ok(!canUse(layouts,'tg','hier_dff'));
  assert.ok(!canUse(layouts,'hier_latch','hier_latch'));
  assert.ok(!canUse(layouts,'inv','missing'));
  assert.deepEqual(unplaced(c,layouts,'hier_dff'),[]);
  const first=ref('placements',0),clip=clipboard(c,[first],'layout');
  const selection=paste(c,clip,0,1800);
  assert.deepEqual(c.placements.at(-1),{...c.placements[0],name:'XMASTER1',y:1800});
  moveItems(c,selection,100,40,false);
  assert.deepEqual(bounds(c.placements.at(-1),layouts),[700,1861,3100,3160]);
  removeItems(c,[...selection,first]);
  assert.deepEqual(unplaced(c,layouts,'hier_dff').map(p=>p.name),['XMASTER']);
  assert.deepEqual(c.instances,before);
});

test('ruler keeps signed deltas and physical distance in micrometres',()=>{
  assert.deepEqual(measure([-100,50],[200,-350]),{length:500,dx:'3.00',dy:'-4.00',distance:'5.000'});
  assert.equal(measure([0,0],[0,1]).distance,'0.01');
  assert.equal(measure([0,0],[1,1]).distance,'0.014');
  assert.equal(measure([896,-120],[896,-120]).length,0);
  for(const scale of [.02,.1,.38,1,1.1,4,8,12,24]){
    const pitch=rulerStep(scale);
    assert.ok(Number.isInteger(pitch)&&pitch*scale>=10&&pitch*scale<=25);
  }
});

test('ruler snaps to finite edges, corners, and grid without inventing intersections',()=>{
  const rect=[[0,0,100,100]];
  assert.deepEqual(rulerPoint([98.4,45.9],rect,5),{edge:true,point:[100,46]});
  assert.deepEqual(rulerPoint([98.2,1.7],rect,5),{edge:true,point:[100,0]});
  assert.deepEqual(rulerPoint([103,-2],rect,5),{edge:true,point:[100,0]});
  assert.deepEqual(rulerPoint([101,122.4],rect,5),{edge:false,point:[101,122]});
  assert.deepEqual(rulerPoint([98.2,1.7],[],5),{edge:false,point:[98,2]});
  const separate=[[0,0,10,10],[13,13,20,20]];
  assert.deepEqual(rulerPoint([10,12],separate,5).point,[10,10]);
  assert.deepEqual(rulerPoint([99,29],rect,5,[10,20],true).point,[100,20]);
  assert.deepEqual(rulerPoint([31,99],rect,5,[20,30],true).point,[20,100]);
  assert.deepEqual(rulerPoint([101,98],rect,5,[103,0],true),{edge:false,point:[103,98]});
});

test('ruler resolves the DFF latch width, spacing and mirrored TG edges at different zooms',()=>{
  const [master,slave]=layouts.hier_dff.placements;
  const rects=[bounds(master,layouts),bounds(slave,layouts)];
  const fb=shapesOf(master,layouts).frames.find(a=>a.name==='XFB');
  assert.deepEqual(fb.box,[2480,21,2800,1320]);
  for(const k of [.12,1,8]){
    const edge=x=>rulerPoint([x+1/k,1319],rects,6/k).point;
    assert.equal(measure(edge(600),edge(3000)).distance,'24.00');
    assert.equal(measure(edge(3000),edge(3360)).distance,'3.60');
    assert.deepEqual(rulerPoint([2480-1/k,600],[fb.box],6/k).point,[2480,600]);
  }
});

test('orthogonal paths use square end caps and retain exact odd widths',()=>{
  const p=extendPath([[-100,0]],[20,-80]);
  assert.deepEqual(p,[[-100,0],[20,0],[20,-80]]);
  assert.deepEqual(extendPath([[-100,0]],[20,-80],true),[[-100,0],[-100,-80],[20,-80]]);
  assert.deepEqual(extendPath(p,[20,-80]),p);
  assert.deepEqual(compactPath([[0,0],[2,0],[10,0],[10,-1]]),[[0,0],[10,0],[10,-1]]);
  assert.deepEqual(compactPath([[0,0],[2,0],[1,0]]),[[0,0],[2,0],[1,0]]);
  assert.equal(pathLength(p),200);
  const path={points:p,layer:'metal1',width:15};
  assert.deepEqual(pathRects(path),[['metal1',-107,-7,28,8],['metal1',13,-87,28,8]]);
  assert.throws(()=>checkPath({...path,width:0}));
  assert.throws(()=>checkPath({...path,points:[[0,0],[0,20000]]}));
});

test('paths can be copied, moved, corner-stretched and deleted as units',()=>{
  const inv=drawing('path_inv'),p=inv.paths[0],before=structuredClone(inv);
  const clip=clipboard(inv,[ref('paths',0)],'layout');
  assert.deepEqual(clip.anchor,[80,200]);
  const placed=paste(inv,clip,50,50);
  moveItems(inv,placed,10,-10,false);
  assert.deepEqual(inv.paths.at(-1).points,[[140,240],[140,90],[340,90]]);
  assert.deepEqual(resize('paths',p,1,[110,60]).points,[[110,200],[110,60],[280,60]]);
  assert.deepEqual(resize('paths',p,0,[110,260]).points,[[80,260],[80,50],[280,50]]);
  assert.equal(resize('paths',p,1,[280,50]),null);
  removeItems(inv,placed);
  assert.deepEqual(inv,before);
  const dest=cell();
  paste(dest,clip,0,0);
  assert.deepEqual(dest.paths,[p]);
});

test('path snaps to matching MOS ports and existing bends in layout coordinates',()=>{
  const lib={nmos:drawing('nmos'),pmos:drawing('pmos')},inv=drawing('path_inv');
  const ports=inv.placements.flatMap(i=>portsOf(i,lib));
  assert.deepEqual(pathPin([150,462],2,ports,inv.paths,'metal1'),[150,460]);
  assert.deepEqual(pathPin([150,342],2,ports,inv.paths,'metal1'),[150,340]);
  assert.deepEqual(pathPin([280,52],2,[],inv.paths,'metal1'),[280,50]);
  assert.equal(pathPin([150,460],2,ports,inv.paths,'metal2'),null);
  assert.equal(pathPin([160,464],2,ports,inv.paths,'metal1'),null);
});

test('near-axis clicks avoid tiny jogs, Shift locks an axis and Alt preserves grid clicks',()=>{
  assert.deepEqual(pathPoint([101,51],[100,0],2),[100,51]);
  assert.deepEqual(pathPoint([98,27],[0,0],2,true),[98,0]);
  assert.deepEqual(pathPoint([101,51],[100,0],2,false,true),[101,51]);
  assert.deepEqual(pathPoint([102,6],[0,0],2),[102,6]);
});

test('routing follows same-layer edges through bends and cuts, never a corner or a bare crossing',()=>{
  const cell={rects:[['metal1',0,0,100,40],['metal1',100,0,120,70],['metal1',120,70,160,110],
    ['metal2',40,-100,80,100]],labels:[['A','metal1',10,20],['B','metal2',50,90],['C','metal1',130,80]]};
  const graph=layoutNets(cell);
  const at=(layer,x,y)=>graph.probe([],[],[layer,x,y]).source;
  assert.deepEqual(graph.shorts,[]);
  assert.equal(at('metal1',110,50),at('metal1',50,10));
  assert.equal(at('metal1',130,90).name,'C');
  assert.equal(at('metal2',50,10).name,'B');
  const via={type:'via1',x:60,y:20,rows:1,cols:1};
  const draft=graph.probe([],[via]);
  assert.equal(draft.source.name,'A');
  assert.equal(draft.conflicts[0].to.name,'B');
  assert.equal(draft.conflicts[0].layer,'metal2');
  assert.equal(layoutNets({...cell,vias:[via]}).shorts.length,1);
  const connected=layoutNets({...cell,labels:cell.labels.slice(0,1),vias:[via]});
  assert.equal(connected.probe([],[],['metal2',60,-80]).source.name,'A');
  assert.equal(connected.shorts.length,0);
});

test('short detection uses square caps, preserves the start net and does not alter cell data',()=>{
  const c={rects:[['metal1',0,0,50,40],['metal1',150,0,200,40]],
    labels:[['IN','metal1',20,20],['OUT','metal1',180,20]]};
  const saved=JSON.stringify(c),g=layoutNets(c);
  const route=x=>g.probe([{layer:'metal1',width:20,points:[[180,20],[x,20]]}]);
  assert.deepEqual(route(61).conflicts,[]);
  const {source,conflicts}=route(60);
  assert.equal(source.name,'OUT');assert.equal(conflicts[0].to.name,'IN');
  assert.deepEqual(conflicts[0].box,[50,10,50,30]);
  assert.equal(conflicts[0].uncertain,false);
  assert.deepEqual(route(120).conflicts,[]);
  assert.equal(JSON.stringify(c),saved);
  const blank=layoutNets({...c,labels:[]});
  const p={layer:'metal1',width:20,points:[[180,20],[30,20]]};
  assert.equal(blank.probe([p]).conflicts[0].uncertain,true);
  assert.equal(layoutNets({...c,paths:[p]}).shorts.length,1);
  const withStub=layoutNets({...c,rects:[...c.rects,['metal1',230,0,270,40]]});
  const mixed=withStub.probe([{...p,points:[[250,20],[30,20]]}]);
  assert(mixed.conflicts.some(g=>!g.uncertain&&g.from.name==='OUT'&&g.to.name==='IN'));
});

test('automatic stacks check every intermediate metal and preserve the first net across layers',()=>{
  const c={rects:[['metal1',0,0,50,40],['metal3',118,0,150,40],['metal5',320,0,500,40]],
    labels:[['A','metal1',20,20],['B','metal3',130,20],['C','metal5',450,20]]};
  const draft=new PathDraft();
  draft.extend([20,20]);draft.extend([100,20]);draft.switchLayer('metal1',20,'metal5');draft.extend([300,20]);
  const {paths,vias}=draft.finish({},'metal5',200);
  const result=layoutNets(c).probe(paths,vias);
  assert.equal(result.source.name,'A');
  assert.deepEqual(result.conflicts.map(i=>[i.to.name,i.layer]),[['B','metal3'],['C','metal5']]);
  assert.equal(layoutNets({...c,labels:[c.labels[0]],paths,vias}).probe([],[],['metal5',460,20]).source.name,'A');
});

test('unrouted mirrored instance ports share schematic intent across transformed layouts',()=>{
  const layouts={unit:{rects:[['metal1',0,0,40,40]],labels:[['A','metal1',20,20]]}};
  const symbols={unit:{ports:[{name:'A',x:10,y:0}]}};
  const c={pins:[['D',0,0]],wires:[[0,0,10,0],[10,0,90,0]],instances:[
    {cell:'unit',name:'X1',x:0,y:0},{cell:'unit',name:'X2',x:100,y:0,flip:true}],
    placements:[{cell:'unit',name:'X1',x:0,y:0},{cell:'unit',name:'X2',orient:'R90',x:200,y:0}]};
  const g=layoutNets(c,layouts,symbols);
  const route={layer:'metal1',width:20,points:[[20,20],[180,20]]};
  const {source,conflicts}=g.probe([route]);
  assert.equal(source.name,'D');assert.equal(source.shapes.length,4);
  assert.deepEqual(conflicts,[]);
  const internal=layoutNets({...c,pins:[]},layouts,symbols);
  assert.equal(internal.probe([route]).source.name,'X1.A');
  assert.deepEqual(internal.probe([route]).conflicts,[]);
  const [air]=internal.flightLines();
  assert.deepEqual([air.from.name,air.from.x,air.to.name,air.to.x],['X1.A',20,'X2.A',180]);
  assert.deepEqual(layoutNets({...c,paths:[route]},layouts,symbols).flightLines(),[]);
});

test('flight lines link only disconnected schematic terminals and follow routing or removal',()=>{
  const c=drawing('path_inv'),layouts={nmos:drawing('nmos'),pmos:drawing('pmos')};
  const mos=sign=>({ports:[{name:'D',x:0,y:sign*90},{name:'G',x:-110,y:0},
    {name:'B',x:110,y:0},{name:'S',x:0,y:-sign*90}]});
  const symbols={nmos:mos(-1),pmos:mos(1)};
  const links=cell=>layoutNets(cell,layouts,symbols).flightLines();
  const before=JSON.stringify(c);
  assert.deepEqual(links(c),[]);
  assert.equal(links({...c,paths:[]}).length,8);
  const rest=c.paths.filter((p,i)=>i!==4);
  const open=links({...c,paths:rest});
  assert.deepEqual(open.map(e=>[e.net.name,e.from.name,e.to.name]),
    [['OUT','OUT','XN.D'],['OUT','OUT','XP.D']]);
  const half={layer:'metal1',width:40,points:[[220,200],[220,400]]};
  assert.equal(links({...c,paths:[...rest,half]}).length,1);
  assert.equal(JSON.stringify(c),before);
});

const lvsRow=values=>({cells:['design','design'],nets:[4,4],badNets:[],badDevices:[],properties:[],pins:[],...values});
function diagnose(c,result){
  const layouts={nmos:drawing('nmos'),pmos:drawing('pmos')};
  const mos=sign=>({ports:[{name:'D',x:0,y:sign*90},{name:'G',x:-110,y:0},
    {name:'B',x:110,y:0},{name:'S',x:0,y:-sign*90}]});
  const m=connections(c,layouts,{nmos:mos(-1),pmos:mos(1)});
  return lvsDebug(c,layouts,m,result).issues
}

test('LVS locates each open pair, handles short contacts, and never guesses from net counts',()=>{
  const c=drawing('path_inv');
  const result={match:false,debug:[lvsRow({nets:[4,5],badNets:[[['OUT'],['XP/D','XN/D']]]})]};
  assert.deepEqual(diagnose(c,result).map(i=>i.type),['Net']);
  const path=c.paths.splice(4,1)[0],before=JSON.stringify(c);
  const opens=diagnose(c,result);
  assert.deepEqual(opens.map(i=>i.type),['Open','Open']);
  assert.deepEqual(opens[0].ids,['pin:OUT']);
  assert.equal(opens[0].edge[1].name,'XN.D');
  assert.match(opens[1].evidence,/XP\/D/);
  assert.equal(JSON.stringify(c),before);
  assert.deepEqual(diagnose(c,{...result,match:true}),[]);
  c.paths.push(path);
  c.rects.push(['metal1',10,380,300,420]);
  const shorts=diagnose(c,{match:false,debug:[lvsRow({badNets:[[['OUT','IN'],['IN']]]})]});
  assert.ok(shorts.length&&shorts.every(i=>i.type==='Short'&&i.box.length===4));
  assert.deepEqual(shorts[0].ids.sort(),['pin:IN','pin:OUT'])
});

test('LVS property rows target only an unambiguous gate using physical dimensions',()=>{
  const c=cell(),p=c.devices[0];p.w=1.5;
  const pair=[{name:'sky130_fd_pr__pfet_01v8M1',values:[['W','1.5']]},
    {name:'sky130_fd_pr__pfet_01v81',values:[['W','3.0']]}];
  const result={match:false,debug:[lvsRow({properties:[pair]})]};
  const [issue]=diagnose(c,result);
  assert.deepEqual(issue.ids,['devices:M1']);
  assert.deepEqual(issue.box,[94,385,245,685]);
  c.devices.push({...p,x:460});
  assert.equal(diagnose(c,result)[0].box,undefined);
  result.debug[0].cells=['hc_inv','hc_inv'];
  assert.deepEqual(diagnose(c,result)[0].ids,[])
});

test('LVS distinguishes instance counts, preflight pin errors and unmatched electrical pins',()=>{
  const c=drawing('path_inv'),n=c.placements.pop();
  const diff=badDevices=>diagnose(c,{match:false,debug:[lvsRow({badDevices})]})[0];
  const missing=diff([[['hc_nmosN/sky130_fd_pr__nfet_01v8M1'],[]]]);
  assert.deepEqual(missing.ids,['instances:XN']);
  assert.equal(missing.box,undefined);
  c.placements.push(n,{...n,name:'XEx',x:1000});
  const extra=diff([[[],['hc_nmosXEx']]]);
  assert.deepEqual(extra.ids,['placements:XEx']);
  assert.ok(extra.box);
  const pin=diagnose(c,{match:false,debug:[lvsRow({pins:[['IN','']]})]})[0];
  assert.deepEqual(pin.ids,['pin:IN']);
  assert.deepEqual(pin.box,[10,400,10,400]);
  c.labels.shift();
  assert.equal(diagnose(c,{error:'핀 불일치'})[0].type,'Pin');
  assert.deepEqual(diagnose(c,{error:'추출 실패'}),[])
});

test('LVS separates aggregate width from per-finger parameters, including a matching total',()=>{
  const c=drawing('finger_inv'),p=c.placements[0];
  p.params.nf=4;
  const m={parts:[{name:'XP',kind:'pmos',key:'instances',i:0,id:'instances:XP',placed:0}],opens:[],shorts:[]};
  const pair=[{name:'hc__pmos_w160_l18_f3P/sky130_fd_pr__pfet_01v8M1',values:[['W','4.800000000000001']]},
    {name:'hc__pmos_w160_l18_f4XP/sky130_fd_pr__pfet_01v80',values:[['W','6.4']]}];
  const result={match:false,debug:[lvsRow({properties:[pair]})]};
  const {issues}=lvsDebug(c,{},m,result);
  assert.equal(issues.length,1);
  assert.deepEqual(issues[0].ids,['instances:XP']);
  assert.match(issues[0].hint,/nf 3.*nf 4/);
  assert.equal(issues[0].sub,'W 4.8 ↔ W 6.4');
  p.params.w=1.2;
  const pass={match:true,debug:[lvsRow({})]};
  assert.match(lvsDebug(c,{},m,pass).issues[0].sub,/일치/);
  assert.equal(pass.match,true);
  p.params={...c.instances[0].params,bodyContact:false};
  assert.deepEqual(lvsDebug(c,{},m,pass).issues,[])
});
test('multi-terminal flights use the nearest pair of pins on separate islands without cycles',()=>{
  const symbols={pad:{ports:[{name:'A',x:0,y:0}]}};
  const layouts={pad:{labels:[['A','metal1',0,0]],rects:[['metal1',-10,-10,10,10]]}};
  const c={instances:[],placements:[],wires:[],rects:[['metal1',0,-10,500,10]]};
  for(const [i,x] of [0,500,600,800].entries()){
    const item={cell:'pad',name:'X'+i,y:0};
    c.instances.push({...item,x:i*100});c.placements.push({...item,x});
    if(i)c.wires.push([(i-1)*100,0,i*100,0]);
  }
  const graph=layoutNets(c,layouts,symbols);
  assert.deepEqual(graph.flightLines().map(e=>[e.from.x,e.to.x]),[[500,600],[600,800]]);
  assert.equal(graph.flightLines(),graph.flightLines());
  assert.deepEqual(layoutNets({...c,wires:[]},layouts,symbols).flightLines(),[]);
  assert.deepEqual(layoutNets({...c,instances:[]},layouts,symbols).flightLines(),[]);
  assert.deepEqual(layoutNets({...c,placements:c.placements.slice(0,2)},layouts,symbols).flightLines(),[]);
});

test('a short across a continuous net must not cause a false flight or erase the conflict',()=>{
  const symbols={pad:{ports:[{name:'T',x:0,y:0}]}};
  const layouts={pad:{labels:[['T','metal1',0,0]],rects:[]}};
  const c={instances:[{cell:'pad',name:'X1',x:100,y:0}],placements:[{cell:'pad',name:'X1',x:200,y:0}],
    pins:[['CLK',0,0],['Q',100,100]],wires:[[0,0,100,0]],labels:[['CLK','metal1',0,0],['Q','metal1',100,100]],
    rects:[['metal1',-10,-10,80,10],['metal1',120,-10,210,10]]};
  assert.equal(layoutNets(c,layouts,symbols).flightLines().length,1);
  c.rects.unshift(['metal1',80,-10,120,110]);
  const g=layoutNets(c,layouts,symbols);
  assert.deepEqual(g.flightLines(),[]);
  assert(g.shorts.length);
  for(const [name,...point] of c.labels)assert.equal(g.probe([],[],point).source.name,name);
  assert.equal(g.probe([],[],['metal1',200,0]).source.name,'CLK');
});

test('a crossing between layers stays open until a via joins both pads, even at identical XY',()=>{
  const symbols={pad:{ports:[{name:'T',x:0,y:0}]}};
  const layouts={pad:{labels:[['T','metal2',0,0]],rects:[['metal2',-20,-100,20,100]]}};
  const c={instances:[{cell:'pad',name:'X1',x:100,y:0}],placements:[{cell:'pad',name:'X1',x:0,y:0}],
    pins:[['A',0,0]],wires:[[0,0,100,0]],labels:[['A','metal1',0,0]],rects:[['metal1',-100,-20,100,20]]};
  const links=()=>layoutNets(c,layouts,symbols).flightLines();
  assert.equal(links().length,1);
  c.vias=[{type:'via1',x:0,y:0,rows:1,cols:1}];
  assert.equal(links().length,0);
  c.vias[0].type='via2';
  assert.equal(links().length,1);
});

test('coincident schematic terminals work without a separate wire, unrelated placements stay out',()=>{
  const item={cell:'pad',name:'X1',x:0,y:0},peer={...item,name:'X2'};
  const symbols={pad:{ports:[{name:'P',x:0,y:0}]}};
  const layouts={pad:{labels:[['P','metal1',0,0]],rects:[['metal1',-10,-10,10,10]]}};
  const c={instances:[item,peer],placements:[item,{...peer,x:300},{...item,name:'X3',x:150}]};
  const lines=layoutNets(c,layouts,symbols).flightLines();
  assert.equal(lines.length,1);
  assert.deepEqual([lines[0].from.name,lines[0].to.name],['X1.P','X2.P']);
});

test('MOS terminals keep gate, source and drain independent, including layoutName mappings',()=>{
  const layouts={nmos:drawing('nmos'),pmos:drawing('pmos')};
  for(const kind of ['nmos','pmos']){
    const y=kind==='pmos'?30:-30;
    const c={devices:[{kind,x:0,y:0,layoutName:'X1'}],placements:[{name:'X1',cell:kind,x:0,y:0}],
      pins:[['OUT',20,y],['IN',-20,0],['S',20,-y],['B',20,0]]};
    const g=layoutNets(c,layouts);
    assert.equal(g.shorts.length,0);
    const [line]=layoutNets({...c,labels:[['OUT','metal1',500,300]]},layouts).flightLines();
    assert.equal(line.to.name,'X1.D');assert.equal(line.net.name,'OUT');
    for(const [pin,...site] of layouts[kind].labels){
      const name={G:'IN',D:'OUT'}[pin]||pin;
      assert.equal(g.probe([],[],site).source.name,name);
    }
  }
});

test('live spacing uses exact edges, Euclidean corners, layer and wide-metal limits',()=>{
  for(const [layer,min] of Object.entries({poly:21,locali:17,metal1:14,metal2:14,metal3:30,metal4:30,metal5:160,
    polycont:17,viali:19,via1:6,via2:12,via3:8,via4:42})){
    const a=[layer,-60,-60,0,0];
    assert.equal(spacingGap(a,[layer,min,-60,200,0]),undefined);
    const g=spacingGap(a,[layer,min-1,-60,200,0]);
    assert.equal(g.distance,min-1);assert.equal(g.min,min);
    assert.deepEqual(g.box,[0,-60,min-1,0]);
  }
  const a=['metal1',0,0,100,100];
  assert.equal(spacingGap(a,['metal2',110,0,150,100]),undefined);
  assert.equal(spacingGap(a,['metal1',110,110,150,160]),undefined);
  assert.equal(spacingGap(a,['metal1',110,109,150,160]).distance,Math.sqrt(181));
  assert.equal(spacingGap(a,['metal1',100,0,160,100]),undefined);
  assert.equal(spacingGap(a,['metal1',85,45,160,100]),undefined);
  assert.equal(spacingGap(a,['metal1',100,100,160,160]).distance,0);
  assert.equal(spacingGap(a,['metal1',120,0,420,500]),undefined);
  assert.equal(spacingGap(a,['metal1',120,0,421,500]).min,28);
});

test('live spacing checks metal rectangles even without paths or vias, including inside a child',()=>{
  const c=drawing('inv');
  assert.deepEqual(spacingChecker(c)(),[]);
  c.rects.push(['metal1',243,354,414,681]);
  const [gap]=spacingChecker(c)();
  assert.deepEqual([gap.layer,gap.distance,gap.min,gap.box],['metal1',5,14,[238,354,243,597]]);
  const placed={rects:[],placements:[{cell:'inv',x:760,y:0}]};
  assert.deepEqual(spacingChecker(placed,{inv:c})()[0].box,[998,354,1003,597]);
  c.rects.at(-1)[1]=252;
  assert.deepEqual(spacingChecker(c)(),[]);
});

test('live spacing tracks pads on both sides, array cuts and automatic via stacks',()=>{
  const v={type:'via1',x:0,y:0,rows:1,cols:1};
  const check=spacingChecker({rects:[['metal1',30,-50,100,50],['metal2',-50,35,50,65]]});
  assert.deepEqual(check([], [v]).map(g=>[g.layer,g.distance]),[['metal1',8],['metal2',13]]);
  const cuts=spacingChecker({rects:[],vias:[{...v,cols:2}]});
  assert.deepEqual(cuts([], [v]),[]); // even array reused at its centre
  assert.deepEqual(cuts([], [{...v,x:59}]),[]);
  assert.deepEqual(cuts([], [{...v,x:58}]).map(g=>[g.layer,g.distance]),[['via1',5]]);
  const stack=viaStack('metal1','metal5',[0,0]);
  const m5=spacingChecker({rects:[['metal5',259,-100,500,100]]});
  assert.equal(m5([],stack)[0].distance,159);
  assert.deepEqual(m5([],stack.slice(0,-1)),[]);
  assert.deepEqual(spacingChecker({rects:[]})([],stack),[]);
});

test('path preview includes bends, previous legs, saved paths and the open portions of gaps',()=>{
  const wire={layer:'metal1',width:20,points:[[0,0],[300,0]]};
  const check=spacingChecker({rects:[],paths:[wire]});
  const parallel={...wire,points:[[0,30],[300,30]]};
  assert.deepEqual(check([parallel])[0].box,[-10,10,310,20]);
  assert.deepEqual(check([{...parallel,width:12}]),[]);
  const bridge={...wire,points:[[100,0],[100,30]]};
  assert.deepEqual(check([parallel,bridge]).map(g=>g.box),[[-10,10,90,20],[110,10,310,20]]);
  const committed=spacingChecker({rects:[],paths:[wire,parallel]});
  assert.equal(committed().length,1);
  assert.deepEqual(committed([{...wire,points:[[0,15],[300,15]]}]),[]);
  assert.equal(committed().length,1);
  const loop={...wire,points:[[0,0],[300,0],[300,30],[0,30]]};
  assert.deepEqual(spacingChecker({rects:[]})([loop])[0].box,[-10,10,290,20]);
});

test('spacing includes rotated child geometry, regardless of the displayed hierarchy depth',()=>{
  const lib={leaf:{rects:[['metal3',0,0,300,60]]},
    mid:{rects:[],placements:[{cell:'leaf',x:0,y:50,orient:'R90'}]}};
  const check=spacingChecker({rects:[],placements:[{cell:'mid',x:100,y:0}]},lib);
  const wire={layer:'metal3',width:31,points:[[140,100],[140,300]]};
  assert.deepEqual(check([wire])[0].box,[100,85,125,316]);
  assert.deepEqual(check([{...wire,layer:'metal4'}]),[]);
});

test('via stacks follow the SKY130A layer order in either direction',()=>{
  assert.deepEqual(viaStack('metal1','metal2',[9,7]),[{type:'via1',x:9,y:7,rows:1,cols:1}]);
  assert.deepEqual(viaStack('metal2','poly',[0,0]).map(v=>v.type),['via1','viali','polycont']);
  assert.deepEqual(viaStack('locali','metal2',[0,0]).map(v=>v.type),['viali','via1']);
  assert.deepEqual(viaStack('poly','poly',[0,0]),[]);
  assert.throws(()=>viaStack('locali','nwell',[0,0]));
  assert.deepEqual(['poly','locali','metal1','metal2'].map(defaultVia),['polycont','viali','via1','via1']);
});

test('stepping through routing layers and skipping directly to M5 produce one stack per vertex',()=>{
  const layers=['poly','locali','metal1','metal2','metal3','metal4','metal5'];
  for(const [i,layer] of layers.entries()){
    assert.equal(adjacentLayer(layer,1),layers[i+1]);
    assert.equal(adjacentLayer(layer,-1),layers[i-1]);
    assert.ok(defaultWidths[layer]>=minWidths[layer]);
  }
  assert.deepEqual(layers.slice(-3).map(defaultVia),['via2','via3','via4']);
  const d=new PathDraft();
  d.extend([0,0]);d.extend([100,0]);
  for(let i=2;i<6;i++)d.switchLayer(layers[i],defaultWidths[layers[i]],layers[i+1]);
  d.extend([100,400]);d.switchLayer('metal5',200,'metal1');d.extend([500,400]);
  const {paths,vias}=d.finish({},'metal1',45);
  assert.deepEqual(paths.map(p=>[p.layer,p.width]),[['metal1',40],['metal5',200],['metal1',45]]);
  assert.deepEqual(vias.map(v=>v.type),['via1','via2','via3','via4','via4','via3','via2','via1']);
  assert.deepEqual(vias.map(v=>v.y),[0,0,0,0,400,400,400,400]);
  assert.equal(d.finish({vias},'metal1',45).vias.length,0);
});

test('Via4 arrays have larger pitch and pads than Via3, even on their shared M4 layer',()=>{
  const v={type:'via4',x:0,y:0,rows:1,cols:2};
  assert.deepEqual(viaRects(v),[['metal4',-150,-60,150,60],['metal5',-190,-100,190,100],
    ['via4',-149,-59,-31,59],['via4',31,-59,149,59]]);
  assert.deepEqual(viaBounds(v),[-190,-100,190,100]);
  assert.deepEqual(viaRects({...v,type:'via3'})[1],['metal4',-50,-25,50,25]);
  assert.throws(()=>checkVia({...v,x:19811}));
});

test('via arrays have centred pads, a fixed pitch and individually painted cuts',()=>{
  const v={type:'via1',x:120,y:-60,cols:2,rows:1};
  assert.deepEqual(viaRects(v),[['metal1',73,-82,167,-38],['metal2',73,-82,167,-38],
    ['via1',81,-74,109,-46],['via1',131,-74,159,-46]]);
  assert.deepEqual(viaBounds({...v,type:'polycont'}),[68,-87,172,-33]);
  for(const bad of [{rows:0},{cols:9},{cols:1.1},{x:20000},{type:'metal2'}])
    assert.throws(()=>checkVia({...v,...bad}));
  const c={vias:[v],rects:[]};
  assert.deepEqual(newVias(c,[v]),[]);
  assert.deepEqual(newVias(c,[v],0),[v]);
  assert.deepEqual(newVias(c,[{...v,cols:1}]),[]);
  assert.deepEqual(newVias(c,[{...v,cols:1,x:95}]),[]);
  assert.throws(()=>newVias(c,[{...v,x:170}]));
  assert.deepEqual(newVias({rects:viaRects(v)},[v]),[]);
});

test('a multilayer route preserves per-section widths and is pending until finish',()=>{
  const draft=new PathDraft(),cell={rects:[]};
  draft.switchLayer('metal2',44,'metal1');
  assert.equal(draft.legs.length,0);
  draft.extend([0,0]);draft.extend([120,0]);
  draft.switchLayer('metal1',40,'metal2');
  draft.extend([120,200]);draft.switchLayer('metal2',65,'metal1');
  draft.extend([240,200]);
  const {vias,paths}=draft.finish(cell,'metal1',55);
  assert.deepEqual(cell,{rects:[]});
  assert.deepEqual(paths.map(p=>[p.layer,p.width]),[['metal1',40],['metal2',65],['metal1',55]]);
  assert.deepEqual(vias.map(v=>[v.type,v.x,v.y]),[['via1',120,0],['via1',120,200]]);
  assert.deepEqual(draft.finish({...cell,vias},'metal1',55).vias,[]);
  draft.back();
  assert.equal(draft.finish(cell,'metal1',55).paths.length,2);
  assert.equal(draft.back().width,65);
  assert.deepEqual(draft.last,[120,200]);
  assert.equal(draft.vias('metal2').length,1);
});

test('a switch on the first point can be revised without empty paths or orphan vias',()=>{
  const d=new PathDraft(),c={rects:[]};
  d.extend([50,30]);d.switchLayer('metal1',40,'metal2');
  assert.throws(()=>d.finish(c,'metal2',44));
  d.switchLayer('metal2',44,'poly');
  assert.deepEqual(d.vias('poly').map(v=>v.type),['viali','polycont']);
  d.switchLayer('poly',15,'metal1');
  assert.equal(d.legs.length,0);
  d.switchLayer('metal1',40,'metal2');d.extend([50,200]);
  assert.equal(d.finish(c,'metal2',44).paths.length,1);
  d.back();d.back();d.back();
  assert.equal(d.started,false);
});

test('via snaps to crossing paths, copies as one object and honours cut selection',()=>{
  const paths=[{layer:'metal1',points:[[0,100],[300,100]]},{layer:'metal2',points:[[60,0],[60,400]]}];
  assert.deepEqual(viaSnap([62,97],2,paths,['metal1','metal2']),[60,100]);
  assert.deepEqual(viaSnap([62,97],2,paths,['metal2']),[60,97]);
  const via={type:'via1',x:60,y:100,rows:2,cols:3};
  const c={vias:[via]},selection=[ref('vias',0)],clip=clipboard(c,selection,'layout');
  assert.deepEqual(clip.anchor,[60,100]);
  assert.throws(()=>paste(c,clip,0,0));
  assert.throws(()=>moveItems(c,selection,20000,0,false));
  assert.equal(c.vias.length,1);
  assert.equal(c.vias[0].x,60);
  const dest={};
  const added=paste(dest,clip,-10,30);
  moveItems(dest,added,30,10,false);
  assert.deepEqual(dest.vias,[{...via,x:80,y:140}]);
  const filter=new LayerFilter(['via1']);
  filter.setEnabled('unselectable','via1',false);
  assert.deepEqual(filter.filterSelection(c,selection),[]);
  removeItems(dest,added);
  assert.deepEqual(dest.vias,[]);
});

test('MOS input and geometry keys share the 0.01 µm grid and integer finger counts',()=>{
  const p=mosParams({w:1.2,l:.18,nf:4});
  assert.equal(totalWidth(p),'4.80');
  assert.equal(mosKey('nmos',p),'_nmos_w120_l18_f4');
  assert.equal(variant({cell:'nmos'}),'nmos');
  assert.equal(mosParams({w:.42,l:.15}).nf,1);
  for(const d of [p,{w:.42,l:.15,nf:1},{w:10,l:8,nf:16}])assert.ok(validParams(d));
  for(const patch of [{nf:1.1},{nf:0},{nf:17},{w:.419},{l:.155},{w:NaN},{l:9}]){
    assert.ok(!validParams({...p,...patch}))
  }
});

test('contact options have unique keys, keep defaults and round-trip through generation',async()=>{
  const size={w:1.2,l:.18,nf:4},p={...size,bodyContact:false,gateContact:false};
  assert.deepEqual(mosParams({...size,gateContact:true,bodyContact:true}),size);
  assert.equal(mosKey('nmos',p),'_nmos_w120_l18_f4_nb_ng');
  assert.equal(mosKey('pmos',{...size,bodyContact:false}),'_pmos_w120_l18_f4_nb');
  assert.equal(mosKey('pmos',{...size,gateContact:false}),'_pmos_w120_l18_f4_ng');
  assert(!validParams({...p,gateContact:0}));assert(!validParams({...p,bodyContact:'off'}));
  const c={devices:[{kind:'nmos',x:10,y:20,...p}],rects:[],labels:[],pins:[]};
  const lib={nmos:drawing('nmos')};
  const plan=await generateLayout(c,lib,'lab',async(kind,params)=>{
    assert.equal(kind,'nmos');assert.deepEqual(params,p);
    return {rects:[['ndiff',48,150,684,270]],labels:[]}
  });
  const a=plan.next;
  assert.deepEqual(a.placements[0].params,p);
  retuneMOS(a,'placements',0,size,{...lib,...plan.variants});
  assert.deepEqual(mosParams(a.devices[0]),size);
  assert.equal(a.devices[0].bodyContact,undefined);
  assert.equal(a.devices[0].gateContact,undefined);
  retuneMOS(a,'devices',0,p,{...lib,...plan.variants});
  assert.deepEqual(a.placements[0].params,p);
  assert.deepEqual((await generateLayout(a,{...lib,...plan.variants},'lab')).warnings,[])
});

test('contact-only changes keep transformed channel and S/D locations fixed in every orientation',()=>{
  const params={w:1,l:.15,nf:1},p={...params,gateContact:false,bodyContact:false};
  const initial=drawing('nmos'),bare={rects:[['ndiff',48,150,252,250]],labels:initial.labels.filter(a=>'DS'.includes(a[0])),
    tapGuide:{type:'psubdiffcont',points:[[80,50]]}};
  const lib={[mosKey('nmos',params)]:initial,[mosKey('nmos',p)]:bare};
  for(const orient of Object.keys(matrices)){
    const old={name:'XN',cell:'nmos',params,x:-30,y:100,orient};
    const c={devices:[],instances:[{name:'XN',cell:'nmos',params}],placements:[{...old}]};
    retuneMOS(c,'placements',0,p,lib);
    const item=c.placements[0];
    assert.deepEqual(portsOf(item,lib),portsOf(old,lib).filter(a=>'DS'.includes(a[0])));
    assert.deepEqual(tapSites(item,lib,'psubdiffcont'),[transform(old,80,50)]);
    assert.deepEqual(tapSites(item,lib,'nsubdiffcont'),[]);
    assert.deepEqual(c.instances[0].params,p)
  }
});

test('bare gate fingers need real poly and a gate contact to reach Metal1',()=>{
  const params={w:1.2,l:.18,nf:3,bodyContact:false,gateContact:false};
  const lib={[mosKey('nmos',params)]:{
    rects:[0,100,200].map(x=>['poly',x-9,0,x+9,210]),
    labels:[['G','poly',0,200],['G2','poly',100,200],['G3','poly',200,200]]
  }};
  const c={devices:[{kind:'nmos',x:0,y:0,layoutName:'XN',...params}],
    placements:[{name:'XN',cell:'nmos',params,x:0,y:0}],rects:[],
    pins:[['IN',-20,0]],labels:[['IN','metal1',0,200]]};
  const g=()=>layoutNets(c,lib);
  assert.equal(g().flightLines().length,3);
  assert.equal(g().probe([],[],['poly',200,200]).source.name,'IN');
  c.paths=[{layer:'poly',width:15,points:[[0,200],[200,200]]}];
  assert.equal(g().flightLines().length,1);
  c.vias=viaDraft({type:'polycont',gateStack:true,rows:1,cols:1},0,200);
  assert.deepEqual(c.vias.map(v=>v.type),['polycont','viali']);
  assert(c.vias.every(v=>!('gateStack' in v)));
  assert.deepEqual(g().flightLines(),[]);assert.deepEqual(g().shorts,[]);
  c.vias.pop();assert.equal(g().flightLines().length,1)
});

test('manual substrate taps include LI, M1 and both cuts without modifying the routing stack',()=>{
  const v={type:'psubdiffcont',x:0,y:0,rows:1,cols:2};
  assert.deepEqual(viaRects(v),[
    ['locali',-48,-23,48,23],['metal1',-47,-22,47,22],['psubdiff',-54,-29,54,29],
    ['psubdiffcont',-35,-10,-15,10],['viali',-35,-10,-15,10],
    ['psubdiffcont',15,-10,35,10],['viali',15,-10,35,10]]);
  assert.deepEqual(viaBounds(v),[-54,-29,54,29]);
  assert.deepEqual(viaMasks({...v,type:'nsubdiffcont'}),['nsubdiff','nsubdiffcont','locali','viali','metal1']);
  assert.deepEqual(viaStack('poly','metal1',[0,0]).map(v=>v.type),['polycont','viali']);
  const c={rects:[],vias:[v],labels:[['VSS','metal1',0,0]]};
  assert.equal(layoutNets(c).probe([],[],['locali',0,0]).source.name,'VSS');
  assert.deepEqual(newVias(c,[{...v,type:'viali'}]),[]);
  assert.throws(()=>newVias({vias:[{...v,type:'viali'}]},[v]));
  const check=spacingChecker(c,{});
  assert.deepEqual(check([],[{...v,y:300}]),[]);
  assert.deepEqual(check([],[{...v,y:85}]),[]);
  assert(check([],[{...v,y:84}]).some(g=>g.layer==='psubdiff'&&g.min===27));
  assert(check([],[{...v,y:38}]).some(g=>g.layer==='viali'&&g.min===19));
  assert(check([],[{...v,y:36}]).some(g=>g.layer==='psubdiffcont'&&g.min===17))
});

test('MOS retuning updates only the paired symbol, retains anchor, and moves actual ports',()=>{
  const p={w:1.3,l:.25,nf:6};
  const lib={nmos:drawing('nmos'),[mosKey('nmos',p)]:{
    rects:[['ndiff',10,20,850,320]],labels:[['G','metal1',123,280]],placements:[]
  }};
  for(const orient of Object.keys(matrices)){
    const c={devices:[],instances:[{name:'Xn',cell:'nmos'}],
      placements:[{name:'XN',...atCorner('nmos',lib,-50,20,orient)}]};
    const clip=clipboard(c,[ref('placements',0)],'layout');
    paste(c,clip,1500,0);
    const copy=structuredClone(c.placements[1]);
    retuneMOS(c,'instances',0,p,lib);
    assert.deepEqual(c.placements[0].params,p);
    assert.deepEqual(c.placements[1],copy);
    const first=c.placements[0];
    assert.deepEqual(bounds(first,lib).slice(0,2),[-50,20]);
    assert.deepEqual(shapesOf(first,lib).rects[0].slice(1),bounds(first,lib));
    assert.deepEqual(portsOf(first,lib),[['G','metal1',...transform(first,123,280)]]);
    const dest={devices:[],instances:[],placements:[]};
    paste(dest,clipboard(c,[ref('placements',0)],'layout'),100,200);
    assert.deepEqual(dest.placements[0].params,p);
    assert.notEqual(dest.placements[0].params,first.params);
    retuneMOS(c,'placements',0,p,lib);
    assert.deepEqual(c.instances[0].params,p);
    assert.notEqual(c.instances[0].params,first.params)
  }
});

test('linking a primitive MOS to a placement survives edits and is removed on copy or deletion',()=>{
  const p={w:1.2,l:.18,nf:4},lib={nmos:drawing('nmos'),[mosKey('nmos',p)]:drawing('nmos')};
  const c={devices:[{kind:'nmos',layoutName:'X_M1',w:1,l:.15,x:0,y:0}],
    placements:[{name:'X_M1',...atCorner('nmos',lib,0,0)}]};
  retuneMOS(c,'placements',0,p,lib);
  assert.deepEqual(mosParams(c.devices[0]),p);
  paste(c,clipboard(c,[ref('devices',0)],'sch'),100,0);
  assert.equal(c.devices[1].layoutName,undefined);
  removeItems(c,[ref('placements',0)]);
  assert.equal(c.devices[0].layoutName,undefined);
  assert.deepEqual(mosParams(c.devices[0]),p)
});

test('cell names match the server rules and defaults avoid existing cells',()=>{
  const names=['cell1','Cell2','nand2','NAND2_COPY'];
  for(const name of ['','bad-name','A B','9bad','NAND2','a'.repeat(33)])assert.ok(cellNameError(names,name));
  assert.equal(cellNameError(names,'Nand_2'),'');
  assert.equal(suggestCellName(names),'cell3');
  assert.equal(suggestCellName(names,'nand2'),'nand2_copy2');
  const full='n'.repeat(32),first=suggestCellName([],full);
  assert.equal(first.length,32);
  assert.equal(cellNameError([first],suggestCellName([first],full)),'');
});

test('new cells start blank with independent DC test settings',()=>{
  const source=drawing('finger_inv');
  source.test.bench='dff';
  const blank=cellDraft(source,true,'inv');
  assert.deepEqual(blank,{devices:[],pins:[],wires:[],labels:[],rects:[],test:{...source.test,bench:'dc'}});
  blank.test.load=100;
  assert.notEqual(blank.test.load,source.test.load);
  assert.equal(source.test.bench,'dff')
});

test('clones include current edits, hierarchical MOS parameters and implicit symbol kinds',()=>{
  const source=drawing('finger_inv');
  source.placements[1].params.nf=7;
  const copy=cellDraft(source,false,'inv');
  assert.deepEqual(copy,source);
  copy.placements[1].params.nf=2;
  copy.paths[0].points[0][0]+=100;
  assert.equal(source.placements[1].params.nf,7);
  assert.notDeepEqual(copy.paths,source.paths);
  const inferred=cell();
  delete inferred.symbol;
  assert.deepEqual(cellDraft(inferred,false,'inv').symbol,{kind:'inv'});
  assert.equal(inferred.symbol,undefined)
});

test('cell management counts both schematic and layout users exactly once',()=>{
  const s={a:{children:['inv']},b:{children:[]},c:{children:['inv']}};
  const l={a:{placements:[]},b:{placements:[{cell:'inv'}]},c:{placements:[{cell:'inv'}]}};
  assert.deepEqual(cellUsers('inv',s,l),['a','b','c']);
  assert.deepEqual(cellUsers('tg',s,l),[])
});

test('hiding masks preserves independent selection flags and leaves the design intact',()=>{
  const filters=new LayerFilter(['metal1','poly']);
  const c={rects:[['metal1',0,0,10,10],['poly',0,0,10,10]],
    labels:[['IN','metal1',5,5]],paths:[{layer:'metal1',width:10,points:[[5,5],[15,5]]}]};
  const saved=JSON.stringify(c),under=ref('rects',1);
  const group=[ref('rects',0),ref('labels',0),ref('paths',0),under];
  assert.deepEqual(filters.filterSelection(c,group),group);
  filters.setEnabled('unselectable','metal1',false);
  assert.equal(filters.visible('metal1'),true);
  assert.deepEqual(filters.filterSelection(c,group),[under]);
  filters.setEnabled('hidden','metal1',false);
  filters.setEnabled('hidden','metal1',true);
  assert.equal(filters.selectable('metal1'),false);
  filters.setEnabled('unselectable','metal1',true);
  filters.setEnabled('hidden','poly',false);
  assert.deepEqual(filters.filterSelection(c,group),group.slice(0,3));
  assert.equal(JSON.stringify(c),saved)
});

test('all, isolate and reset work for both nested masks and instance frames',()=>{
  const filters=new LayerFilter(['metal1','poly']);
  const child={cell:'gate',x:5,y:5};
  const lib={gate:{rects:[['metal1',1,1,10,10],['poly',0,0,20,20]]}};
  const c={placements:[child]},all=[ref('placements',0)];
  filters.setEnabled('unselectable',null,false);
  assert.deepEqual(filters.filterSelection(c,all),[]);
  assert.equal(filters.visible(frameLayer),true);
  filters.setEnabled('unselectable',frameLayer,true);
  assert.deepEqual(filters.filterSelection(c,all),all);
  filters.isolate('metal1');
  assert.deepEqual(filters.filterSelection(c,all),[]);
  assert.deepEqual(shapesOf(child,lib).rects.filter(([k])=>filters.visible(k)),[['metal1',6,6,15,15]]);
  assert.equal(filters.selectable('metal1'),false);
  filters.setEnabled('hidden',null,false);
  assert.equal(filters.names.some(k=>filters.visible(k)),false);
  filters.reset();
  assert.ok(filters.names.every(k=>filters.selectable(k)));
  assert.deepEqual(filters.filterSelection(c,all),all)
});
