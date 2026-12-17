import express, { type ErrorRequestHandler } from 'express'
import { Refusal } from './domain.js'
import { catalog, runTool } from './tools.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '16kb' }))
  app.get('/tools', (_req, res) => res.json(catalog))
  app.post('/tools/:name', (req, res) => {
    res.json({ ok: true, data: runTool(req.params.name, req.body) })
  })
  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'not_found', message: 'Unknown route. See GET /tools.' } })
  })
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof Refusal) {
      res.json({ ok: false, error: { code: error.code, message: error.message } })
    } else if (error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ ok: false, error: { code: 'invalid_request', message: 'Check the JSON body and its size.' } })
    } else {
      console.error('Tool failure', error)
      res.status(500).json({ ok: false, error: { code: 'invalid_request', message: 'The service could not complete this call.' } })
    }
  }
  app.use(handleError)
  return app
}
