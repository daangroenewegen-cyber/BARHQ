const assert=require('node:assert/strict');
const test=require('node:test');
const {conflicts}=require('../public/booking-review.js');
const shift=(start,end,memberId='alex')=>({memberId,start,end});
const event=(id,date,staff=[],endDate)=>({id,name:id,date,staff,brief:{endDate}});
test('detects an overlapping crew assignment and identifies the existing booking',()=>{
  const existing=event('Canal House Launch','2026-12-06',[shift('15:30','23:30')]);
  const [[clash]]=conflicts(event('','2026-12-06'),[shift('17:00','22:00')],[existing]);
  assert.equal(clash.eventName,'Canal House Launch');
  assert.equal(clash.exact,true);
});
test('allows back-to-back shifts without counting the shared endpoint',()=>{
  assert.deepEqual(conflicts(event('','2026-12-06'),[shift('19:00','22:00')],[event('other','2026-12-06',[shift('15:30','19:00')])]),[[]]);
});
test('detects a shift crossing midnight on the following day',()=>{
  const [[clash]]=conflicts(event('','2026-12-07'),[shift('00:15','02:00')],[event('other','2026-12-06',[shift('20:00','01:00')])]);
  assert.equal(clash.exact,true);
});
test('does not conflict with a different crew member or itself while editing',()=>{
  assert.deepEqual(conflicts(event('same','2026-12-06'),[shift('17:00','22:00')],[event('same','2026-12-06',[shift('16:00','20:00')]),event('other','2026-12-06',[shift('16:00','20:00','noor')])]),[[]]);
});
test('flags missing shift times as advisory only',()=>{
  const [[clash]]=conflicts(event('','2026-12-06'),[shift('17:00','22:00')],[event('other','2026-12-06',[shift('','')])]);
  assert.equal(clash.exact,false);
});
test('treats a multi-day booking without shift dates as advisory',()=>{
  const [[clash]]=conflicts(event('','2026-12-07'),[shift('17:00','22:00')],[event('festival','2026-12-06',[shift('17:00','22:00')],'2026-12-08')]);
  assert.equal(clash.exact,false);
});
test('detects overlapping rows for the same person within one event',()=>{
  const [a,b]=conflicts(event('same','2026-12-06'),[shift('17:00','22:00'),shift('20:00','23:00')],[]);
  assert.equal(a[0].sameEvent,true);
  assert.equal(b[0].exact,true);
});
test('account drafts stay scoped to the signed-in account and this tab',()=>{
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8');
  const source=html.slice(html.indexOf('const draftMemory='),html.indexOf('const draftRowContainers='));
  const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
  const session=storage(), local=storage();
  const harness=new Function('sessionStorage','localStorage','localKey', 'let mode="server",account={id:"one"};'+source+
    'return {put:(k,v)=>{scopedDrafts().set(k,v);persistDrafts()},get:readDraft,switchTo:id=>{account={id}},toDemo:()=>{mode="demo"}}');
  const first=harness(session,local,'barhq-test');
  const draft={base:['Draft'],open:[],rows:{}};
  first.put('new',draft);
  first.switchTo('two');
  assert.equal(first.get('new'),undefined);
  first.switchTo('one');
  assert.deepEqual(first.get('new'),draft);
  first.toDemo();
  assert.equal(first.get('new'),undefined);
  assert.deepEqual(harness(session,local,'barhq-test').get('new'),draft);
  assert.equal(harness(storage(),local,'barhq-test').get('new'),undefined);
});
