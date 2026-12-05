const assert=require('node:assert/strict');
const test=require('node:test');
const {calculate}=require('../public/event-readiness.js');
const workspace={clients:[{id:'client',contact:'Planner'}],team:[{id:'bartender'}]};
const sample={
  date:'2026-12-10',location:'Warehouse',client:'client',
  brief:{schedule:'16:00 Setup'},
  staff:[{memberId:'bartender',start:'17:00',end:'23:00'}],
  equipment:[{equipmentId:'ice',quantity:1}]
};
const prep={planned:[{name:'Drink',serves:50}],issues:[],items:[{name:'Vodka',status:'checked',required:1000,available:1500,shortage:0}]};
const checks={timedSchedule:true,crewConflicts:[],equipmentShortages:[],prep};
const from=(event,checks)=>Object.fromEntries(calculate(event,workspace,checks).rows.map(row=>[row.id,row]));

test('complete means recorded/checkable requirements only, not confirmed staffing sufficiency',()=>{
  const results=calculate(sample,workspace,checks);
  assert.deepEqual(results.counts,{complete:7,unconfirmed:0,blocked:0});
  assert.equal(from(sample,checks).crew.reason,'shiftsRecorded');
});

test('missing headcount, equipment, unentered prep and free-text run sheet remain unconfirmed',()=>{
  const rows=from({...sample,staff:[],equipment:[],brief:{schedule:'Ask the organiser'}},{...checks,timedSchedule:false,prep:undefined});
  for(const id of ['crew','equipment','menu','stock','schedule'])assert.equal(rows[id].status,'unconfirmed');
  assert.equal(rows.crew.reason,'noShifts');
});

test('known gear shortages, hard crew conflicts and insufficient linked stock are blocked',()=>{
  const rows=from(sample,{...checks,crewConflicts:[{exact:true}],equipmentShortages:[{equipmentId:'ice'}],
    prep:{...prep,issues:[{kind:'missingRecipe'}],items:[{status:'checked',shortage:1}]}});
  for(const id of ['crew','equipment','stock','menu'])assert.equal(rows[id].status,'blocked');
  assert.equal(rows.stock.count,1);
});

test('multi-day shifts need a verified start date, and an out-of-range shift is blocked',()=>{
  const event={...sample,brief:{...sample.brief,endDate:'2026-12-12'}};
  assert.equal(from(event,checks).crew.reason,'shiftDetailsMissing');
  event.staff=[{...sample.staff[0],shiftDate:'2026-12-13'}];
  assert.equal(from(event,checks).crew.reason,'shiftOutsideDates');
});

test('possible crew conflicts, legacy estimates and expiry stay uncertain',()=>{
  const rows=from(sample,{...checks,crewConflicts:[{exact:false}],
    prep:{...prep,isLegacy:true,items:[{status:'checked',expiry:'2026-12-09',shortage:0}]}});
  assert.equal(rows.crew.reason,'possibleCrewConflict');
  assert.equal(rows.menu.reason,'menuEstimated');
  assert.equal(rows.stock.reason,'stockPartlyChecked');
});

test('solo bookings clear only the staffing check, and do not conceal actual conflicts',()=>{
  const solo={...sample,staff:[],staffingMode:'solo',brief:{}};
  const rows=from(solo,{...checks,timedSchedule:false});
  assert.equal(rows.crew.reason,'soloBooking');
  assert.equal(rows.crew.status,'complete');
  assert.equal(rows.schedule.reason,'noRunSheet');
  assert.equal(from({...solo,staff:sample.staff},{...checks,crewConflicts:[{exact:true}]}).crew.status,'blocked');
});
