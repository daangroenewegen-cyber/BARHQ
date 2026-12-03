(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.eventReadiness=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const string=value=>typeof value==='string'?value.trim():'';
  function validDate(value){
    const text=string(value);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;
    const date=new Date(text+'T00:00:00Z');
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===text;
  }
  function calculate(event,workspace,checks={}){
    const brief=event.brief||{}, rows=[];
    const row=(id,status,reason,target,detail={})=>rows.push({id,status,reason,target,...detail});
    const validWindow=validDate(event.date)&&(!brief.endDate||validDate(brief.endDate)&&brief.endDate>=event.date);
    const multiDay=validWindow&&brief.endDate&&brief.endDate!==event.date;
    if(!validWindow)row('booking','blocked','invalidDates','booking');
    else if(!string(event.location))row('booking','unconfirmed','missingVenue','booking');
    else row('booking','complete','venueRecorded','booking');
    const customer=(workspace.clients||[]).find(client=>client.id===event.client);
    if([brief.eventManager,brief.venueContact,customer?.contact].some(value=>string(value))){
      row('contacts','complete','contactRecorded','contacts');
    }else row('contacts','unconfirmed','missingContact','contacts');
    if(!string(brief.schedule))row('schedule','unconfirmed','noRunSheet','schedule');
    else if(checks.timedSchedule===true)row('schedule','complete','timedRunSheet','schedule');
    else row('schedule','unconfirmed','untimedRunSheet','schedule');

    const crew=(event.staff||[]).filter(shift=>shift.memberId);
    const knownTeam=new Set((workspace.team||[]).map(member=>member.id));
    if(!crew.length&&event.staffingMode==='solo')row('crew','complete','soloBooking','crew');
    else if(!crew.length)row('crew','unconfirmed','noShifts','crew');
    else if(validWindow&&crew.some(shift=>shift.shiftDate&&(!validDate(shift.shiftDate)||shift.shiftDate<event.date||shift.shiftDate>(brief.endDate||event.date)))){
      row('crew','blocked','shiftOutsideDates','crew');
    }else if(Array.isArray(checks.crewConflicts)&&checks.crewConflicts.some(conflict=>conflict.exact)){
      row('crew','blocked','crewConflict','crew');
    }else if(Array.isArray(checks.crewConflicts)&&checks.crewConflicts.length){
      row('crew','unconfirmed','possibleCrewConflict','crew');
    }else if(crew.some(shift=>!knownTeam.has(shift.memberId)||!string(shift.start)||!string(shift.end)||shift.start===shift.end||multiDay&&!shift.shiftDate)){
      row('crew','unconfirmed','shiftDetailsMissing','crew');
    }else if(!validWindow||!Array.isArray(checks.crewConflicts)){
      row('crew','unconfirmed','crewNotChecked','crew');
    }else row('crew','complete','shiftsRecorded','crew',{count:crew.length});

    const equipment=event.equipment||[];
    const stockEquipment=Array.isArray(checks.equipmentShortages)?checks.equipmentShortages:null;
    const equipmentWindowValid=validWindow&&
      (!event.equipmentFrom||validDate(event.equipmentFrom)&&event.equipmentFrom<=event.date)&&
      (!event.equipmentUntil||validDate(event.equipmentUntil)&&event.equipmentUntil>=(brief.endDate||event.date));
    if(!equipment.length)row('equipment','unconfirmed','noEquipmentRows','equipment');
    else if(validWindow&&!equipmentWindowValid)row('equipment','blocked','invalidEquipmentDates','equipment');
    else if(equipmentWindowValid&&stockEquipment?.length){
      row('equipment','blocked','equipmentShortage','equipment',{count:stockEquipment.length});
    }else if(equipmentWindowValid&&stockEquipment){
      row('equipment','complete','equipmentAvailable','equipment',{count:equipment.length});
    }else row('equipment','unconfirmed','equipmentNotChecked','equipment');

    const prep=checks.prep;
    const planned=Array.isArray(prep?.planned)?prep.planned:[];
    const issues=Array.isArray(prep?.issues)?prep.issues:[];
    const prepRows=Array.isArray(prep?.items)?prep.items:[];
    const hasPlanned=planned.some(item=>Number(item.serves)>0);
    if(issues.length)row('menu','blocked','prepIssues','prep',{count:issues.length});
    else if(!hasPlanned)row('menu','unconfirmed','noPlannedDrinks','menu');
    else if(prep.isLegacy)row('menu','unconfirmed','menuEstimated','menu');
    else if(planned.some(item=>!(Number(item.serves)>0)))row('menu','unconfirmed','servesMissing','menu');
    else row('menu','complete','menuRecorded','prep',{count:planned.length});

    const shortages=prepRows.filter(item=>item.status==='checked'&&Number(item.shortage)>0);
    if(shortages.length){
      row('stock','blocked','stockShortage','prep',{count:shortages.length});
    }else if(!hasPlanned||!prepRows.length){
      row('stock','unconfirmed','stockNoPlan',hasPlanned?'prep':'menu');
    }else if(issues.length||prep.isLegacy||prepRows.some(item=>item.status!=='checked'||item.expiry)||
      planned.some(item=>!(Number(item.serves)>0))){
      row('stock','unconfirmed','stockPartlyChecked','prep');
    }else row('stock','complete','stockRecordedEnough','prep');

    const counts={complete:0,unconfirmed:0,blocked:0};
    for(const entry of rows)counts[entry.status]++;
    return {rows,counts};
  }
  return {calculate};
});
