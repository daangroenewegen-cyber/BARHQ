const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const eventPreparation=require('../public/event-prep.js');
const equipmentPlanning=require('../public/equipment-planning.js');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const htmlPath=process.env.BARHQ_PRINT_HTML||path.join(__dirname,'../public/index.html');
const html=fs.readFileSync(htmlPath,'utf8');
const range=html.match(/\/\/ EVENT WORK SHEET · START\n([\s\S]+?)\/\/ EVENT WORK SHEET · END/);
assert.ok(range,'Expected the printable event work sheet integration patch');
const render=new Function('E','eventPreparation','equipmentPlanning','dateFmt',range[1]+'\nreturn packingSheetMarkup;')(escape,eventPreparation,equipmentPlanning,date=>date);
const base={id:'a',name:'Setup <script>alert(1)</script>',date:'2026-12-06',location:'Room <B>',guests:80,drinks:2,recipe:'green',otherCosts:98765432,revenue:56788765,
  menu:[{recipeId:'green',planned:95,served:89},{recipeId:'collins',planned:65,served:3}],
  equipment:[{equipmentId:'cart',name:'old cart',quantity:2}],
  staff:[{name:'Private name',phone:'Private phone'}],brief:{reserve:15,eventManager:'Private email',invoiceReference:'Private billing'}};
const workspace={events:[base],equipment:[{id:'cart',name:'Bar & cart',quantity:1,condition:'Good',location:'Kitchen <Dock>'}],
  recipes:[{id:'green',name:'Green Saint',servings:1,ingredients:[{name:'gin',qty:10,unit:'ml',link:'stock:gin'}]},
    {id:'collins',name:'Collins',servings:1,ingredients:[{name:'gin',qty:5,unit:'ml',link:'stock:gin'}]}],
  stock:[{id:'gin',name:'Gin',unit:'ml',quantity:1000,expiry:'2026-12-06'}]};
test('packing page uses planned recipe splits, warns about short stock and equipment and isolates reserve',()=>{
  const text=render(base,workspace,'en');
  assert.match(text,/Green Saint<\/strong><\/div><b class="pack-quantity">95</);
  assert.match(text,/Collins<\/strong><\/div><b class="pack-quantity">65</);
  assert.match(text,/1,275 ml/);
  assert.match(text,/Short by: 275 ml/);
  assert.match(text,/Short by: 1</);
  assert.match(text,/2 ingredient or equipment lines short/);
  assert.match(text,/15 reserve servings.*?Approval required\. Not included/);
  assert.match(text,/Check expiry before service/);
  assert.doesNotMatch(text,/89<|98765432|56788765|Private name|Private phone|Private email|Private billing/);
});
test('printing disclosure has escaped user input, native dialog controls and Dutch copy',()=>{
  const text=render(base,workspace,'nl');
  assert.match(text,/Setup &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(text,/Room &lt;B&gt;/);
  assert.match(text,/Bar &amp; cart/);
  assert.match(text,/Kitchen &lt;Dock&gt;/);
  assert.doesNotMatch(text,/<script>|<Dock>/);
  assert.match(text,/aria-labelledby="packing-sheet-title"/);
  assert.match(text,/Afdrukken \/ PDF opslaan/);
  assert.match(text,/aria-label="Paklijst sluiten"/);
});
test('equipment-only events can print without recipes and legacy recipe estimates are labeled',()=>{
  const only=render({...base,menu:[],recipe:''},workspace,'en');
  assert.match(only,/No recipes planned/);
  assert.match(only,/Bar &amp; cart/);
  assert.doesNotMatch(only,/Estimate from guest count/);
  assert.match(render({...base,menu:[]},workspace,'en'),/Estimate from guest count.*?featured recipe only/);
});
test('packing sheet shows saved partial counts and offers bounded edits only when writable',()=>{
  const event={...base,equipment:[{...base.equipment[0],packed:1}]};
  const readonly=render(event,workspace,'en');
  assert.match(readonly,/1 of 2 packed/);
  assert.match(readonly,/id="packingProgressMeter"[^>]+value="1" max="2"/);
  assert.doesNotMatch(readonly,/name="packed"|id="packingSaveBar"/);
  const editable=render(event,workspace,'nl',true);
  assert.match(editable,/1 van 2 ingepakt/);
  assert.match(editable,/name="packed"[^>]+min="0" max="2"[^>]+value="1"/);
  assert.match(editable,/<\/form>[\s\S]*<footer class="packing-save-bar no-print" id="packingSaveBar" hidden>/);
  assert.match(editable,/<button[^>]+type="submit" form="packingProgressForm" disabled>Inpakstatus opslaan<\/button>/);
});
