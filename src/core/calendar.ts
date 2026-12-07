/**
 * A calendar file for a daily review slot. The
 * player adds it to their own calendar app; the game sends no messages. A pure function: the
 * same inputs give the same file.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** An iCalendar event that repeats every day, in local time, from `day` (YYYY-MM-DD) at hh:mm. */
export function dailyReviewIcs(day: string, time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const start = `${day.replace(/-/g, '')}T${pad(h)}${pad(m)}00`;
  const endTotal = h * 60 + m + minutes;
  const end = `${day.replace(/-/g, '')}T${pad(Math.floor(endTotal / 60) % 24)}${pad(endTotal % 60)}00`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CPU Tutor//Review reminder//EN',
    'BEGIN:VEVENT',
    `UID:cpu-tutor-review-${day}@cpu-tutor.local`,
    `DTSTAMP:${day.replace(/-/g, '')}T000000Z`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:CPU Tutor: review your cards (${minutes} min)`,
    'DESCRIPTION:Open CPU Tutor and review the cards that are due.',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
