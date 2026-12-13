const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const {createCalendar} = require('../public/event-calendar-export.js');
const now=new Date('2026-12-03T09:30:25.411Z');
const event={id:'canal',name:'Canal House',date:'2026-12-20',brief:{endDate:'2026-12-21',eventManager:'Not exported',invoiceReference:'No invoice ref'},location:'Private address',revenue:12345};
const unfold=text=>text.replace(/\r\n /g,'');
test('exports a saved event as inclusive all-day dates without inviting or leaking optional metadata',()=>{
  const {text,filename}=createCalendar(event,{now});
  assert.equal(filename,'canal-house-2026-12-20.ics');
  assert.match(text,/DTSTAMP:20261203T093025Z\r\n/);
  assert.match(text,/DTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261222/);
  assert.match(text,/SUMMARY:Canal House/);
  assert.doesNotMatch(text,/METHOD|ORGANIZER|ATTENDEE|Not exported|No invoice ref|Private address|12345/);
});
test('uses explicit dates, floating times and next-day midnight crossing for crew',()=>{
  const staff=[{memberId:'noor',name:'Noor Bell',shiftDate:'2026-12-21',start:'22:00',end:'01:00',rate:4567},
    {memberId:'alex',name:'Alex Morgan',start:'16:00',end:'23:00'},
    {memberId:'sam',name:'Sam Lee',shiftDate:'2026-12-24',start:'15:00',end:'16:00'},
    {memberId:'riley',name:'Riley Reed',shiftDate:'2026-12-20',start:'13:00',end:'13:00'}];
  const result=createCalendar({...event,staff},{now});
  const text=unfold(result.text);
  assert.equal(result.shiftCount,1);
  assert.equal(result.omittedCount,3);
  assert.match(text,/UID:canal\.noor\.1@shifts\.barhq/);
  assert.match(text,/DTSTART:20261221T220000\r\nDTEND:20261222T010000/);
  assert.match(text,/SUMMARY:Noor Bell · Canal House/);
  assert.doesNotMatch(text,/TZID|Alex Morgan|Sam Lee|Riley Reed|4567/);
  staff[0].end='02:00';
  assert.match(createCalendar({...event,staff},{now}).text,/UID:canal\.noor\.1@shifts\.barhq/);
});
test('accepts timed crew on a single-day booking including leap-day boundary',()=>{
  const staff=[{memberId:'m',name:'Member',start:'23:30',end:'02:10'}];
  const result=createCalendar({...event,date:'2028-02-29',brief:{},staff},{now});
  assert.equal(result.shiftCount,1);
  assert.match(result.text,/DTSTART:20280229T233000\r\nDTEND:20280301T021000/);
  assert.equal(createCalendar({...event,date:'2027-02-29',brief:{}},{now}),null);
  assert.equal(createCalendar({...event,id:'',brief:{}},{now}),null);
});
test('escapes injection and folds by UTF-8 bytes without splitting characters',()=>{
  const name='A, b; c\\d\r\nATTENDEE:intruder@example.com '+('🍸ä'.repeat(35));
  const result=createCalendar({...event,name},{now});
  assert.match(unfold(result.text),/SUMMARY:A\\, b\\; c\\\\d\\nATTENDEE:intruder@example\.com/);
  assert.doesNotMatch(result.text,/\r\nATTENDEE:/);
  assert.ok(result.text.split('\r\n').every(line=>Buffer.byteLength(line,'utf8')<=75));
  assert.match(unfold(result.text),/🍸ä🍸ä/);
});
test('calendar buttons are rendered only for saved event cards',()=>{
  const html=fs.readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8');
  assert.match(html,/data-calendar-export/);
  const fn=html.slice(html.indexOf('function downloadEventCalendar'),html.indexOf('function openInvalidEventSection'));
  assert.match(fn,/db\.events\.find/);
  assert.match(fn,/downloadEventCalendar\(this\.dataset\.calendarExport\)/);
  assert.match(fn,/URL\.revokeObjectURL/);
});
test('the download action creates one ICS file for a saved booking and none for a draft',async()=>{
  const html=fs.readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8');
  const start=html.indexOf('function downloadEventCalendar');
  const finish=html.indexOf('function eventCalendarCards',start);
  assert.ok(start>=0&&finish>start);
  const local={object:null,appended:[],clicks:0,toast:[]};
  const document={
    createElement(tag){
      assert.equal(tag,'a');
      return {click(){local.clicks++;},remove(){}};
    },
    body:{append(link){local.appended.push(link);}}
  };
  const lookup=new Function('db','reviewText','eventCalendarExport','URL','Blob','document','setTimeout','toast',
    html.slice(start,finish)+';return downloadEventCalendar;');
  const action=lookup({events:[event]},english=>english,{createCalendar},{
    createObjectURL(blob){local.object=blob;return 'blob:test';},
    revokeObjectURL(url){assert.equal(url,'blob:test');}
  },Blob,document,fn=>fn(),(...parts)=>local.toast.push(parts));
  action('unsaved');action(event.id);
  assert.equal(local.clicks,1);
  assert.match(local.appended[0].download,/canal-house-2026-12-20\.ics$/);
  assert.match(await local.object.text(),/BEGIN:VCALENDAR/);
  assert.match(local.toast[0][0],/Save a valid event date/);
});
