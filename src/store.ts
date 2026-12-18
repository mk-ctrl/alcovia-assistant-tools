import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Event, Operation } from './domain.js'

export type Store = ReturnType<typeof fileStore>

// The JSON files are never changed; every action lives in actions_log.jsonl.
// Read, check and append are synchronous, so two requests cannot both pass a check
// before either one is written.
export function fileStore(dir: string) {
  const log = join(dir, 'actions_log.jsonl')
  const history = (): Event[] => existsSync(log)
    ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
    : []
  return {
    history,
    run(operation: Operation) {
      const { data, event } = operation(history())
      if (event) appendFileSync(log, JSON.stringify(event) + '\n')
      return data
    },
    reset() {
      writeFileSync(log, '')
    }
  }
}
