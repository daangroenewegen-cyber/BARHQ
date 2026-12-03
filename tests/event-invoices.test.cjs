const {test}=require('node:test');
const assert=require('node:assert/strict');
const {linked,repeated,reference,validLink}=require('../public/event-invoices.js');
const event={id:'booking',name:'Launch',client:'client1',brief:{invoiceReference:' PO-24 ',projectNumber:'P-24'}};
const invoice={id:'invoice',eventId:'booking',eventInvoiceKind:'deposit',client:{id:'client1'}};
const clients=[{id:'client1'}];
test('associates by event ID, never by similar name or reference',()=>{
  const legacy={id:'legacy',reference:'Launch'};
  const other={...invoice,id:'other',eventId:'other-event'};
  const balance={...invoice,id:'balance',eventInvoiceKind:'balance'};
  assert.deepEqual(linked([legacy,other,invoice,balance],event.id),[invoice,balance]);
  assert.deepEqual(repeated([legacy,other,invoice,balance],event.id,'deposit'),[invoice]);
  assert.deepEqual(linked([legacy],''),[]);
});
test('prefers billing PO, then project number, then event name',()=>{
  assert.equal(reference(event),'PO-24');
  assert.equal(reference({...event,brief:{invoiceReference:' ',projectNumber:'P-24'}}),'P-24');
  assert.equal(reference({...event,brief:{}}),'Launch');
});
test('requires a valid existing event, invoice type and matching client only for linked invoices',()=>{
  assert.ok(validLink(invoice,[event],clients));
  assert.ok(validLink({reference:'old invoice'},[],[]));
  assert.ok(!validLink(invoice,[],clients));
  assert.ok(!validLink(invoice,[event],[]));
  assert.ok(!validLink({...invoice,client:{id:'wrong'}},[event],clients));
  assert.ok(!validLink({...invoice,eventInvoiceKind:'unknown'},[event],clients));
  assert.ok(!validLink({eventId:'booking'},[event],clients));
});
test('account API rejects wrong links and keeps issued links immutable after event deletion',async()=>{
  const {spawn}=require('node:child_process');
  const {once}=require('node:events');
  const net=require('node:net');
  const fs=require('node:fs/promises');
  const path=require('node:path');
  const os=require('node:os');
  const socket=net.createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'barhq-invoice-api-'));
  const child=spawn(process.execPath,['server.js'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:String(port),DATA_DIR:folder,ENABLE_TEST_PLANS:'0'},stdio:['ignore','pipe','pipe']});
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
    const registration=await request('/api/register','POST',{email:'invoice-link@example.test',name:'QA Bartender',password:'fake-password-27',plan:'professional',country:'NL',language:'en'});
    assert.equal(registration.code,201);
    const db=registration.db;
    db.profile.address='Example seller address';
    const client={id:'client1',name:'QA Customer',address:'Example customer address',contact:'',email:'',vatId:'',notes:'',rate:40};
    db.clients.push(client);
    db.events.push({id:'booking',name:'Launch',client:'client1',date:'2026-12-19',guests:40,drinks:2,hours:4,recipe:'',location:'',notes:''});
    const add={id:'invoice',number:'INV-0001',client:{...client},seller:{...db.profile},currency:'EUR',
      issue:'2026-12-01',due:'2026-12-15',service:'2026-12-19',reference:'PO-24',
      taxNote:'',notes:'',lines:[{description:'Deposit',quantity:1,rate:250,tax:21}],status:'Unpaid',
      eventId:'missing',eventInvoiceKind:'deposit'};
    db.invoices.push(add);
    db.sequence=2;
    const rejected=await request('/api/workspace','PUT',{db,version:registration.version});
    assert.equal(rejected.code,400);
    assert.match(rejected.error,/Invalid invoice event/);
    add.eventId='booking';
    const saved=await request('/api/workspace','PUT',{db,version:registration.version});
    assert.equal(saved.code,200,saved.error);
    assert.equal(saved.db.invoices[0].eventId,'booking');
    saved.db.events=[];
    saved.db.invoices[0].status='Paid';
    const paid=await request('/api/workspace','PUT',{db:saved.db,version:saved.version});
    assert.equal(paid.code,200,paid.error);
    assert.equal(paid.db.invoices[0].eventId,'booking');
    delete paid.db.invoices[0].eventId;
    const immutable=await request('/api/workspace','PUT',{db:paid.db,version:paid.version});
    assert.equal(immutable.code,400);
    assert.match(immutable.error,/Issued invoices cannot be removed or changed/);
  }finally{
    await new Promise(resolve=>{
      if(child.exitCode!==null||child.signalCode!==null){resolve();return}
      child.once('exit',resolve);child.kill();
    });
    await fs.rm(folder,{recursive:true,force:true});
  }
});
