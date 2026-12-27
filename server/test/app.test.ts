import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { buildApp } from '../src/app.ts';

const origin = 'https://planner.example:8443';
const payload = JSON.stringify(
    {
        version: 1,
        name: 'Hill loop',
        paths: [
            {
                points: {
                    type: 'LineString',
                    coordinates: [
                        [35.2, 31.8, 710],
                        [35.21, 31.81, 700],
                    ],
                },
                instructions: [{ sign: 4, text: 'Arrive', interval: [1, 1] }],
            },
        ],
    },
    null,
    2,
);
let dir: string;
let app: ReturnType<typeof buildApp>;
let env: NodeJS.ProcessEnv;
beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'routes-'));
    env = { DATA_DIR: dir, PUBLIC_URL: origin, GRAPHHOPPER_URL: 'http://localhost' };
    app = buildApp(env);
});
afterEach(async () => {
    vi.useRealTimers();
    await app.close();
    await rm(dir, { recursive: true, force: true });
});
function upload(data = payload, from = origin, type = 'application/json') {
    return app.inject({
        url: '/api/routes',
        method: 'POST',
        headers: { origin: from, 'content-type': type },
        payload: data,
    });
}
it('retains exact bytes and hashed tokens across restarts and expires at the boundary', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const result = await upload();
    expect(result.statusCode).toBe(201);
    const { url, expiresAt } = result.json();
    expect(expiresAt).toBe('2026-01-01T00:15:00Z');
    const landing = new URL(url).pathname;
    const token = landing.slice(3);
    expect(token).toMatch(/^[\w-]{43}$/);
    const path = '/api/routes/' + token;
    const db = new DatabaseSync(join(dir, 'routes.db'));
    try {
        expect(db.prepare('SELECT id FROM routes').get()?.id).toEqual(
            new Uint8Array(createHash('sha256').update(token).digest()),
        );
        await app.close();
        app = buildApp(env);
        const page = await app.inject(landing);
        expect(page.body).toContain('ridewing://import?url=' + encodeURIComponent(url));
        expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
        for (let i = 0; i < 2; i++) {
            const download = await app.inject(path);
            expect(download.body).toBe(payload);
            expect(download.headers['cache-control']).toBe('no-store');
        }
        vi.setSystemTime(new Date(expiresAt));
        for (const request of [landing, path]) {
            expect((await app.inject(request)).statusCode).toBe(404);
        }
        vi.advanceTimersByTime(60000);
        expect(db.prepare('SELECT * FROM routes').all()).toHaveLength(0);
    } finally {
        db.close();
    }
});
it('rejects malformed and oversized uploads without exhausting upload slots', async () => {
    for (const data of [
        '{}',
        '{',
        payload.replace('Hill loop', '   '),
        payload.replace('31.8', '91'),
        payload.replace('35.2', 'null'),
        payload.replace('35.2', '"35.2"'),
    ]) {
        expect((await upload(data)).statusCode).toBe(400);
    }
    expect((await upload(payload, 'https://other.example')).statusCode).toBe(403);
    expect((await upload(payload, origin, 'text/plain')).statusCode).toBe(415);
    expect((await upload(' '.repeat((8 << 20) + 1))).statusCode).toBe(413);
    expect((await upload(payload + ' '.repeat(1 << 20))).statusCode).toBe(201);
    expect((await app.inject('/api/routes/' + 'x'.repeat(43))).statusCode).toBe(404);
});
it('supports compound durations and checks the configured bounds', async () => {
    env.ROUTE_TTL = '1m30s';
    await app.ready();
    expect(app.config.ttlMs).toBe(90000);
    const milliseconds = buildApp({ ...env, ROUTE_TTL: '1500ms' });
    await milliseconds.ready();
    expect(milliseconds.config.ttlMs).toBe(1500);
    await milliseconds.close();

    for (const value of ['0s', '25h', '500ms', 'bad', '1s1us', '1s1µs', '1s1μs', '1s1ns']) {
        const invalid = buildApp({ ...env, ROUTE_TTL: value });
        await expect(invalid.ready()).rejects.toThrow('Invalid ROUTE_TTL');
        await invalid.close();
    }
});
it('preserves bookmarks, injects Maps and limits simultaneous routing separately from uploads', async () => {
    const pending: Array<() => void> = [];
    const seen: string[] = [];
    const server = createServer((req, res) => {
        seen.push(req.url!);
        expect(req.headers.cookie).toBeUndefined();
        expect(req.headers.authorization).toBeUndefined();
        switch (req.url) {
            case '/maps/':
                return res.end('<html><head></head><body>Maps</body></html>');
            case '/maps/index.html':
                return res.end('unexpected');
            case '/maps/assets/app.js':
                return res.writeHead(200, { 'content-type': 'application/javascript' }).end('app');
            case '/info':
                return res.writeHead(302, { location: '/admin' }).end();
            case '/route':
                req.resume();
                pending.push(() => res.end('{}'));
                return;
            default:
                return res.writeHead(404).end();
        }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
            throw Error('Missing port');
        }
        env.GRAPHHOPPER_URL = 'http://127.0.0.1:' + addr.port;
        const q = '?point=1%2C2&point=3%2C4';
        expect((await app.inject('/' + q)).headers.location).toBe('/maps/' + q);
        const maps = await app.inject({ url: '/maps/' + q, headers: { cookie: 'private', authorization: 'private' } });
        expect(maps.body).toContain('Maps');
        for (const asset of ['/ridewing.js', '/ridewing.css']) {
            expect(maps.body).toContain(asset);
            expect((await app.inject(asset)).statusCode).toBe(200);
        }
        expect((await app.inject('/maps/assets/app.js')).body).toBe('app');
        expect((await app.inject('/maps/index.html')).statusCode).toBe(502);
        expect((await app.inject('/info')).statusCode).toBe(502);
        expect((await app.inject('/maps/%2e%2e/admin')).statusCode).toBe(404);
        expect(seen).toEqual(['/maps/', '/maps/assets/app.js', '/maps/index.html', '/info']);
        const route = () => app.inject({ method: 'POST', url: '/route?key=ignored', payload: { profile: 'bike' } });
        const batch = Promise.all(Array.from({ length: 8 }, route));
        await vi.waitFor(() => expect(pending).toHaveLength(8));
        expect((await route()).statusCode).toBe(429);
        expect((await upload()).statusCode).toBe(201);
        pending.forEach(finish => finish());
        for (const r of await batch) {
            expect(r.body).toBe('{}');
        }
    } finally {
        server.closeAllConnections();
        server.close();
    }
});

it('enforces the active transfer quota and frees capacity on expiry', async () => {
    await app.ready();
    const db = new DatabaseSync(join(dir, 'routes.db'));
    try {
        db.exec(`WITH RECURSIVE ids(id) AS (VALUES(1) UNION ALL SELECT id+1 FROM ids WHERE id<1000)
 INSERT INTO routes SELECT randomblob(32), unixepoch()+600, zeroblob(1) FROM ids`);
        expect((await upload()).statusCode).toBe(429);
        db.exec('UPDATE routes SET expires=0');
        expect((await upload()).statusCode).toBe(201);
    } finally {
        db.close();
    }
});
