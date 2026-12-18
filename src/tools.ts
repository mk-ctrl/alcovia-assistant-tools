import { z } from 'zod'
import roadmaps from '../data/roadmaps.json' with { type: 'json' }
import { authorize, envelope, invalid, normalize, parse, profile, Refusal, type Access } from './domain.js'
import { progress } from './progress.js'
import { listSessions } from './sessions.js'
import { searchFaqs } from './faqs.js'

const text = (max: number) => z.string().trim().min(1).max(max)
const student_id = text(64).describe('Exact student_id returned by list_students. Never guess from a name.')
const date = z.iso.date().describe('Inclusive calendar date in YYYY-MM-DD format (Asia/Kolkata).')

function tool<T extends z.ZodType>(description: string, schema: T, handle: (access: Access, args: z.output<T>) => object) {
  return {
    description,
    parameters: z.toJSONSchema(schema, { target: 'draft-7' }),
    run: (access: Access, input: unknown) => handle(access, parse(schema, input))
  }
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
    'Read dated goals, milestone statuses and due dates. On not_found there is no plan to report. On needs_clarification, the records disagree. Ask the coach to verify progress.',
    z.strictObject({ student_id }),
    (access, { student_id }) => {
      access.student(student_id)
      const plan = roadmaps.find(p => p.student_id === student_id)
      if (!plan) throw new Refusal('not_found', 'No roadmap is recorded for this student.')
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
    (access, { student_id, status }) => {
      access.student(student_id)
      return { sessions: listSessions(student_id, status) }
    }
  ),
  search_faqs: tool(
    'Look up current programme rules or common questions for this audience. Ask one specific question. If results are empty, say the FAQ does not support an answer. This tool takes no action.',
    z.strictObject({ query: text(500).describe('A programme question or topic such as refund policy.') }),
    ({ caller }, { query }) => ({ results: searchFaqs(caller.role, query) })
  )
}

export const catalog = Object.entries(tools).map(([name, { description, parameters }]) => ({
  name, description: description + ' On forbidden, stop and respect the caller’s access.', parameters
}))

export function runTool(name: string, input: unknown) {
  if (!Object.hasOwn(tools, name)) throw new Refusal('not_found', 'Unknown tool. See GET /tools.')
  const { caller_id, role, args } = parse(envelope, input)
  return tools[name as keyof typeof tools].run(authorize({ caller_id, role }), args)
}
