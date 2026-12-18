// A stand-in for a service's API, for the custom service the browser test adds: https, as every
// custom service must be, with a certificate made for this run that the test site is told to
// trust (NODE_EXTRA_CA_CERTS). It answers its one address only with the right key.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'

const port = Number(process.env.FAKE_SERVICE_PORT)
const key = process.env.FAKE_SERVICE_KEY
const tls = process.env.FAKE_SERVICE_TLS_DIR
let asked = 0

const server = createServer(
  { key: readFileSync(`${tls}/key.pem`), cert: readFileSync(`${tls}/cert.pem`) },
  (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (request.url === '/health') return send(200, { ok: true })
    if (request.url === '/asked') return send(200, { asked })
    if (request.url !== '/v1/account') return send(404, { error: 'not found' })
    asked++
    if (request.headers['x-api-key'] !== key) return send(401, { error: 'invalid key' })
    send(200, { data: { plan: 'Gold', credits: 42.5, owner: { email: 'owner@example.com' } } })
  },
)
server.listen(port, '127.0.0.1')
