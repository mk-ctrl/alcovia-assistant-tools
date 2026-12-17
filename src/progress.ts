import logs from '../data/progress_logs.json' with { type: 'json' }

// Three entries use DD/MM/YYYY. L006 ('17/12/2026') can only be day-first, so all three are read that way.
function isoDate(raw: string) {
  const dayFirst = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw)
  const date = dayFirst ? dayFirst[3] + '-' + dayFirst[2] + '-' + dayFirst[1] : raw
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Unreadable progress date ' + raw)
  return date
}

// L010 is filed under 'st003'; its author is ST003's coach (C02), so IDs are matched case-insensitively.
// logged_by is internal, so it is dropped here.
export const progress = logs
  .map(({ log_id, student_id, date, text }) => ({ log_id, student_id: student_id.trim().toUpperCase(), date: isoDate(date), text }))
  .sort((a, b) => a.date.localeCompare(b.date))
