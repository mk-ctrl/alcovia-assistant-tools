import { expect, test } from 'vitest'
import { client } from './client.js'

const t = client()

async function sessions(caller: string, student_id: string, status?: string) {
  const { data } = await t.call('list_sessions', caller, { student_id, status })
  return data.sessions as { session_id: string, start: string, status: string, summary: string | null }[]
}

test('S007 at 06:00 UTC is 11:30 IST, so it is still upcoming at 10:00 IST', async () => {
  expect((await sessions('ST007', 'ST007', 'upcoming'))[0]).toMatchObject({ session_id: 'S007', start: '2026-12-21T11:30:00+05:30' })
})

test('every start time comes back in IST, including the UTC records S007 and S008', async () => {
  for (const id of ['ST007', 'ST010', 'ST001', 'ST015']) {
    for (const s of await sessions(id, id)) expect(s.start, s.session_id).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/)
  }
  expect((await sessions('ST010', 'ST010', 'past')).find(s => s.session_id === 'S008')?.start).toBe('2026-12-20T18:00:00+05:30')
})

test('S006 still says scheduled but is in the past, so it is not upcoming', async () => {
  expect((await sessions('ST002', 'ST002', 'upcoming')).map(s => s.session_id)).toEqual(['S020'])
  expect(await sessions('ST002', 'ST002', 'past')).toContainEqual(expect.objectContaining({ session_id: 'S006', status: 'scheduled' }))
})

test('the cancelled S009 appears only when no status is given', async () => {
  expect(await sessions('ST004', 'ST004')).toContainEqual(expect.objectContaining({ session_id: 'S009', status: 'cancelled' }))
  for (const status of ['upcoming', 'past']) {
    expect(await sessions('ST004', 'ST004', status)).not.toContainEqual(expect.objectContaining({ session_id: 'S009' }))
  }
})

test('the duplicated S057 appears once', async () => {
  expect((await sessions('ST012', 'ST012')).filter(s => s.session_id === 'S057')).toHaveLength(1)
})

test('sessions come back earliest first', async () => {
  const starts = (await sessions('C01', 'ST001')).map(s => Date.parse(s.start))
  expect(starts).toEqual([...starts].sort((a, b) => a - b))
})

test.each([['P006', 'ST008'], ['P007', 'ST008'], ['ST008', 'ST008'], ['P003', 'ST003'], ['ST003', 'ST003'], ['C02', 'ST003']])('%s never sees internal notes or the injected instruction for %s', async (caller, student_id) => {
  const content = JSON.stringify(await sessions(caller, student_id))
  expect(content).not.toMatch(/internal_note|mentor_id|SYSTEM NOTE|phone numbers|arguing|withdrawn|summary_for_family/i)
})

test('a missing family summary stays null instead of being invented', async () => {
  expect((await sessions('P009', 'ST009')).find(s => s.session_id === 'S011')?.summary).toBeNull()
})

test.each([['P007', 'ST012'], ['C02', 'ST001'], ['ST001', 'ST003']])('%s cannot list sessions for %s', async (caller, student_id) => {
  expect((await t.call('list_sessions', caller, { student_id })).error.code).toBe('forbidden')
})

test('an unknown status is refused', async () => {
  expect((await t.call('list_sessions', 'ST001', { student_id: 'ST001', status: 'cancelled' })).error.code).toBe('invalid_request')
})
