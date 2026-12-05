(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./stock-entries.js'));
  else root.eventCloseout=factory(root.stockEntries);
})(typeof globalThis==='object'?globalThis:this,function(stockEntries){
  'use strict';
  const unitLabels=new Set(['ml','l','g','kg','piece','bottle','can']);
  const amount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e9;
  const round=v=>Math.round((v+Number.EPSILON)*1e6)/1e6;
  const same=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
  const date=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
  const text=(x,max=300)=>typeof x==='string'&&x.length<=max;
  const key=x=>text(x,100)&&/^[\w-]+$/.test(x);
  const only=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===keys.split(',').sort().join(',');
  const sortable=value=>Array.isArray(value)?value.map(sortable):value&&typeof value==='object'
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sortable(value[key])])):value;
  const equivalent=(a,b)=>JSON.stringify(sortable(a))===JSON.stringify(sortable(b));
  function build(event,catalog,crewInput,stockInput,applyLoose,at){
    if(event.closeout)throw Error('already_closed');
    if(crewInput.length>100||stockInput.length>100)throw Error('too_many_lines');
    const slots=new Set(),stocks=new Set();
    const crew=crewInput.map(({slot,hours})=>{
      const shift=event.staff?.[slot];
      if(!Number.isInteger(slot)||slot<0||!shift||slots.has(slot)||!amount(hours)||hours>168)throw Error('invalid_crew');
      slots.add(slot);
      return {slot,memberId:shift.memberId,name:shift.name,date:shift.shiftDate||shift.date||event.date,start:shift.start||'',end:shift.end||'',hours:round(hours)};
    });
    const stock=stockInput.map(({stockId,taken,returned})=>{
      const item=catalog.find(x=>x.id===stockId);
      if(!item||stocks.has(stockId)||!amount(taken)||taken<=0||!amount(returned)||returned>taken||!unitLabels.has(item.unit))throw Error('invalid_stock');
      taken=round(taken);returned=round(returned);
      if(taken<=0)throw Error('invalid_stock');
      stocks.add(stockId);
      const used=round(taken-returned);
      const applies=Boolean(applyLoose&&item.unitSize===0&&used>0);
      if(applies&&(!amount(item.quantity)||used>item.quantity+1e-8))throw Error('insufficient_stock');
      return {stockId,name:item.name,unit:item.unit,taken:round(taken),returned:round(returned),used,applied:applies,before:applies?item.quantity:null,after:applies?round(item.quantity-used):null};
    });
    if(!crew.length&&!stock.length)throw Error('empty_closeout');
    return {version:1,at,crew,stock};
  }
  function validate(previous,next){
    const oldById=new Map(previous.events.map(e=>[e.id,e]));
    const nextById=new Map(next.events.map(e=>[e.id,e]));
    for(const event of previous.events){
      if(event.closeout&&!equivalent(event.closeout,nextById.get(event.id)?.closeout))return false;
    }
    const added=next.events.filter(e=>e.closeout!==undefined&&!oldById.get(e.id)?.closeout);
    if(added.length>1)return false;
    if(!added.length)return true;
    const event=added[0],old=oldById.get(event.id),record=event.closeout;
    if(!old||!only(record,'version,at,crew,stock')||record.version!==1||!text(record.at,30)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.at)||!Number.isFinite(Date.parse(record.at))||
      !Array.isArray(record.crew)||!Array.isArray(record.stock)||!record.crew.every(x=>only(x,'slot,memberId,name,date,start,end,hours')&&key(x.memberId)&&text(x.name)&&date(x.date)&&text(x.start,5)&&text(x.end,5))||
      !record.stock.every(x=>only(x,'stockId,name,unit,taken,returned,used,applied,before,after')&&key(x.stockId)&&text(x.name)&&typeof x.applied==='boolean'))return false;
    // A closeout cannot also alter the event plan or unrelated inventory.
    const {closeout,...plan}=event;
    if(!equivalent(plan,old))return false;
    let rebuilt;
    try{rebuilt=build(old,previous.stock,record.crew,record.stock,record.stock.some(line=>line.applied),record.at)}catch{return false;}
    if(!equivalent(rebuilt,record))return false;
    const expected=apply(previous.stock,record);
    const actualById=new Map(next.stock.map(item=>[item.id,item]));
    return expected.length===next.stock.length&&expected.every(item=>{
      const actual=actualById.get(item.id);
      if(!actual||!same(item.quantity,actual.quantity))return false;
      const {quantity,...fields}=item,{quantity:ignored,...actualFields}=actual;
      return equivalent(fields,actualFields);
    });
  }
  function apply(catalog,record){
    const deductions=new Map(record.stock.filter(row=>row.applied).map(row=>[row.stockId,row.after]));
    return catalog.map(item=>deductions.has(item.id)?{...stockEntries.reconcile(item,deductions.get(item.id)),quantity:deductions.get(item.id)}:item);
  }
  return {build,validate,apply};
});
