import { expect, test } from 'vitest'
import { client } from './client.js'

const t = client()

test('GET /tools lists each tool with an object schema', async () => {
  const { body } = await t.api.get('/tools').expect(200)
  expect(body.map((t: { name: string }) => t.name)).toEqual(['list_students', 'get_roadmap', 'get_progress', 'list_sessions', 'search_faqs', 'reschedule_session', 'escalate_to_coach', 'log_feedback'])
  for (const tool of body) expect(tool.parameters.type).toBe('object')
})

test('unknown routes return the error envelope, not HTML', async () => {
  const { body } = await t.api.get('/nope').expect(404)
  expect(body).toEqual({ ok: false, error: { code: 'not_found', message: expect.any(String) } })
})

test('malformed JSON returns invalid_request', async () => {
  const { body } = await t.api.post('/tools/list_students').set('Content-Type', 'application/json').send('{bad').expect(400)
  expect(body.error.code).toBe('invalid_request')
})

test('only tools that take an ID explain not_found for an ID', async () => {
  const { body } = await t.api.get('/tools').expect(200)
  for (const tool of body) {
    const takesId = 'student_id' in tool.parameters.properties || 'session_id' in tool.parameters.properties
    expect(tool.description.includes('guessing another ID'), tool.name).toBe(takesId)
    expect(tool.description, tool.name).toContain('On forbidden')
  }
})

test('the bare URL lists the tools and an example call that works', async () => {
  const { body } = await t.api.get('/').expect(200)
  expect(body.tools).toHaveLength(8)
  const [, path] = body.example.path.split(' ')
  const call = await t.api.post(path).send(body.example.body).expect(200)
  expect(call.body.ok).toBe(true)
  expect(call.body.data.sessions.length).toBeGreaterThan(0)
})
