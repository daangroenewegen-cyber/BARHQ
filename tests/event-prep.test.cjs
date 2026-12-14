const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const {createPrep,plannedServes}=require('../public/event-prep');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
const make=(id,name,servings,ingredients)=>({id,name,servings,ingredients});
const ing=(name,qty,unit,link)=>({name,qty,unit,link});
test('Canal House planned serves override featured and scale by batch size',()=>{
  const workspace={stock:[{id:'gin',name:'Gin',unit:'l',unitSize:.7,closed:3,remaining:.2}],recipes:[
    make('saint','Green Saint',5,[ing('Gin',125,'ml','stock:gin'),ing('Sugar syrup',15,'ml')]),
    make('collins','Collins',1,[ing('Gin',3,'cl','stock:gin'),ing('Sugar syrup',1,'cl')])
  ]};
  const e={date:'2026-12-03',recipe:'saint',guests:80,drinks:2,brief:{reserve:10},menu:[
    {recipeId:'saint',planned:95,served:43},{recipeId:'collins',planned:65,served:10}
  ]};
  const plan=createPrep(e,workspace);
  const gin=plan.items.find(row=>row.name==='Gin');
  assert.equal(gin.required,4325);
  assert.equal(gin.available,2300);
  assert.equal(gin.shortage,2025);
  assert.equal(plan.items.find(row=>row.name==='Sugar syrup').required,935);
  assert.deepEqual(plan.planned,[{name:'Green Saint',serves:95},{name:'Collins',serves:65}]);
  assert.equal(plan.reserve,10);
  assert.equal(plan.isLegacy,false);
  assert.equal(workspace.stock[0].remaining,.2);
});
test('separates unmatched, linked prep, missing recipes, expired stock and unit mismatch',()=>{
  const plan=createPrep({date:'2026-12-03',menu:[{recipeId:'cocktail',planned:4},{recipeId:'deleted',name:'Deleted cocktail',planned:3}]},{
    stock:[{id:'lime',name:'Lime',unit:'piece',quantity:1},{id:'pear',name:'Pear',unit:'ml',quantity:250,expiry:'2026-12-03'}],
    recipes:[make('cocktail','Cocktail',1,[ing('Lime',2,'ml','stock:lime'),ing('Pear',10,'ml','stock:pear'),ing('Orange',5,'g','stock:none'),ing('Syrup',20,'ml','prep:syrup'),ing('Pear',3,'ml')]),make('syrup','Syrup',1,[])]
  });
  assert.equal(plan.items.find(row=>row.status==='unitMismatch').name,'Lime');
  assert.equal(plan.items.find(row=>row.status==='preparation').name,'Syrup');
  assert.equal(plan.items.find(row=>row.status==='missingLink').name,'Orange');
  assert.equal(plan.items.find(row=>row.status==='unlinked').name,'Pear');
  assert.equal(plan.items.find(row=>row.status==='checked').expiry,'2026-12-03');
  assert.deepEqual(plan.issues,[{kind:'missingRecipe',name:'Deleted cocktail',serves:3}]);
});
test('uses legacy estimate only when no menu rows exist and never allocates reserve',()=>{
  const workspace={stock:[],recipes:[make('old','Featured',1,[ing('Juice',5,'ml')])]};
  const e={guests:10,drinks:1.75,recipe:'old',brief:{reserve:10}};
  const old=createPrep(e,workspace);
  assert.equal(old.items[0].required,90);
  assert.equal(old.planned[0].serves,18);
  const explicit=createPrep({...e,menu:[{recipeId:'old',planned:0}]},workspace);
  assert.equal(explicit.items.length,0);
  assert.equal(explicit.isLegacy,false);
});
test('extra allowance updates shopping quantities and batch equivalents without changing servings',()=>{
  const workspace={
    stock:[{id:'gin',name:'Gin',unit:'l',unitSize:.7,closed:1,remaining:.2}],
    recipes:[
      make('drink','House drink',1,[ing('Gin',15,'ml','stock:gin'),ing('House syrup',2,'cl','prep:syrup'),ing('Fruit purée',10,'ml','prep:puree')]),
      {...make('syrup','House syrup',1,[]),preparation:{yield:.8,unit:'l'}},
      {...make('puree','Fruit purée',1,[]),preparation:{yield:.5,unit:'kg'}}
    ]
  };
  const event={guests:40,drinks:3,brief:{reserve:10},menu:[{recipeId:'drink',planned:80,served:15}]};
  const original=structuredClone({event,workspace});
  const plan=createPrep(event,workspace,10);
  const gin=plan.items.find(row=>row.name==='Gin');
  const syrup=plan.items.find(row=>row.name==='House syrup');
  assert.equal(gin.required,1320);
  assert.ok(Math.abs(gin.available-900)<1e-8);
  assert.ok(Math.abs(gin.shortage-420)<1e-8);
  assert.equal(syrup.required,1760);
  assert.equal(syrup.batches,2.2);
  assert.equal(plan.items.find(row=>row.name==='Fruit purée').status,'prepUnitMismatch');
  assert.equal(plan.allowance,10);
  assert.equal(plan.planned[0].serves,80);
  assert.equal(plan.reserve,10);
  assert.deepEqual({event,workspace},original);
});
test('event costing uses planned menu serves, including zero, and rounds the legacy estimate',()=>{
  const event={guests:10,drinks:1.75,brief:{reserve:8}};
  assert.equal(plannedServes(event),18);
  assert.equal(plannedServes({...event,menu:[{planned:12,served:50},{planned:8}]}),20);
  assert.equal(plannedServes({...event,menu:[{planned:0}]}),0);
});
test('event button and dialog use the Canal House mixed menu even without a featured recipe',()=>{
  const overlay={innerHTML:''};
  const result=new Function('eventPreparation','equipmentPlanning','eventInvoices','stockReservations','eventReadiness','bookingReview','document',js+`
    let app=fresh(); addDemoExamples(app,'2026-12-03'); db=app; mode='demo';
    let event=db.events.find(e=>e.name==='Canal House Launch');
    event.recipe='';
    const cards=eventCalendarCards([event]);
    eventPrep(event.id);
    return cards;
  `)({createPrep},require('../public/equipment-planning.js'),require('../public/event-invoices.js'),require('../public/stock-reservations.js'),require('../public/event-readiness.js'),require('../public/booking-review.js'),{
    activeElement:null,
    getElementById(id){return id==='overlay'?overlay:{addEventListener(){},showModal(){}};}
  });
  assert.match(result,/Prep event menu/);
  assert.match(overlay.innerHTML,/The Green Saint<\/strong><span>95<\/span>/);
  assert.match(overlay.innerHTML,/Canal Collins<\/strong><span>65<\/span>/);
  assert.doesNotMatch(overlay.innerHTML,/The Green Saint<\/strong><span>160<\/span>/);
  assert.match(overlay.innerHTML,/reserve servings for separate approval/);
});
test('changing allowance uses stock available to this booking and keeps the reservation form in place',()=>{
  const date='2026-12-03';
  const hold=quantity=>[{stockId:'gin',unit:'ml',quantity}];
  const data={
    stock:[{id:'gin',name:'Gin',unit:'ml',quantity:600}],
    recipes:[make('drink','House drink',1,[ing('Gin',50,'ml','stock:gin')])],
    events:[
      {id:'target',name:'Target booking',date,menu:[{recipeId:'drink',planned:10}],stockReservations:hold(50)},
      {id:'other',name:'Another booking',date,stockReservations:hold(180)}
    ]
  };
  const before=structuredClone(data);
  const listeners={};
  const overlay={innerHTML:''};
  const results={innerHTML:''};
  const copy={id:'copy-event-prep',disabled:false};
  const elements={
    overlay,messages:{innerHTML:''},'event-prep-results':results,'copy-event-prep':copy,
    eventPrepDialog:{addEventListener(name,fn){listeners[name]=fn;},showModal(){}}
  };
  const copied=[];
  new Function('eventPreparation','stockReservations','document','navigator','setTimeout','data',js+`
    db={...fresh(),...data}; mode='demo'; eventPrep('target');
  `)({createPrep},{...require('../public/stock-reservations'),referenceDay:()=>date},
    {getElementById:id=>elements[id]}, {clipboard:{writeText:text=>copied.push(text)}},()=>0,data);
  const initial=overlay.innerHTML;
  assert.match(initial,/Held for this event: 50 ml/);
  assert.match(initial,/Available to this event: 420 ml/);
  assert.match(initial,/Short by 80 ml/);
  assert.match(initial,/value="50" data-stock-id="gin"/);
  listeners.input({target:{id:'prep-allowance',value:'10',validity:{valid:true}}});
  assert.match(results.innerHTML,/Need 550 ml/);
  assert.match(results.innerHTML,/Short by 130 ml/);
  listeners.click({target:copy});
  assert.match(copied[0],/Extra allowance · 10%/);
  assert.match(copied[0],/Held for others: 180 ml.*Available to this event: 420 ml.*Short by 130 ml/);
  listeners.input({target:{id:'prep-allowance',value:'101',validity:{valid:false}}});
  assert.equal(copy.disabled,true);
  assert.match(results.innerHTML,/between 0 and 100%/);
  assert.equal(overlay.innerHTML,initial);
  assert.deepEqual(data,before);
});
