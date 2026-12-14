(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.eventCalendarExport=factory();
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  function validDate(day){
    if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
    const date=new Date(day+'T00:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
  }
  function nextDate(day){
    const date=new Date(day+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()+1);
    const result=date.toISOString().slice(0,10);
    return validDate(result)?result:null;
  }
  const compact=day=>day.replaceAll('-','');
  const validTime=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  function escapeText(text){
    return String(text??'').replace(/\\/g,'\\\\').replace(/\r\n|\n|\r/g,'\\n').replace(/[\x00-\x1f\x7f]/g,'').replace(/[,;]/g,'\\$&');
  }
  function utf8Length(char){
    const n=char.codePointAt(0);
    return n<0x80?1:n<0x800?2:n<0x10000?3:4;
  }
  function fold(line){
    let out='',length=0;
    for(const char of line){
      const size=utf8Length(char);
      if(length+size>75){out+='\r\n ';length=1;}
      out+=char;length+=size;
    }
    return out;
  }
  function createCalendar(event, options={}){
    if(!event||typeof event.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(event.id)||!validDate(event.date))return null;
    const endDay=event.brief?.endDate||event.date;
    if(!validDate(endDay)||endDay<event.date)return null;
    const exclusiveEnd=nextDate(endDay);
    if(!exclusiveEnd)return null;
    const date=options.now??new Date();
    if(!(date instanceof Date)||!Number.isFinite(date.getTime()))return null;
    const dtstamp=date.toISOString().replace(/[-:]|\.\d{3}/g,'');
    const eventName=String(event.name||options.eventLabel||'BarHQ event');
    const result=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//BarHQ//Booking calendar export//EN','CALSCALE:GREGORIAN'];
    const component=(uid,start,end,title,description='')=>result.push('BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+dtstamp,start,end,'SUMMARY:'+escapeText(title),...(description?['DESCRIPTION:'+escapeText(description)]:[]),'END:VEVENT');
    component(event.id+'@events.barhq','DTSTART;VALUE=DATE:'+compact(event.date),'DTEND;VALUE=DATE:'+compact(exclusiveEnd),eventName);
    const occurrences=new Map();
    let shiftCount=0,omittedCount=0;
    for(const shift of Array.isArray(event.staff)?event.staff:[]){
      const member=typeof shift?.memberId==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(shift.memberId)?shift.memberId:null;
      if(!member){omittedCount++;continue;}
      // There is no persistent ID on a crew row. Keep the UID stable through time edits
      // by indexing each member's assignments in their saved order, even skipped rows.
      const occurrence=(occurrences.get(member)||0)+1;
      occurrences.set(member,occurrence);
      const shiftDay=shift.shiftDate||(endDay===event.date?event.date:'');
      if(!validDate(shiftDay)||shiftDay<event.date||shiftDay>endDay||!validTime(shift.start)||!validTime(shift.end)||shift.start===shift.end){omittedCount++;continue;}
      const shiftEndDay=shift.end<shift.start?nextDate(shiftDay):shiftDay;
      if(!shiftEndDay){omittedCount++;continue;}
      const stamp=(day,time)=>compact(day)+'T'+time.replace(':','')+'00';
      const who=String(shift.name||options.crewLabel||'Crew shift');
      component(event.id+'.'+member+'.'+occurrence+'@shifts.barhq','DTSTART:'+stamp(shiftDay,shift.start),'DTEND:'+stamp(shiftEndDay,shift.end),
        who+' · '+eventName, options.localTimeNote||'Shift times use the importing calendar’s local time zone.');
      shiftCount++;
    }
    result.push('END:VCALENDAR');
    const filename=(eventName.normalize('NFKD').replace(/[^a-zA-Z0-9-]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase().slice(0,72)||'barhq-event')+'-'+event.date+'.ics';
    return {text:result.map(fold).join('\r\n')+'\r\n',filename,shiftCount,omittedCount};
  }
  return {createCalendar};
});
