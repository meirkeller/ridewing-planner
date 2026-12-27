import fp from 'fastify-plugin';
import { join } from 'node:path';

interface Config {
    origin: string;
    upstream: string;
    database: string;
    ttlMs: number;
}
declare module 'fastify' {
    interface FastifyInstance {
        config: Readonly<Config>;
    }
}

function origin(value: string | undefined, secure: boolean) {
    if (!value || !/^https?:\/\/[^/?#\\\s@]+\/?$/.test(value)) {
        throw new Error('Expected a server origin');
    }
    const url = new URL(value);
    if (secure && url.protocol !== 'https:') {
        throw new Error('PUBLIC_URL requires HTTPS');
    }
    return url.origin;
}

const millisecondsPerUnit: Record<string, number> = {
    h: 3_600_000,
    m: 60_000,
    s: 1_000,
    ms: 1,
};

function parseRouteTtl(value: string) {
    let total = 0;
    const rest = value.replace(/^\+/, '').replace(/((?:\d+\.?\d*|\.\d+))(ms|h|m|s)/g, (_, n: string, unit: string) => {
        total += Number(n) * millisecondsPerUnit[unit];
        return '';
    });
    if (rest !== '' || total < 1_000 || total > 86_400_000) {
        throw new Error('Invalid ROUTE_TTL');
    }
    return total;
}

export default fp<{ env: NodeJS.ProcessEnv }>(
    async function config(app, { env }) {
        app.decorate(
            'config',
            Object.freeze({
                origin: origin(env.PUBLIC_URL, true),
                upstream: origin(env.GRAPHHOPPER_URL, false),
                database: join(env.DATA_DIR || '/data', 'routes.db'),
                ttlMs: parseRouteTtl(env.ROUTE_TTL || '15m'),
            }),
        );
    },
    { name: 'config', fastify: '5.x' },
);
