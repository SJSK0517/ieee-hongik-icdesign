// W is the width of ONE finger. Match pcell.key and the editor's 10 nm grid.
export const contactFields=['bodyContact','gateContact'];
export const mosKey=(kind,p)=>'_'+kind+'_w'+Math.round(p.w*100)+'_l'+Math.round(p.l*100)+'_f'+p.nf+
  (p.bodyContact===false?'_nb':'')+(p.gateContact===false?'_ng':'');
// Omit defaults so old cells and their cached PCells retain their identity.
export function mosParams(d){
  const p={w:d.w,l:d.l,nf:d.nf??1};
  for(const k of contactFields)if(d[k]!==undefined&&d[k]!==true)p[k]=d[k];
  return p
}
export const totalWidth=p=>(p.w*(p.nf??1)).toFixed(2);
export const mosLabel=p=>'W '+p.w+'  L '+p.l+'  nf '+(p.nf??1);
export const variant=item=>item.params?mosKey(item.cell,item.params):item.cell;
export const fields=[['w','W / finger (µm)',.42,10,.01],['l','L (µm)',.15,8,.01],['nf','Fingers (nf)',1,16,1]];
export function validParams(p){
  return contactFields.every(k=>p[k]===undefined||typeof p[k]==='boolean')&&
    fields.every(([k,,min,max,step])=>Number.isFinite(p[k])&&p[k]>=min&&p[k]<=max&&
   Math.abs(p[k]/step-Math.round(p[k]/step))<1e-7)
}
export function partner(cell,item,key){
 // A placement imported from a primitive already has a schematic owner.
 if(cell.devices?.some(d=>d.layoutName?.toUpperCase()===item.name.toUpperCase()))return;
 return cell[key==='placements'?'instances':'placements']?.find(a=>
  a.cell===item.cell&&a.name.toUpperCase()===item.name.toUpperCase())
}
export function mosInputs(p){
  const check=(k,name)=>'<label><input type="checkbox" data-mos="'+k+'" '+(p[k]===false?'':'checked')+'>'+name+'</label>';
 return fields.map(([k,label,min,max,step])=>'<label class="field">'+label+
  '<input data-mos="'+k+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" required value="'+p[k]+'"></label>').join('')+
  '<div class="mos-contacts" role="group" aria-label="MOS에 포함할 컨택">'+
  check('bodyContact','바디 컨택')+check('gateContact','게이트 컨택')+'</div>'
}

export function mosPreview(view,colors){
 const rects=view.rects;
 const min=Math.min(...rects.map(r=>r[1])),max=Math.max(...rects.map(r=>r[3]));
 const bottom=Math.min(...rects.map(r=>r[2])),top=Math.max(...rects.map(r=>r[4]));
 const [w,h]=[max-min,top-bottom];
 const order=Object.keys(colors);
 const shapes=[...rects].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])).map(([layer,x,y,u,v])=>
  '<rect x="'+(x-min)+'" y="'+(top-v)+'" width="'+(u-x)+'" height="'+(v-y)+'" fill="'+colors[layer]+
  '" opacity="'+(layer==='nwell'?.2:layer==='metal1'?.58:.85)+'"/>').join('');
 return '<svg aria-label="MOS 레이아웃 미리보기" viewBox="-8 -8 '+(w+16)+' '+(h+16)+'">'+shapes+'</svg>'+
   '<small>'+(w/100).toFixed(2)+' × '+(h/100).toFixed(2)+' µm</small>'
}
