import { z } from 'zod'
import { authorize, envelope, normalize, parse, profile, Refusal, type Access } from './domain.js'

const text = (max: number) => z.string().trim().min(1).max(max)

function tool<T extends z.ZodType>(description: string, schema: T, handle: (access: Access, args: z.output<T>) => object) {
  return {
    description,
    parameters: z.toJSONSchema(schema, { target: 'draft-7' }),
    run: (access: Access, input: unknown) => handle(access, parse(schema, input))
  }
}

const tools = {
  list_students: tool(
    'Find students this signed-in caller may act for. Optionally filter by part of a name. If several match, ask which student before using an ID. An empty list means no visible match.',
    z.strictObject({ name: text(100).describe('Case-insensitive name fragment.').optional() }),
    ({ visible }, { name }) => {
      const matched = name ? visible.filter(s => normalize(s.name).includes(normalize(name))) : visible
      return { students: matched.map(profile) }
    }
  )
}

export const catalog = Object.entries(tools).map(([name, { description, parameters }]) => ({
  name, description: description + ' On forbidden, stop and respect the caller’s access.', parameters
}))

export function runTool(name: string, input: unknown) {
  if (!Object.hasOwn(tools, name)) throw new Refusal('not_found', 'Unknown tool. See GET /tools.')
  const { caller_id, role, args } = parse(envelope, input)
  return tools[name as keyof typeof tools].run(authorize({ caller_id, role }), args)
}
