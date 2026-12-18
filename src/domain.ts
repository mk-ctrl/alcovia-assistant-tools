import { DateTime } from 'luxon'
import { z } from 'zod'
import students from '../data/students.json' with { type: 'json' }
import parents from '../data/parents.json' with { type: 'json' }
import coaches from '../data/coaches.json' with { type: 'json' }
import meta from '../data/meta.json' with { type: 'json' }

// The brief fixes "now" in meta.json; the system clock is never read.
export const zone = meta.timezone
export const now = DateTime.fromISO(meta.now, { zone })

export const envelope = z.strictObject({
  caller_id: z.string().min(1).max(64),
  role: z.enum(['teen', 'parent', 'coach']),
  args: z.record(z.string(), z.unknown())
})
export type Caller = Omit<z.infer<typeof envelope>, 'args'>
export type Student = typeof students[number]
type ErrorCode = 'invalid_request' | 'needs_clarification' | 'forbidden' | 'not_found'

export class Refusal extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message)
  }
}

export function deny(): never {
  throw new Refusal('forbidden', 'Access denied. Use list_students to see permitted students.')
}

export function invalid(message: string): never {
  throw new Refusal('invalid_request', message)
}

export function missing(message: string): never {
  throw new Refusal('not_found', message)
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0].path.join('.') || 'request'
    invalid('Check ' + field + ' against the schema in GET /tools.')
  }
  return result.data
}

// The app supplies the caller. Arguments can narrow this set but never expand it.
// A parent or coach link counts only when both records agree.
// An ID no record has is not_found; a real student outside this set is forbidden.
// IDs run in sequence (ST001-ST015), so telling these apart reveals nothing guessable.
export function authorize(caller: Caller) {
  const { role, caller_id: id } = caller
  let visible: Student[]
  if (role === 'teen') {
    visible = students.filter(s => s.student_id === id)
    if (!visible.length) deny()
  } else if (role === 'parent') {
    const parent = parents.find(p => p.parent_id === id) ?? deny()
    visible = students.filter(s => parent.student_ids.includes(s.student_id) && s.parent_ids.includes(id))
  } else {
    const coach = coaches.find(c => c.coach_id === id) ?? deny()
    visible = students.filter(s => coach.student_ids.includes(s.student_id) && s.coach_id === id)
  }
  return {
    caller, visible,
    student(studentId: string) {
      const student = visible.find(s => s.student_id === studentId)
      if (student) return student
      if (!students.some(s => s.student_id === studentId)) missing('No student has this ID. Use list_students for exact IDs.')
      return deny()
    }
  }
}
export type Access = ReturnType<typeof authorize>

export function normalize(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}

// Phone numbers and join dates never leave the service.
export function profile({ student_id, name, grade, coach_id, status }: Student) {
  return { student_id, name: name.trim(), grade, coach_id, status }
}

// One line of actions_log.jsonl. Later calls rebuild state from these lines.
export type Event = Caller & { timestamp: string, student_id: string } & (
  | { tool: 'reschedule_session', session_id: string, old_datetime: string, new_datetime: string }
  | { tool: 'escalate_to_coach', task_id: string, coach_id: string, reason: string, summary: string }
  | { tool: 'log_feedback', feedback_id: string, text: string }
)

// A tool sees the log so far and may return one new event to append.
export type Outcome = { data: object, event?: Event }
export type Operation = (events: readonly Event[]) => Outcome
