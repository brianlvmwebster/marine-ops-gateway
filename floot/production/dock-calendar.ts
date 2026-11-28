// @ts-nocheck
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import {dockOutlookToken} from './dock-outlook-token';
import { AppError } from '../scheduler/helpers/dockErrors';

import {dockBookingWindow} from '../scheduler/helpers/dockBookingWindow';
dayjs.extend(utc);
dayjs.extend(timezone);

export const calendarSettings = {
  mailbox: ('dockcrew@lakeviewwebster.com').trim().toLowerCase(),
  signInMailbox: ('brian@lakeviewwebster.com').trim().toLowerCase(),
  name: 'Dock Scheduler Test',
  timeZone: 'America/New_York',
};
export function dateRange(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new AppError('Choose a valid appointment date.');
  const next = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  return { start: dayjs.tz(`${date} 00:00`, calendarSettings.timeZone).toISOString(), end: dayjs.tz(`${next} 00:00`, calendarSettings.timeZone).toISOString() };
}

export function availableSlots(date, duration, events, now = Date.now(), ownRequestId, bookingWindow) {
  dateRange(date);
  if (!Number.isInteger(duration) || duration < 30 || duration > 480 || duration % 30) throw new AppError('Select a valid job duration.');
  const window=dockBookingWindow(bookingWindow);
  if(!window.days.includes(dayjs.tz(date+' 00:00',calendarSettings.timeZone).day()))return [];
  const opening = dayjs.tz(`${date} ${window.start}`, calendarSettings.timeZone);
  const closing = dayjs.tz(`${date} ${window.end}`, calendarSettings.timeZone);
  const busy = events.filter(event => !event.isCancelled && event.showAs !== 'free' && (!ownRequestId || event.transactionId !== ownRequestId)).map(event => {
    const parse = value => {
      if (!value?.dateTime) throw new AppError('Outlook returned an incomplete appointment. Refresh availability.', 503);
      const iso = /(?:Z|[+-]\d{2}:\d{2})$/.test(value.dateTime) ? value.dateTime : value.dateTime + 'Z';
      const timestamp = Date.parse(iso);
      if (!Number.isFinite(timestamp)) throw new AppError('Outlook returned an invalid appointment time.', 503);
      return timestamp;
    };
    return { start: parse(event.start), end: parse(event.end) };
  });
  const slots = [];
  for (let start = opening; start.add(duration, 'minute').valueOf() <= closing.valueOf(); start = start.add(30, 'minute')) {
    const end = start.add(duration, 'minute');
    if (start.valueOf() <= now || busy.some(event => start.valueOf() < event.end && end.valueOf() > event.start)) continue;
    slots.push({ start: start.toISOString(), end: end.toISOString(), label: `${start.format('h:mm A')} – ${end.format('h:mm A')}` });
  }
  return slots;
}

export function createCalendar({ token = dockOutlookToken, request = fetch, now = () => Date.now(), settings = calendarSettings } = {}) {
  const signInMailbox = settings.signInMailbox || settings.mailbox;
  const calendarRoot = signInMailbox === settings.mailbox ? '/me' : `/users/${encodeURIComponent(settings.mailbox)}`;
  async function graph(path, options = {}, { allowMissing = false } = {}) {
    let credential;
    try { credential = await token(); }
    catch { throw new AppError('Connect Outlook and grant calendar access before scheduling.', 424); }
    const response = await request(`https://graph.microsoft.com/v1.0${path}`, {
      ...options, signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json', Prefer: 'outlook.timezone="UTC"', ...options.headers },
    });
    if (response.status === 204) return null;
    if (allowMissing && response.status === 404) return null;
    const result = await response.json();
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new AppError('Outlook calendar permission is missing or expired. Reconnect Outlook.', 424);
      if (response.status === 429) throw new AppError('Outlook is busy. Wait a moment and refresh availability.', 503);
      throw new AppError('Outlook could not complete the calendar request. Please retry.', 503);
    }
    return result;
  }
  async function account() {
    const me = await graph('/me?$select=mail,userPrincipalName');
    if (![me.mail, me.userPrincipalName].some(value => value?.toLowerCase() === signInMailbox)) throw new AppError(`Connect ${signInMailbox} to access calendars in ${settings.mailbox}.`, 424);
  }
  async function connection({ create = false } = {}) {
    await account();
    let path = `${calendarRoot}/calendars?$select=id,name,canEdit&$top=100`;
    const matches = [];
    const available = [];
    for (let page = 0; path && page < 20; page++) {
      const result = await graph(path);
      if (!Array.isArray(result.value)) throw new AppError('Outlook did not return a calendar list.', 503);
      matches.push(...result.value.filter(calendar => calendar.name === settings.name));
      available.push(...result.value.map(calendar => ({ name: calendar.name, canEdit: calendar.canEdit })));
      path = nextPath(result['@odata.nextLink']);
    }
    if (path) throw new AppError('The Outlook calendar list is too large to verify.', 503);
    if (matches.length === 0 && create) {
      const created = await graph(`${calendarRoot}/calendars`, { method: 'POST', body: JSON.stringify({ name: settings.name }) });
      if (!created?.id) throw new AppError('Outlook did not confirm the calendar. Check again before retrying.', 503);
      return created;
    }
    if (matches.length > 1) throw new AppError(`More than one calendar is named “${settings.name}” in ${settings.mailbox}. Choose a unique calendar name in Admin.`, 409);
    if (matches.length === 1 && !matches[0].canEdit) throw new AppError(`Calendar “${settings.name}” exists in ${settings.mailbox}, but ${signInMailbox} does not have edit access. Grant calendar edit or shared-mailbox access in Microsoft 365, then check again.`, 424);
    if (!matches.length) {
      const names = available.filter(calendar => typeof calendar.name === 'string').slice(0, 25).map(calendar => `${calendar.name}${calendar.canEdit ? '' : ' (read only)'}`).join('; ');
      throw new AppError(`No calendar named “${settings.name}” was found in ${settings.mailbox}. ${names ? `Available calendars: ${names}. Choose its exact name using the Admin override.` : 'No calendars were returned. Check shared-mailbox permissions in Microsoft 365.'}`, 424);
    }
    return matches[0];
  }
  async function events(calendarId, date) {
    const range = dateRange(date);
    const query = new URLSearchParams({ startDateTime: range.start, endDateTime: range.end, '$select': 'id,start,end,isCancelled,showAs,transactionId,webLink', '$top': '1000' });
    let path = `${calendarRoot}/calendars/${encodeURIComponent(calendarId)}/calendarView?${query}`;
    const events = [];
    for (let page = 0; path && page < 20; page++) {
      const result = await graph(path);
      if (!Array.isArray(result.value)) throw new AppError('Outlook did not return availability.', 503);
      events.push(...result.value);
      path = nextPath(result['@odata.nextLink']);
    }
    if (path) throw new AppError('Too many calendar entries to verify availability. Choose another day.', 503);
    return events;
  }
  return {
    connection,
    account,
    async updateJob(job, duration=120) {
      const reference=job.outlook;
      if(!reference?.id||!reference?.calendarId||reference.mailbox?.toLowerCase()!==settings.mailbox)throw new AppError('This appointment is not linked to the dock crew mailbox.',409);
      if(!job.appointmentDate||!Number.isFinite(job.appointmentTimeMinutes))throw new AppError('Use a dated appointment time before syncing this job to Outlook.',409);
      await account();
      const path=`${calendarRoot}/calendars/${encodeURIComponent(reference.calendarId)}/events/${encodeURIComponent(reference.id)}`;
      const existing=await graph(path+'?$select=id,subject');
      const start=dayjs.tz(job.appointmentDate+' 00:00',settings.timeZone).add(job.appointmentTimeMinutes,'minute');
      const desired={
        start:{dateTime:start.toISOString(),timeZone:'UTC'},end:{dateTime:start.add(duration,'minute').toISOString(),timeZone:'UTC'},
        location:{displayName:job.address||job.rawAddress||''},
        body:{contentType:'text',content:`${job.workDescription||''}\n\nJob type: ${job.salesDelivery?'Sales / Product Delivery':'Service'}\nBody of water: ${job.bodyOfWater||''}\nRO#: ${job.roNumber||''}\nPhone: ${job.phone||''}\n\n${job.notes||''}`}
      };
      try {
        await graph(path,{method:'PATCH',headers:{...(existing['@odata.etag']?{'If-Match':existing['@odata.etag']}:{})},body:JSON.stringify(desired)});
      } catch(error) {
        // Graph can apply PATCH before its response times out. Verify the same
        // event before allowing the enclosing SQL transaction to commit.
        if(!['TimeoutError','AbortError','TypeError'].includes(error?.name))throw error;
        let saved;
        try { saved=await graph(path+'?$select=id,start,end,location,body,isCancelled',{headers:{Prefer:'outlook.timezone="UTC", outlook.body-content-type="text"'}}); }
        catch { throw new AppError('Outlook update could not be confirmed. Retry this same edit.',503); }
        const instant=value=>Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value||'')?value:value+'Z');
        const text=value=>String(value||'').replace(/\r\n/g,'\n').trim();
        if(saved.id!==reference.id||saved.isCancelled||instant(saved.start?.dateTime)!==Date.parse(desired.start.dateTime)||instant(saved.end?.dateTime)!==Date.parse(desired.end.dateTime)||saved.location?.displayName!==desired.location.displayName||saved.body?.contentType?.toLowerCase()!=='text'||text(saved.body.content)!==text(desired.body.content))throw new AppError('Outlook update could not be confirmed. Retry this same edit.',503);
      }
    },
    async removeEvent(reference) {
      if (typeof reference?.id !== 'string' || !reference.id || typeof reference.calendarId !== 'string' || !reference.calendarId) throw new AppError('The saved Outlook event reference is incomplete. Review the event in Outlook.', 409);
      const originalMailbox = reference.mailbox || 'brian@lakeviewwebster.com';
      if (originalMailbox.toLowerCase() !== settings.mailbox) throw new AppError(`This job's Outlook event belongs to ${originalMailbox}. Manage it in that account before removing the job.`, 409);
      await account();
      // Use the immutable saved calendar ID, even after a schedule is renamed
      // or its future booking destination is changed in Admin.
      await graph(`${calendarRoot}/calendars/${encodeURIComponent(reference.calendarId)}/events/${encodeURIComponent(reference.id)}`, { method: 'DELETE' }, { allowMissing: true });
      return { deleted: true };
    },
    async availability(date, duration, ownRequestId) {
      const calendar = await connection();
      return { ...settings, slots: availableSlots(date, duration, await events(calendar.id, date), now(), ownRequestId, settings.bookingWindow), checkedAt: new Date(now()).toISOString() };
    },
    async reserve(entry) {
      const calendar = await connection();
      const date = dayjs(entry.start).tz(calendarSettings.timeZone).format('YYYY-MM-DD');
      const current = await events(calendar.id, date);
      const existing = current.find(event => event.transactionId === entry.requestId);
      if (existing) {
        const parse = value => Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + 'Z');
        if (existing.isCancelled || parse(existing.start?.dateTime || '') !== Date.parse(entry.start) || parse(existing.end?.dateTime || '') !== Date.parse(entry.start) + entry.duration * 60000) throw new AppError('The reserved Outlook appointment was changed or cancelled. Review it in Outlook before retrying this submission.', 503);
        return { id: existing.id, webLink: existing.webLink, calendarId: calendar.id, mailbox: settings.mailbox };
      }
      const slot = availableSlots(date, entry.duration, current, now(), undefined, settings.bookingWindow).find(slot => slot.start === entry.start);
      if (!slot) throw new AppError('That time is no longer available. Refresh and select another appointment.', 409);
      const result = await graph(`${calendarRoot}/calendars/${encodeURIComponent(calendar.id)}/events`, {
        method: 'POST', body: JSON.stringify({
          transactionId: entry.requestId,
          subject: entry.appointmentTitle || `Dock & lift service: ${entry.firstName} ${entry.lastName}`,
          body: { contentType: 'text', content: `${entry.workDescription}\n\n${entry.scheduleName ? `Schedule: ${entry.scheduleName}\n` : ''}Job type: ${entry.salesDelivery?'Sales / Product Delivery':'Service'}\nBody of water: ${entry.bodyOfWater}\nRO#: ${entry.roNumber || '—'}\nPhone: ${entry.phone || '—'}\n\n${entry.notes}` },
          start: { dateTime: slot.start, timeZone: 'UTC' }, end: { dateTime: slot.end, timeZone: 'UTC' },
          location: { displayName: `${entry.street}, ${entry.city}, ${entry.state} ${entry.zip}` },
          showAs: 'busy', isReminderOn: false,
        }),
      });
      if (!result.id) throw new AppError('Outlook did not confirm the new event. Retry this submission.', 503);
      return { id: result.id, webLink: result.webLink, calendarId: calendar.id, mailbox: settings.mailbox };
    },
  };
}

function nextPath(next) {
  if (!next) return null;
  const url = new URL(next);
  if (url.origin !== 'https://graph.microsoft.com' || !url.pathname.startsWith('/v1.0/')) throw new AppError('Outlook returned an unexpected calendar page.', 503);
  return url.pathname.slice('/v1.0'.length) + url.search;
}


export function calendarForSchedule(schedule){return createCalendar({settings:{...calendarSettings,name:schedule.outlook_calendar_name||schedule.name,bookingWindow:schedule.booking_window}});}
