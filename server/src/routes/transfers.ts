import type { FastifyPluginAsync } from 'fastify'
import { isUtf8 } from 'node:buffer'
import type { TransferPayload } from '../../../shared/transfer.ts'

const landing = (
    url: string,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RideWing · Import route</title>
<style>body{font:18px system-ui;color:#132622;background:#eff5f2;margin:12vh auto;padding:1rem;max-width:26rem}a{display:inline-block;background:#006b50;color:white;padding:1rem;border-radius:1rem;text-decoration:none}</style>
<main><h1>Import your route</h1><p>Review this route on your iPhone before saving it.</p><a href="ridewing://import?url=${encodeURIComponent(url)}">Open in RideWing</a><p>Or copy this page’s address into the RideWing route scanner.</p></main></html>`
const coordinate = {
    type: 'array',
    minItems: 2,
    maxItems: 3,
    items: [
        { type: 'number', minimum: -180, maximum: 180 },
        { type: 'number', minimum: -90, maximum: 90 },
        { type: 'number' },
    ],
}
const body = {
    type: 'object',
    required: ['version', 'name', 'paths'],
    properties: {
        version: { const: 1 },
        name: { type: 'string', maxLength: 120, pattern: '\\S' },
        paths: {
            type: 'array',
            minItems: 1,
            maxItems: 1,
            items: {
                type: 'object',
                required: ['points'],
                properties: {
                    points: {
                        type: 'object',
                        required: ['type', 'coordinates'],
                        properties: {
                            type: { const: 'LineString' },
                            coordinates: { type: 'array', minItems: 2, maxItems: 50000, items: coordinate },
                        },
                    },
                    instructions: { type: 'array' },
                },
            },
        },
    },
}
declare module 'fastify' {
    interface FastifyRequest {
        transferBytes: Buffer | null
    }
}
const transfers: FastifyPluginAsync = async app => {
    // Validate parsed JSON while retaining the original bytes for the iPhone.
    app.decorateRequest('transferBytes', null)
    const parse = app.getDefaultJsonParser('error', 'error')
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, bytes, done) => {
        if (typeof bytes === 'string' || !isUtf8(bytes))
            return done(Object.assign(new Error('Invalid UTF-8'), { statusCode: 400 }))
        request.transferBytes = bytes
        parse(request, bytes.toString('utf8'), done)
    })
    app.post<{ Body: TransferPayload }>(
        '/api/routes',
        { schema: { body }, config: { pool: 'uploads' } },
        async (req, reply) => {
            if (!req.transferBytes) return reply.code(400).send('Invalid route')
            try {
                const result = app.transfers.save(req.transferBytes)
                if (!result) return reply.code(429).send('Try again later')
                return reply.code(201).send(result)
            } catch {
                return reply.code(503).send('Storage unavailable')
            }
        },
    )
    for (const prefix of ['/api/routes', '/r']) {
        app.get<{ Params: { token: string } }>(prefix + '/:token', async (req, reply) => {
            const { token } = req.params
            if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return reply.code(404).send('Not found')
            let payload
            try {
                payload = app.transfers.read(token)
            } catch {
                return reply.code(503).send('Storage unavailable')
            }
            if (!payload) return reply.code(404).send('Route unavailable or expired')
            if (prefix === '/api/routes') return reply.type('application/json').send(payload)
            return reply
                .header(
                    'Content-Security-Policy',
                    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
                )
                .type('text/html; charset=utf-8')
                .send(landing(app.config.origin + '/r/' + token))
        })
    }
}
export default transfers
