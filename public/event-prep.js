(function(root,factory){
  const prep=factory();
  if(typeof module==='object'&&module.exports)module.exports=prep;
  else root.eventPreparation=prep;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const conversions={
    ml:['ml',1],cl:['ml',10],l:['ml',1000],'fl oz':['ml',29.5735295625],
    g:['g',1],kg:['g',1000],oz:['g',28.349523125],lb:['g',453.59237]
  };
  const cleanNumber=value=>typeof value==='number'&&Number.isFinite(value)?value:0;
  const fraction=unit=>Object.hasOwn(conversions,unit)?conversions[unit]:[unit,1];
  const estimatedServes=event=>Math.max(0,Math.ceil(cleanNumber(event.guests)*cleanNumber(event.drinks)));
  const rowServes=row=>Math.max(0,cleanNumber(row.planned));
  function plannedServes(event){
    return event.menu?.length?event.menu.reduce((total,row)=>total+rowServes(row),0):estimatedServes(event);
  }
  function stockAmount(stock){
    const capacity=cleanNumber(stock.unitSize);
    return Math.max(0,capacity>0
      ? cleanNumber(stock.closed)*capacity+cleanNumber(stock.remaining)
      :cleanNumber(stock.quantity));
  }
  function createPrep(event,workspace,extraPercent=0){
    const extra=cleanNumber(extraPercent);
    const allowance=extra>=0&&extra<=100?extra:0;
    const recipes=new Map((workspace.recipes||[]).map(recipe=>[recipe.id,recipe]));
    const stocks=new Map((workspace.stock||[]).map(stock=>[stock.id,stock]));
    const rows=new Map(), issues=[];
    const isLegacy=!event.menu?.length;
    const planned=isLegacy&&event.recipe?[{
      recipeId:event.recipe,name:recipes.get(event.recipe)?.name||'',planned:estimatedServes(event)
    }]:(event.menu||[]);
    for(const entry of planned){
      const serves=rowServes(entry);
      if(!serves)continue;
      const recipe=recipes.get(entry.recipeId);
      if(!recipe){issues.push({kind:'missingRecipe',name:entry.name||entry.recipeId,serves});continue}
      const recipeSize=cleanNumber(recipe.servings);
      if(!(recipeSize>0)||!recipe.ingredients?.length){issues.push({kind:'invalidRecipe',name:recipe.name,serves});continue}
      for(const ingredient of recipe.ingredients){
        const qty=cleanNumber(ingredient.qty)*serves/recipeSize;
        if(!ingredient.unit||!ingredient.name||!(qty>0)||!Number.isFinite(qty)){
          issues.push({kind:'invalidIngredient',name:recipe.name,ingredient:ingredient.name||''});
          continue;
        }
        const [unit,factor]=fraction(ingredient.unit), link=ingredient.link||'';
        const [kind,sourceId]=link.split(':');
        const source=kind==='stock'?stocks.get(sourceId):kind==='prep'?recipes.get(sourceId):null;
        const key=JSON.stringify([link||'name:'+ingredient.name.normalize('NFKC').trim().toLowerCase(),unit]);
        let row=rows.get(key);
        if(!row){
          row={name:source?.name||ingredient.name,stockId:kind==='stock'?sourceId:undefined,unit,required:0, available:null,shortage:null, status:link?'missingLink':'unlinked'};
          if(source&&kind==='prep'){
            row.status='preparation';
            const {yield:output,unit:outputUnit}=source.preparation||{};
            if(output>0&&outputUnit){
              const [baseUnit,outputFactor]=fraction(outputUnit);
              if(baseUnit===unit)row.batchOutput=output*outputFactor;
              else row.status='prepUnitMismatch';
            }
          }else if(source&&kind==='stock'){
            const [stockUnit,stockFactor]=fraction(source.unit);
            if(stockUnit!==unit){row.status='unitMismatch'}else{
              row.available=stockAmount(source)*stockFactor;
              row.status='checked';
              row.expiry=source.expiry&&source.expiry<=event.date?source.expiry:'';
            }
          }
          rows.set(key,row);
        }
        row.required+=qty*factor;
      }
    }
    const items=[...rows.values()].map(row=>{
      row.required+=row.required*allowance/100;
      if(row.status==='checked'){
        const missing=row.required-row.available;
        row.shortage=missing>1e-8?missing:0;
      }
      if(row.batchOutput>0){
        row.batches=row.required/row.batchOutput;
        delete row.batchOutput;
      }
      return row;
    });
    const priority=row=>row.shortage>0?0:row.status!=='checked'||row.expiry?1:2;
    items.sort((a,b)=>priority(a)-priority(b)||a.name.localeCompare(b.name));
    return {
      isLegacy, planned:planned.map(row=>({name:recipes.get(row.recipeId)?.name||row.name||row.recipeId,serves:rowServes(row)})),
      items,issues,reserve:Math.max(0,cleanNumber(event.brief?.reserve)),allowance
    };
  }
  return {createPrep,plannedServes};
});
