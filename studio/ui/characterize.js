// This module is also embedded in the downloadable, fully offline report.
const metrics=[
 ['rise','delay','상승 지연','cell_rise'],['fall','delay','하강 지연','cell_fall'],
 ['rise','transition','상승 시간','rise_transition'],['fall','transition','하강 시간','fall_transition']
];
const sides={pre:'회로도',post:'레이아웃',delta:'차이 Δ'};
const fmt=(v,sign=false)=>Number.isFinite(v)?(sign&&v>0?'+':'')+v.toFixed(2):'—';
const arrow=direction=>direction==='rise'?'↑':'↓';
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const caption=(test,dataRamp)=>({dff:'상승 에지 · D 전체 전이 '+dataRamp+' ps',d_latch:'CLK = 1 · 투명 상태',tg:'EN = 1 · ENB = 0',dc:'조합논리'})[test];
export function parseTableAxis(input,field){
 const [lo,hi,axis]=field==='slews'?[5,500,'Slew']:[.1,1000,'Load'];
 const parts=input.trim().split(/[,\s]+/);
 if(parts.length>7||parts.some(s=>!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)))throw Error(axis+' 값을 숫자로 1~7개 입력하세요.');
 const values=parts.map(Number);
 if(values.some(x=>x<lo||x>hi))throw Error(axis+' 범위는 '+lo+' ~ '+hi+'입니다.');
 if(new Set(values).size!==values.length)throw Error(axis+' 값이 중복됩니다.');
 return values.sort((a,b)=>a-b)
}

export function arcValue(data,key,side,metric){
 const [edge,field]=metrics[metric];
 const a=data.pre[key]?.[edge]?.[field],b=data.post?.[key]?.[edge]?.[field];
 if(side==='delta')return Number.isFinite(a)&&Number.isFinite(b)?Number((b-a).toFixed(5)):null;
 return (side==='pre'?a:b)??null
}
export function arcRange(data,side,metric){
 const entries=Object.keys(data.pre).map(k=>[k,arcValue(data,k,side,metric)]).filter(x=>Number.isFinite(x[1]));
 const values=entries.map(x=>x[1]);
 if(!entries.length)return {max:null,min:null,keys:[],count:0};
 const max=Math.max(...values);
 return {max,min:Math.min(...values),keys:entries.filter(x=>x[1]===max).map(x=>x[0]),count:values.length}
}
export function tableComplete(data){
 return !!data?.config&&[data.pre,data.post].filter(Boolean).every(rows=>Object.values(rows).every(p=>!p.error))
}

function color(v,range,delta){
 if(v==null)return '';
 const spread=Math.max(Math.abs(range.min),Math.abs(range.max));
 const ratio=delta?Math.abs(v)/(spread||1):range.max===range.min ? .35 : (v-range.min)/(range.max-range.min);
 const rgb=delta?v<0?'50,119,220':'226,105,44':'25,106,194';
 return `background:rgba(${rgb},${.05+.81*ratio});color:${ratio>.72&&!delta?'white':'#112b48'}`
}

function matrix(data,view,range){
 const {loads,slews}=data.config,{side,metric,key}=view,delta=side==='delta';
 const rows=slews.map((s,i)=>`<tr><th scope="row">${s}</th>${loads.map((l,j)=>{
  const k='r'+i+'c'+j,v=arcValue(data,k,side,metric);
  const txt=fmt(v,delta),title=`${s} ps × ${l} fF · ${v==null?'측정 오류':txt+' ps'}`;
  return `<td><button data-arc-point="${k}" title="${title}" aria-label="${title}" aria-pressed="${key===k}"
   style="${color(v,range,delta)}" class="${v==null?'arc-bad':''}">${txt}</button></td>`
 }).join('')}</tr>`).join('');
 return `<div class="arc-matrix"><div class="arc-heading"><strong>${metrics[metric][3]} (ps)</strong>
  <span class="${range.count<data.config.slews.length*loads.length?'arc-error':''}">유효 ${range.count} / ${slews.length*loads.length}</span></div>
  <div class="arc-axis">출력 부하 · Load (fF) →</div>
  <div class="arc-scroll"><table aria-label="Slew와 Load별 타이밍"><thead><tr><th scope="col">Slew (ps)</th>${loads.map(l=>`<th scope="col">${l}</th>`).join('')}</tr></thead>
  <tbody>${rows}</tbody></table></div>
  <div class="arc-scale"><span>${delta?'감소':'작음'}</span><i class="${delta?'arc-signed':''}"></i><span>${delta?'증가':'큼'}</span>
  <button data-arc-max ${range.count?'':'disabled'}>최대 ${fmt(range.max,delta)} ps ↗</button></div>
  <p>행은 ${data.bench==='dff'?'클록':'입력'} Slew (ps), 열은 외부 부하 (fF)입니다. 숫자를 누르거나 방향키로 이동해 파형을 확인하세요.</p>
  <p>지연은 50% VDD 통과 시각의 차이입니다. 전이 시간은 상승 20 → 80%, 하강 80 → 20% 기준입니다.</p></div>`
}

const palette={pre:'#ffc368',post:'#ff8caa',input:'#62e6d0'};
function plot(data,{side,key,metric}){
 const [edge,field]=metrics[metric],delay=field==='delay';
 const shown=side==='delta'?['pre','post']:[side];
 const vdd=data.config.vdd;
 const bad=shown.filter(s=>data[s][key].error);
 if(bad.length)return '<div class="arc-missing">'+bad.map(s=>sides[s]+' · '+esc(data[s][key].error)).join('<br>')+'</div>';
 const traces=shown.map(s=>data[s][key][edge]),main=traces[0];
 const markers=[...main.input,...traces.flatMap(t=>t.output)],left=Math.min(...markers),right=Math.max(...markers);
 const pad=Math.max(12,(right-left)*.32);
 const start=left-pad,stop=right+pad;
 const x=t=>36+389*(t-start)/(stop-start),y=a=>160-123*a/vdd;
 const line=(x1,y1,x2,y2,c,d='')=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-dasharray="${d}"/>`;
 const label=(x,y,s,c='#acc1d5',anchor='middle')=>`<text x="${x}" y="${y}" fill="${c}" text-anchor="${anchor}">${s}</text>`;
 const dot=(t,f,c)=>`<circle cx="${x(t)}" cy="${y(f*vdd)}" fill="${c}" stroke="#142032" r="3.6"/>`;
 const curve=(e,col,color)=>`<polyline fill="none" stroke="${color}" stroke-width="2.3" stroke-linejoin="round" points="${e.trace.map(r=>x(r[0]).toFixed(2)+','+y(r[col]).toFixed(2)).join(' ')}"/>`;
 let svg='';
 for(const p of [0,20,50,80,100])svg+=line(36,y(vdd*p/100),425,y(vdd*p/100),'#34465b')+label(31,y(vdd*p/100)+4,p+'%',undefined,'end');
 const distance=(stop-start)/5,step=Math.pow(10,Math.floor(Math.log10(distance)));
 const ticks=Math.ceil(distance/step)*step;
 for(let t=Math.ceil(start/ticks)*ticks;t<=stop;t+=ticks){
  svg+=line(x(t),26,x(t),166,t===0?palette.input:'#34465b','3 4')+label(x(t),182,String(Math.round(t)))
 }
 svg+='<g clip-path="url(#arcClip)">'+curve(main,1,palette.input);
 shown.forEach((s,i)=>{svg+=curve(traces[i],2,palette[s])});
 if(delay)svg+=dot(0,.5,palette.input);
 shown.forEach((s,i)=>{
  const ts=traces[i].output,idx=delay?[1]:[0,2];
  for(const j of idx){
   const f=j===1 ? .5 : (j===0)===(edge==='rise') ? .2 : .8;
   svg+=line(x(ts[j]),24,x(ts[j]),165,palette[s],'4 4')+dot(ts[j],f,palette[s])
  }
 });
 svg+='</g>'+label(230,202,esc(data.source)+' '+arrow(main.trigger)+' 50% 기준 시간 (ps)');
 return `<div class="arc-plot"><div><span style="color:${palette.input}">${esc(data.source)} ${arrow(main.trigger)}</span>
  ${shown.map(s=>`<span style="color:${palette[s]}">${esc(data.output)} ${arrow(edge)} · ${sides[s]}</span>`).join('')}</div>
  <svg viewBox="0 0 448 213" role="img" aria-label="입력과 출력 파형"><defs><clipPath id="arcClip"><rect x="36" y="18" width="389" height="150"/></clipPath></defs>${svg}</svg></div>`
}

function detail(data,view){
 const {side,metric,key}=view;
 const [i,j]=key.slice(1).split('c').map(Number);
 const cols=data.post?Object.keys(sides):['pre'];
 const text=metrics.map(([edge,field,title],n)=>
  `<tr class="${metric===n?'arc-selected':''}"><th><button data-arc-metric="${n}">${title}</button></th>${cols.map(s=>
   `<td>${fmt(arcValue(data,key,s,n),s==='delta')}</td>`).join('')}</tr>`).join('');
 return `<div class="arc-detail"><div class="arc-heading"><strong>${data.config.slews[i]} ps × ${data.config.loads[j]} fF</strong>
  <span>${metrics[metric][2]}　<b>${fmt(arcValue(data,key,side,metric),side==='delta')} ps</b></span></div>
  ${plot(data,view)}<table aria-label="선택한 조건"><thead><tr><th>측정 (ps)</th>${cols.map(s=>'<th>'+sides[s]+'</th>').join('')}</tr></thead><tbody>${text}</tbody></table></div>`
}

export function libertyPanel(name,info,dff){
 const url='/download/'+esc(name)+'/';
 const rows=['pre','post'].filter(k=>info?.[k]);
 const ok=rows.map(k=>info[k]).filter(m=>m.status==='verified');
 const links=rows.map(k=>{
  const m=info[k],label=sides[k]+' .lib';
  return m.status==='failed'?'':`<a download href="${url}${k}.lib">${label} ↓</a>`
 }).join('');
 const errors=rows.filter(k=>info[k].status!=='verified').map(k=>sides[k]+' · '+esc(info[k].message));
 const check=ok.length?`<strong>OpenSTA 통과</strong> · ${ok.length}개 표 · 표당 측정점 ${ok[0].grid}개${ok[0].midpoints?' + 보간점 '+ok[0].midpoints+'개':''} · 최대 오차 ${Number(Math.max(...ok.map(m=>m.maxError)).toPrecision(3))} ps`:'';
 const note=dff?'CLK ↑ → Q 지연·전이만 포함 · Setup/Hold 제외':'현재 조건의 입력 → 출력 지연·전이만 포함';
 return `<section class="arc-lib" aria-label="Liberty">
  <div><b>Liberty</b> ${check||(!info?'저장된 측정값으로 생성할 수 있습니다.':'')}
   ${errors.map(msg=>'<div class="arc-error">'+msg+'</div>').join('')}
   <small>${note} · 입력 용량·전력 제외</small></div>
  ${links}${info?'<a download href="'+url+'opensta.zip">검증 ZIP ↓</a>':''}
  <button data-arc-liberty>${info?'다시 검증':'생성 및 검증'}</button></section>`
}

export function mountTable(root,data,name,actions=null){
 const cfg=data.config,paired=!!data.post;
 const view={side:paired?'post':'pre',metric:0,key:''};
 const best=arcRange(data,view.side,0);
 view.key=best.keys[0]||'r0c0';
 function render(){
  const range=arcRange(data,view.side,view.metric);
  const tabs=metrics.map((m,i)=>`<button data-arc-metric="${i}" aria-pressed="${view.metric===i}">${m[2]}<small>${m[3]}</small></button>`).join('');
  const toggle=(paired?Object.keys(sides):['pre']).map(k=>
   `<button data-arc-side="${k}" aria-pressed="${view.side===k}">${sides[k]}</button>`).join('');
  const links=actions?['csv','zip','html'].map(ext=>`<a download href="/download/${esc(name)}/timingtable.${ext}">${ext.toUpperCase()} ↓</a>`).join(''):'';
  root.innerHTML=`<div class="arc-top"><h2 id="arcTitle" tabindex="-1" autofocus>Slew × Load <span>Timing Table</span></h2>
   <div class="arc-source">${toggle}</div>${actions?'<button data-arc-close>닫기</button>':''}</div>
   <div class="arc-info"><b>${esc(name)}</b> · ${esc(data.source)} → ${esc(data.output)} · ${caption(data.bench,data.dataRamp)}${data.bias?' · '+esc(data.bias):''} · ${cfg.corner.toUpperCase()} · ${cfg.vdd} V · ${cfg.temp} °C</div>
   <div class="arc-tabs">${tabs}</div><div class="arc-main">${matrix(data,view,range)}${detail(data,view)}</div>
   ${actions?.verify?libertyPanel(name,actions.liberty,data.bench==='dff'):''}
   <div class="arc-footer">${links}<span>${paired?'Δ = 레이아웃 − 회로도 · LVS 일치 · 기생 C 포함 · 배선 R 제외':'회로도 기준 · 외부 부하 포함'}</span>
    ${actions?'<button data-arc-again>조건 설정 · 다시 실행</button>':'<b>Hongik IC Lab</b>'}</div>`
 }
 function select(key){
  view.key=key;render();
  root.querySelector('[data-arc-point="'+key+'"]').focus({preventScroll:true});
  root.querySelector('[data-arc-point="'+key+'"]').scrollIntoView({block:'nearest',inline:'nearest'})
 }
 root.onclick=e=>{
  const d=e.target.closest('button')?.dataset;
  if(!d)return;
  if(d.arcClose!==undefined)return actions.close();
  if(d.arcLiberty!==undefined)return actions.verify();
  if(d.arcAgain!==undefined)return actions.again();
  if(d.arcPoint)return select(d.arcPoint);
  if(d.arcMax!==undefined)return select(arcRange(data,view.side,view.metric).keys[0]);
  if(d.arcMetric!==undefined)view.metric=Number(d.arcMetric);
  if(d.arcSide)view.side=d.arcSide;
  render();
  const selector=d.arcSide?'[data-arc-side="'+view.side+'"]':'.arc-tabs [data-arc-metric="'+view.metric+'"]';
  root.querySelector(selector).focus({preventScroll:true})
 };
 root.onkeydown=e=>{
  if(!e.target.dataset.arcPoint||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();
  let [i,j]=view.key.slice(1).split('c').map(Number);
  i+=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
  j+=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
  if(i>=0&&i<cfg.slews.length&&j>=0&&j<cfg.loads.length)select('r'+i+'c'+j)
 };
 render()
}
