import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { isUtf8 } from 'node:buffer';
import type { TransferPayload } from '../../../shared/transfer.ts';
import { renderLandingPage } from '../transfers/landing.ts';
import { transferBodySchema } from '../transfers/schema.ts';

declare module 'fastify' {
    interface FastifyRequest {
        transferBytes: Buffer | null;
    }
}

function registerTransferParser(app: FastifyInstance) {
    // Validate parsed JSON while retaining the original bytes for the iPhone.
    app.decorateRequest('transferBytes', null);
    const parse = app.getDefaultJsonParser('error', 'error');
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, bytes, done) => {
        if (typeof bytes === 'string' || !isUtf8(bytes)) {
            return done(Object.assign(new Error('Invalid UTF-8'), { statusCode: 400 }));
        }
        request.transferBytes = bytes;
        parse(request, bytes.toString('utf8'), done);
    });
}

type TokenRequest = FastifyRequest<{ Params: { token: string } }>;

function readTransfer(request: TokenRequest, reply: FastifyReply) {
    const { token } = request.params;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
        reply.code(404).send('Not found');
        return;
    }

    try {
        const payload = request.server.transfers.read(token);
        if (!payload) {
            reply.code(404).send('Route unavailable or expired');
        }
        return payload;
    } catch {
        reply.code(503).send('Storage unavailable');
    }
}

const transfers: FastifyPluginAsync = async app => {
    registerTransferParser(app);

    app.post<{ Body: TransferPayload }>(
        '/api/routes',
        { schema: { body: transferBodySchema }, config: { pool: 'uploads' } },
        async (req, reply) => {
            if (!req.transferBytes) {
                return reply.code(400).send('Invalid route');
            }
            try {
                const result = app.transfers.save(req.transferBytes);
                if (!result) {
                    return reply.code(429).send('Try again later');
                }
                return reply.code(201).send(result);
            } catch {
                return reply.code(503).send('Storage unavailable');
            }
        },
    );

    app.get('/api/routes/:token', async (request: TokenRequest, reply) => {
        const payload = readTransfer(request, reply);
        if (!payload) {
            return reply;
        }
        return reply.type('application/json').send(payload);
    });

    app.get('/r/:token', async (request: TokenRequest, reply) => {
        if (!readTransfer(request, reply)) {
            return reply;
        }
        const url = `${app.config.origin}/r/${request.params.token}`;
        return reply
            .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
            .type('text/html; charset=utf-8')
            .send(renderLandingPage(url));
    });
};

export default transfers;
