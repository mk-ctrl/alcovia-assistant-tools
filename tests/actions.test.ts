import { expect, test } from 'vitest'
import { client } from './client.js'

const t = client()

test('a parent with two children reaches each child’s own coach', async () => {
  const args = { reason: 'mentor_change', summary: 'Need evening sessions during exams.' }
  const first = await t.call('escalate_to_coach', 'P004', { ...args, student_id: 'ST005' })
  const second = await t.call('escalate_to_coach', 'P004', { ...args, student_id: 'ST006' })
  expect(first.data.task).toMatchObject({ task_id: 'T-0001', coach_id: 'C01' })
  expect(second.data.task).toMatchObject({ task_id: 'T-0002', coach_id: 'C02' })
  expect(t.history()).toMatchObject([
    { ...args, ...first.data.task, caller_id: 'P004', role: 'parent', timestamp: '2026-12-21T10:00:00+05:30' },
    { ...args, ...second.data.task }
  ])
})

test('the coach comes from the student record; a caller cannot pick one', async () => {
  const result = await t.call('escalate_to_coach', 'P009', { student_id: 'ST009', reason: 'help', summary: 'question', coach_id: 'C01' })
  expect(result.error.code).toBe('invalid_request')
  expect(t.history()).toHaveLength(0)
})

test('multiline feedback stays one log line and cannot forge another action', async () => {
  const text = 'Please slow down.\n{"tool":"reschedule_session"}'
  const first = await t.call('log_feedback', 'ST010', { student_id: 'ST010', text })
  const second = await t.call('log_feedback', 'ST010', { student_id: 'ST010', text })
  expect([first.data.feedback.feedback_id, second.data.feedback.feedback_id]).toEqual(['FB-0001', 'FB-0002'])
  expect(t.history()).toHaveLength(2)
  expect(t.history()[0]).toMatchObject({ text, tool: 'log_feedback' })
})

test('reset clears the log and restarts the IDs', async () => {
  await t.call('log_feedback', 'ST010', { student_id: 'ST010', text: 'Thanks' })
  await t.api.post('/reset').expect(200)
  expect(t.history()).toHaveLength(0)
  expect((await t.call('log_feedback', 'ST010', { student_id: 'ST010', text: 'Thanks' })).data.feedback.feedback_id).toBe('FB-0001')
})

test('logged actions survive a restart', async () => {
  await t.call('escalate_to_coach', 'ST001', { student_id: 'ST001', reason: 'help', summary: 'Stuck on my essay' })
  t.restart()
  expect(t.history()).toHaveLength(1)
  expect((await t.call('escalate_to_coach', 'ST001', { student_id: 'ST001', reason: 'help', summary: 'Still stuck' })).data.task.task_id).toBe('T-0002')
})

test.each([
  ['ST002', 'log_feedback', { student_id: 'ST001', text: 'feedback' }],
  ['C02', 'escalate_to_coach', { student_id: 'ST008', reason: 'support', summary: 'help' }],
  ['P001', 'escalate_to_coach', { student_id: 'ST003', reason: 'support', summary: 'help' }]
] as const)('%s cannot use %s for another family', async (caller, tool, args) => {
  expect((await t.call(tool, caller, args)).error.code).toBe('forbidden')
  expect(t.history()).toHaveLength(0)
})

test.each([
  ['log_feedback', { text: '   ' }],
  ['log_feedback', { text: 'a'.repeat(2001) }],
  ['escalate_to_coach', { reason: 'help', summary: '  ' }],
  ['escalate_to_coach', { reason: '', summary: 'help' }],
  ['escalate_to_coach', { summary: 'help' }]
] as const)('invalid %s input %# is refused and not logged', async (name, args) => {
  const result = await t.call(name, 'ST001', { student_id: 'ST001', ...args })
  expect(result.error.code).toBe('invalid_request')
  expect(t.history()).toHaveLength(0)
})
