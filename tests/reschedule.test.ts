import { expect, test } from 'vitest'
import { client } from './client.js'

const t = client()
const move = (new_datetime: string, session_id = 'S005', caller = 'P014') =>
  t.call('reschedule_session', caller, { session_id, new_datetime })
async function upcoming(caller: string, student_id: string) {
  return (await t.call('list_sessions', caller, { student_id, status: 'upcoming' })).data.sessions as { session_id: string, start: string }[]
}

test('a move is logged and later list_sessions calls show the new time', async () => {
  const before = await upcoming('P014', 'ST014')
  const newTime = '2026-12-23T12:00:00+05:30'
  const result = await move(newTime)
  expect(result.data.session).toMatchObject({ session_id: 'S005', start: newTime })
  expect(t.history()).toEqual([expect.objectContaining({
    caller_id: 'P014', role: 'parent', student_id: 'ST014', session_id: 'S005', new_datetime: newTime,
    old_datetime: '2026-12-29T16:30:00+05:30', timestamp: '2026-12-21T10:00:00+05:30'
  })])
  t.restart()
  expect((await upcoming('P014', 'ST014'))[0]).toEqual(result.data.session)
  await t.api.post('/reset').expect(200)
  expect(await upcoming('P014', 'ST014')).toEqual(before)
})

test.each([
  ['ST002', 'S006', 'past even though it still says scheduled'],
  ['ST007', 'S007', 'starts in 90 minutes, under 12 hours'],
  ['ST010', 'S008', 'already completed'],
  ['ST004', 'S009', 'cancelled'],
  ['P013', 'S061', 'paused student']
])('%s cannot move %s: %s', async (caller, session) => {
  expect((await move('2026-12-28T10:00:00Z', session, caller)).error.code).toBe('invalid_request')
  expect(t.history()).toEqual([])
})

test.each([
  ['a past time', '2026-12-01T17:30:00+05:30'],
  ['no time zone', '2026-12-24T17:00:00'],
  ['one minute short of 12 hours', '2026-12-21T21:59:00+05:30'],
  ['an impossible date', '2026-02-30T10:00:00Z'],
  ['the same time', '2026-12-29T11:00:00Z'],
  ['a clash with the student’s S067', '2026-12-26T18:15:00+05:30'],
  ['a one-minute clash with the mentor’s S040', '2026-12-29T17:16:00+05:30'],
  ['a slot running into the winter break', '2026-12-29T23:30:00+05:30'],
  ['the last minute of the break', '2027-01-03T23:59:00+05:30']
])('refuses %s, changing and logging nothing', async (_reason, proposed) => {
  const before = await upcoming('P014', 'ST014')
  const refusal = await move(proposed)
  expect(refusal.error.code).toBe('invalid_request')
  expect(JSON.stringify(refusal)).not.toMatch(/ST007|S040|S067/)
  expect(t.history()).toEqual([])
  expect(await upcoming('P014', 'ST014')).toEqual(before)
})

test('exactly 12 hours of notice is enough', async () => {
  expect((await move('2026-12-21T22:00:00+05:30')).ok).toBe(true)
})

test('a slot that starts as another ends is not a clash', async () => {
  expect((await move('2026-12-29T17:15:00+05:30')).ok).toBe(true)
})

test('a UTC time is stored in IST; 4 Jan is after the break', async () => {
  expect((await move('2027-01-03T18:30:00Z')).data.session.start).toBe('2027-01-04T00:00:00+05:30')
})

test('three moves a month per student, whoever asks; reset clears the count', async () => {
  for (const [day, caller] of [['24', 'C02'], ['25', 'ST014'], ['26', 'P014']]) {
    expect((await move('2026-12-' + day + 'T14:00:00+05:30', 'S005', caller)).ok).toBe(true)
  }
  expect((await move('2026-12-27T09:00:00Z', 'S067')).error.message).toContain('three')
  expect((await move('2026-12-28T12:00:00Z', 'S001', 'ST001')).ok).toBe(true)
  await t.api.post('/reset')
  expect((await move('2026-12-27T09:00:00Z', 'S067')).ok).toBe(true)
})

test('two students cannot take the same mentor slot at once', async () => {
  const time = '2026-12-28T12:00:00Z'
  const results = await Promise.all([move(time), move(time, 'S040', 'ST007')])
  expect(results.map(r => r.ok).sort()).toEqual([false, true])
  expect(t.history()).toHaveLength(1)
})

test.each([['P007', 'S005'], ['C01', 'S005'], ['ST001', 'S002']])('%s cannot move %s for another family', async (caller, session) => {
  expect((await move('2026-12-28T12:00:00Z', session, caller)).error.code).toBe('forbidden')
  expect(t.history()).toEqual([])
})

test('a session ID that exists nowhere is not_found; someone else’s is forbidden', async () => {
  expect((await move('2026-12-29T10:00:00Z', 'S999', 'ST001')).error.code).toBe('not_found')
  expect((await move('2026-12-29T10:00:00Z', 'S005', 'ST001')).error.code).toBe('forbidden')
  expect(t.history()).toEqual([])
})
