const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{once}=require('node:events'),{createServer}=require('node:net');
const cases=require('../public/stock-cases');
const holds=require('../public/stock-reservations');
const prep=require('../public/event-prep');
const stock={id:'soda',name:'Sparkling water',category:'Mixers',unit:'ml',unitSize:200,closed:29,casePacks:{12:2},open:1,remaining:100,bottleAmounts:[100],quantity:0,cost:0.65,minimum:100,expiry:'',supplier:'',location:'',notes:''};

test('mixed cases and loose containers yield the same sealed, available, and prep volume',()=>{
  assert.equal(cases.sealed(5,{12:2}),29);
  assert.equal(cases.sealed(2,{6:2,12:1,24:1}),50);
  assert.deepEqual(cases.normalize({6:0,12:2}),{12:2});
  assert.equal(cases.loose(stock),5);
  assert.equal(cases.loose({unitSize:200,closed:29}),29);
  assert.equal(holds.physical(stock),5900);
  assert.equal(holds.physical({...stock,casePacks:undefined}),5900);
  assert.equal(holds.physical({...stock,unit:'can',unitSize:1,remaining:0}),29);
  const event={id:'one',date:'2026-12-04',menu:[{recipeId:'sparkle',planned:30}]};
  const recipe={id:'sparkle',name:'Fizz',servings:1,ingredients:[{name:'Water',unit:'ml',qty:200,link:'stock:soda'}]};
  const result=prep.createPrep(event,{stock:[stock],recipes:[recipe]});
  assert.equal(result.items[0].required,6000);
  assert.equal(result.items[0].shortage,100);
});

test('unpacking moves bottles into loose sealed stock without changing totals or opening containers',()=>{
  const unpacked={...stock,casePacks:cases.unpack(stock,12)};
  assert.deepEqual(unpacked.casePacks,{12:1});
  assert.equal(cases.loose(unpacked),17);
  assert.equal(unpacked.open,1);
  assert.equal(holds.physical(unpacked),holds.physical(stock));
  assert.deepEqual(cases.unpack(unpacked,12),{});
  assert.equal(cases.unpack(stock,24),null);
  assert.deepEqual(stock.casePacks,{12:2});
});

test('bad counts, unsupported sizes and inconsistent case totals are rejected',()=>{
  for(const bad of [{24:2},{12:2.5},{12:-1},{12:'2'},{10:1},[],null,JSON.parse('{"__proto__":1}')]){
    assert.equal(cases.valid({...stock,casePacks:bad}),false);
  }
  assert.equal(cases.valid({...stock,unitSize:0}),false);
  assert.equal(cases.valid({...stock,unitSize:0,casePacks:{}}),true);
  assert.equal(cases.sealed(1e9,{6:1}),null);
});

test('account API saves case breakdowns and rejects totals that exceed sealed stock',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'barhq-cases-'));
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
  assert.equal((await fetch('http://127.0.0.1:'+port+'/stock-cases.js')).status,200);
  const registered=await req('/api/register','POST',{name:'Case test',email:'case@example.test',password:'just-a-test-1234',plan:'professional',country:'NL',language:'en'});
  assert.equal(registered.status,201);
  registered.db.stock.push(stock);
  const saved=await req('/api/workspace','PUT',{db:registered.db,version:registered.version});
  assert.equal(saved.status,200);
  assert.deepEqual(saved.db.stock[0].casePacks,{12:2});
  saved.db.stock[0].closed=23;
  const rejected=await req('/api/workspace','PUT',{db:saved.db,version:saved.version});
  assert.equal(rejected.status,400);
  assert.match(rejected.error,/Invalid sealed case counts/);
  const reread=await req('/api/session','GET');
  assert.equal(reread.db.stock[0].closed,29);
  assert.deepEqual(reread.db.stock[0].casePacks,{12:2});
});
