import { describe, expect, it } from "vitest";
import { CalendarProblem, calendarUrl, ownerOf, readBusy } from "@/lib/calendar-busy";

const cal = (...lines: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "UID:a@google.com", ...lines, "END:VEVENT"].join("\r\n");
const FROM = new Date("2026-12-20T00:00:00Z");
const TO = new Date("2027-06-20T00:00:00Z");
const read = (text: string, o: Partial<Parameters<typeof readBusy>[1]> = {}) => readBusy(text, { from: FROM, to: TO, timezone: "America/Toronto", ...o });
const times = (text: string, o: Partial<Parameters<typeof readBusy>[1]> = {}) => read(text, o).busy.map((b) => b.map((x) => new Date(x).toISOString().slice(0, 16)).join(" to "));

describe("reading when somebody is busy", () => {
  it("understands UTC, named zones, clocks without a zone and whole days", () => {
    expect(times(cal(event("DTSTART:20261228T150000Z", "DTEND:20261228T160000Z")))).toEqual(["2026-12-28T15:00 to 2026-12-28T16:00"]);
    expect(times(cal(event("DTSTART;TZID=America/Halifax:20261228T100000", "DURATION:PT45M")))).toEqual(["2026-12-28T14:00 to 2026-12-28T14:45"]);
    expect(times(cal(event("DTSTART:20261228T100000", "DTEND:20261228T110000")))).toEqual(["2026-12-28T15:00 to 2026-12-28T16:00"]);
    expect(times(cal("X-WR-TIMEZONE:Asia/Tokyo", event("DTSTART:20261228T100000", "DTEND:20261228T110000")))).toEqual(["2026-12-28T01:00 to 2026-12-28T02:00"]);
    expect(times(cal(event("DTSTART;VALUE=DATE:20261228", "DTEND;VALUE=DATE:20261230")))).toEqual(["2026-12-28T05:00 to 2026-12-30T05:00"]);
    expect(times(cal(event("DTSTART;VALUE=DATE:20261228")))).toEqual(["2026-12-28T05:00 to 2026-12-29T05:00"]);
  });

  it("reads Outlook's own zones, with the clocks changing", () => {
    const zone = ["BEGIN:VTIMEZONE", "TZID:Eastern Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T020000", "TZOFFSETFROM:-0400", "TZOFFSETTO:-0500", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11", "END:STANDARD", "BEGIN:DAYLIGHT", "DTSTART:16010101T020000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0400", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"].join("\r\n");
    expect(times(cal(zone, event('DTSTART;TZID="Eastern Standard Time":20270311T090000', 'DTEND;TZID="Eastern Standard Time":20270311T093000', "RRULE:FREQ=WEEKLY;COUNT=2")), { timezone: "UTC" })).toEqual(["2027-03-11T14:00 to 2027-03-11T14:30", "2027-03-18T13:00 to 2027-03-18T13:30"]);
  });

  it("follows repeats, with times taken out, moved and called off", () => {
    const text = cal(
      event("DTSTART;TZID=America/Toronto:20200106T090000", "DTEND;TZID=America/Toronto:20200106T093000", "RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20270126T045959Z", "EXDATE;TZID=America/Toronto:20270104T090000"),
      event("RECURRENCE-ID;TZID=America/Toronto:20270111T090000", "DTSTART;TZID=America/Toronto:20270112T130000", "DTEND;TZID=America/Toronto:20270112T140000"),
      event("RECURRENCE-ID;TZID=America/Toronto:20270118T090000", "STATUS:CANCELLED", "DTSTART;TZID=America/Toronto:20270118T090000", "DTEND;TZID=America/Toronto:20270118T093000"),
    );
    expect(times(text)).toEqual(["2026-12-21T14:00 to 2026-12-21T14:30", "2026-12-28T14:00 to 2026-12-28T14:30", "2027-01-12T18:00 to 2027-01-12T19:00", "2027-01-25T14:00 to 2027-01-25T14:30"]);
    expect(times(cal(event("DTSTART:20240229T120000Z", "DURATION:PT1H", "RRULE:FREQ=YEARLY")), { to: new Date("2029-01-01T00:00:00Z") })).toEqual(["2028-02-29T12:00 to 2028-02-29T13:00"]);
    expect(times(cal(event("DTSTART:20270101T120000Z", "DURATION:PT1H", "RDATE:20270103T120000Z,20270105T120000Z")))).toHaveLength(3);
  });

  it("leaves out what doesn't keep them busy", () => {
    const at = ["DTSTART:20261228T150000Z", "DTEND:20261228T160000Z"];
    expect(times(cal(event(...at, "TRANSP:TRANSPARENT")))).toEqual([]);
    expect(times(cal(event(...at, "STATUS:CANCELLED")))).toEqual([]);
    expect(times(cal(event(...at, "X-MICROSOFT-CDO-BUSYSTATUS:FREE")))).toEqual([]);
    expect(times(cal(["BEGIN:VEVENT", "UID:meeting-1@squall", ...at, "END:VEVENT"].join("\r\n")))).toEqual([]);
    const invited = cal(event(...at, 'ATTENDEE;CN="Pat; Lee: x";PARTSTAT=DECLINED:mailto:Pat@x.test'));
    expect(times(invited, { email: "pat@x.test" })).toEqual([]);
    expect(times(invited, { email: "sam@x.test" })).toHaveLength(1);
    // An alarm's own times aren't the event's.
    expect(times(cal(["BEGIN:VEVENT", "UID:b", ...at, "BEGIN:VALARM", "DURATION:P9D", "DTSTART:20270101T000000Z", "END:VALARM", "END:VEVENT"].join("\r\n")))).toHaveLength(1);
  });

  it("joins what overlaps and keeps to the days asked for", () => {
    expect(times(cal(event("DTSTART:20261228T150000Z", "DTEND:20261228T160000Z"), event("DTSTART:20261228T153000Z", "DTEND:20261228T170000Z"), event("DTSTART:20261228T170000Z", "DTEND:20261228T173000Z")))).toEqual(["2026-12-28T15:00 to 2026-12-28T17:30"]);
    expect(times(cal(event("DTSTART:20261219T000000Z", "DTEND:20261221T000000Z"), event("DTSTART:20280101T000000Z", "DTEND:20280102T000000Z")))).toEqual(["2026-12-20T00:00 to 2026-12-21T00:00"]);
  });

  it("reads long lines that were cut in pieces, and the calendar's name", () => {
    expect(read(cal("X-WR-CALNAME:Pat\\, at", "  home", event("DTSTART;TZID=America/", " Halifax:20261228T100000", "DURATION:PT45M")))).toMatchObject({ name: "Pat, at home", busy: [[Date.parse("2026-12-28T14:00Z"), Date.parse("2026-12-28T14:45Z")]] });
  });

  it("never spins on a rule that can't match, and says which it can't follow", () => {
    const rule = (r: string) => cal(event("DTSTART:20100105T090000Z", "DURATION:PT1H", `RRULE:${r}`));
    const started = Date.now();
    for (const r of ["FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", "FREQ=MONTHLY;BYDAY=6MO", "FREQ=DAILY;COUNT=999999999;BYMONTHDAY=31;BYMONTH=4", "FREQ=YEARLY;BYDAY=MO;BYSETPOS=60"]) expect(times(rule(r))).toEqual([]);
    for (const r of ["FREQ=SECONDLY", "FREQ=DAILY;INTERVAL=0", "FREQ=YEARLY;BYWEEKNO=2", "FREQ=DAILY;BYHOUR=9,10", "nonsense"]) expect(read(rule(r))).toMatchObject({ busy: [], unread: 1 });
    // Counting from the year 1 in every event at once stops early instead of going on.
    const old = event("DTSTART:00010101T000000Z", "DURATION:PT1H", "RRULE:FREQ=DAILY;COUNT=9999999");
    expect(() => read(cal(...Array.from({ length: 200 }, () => old)))).toThrow(CalendarProblem);
    // So does a file full of made-up zones, each with thousands of changes.
    const turns = Array.from({ length: 3000 }, (_, i) => `BEGIN:STANDARD\r\nDTSTART:19700101T00${String(i % 60).padStart(2, "0")}00\r\nTZOFFSETTO:-0100\r\nRRULE:FREQ=YEARLY\r\nEND:STANDARD`).join("\r\n");
    const zones = Array.from({ length: 30 }, (_, i) => `BEGIN:VTIMEZONE\r\nTZID:Made up ${i}\r\n${turns}\r\nEND:VTIMEZONE`);
    const inThem = Array.from({ length: 3000 }, (_, i) => event(`DTSTART;TZID=Made up ${i}:20270101T090000`, "DURATION:PT5M", "RRULE:FREQ=DAILY"));
    expect(() => read(cal(...zones, ...inThem))).toThrow(CalendarProblem);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("refuses a web page and half a calendar", () => {
    expect(() => read("<!doctype html><title>Sign in</title>")).toThrow(/something else/);
    expect(() => read(cal(event("DTSTART:20261228T150000Z", "DTEND:20261228T160000Z")).slice(0, -20))).toThrow(/Only part/);
    expect(read(cal())).toEqual({ name: null, busy: [], unread: 0 });
  });

  it("tidies the address", () => {
    expect(calendarUrl(" webcal://p1-caldav.icloud.com/published/2/abc ")).toBe("https://p1-caldav.icloud.com/published/2/abc");
    expect(ownerOf("https://calendar.google.com/calendar/ical/Pat%40x.test/private-0a/basic.ics")).toBe("pat@x.test");
    expect(ownerOf("https://calendar.google.com/calendar/ical/%E0%A4%A/private-0a/basic.ics")).toBeNull();
    expect(ownerOf("https://outlook.office365.com/owa/calendar/a@b.c/x/calendar.ics")).toBeNull();
  });
});
