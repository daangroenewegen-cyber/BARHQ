const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const code=html.slice(html.indexOf('function eventCopyTemplate('),html.indexOf('function duplicateEventAsDraft('));
const template=new Function(code+'return eventCopyTemplate;')();
const source={
  id:'saved',name:'Repeat catering',date:'2027-01-03',equipmentFrom:'2027-01-02',equipmentUntil:'2027-01-04',
  location:'Canal House',client:'client',guests:80,recipe:'r1',drinks:2,hours:6,notes:'Loading dock at the back',
  revenue:1200,otherCosts:210,staff:[{memberId:'member',date:'2027-01-03'}],
  brief:{endDate:'2027-01-04',projectType:'Cocktail catering',projectNumber:'123',invoiceReference:'INV-32',paymentTerms:'14 days after invoice',setup:'Bar by the wall',reserve:15,schedule:'2027-01-03 Setup'},
  menu:[{recipeId:'r1',name:'Green Saint',planned:95,served:89},{recipeId:'r2',name:'Canal Collins',planned:65,served:23}],
  equipment:[{equipmentId:'gear',quantity:1,name:'Mobile bar',location:'A1',packed:1}],
  invoices:['issued']
};
const catalog={clients:[{id:'client'}],recipes:[{id:'r1'},{id:'r2'}],equipment:[{id:'gear'}]};
test('duplicate copies reusable logistics and planned menu, not dates, results or transactions',()=>{
  const result=template(source,catalog,' (copy)');
  assert.equal(result.name,'Repeat catering (copy)');
  assert.equal(result.client,'client');
  assert.equal(result.location,'Canal House');
  assert.equal(result.notes,'Loading dock at the back');
  assert.equal(result.brief.setup,'Bar by the wall');
  assert.equal(result.brief.reserve,15);
  assert.equal(result.brief.paymentTerms,'14 days after invoice');
  for(const key of ['endDate','projectNumber','invoiceReference','schedule'])assert.equal(result.brief[key],undefined);
  assert.equal(result.date,'');
  assert.equal(result.equipmentFrom,'');
  assert.equal(result.equipmentUntil,'');
  assert.equal(result.id,undefined);
  assert.equal(result.invoices,undefined);
  assert.deepEqual(result.staff,[]);
  assert.equal(result.revenue,0);
  assert.equal(result.otherCosts,0);
  assert.deepEqual(result.menu.map(({planned,served})=>[planned,served]),[[95,0],[65,0]]);
  assert.deepEqual(result.equipment,[{equipmentId:'gear',quantity:1,name:'Mobile bar',location:'A1'}]);
  result.equipment[0].quantity=4;
  result.menu[0].planned=20;
  assert.equal(source.equipment[0].quantity,1);
  assert.equal(source.menu[0].planned,95);
});
test('copy omits references no longer in the workspace catalog',()=>{
  const result=template(source,{recipes:[{id:'r2'}]},' (kopie)');
  assert.equal(result.name,'Repeat catering (kopie)');
  assert.equal(result.client,'');
  assert.equal(result.recipe,'');
  assert.deepEqual(result.equipment,[]);
  assert.deepEqual(result.menu.map(item=>item.recipeId),['r2']);
});
test('copy uses a unique browser draft, explicit date, and clears only the draft being saved',()=>{
  assert.match(html,/newEvent\('event-copy:'\+id\(\),eventCopyTemplate/);
  assert.match(html,/isEventCopyDraft\(key\)\&\&readDraft\(key\)/);
  assert.match(html,/isEventCopyDraft\(eventCopyDraftKey\)\?'':today\(\)/);
  assert.match(html,/if\(savingEventDraft\)clearDraft\(savingEventDraft\)/);
});
