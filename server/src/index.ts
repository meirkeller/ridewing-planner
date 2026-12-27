import { buildApp } from './app.ts';

const app = buildApp();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
        await app.close();
    });
}

try {
    await app.listen({ port: 8080, host: '0.0.0.0' });
} catch (error) {
    app.log.error(error);
    await app.close();
    process.exitCode = 1;
}
