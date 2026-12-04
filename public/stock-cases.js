(function(root,factory){
  const rules=factory();
  if(typeof module==='object'&&module.exports)module.exports=rules;
  else root.stockCases=rules;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const sizes=Object.freeze([6,12,24]), max=1e9;
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=max;
  function normalize(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const entries=Object.entries(value);
    if(entries.some(([key,n])=>!sizes.some(size=>String(size)===key)||!count(n)))return null;
    return Object.fromEntries(entries.filter(([,n])=>n>0));
  }
  function inCases(packs){
    return sizes.reduce((n,size)=>n+size*(packs?.[size]||0),0);
  }
  const loose=item=>Math.max(0,(item.closed||0)-inCases(item.casePacks));
  function sealed(looseCount,packs){
    const checked=normalize(packs);
    if(!count(looseCount)||!checked)return null;
    const total=looseCount+inCases(checked);
    return count(total)?total:null;
  }
  function valid(item){
    if(item.casePacks===undefined)return true;
    const checked=normalize(item.casePacks);
    if(!checked)return false;
    const inside=inCases(checked);
    return inside===0||(item.unitSize>0&&count(item.closed)&&inside<=item.closed);
  }
  function unpack(item,size){
    if(!sizes.includes(size)||!valid(item)||!item.casePacks?.[size])return null;
    const next={...normalize(item.casePacks)};
    if(--next[size]===0)delete next[size];
    return next;
  }
  return {sizes,normalize,inCases,loose,sealed,valid,unpack};
});
