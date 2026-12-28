'use strict';
const stockHoldRules=require('./public/stock-reservations.js');
const {valid:validStockCases}=require('./public/stock-cases.js');
const {validate:validStockEntries}=require('./public/stock-entries.js');
const {reservationConflict}=require('./public/equipment-planning.js');
const crewShare=require('./public/crew-briefing.js');
const {validate:validateEventCloseout}=require('./public/event-closeout.js');
const {validLink:validInvoiceEventLink}=require('./public/event-invoices.js');
const {conflicts:crewConflicts,crewPlanKey,validShiftDate}=require('./public/booking-review.js');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const PORT=Number(process.env.PORT||3000),DIR=process.env.DATA_DIR||path.join(__dirname,'data');
const workspaceRequestLimit=2_000_000;
const sql=require.main===module ? openDatabase() : null;

function openDatabase() {
  fs.mkdirSync(DIR,{recursive:true});
  const db=new DatabaseSync(path.join(DIR,'barhq.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,plan TEXT NOT NULL,status TEXT NOT NULL,trial_end INTEGER NOT NULL,workspace TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);`);
  return db;
}
const plans=['essential','professional','agency'],trialLimits={invoices:3,clients:5,recipes:100,equipment:10,events:5,stock:20,team:5},countries={NL:['EUR',21],BE:['EUR',21],DE:['EUR',19],FR:['EUR',20],ES:['EUR',21],IT:['EUR',22],PT:['EUR',23],IE:['EUR',23],AT:['EUR',20],GB:['GBP',20],US:['USD',''],CA:['CAD',''],AU:['AUD',''],IN:['INR',''],BR:['BRL',''],MX:['MXN',''],JP:['JPY',''],CN:['CNY',''],ID:['IDR',''],KR:['KRW',''],TR:['TRY',''],OTHER:['EUR','']},languages=['en','nl','es','de','fr','it','pt','zh','hi','ar','ja','ko','id','tr'];
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),now=()=>Date.now(),fail=(status,message)=>Object.assign(new Error(message),{status}),check=(c,m='Invalid workspace record.')=>{if(!c)throw fail(400,m)},str=(x,n=2000)=>typeof x==='string'&&x.length<=n,finite=(x,min=0,max=1e9)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max,validDate=x=>str(x,10)&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x));
function password(p,salt=crypto.randomBytes(16).toString('hex')){return salt+':'+crypto.scryptSync(p,salt,64).toString('hex')}function verify(p,h){let a=Buffer.from(password(p,h.split(':')[0])),b=Buffer.from(h);return a.length===b.length&&crypto.timingSafeEqual(a,b)}function fresh(name,country,language,email){let [currency,tax]=countries[country];return {profile:{name,country,language,currency,tax,taxMode:'standard',address:'',email,vatId:'',registration:'',iban:'',rate:30,terms:14},invoices:[],clients:[],recipes:[],equipment:[],events:[],stock:[],team:[],sequence:1}}
function payload(u){return {account:{id:u.id,email:u.email,plan:u.plan,status:u.status,trialEnd:u.trial_end},db:{stock:[],team:[],...JSON.parse(u.workspace)},version:u.version}}const cookie=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('barhq_session='))?.slice('barhq_session='.length)||'';function user(req){let t=cookie(req);return t?sql.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?').get(hash(t),now()):null}function session(res,uid){let t=crypto.randomBytes(32).toString('hex');sql.prepare('DELETE FROM sessions WHERE expires<?').run(now());sql.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(t),uid,now()+7*86400000);res.setHeader('Set-Cookie',`barhq_session=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${process.env.SECURE_COOKIES==='1'?'; Secure':''}`)}
function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body))}async function read(req){let size=0,parts=[];for await(let c of req){size+=c.length;if(size>workspaceRequestLimit)throw fail(413,'Workspace too large.');parts.push(c)}try{return JSON.parse(Buffer.concat(parts).toString()||'{}')}catch{throw fail(400,'Invalid JSON')}}
const attempts=new Map();function throttle(req){let ip=req.socket.remoteAddress,a=attempts.get(ip)||{count:0,until:now()+600000};if(a.until<now())a={count:0,until:now()+600000};a.count++;attempts.set(ip,a);if(a.count>30)throw fail(429,'Too many sign-in attempts. Try later.')}
function validateEquipmentReservations(workspace, previous) {
  const priorById = new Map(previous.events.map(event => [event.id,event]));
  for (const event of workspace.events) {
    if (event.equipmentFrom!==undefined && event.equipmentFrom!=='') {
      check(validDate(event.equipmentFrom) && event.equipmentFrom<=event.date,'Invalid equipment pickup date.');
    }
    if (event.equipmentUntil!==undefined && event.equipmentUntil!=='') {
      check(validDate(event.equipmentUntil) && event.equipmentUntil>=(event.brief?.endDate||event.date),'Invalid equipment return date.');
    }
    if (event.equipment===undefined) continue;
    check(Array.isArray(event.equipment) && event.equipment.length<=100,'Invalid equipment reservations.');
    const ids = new Set();
    for (const row of event.equipment) {
      check(row && str(row.equipmentId,100) && /^[a-zA-Z0-9_-]+$/.test(row.equipmentId) &&
        !ids.has(row.equipmentId) && Number.isInteger(row.quantity) && finite(row.quantity,1) &&
        str(row.name,300) && row.name.trim() && str(row.location),'Invalid equipment reservation.');
      check(row.packed === undefined || (Number.isInteger(row.packed) && row.packed >= 0 && row.packed <= row.quantity),
        'Packed quantity must be a whole number between zero and the reserved quantity.');
      ids.add(row.equipmentId);
    }
  }
  for (const event of workspace.events) {
    const conflict = reservationConflict(priorById.get(event.id), event, workspace);
    if (conflict) throw fail(409,`Equipment unavailable for ${event.name}: ${conflict.item?.name || conflict.line.name} (${conflict.free} available).`);
  }
}
function validateCrewBookings(workspace,previous){
  const prior=new Map(previous.events.map(event=>[event.id,event]));
  for(const event of workspace.events){
    const old=prior.get(event.id);
    check((event.staff||[]).every(shift=>validShiftDate(event,shift.shiftDate)),'A crew shift date must be within its event dates.');
    // Do not block unrelated edits because of a legacy overlap.
    if(!event.staff?.length||(old&&crewPlanKey(old)===crewPlanKey(event)))continue;
    const hit=crewConflicts(event,event.staff,workspace.events).flat().find(item=>item.exact);
    if(hit)throw fail(409,'Crew shift overlaps with '+(hit.sameEvent?'another shift on this event':hit.eventName)+'.');
  }
}
function validate(d,old,u,limits=trialLimits){check(d&&typeof d==='object'&&!Array.isArray(d));for(const k of ['stock','team'])if(d[k]===undefined)d[k]=old[k]||[];check(d&&d.profile&&Number.isInteger(d.sequence)&&d.sequence>=1);let p=d.profile;check(str(p.name,150)&&p.name.trim()&&Object.hasOwn(countries,p.country)&&languages.includes(p.language)&&/^[A-Z]{3}$/.test(p.currency)&&['standard','exempt','reverse'].includes(p.taxMode)&&(p.tax===''||finite(p.tax,0,100))&&finite(p.rate)&&finite(p.terms,0,365));for(let k of ['address','email','vatId','registration','iban'])check(str(p[k]));if(p.mobileMenuSide!==undefined)check(p.mobileMenuSide==='left'||p.mobileMenuSide==='right','Invalid mobile menu side.');if(p.logo!==undefined)check(str(p.logo,250000)&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p.logo),'Invalid logo.');
for(let [k,lim] of Object.entries(limits)){check(Array.isArray(d[k])&&d[k].length<=10000);if(u.status!=='test-active'&&d[k].length>lim)throw fail(403,`Trial limit reached: ${lim} ${k}.`);let seen=new Set();for(let x of d[k]){check(x&&str(x.id,100)&&/^[a-zA-Z0-9_-]+$/.test(x.id)&&!seen.has(x.id));seen.add(x.id);if(k!=='invoices')check(str(x.name,300)&&x.name.trim());if(k==='stock')check(['Spirits','Wine','Bitters','Fruit & vegetables','Mixers','Syrups','Infusions','Other'].includes(x.category)&&finite(x.closed)&&Number.isInteger(x.closed)&&finite(x.open)&&Number.isInteger(x.open)&&finite(x.remaining)&&finite(x.quantity)&&finite(x.unitSize)&&finite(x.cost)&&finite(x.minimum)&&(x.unitSize===0||x.remaining<=x.open*x.unitSize)&&(x.expiry===''||validDate(x.expiry))&&['ml','l','g','kg','piece','bottle','can'].includes(x.unit)&&['supplier','location','expiry','notes'].every(y=>str(x[y])));if(k==='stock')check(validStockCases(x),'Invalid sealed case counts.');if(k==='stock')check(validStockEntries(x),'Invalid expiry batches or produce packs.');if(k==='stock'&&x.bottleShape!==undefined)check(['','tall','square','round','wine','bitters','absolut','kahlua','angostura'].includes(x.bottleShape),'Invalid bottle shape.');if(k==='stock'&&x.bottleAmounts!==undefined)check(Array.isArray(x.bottleAmounts)&&x.bottleAmounts.length<=500&&x.bottleAmounts.length===x.open&&x.bottleAmounts.every(v=>finite(v,0,x.unitSize))&&Math.abs(x.bottleAmounts.reduce((a,b)=>a+b,0)-x.remaining)<1e-7&&(x.unitSize>0||x.bottleAmounts.length===0),'Invalid individual bottle amounts.');if(k==='team')check(finite(x.rate)&&['role','email','phone','status','notes'].every(y=>str(x[y])));if(k==='clients')check(finite(x.rate)&&['address','contact','email','vatId','notes'].every(y=>str(x[y])));if(k==='recipes')check(finite(x.servings,1,100000)&&Array.isArray(x.ingredients)&&x.ingredients.length>0&&x.ingredients.length<=100&&x.ingredients.every(i=>i&&str(i.name,300)&&i.name.trim()&&finite(i.qty,.000001)&&['ml','cl','l','fl oz','g','kg','oz','lb','dash','drop','piece'].includes(i.unit))&&['category','glass','method','garnish','notes'].every(y=>str(x[y])));if(k==='equipment')check(finite(x.quantity)&&Number.isInteger(x.quantity)&&finite(x.value)&&['Good','Needs maintenance','Damaged','Missing'].includes(x.condition)&&['category','location','notes'].every(y=>str(x[y])));if(k==='events')check(validDate(x.date)&&finite(x.guests,1)&&Number.isInteger(x.guests)&&finite(x.drinks)&&finite(x.hours)&&['client','recipe','location','notes'].every(y=>str(x[y])));if(k==='invoices'){check(str(x.number,30)&&validDate(x.issue)&&validDate(x.due)&&validDate(x.service)&&x.due>=x.issue&&['Paid','Unpaid'].includes(x.status)&&/^[A-Z]{3}$/.test(x.currency)&&x.client&&x.seller&&[x.client,x.seller].every(z=>str(z.name,300)&&z.name.trim()&&str(z.address)&&z.address.trim())&&Array.isArray(x.lines)&&x.lines.length>0&&x.lines.length<=100&&x.lines.every(l=>l&&str(l.description,500)&&l.description.trim()&&finite(l.quantity,.000001)&&finite(l.rate)&&finite(l.tax,0,100))&&['reference','taxNote','notes'].every(y=>str(x[y])));}}}
for(let x of d.events){if(x.staffingMode!==undefined)check(x.staffingMode==='solo'&&!(Array.isArray(x.staff)&&x.staff.length),'A solo booking cannot have assigned crew.');if(x.brief!==undefined){let b=x.brief;check(b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).every(k=>['projectNumber','projectType','eventManager','venueContact','endDate','dressCode','crewMeals','environment','meetingPoint','transport','parking','barType','runners','mealAllowance','invoiceReference','paymentTerms','tipPolicy','reportDeadline','setup','teardown','schedule','serviceNotes','reserve'].includes(k))&&Object.entries(b).every(([k,v])=>k==='reserve'?Number.isInteger(v)&&finite(v,0,1000000):str(v,10000))&&(!b.endDate||validDate(b.endDate)&&b.endDate>=x.date),'Invalid event briefing.')}if(x.menu!==undefined){check(Array.isArray(x.menu)&&x.menu.length<=100&&x.menu.every(y=>y&&str(y.recipeId,100)&&/^[a-zA-Z0-9_-]+$/.test(y.recipeId)&&str(y.name,300)&&y.name.trim()&&Number.isInteger(y.planned)&&finite(y.planned,0,1000000)&&Number.isInteger(y.served)&&finite(y.served,0,1000000))&&new Set(x.menu.map(y=>y.recipeId)).size===x.menu.length,'Invalid event menu.')}if(x.revenue!==undefined)check(finite(x.revenue));if(x.otherCosts!==undefined)check(finite(x.otherCosts));if(x.staff!==undefined)check(Array.isArray(x.staff)&&x.staff.length<=100&&x.staff.every(t=>t&&str(t.memberId,100)&&str(t.name,300)&&finite(t.hours,0,168)&&finite(t.rate)&&str(t.start,5)&&str(t.end,5)&&[t.start,t.end].every(v=>v===''||/^([01]\d|2[0-3]):[0-5]\d$/.test(v))&&finite(t.breakMinutes,0,1440)));}for(let x of d.recipes){if(x.ice!==undefined)check(str(x.ice,300),'Invalid ice description.');if(x.preparation!==undefined)check(x.preparation&&finite(x.preparation.yield)&&str(x.preparation.unit,30)&&str(x.preparation.storage)&&str(x.preparation.shelfLife)&&finite(x.preparation.cost));}validateEquipmentReservations(d,old);check(validateEventCloseout(old,d),'Invalid, duplicate or stale event closeout.');validateCrewBookings(d,old);{
  for(const record of d.events){
    if(record.stockReservations===undefined){
      const prior=old.events.find(item=>item.id===record.id);
      if(prior?.stockReservations!==undefined)record.stockReservations=prior.stockReservations;
    }
  }
  const issue=stockHoldRules.validate(d,old,stockHoldRules.referenceDay());
  if(issue?.kind==='overbooked')throw fail(409,'Insufficient stock for reservation: '+issue.name);
  if(issue?.kind==='closed')throw fail(400,'Reserve stock before closing out the event.');
  if(issue)throw fail(400,'Invalid stock reservation.');
}let oldMap=new Map(old.invoices.map(x=>[x.id,x])),newMap=new Map(d.invoices.map(x=>[x.id,x]));for(let [i,x] of oldMap){let y=newMap.get(i);check(y&&JSON.stringify({...x,status:''})===JSON.stringify({...y,status:''}),'Issued invoices cannot be removed or changed.')}let added=d.invoices.filter(x=>!oldMap.has(x.id));check(added.length<=1&&d.sequence===old.sequence+added.length,'Invalid invoice sequence.');if(added.length)check(added[0].number===`INV-${String(old.sequence).padStart(4,'0')}`,'Invalid invoice number.');if(added.length){
  const invoice=added[0];
  check(validInvoiceEventLink(invoice,d.events,d.clients),'Invalid invoice event, invoice type or event client.');
  if(invoice.eventInvoiceKind==='deposit'||invoice.eventInvoiceKind==='balance')
    check(invoice.lines.some(line=>line.quantity*line.rate>=0.005),'Enter the agreed net amount.');
}}
const snapshotLimits=Object.fromEntries(Object.keys(trialLimits).map(collection=>[collection,Infinity]));
function validateWorkspaceSnapshot(workspace,account) {
  // Snapshots hold existing records. Plan limits apply when the recovery account next saves.
  // Reuse record validation for historical reservations, invoices, and other collections.
  validate(workspace,workspace,account,snapshotLimits);
  check(Number.isSafeInteger(workspace.sequence) && workspace.sequence<Number.MAX_SAFE_INTEGER,
    'Invalid next invoice number in the export.');
  const invoiceNumbers=new Set();
  for(const invoice of workspace.invoices){
    const digits=invoice.number.match(/^INV-(\d{4,})$/)?.[1];
    const number=Number(digits);
    check(Number.isSafeInteger(number) && number>0 && number<workspace.sequence &&
      String(number).padStart(4,'0')===digits && !invoiceNumbers.has(number),
    'Invoice numbering in the export is inconsistent.');
    invoiceNumbers.add(number);
  }
  check(Buffer.byteLength(JSON.stringify({db:workspace,version:account.version+1}))<=workspaceRequestLimit,
    'The recovered workspace is too large to edit in this release.');
}

const CREW_SHARE_TTL=72*60*60*1000;
sql?.exec(`CREATE TABLE IF NOT EXISTS crew_share(owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at INTEGER NOT NULL,
  snapshot TEXT NOT NULL, PRIMARY KEY(owner_id,event_id));`);
function crewEvent(owner,eventId){
  if(typeof eventId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(eventId))return null;
  const workspace=JSON.parse(owner.workspace);
  const event=workspace.events.find(item=>item.id===eventId);
  return event?{event,language:workspace.profile?.language}:null;
}
async function crewRead(req,res){
  const body=await read(req);
  if(!crewShare.tokenValid(body?.token))return json(res,404,{error:'Crew briefing unavailable.'});
  const stored=sql.prepare('SELECT owner_id,event_id,snapshot FROM crew_share WHERE token_hash=? AND expires_at>?').get(hash(body.token),now());
  if(!stored)return json(res,404,{error:'Crew briefing unavailable.'});
  const owner=sql.prepare('SELECT workspace FROM users WHERE id=?').get(stored.owner_id);
  if(!owner||!crewEvent(owner,stored.event_id))return json(res,404,{error:'Crew briefing unavailable.'});
  return json(res,200,JSON.parse(stored.snapshot));
}
async function crewOwnerAction(req,res,user,route){
  const body=await read(req);
  const owner=sql.prepare('SELECT workspace FROM users WHERE id=?').get(user.id);
  const chosen=owner&&crewEvent(owner,body?.eventId);
  if(!chosen)return json(res,404,{error:'Event not found.'});
  const eventId=chosen.event.id;
  if(route==='/api/crew/status'){
    const active=sql.prepare('SELECT expires_at FROM crew_share WHERE owner_id=? AND event_id=? AND expires_at>?').get(user.id,eventId,now());
    return json(res,200,{expiresAt:active?.expires_at??null});
  }
  if(route==='/api/crew/revoke'){
    sql.prepare('DELETE FROM crew_share WHERE owner_id=? AND event_id=?').run(user.id,eventId);
    return json(res,200,{revoked:true});
  }
  const token=crypto.randomBytes(32).toString('base64url'),expiresAt=now()+CREW_SHARE_TTL;
  sql.prepare('DELETE FROM crew_share WHERE expires_at<=?').run(now());
  const snapshot=JSON.stringify(crewShare.snapshot(chosen.event,chosen.language));
  sql.prepare('INSERT INTO crew_share VALUES (?,?,?,?,?) ON CONFLICT(owner_id,event_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,snapshot=excluded.snapshot').run(user.id,eventId,hash(token),expiresAt,snapshot);
  return json(res,201,{token,expiresAt});
}
if(require.main===module){
const planningScript=fs.readFileSync(path.join(__dirname,'public','equipment-planning.js'));
const crewScript=fs.readFileSync(path.join(__dirname,'public','booking-review.js'));
const html=fs.readFileSync(path.join(__dirname,'public','index.html'));
http.createServer(async(req,res)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");try{let route=new URL(req.url,'http://localhost').pathname;if(route==='/crew'&&req.method==='GET'){res.setHeader('X-Robots-Tag','noindex, nofollow');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(crewShare.publicPage())}if(route==='/'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});return res.end(html)}if(req.method==='GET'&&route==='/equipment-planning.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(planningScript)}if(req.method==='GET'&&route==='/booking-review.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(crewScript)}if(req.method==='GET'&&['/event-invoices.js','/event-prep.js','/ingredient-links.js'].includes(route)){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(__dirname,'public',route.slice(1))))}if(req.method==='GET'&&['/stock-reservations.js','/stock-cases.js','/stock-entries.js','/event-closeout.js','/crew-briefing.js','/event-calendar-export.js','/event-readiness.js'].includes(route)){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(__dirname,'public',route.slice(1))))}if(req.method==='GET'&&['/assets/fraunces.woff2','/assets/manrope.woff2'].includes(route)){res.writeHead(200,{'Content-Type':'font/woff2','Cache-Control':'public, max-age=86400'});return res.end(fs.readFileSync(path.join(__dirname,'public',route.slice(1))))}if(req.method==='GET'&&['/manifest.webmanifest','/apple-touch-icon.png'].includes(route)){if(!fs.existsSync(path.join(__dirname,'public',route.slice(1))))return json(res,404,{error:'Asset not found'});res.writeHead(200,{'Content-Type':route.endsWith('.png')?'image/png':'application/manifest+json','Cache-Control':'public, max-age=3600'});return res.end(fs.readFileSync(path.join(__dirname,'public',route.slice(1))))} if(!route.startsWith('/api/'))return json(res,404,{error:'Not found'});if(req.method!=='GET'){let origin=req.headers.origin;if(origin&&new URL(origin).host!==req.headers.host&&origin!==process.env.PUBLIC_ORIGIN)throw fail(403,'Cross-origin request rejected.');if(!String(req.headers['content-type']||'').startsWith('application/json'))throw fail(415,'JSON required.')}
if(req.method==='POST'&&route==='/api/crew/read')return await crewRead(req,res);let u=user(req);if(route==='/api/session'&&req.method==='GET')return json(res,200,u?payload(u):{account:null});if(route==='/api/register'&&req.method==='POST'){throttle(req);let d=await read(req),email=String(d.email||'').trim().toLowerCase(),name=String(d.name||'').trim();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&name.length>0&&name.length<=120&&str(d.password,200)&&d.password.length>=10&&plans.includes(d.plan)&&Object.hasOwn(countries,d.country)&&languages.includes(d.language),'Complete all fields; password must be 10–200 characters.');if(sql.prepare('SELECT id FROM users WHERE email=?').get(email))throw fail(409,'Account already exists. Sign in instead.');let uid=crypto.randomUUID();sql.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?,0)').run(uid,email,password(d.password),d.plan,'trial',now()+14*86400000,JSON.stringify(fresh(name,d.country,d.language,email)));session(res,uid);return json(res,201,payload(sql.prepare('SELECT * FROM users WHERE id=?').get(uid)))}if(route==='/api/login'&&req.method==='POST'){throttle(req);let d=await read(req),found=sql.prepare('SELECT * FROM users WHERE email=?').get(String(d.email||'').trim().toLowerCase());if(!found||!str(d.password,200)||!verify(d.password,found.hash))throw fail(401,'Incorrect email or password.');session(res,found.id);return json(res,200,payload(found))}if(route==='/api/logout'&&req.method==='POST'){sql.prepare('DELETE FROM sessions WHERE token=?').run(hash(cookie(req)));res.setHeader('Set-Cookie',`barhq_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${process.env.SECURE_COOKIES==='1'?'; Secure':''}`);return json(res,200,{ok:true})}if(!u)throw fail(401,'Sign in to continue.');if(req.method==='POST'&&['/api/crew/status','/api/crew/create','/api/crew/revoke'].includes(route))return await crewOwnerAction(req,res,u,route);if(route==='/api/workspace'&&req.method==='PUT'){let d=await read(req);u=sql.prepare('SELECT * FROM users WHERE id=?').get(u.id);if(u.status!=='test-active'&&u.trial_end<=now())throw fail(403,'Trial ended. Your records remain available for viewing and export.');if(d.version!==u.version)throw fail(409,'Workspace changed on another device. Reload before saving.');validate(d.db,JSON.parse(u.workspace),u);let r=sql.prepare('UPDATE users SET workspace=?,version=version+1 WHERE id=? AND version=?').run(JSON.stringify(d.db),u.id,d.version);if(!r.changes)throw fail(409,'Workspace changed. Reload and retry.');sql.prepare('DELETE FROM crew_share WHERE owner_id=? AND event_id NOT IN (SELECT value FROM json_each(?))').run(u.id,JSON.stringify(d.db.events.map(event=>event.id)));return json(res,200,payload(sql.prepare('SELECT * FROM users WHERE id=?').get(u.id)))}if(route==='/api/test-plan'&&req.method==='POST'){let d=await read(req);if(process.env.ENABLE_TEST_PLANS==='0')throw fail(403,'Test plans disabled.');check(plans.includes(d.plan),'Invalid plan.');sql.prepare("UPDATE users SET plan=?,status='test-active' WHERE id=?").run(d.plan,u.id);return json(res,200,payload(sql.prepare('SELECT * FROM users WHERE id=?').get(u.id)))}return json(res,404,{error:'Not found'});}catch(e){if(!e.status)console.error(e);if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Unexpected server error.'});else res.end()}}).listen(PORT,process.env.HOST||'0.0.0.0',()=>console.log(`BARHQ beta running at http://localhost:${PORT}`));

}

module.exports={validateWorkspaceSnapshot};
