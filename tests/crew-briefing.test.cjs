const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createServer}=require('node:net');
const {DatabaseSync}=require('node:sqlite');
const os=require('node:os');
const path=require('node:path');
const crew=require('../public/crew-briefing.js');

function fixture(){
  return {
    id:'event-crew-test',name:'Crew event <b>safe</b>',date:'2026-12-05',location:'Operative hall',
    guests:35,drinks:2,hours:4,client:'secret-client-identity',recipe:'secret-featured-recipe',notes:'secret-business-notes',
    revenue:12731,otherCosts:8332,
    brief:{endDate:'2026-12-06',meetingPoint:'West door',dressCode:'All black',schedule:'15:00 prepare <script>bad()</script>',paymentTerms:'secret-payment',invoiceReference:'secret-PO',eventManager:'secret-contact',serviceNotes:'secret-service-notes'},
    staff:[{memberId:'member-secret',name:'Alex',rate:12348,start:'20:00',end:'02:00',breakMinutes:30,hours:5.5,shiftDate:'2026-12-06'}],
    equipment:[],menu:[]
  };
}
test('only crew-operational information is projected, dates are safe, and HTML is escaped',()=>{
  const event=fixture();
  event.equipment=[{equipmentId:'internal-id',name:'Icebox',quantity:1,location:'secret-warehouse',price:10102}];
  event.menu=[{recipeId:'internal-id',name:'Green drink',planned:40,served:9,cost:10103}];
  const view=crew.snapshot(event,'nl');
  assert.deepEqual(Object.keys(view),['language','name','date','endDate','location','guests','meetingPoint','dressCode','crewMeals','environment','barType','schedule','crew','equipment','menu']);
  assert.deepEqual(view.crew,[{name:'Alex',date:'2026-12-06',start:'20:00',end:'02:00'}]);
  assert.deepEqual(view.equipment,[{name:'Icebox',quantity:1}]);
  assert.deepEqual(view.menu,[{name:'Green drink',planned:40}]);
  const rendered=crew.markup(view);
  assert.match(rendered,/Crew event &lt;b&gt;safe&lt;\/b&gt;/);
  assert.match(rendered,/volgende dag/);
  assert.doesNotMatch(rendered,/<script>|secret-|12731|12348|10102|10103/);
  assert.equal(crew.snapshot({date:'2026-99-99'}).date,'');
});

test('server issues owner-only, fragment-addressed, expiring and revocable briefing links without leaking private data',{timeout:8000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'barhq-share-'));
  const server=createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  t.after(async()=>{
    if(child.exitCode===null){child.kill();await once(child,'close');}
    fs.rmSync(dir,{recursive:true,force:true});
  });
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited before listening');})]);
  async function req(url,data,cookie){
    const headers={'Content-Type':'application/json'};
    if(cookie)headers.Cookie=cookie;
    return fetch('http://127.0.0.1:'+port+url,data===undefined?{headers}:{method:url==='/api/workspace'?'PUT':'POST',headers,body:JSON.stringify(data)});
  }
  async function register(email){
    const res=await req('/api/register',{name:'Crew QA',email,password:'just-a-test-1234',plan:'professional',country:'NL',language:'nl'});
    assert.equal(res.status,201);
    return {account:await res.json(),cookie:res.headers.get('set-cookie').split(';')[0]};
  }
  const owner=await register('crew-owner@example.test'),stranger=await register('crew-stranger@example.test');
  const event=fixture(),eventId=event.id;
  owner.account.db.events.push(event);
  const put=await req('/api/workspace',{db:owner.account.db,version:owner.account.version},owner.cookie);
  assert.equal(put.status,200);
  let ws=await put.json();
  assert.equal((await req('/api/crew/create',{eventId})).status,401);
  assert.equal((await req('/api/crew/create',{eventId},stranger.cookie)).status,404);
  assert.equal((await req('/api/crew/revoke',{eventId},stranger.cookie)).status,404);

  const first=await req('/api/crew/create',{eventId},owner.cookie);
  assert.equal(first.status,201);
  assert.equal(first.headers.get('cache-control'),'no-store');
  const firstLink=await first.json();
  assert.ok(crew.tokenValid(firstLink.token));
  assert.ok(firstLink.expiresAt>Date.now()+71*60*60*1000);
  const db=new DatabaseSync(path.join(dir,'barhq.sqlite'));
  t.after(()=>db.close());
  const stored=db.prepare('SELECT * FROM crew_share').get();
  assert.notEqual(stored.token_hash,firstLink.token);
  assert.match(stored.token_hash,/^[a-f0-9]{64}$/);

  const publicPage=await req('/crew#'+firstLink.token);
  assert.equal(publicPage.status,200);
  assert.equal(publicPage.headers.get('cache-control'),'no-store');
  assert.equal(publicPage.headers.get('referrer-policy'),'no-referrer');
  assert.match(publicPage.headers.get('x-robots-tag'),/noindex/);
  const publicHtml=await publicPage.text();
  assert.match(publicHtml,/crew-briefing\.js/);
  assert.doesNotMatch(publicHtml,new RegExp(firstLink.token));
  const firstPublic=await req('/api/crew/read',{token:firstLink.token});
  assert.equal(firstPublic.status,200);
  assert.equal(firstPublic.headers.get('cache-control'),'no-store');
  const publicBody=await firstPublic.json();
  assert.equal(publicBody.language,'nl');
  assert.equal(publicBody.meetingPoint,'West door');
  assert.doesNotMatch(JSON.stringify(publicBody),/secret-|12731|12348|crew-owner/);

  const second=await req('/api/crew/create',{eventId},owner.cookie).then(r=>r.json());
  assert.notEqual(second.token,firstLink.token);
  assert.equal((await req('/api/crew/read',{token:firstLink.token})).status,404);
  assert.equal((await req('/api/crew/read',{token:second.token})).status,200);

  const status=await req('/api/crew/status',{eventId},owner.cookie).then(r=>r.json());
  assert.deepEqual(Object.keys(status),['expiresAt']);
  db.prepare('UPDATE crew_share SET expires_at=?').run(Date.now()-1000);
  assert.equal((await req('/api/crew/read',{token:second.token})).status,404);

  const third=await req('/api/crew/create',{eventId},owner.cookie).then(r=>r.json());
  assert.equal((await req('/api/crew/revoke',{eventId},owner.cookie)).status,200);
  assert.equal((await req('/api/crew/read',{token:third.token})).status,404);

  const fourth=await req('/api/crew/create',{eventId},owner.cookie).then(r=>r.json());
  ws.db.events=[];
  assert.equal((await req('/api/workspace',{db:ws.db,version:ws.version},owner.cookie)).status,200);
  assert.equal((await req('/api/crew/read',{token:fourth.token})).status,404);
});
