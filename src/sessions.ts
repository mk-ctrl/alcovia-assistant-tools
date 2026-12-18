import { DateTime } from 'luxon'
import records from '../data/sessions.json' with { type: 'json' }
import { invalid, missing, now, zone, type Access, type Event } from './domain.js'

type Session = typeof records[number]
// S057 appears twice; the last copy of each session_id wins.
const originals = [...new Map(records.map(s => [s.session_id, s])).values()]
const instant = (s: Session) => Date.parse(s.start)
const end = (s: Session) => instant(s) + s.duration_min * 60_000

// F017 (Sep 2026) replaces F002: 12 hours' notice, 3 moves a month.
// F016: no sessions from 30 Dec through 3 Jan, read as IST calendar days.
const noticeHours = 12
const monthlyLimit = 3
const breakStart = DateTime.fromISO('2026-12-30', { zone }).toMillis()
const breakEnd = DateTime.fromISO('2027-01-04', { zone }).toMillis()

// The original file is never changed; each logged move replays on top of it.
function schedule(events: readonly Event[]) {
  const moved = new Map<string, string>()
  for (const event of events) {
    if (event.tool === 'reschedule_session') moved.set(event.session_id, event.new_datetime)
  }
  return originals.map(s => ({ ...s, start: moved.get(s.session_id) ?? s.start }))
}

// internal_note never leaves the service: it holds private observations (S012)
// and an injected instruction aimed at the assistant (S010).
// S007 and S008 are stored in UTC; every start is returned in IST so one list never mixes zones.
function present(s: Session) {
  const { session_id, student_id, type, mentor_name, duration_min, status } = s
  const start = DateTime.fromISO(s.start, { zone }).toISO({ suppressMilliseconds: true })
  return { session_id, student_id, type, mentor_name, start, duration_min, status,
    summary: s.summary_for_family?.trim() || null }
}

// Upcoming needs both a future start and status 'scheduled'. S006 is past but still
// says 'scheduled', so it is listed as past with its status unchanged.
export function listSessions(studentId: string, status: 'upcoming' | 'past' | undefined, events: readonly Event[]) {
  return schedule(events)
    .filter(s => s.student_id === studentId)
    .filter(s => {
      if (status === 'upcoming') return s.status === 'scheduled' && instant(s) > now.toMillis()
      if (status === 'past') return instant(s) <= now.toMillis() && s.status !== 'cancelled'
      return true
    })
    .sort((a, b) => instant(a) - instant(b))
    .map(present)
}

export function reschedule(access: Access, sessionId: string, requested: string, events: readonly Event[]) {
  const sessions = schedule(events)
  const session = sessions.find(s => s.session_id === sessionId) ?? missing('No session has this ID. Use list_sessions for exact IDs.')
  const student = access.student(session.student_id)
  if (student.status !== 'active') invalid('Only active students can move a session.')
  if (session.status !== 'scheduled' || instant(session) <= now.toMillis()) {
    invalid('Only future scheduled sessions can be moved.')
  }
  const earliest = now.plus({ hours: noticeHours }).toMillis()
  if (instant(session) < earliest) invalid('The current session requires at least 12 hours of notice.')
  const proposed = DateTime.fromISO(requested, { zone })
  const start = proposed.toMillis()
  if (!proposed.isValid || start <= now.toMillis()) invalid('Choose a valid future time with a UTC offset.')
  if (start < earliest) invalid('Choose a new time at least 12 hours from now.')
  if (start === instant(session)) invalid('Select a different start time.')
  const finish = start + session.duration_min * 60_000
  if (start < breakEnd && finish > breakStart) invalid('No sessions during winter break, 30 Dec through 3 Jan IST.')

  const used = events.filter(e => e.tool === 'reschedule_session' &&
    e.student_id === student.student_id && DateTime.fromISO(e.timestamp, { zone }).hasSame(now, 'month')).length
  if (used >= monthlyLimit) invalid('This student has used all three changes this month.')

  // Both the student and the mentor must be free for the whole new slot.
  const clash = sessions.some(other => other.session_id !== sessionId &&
    other.status === 'scheduled' &&
    (other.student_id === session.student_id || other.mentor_id === session.mentor_id) &&
    start < end(other) && finish > instant(other))
  if (clash) invalid('This slot is unavailable. Ask for another time.')

  const new_datetime = proposed.toISO({ suppressMilliseconds: true })!
  return {
    data: { session: present({ ...session, start: new_datetime }) },
    event: {
      ...access.caller, timestamp: now.toISO({ suppressMilliseconds: true })!,
      tool: 'reschedule_session' as const, student_id: student.student_id, session_id: sessionId,
      old_datetime: session.start, new_datetime
    }
  }
}
