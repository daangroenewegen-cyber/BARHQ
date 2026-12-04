(function(root,factory){
  const tools=factory();
  if(typeof module==='object'&&module.exports)module.exports=tools;
  else{
    root.crewBriefing=tools;
    if(document.body?.hasAttribute('data-crew-public'))tools.openShared();
  }
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const TOKEN=/^[A-Za-z0-9_-]{43}$/;
  const labels={
    title:['Crew briefing','Crewbriefing'],date:['Event date','Evenementdatum'],location:['Venue','Locatie'],
    guests:['Guests','Gasten'],meetingPoint:['Meeting point','Verzamelpunt'],dressCode:['Dress code','Kledingvoorschrift'],
    crewMeals:['Crew meals','Crewmaaltijden'],environment:['Indoor or outdoor','Binnen of buiten'],
    barType:['Bar setup','Baropstelling'],schedule:['Run of show','Draaiboek'],crew:['Crew shifts','Crewdiensten'],
    equipment:['Packing list','Paklijst'],menu:['Menu','Menu'],undated:['Day not assigned','Geen dag gekozen'],
    overnight:['next day','volgende dag'],opens:['Shared briefing viewed with a private link','Crewbriefing geopend via een privélink'],
    invalid:['This briefing link is invalid, revoked, or expired.','Deze link is ongeldig, ingetrokken of verlopen.'],
    unavailable:['The briefing could not load. Try reloading.','De briefing kon niet laden. Herlaad de pagina.']
  };
  const clean=(value,max=2000)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,max):'';
  function date(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
    const parsed=new Date(value+'T00:00:00Z');
    return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value?value:'';
  }
  const time=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?value:'';
  const qty=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.min(value,100000000):0;
  const rows=(value,map)=>Array.isArray(value)?value.slice(0,100).filter(x=>x&&typeof x==='object').map(map).filter(x=>x.name):[];
  function snapshot(event,language='en'){
    const brief=event?.brief||{},start=date(event?.date),end=date(brief.endDate);
    return {
      language:language==='nl'?'nl':'en',
      name:clean(event?.name,300),
      date:start,
      endDate:end,
      location:clean(event?.location,500),
      guests:qty(event?.guests),
      meetingPoint:clean(brief.meetingPoint,500),
      dressCode:clean(brief.dressCode,300),
      crewMeals:clean(brief.crewMeals,300),
      environment:clean(brief.environment,300),
      barType:clean(brief.barType,300),
      schedule:clean(brief.schedule,10000),
      crew:rows(event?.staff,item=>({name:clean(item.name,300),date:date(item.shiftDate)||(!end||end===start?start:''),start:time(item.start),end:time(item.end)})),
      equipment:rows(event?.equipment,item=>({name:clean(item.name,300),quantity:qty(item.quantity)})),
      menu:rows(event?.menu,item=>({name:clean(item.name,300),planned:qty(item.planned)}))
    };
  }
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
  function markup(view){
    const lang=view.language==='nl'?'nl':'en';
    const l=key=>labels[key][lang==='nl'?1:0];
    const fmt=value=>value?new Intl.DateTimeFormat(lang==='nl'?'nl-NL':'en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')):'';
    const dates=[fmt(view.date),view.endDate!==view.date?fmt(view.endDate):''].filter(Boolean).join(' – ');
    const facts=[['date',dates],['location',view.location],['guests',view.guests],...['meetingPoint','dressCode','crewMeals','environment','barType'].map(key=>[key,view[key]])].filter(([,v])=>v);
    const section=(key,children)=>children?`<section class="crew-public-block"><h3>${l(key)}</h3>${children}</section>`:'';
    const list=(items,format)=>items.length?'<ul>'+items.map(format).join('')+'</ul>':'';
    const crew=[...view.crew].sort((a,b)=>(!a.date)-(!b.date)||a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
    return `<article class="crew-public"><header><p class="crew-share-eyebrow">BARHQ · ${l('title')}</p><h2>${escape(view.name)}</h2></header>
      <dl>${facts.map(([k,v])=>`<div><dt>${l(k)}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>
      ${section('schedule',view.schedule?`<p class="crew-share-schedule">${escape(view.schedule)}</p>`:'')}
      ${section('crew',list(crew,x=>`<li><strong>${escape(x.name)}</strong><span> · ${escape(fmt(x.date)||l('undated'))}${x.start||x.end?' · '+escape([x.start,x.end].filter(Boolean).join(' – ')):''}${x.start&&x.end&&x.end<x.start?' ('+l('overnight')+')':''}</span></li>`))}
      ${section('equipment',list(view.equipment,x=>`<li>${x.quantity} × ${escape(x.name)}</li>`))}
      ${section('menu',list(view.menu,x=>`<li>${x.planned} × ${escape(x.name)}</li>`))}
    </article>`;
  }
  function publicLanguage(){
    return navigator.language?.startsWith('nl')?'nl':'en';
  }
  async function openShared(){
    const target=document.getElementById('sharedCrewBriefing');
    if(!target)return;
    const fallback=publicLanguage();
    const message=k=>labels[k][fallback==='nl'?1:0];
    document.documentElement.lang=fallback;
    const token=location.hash.slice(1);
    if(!TOKEN.test(token)){target.textContent=message('invalid');return;}
    try{
      const response=await fetch('/api/crew/read',{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
      if(response.status===404){target.textContent=message('invalid');return;}
      if(!response.ok)throw Error('briefing read failed');
      const view=await response.json();
      document.documentElement.lang=view.language||fallback;
      target.innerHTML=markup(view);
    }catch{target.textContent=message('unavailable');}
  }
  const styles=`
.crew-public{font:1rem/1.5 system-ui,sans-serif;color:#14251e;background:#fbfaf7;overflow-wrap:anywhere}
.crew-public header{padding:1rem 1.15rem;background:#19332a;color:#fff4db}
.crew-public h2,.crew-public h3,.crew-public p{margin:0}.crew-public h2{font-size:clamp(1.35rem,4vw,2rem)}
.crew-share-eyebrow{font-size:.76rem;letter-spacing:.08em;text-transform:uppercase}
.crew-public dl{padding:0 1.15rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.5rem;margin:1rem 0}
.crew-public dt{font-size:.85rem;color:#355347}.crew-public dd{margin:0;font-weight:650}
.crew-public-block{border-top:1px solid #dcded7;margin:0;padding:1rem 1.15rem}
.crew-public-block h3{margin-bottom:.45rem}.crew-public-block ul{padding-left:1.15rem;margin:0}.crew-public-block li+li{margin-top:.25rem}
.crew-share-schedule{white-space:pre-wrap}`;
  function publicPage(){
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>BarHQ · Crew briefing</title><style>${styles}body{max-width:680px;margin:0 auto;background:#fbfaf7}main>p{padding:1rem}</style></head><body data-crew-public><main id="sharedCrewBriefing" aria-live="polite"><p>Opening crew briefing…</p></main><script src="/crew-briefing.js"></script></body></html>`;
  }
  return {snapshot,markup,publicPage,styles,tokenValid:value=>typeof value==='string'&&TOKEN.test(value),openShared};
});
