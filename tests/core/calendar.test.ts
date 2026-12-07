import { describe, expect, it } from 'vitest';
import { dailyReviewIcs } from '../../src/core/calendar.ts';

describe('calendar file', () => {
  it('makes a daily event in local time with the session length', () => {
    const ics = dailyReviewIcs('2026-12-08', '19:30', 10);
    expect(ics).toContain('DTSTART:20261208T193000');
    expect(ics).toContain('DTEND:20261208T194000');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
  });
});
