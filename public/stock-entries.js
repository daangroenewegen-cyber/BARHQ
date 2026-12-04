(function(root,factory){
  const rules=factory();
  if(typeof module==='object'&&module.exports)module.exports=rules;
  else root.stockEntries=rules;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const limit=1e9, maxTotal=Number.MAX_SAFE_INTEGER;
  const finite=(value,max=limit)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
  const integer=(value,max=limit)=>Number.isInteger(value)&&finite(value,max);
  const number=value=>typeof value==='number'&&Number.isFinite(value)?value:0;
  const precision=n=>Number(n.toPrecision(15));
  const tolerance=(a,b)=>Math.max(1e-9,Math.max(Math.abs(a),Math.abs(b))*Number.EPSILON*4);
  const atMost=(a,b)=>a<=b||a-b<=tolerance(a,b);
  const keys=(obj,allowed)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===allowed;
  const produce=item=>item.category==='Fruit & vegetables';
  function normalizeName(name){
    return String(name??'').normalize('NFKD').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ').toLowerCase();
  }
  function physical(item){
    return item.unitSize>0?number(item.closed)*item.unitSize+number(item.remaining):number(item.quantity);
  }
  function validDate(date){
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
    const instant=new Date(date+'T00:00:00.000Z');
    return Number.isFinite(+instant)&&instant.toISOString().slice(0,10)===date;
  }
  function sum(lots){return lots.reduce((total,row)=>total+row.quantity,0);}
  function expiryRows(item){
    if(Array.isArray(item.expiryLots))return item.expiryLots.map(row=>({...row})).sort((a,b)=>a.date.localeCompare(b.date));
    const total=physical(item);
    return validDate(item.expiry)&&total>0?[{date:item.expiry,quantity:total}]:[];
  }
  function packAmount(groups){
    return Array.isArray(groups)?groups.reduce((total,row)=>total+number(row?.count)*number(row?.amount),0):0;
  }
  function validate(item){
    const total=physical(item);
    if(item.expiryLots!==undefined){
      const lots=item.expiryLots;
      if(!Array.isArray(lots)||lots.length>100||!finite(total,maxTotal)||
         !lots.every(row=>keys(row,'date,quantity')&&validDate(row.date)&&finite(row.quantity,maxTotal)&&row.quantity>0)||
         !lots.every((row,i)=>i===0||lots[i-1].date<row.date)||
         !atMost(sum(lots),total)||item.expiry!==(lots[0]?.date||''))return false;
    }
    if(item.producePacks!==undefined){
      const packs=item.producePacks;
      if(!Array.isArray(packs)||packs.length>100)return false;
      if(packs.length&&(!produce(item)||item.unitSize!==0||
        !packs.every(row=>keys(row,'amount,count,kind')&&['bundle','case'].includes(row.kind)&&integer(row.count)&&row.count>0&&finite(row.amount)&&row.amount>0)||
        !atMost(packAmount(packs),total)))return false;
    }
    return true;
  }
  function mergeLots(left,right){
    const grouped=new Map();
    for(const row of [...left,...right]){
      grouped.set(row.date,precision((grouped.get(row.date)||0)+row.quantity));
    }
    return [...grouped].sort((a,b)=>a[0].localeCompare(b[0])).map(([date,quantity])=>({date,quantity}));
  }
  function mergePacks(left,right){
    const grouped=new Map();
    for(const row of [...(left||[]),...(right||[])]){
      const key=row.kind+':'+row.amount, previous=grouped.get(key);
      grouped.set(key,{...row,count:row.count+(previous?.count||0)});
    }
    return [...grouped.values()];
  }
  function levels(item){
    if(!item.open)return [];
    return Array.isArray(item.bottleAmounts)&&item.bottleAmounts.length===item.open?item.bottleAmounts:null;
  }
  function combine(existing,incoming){
    if(normalizeName(existing.name)!==normalizeName(incoming.name)||existing.category!==incoming.category||existing.unit!==incoming.unit||
      (!produce(existing)&&existing.unitSize!==incoming.unitSize))throw Error('incompatible');
    if(!validate(existing)||!validate(incoming))throw Error('overflow');
    const next={...existing};
    if(produce(next)){
      next.quantity=precision(physical(existing)+physical(incoming));
      Object.assign(next,{unitSize:0,open:0,closed:0,remaining:0,bottleAmounts:[]});
      if(next.casePacks!==undefined)next.casePacks={};
      if(existing.producePacks!==undefined||incoming.producePacks!==undefined)next.producePacks=mergePacks(existing.producePacks,incoming.producePacks);
    }else if(next.unitSize>0){
      const a=levels(existing),b=levels(incoming);
      if(!a&&incoming.open||!b)throw Error('legacy_levels');
      next.closed=number(existing.closed)+number(incoming.closed);
      next.open=number(existing.open)+number(incoming.open);
      next.remaining=precision(number(existing.remaining)+number(incoming.remaining));
      if(a)next.bottleAmounts=[...a,...b];
      if(existing.casePacks!==undefined||incoming.casePacks!==undefined){
        next.casePacks=Object.fromEntries([6,12,24].map(size=>[size,number(existing.casePacks?.[size])+number(incoming.casePacks?.[size])]).filter(([,n])=>n>0));
      }
      if(!integer(next.closed)||!integer(next.open,500)||!finite(next.remaining))throw Error('overflow');
    }else next.quantity=precision(physical(existing)+physical(incoming));
    const lots=mergeLots(expiryRows(existing),expiryRows(incoming));
    if(lots.length||existing.expiryLots!==undefined||incoming.expiryLots!==undefined)next.expiryLots=lots;
    next.expiry=lots[0]?.date||'';
    if(!finite(next.quantity??0)||!finite(physical(next),maxTotal)||!validate(next))throw Error('overflow');
    return next;
  }
  function reconcile(item,newTotal){
    const next={...item},before=physical(item);
    if(!Number.isFinite(newTotal)||newTotal>=before)return next;
    // Outbound use consumes known expiry dates first, soonest first, then undated stock.
    if(item.expiryLots!==undefined){
      let consumed=Math.max(0,before-newTotal);
      next.expiryLots=expiryRows(item).flatMap(row=>{
        const used=Math.min(row.quantity,consumed);
        consumed=precision(consumed-used);
        const quantity=precision(row.quantity-used);
        return quantity>0?[{...row,quantity}]:[];
      });
      next.expiry=next.expiryLots[0]?.date||'';
    }else if(newTotal<=0)next.expiry='';
    // Loose produce is implicitly all stock not packed in a full bundle/case. Break
    // packs in recorded order only when the reduction exceeds that loose remainder.
    if(Array.isArray(item.producePacks)){
      let packed=packAmount(item.producePacks);
      next.producePacks=item.producePacks.flatMap(row=>{
        let count=row.count;
        if(!atMost(packed,newTotal)){
          const excess=packed-newTotal;
          const dropped=Math.min(count,Math.ceil(Math.max(0,excess-tolerance(packed,newTotal))/row.amount));
          count-=dropped;
          packed=precision(packed-dropped*row.amount);
        }
        return count>0?[{...row,count}]:[];
      });
    }
    return next;
  }
  return {normalizeName,physical,expiryRows,packAmount,combine,validate,reconcile,mergeLots,validDate};
});
