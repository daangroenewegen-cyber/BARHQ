(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.eventInvoices=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const kinds=Object.freeze(['standard','deposit','balance']);
  const linked=(invoices,eventId)=>eventId?invoices.filter(invoice=>invoice.eventId===eventId):[];
  const repeated=(invoices,eventId,kind)=>linked(invoices,eventId).filter(invoice=>invoice.eventInvoiceKind===kind);
  const reference=event=>[event.brief?.invoiceReference,event.brief?.projectNumber,event.name].find(value=>typeof value==='string'&&value.trim())?.trim().slice(0,2000)||'';
  function validLink(invoice,events,clients){
    if(invoice.eventId===undefined&&invoice.eventInvoiceKind===undefined)return true;
    if(typeof invoice.eventId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(invoice.eventId)||!kinds.includes(invoice.eventInvoiceKind))return false;
    const event=events.find(value=>value.id===invoice.eventId);
    return Boolean(event?.client&&invoice.client?.id===event.client&&clients.some(client=>client.id===event.client));
  }
  return {kinds,linked,repeated,reference,validLink};
});
