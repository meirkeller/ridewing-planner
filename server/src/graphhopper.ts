import type { FastifyReply, FastifyRequest } from 'fastify';

const MAX_HTML_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 35_000;
const extension = '<link rel="stylesheet" href="/ridewing.css"><script defer src="/ridewing.js"></script>';

async function injectRideWingAssets(response: Response) {
    if (!response.body) {
        return;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size >= MAX_HTML_BYTES) {
            return;
        }
        chunks.push(chunk);
    }
    const html = Buffer.concat(chunks).toString();
    if (html.includes('</head>')) {
        return html.replace('</head>', extension + '</head>');
    }
}

export async function proxyGraphHopper(path: string, req: FastifyRequest, reply: FastifyReply) {
    const isMaps = path.startsWith('/maps/');
    try {
        const response = await fetch(req.server.config.upstream + path, {
            method: req.method === 'POST' ? 'POST' : 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            headers: { 'content-type': 'application/json' },
            body: req.method === 'POST' ? JSON.stringify(req.body) : undefined,
        });

        if (response.status >= 300 && response.status < 400) {
            await response.body?.cancel();
            return reply.code(502).send('Unexpected upstream redirect');
        }
        if (isMaps && response.status !== 200) {
            await response.body?.cancel();
            return reply.code(response.status).send('Maps unavailable');
        }

        if (path === '/maps/' || path === '/maps/index.html') {
            const html = await injectRideWingAssets(response);
            if (!html) {
                return reply.code(502).send('Unsupported Maps page');
            }
            return reply.type('text/html; charset=utf-8').send(html);
        }

        const type = isMaps ? response.headers.get('content-type') || 'application/octet-stream' : 'application/json';
        return reply
            .code(response.status)
            .type(type)
            .send(response.body ?? undefined);
    } catch {
        return reply.code(502).send('Routing unavailable');
    }
}
