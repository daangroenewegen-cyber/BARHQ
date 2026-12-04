const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
test('the mobile invoice uses two columns and keeps the native date renderer inside a bounded visible control',()=>{
  assert.match(html,/@media \(max-width:520px\)\{\s*#invoiceForm\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html,/\.invoice-date-control\{position:relative;display:grid;align-items:center;overflow:hidden/);
  assert.match(html,/\.invoice-date-control input\{position:absolute;inset:0;z-index:1;inline-size:100%;block-size:100%;\s*margin:0;padding:0;border:0;opacity:0/);
  for(const [name,label] of [['issue','Invoice date'],['due','Due date'],['service','Service date']])assert.ok(html.includes("invoiceDateField('"+name+"','"+label+"'"));
});
test('native invoice values remain labeled and a new invoice date updates the visible and submitted due date',()=>{
  const code=html.slice(html.indexOf('function invoiceDateField('),html.indexOf('let invoicePrefill='));
  const api=new Function('E','uiLabel','dateFmt','plusDays','num','profile',code+'return {invoiceDateField,invoiceDateChanged}')(
    String,String,value=>value?'view '+value:'—',(value,term)=>value+'+'+term,Number,()=>({terms:14}));
  const markup=api.invoiceDateField('service','Service date','2026-12-04');
  assert.match(markup,/<label[^>]*>Service date/);
  assert.match(markup,/<input type="date" name="service" required value="2026-12-04"/);
  assert.match(markup,/aria-hidden="true">view 2026-12-04/);
  function input(name,value){
    const face={textContent:''};
    return {name,value,face,closest:()=>({querySelector:()=>face})};
  }
  const issue=input('issue','2026-12-10'),due=input('due','2026-12-04');
  issue.form={elements:{namedItem:name=>({due})[name]}};
  api.invoiceDateChanged(issue);
  assert.equal(issue.face.textContent,'view 2026-12-10');
  assert.equal(due.value,'2026-12-10+14');
  assert.equal(due.face.textContent,'view 2026-12-10+14');
});
