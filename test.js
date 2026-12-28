const {test}=require('node:test'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{DatabaseSync}=require('node:sqlite');
test('Account isolation, login, persistence, trial limits, expiry and test plan',async()=>{let dir=fs.mkdtempSync(path.join(os.tmpdir(),'barhq-')),port=18765,child=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT:String(port),DATA_DIR:dir},stdio:['ignore','pipe','pipe']});try{await new Promise((resolve,reject)=>{let timer=setTimeout(()=>reject(Error('server startup timeout')),5000);child.stdout.once('data',()=>{clearTimeout(timer);resolve()});child.once('error',reject)});let base='http://127.0.0.1:'+port;for(const font of ['fraunces','manrope']){const res=await fetch(base+'/assets/'+font+'.woff2');assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'font/woff2');assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0,4).toString(),'wOF2');}async function call(route,method='GET',body,cookie=''){let r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie}}let input={name:'Test Bartender',email:'first@example.test',password:'test-password-123',plan:'professional',country:'NL',language:'en'},a=await call('/api/register','POST',input);assert.equal(a.status,201);assert.equal(a.db.profile.tax,21);assert.ok(a.account.trialEnd>Date.now());let b=await call('/api/register','POST',{...input,email:'second@example.test',country:'DE'});assert.equal(b.db.profile.tax,19);let client=i=>({id:'c'+i,name:'Client '+i,address:'Example address',contact:'',email:'',vatId:'',notes:'',rate:30});let d=a.db;d.profile.address='Example business address';d.profile.mobileMenuSide='left';d.clients.push(client(1));let save=await call('/api/workspace','PUT',{db:d,version:a.version},a.cookie);assert.equal(save.status,200);assert.equal((await call('/api/session','GET',undefined,a.cookie)).db.profile.mobileMenuSide,'left');assert.equal((await call('/api/session','GET',undefined,b.cookie)).db.profile.mobileMenuSide,undefined);const badMenu=structuredClone(save.db);badMenu.profile.mobileMenuSide='middle';assert.equal((await call('/api/workspace','PUT',{db:badMenu,version:save.version},a.cookie)).status,400);assert.equal((await call('/api/session','GET',undefined,b.cookie)).db.clients.length,0);assert.equal((await call('/api/session','GET',undefined,a.cookie)).db.clients.length,1);d=save.db;d.stock.push({id:'gin',name:'Gin',category:'Spirits',closed:2,open:1,remaining:350,quantity:0,unitSize:700,cost:21,minimum:500,unit:'ml',supplier:'',location:'',expiry:'',notes:''});d.team.push({id:'staff',name:'Test member',role:'Bartender',email:'',phone:'',status:'Freelancer',notes:'',rate:30});d.events.push({id:'event',name:'Test event',date:'2026-12-10',guests:80,drinks:2,hours:5,client:'',recipe:'',location:'',notes:'',staff:[{memberId:'staff',name:'Test member',hours:6,rate:30,start:'22:00',end:'04:30',breakMinutes:30}],revenue:1000,otherCosts:150});d.recipes.push({id:'syrup',name:'Vanilla syrup',category:'Syrup',glass:'',method:'Mix',garnish:'',notes:'',servings:1,ingredients:[{name:'Water',qty:500,unit:'ml'}],preparation:{yield:1,unit:'l',cost:4,storage:'Refrigerated',shelfLife:'Record batch expiry'}});d.profile.logo='data:image/png;base64,AAAA';save=await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie);assert.equal(save.status,200,save.error);assert.equal(save.db.stock[0].remaining,350);assert.equal(save.db.events[0].staff[0].hours,6);assert.equal(save.db.recipes[0].preparation.yield,1);assert.equal((await call('/api/session','GET',undefined,b.cookie)).db.team.length,0);let recipeLimitDb=JSON.parse(JSON.stringify(save.db));for(let i=1;i<100;i++)recipeLimitDb.recipes.push({id:'trialrecipe'+i,name:'Test recipe '+i,category:'Cocktail',glass:'Coupe',method:'Shake',garnish:'',notes:'',servings:1,ingredients:[{name:'Lime juice',qty:15,unit:'ml'}]});save=await call('/api/workspace','PUT',{db:recipeLimitDb,version:save.version},a.cookie);assert.equal(save.status,200,save.error);assert.equal(save.db.recipes.length,100);let overLimit=JSON.parse(JSON.stringify(save.db));overLimit.recipes.push({...overLimit.recipes[1],id:'trialrecipe100',name:'Test recipe 100'});let rejected=await call('/api/workspace','PUT',{db:overLimit,version:save.version},a.cookie);assert.equal(rejected.status,403);assert.equal((await call('/api/session','GET',undefined,a.cookie)).db.recipes.length,100);d=JSON.parse(JSON.stringify(save.db));d.stock[0].open=2;d.stock[0].remaining=650;d.stock[0].bottleAmounts=[150,500];d.stock[0].bottleShape='absolut';save=await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie);assert.equal(save.status,200,save.error);assert.deepEqual(save.db.stock[0].bottleAmounts,[150,500]);d=JSON.parse(JSON.stringify(save.db));d.stock[0].bottleAmounts=[150,701];assert.equal((await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie)).status,400);d=JSON.parse(JSON.stringify(save.db));d.stock[0].open=1;d.stock[0].bottleAmounts=[650];save=await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie);assert.equal(save.status,200,save.error);assert.equal(save.db.stock[0].remaining,650);assert.equal(save.db.stock[0].closed,2);d=JSON.parse(JSON.stringify(save.db));d.stock[0].remaining=701;assert.equal((await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie)).status,400);d=JSON.parse(JSON.stringify(save.db));d.profile.logo='data:image/svg+xml;base64,AAAA';assert.equal((await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie)).status,400);d=JSON.parse(JSON.stringify(save.db));let stale=await call('/api/workspace','PUT',{db:d,version:0},a.cookie);assert.equal(stale.status,409);let overClientLimit={...save.db,clients:Array.from({length:6},(_,i)=>client(i))};assert.equal((await call('/api/workspace','PUT',{db:overClientLimit,version:save.version},a.cookie)).status,403);d=save.db;d.invoices.unshift({id:'inv1',number:'INV-0001',client:d.clients[0],seller:d.profile,currency:'EUR',issue:'2026-12-01',due:'2026-12-15',service:'2026-12-01',reference:'',taxNote:'',notes:'',lines:[{description:'Bartending',quantity:8,rate:30,tax:21}],status:'Unpaid'});d.sequence=2;let inv=await call('/api/workspace','PUT',{db:d,version:save.version},a.cookie);assert.equal(inv.status,200,inv.error);d.invoices[0].status='Paid';let paid=await call('/api/workspace','PUT',{db:d,version:inv.version},a.cookie);assert.equal(paid.status,200,paid.error);d.invoices=[];assert.equal((await call('/api/workspace','PUT',{db:d,version:paid.version},a.cookie)).status,400);{
  assert.ok(a.account.id);
  assert.notEqual(a.account.id,b.account.id);
  const servedScript=await fetch(base+'/booking-review.js');
  assert.equal(servedScript.status,200);
  assert.match(await servedScript.text(),/crewPlanKey/);
  const ingredientLinkScript=await fetch(base+'/ingredient-links.js');
  assert.equal(ingredientLinkScript.status,200);
  assert.match(await ingredientLinkScript.text(),/ingredientLinks/);
  const touchIcon=await fetch(base+'/apple-touch-icon.png');
  assert.equal(touchIcon.status,200);
  assert.equal(touchIcon.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await touchIcon.arrayBuffer()),fs.readFileSync(path.join(__dirname,'apple-touch-icon.png')));
  const overnight=structuredClone(paid.db);
  const first=overnight.events[0];
  const next={...first,id:'night-crew-test',name:'Following morning',date:'2026-12-11',
    staff:[{...first.staff[0],start:'03:00',end:'06:00',hours:3,breakMinutes:0}]};
  overnight.events.push(next);
  const blockedCrew=await call('/api/workspace','PUT',{db:overnight,version:paid.version},a.cookie);
  assert.equal(blockedCrew.status,409);
  assert.match(blockedCrew.error,/Crew shift overlaps with Test event/);
  next.staff[0].start='04:30';
  next.staff[0].hours=1.5;
  let nonOverlapping=await call('/api/workspace','PUT',{db:overnight,version:paid.version},a.cookie);
  assert.equal(nonOverlapping.status,200,nonOverlapping.error);
  assert.equal((await call('/api/session','GET',undefined,b.cookie)).db.events.length,0);
  nonOverlapping.db.events.pop();
  paid=await call('/api/workspace','PUT',{db:nonOverlapping.db,version:nonOverlapping.version},a.cookie);
  assert.equal(paid.status,200,paid.error);
  const catalogItem={id:'mobile-bar',name:'Mobile bar',category:'Mobile bar',quantity:1,condition:'Good',value:0,location:'Warehouse',notes:''};
  const item={equipmentId:catalogItem.id,name:catalogItem.name,quantity:1,location:catalogItem.location};
  const plan=structuredClone(paid.db);
  plan.equipment.push(catalogItem);
  Object.assign(plan.events[0],{equipment:[item],equipmentFrom:'2026-12-09',equipmentUntil:'2026-12-11'});
  let booked=await call('/api/workspace','PUT',{db:plan,version:paid.version},a.cookie);
  assert.equal(booked.status,200,booked.error);
  assert.equal(booked.db.events[0].equipment[0].equipmentId,'mobile-bar');
  assert.equal(booked.db.events[0].equipment[0].packed,undefined);
  const packing=structuredClone(booked.db);
  for(const invalid of [-1,2,0.5,'1',null]){
    packing.events[0].equipment[0].packed=invalid;
    const result=await call('/api/workspace','PUT',{db:packing,version:booked.version},a.cookie);
    assert.equal(result.status,400);
    assert.match(result.error,/Packed quantity/);
  }
  packing.events[0].equipment[0].packed=1;
  booked=await call('/api/workspace','PUT',{db:packing,version:booked.version},a.cookie);
  assert.equal(booked.status,200,booked.error);
  const reloaded=(await call('/api/session','GET',undefined,a.cookie)).db;
  assert.equal(reloaded.events[0].equipment[0].packed,1);
  assert.equal(reloaded.equipment[0].quantity,1);
  const overlap=structuredClone(booked.db);
  overlap.events.push({...overlap.events[0],id:'event2',name:'Next event',date:'2026-12-11',equipmentFrom:'',equipmentUntil:''});
  let conflict=await call('/api/workspace','PUT',{db:overlap,version:booked.version},a.cookie);
  assert.equal(conflict.status,409);
  assert.match(conflict.error,/Mobile bar \(0 available\)/);
  overlap.events[1].date='2026-12-12';
  overlap.events[1].equipmentFrom='2026-12-13';
  assert.equal((await call('/api/workspace','PUT',{db:overlap,version:booked.version},a.cookie)).status,400);
  overlap.events[1].equipmentFrom='';
  let available=await call('/api/workspace','PUT',{db:overlap,version:booked.version},a.cookie);
  assert.equal(available.status,200,available.error);
  assert.equal((await call('/api/workspace','PUT',{db:overlap,version:booked.version},a.cookie)).status,409);
  const damaged=structuredClone(available.db);
  damaged.equipment[0].condition='Damaged';
  let updated=await call('/api/workspace','PUT',{db:damaged,version:available.version},a.cookie);
  assert.equal(updated.status,200,updated.error);
  damaged.events[1].date='2026-12-13';
  assert.equal((await call('/api/workspace','PUT',{db:damaged,version:updated.version},a.cookie)).status,409);
  paid=updated;
}
let sqlite=new DatabaseSync(path.join(dir,'barhq.sqlite'));sqlite.prepare('UPDATE users SET trial_end=? WHERE email=?').run(Date.now()-1000,input.email);sqlite.close();assert.equal((await call('/api/workspace','PUT',{db:paid.db,version:paid.version},a.cookie)).status,403);assert.equal((await call('/api/session','GET',undefined,a.cookie)).db.invoices.length,1);let active=await call('/api/test-plan','POST',{plan:'agency'},a.cookie);assert.equal(active.account.status,'test-active');assert.equal((await call('/api/logout','POST',{},a.cookie)).status,200);assert.equal((await call('/api/session','GET',undefined,a.cookie)).account,null);let login=await call('/api/login','POST',{email:input.email,password:input.password});assert.equal(login.status,200);assert.equal(login.db.invoices[0].status,'Paid');assert.equal((await call('/api/login','POST',{email:input.email,password:'wrong-password'})).status,401);assert.equal((await call('/api/workspace','PUT',{db:d,version:paid.version})).status,401)}finally{child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}});

test('Individual bottle consolidation preserves volume and respects capacity',()=>{let html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8'),code=html.slice(html.indexOf('function bottleAmounts('),html.indexOf('function bottleVisual(')),{combinePair,bottleAmounts}=new Function(code+'return {combinePair,bottleAmounts}')();assert.equal(bottleAmounts({open:2,remaining:650}),null);assert.deepEqual(combinePair([150,500],750),{first:0,second:1,total:650});assert.equal(combinePair([400,500],750),null);assert.deepEqual(combinePair([700,50,100],750),{first:1,second:2,total:150});assert.equal(combinePair([0.1,0.2],0.3).total,0.3)});

test('Visual stocktake validates and preserves closed stock',()=>{let html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8'),sum=html.slice(html.indexOf('function sumBottles('),html.indexOf('function combinePair(')),code=html.slice(html.indexOf('function levelFromFraction('),html.indexOf('function bottleSvg(')),{levelFromFraction,changeBottleAmounts}=new Function(sum+code+'return {levelFromFraction,changeBottleAmounts}')();assert.equal(levelFromFraction(2/3,750,'ml'),500);assert.equal(levelFromFraction(-1,750,'ml'),0);assert.equal(levelFromFraction(2,750,'ml'),750);assert.equal(levelFromFraction(2/3,.75,'l'),.5);let r={unitSize:750,open:2,closed:1,bottleAmounts:[150,500],remaining:650};assert.equal(changeBottleAmounts(r,[100,450]),true);assert.equal(r.remaining,550);assert.equal(r.closed,1);assert.equal(r.open,2);assert.equal(changeBottleAmounts(r,[751,0]),false);assert.equal(changeBottleAmounts(r,[100]),false);assert.equal(r.remaining,550)});

test('Recipe collection import skips existing names and validates quantities',()=>{let html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8'),code=html.slice(html.indexOf('function recipeKey('),html.indexOf('async function importRecipeFile(')),{prepareRecipeImport}=new Function(code+'return {prepareRecipeImport}')();let r={name:'Gin & Tonic',category:'Cocktail',glass:'Copa',method:'Build',garnish:'',notes:'',ice:'Cubed',servings:1,ingredients:[{name:'Gin',qty:50,unit:'ml'}]},data={format:'barhq-recipes-v1',recipes:[r,{...r,name:'Paloma'},{...r,name:'PALOMA'}]};let x=prepareRecipeImport(data,[{name:'Gin Tonic'}]);assert.equal(x.added.length,1);assert.equal(x.skipped,2);assert.equal(x.added[0].name,'Paloma');assert.throws(()=>prepareRecipeImport({...data,recipes:[{...r,ingredients:[{name:'Gin',qty:-1,unit:'ml'}]}]},[]))});
test('Event menu counts are bounded and planned quantities stay unchanged',()=>{let html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8'),code=html.slice(html.indexOf('function menuTotals('),html.indexOf('async function countServe(')),{menuTotals,adjustServe}=new Function(code+'return {menuTotals,adjustServe}')();let m=[{recipeId:'a',planned:200,served:0},{recipeId:'b',planned:150,served:0}];assert.equal(adjustServe(m,'a',-1),false);assert.equal(adjustServe(m,'a',1),true);assert.deepEqual(menuTotals(m),{planned:350,served:1});assert.equal(adjustServe(m,'b',2),false);assert.equal(adjustServe(m,'a',-1),true);assert.equal(m[0].planned,200)});

test('Dutch labels, preserved custom choices, collapsible stock and scrollable recipes render',()=>{let html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8'),js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');let r=new Function('equipmentPlanning','stockReservations','stockCases','stockEntries',js+`db=fresh();db.profile.language='nl';account={trialEnd:Date.now()+86400000,plan:'professional',status:'trial'};db.stock=[{id:'sample',name:'Vodka',category:'Spirits',unit:'ml',unitSize:750,closed:1,open:2,remaining:650,bottleAmounts:[150,500],cost:20,minimum:0}];let calendar=events();eventFormOpen=true;let views={clients:clients(),events:events(),recipes:recipes(),stock:stock()};editId='sample';let editorStock=stock(),custom=choiceField('glass','Glassware',['Coupe'],'Custom glass');db.profile.language='en';return {views,calendar,editorStock,custom,english:clients()}`)(require('./public/equipment-planning.js'),require('./public/stock-reservations.js'),require('./public/stock-cases.js'),require('./public/stock-entries.js'));assert.match(r.views.clients,/Bedrijfsnaam \/ klantnaam/);assert.match(r.calendar,/Nieuw evenement/);assert.doesNotMatch(r.calendar,/name="brief_environment"/);assert.match(r.views.events,/Binnen \/ buiten/);assert.match(r.views.recipes,/recipe-scroll/);assert.match(r.views.stock,/class="stock-details"/);assert.match(r.editorStock,/id="bclip-editor-0"/);assert.match(r.custom,/value="Custom glass"/);assert.match(r.english,/Company \/ client name/);assert.ok(Object.values(r.views).every(v=>!v.includes('${ui(')))});

test('Equipment availability checks overlapping dates at peak demand',()=>{
  const {availability,reservationConflict}=require('./public/equipment-planning.js');
  const gear={id:'glass',name:'Glassware',quantity:20,condition:'Good'};
  const line={equipmentId:'glass',name:'Glassware',quantity:12,location:''};
  const first={id:'one',name:'One',date:'2026-12-09',equipment:[line]};
  const second={id:'two',name:'Two',date:'2026-12-11',equipment:[line]};
  const db={equipment:[gear],events:[first,second]};
  const span={from:first.date,until:second.date};
  assert.equal(availability(db,'glass',span).free,8);
  assert.equal(availability(db,'glass',{from:first.date,until:first.date},first.id).free,20);
  assert.equal(reservationConflict(first,{...first,name:'Renamed'},db),null);
  assert.equal(reservationConflict(null,{id:'three',date:'2026-12-10',equipment:[line]},db),null);
  second.equipmentFrom=first.date;
  assert.equal(availability(db,'glass',span).free,0);
  assert.equal(reservationConflict(null,{id:'three',date:'2026-12-10',equipment:[line]},db).free,8);
});

test('Packing progress follows retained gear and resets when event or equipment dates change',()=>{
  const {carryPackingProgress,packingTotals}=require('./public/equipment-planning.js');
  const previous={date:'2026-12-10',equipmentFrom:'2026-12-09',equipmentUntil:'2026-12-11',equipment:[
    {equipmentId:'glass',quantity:24,packed:16}, {equipmentId:'bar',quantity:1,packed:1}
  ]};
  const revised=()=>({...previous,equipment:[{equipmentId:'glass',quantity:12},{equipmentId:'spoons',quantity:6}]});
  const smaller=revised();
  carryPackingProgress(previous,smaller);
  assert.deepEqual(smaller.equipment.map(line=>line.packed),[12,undefined]);
  assert.deepEqual(packingTotals(smaller.equipment),{packed:12,quantity:18});

  const larger=revised();
  larger.equipment[0].quantity=32;
  carryPackingProgress(previous,larger);
  assert.equal(larger.equipment[0].packed,16);

  for(const change of [{date:'2026-12-11'},{brief:{endDate:'2026-12-11'}},{equipmentFrom:'2026-12-10'}]){
    const rescheduled={...revised(),...change};
    carryPackingProgress(previous,rescheduled);
    assert.deepEqual(packingTotals(rescheduled.equipment),{packed:0,quantity:18});
  }
});

test('Event agenda keeps untimed notes and recognizes dated and overnight slots',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const source=html.slice(html.indexOf('function agendaScheduleRows('),html.indexOf('function agendaSchedule(schedule)'));
  const parse=new Function(source+'return agendaScheduleRows')();
  assert.deepEqual(parse('16:00 Setup\r\n20.06  22:30  01:00 Service\nWait at the north entrance\n'),[
    {day:undefined,start:'16:00',end:'',text:'Setup'},
    {day:'20.06',start:'22:30',end:'01:00',text:'Service'},
    {text:'Wait at the north entrance'}
  ]);
  assert.deepEqual(parse('2026-12-10, 9:00, 10:30, Crew call'),[
    {day:'2026-12-10',start:'09:00',end:'10:30',text:'Crew call'}
  ]);
  assert.deepEqual(parse(''),[]);
});

test('Sample inventory and invoices can be added once without replacing a saved demo',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const {workspace,again}=new Function(js+`
    const workspace=fresh('My saved demo');
    workspace.clients.push({id:'mine',name:'Existing client'});
    workspace.recipes.push({id:'my-saint',name:'The Green Saint',notes:'My preferred recipe'});
    workspace.invoices.push({id:'mine-invoice',number:'INV-0021',notes:'Existing invoice'});
    addDemoExamples(workspace,'2026-12-02');
    const before=JSON.stringify(workspace);
    addDemoExamples(workspace,'2026-12-02');
    return {workspace,again:JSON.stringify(workspace)===before};
  `)();
  assert.equal(again,true);
  assert.equal(workspace.profile.name,'My saved demo');
  assert.equal(workspace.clients[0].name,'Existing client');
  assert.equal(workspace.invoices[0].notes,'Existing invoice');
  assert.equal(workspace.recipes.filter(x=>x.name==='The Green Saint').length,1);
  assert.equal(workspace.events[0].recipe,'my-saint');
  assert.ok(workspace.events[0].menu.some(x=>x.recipeId==='my-saint'));
  assert.ok(workspace.stock.some(x=>x.open===2&&x.bottleAmounts.length===2));
  assert.ok(workspace.equipment.some(x=>x.condition==='Needs maintenance'));
  assert.equal(new Set(workspace.invoices.map(x=>x.number)).size,4);
  assert.equal(workspace.sequence,25);
  assert.equal(workspace.invoices.filter(x=>x.status==='Paid').length,1);
  assert.ok(workspace.invoices.some(x=>x.status==='Unpaid'&&x.due<'2026-12-02'));
});

test('Stock and recipe category filters combine with search and preserve custom labels',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const out=new Function(js+`
    db=fresh();
    db.profile.language='nl';
    db.stock=[{name:'London gin',category:'Spirits'},{name:'Mint',category:'Fruit & vegetables'},{name:'Tonic',category:'Mixers'}];
    db.recipes=[{name:'Daiquiri'},{name:'Mint syrup',category:'Syrup'},{name:'House blend',category:'Barrel & "Aged"'}];
    categoryFilters.stock='Spirits';
    categoryFilters.recipes='Syrup';
    const stockButtons=categoryButtons('stock'),recipeButtons=categoryButtons('recipes');
    search='mint';
    const combined=[matched('stock').length,matched('recipes')[0].name];
    categoryFilters.stock='';
    const cleared=matched('stock')[0].name;
    db.recipes=db.recipes.filter(x=>x.category!=='Syrup');
    categoryButtons('recipes');
    search='';
    return {stockButtons,recipeButtons,combined,cleared,remaining:matched('recipes').map(x=>x.name)};
  `)();
  assert.match(out.stockButtons,/Alle categorieën/);
  assert.match(out.stockButtons,/data-category="Spirits" aria-pressed="true"[^>]*>Gedistilleerd/);
  assert.match(out.recipeButtons,/data-category="Cocktail"/);
  assert.match(out.recipeButtons,/Barrel &amp; &quot;Aged&quot;/);
  assert.deepEqual(out.combined,[0,'Mint syrup']);
  assert.equal(out.cleared,'Mint');
  assert.deepEqual(out.remaining,['Daiquiri','House blend']);
});

test('Recipe Book opens on its collection and import stays after the list',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const out=new Function(js+`
    db=fresh(); account={plan:'professional',trialEnd:Date.now()+86400000}; mode='demo';
    const browse=recipes(); recipeFormOpen=true;
    const editing=recipes(); db.profile.language='nl'; recipeFormOpen=false;
    return {browse,editing,dutch:recipes()};
  `)();
  assert.match(out.browse,/class="small recipe-new"/);
  assert.doesNotMatch(out.browse,/id="editor"/);
  assert.ok(out.browse.indexOf('id="recordlist"')<out.browse.indexOf('Import recipe collection'));
  assert.match(out.editing,/id="editor"/);
  assert.match(out.dutch,/Nieuw recept/);
});

test('Briefing groups preserve every legacy draft control in order',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const result=new Function(js+`db=fresh();return eventBriefFields({brief:{dressCode:'Own crew uniform'}});`)();
  const names=[...result.matchAll(/(?:data-choice-name|name)="(brief_[A-Za-z]+)"/g)].map(m=>m[1]);
  assert.deepEqual([...new Set(names)],[
    'projectNumber','projectType','eventManager','venueContact','endDate','dressCode','crewMeals',
    'environment','meetingPoint','transport','parking','barType','runners','mealAllowance',
    'invoiceReference','paymentTerms','tipPolicy','reportDeadline','setup','teardown','schedule',
    'serviceNotes','reserve'
  ].map(k=>'brief_'+k));
  assert.equal((result.match(/data-brief-group="/g)||[]).length,5);
  assert.match(result,/value="Own crew uniform"/);
});

test('Branded bottles render distinct silhouettes without changing quantities or generic overrides',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const out=new Function(js+`
    let bottles=['Absolut Vodka 700 ml','Kahlúa Original','Angostura Aromatic Bitters'].map((name,i)=>({name,id:'brand'+i,unitSize:700}));
    return {models:bottles.map(stockShape),graphics:bottles.map((r,i)=>bottleSvg(r,350,i,true)),
      noWrongVariant:stockShape({name:'Absolut Citron'}),manual:stockShape({name:'Kahlúa',bottleShape:'square'}),
      amount:levelFromFraction(0.5,700,'ml'),generic:bottleSvg({name:'Plain Gin',id:'plain',unitSize:700},0,0,false)};
  `)();
  assert.deepEqual(out.models,['absolut','kahlua','angostura']);
  assert.equal(new Set(out.graphics.map(svg=>svg.match(/<path d="([^"]+)/)[1])).size,3);
  assert.match(out.graphics[2],/data-fill-top="45"/);
  assert.equal(out.noWrongVariant,'tall');
  assert.equal(out.manual,'square');
  assert.equal(out.amount,350);
  assert.match(out.generic,/height="0"/);
});

test('Mobile menu defaults right, preserves left and presents both choices in Settings',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const result=new Function(js+`db=fresh(); mode='demo'; return {
    fallback:mobileMenuSide({}),left:mobileMenuSide({mobileMenuSide:'left'}),invalid:mobileMenuSide({mobileMenuSide:'middle'}),
    setting:mobileNavigationSettings({mobileMenuSide:'left'})
  };`)();
  assert.equal(result.fallback,'right');
  assert.equal(result.left,'left');
  assert.equal(result.invalid,'right');
  assert.match(result.setting,/value="left" selected/);
  assert.match(result.setting,/value="right"/);
});

test('Mobile navigation card sits between Subscription and Your data',()=>{
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const rendered=new Function(js+`db=fresh(); mode='demo'; account={plan:'professional'}; return settings();`)();
  const headings=[...rendered.matchAll(/<h2>([^<]+)<\/h2>/g)].map(match=>match[1]);
  assert.deepEqual(headings,['Business profile','Subscription','Mobile navigation','Your data']);
});
