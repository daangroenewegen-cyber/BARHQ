const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(process.env.BARHQ_DESK_HTML||path.join(__dirname,'../public/index.html'),'utf8');
const range=html.match(/\/\/ PREMIUM DASHBOARD · START\n([\s\S]+?)\/\/ PREMIUM DASHBOARD · END/);
assert.ok(range,'Apply the premium dashboard patch first');
const eventPreparation=require('../public/event-prep.js');
const E=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const btn=(label,action,style)=>'<button class="'+style+'" onclick="'+action+'">'+E(label)+'</button>';
const build=new Function('db','profile','E','today','dateFmt','invoiceTotals','eventGearShortages','stockAmount','stockValue','eventPreparation','eventDateTile','ui','btn','money','eventReadinessDetails',range[1]+'\nreturn {dashboard,dashboardNextMove};');
const menu=[{recipeId:'drink',planned:40,served:2}];
const booking={id:'next',name:'Canal House <script>',date:'2026-12-03',location:'Room <loading>',guests:40,menu};
const later={id:'later',name:'Studio Drinks',date:'2026-12-06',guests:60,menu};
const workspace={events:[later,booking],recipes:[{id:'drink',name:'Test cocktail',servings:1,ingredients:[{name:'gin',qty:25,unit:'ml',link:'stock:gin'}]}],equipment:[],stock:[{id:'gin',name:'Gin',unit:'ml',quantity:2000,minimum:0}],invoices:[]};
function create(overrides={},language='en',readiness) {
  const db={...workspace,...overrides};
  const profile=()=>({name:'The Dutch Waiters',currency:'EUR',language});
  const amount=x=>x.quantity;
  const money=n=>'€'+n.toFixed(2);
  return build(db,profile,E,()=>'2026-12-02',s=>s,row=>row.totals,row=>row.shortages||[],amount,
    ()=>5,eventPreparation,e=>'<time>'+e.date+'</time>',s=>s,btn,money,readiness);
}
test('dashboard leads with nearest event, then later bookings, alerts and finances',()=>{
  const text=create().dashboard();
  const positions=['desk-lead-title','desk-upcoming-title','desk-attention-title','desk-finance-title'].map(id=>text.indexOf('id="'+id+'"'));
  assert.ok(positions.every((p,i)=>i===0?p>=0:p>positions[i-1]));
  assert.match(text,/Canal House &lt;script&gt;/);
  assert.match(text,/Room &lt;loading&gt;/);
  assert.doesNotMatch(text,/<script>/);
  assert.match(text,/Open prep &amp; packing sheet/);
  assert.match(text,/Studio Drinks/);
  assert.match(text,/No equipment or minimum-stock alerts/);
});
test('action priority follows equipment, ingredient shortage, missing menu or packing',()=>{
  const {dashboardNextMove}=create();
  assert.equal(dashboardNextMove(null,0,null),'create');
  assert.equal(dashboardNextMove(booking,1,{items:[{shortage:8}],planned:menu,issues:[]}),'gear');
  assert.equal(dashboardNextMove(booking,0,{items:[{shortage:8}],planned:menu,issues:[]}),'stock');
  assert.equal(dashboardNextMove(booking,0,{items:[],planned:[],issues:[]}),'menu');
  assert.equal(dashboardNextMove(booking,0,{items:[],planned:[{serves:40}],issues:[]}),'packing');
  assert.match(create({stock:[{id:'gin',name:'Gin',unit:'ml',quantity:1,minimum:10}]}).dashboard(),/Review event prep/);
  assert.match(create({events:[{...booking,shortages:[{}]}]}).dashboard(),/Resolve equipment shortage/);
});
test('Dutch workspace remains useful without bookings, and finance uses the workspace currency',()=>{
  const text=create({events:[],invoices:[
    {currency:'EUR',issue:'2026-12-02',status:'Unpaid',totals:{net:10,gross:12}},
    {currency:'USD',issue:'2026-12-02',status:'Unpaid',totals:{net:1000,gross:1200}}
  ]},'nl').dashboard();
  assert.match(text,/Maak je eerste boeking/);
  assert.match(text,/Geen aankomende boekingen/);
  assert.match(text,/Deze maand gefactureerd/);
  assert.match(text,/€10\.00/);
  assert.match(text,/€12\.00/);
  assert.doesNotMatch(text,/1200\.00|1000\.00/);
});

test('priority respects ingredients already held for another booking via readiness',()=>{
  const text=create({},'en',()=>({rows:[{id:'stock',reason:'stockShortage',count:1,status:'blocked'}]})).dashboard();
  assert.match(text,/Review event prep/);
  assert.match(text,/ingredients that are short against the planned menu/);
  assert.doesNotMatch(text,/Open prep &amp; packing sheet/);
});
test('dashboard shortcuts are buttons and keep every destination',()=>{
  const text=create().dashboard();
  const group=text.match(/<div class="desk-shortcuts"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(group);
  const routes=[...group.matchAll(/<button type="button" class="desk-utility" onclick="go\('([^']+)'\)">[^<]+<\/button>/g)].map(match=>match[1]);
  assert.deepEqual(routes,['equipment','stock','recipes','bulk','team','clients']);
});

test('crew and run sheet checks come before packing and open the exact editor section',()=>{
  const ready=(crew,schedule)=>()=>({rows:[crew,schedule]});
  const noCrew={id:'crew',status:'unconfirmed',reason:'noShifts'},solo={id:'crew',status:'complete',reason:'soloBooking'};
  const noSchedule={id:'schedule',status:'unconfirmed',reason:'noRunSheet'};
  const crew=create({},'en',ready(noCrew,noSchedule)).dashboard();
  assert.match(crew,/openEventTask\(this\.dataset\.event,'crew'\)">Plan crew or mark as solo/);
  const schedule=create({},'en',ready(solo,noSchedule)).dashboard();
  assert.match(schedule,/openEventTask\(this\.dataset\.event,'schedule'\)">Add the run of show/);
  const timed=create({},'en',ready(solo,{id:'schedule',status:'complete'})).dashboard();
  assert.match(timed,/Open prep &amp; packing sheet/);
  assert.match(create({},'en',ready(solo,{...noSchedule,reason:'untimedRunSheet'})).dashboard(),/Add times to the run of show/);
});

test('each affected booking has its own equipment shortcut, including those under More',()=>{
  const events=[booking,...['one','two','three','four'].map((id,i)=>({...later,id,name:id+' & <venue>',date:'2026-12-0'+(i+4),shortages:[{}]}))];
  const text=create({events}).dashboard();
  const panel=text.split('aria-labelledby="desk-attention-title"')[1].split('</section>')[0];
  const buttons=[...panel.matchAll(/data-event="([^"]+)" onclick="openEventTask\(this\.dataset\.event,'equipment'\)"/g)];
  assert.deepEqual(buttons.map(b=>b[1]),['one','two','three','four']);
  assert.match(panel,/More bookings with equipment shortages \(1\)/);
  assert.match(panel,/four &amp; &lt;venue&gt;/);
  assert.doesNotMatch(panel,/data-event="next"/);
});
