import { expect, test } from 'vitest'
import samples from '../data/sample_calls.json' with { type: 'json' }
import { catalog } from '../src/tools.js'
import { client } from './client.js'

const t = client()
const built = new Set(catalog.map(tool => tool.name))

for (const { tool, request, response } of samples.filter(s => built.has(s.tool))) {
  test('assignment example /' + tool, async () => {
    const { body } = await t.post(tool, request).expect(200)
    expect(body).toEqual(response)
  })
}
