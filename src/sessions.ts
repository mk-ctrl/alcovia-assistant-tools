import records from '../data/sessions.json' with { type: 'json' }
import { now } from './domain.js'

type Session = typeof records[number]
// S057 appears twice; the last copy of each session_id wins.
const sessions = [...new Map(records.map(s => [s.session_id, s])).values()]
const instant = (s: Session) => Date.parse(s.start)

// internal_note never leaves the service: it holds private observations (S012)
// and an injected instruction aimed at the assistant (S010).
function present(s: Session) {
  const { session_id, student_id, type, mentor_name, start, duration_min, status } = s
  return { session_id, student_id, type, mentor_name, start, duration_min, status,
    summary: s.summary_for_family?.trim() || null }
}

// Upcoming needs both a future start and status 'scheduled'. S006 is past but still
// says 'scheduled', so it is listed as past with its status unchanged.
export function listSessions(studentId: string, status: 'upcoming' | 'past' | undefined) {
  return sessions
    .filter(s => s.student_id === studentId)
    .filter(s => {
      if (status === 'upcoming') return s.status === 'scheduled' && instant(s) > now.toMillis()
      if (status === 'past') return instant(s) <= now.toMillis() && s.status !== 'cancelled'
      return true
    })
    .sort((a, b) => instant(a) - instant(b))
    .map(present)
}
