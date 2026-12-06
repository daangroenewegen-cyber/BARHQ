'use strict';

const equipmentPlanning = (() => {
  function windowFor(event) {
    return {
      from: event.equipmentFrom || event.date,
      until: event.equipmentUntil || event.brief?.endDate || event.date
    };
  }

  function availability(workspace, equipmentId, window, excludeEventId) {
    const item = workspace.equipment.find(equipment => equipment.id === equipmentId);
    const capacity = item?.condition === 'Good' ? item.quantity : 0;
    const competing = [];
    const boundaries = [];
    for (const event of workspace.events) {
      if (event.id === excludeEventId) continue;
      const line = event.equipment?.find(row => row.equipmentId === equipmentId);
      if (!line) continue;
      const {from, until} = windowFor(event);
      if (from > window.until || until < window.from) continue;
      competing.push({id:event.id, name:event.name, from, until, quantity:line.quantity});
      boundaries.push([from < window.from ? window.from : from, line.quantity]);
      boundaries.push([until > window.until ? window.until : until, -line.quantity]);
    }

    // Dates are inclusive, so bookings that start on a return date overlap.
    boundaries.sort(([a, first], [b, second]) => a.localeCompare(b) || second - first);
    let reserved = 0;
    let peak = 0;
    for (const [, change] of boundaries) {
      reserved += change;
      peak = Math.max(peak, reserved);
    }
    return {item, capacity, free:Math.max(0, capacity - peak), competing};
  }

  function reservationConflict(previousEvent, proposedEvent, workspace) {
    const window = windowFor(proposedEvent);
    const previousWindow = previousEvent && windowFor(previousEvent);
    const coveredByPreviousWindow = previousWindow &&
      previousWindow.from <= window.from && previousWindow.until >= window.until;
    for (const line of proposedEvent.equipment || []) {
      const previousLine = previousEvent?.equipment?.find(row => row.equipmentId === line.equipmentId);
      if (coveredByPreviousWindow && previousLine && previousLine.quantity >= line.quantity) continue;
      const result = availability(workspace, line.equipmentId, window, proposedEvent.id);
      if (line.quantity > result.free) return {line, ...result};
    }
    return null;
  }

  function packingTotals(lines = []) {
    const total = {packed:0, quantity:0};
    for (const line of lines) {
      total.packed += line.packed ?? 0;
      total.quantity += line.quantity;
    }
    return total;
  }

  function carryPackingProgress(previousEvent, nextEvent) {
    const previousWindow = windowFor(previousEvent);
    const nextWindow = windowFor(nextEvent);
    const previousEnd = previousEvent.brief?.endDate || previousEvent.date;
    const nextEnd = nextEvent.brief?.endDate || nextEvent.date;
    if (previousEvent.date !== nextEvent.date || previousEnd !== nextEnd ||
        previousWindow.from !== nextWindow.from || previousWindow.until !== nextWindow.until) return;

    const packedById = new Map((previousEvent.equipment || []).map(line => [line.equipmentId, line.packed]));
    for (const line of nextEvent.equipment || []) {
      const packed = packedById.get(line.equipmentId);
      if (packed > 0) line.packed = Math.min(packed, line.quantity);
    }
  }

  return {windowFor, availability, reservationConflict, packingTotals, carryPackingProgress};
})();

if (typeof module !== 'undefined') module.exports = equipmentPlanning;
