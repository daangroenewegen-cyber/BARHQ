const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{once}=require('node:events'),{createServer}=require('node:net');
const {normalizeName,physical,expiryRows,packAmount,combine,validate,reconcile,mergeLots,validDate}=require('../public/stock-entries.js');
const closeout=require('../public/event-closeout.js');
const base={id:'lime',name:'Limes',category:'Fruit & vegetables',unit:'piece',unitSize:0,quantity:8,closed:0,open:0,remaining:0,bottleAmounts:[],cost:.5,expiry:'',minimum:2,supplier:'Market',location:'Walk-in',notes:''};
const earlier={date:'2026-12-07',quantity:6},later={date:'2026-12-10',quantity:4};
const bunch={kind:'bundle',count:1,amount:6};

test('same product receipts retain identity and metadata, add physical stock, and aggregate only matching expiry dates',()=>{
  const existing={...base,expiryLots:[earlier],expiry:earlier.date,producePacks:[bunch]};
  const incoming={...base,id:'do-not-adopt',name:' LÍMES ',quantity:10,cost:50,expiry:later.date,expiryLots:[{...later,quantity:6}],producePacks:[{...bunch,count:1}]};
  const merged=combine(existing,incoming);
  assert.equal(merged.id,'lime');
  assert.equal(merged.name,'Limes');
  assert.equal(merged.cost,.5);
  assert.equal(physical(merged),18);
  assert.equal(packAmount(merged.producePacks),12);
  assert.deepEqual(expiryRows(merged),[earlier,{...later,quantity:6}]);
  assert.equal(physical(merged)-expiryRows(merged).reduce((n,row)=>n+row.quantity,0),6);
  assert.deepEqual(mergeLots([earlier],[later,{...earlier,quantity:2}]),[{...earlier,quantity:8},later]);
  assert.equal(normalizeName(' KahlÚa  Original '),'kahlua original');
  assert.equal(physical(existing),8);
  assert.equal(incoming.id,'do-not-adopt');
});

test('same bottled product keeps individual open levels and sealed case breakdowns',()=>{
  const existing={...base,name:'Soda',category:'Mixers',unit:'ml',unitSize:200,quantity:0,closed:7,casePacks:{6:1},open:1,remaining:70,bottleAmounts:[70]};
  const incoming={...existing,closed:25,casePacks:{24:1},open:1,remaining:90,bottleAmounts:[90],expiry:'2026-12-20'};
  const merged=combine(existing,incoming);
  assert.equal(merged.closed,32);
  assert.deepEqual(merged.bottleAmounts,[70,90]);
  assert.deepEqual(merged.casePacks,{6:1,24:1});
  assert.equal(physical(merged),6560);
  assert.deepEqual(merged.expiryLots,[{date:'2026-12-20',quantity:5090}]);
  const legacy={...existing,bottleAmounts:undefined};
  assert.throws(()=>combine(legacy,incoming),/legacy_levels/);
  const sealedOnly=combine(legacy,{...incoming,open:0,remaining:0});
  assert.equal(sealedOnly.bottleAmounts,undefined);
  assert.equal(sealedOnly.remaining,70);
  assert.throws(()=>combine(existing,{...incoming,unitSize:330}),/incompatible/);
  assert.throws(()=>combine(base,{...base,quantity:1e9}),/overflow/);
});

test('legacy produce records convert old bottle stock without losing their measured quantities or dates',()=>{
  const legacy={...base,unitSize:5,closed:2,remaining:1,open:1,bottleAmounts:[1],expiry:earlier.date};
  const merged=combine(legacy,{...base,quantity:5,producePacks:[{kind:'case',count:1,amount:5}]});
  assert.equal(physical(merged),16);
  assert.equal(merged.unitSize,0);
  assert.equal(merged.open,0);
  assert.deepEqual(expiryRows(merged),[{...earlier,quantity:11}]);
  assert.equal(validate(merged),true);
});

test('validation rejects fake dates, oversized, mixed-category, unordered or duplicate batches',()=>{
  assert.equal(validate(base),true);
  assert.equal(validDate('2026-02-29'),false);
  assert.equal(validDate('2028-02-29'),true);
  for(const item of [
    {...base,expiryLots:[earlier,later],expiry:earlier.date},
    {...base,expiryLots:[earlier],expiry:later.date},
    {...base,expiryLots:[later,earlier],expiry:later.date},
    {...base,expiryLots:[earlier,earlier],expiry:earlier.date},
    {...base,producePacks:[{...bunch,count:2}]},
    {...base,producePacks:[{...bunch,count:1.5}]},
    {...base,category:'Wine',producePacks:[bunch]},
    {...base,unitSize:2,producePacks:[bunch]}
  ])assert.equal(validate(item),false);
  assert.equal(validate({...base,expiryLots:[earlier],expiry:earlier.date,producePacks:[bunch]}),true);
});

test('a deduction consumes earliest-expiring quantities and only opens packs when needed',()=>{
  const item={...base,quantity:17,producePacks:[{...bunch,count:2}],expiryLots:[earlier,later],expiry:earlier.date};
  const first=reconcile(item,13);
  assert.equal(first.quantity,17);
  assert.equal(packAmount(first.producePacks),12);
  assert.deepEqual(first.expiryLots,[{...earlier,quantity:2},later]);
  const second=reconcile(item,10);
  assert.equal(packAmount(second.producePacks),6);
  assert.deepEqual(second.expiryLots,[{...later,quantity:3}]);
  assert.equal(second.expiry,later.date);
  assert.equal(validate({...second,quantity:10}),true);
  assert.deepEqual(reconcile(item,0).expiryLots,[]);
  assert.equal(reconcile(item,0).expiry,'');
  assert.equal(packAmount(reconcile(item,0).producePacks),0);
  assert.deepEqual(expiryRows(item),[earlier,later]);
});

test('event closeout applies and validates the same produce packaging and expiry reconciliation',()=>{
  const item={...base,quantity:17,producePacks:[{...bunch,count:2}],expiryLots:[earlier,later],expiry:earlier.date};
  const event={id:'event',date:'2026-12-04'};
  const record=closeout.build(event,[item],[],[{stockId:item.id,taken:10,returned:3}],true,'2026-12-04T10:00:00.000Z');
  const applied=closeout.apply([item],record);
  assert.equal(physical(applied[0]),10);
  assert.equal(packAmount(applied[0].producePacks),6);
  assert.deepEqual(expiryRows(applied[0]),[{...later,quantity:3}]);
  assert.equal(closeout.validate({stock:[item],events:[event]},{stock:applied,events:[{...event,closeout:record}]}),true);
  assert.equal(closeout.validate({stock:[item],events:[event]},{stock:[{...applied[0],expiryLots:[],expiry:''}],events:[{...event,closeout:record}]}),false);
});

test('account API serves Stock logic, persists expiry batches, and rejects quantities beyond physical stock',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'barhq-stock-entries-'));
  const reserved=createServer().listen(0,'127.0.0.1');
  await once(reserved,'listening');
  const port=reserved.address().port;
  await new Promise(resolve=>reserved.close(resolve));
  const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{if(child.exitCode===null){child.kill();await once(child,'close');}fs.rmSync(dir,{recursive:true,force:true})});
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited')})]);
  let cookie='';
  async function req(url,method,body){
    const res=await fetch('http://127.0.0.1:'+port+url,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
    cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie;
    return {status:res.status,...await res.json()};
  }
  assert.equal((await fetch('http://127.0.0.1:'+port+'/stock-entries.js')).status,200);
  const registered=await req('/api/register','POST',{name:'Stock test',email:'entries@example.test',password:'just-a-test-1234',plan:'professional',country:'NL',language:'en'});
  assert.equal(registered.status,201);
  registered.db.stock.push({...base,expiry:earlier.date,expiryLots:[earlier],producePacks:[bunch]});
  const saved=await req('/api/workspace','PUT',{db:registered.db,version:registered.version});
  assert.equal(saved.status,200);
  saved.db.stock[0].quantity=5;
  const rejected=await req('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(rejected.status,400);
  assert.match(rejected.error,/Invalid expiry batches or produce packs/);
  const persisted=await req('/api/session','GET');
  assert.equal(persisted.db.stock[0].quantity,8);
  assert.deepEqual(persisted.db.stock[0].expiryLots,[earlier]);
});
