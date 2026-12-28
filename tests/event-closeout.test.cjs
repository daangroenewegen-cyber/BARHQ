const {test}=require('node:test');
const assert=require('node:assert/strict');
const {build,validate,apply}=require('../public/event-closeout.js');
const at='2026-12-03T08:30:00.000Z';
const makeEvent=()=>({id:'e',name:'Launch',date:'2026-12-01',staff:[{memberId:'alex',name:'Alex',shiftDate:'2026-12-02',start:'21:00',end:'02:00',hours:4}]});
const makeStock=()=>[
  {id:'loose',name:'Limes',unit:'piece',unitSize:0,quantity:40,open:0,closed:0,remaining:0,bottleAmounts:[]},
  {id:'bottle',name:'Gin',unit:'ml',unitSize:700,quantity:0,open:1,closed:2,remaining:300,bottleAmounts:[300]}
];
const measured=[{stockId:'loose',taken:20,returned:14},{stockId:'bottle',taken:700,returned:300}];
function candidate(applyLoose=true){
  const before={stock:makeStock(),events:[makeEvent()]};
  const record=build(before.events[0],before.stock,[{slot:0,hours:4.5}],measured,applyLoose,at);
  const after={stock:apply(before.stock,record),events:[{...before.events[0],closeout:record}]};
  return {before,after,record};
}
test('preview separately records measured usage and actual crew hours, without altering inputs',()=>{
  const {before,after,record}=candidate();
  assert.equal(record.crew[0].hours,4.5);
  assert.equal(record.crew[0].date,'2026-12-02');
  assert.equal(before.events[0].staff[0].hours,4);
  assert.equal(before.stock[0].quantity,40);
  assert.equal(record.stock[0].used,6);
  assert.equal(after.stock[0].quantity,34);
  assert.equal(record.stock[1].used,400);
  assert.equal(record.stock[1].applied,false);
  assert.deepEqual(after.stock[1],before.stock[1]);
  assert.ok(validate(before,after));
});
test('stock recording with deduction disabled does not change stock',()=>{
  const {before,after,record}=candidate(false);
  assert.equal(record.stock.every(row=>!row.applied),true);
  assert.deepEqual(before.stock,after.stock);
  assert.ok(validate(before,after));
});
test('rejects mismatched stock deltas, changed event schedules and forged closeout records',()=>{
  const {before,after}=candidate();
  const tampered=structuredClone(after);
  tampered.stock[1].open=2;
  assert.equal(validate(before,tampered),false);
  tampered.stock[1].open=1;
  tampered.events[0].date='2026-12-02';
  assert.equal(validate(before,tampered),false);
  tampered.events[0].date='2026-12-01';
  tampered.events[0].closeout.stock[0].used=2;
  assert.equal(validate(before,tampered),false);
});
test('saved closeouts are immutable and cannot be applied or deleted twice',()=>{
  const {before,after,record}=candidate();
  assert.throws(()=>build(after.events[0],after.stock,[],measured,true,at),/already_closed/);
  const duplicate=structuredClone(after);
  duplicate.events[0].closeout.at='2026-12-03T08:31:00.000Z';
  duplicate.stock[0].quantity-=6;
  assert.equal(validate(after,duplicate),false);
  assert.equal(validate(after,{...after,events:[]}),false);
  assert.equal(validate(before,after),true);
  assert.equal(validate(after,structuredClone(after)),true);
  assert.equal(record.stock[0].after,34);
});
test('invalid measurement, duplicate item and insufficient loose stock fail preview',()=>{
  const event=makeEvent(),stock=makeStock();
  assert.throws(()=>build(event,stock,[],[{stockId:'loose',taken:2,returned:3}],true,at),/invalid_stock/);
  assert.throws(()=>build(event,stock,[],[measured[0],measured[0]],true,at),/invalid_stock/);
  assert.throws(()=>build(event,stock,[],[{stockId:'loose',taken:41,returned:0}],true,at),/insufficient_stock/);
});
test('account closeout releases held stock and a stale retry cannot deduct twice',async()=>{
  const {spawn}=require('node:child_process'),{once}=require('node:events');
  const net=require('node:net'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
  const listener=net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'barhq-closeout-api-'));
  const child=spawn(process.execPath,['server.js'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:folder,ENABLE_TEST_PLANS:'0'},stdio:['ignore','pipe','pipe']});
  let cookie='';
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('server did not start')),5000);
      child.stdout.once('data',()=>{clearTimeout(timer);resolve()});
      child.once('error',err=>{clearTimeout(timer);reject(err)});
      child.once('exit',code=>{clearTimeout(timer);reject(Error('server exited with '+code))});
    });
    async function request(route,method,data){
      const response=await fetch('http://127.0.0.1:'+port+route,{
        method,headers:{'Content-Type':'application/json',Cookie:cookie},
        body:data===undefined?undefined:JSON.stringify(data)
      });
      cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;
      return {code:response.status,...await response.json()};
    }
    const registration=await request('/api/register','POST',{email:'closeout@example.test',name:'QA Closeout',password:'fake-password-27',plan:'professional',country:'NL',language:'en'});
    assert.equal(registration.code,201);
    const db=registration.db;
    db.stock.push({...makeStock()[0],category:'Fruit & vegetables',cost:0,minimum:0,supplier:'',location:'',notes:'',expiry:''});
    const now=new Date();
    const date=now.toISOString().slice(0,10);
    const endDate=new Date(+now+86400000).toISOString().slice(0,10);
    const booking=(id,quantity)=>({id,name:id,date,brief:{endDate},guests:40,drinks:2,hours:4,client:'',recipe:'',location:'',notes:'',
      stockReservations:[{stockId:'loose',unit:'piece',quantity}]});
    db.events.push(booking('Launch',20),booking('Reception',20));
    const plan=await request('/api/workspace','PUT',{db,version:registration.version});
    assert.equal(plan.code,200,plan.error);
    const record=build(plan.db.events[0],plan.db.stock,[],[measured[0]],true,now.toISOString());
    plan.db.events[0].closeout=record;
    plan.db.stock=apply(plan.db.stock,record);
    const finalized=await request('/api/workspace','PUT',{db:plan.db,version:plan.version});
    assert.equal(finalized.code,200,finalized.error);
    assert.equal(finalized.db.stock[0].quantity,34);
    const retry=await request('/api/workspace','PUT',{db:plan.db,version:plan.version});
    assert.equal(retry.code,409);
    const current=await request('/api/session','GET');
    assert.equal(current.db.stock[0].quantity,34);
    assert.deepEqual(current.db.events[0].stockReservations,booking('Launch',20).stockReservations);

    current.db.events.push(booking('Tasting',15));
    const overbooked=await request('/api/workspace','PUT',{db:current.db,version:current.version});
    assert.equal(overbooked.code,409);
    current.db.events[2]=booking('Tasting',14);
    const booked=await request('/api/workspace','PUT',{db:current.db,version:current.version});
    assert.equal(booked.code,200,booked.error);
    assert.equal(booked.db.stock[0].quantity,34);
    assert.deepEqual(booked.db.events[0].closeout,record);

    booked.db.events[0].stockReservations[0].quantity=21;
    const closed=await request('/api/workspace','PUT',{db:booked.db,version:booked.version});
    assert.equal(closed.code,400);
    assert.match(closed.error,/Reserve stock before closing out the event/);
  }finally{
    await new Promise(resolve=>{
      if(child.exitCode!==null||child.signalCode!==null){resolve();return}
      child.once('exit',resolve);child.kill();
    });
    await fs.rm(folder,{recursive:true,force:true});
  }
});
