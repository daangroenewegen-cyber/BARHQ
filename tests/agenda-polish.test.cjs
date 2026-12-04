const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const range=html.slice(html.indexOf('function agendaScheduleRows('),html.indexOf('function agendaDateRange('));
const encode=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function agenda(lang='en'){
  return new Function('ui','E','dateFmt','reviewText',range+'return {agendaSchedule,agendaCrewStart,agendaCrewStartMarkup};')(String,encode,String,(en,nl)=>lang==='nl'?nl:en);
}
test('run of show keeps recorded times and mixed notes without inventing steps',()=>{
  const text=agenda().agendaSchedule('15:30 – 16:15 Load in\nAsk <crew> about keys\n19:00 Service');
  assert.match(text,/<time datetime="15:30">15:30<\/time>/);
  assert.match(text,/<time datetime="16:15">16:15<\/time>/);
  assert.match(text,/<time datetime="19:00">19:00<\/time>/);
  assert.match(text,/brief-timeline-note/);
  assert.match(text,/Ask &lt;crew&gt; about keys/);
  assert.doesNotMatch(text,/Crew arrival/);
});
test('crew start comes from valid saved shifts, dated explicitly on multi-day events',()=>{
  const {agendaCrewStart,agendaCrewStartMarkup}=agenda('nl');
  const event={date:'2026-12-10',brief:{endDate:'2026-12-11'},staff:[
    {memberId:'a',shiftDate:'2026-12-11',start:'09:00'},
    {memberId:'b',shiftDate:'2026-12-10',start:'18:00'},
    {memberId:'c',start:'06:00'},
    {memberId:'d',shiftDate:'2026-12-09',start:'06:00'}
  ]};
  assert.deepEqual(agendaCrewStart(event),{day:'2026-12-10',start:'18:00'});
  assert.match(agendaCrewStartMarkup(event),/Eerste geplande crewstart<\/a><strong>2026-12-10 · <time datetime="18:00">/);
  assert.equal(agendaCrewStartMarkup({...event,staff:[]}), '');
  assert.deepEqual(agendaCrewStart({...event,brief:{},staff:[event.staff[2]]}),{day:'2026-12-10',start:'06:00'});
});
test('run sheet format guidance is a persistent accessible description',()=>{
  assert.match(html,/<textarea name="brief_schedule" aria-describedby="event-run-sheet-format">/);
  assert.match(html,/<small id="event-run-sheet-format"/);
});
