const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
test('invoice header stacks at phone widths and date controls can shrink within their fields',()=>{
  assert.match(html,/@media \(max-width:520px\)\{\s*#invoiceForm\{grid-template-columns:minmax\(0,1fr\)\}/);
  const css=html.match(/#invoiceForm input\[type="date"\]\{([^}]+)\}/)?.[1];
  assert.ok(css);
  for(const property of ['box-sizing:border-box','inline-size:100%','max-inline-size:100%','min-inline-size:0'])assert.ok(css.includes(property));
  for(const [name,label] of [['issue','Invoice date'],['due','Due date'],['service','Service date']])assert.ok(html.includes("field('"+name+"','"+label+"'"));
});
