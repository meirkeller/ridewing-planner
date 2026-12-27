import { DatabaseSync } from 'node:sqlite';
import fp from 'fastify-plugin';
import { createTransferStore } from '../transfers/store.ts';

const CLEANUP_INTERVAL_MS = 60_000;

declare module 'fastify' {
    interface FastifyInstance {
        transfers: Pick<ReturnType<typeof createTransferStore>, 'save' | 'read'>;
    }
}

export default fp(
    async function storage(app) {
        const { database, ttlMs, origin } = app.config;
        const db = new DatabaseSync(database);
        let timer: NodeJS.Timeout | undefined;

        app.addHook('onClose', async () => {
            clearInterval(timer);
            db.close();
        });

        const store = createTransferStore(db, origin, ttlMs);
        app.decorate('transfers', { save: store.save, read: store.read });

        store.purgeExpired();
        timer = setInterval(() => {
            try {
                store.purgeExpired();
            } catch {
                app.log.error('Transfer cleanup failed');
            }
        }, CLEANUP_INTERVAL_MS).unref();
    },
    { name: 'storage', dependencies: ['config'] },
);
