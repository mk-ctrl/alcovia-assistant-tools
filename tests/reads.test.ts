import { expect, test } from 'vitest'
import students from '../data/students.json' with { type: 'json' }
import { client } from './client.js'

const t = client()
const logIds = (data: { entries: { log_id: string }[] }) => data.entries.map(e => e.log_id)

test('ST002 roadmap says the prototype is done, but L057 says it is pending', async () => {
  expect((await t.call('get_roadmap', 'ST002', { student_id: 'ST002' })).error.code).toBe('needs_clarification')
})

test('a missing roadmap is not_found, while empty progress is an empty list', async () => {
  const args = { student_id: 'ST015' }
  expect((await t.call('get_roadmap', 'ST015', args)).error.code).toBe('not_found')
  expect((await t.call('get_progress', 'ST015', args)).data.entries).toEqual([])
})

test('a paused student can still read their history', async () => {
  expect((await t.call('get_progress', 'ST013', { student_id: 'ST013' })).data.entries.length).toBeGreaterThan(0)
})

test('progress comes back oldest first even though L003 is stored after L004', async () => {
  const { data } = await t.call('get_progress', 'ST001', { student_id: 'ST001' })
  const dates = data.entries.map((e: { date: string }) => e.date)
  expect(dates).toEqual([...dates].sort())
  expect(JSON.stringify(data)).not.toContain('logged_by')
})

test('DD/MM/YYYY entries are read day-first and returned as ISO dates', async () => {
  const { data } = await t.call('get_progress', 'P002', { student_id: 'ST002', from: '2026-12-01', to: '2026-12-31' })
  expect(logIds(data)).toEqual(['L005', 'L006', 'L057'])
  expect(data.entries[1].date).toBe('2026-12-17')
  const st006 = await t.call('get_progress', 'ST006', { student_id: 'ST006', from: '2026-12-07', to: '2026-12-07' })
  expect(logIds(st006.data)).toEqual(['L023'])
})

test('every progress date in the dataset is returned as YYYY-MM-DD', async () => {
  for (const { student_id: id } of students) {
    const { data } = await t.call('get_progress', id, { student_id: id })
    for (const entry of data.entries) expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  }
})

test('L010, stored under lowercase st003, is part of ST003’s history', async () => {
  const { data } = await t.call('get_progress', 'P003', { student_id: 'ST003', to: '2026-11-30' })
  expect(logIds(data)).toEqual(['L010', 'L009', 'L011', 'L012'])
  expect(data.entries[0].student_id).toBe('ST003')
})

test.each([
  [{ from: '2026-12-10', to: '2026-12-10' }, ['L047']],
  [{ from: '2026-12-17' }, ['L048']],
  [{ to: '2026-11-06' }, ['L045']],
  [{ to: '2020-01-01' }, []]
] as const)('date bounds are inclusive %#', async (bounds, expected) => {
  const { data } = await t.call('get_progress', 'P012', { student_id: 'ST012', ...bounds })
  expect(logIds(data)).toEqual(expected)
})

test.each([{ from: '2026-02-29' }, { to: 'yesterday' }, { from: '2026-12-08', to: '2026-12-01' }])('invalid date range %# is refused', async range => {
  expect((await t.call('get_progress', 'ST001', { student_id: 'ST001', ...range })).error.code).toBe('invalid_request')
})

test.each([['ST001', 'get_roadmap', 'ST002'], ['C01', 'get_progress', 'ST011'], ['P007', 'get_progress', 'ST012']])('%s cannot use %s for %s', async (caller, tool, student_id) => {
  expect((await t.call(tool, caller, { student_id })).error.code).toBe('forbidden')
})
