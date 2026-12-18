import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach } from 'vitest'
import { createApp } from '../src/app.js'
import { fileStore, type Store } from '../src/store.js'

// Each test gets its own folder, so its action log starts empty.
export function client() {
  let dir: string
  let store: Store
  let api: ReturnType<typeof request>
  function restart() {
    store = fileStore(dir)
    api = request(createApp(store))
  }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alcovia-test-'))
    restart()
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function post(name: string, input: object) {
    return api.post('/tools/' + name).send(input)
  }
  async function call(name: string, caller_id: string, args: object = {}) {
    const role = caller_id.startsWith('P') ? 'parent' : caller_id.startsWith('C') ? 'coach' : 'teen'
    return (await post(name, { caller_id, role, args }).expect(200)).body
  }
  return { get api() { return api }, post, call, restart, history: () => store.history() }
}
