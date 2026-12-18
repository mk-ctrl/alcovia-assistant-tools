import request from 'supertest'
import { expect, test } from 'vitest'
import { createApp } from '../src/app.js'

const api = request(createApp())

test('GET /tools lists each tool with an object schema', async () => {
  const { body } = await api.get('/tools').expect(200)
  expect(body.map((t: { name: string }) => t.name)).toEqual(['list_students', 'get_roadmap', 'get_progress', 'list_sessions', 'search_faqs'])
  for (const tool of body) expect(tool.parameters.type).toBe('object')
})

test('unknown routes return the error envelope, not HTML', async () => {
  const { body } = await api.get('/nope').expect(404)
  expect(body).toEqual({ ok: false, error: { code: 'not_found', message: expect.any(String) } })
})

test('malformed JSON returns invalid_request', async () => {
  const { body } = await api.post('/tools/list_students').set('Content-Type', 'application/json').send('{bad').expect(400)
  expect(body.error.code).toBe('invalid_request')
})
