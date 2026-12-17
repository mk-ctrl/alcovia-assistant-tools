import request from 'supertest'
import { createApp } from '../src/app.js'

export function client() {
  const api = request(createApp())
  function post(name: string, input: object) {
    return api.post('/tools/' + name).send(input)
  }
  async function call(name: string, caller_id: string, args: object = {}) {
    const role = caller_id.startsWith('P') ? 'parent' : caller_id.startsWith('C') ? 'coach' : 'teen'
    return (await post(name, { caller_id, role, args }).expect(200)).body
  }
  return { api, post, call }
}
