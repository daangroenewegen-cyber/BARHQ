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
  function stockAmount(stock){
    const capacity=cleanNumber(stock.unitSize);
    return Math.max(0,capacity>0
      ? cleanNumber(stock.closed)*capacity+cleanNumber(stock.remaining)
      :cleanNumber(stock.quantity));
  }
  function createPrep(event,workspace){
    const recipes=new Map((workspace.recipes||[]).map(recipe=>[recipe.id,recipe]));
    const stocks=new Map((workspace.stock||[]).map(stock=>[stock.id,stock]));
    const rows=new Map(), issues=[];
    const isLegacy=!event.menu?.length;
    const planned=isLegacy&&event.recipe?[{
      recipeId:event.recipe,name:recipes.get(event.recipe)?.name||'',planned:Math.max(0,Math.ceil(cleanNumber(event.guests)*cleanNumber(event.drinks)))
    }]:(event.menu||[]);
    for(const entry of planned){
      const serves=Math.max(0,cleanNumber(entry.planned));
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
      if(row.status==='checked'){
        const missing=row.required-row.available;
        row.shortage=missing>1e-8?missing:0;
      }
      return row;
    });
    const priority=row=>row.shortage>0?0:row.status!=='checked'||row.expiry?1:2;
    items.sort((a,b)=>priority(a)-priority(b)||a.name.localeCompare(b.name));
    return {
      isLegacy, planned:planned.map(row=>({name:recipes.get(row.recipeId)?.name||row.name||row.recipeId,serves:Math.max(0,cleanNumber(row.planned))})),
      items,issues,reserve:Math.max(0,cleanNumber(event.brief?.reserve))
    };
  }
  return {createPrep};
});
