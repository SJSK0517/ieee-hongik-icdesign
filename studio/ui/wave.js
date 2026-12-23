// Each ngspice run uses its own adaptive time steps. Compare at the same
// abscissa, never at matching array indices.
function lowerBound(rows,x){
 let lo=0,hi=rows.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(rows[mid][0]<x)lo=mid+1;else hi=mid
 }
 return lo
}

export function sampleAt(rows,x){
 const i=lowerBound(rows,x);
 if(!i)return rows[0];
 if(i===rows.length)return rows.at(-1);
 const a=rows[i-1],b=rows[i];
 if(b[0]===x)return b;
 const p=(x-a[0])/(b[0]-a[0]);
 return b.map((v,j)=>j?a[j]+(v-a[j])*p:x)
}

export function traces(result,choice){
 const pre=result.sim,post=result.post;
 if(!pre?.tran||!post?.tran||choice==='pre')return {main:pre,postOnly:false};
 if(choice==='post')return {main:post,postOnly:true};
 return {main:pre,other:post,postOnly:false}
}

export function windowFor(max,lo,span){
 span=Math.max(max/300,Math.min(max,span));
 return {lo:Math.max(0,Math.min(max-span,lo)),span}
}

export function zoomWindow(view,max,factor,anchor){
 const span=windowFor(max,0,view.span/factor).span;
 return windowFor(max,view.lo+(view.span-span)*anchor,span)
}

// Count a plateau at the threshold once, at its first sample, and only if
// the next non-equal sample ends up on the other side of the threshold.
export function crossings(rows,col,level){
 const hits=[];
 let previous;
 for(let i=0;i<rows.length;i++){
  const next=rows[i];
  if(next[col]===level)continue;
  if(previous!=null&&(rows[previous][col]<level)!==(next[col]<level)){
   const a=rows[previous],b=rows[previous+1];
   hits.push(a[0]+(b[0]-a[0])*(level-a[col])/(b[col]-a[col]))
  }
  previous=i
 }
 return hits
}

export function atSignal(signal,x){
 const {rows,col}=signal;
 if(x==null||x<rows[0][0]||x>rows.at(-1)[0])return null;
 return sampleAt(rows,x)[col]
}

export function difference(a,b,unit){
 if(a==null||b==null)return null;
 if(unit==='V')return {delta:b-a,unit:'V'};
 const ps=(b-a)*(unit==='ns'?1000:1);
 return {delta:ps,unit:'ps',ghz:ps===0?null:1000/Math.abs(ps)}
}

export function points(rows,col,lo,hi,tx,ty){
 const end=Math.min(rows.length,lowerBound(rows,hi)+2);
 const pairs=[];
 // Retain both extrema per half-pixel, including narrow pulses.
 for(let i=Math.max(0,lowerBound(rows,lo)-1);i<end;){
  const bucket=Math.floor(tx(rows[i][0])*2);
  let min=i,max=i;
  do{
   if(rows[i][col]<rows[min][col])min=i;
   if(rows[i][col]>rows[max][col])max=i;
   i++
  }while(i<end&&Math.floor(tx(rows[i][0])*2)===bucket);
  for(const k of min===max?[min]:[Math.min(min,max),Math.max(min,max)])
   pairs.push(tx(rows[k][0]).toFixed(2)+','+ty(rows[k][col]).toFixed(2))
 }
 return pairs.join(' ')
}

function trigger(data,mid,rising){
 for(let i=1;i<data.length;i++){
  const a=data[i-1],b=data[i];
  if((a[1]<mid)!==(b[1]<mid)&&(b[1]>a[1])===rising)
   return a[0]+(b[0]-a[0])*(mid-a[1])/(b[1]-a[1])
 }
}

export function timingRows(pre,post,vdd){
 if(!post?.tran||!pre?.tran)return [];
 const row=(name,time,a,b)=>({name,time,pre:a,post:b,
  delta:Number.isFinite(a)&&Number.isFinite(b)?+(b-a).toFixed(2):null});
 if(!pre.check)return [
  row('tPHL',trigger(pre.tran,vdd/2,true),pre.tphl,post.tphl),
  row('tPLH',trigger(pre.tran,vdd/2,false),pre.tplh,post.tplh)
 ];
 if(pre.check.bench!=='dff'||!post.check)return [];
 // Use the same capture on both sides. The first edge initializes the flop.
 return [true,false].map(up=>{
  const a=pre.check,b=post.check,key=up?'risePs':'fallPs';
  const i=a.edges.findIndex((_,j)=>j>0&&a.samples[3*j].expected===Number(up)&&
    a.samples[3*(j-1)].expected===Number(!up));
  return row('Q '+(up?'↑':'↓'),a.edges[i],i>0&&a.passed?a[key][0]:null,
    i>0&&b.passed&&b.edges[i]===a.edges[i]?b[key][0]:null)
 })
}

export function timingWindow(row,max){
 if(row?.delta==null||!Number.isFinite(row.time))return;
 const a=row.time+row.pre/1000,b=row.time+row.post/1000;
 const start=Math.min(row.time,a,b),end=Math.max(row.time,a,b);
 const pad=Math.max(.075,(end-start)*.65,max/600);
 const lo=Math.max(0,start-pad);
 return {lo,span:Math.min(max,end+pad)-lo,arrival:[a,b]}
}
