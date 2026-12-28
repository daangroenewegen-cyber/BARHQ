const assert=require('node:assert/strict');
const test=require('node:test');
const {isActive,physical,usable,validate}=require('../public/stock-reservations');
const date='2026-12-03';
const gin={id:'gin',name:'Gin',unit:'l',unitSize:.7,closed:2,remaining:.1};
const row=(quantity,unit='ml',stockId='gin')=>({stockId,unit,quantity});
const event=(id,quantity,start='2026-12-05',endDate='')=>({id,date:start,brief:{endDate},stockReservations:quantity?[row(quantity)]:[]});
const db=(events=[],stock=[gin])=>({events,stock});
test('aggregates future and ongoing holds, excluding past and closed events',()=>{
  const past=event('past',700,'2026-12-01','2026-12-02');
  const ongoing=event('ongoing',150,'2026-12-01','2026-12-03');
  const own=event('own',400),later=event('later',600);
  const closed={...event('closed',300,'2026-12-01','2026-12-05'),closeout:{version:1,at:date+'T12:00:00.000Z',crew:[],stock:[]}};
  assert.equal(physical(gin),1500);
  assert.equal(isActive(past,date),false);
  assert.equal(isActive(ongoing,date),true);
  assert.equal(isActive(closed,date),false);
  assert.deepEqual(usable(gin,[past,ongoing,own,later,closed],date,'own'),{
    stockId:'gin',unit:'ml',present:1500,reserved:1150,own:400,others:750,incompatible:0,
    available:350,availableForEvent:750,excess:0
  });
});
test('rejects new overbooking and permits reservation, release and stocktake without depletion',()=>{
  const previous=db([event('existing',900)]);
  assert.deepEqual(validate(db([event('existing',900),event('new',650)]),previous,date),{
    kind:'overbooked',stockId:'gin',present:1500,reserved:1550,name:'Gin'
  });
  assert.equal(validate(db([event('existing',900),event('new',600)]),previous,date),null);
  const reduced={...gin,closed:1};
  const m=db([event('existing',900)],[reduced]);
  assert.equal(validate(m,previous,date),null);
  assert.ok(Math.abs(usable(reduced,m.events,date).excess-100)<1e-8);
  assert.equal(validate(db([event('existing',0)],[reduced]),m,date),null);
});
test('validates input schema and unit; existing unmatched reservations stay releasable',()=>{
  const base=db([event('existing',300)]);
  const malformed=structuredClone(base);
  malformed.events[0].stockReservations.push(row(100));
  assert.equal(validate(malformed,base,date).kind,'invalid');
  malformed.events[0].stockReservations=[{...row(100),unknown:true}];
  assert.equal(validate(malformed,base,date).kind,'invalid');
  malformed.events[0].stockReservations=[row(100,'g')];
  assert.equal(validate(malformed,base,date).kind,'incompatible');
  const changed={...gin,unit:'piece',unitSize:0,quantity:55};
  assert.equal(validate(db(base.events,[changed]),base,date),null);
  assert.equal(usable(changed,base.events,date).incompatible,1);
  assert.equal(validate(db([event('existing',0)],[]),base,date),null);
});
test('past events cannot place new holds and rescheduling re-checks availability',()=>{
  const old=event('reopened',1200,'2026-11-27');
  assert.equal(validate(db([old]),db(),date).kind,'past');
  const other=event('other',500);
  assert.equal(validate(db([event('reopened',1200),other]),db([old,other]),date).kind,'overbooked');
});
test('prep and stock show available quantities and the release at closeout',()=>{
  const fs=require('node:fs'),path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
  const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>',html.indexOf('<script>'))).replace('boot();','');
  const overlay={innerHTML:''};
  const output=new Function('eventPreparation','stockReservations','document',js+`
    let app=fresh(); addDemoExamples(app,'2026-12-03'); db=app; mode='demo';
    const target=db.events.find(e=>e.name==='Canal House Launch');
    const gin=db.stock.find(x=>x.name==='London dry gin');
    target.stockReservations=[{stockId:gin.id,unit:'ml',quantity:50}];
    db.events.push({id:'another',date:'2026-12-10',name:'Another event',stockReservations:[{stockId:gin.id,unit:'ml',quantity:25}]});
    eventPrep(target.id);
    const open={summary:stockHoldSummary(gin),prep:$('overlay').innerHTML};
    target.closeout={version:1,at:'2026-12-03T12:00:00.000Z',crew:[],stock:[]};
    eventPrep(target.id);
    return {open,closed:{summary:stockHoldSummary(gin),prep:$('overlay').innerHTML}};
  `)(require('../public/event-prep'),{...require('../public/stock-reservations'),referenceDay:()=>date},{
    activeElement:null,
    getElementById(id){return id==='overlay'?overlay:{addEventListener(){},showModal(){}};}
  });
  assert.match(output.open.summary,/Physical.*Reserved.*75 ml.*Available/);
  assert.match(output.open.prep,/Held for others: 25 ml/);
  assert.match(output.open.prep,/Held for this event: 50 ml/);
  assert.match(output.open.prep,/value="50" data-stock-id="sample-gin"/);
  assert.match(output.open.prep,/Release all reservations/);
  assert.match(output.closed.summary,/Physical.*Reserved.*25 ml.*Available/);
  assert.match(output.closed.prep,/Stock reservations released at closeout/);
  assert.doesNotMatch(output.closed.prep,/name="stockHold"|Release all reservations/);
});
test('account API rejects overbooking and preserves stock and reservations across normal edits',async t=>{
  const {spawn}=require('node:child_process'),{createServer}=require('node:net');
  const {mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),path=require('node:path');
  const temp=mkdtempSync(path.join(tmpdir(),'barhq-holds-'));
  const socket=createServer();
  const port=await new Promise((resolve,reject)=>{
    socket.once('error',reject);
    socket.listen(0,'127.0.0.1',()=>{const address=socket.address().port;socket.close(()=>resolve(address));});
  });
  const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:temp},stdio:['ignore','pipe','pipe']});
  t.after(()=>{child.kill();rmSync(temp,{recursive:true,force:true});});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Server did not start')),5000);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',code=>{clearTimeout(timer);reject(new Error('Server exited: '+code));});
    child.stdout.once('data',()=>{clearTimeout(timer);resolve();});
  });
  let cookie;
  async function call(route,method,data){
    const res=await fetch('http://127.0.0.1:'+port+route,{
      method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)
    });
    cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie;
    return {status:res.status,...await res.json()};
  }
  const user=await call('/api/register','POST',{email:'holds@example.test',password:'barhq-test-only-123',name:'Hold test',plan:'professional',country:'NL',language:'en'});
  assert.equal(user.status,201);
  const eventInput=(id,quantity)=>({...event(id,quantity,'2099-12-05'),name:id,location:'',notes:'',guests:10,drinks:2,hours:3,client:'',recipe:''});
  const data=user.db;
  data.stock.push({...gin,open:1,category:'Spirits',quantity:0,cost:10,minimum:0,supplier:'',location:'',expiry:'',notes:''});
  data.events.push(eventInput('first',1000),eventInput('second',600));
  const tooMuch=await call('/api/workspace','PUT',{db:data,version:user.version});
  assert.equal(tooMuch.status,409);
  data.events[1].stockReservations[0].quantity=500;
  const saved=await call('/api/workspace','PUT',{db:data,version:user.version});
  assert.equal(saved.status,200,JSON.stringify(saved));
  assert.deepEqual(saved.db.stock,data.stock);
  saved.db.events[0].name='Changed name';
  delete saved.db.events[0].stockReservations;
  const edited=await call('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(edited.status,200,JSON.stringify(edited));
  assert.deepEqual(edited.db.events[0].stockReservations,[row(1000)]);
  edited.db.events[0].stockReservations=[];
  const released=await call('/api/workspace','PUT',{db:edited.db,version:edited.version});
  assert.equal(released.status,200,JSON.stringify(released));
  assert.deepEqual(released.db.events[0].stockReservations,[]);
  assert.deepEqual(released.db.stock,data.stock);
});
