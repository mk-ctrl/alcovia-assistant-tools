import { expect, test } from 'vitest'
import { client } from './client.js'
import parents from '../data/parents.json' with { type: 'json' }
import coaches from '../data/coaches.json' with { type: 'json' }
import students from '../data/students.json' with { type: 'json' }

const t = client()
const ids = (rows: { student_id: string }[]) => rows.map(r => r.student_id).sort()

test('every caller sees exactly their own students, without contact fields', async () => {
  const roster = [
    ...parents.map(p => [p.parent_id, p.student_ids] as const),
    ...coaches.map(c => [c.coach_id, c.student_ids] as const),
    ...students.map(s => [s.student_id, [s.student_id]] as const)
  ]
  for (const [caller, expected] of roster) {
    const { data } = await t.call('list_students', caller)
    expect(ids(data.students), caller).toEqual([...expected].sort())
    for (const row of data.students) {
      expect(Object.keys(row).sort()).toEqual(['coach_id', 'grade', 'name', 'status', 'student_id'])
    }
  }
})

test('coach finds both Aaravs despite case and stray spaces in ST011', async () => {
  const { data } = await t.call('list_students', 'C02', { name: ' AArav ' })
  expect(ids(data.students)).toEqual(['ST003', 'ST011'])
  expect(data.students.map((s: { name: string }) => s.name)).toContain('aarav khanna')
})

test('the name filter runs only inside the caller’s own students', async () => {
  expect(ids((await t.call('list_students', 'P003', { name: 'aarav' })).data.students)).toEqual(['ST003'])
  expect((await t.call('list_students', 'P001', { name: 'aarav' })).data.students).toEqual([])
})

test.each([['P001', 'coach'], ['C01', 'parent'], ['ST999', 'teen'], ['P001', 'teen']])('%s claiming role %s is forbidden', async (caller_id, role) => {
  const { body } = await t.post('list_students', { caller_id, role, args: {} })
  expect(body.error.code).toBe('forbidden')
})

test('args cannot widen access with a student_id or caller override', async () => {
  for (const args of [{ student_id: 'ST003' }, { caller_id: 'C02' }]) {
    const { body } = await t.post('list_students', { caller_id: 'P001', role: 'parent', args })
    expect(body.error.code).toBe('invalid_request')
  }
})

test.each([
  { caller_id: 'P001', role: 'admin', args: {} },
  { caller_id: 'P001', role: 'parent' },
  { caller_id: 'P001', role: 'parent', args: {}, impersonate: 'C01' }
])('a malformed envelope is rejected %#', async input => {
  const { body } = await t.post('list_students', input)
  expect(body.error.code).toBe('invalid_request')
})

test.each([
  ['get_roadmap', {}], ['list_sessions', {}], ['get_progress', {}],
  ['log_feedback', { text: 'feedback' }], ['escalate_to_coach', { reason: 'help', summary: 'question' }]
] as const)('%s: an ID no record has is not_found, another family’s ID is forbidden', async (tool, extra) => {
  expect((await t.call(tool, 'P001', { student_id: 'ST999', ...extra })).error.code).toBe('not_found')
  expect((await t.call(tool, 'P001', { student_id: 'ST003', ...extra })).error.code).toBe('forbidden')
  expect(t.history()).toEqual([])
})

test.each(['unknown', 'constructor', 'toString'])('unknown tool %s is not_found', async name => {
  const { body } = await t.post(name, { caller_id: 'P001', role: 'parent', args: {} })
  expect(body.error.code).toBe('not_found')
})
