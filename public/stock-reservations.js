(function(root,factory){
  const rules=factory();
  if(typeof module==='object'&&module.exports)module.exports=rules;
  else root.stockReservations=rules;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const conversions={
    ml:['ml',1],cl:['ml',10],l:['ml',1000],'fl oz':['ml',29.5735295625],
    g:['g',1],kg:['g',1000],oz:['g',28.349523125],lb:['g',453.59237]
  };
  const schemaUnits=new Set(['ml','g','piece','bottle','can']);
  const epsilon=1e-8;
  const number=value=>typeof value==='number'&&Number.isFinite(value)?value:0;
  function stockUnit(unit){return Object.hasOwn(conversions,unit)?conversions[unit]:[unit,1]}
  function physical(stock){
    const size=number(stock.unitSize);
    const count=Math.max(0,size>0?number(stock.closed)*size+number(stock.remaining):number(stock.quantity));
    return count*stockUnit(stock.unit)[1];
  }
  function isActive(event,day){return !event.closeout&&typeof event.date==='string'&&(event.brief?.endDate||event.date)>=day}
  function usable(storage,events,day,eventId=''){
    const [unit]=stockUnit(storage.unit);
    let reserved=0,own=0,incompatible=0;
    for(const event of events){
      if(!isActive(event,day))continue;
      for(const row of event.stockReservations||[]){
        if(row.stockId!==storage.id)continue;
        if(row.unit!==unit){incompatible++;continue}
        const qty=number(row.quantity);
        reserved+=qty;
        if(event.id===eventId)own+=qty;
      }
    }
    const present=physical(storage),others=reserved-own;
    return {
      stockId:storage.id,unit,present,reserved,own,others,incompatible,
      available:Math.max(0,present-reserved),
      availableForEvent:Math.max(0,present-others),
      excess:Math.max(0,reserved-present)
    };
  }
  function validate(next,previous,day){
    const stock=new Map(next.stock.map(item=>[item.id,item]));
    const priorEvents=new Map(previous.events.map(event=>[event.id,event]));
    const increases=new Set(), totals=new Map();
    for(const event of next.events){
      const reservations=event.stockReservations;
      if(reservations===undefined)continue;
      if(!Array.isArray(reservations)||reservations.length>100)return {kind:'invalid'};
      const prior=priorEvents.get(event.id);
      const old=new Map((prior?.stockReservations||[]).map(row=>[row.stockId,row]));
      const seen=new Set(), active=isActive(event,day);
      for(const row of reservations){
        if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==3||
          !Object.hasOwn(row,'stockId')||!Object.hasOwn(row,'unit')||!Object.hasOwn(row,'quantity')||
          typeof row.stockId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(row.stockId)||seen.has(row.stockId)||
          !schemaUnits.has(row.unit)||!Number.isFinite(row.quantity)||row.quantity<=0||row.quantity>1e12)return {kind:'invalid'};
        seen.add(row.stockId);
        const item=stock.get(row.stockId),oldRow=old.get(row.stockId);
        const compatible=Boolean(item&&stockUnit(item.unit)[0]===row.unit);
        const sameOrReduced=Boolean(oldRow&&oldRow.unit===row.unit&&row.quantity<=oldRow.quantity+epsilon);
        if(!active&&!sameOrReduced)return {kind:event.closeout?'closed':'past',stockId:row.stockId};
        if(!compatible&&!sameOrReduced)return {kind:'incompatible',stockId:row.stockId};
        if(!active||!compatible)continue;
        const priorActive=prior&&isActive(prior,day);
        const increased=!priorActive||!sameOrReduced;
        if(increased)increases.add(row.stockId);
        totals.set(row.stockId,(totals.get(row.stockId)||0)+row.quantity);
      }
    }
    for(const stockId of increases){
      const item=stock.get(stockId),present=physical(item);
      const reserved=totals.get(stockId);
      if(reserved>present+epsilon)return {kind:'overbooked',stockId,present,reserved,name:item.name};
    }
    return null;
  }
  return {referenceDay:()=>new Date().toISOString().slice(0,10),isActive,stockUnit,physical,usable,validate};
});
