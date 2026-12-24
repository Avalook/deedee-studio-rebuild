// A Git server over HTTP on this machine. `limit`: hangs up after so many bytes of an upload; `slow`: a bad line for downloads.
import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'

import { sh } from './helpers.mjs'

export async function gitServer(root) {
  const state = { limit: Infinity, cut: 0, slow: false }
  const backend = path.join(sh('git', '--exec-path'), 'git-http-backend')
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const cgi = spawn(backend, [], {
      env: { GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: decodeURIComponent(url.pathname), QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '', GIT_PROTOCOL: req.headers['git-protocol'] ?? '', REMOTE_USER: 'x', REMOTE_ADDR: '127.0.0.1' },
    })
    let got = 0
    req.on('data', (d) => {
      if (req.socket.destroyed) return // what was still on its way when the line was cut
      got += d.length
      if (url.pathname.endsWith('git-receive-pack') && got > state.limit) {
        state.cut++
        cgi.kill('SIGKILL')
        req.socket.destroy()
        return
      }
      cgi.stdin.write(d)
    })
    req.on('end', () => cgi.stdin.end())
    cgi.stdin.on('error', () => {})
    res.on('error', () => {})
    res.on('close', () => cgi.kill())
    const send = (d) => {
      res.write(d)
      if (!state.slow || req.method !== 'POST' || !url.pathname.endsWith('git-upload-pack')) return
      cgi.stdout.pause()
      setTimeout(() => cgi.stdout.resume(), 100)
    }
    let head = Buffer.alloc(0)
    let sent = false
    cgi.stdout.on('data', (d) => {
      if (sent) return send(d)
      head = Buffer.concat([head, d])
      const at = head.indexOf('\r\n\r\n')
      if (at < 0) return
      const headers = head.subarray(0, at).toString().split('\r\n').map((l) => l.split(/:\s*/, 2))
      res.writeHead(Number(headers.find(([k]) => k === 'Status')?.[1].slice(0, 3) ?? 200), Object.fromEntries(headers.filter(([k]) => k !== 'Status')))
      sent = true
      send(head.subarray(at + 4))
    })
    cgi.stdout.on('end', () => res.end())
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))) }
}
