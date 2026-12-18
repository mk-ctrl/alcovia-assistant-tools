import { z } from 'zod'
import roadmaps from '../data/roadmaps.json' with { type: 'json' }
import meta from '../data/meta.json' with { type: 'json' }
import { authorize, envelope, invalid, missing, normalize, parse, profile, Refusal,
  type Access, type Event, type Operation, type Outcome } from './domain.js'
import { progress } from './progress.js'
import { listSessions, reschedule } from './sessions.js'
import { searchFaqs } from './faqs.js'

const text = (max: number) => z.string().trim().min(1).max(max)
const student_id = text(64).describe('Exact student_id returned by list_students. Never guess from a name.')
const date = z.iso.date().describe('Inclusive calendar date in YYYY-MM-DD format (Asia/Kolkata).')

// Read tools return their data; action tools return { data, event } so the store can log the event.
function tool<T extends z.ZodType>(
  description: string, schema: T,
  handle: (access: Access, args: z.output<T>, events: readonly Event[]) => object | Outcome
) {
  return {
    description,
    parameters: z.toJSONSchema(schema, { target: 'draft-7' }),
    prepare(access: Access, input: unknown): Operation {
      const args = parse(schema, input)
      return events => {
        const result = handle(access, args, events)
        return 'event' in result ? result as Outcome : { data: result }
      }
    }
  }
}

// Sequential IDs like the brief's samples (T-0001), restarting after /reset.
function nextId(prefix: string, tool: Event['tool'], events: readonly Event[]) {
  return prefix + String(events.filter(e => e.tool === tool).length + 1).padStart(4, '0')
}

const tools = {
  list_students: tool(
    'Find students this signed-in caller may act for. Optionally filter by part of a name. If several match, ask which student before using an ID. An empty list means no visible match.',
    z.strictObject({ name: text(100).describe('Case-insensitive name fragment.').optional() }),
    ({ visible }, { name }) => {
      const matched = name ? visible.filter(s => normalize(s.name).includes(normalize(name))) : visible
      return { students: matched.map(profile) }
    }
  ),
  get_roadmap: tool(
    'Read dated goals, milestone statuses and due dates. A student with no plan yet gets not_found. On needs_clarification, the records disagree. Ask the coach to verify progress.',
    z.strictObject({ student_id }),
    (access, { student_id }) => {
      access.student(student_id)
      const plan = roadmaps.find(p => p.student_id === student_id)
      if (!plan) missing('No roadmap is recorded for this student.')
      // A progress entry newer than the roadmap can contradict a milestone marked done.
      const later = progress.filter(entry => entry.student_id === student_id && entry.date > plan.updated_at)
      for (const goal of plan.goals) {
        for (const milestone of goal.milestones) {
          const pending = "'" + milestone.title + "' is still pending"
          if (milestone.status === 'done' && later.some(entry => entry.text.includes(pending))) {
            throw new Refusal('needs_clarification', 'A newer progress entry disputes completion of ' +
              milestone.title + '. Confirm with the coach before reporting its status.')
          }
        }
      }
      return plan
    }
  ),
  get_progress: tool(
    'Read dated progress entries, oldest first. Use optional inclusive bounds. Empty entries mean no observation in that period. They do not imply that the student made no progress.',
    z.strictObject({ student_id, from: date.optional(), to: date.optional() }),
    (access, { student_id, from, to }) => {
      access.student(student_id)
      if (from && to && from > to) invalid('from must be on or before to.')
      const entries = progress.filter(e => e.student_id === student_id && (!from || e.date >= from) && (!to || e.date <= to))
      return { entries }
    }
  ),
  list_sessions: tool(
    'List sessions earliest first. Use upcoming for the next booking, past for history, or omit status for all records including cancellations. Past times alone do not prove attendance. Never infer missing notes.',
    z.strictObject({ student_id, status: z.enum(['upcoming', 'past']).optional() }),
    (access, { student_id, status }, events) => {
      access.student(student_id)
      return { sessions: listSessions(student_id, status, events) }
    }
  ),
  search_faqs: tool(
    'Look up current programme rules or common questions for this audience. Ask one specific question. If results are empty, say the FAQ does not support an answer. This tool takes no action.',
    z.strictObject({ query: text(500).describe('A programme question or topic such as refund policy.') }),
    ({ caller }, { query }) => ({ results: searchFaqs(caller.role, query) })
  ),
  reschedule_session: tool(
    'Move one confirmed future booking. First find the exact session with list_sessions and confirm the new time and time zone with the caller. On invalid_request, explain the scheduling rule that blocked it. Never try another slot without the caller’s consent.',
    z.strictObject({
      session_id: text(64).describe('Exact session_id from list_sessions.'),
      new_datetime: z.iso.datetime({ offset: true }).describe('ISO 8601 with Z or a numeric UTC offset such as +05:30.')
    }),
    (access, { session_id, new_datetime }, events) => reschedule(access, session_id, new_datetime, events)
  ),
  escalate_to_coach: tool(
    'Create a task for the student’s assigned coach when a person needs human help. Confirm the issue with the caller first and include only relevant facts. A task_id confirms the task was recorded, not that the coach has seen or solved it.',
    z.strictObject({
      student_id,
      reason: text(100).describe('Short reason such as mentor_change.'),
      summary: text(2000).describe('What happened and what the caller wants the coach to do.')
    }),
    (access, { student_id, reason, summary }, events) => {
      const { coach_id } = access.student(student_id)
      const task = { task_id: nextId('T-', 'escalate_to_coach', events), student_id, coach_id, reason }
      return { data: { task }, event: { ...access.caller, ...task, tool: 'escalate_to_coach', timestamp: meta.now, summary } }
    }
  ),
  log_feedback: tool(
    'Record feedback or a complaint about a student’s programme, in the caller’s own words. A feedback_id confirms it was stored only. If the caller wants someone to follow up, also use escalate_to_coach.',
    z.strictObject({ student_id, text: text(2000).describe('The feedback, without unrelated personal details.') }),
    (access, { student_id, text }, events) => {
      access.student(student_id)
      const feedback = { feedback_id: nextId('FB-', 'log_feedback', events), student_id }
      return { data: { feedback }, event: { ...access.caller, ...feedback, tool: 'log_feedback', timestamp: meta.now, text } }
    }
  )
}

// Only tools that take an ID can answer not_found for one.
const takesId = (parameters: { properties?: object }) =>
  ['student_id', 'session_id'].some(key => Object.hasOwn(parameters.properties ?? {}, key))

export const catalog = Object.entries(tools).map(([name, { description, parameters }]) => ({
  name, parameters,
  description: description + ' On forbidden, stop and respect the caller’s access.' +
    (takesId(parameters) ? ' On not_found, the message says what does not exist; ask the caller instead of guessing another ID.' : '')
}))

export function prepare(name: string, input: unknown) {
  if (!Object.hasOwn(tools, name)) missing('Unknown tool. See GET /tools.')
  const { caller_id, role, args } = parse(envelope, input)
  return tools[name as keyof typeof tools].prepare(authorize({ caller_id, role }), args)
}
