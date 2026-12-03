(function(root,factory){
  const rules=factory();
  if(typeof module==='object'&&module.exports)module.exports=rules;
  else root.bookingReview=rules;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const DAY=1440;
  function dayNumber(iso){
    if(typeof iso!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return null;
    const date=new Date(iso+'T00:00:00Z');
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==iso)return null;
    return date.getTime()/60000;
  }
  function minutes(time){
    if(typeof time!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
    const [h,m]=time.split(':').map(Number);
    return h*60+m;
  }
  function validShiftDate(event,date){
    if(date===undefined||date==='')return true;
    const day=dayNumber(date),first=dayNumber(event.date);
    const last=event.brief?.endDate?dayNumber(event.brief.endDate):first;
    return day!==null&&first!==null&&last!==null&&day>=first&&day<=last;
  }
  function interval(event,shift){
    const first=dayNumber(event.date);
    if(first===null||!validShiftDate(event,shift.shiftDate))return null;
    const last=Math.max(first,dayNumber(event.brief?.endDate)??first);
    const shiftDay=shift.shiftDate?dayNumber(shift.shiftDate):null;
    const anchor=shiftDay??first;
    const possibleLast=shiftDay??last;
    const start=minutes(shift.start), end=minutes(shift.end);
    if(start===null||end===null||start===end){
      return {from:anchor,to:possibleLast+DAY,repeats:0,duration:possibleLast+DAY-anchor,exact:false};
    }
    const finish=end+(end<start?DAY:0);
    return {from:anchor+start,to:possibleLast+finish,repeats:(possibleLast-anchor)/DAY,duration:finish-start,exact:anchor===possibleLast};
  }
  function possibleOverlap(a,b){
    if(a.from>=b.to||b.from>=a.to)return false;
    // Start-day uncertainty is a range of whole-day offsets, not one continuous shift.
    const delta=a.from-b.from;
    const low=Math.max(-b.repeats,Math.floor((-a.duration-delta)/DAY)+1);
    const high=Math.min(a.repeats,Math.ceil((b.duration-delta)/DAY)-1);
    return low<=high;
  }
  function conflicts(draft, shifts, events){
    const candidates=shifts.map(shift=>({shift,range:interval(draft,shift)}));
    return candidates.map(({shift,range},index)=>{
      if(!shift.memberId||!range)return [];
      const find=(event,other,otherRange)=>{
        if(other.memberId!==shift.memberId||!otherRange||!possibleOverlap(range,otherRange))return null;
        return {eventName:event.name||'',date:other.shiftDate||event.date,endDate:other.shiftDate?'':event.brief?.endDate||'',start:other.start||'',end:other.end||'',exact:range.exact&&otherRange.exact,otherExact:otherRange.exact};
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
    const shifts=(event.staff||[]).filter(s=>s.memberId).map(s=>JSON.stringify([s.memberId,s.start,s.end,s.shiftDate||''])).sort();
    return shifts.length?JSON.stringify([event.date,event.brief?.endDate||'',shifts]):'';
  }
  return {interval,conflicts,crewPlanKey,validShiftDate};
});
