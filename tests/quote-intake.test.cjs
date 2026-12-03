const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
test('Accepted quote starts a draft with terms and no invoice side effects',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
  const js=html.slice(html.indexOf('function quoteEventSeed('),html.indexOf('function quoteToEvent('));
  const map=new Function('reviewText',js+'\nreturn quoteEventSeed;')(x=>x);
  const q={name:'Launch',client:'client1',date:'2027-01-20',location:'Studio',net:'1000',deposit:'250',reference:'PO-42',terms:'30 days',package:'Two bartenders'};
  assert.deepEqual(map(q,'EUR'),{name:'Launch',client:'client1',date:'2027-01-20',location:'Studio',notes:'Accepted package: Two bartenders\nAgreed deposit, excl. tax: 250.00 EUR',revenue:1000,brief:{invoiceReference:'PO-42',paymentTerms:'30 days'}});
  assert.equal(map({...q,deposit:'1200'},'EUR'),null);
});
