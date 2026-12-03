(function(root,factory){
  const rules=factory();
  if(typeof module==='object'&&module.exports)module.exports=rules;
  else root.bookingReview=rules;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const DAY=1440;
  function dayNumber(iso){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||''))return null;
    const date=new Date(iso+'T00:00:00Z');
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==iso)return null;
    return date.getTime()/60000;
  }
  function minutes(time){
    if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time||''))return null;
    const [h,m]=time.split(':').map(Number);
    return h*60+m;
  }
  function interval(event,shift){
    const first=dayNumber(event.date);
    if(first===null)return null;
    const last=Math.max(first,dayNumber(event.brief?.endDate)??first);
    const start=minutes(shift.start), end=minutes(shift.end);
    if(start===null||end===null||start===end||last!==first){
      // Current BarHQ crew rows do not store a specific shift date for multi-day jobs.
      return {from:first,to:last+DAY+(start!==null&&end!==null&&end<start?end:0),exact:false};
    }
    return {from:first+start,to:first+end+(end<start?DAY:0),exact:true};
  }
  function conflicts(draft, shifts, events){
    const candidates=shifts.map(shift=>({shift,range:interval(draft,shift)}));
    return candidates.map(({shift,range},index)=>{
      if(!shift.memberId||!range)return [];
      const find=(event,other,otherRange)=>{
        if(other.memberId!==shift.memberId||!otherRange||range.from>=otherRange.to||otherRange.from>=range.to)return null;
        return {eventName:event.name||'',date:event.date,endDate:event.brief?.endDate||'',start:other.start||'',end:other.end||'',exact:range.exact&&otherRange.exact,otherExact:otherRange.exact};
      };
      const external=events.filter(event=>!draft.id||event.id!==draft.id).flatMap(event=>(event.staff||[]).map(other=>find(event,other,interval(event,other))).filter(Boolean));
      const internal=candidates.flatMap(({shift:other,range:otherRange},otherIndex)=>{
        if(otherIndex===index)return [];
        const hit=find(draft,other,otherRange);
        return hit?[{...hit,sameEvent:true}]:[];
      });
      return [...external,...internal];
    });
  }
  function crewPlanKey(event){
    const shifts=(event.staff||[]).filter(s=>s.memberId).map(s=>JSON.stringify([s.memberId,s.start,s.end])).sort();
    return shifts.length?JSON.stringify([event.date,event.brief?.endDate||'',shifts]):'';
  }
  return {interval,conflicts,crewPlanKey};
});
