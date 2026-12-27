import fp from 'fastify-plugin';

declare module 'fastify' {
    interface FastifyContextConfig {
        pool?: 'routing' | 'uploads';
    }
}

export default fp(
    async function requests(app) {
        const limits = { routing: 8, uploads: 2 };
        const active = { routing: 0, uploads: 0 };
        app.addHook('onRequest', async (req, reply) => {
            reply.headers({
                'referrer-policy': 'no-referrer',
                'x-content-type-options': 'nosniff',
                'cache-control': 'no-store',
            });
            if (req.method !== 'POST') {
                return;
            }
            if (req.headers.origin && req.headers.origin !== app.config.origin) {
                return reply.code(403).send('Origin rejected');
            }
            if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
                return reply.code(415).send('Expected JSON');
            }
            const pool = req.routeOptions.config.pool;
            if (!pool) {
                return;
            }
            if (active[pool] >= limits[pool]) {
                return reply.code(429).send('Busy');
            }
            active[pool]++;
            // ServerResponse emits close once on completion or client disconnect.
            reply.raw.once('close', () => {
                active[pool]--;
            });
        });
    },
    { name: 'requests', dependencies: ['config'] },
);
