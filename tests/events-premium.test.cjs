const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const src=html.slice(html.indexOf("let eventCalendarWindow='all';"),html.indexOf("let activeCloseout="));
const run=new Function('nl',src+`
  let editId=null;
  const db={clients:[{id:'one',name:'Canal Studio'}]};
  const today=()=>'2026-12-10';
  const reviewText=(en,nederlands)=>nl?nederlands:en;
  const ui=text=>text;
  const E=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const empty=x=>'<empty>'+x+'</empty>';
  const eventDateTile=event=>'<time>'+event.date+'</time>';
  const agendaDateRange=(date,until)=>[date,until].filter(Boolean).join(' to ');
  const gearBookingBadge=()=>'<span>Gear</span>';
  const eventInvoicePanel=()=>'<details><summary>Invoice panel</summary></details>';
  const eventReadinessDetails=()=>({counts:{blocked:1,unconfirmed:0}});
  const eventReadinessLabel=()=>reviewText('1 blocked','1 geblokkeerd');
  const searchBox=()=>'<input type="search">';
  const canWrite=()=>true;
  const eventCalendarExport={};
  const btn=(text,action)=>'<button data-action="'+action+'">'+text+'</button>';
  let refresh=0;
  const refreshRecordList=()=>refresh++;
  return {eventCalendarCard,eventCalendarCards,eventCalendarControls,eventCalendarSelection,eventCalendarPeriod,eventToolsChanged,setEventCalendarWindow,getRefresh:()=>refresh};
`);
const card={id:'a',name:'Canal <Launch>',date:'2026-12-08',brief:{endDate:'2026-12-11'},location:'Warehouse',client:'one',guests:1,menu:[{}]};
test('calendar separates event periods, counting a multi-day booking by its active end date',()=>{
  const api=run(false);
  const old={...card,id:'old',name:'Old dinner',date:'2026-12-05',brief:{}};
  const upcoming={...card,id:'next',name:'Next dinner',date:'2026-12-14',brief:{}};
  assert.equal(api.eventCalendarPeriod(card,'2026-12-10'),'upcoming');
  const rendered=api.eventCalendarCards([old,upcoming,card]);
  assert.ok(rendered.indexOf('Today &amp; upcoming')<rendered.indexOf('Past bookings'));
  assert.ok(rendered.indexOf('Canal &lt;Launch>')<rendered.indexOf('Next dinner'));
  assert.ok(rendered.indexOf('Next dinner')<rendered.indexOf('Old dinner'));
});
test('calendar keeps agenda and checklist primary without losing supporting actions',()=>{
  const api=run(false), rendered=api.eventCalendarCard(card);
  const tools=rendered.indexOf('data-event-tools=');
  for(const name of ['data-event-agenda=','data-readiness-event=','Warehouse','1 guest','Canal Studio','1 blocked']){
    assert.ok(rendered.indexOf(name)>=0&&rendered.indexOf(name)<tools,name);
  }
  for(const name of ['Duplicate as draft','Close out event','Invoice panel','Prep &amp; packing sheet','Prep event menu','Download calendar (.ics)']){
    assert.ok(rendered.indexOf(name)>tools,name);
  }
  api.eventToolsChanged({dataset:{eventTools:'a'},open:true});
  assert.match(api.eventCalendarCard(card),/data-event-tools="a"[^>]+open>/);
});
test('date filters constrain search results, announce selection, and have Dutch labels',()=>{
  const api=run(true), attrs={}; const old={date:'2026-12-01'};
  const other={setAttribute:(key,value)=>attrs.other=value};
  const button={dataset:{eventWindow:'past'},setAttribute:(key,value)=>attrs.button=value,parentElement:{querySelectorAll:()=>[other,button]}};
  api.setEventCalendarWindow(button);
  assert.deepEqual(attrs,{other:'false',button:'true'});
  assert.equal(api.getRefresh(),1);
  assert.deepEqual(api.eventCalendarSelection([card,old],'2026-12-10'),[old]);
  assert.match(api.eventCalendarControls(),/data-event-window="past" aria-pressed="true"[^>]+>Afgelopen/);
  assert.match(api.eventCalendarCard(card),/Evenementchecklist/);
});
