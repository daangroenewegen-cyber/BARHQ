const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createServer}=require('node:net');
const os=require('node:os');
const path=require('node:path');

const htmlPath=path.join(__dirname,'../public/index.html');

test('agenda groups crew by actual shift date and identifies an undated legacy row and an overnight end',()=>{
  const html=fs.readFileSync(htmlPath,'utf8');
  const code=html.slice(html.indexOf('function agendaCrew('),html.indexOf('function agendaEquipment('));
  const output=new Function('db','ui','E','dateFmt','reviewText',code+'return agendaCrew({date:"2026-12-06",brief:{endDate:"2026-12-07"},staff:[{name:"Night",start:"22:00",end:"01:00",hours:3,shiftDate:"2026-12-07"},{name:"Legacy",hours:2},{name:"Early",start:"15:00",end:"17:00",hours:2,shiftDate:"2026-12-06"}]})')({team:[]},String,String,String,en=>en);
  assert.ok(output.indexOf('2026-12-06')<output.indexOf('2026-12-07'));
  assert.ok(output.indexOf('2026-12-07')<output.indexOf('Day not assigned'));
  assert.match(output,/22:00 – 01:00 \(\+1 day\)/);
});

test('the shift date is appended after the existing positional draft controls',()=>{
  const html=fs.readFileSync(htmlPath,'utf8');
  const code=html.slice(html.indexOf('function staffRow('),html.indexOf('function staffSelected('));
  const row=new Function('db','select','field','ui',code+'return staffRow({})')({team:[]},k=>k+' ',k=>k+' ',String);
  assert.match(row,/memberId start end breakMinutes rate hours shiftDate/);
});

test('account API rejects invalid shift dates and exact overlap, but accepts dated non-overlap and legacy rows',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'barhq-dated-crew-'));
  const reservation=createServer().listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const port=reservation.address().port;
  await new Promise(resolve=>reservation.close(resolve));
  const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{
    if(child.exitCode===null){child.kill();await once(child,'close');}
    fs.rmSync(dir,{recursive:true,force:true});
  });
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited before listening');})]);
  let cookie='';
  async function req(url,method,body){
    const res=await fetch('http://127.0.0.1:'+port+url,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
    cookie=res.headers.get('set-cookie')?.split(';')[0]||cookie;
    return {status:res.status,...await res.json()};
  }
  const register=await req('/api/register','POST',{name:'Crew QA',email:'crew-qa@example.test',password:'just-a-test-1234',plan:'professional',country:'NL',language:'en'});
  assert.equal(register.status,201);
  const event=(id,date,brief,staff)=>({id,name:id,date,brief,staff,guests:40,drinks:2,hours:3,client:'',recipe:'',location:'',notes:''});
  const alex={memberId:'member1',name:'Alex',hours:3,rate:30,breakMinutes:0,start:'22:00',end:'01:00',shiftDate:'2026-12-07'};
  register.db.events.push(event('Festival','2026-12-06',{endDate:'2026-12-07'},[alex]));
  const saved=await req('/api/workspace','PUT',{db:register.db,version:register.version});
  assert.equal(saved.status,200);
  assert.equal(saved.db.events[0].staff[0].shiftDate,'2026-12-07');
  saved.db.events[0].staff[0].shiftDate='2026-12-08';
  const invalid=await req('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(invalid.status,400);
  assert.match(invalid.error,/crew shift date/);
  saved.db.events[0].staff[0].shiftDate='2026-12-07';
  saved.db.events.push(event('Other','2026-12-08',{},[{...alex,start:'00:30',end:'02:00',shiftDate:'2026-12-08'}]));
  const blocked=await req('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(blocked.status,409);
  assert.match(blocked.error,/Festival/);
  saved.db.events[1].staff[0].start='01:00';
  saved.db.events.push(event('Old','2026-12-06',{endDate:'2026-12-07'},[{...alex,shiftDate:undefined}]));
  const recovered=await req('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(recovered.status,200);
  recovered.db.events[0].staffingMode='solo';
  const conflictingSolo=await req('/api/workspace','PUT',{db:recovered.db,version:recovered.version});
  assert.equal(conflictingSolo.status,400);
  assert.match(conflictingSolo.error,/solo booking cannot have assigned crew/);
  recovered.db.events[0].staff=[];
  const solo=await req('/api/workspace','PUT',{db:recovered.db,version:recovered.version});
  assert.equal(solo.status,200);
  assert.equal(solo.db.events[0].staffingMode,'solo');
  const readBack=await req('/api/session','GET');
  assert.equal(readBack.db.events[0].staffingMode,'solo');

});
