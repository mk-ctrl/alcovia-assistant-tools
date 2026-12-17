import express, { type ErrorRequestHandler } from 'express'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '16kb' }))
  app.get('/tools', (_req, res) => res.json([]))
  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'not_found', message: 'Unknown route. See GET /tools.' } })
  })
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error.status ?? 500).json({ ok: false, error: { code: 'invalid_request', message: 'Check the JSON body and its size.' } })
  }
  app.use(handleError)
  return app
}
