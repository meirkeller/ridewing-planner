import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { readFile } from 'node:fs/promises'

const extension = '<link rel="stylesheet" href="/ridewing.css"><script defer src="/ridewing.js"></script>'
async function inject(response: Response) {
    if (!response.body) return
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
        size += chunk.length
        if (size >= 1 << 20) return
        chunks.push(chunk)
    }
    const html = Buffer.concat(chunks).toString()
    if (html.includes('</head>')) return html.replace('</head>', extension + '</head>')
}

const maps: FastifyPluginAsync = async app => {
    for (const [file, mime] of [
        ['ridewing.js', 'application/javascript'],
        ['ridewing.css', 'text/css'],
    ]) {
        const asset = await readFile(new URL('../../../web/dist/' + file, import.meta.url))
        app.get('/' + file, async (_, reply) => reply.type(mime).send(asset))
    }
    function redirect(req: FastifyRequest, reply: FastifyReply) {
        const start = req.url.indexOf('?')
        return reply.redirect('/maps/' + (start < 0 ? '' : req.url.slice(start)), 307)
    }
    app.get('/', redirect)
    app.get('/maps', redirect)
    async function proxy(path: string, req: FastifyRequest, reply: FastifyReply) {
        const isMaps = path.startsWith('/maps/')
        try {
            const response = await fetch(app.config.upstream + path, {
                method: req.method === 'POST' ? 'POST' : 'GET',
                redirect: 'manual',
                signal: AbortSignal.timeout(35000),
                headers: { 'content-type': 'application/json' },
                body: req.method === 'POST' ? JSON.stringify(req.body) : undefined,
            })
            if (response.status >= 300 && response.status < 400) {
                await response.body?.cancel()
                return reply.code(502).send('Unexpected upstream redirect')
            }
            if (isMaps && response.status !== 200) {
                await response.body?.cancel()
                return reply.code(response.status).send('Maps unavailable')
            }
            if (path === '/maps/' || path === '/maps/index.html') {
                const html = await inject(response)
                if (!html) return reply.code(502).send('Unsupported Maps page')
                return reply.type('text/html; charset=utf-8').send(html)
            }
            const type = isMaps
                ? response.headers.get('content-type') || 'application/octet-stream'
                : 'application/json'
            return reply
                .code(response.status)
                .type(type)
                .send(response.body ?? undefined)
        } catch {
            return reply.code(502).send('Routing unavailable')
        }
    }
    app.get('/info', (req, reply) => proxy('/info', req, reply))
    app.post('/route', { config: { pool: 'routing' } }, (req, reply) => proxy('/route', req, reply))
    app.get<{ Params: { '*': string } }>('/maps/*', (req, reply) => {
        const file = req.params['*']
        if (file && !file.split('/').every(part => /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(part)))
            return reply.code(404).send('Not found')
        return proxy('/maps/' + file, req, reply)
    })
}
export default maps
