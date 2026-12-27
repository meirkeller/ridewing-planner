import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { RouteTransfer } from '../../../shared/transfer.ts';

const MAX_ACTIVE_TRANSFERS = 1000;
const MAX_ACTIVE_BYTES = 128 * 1024 * 1024;

function tokenId(token: string) {
    return createHash('sha256').update(token).digest();
}

function unixSeconds(ms: number) {
    return Math.floor(ms / 1000);
}

export function createTransferStore(db: DatabaseSync, origin: string, ttlMs: number) {
    db.exec(`
        PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS routes (
            id BLOB PRIMARY KEY,
            expires INTEGER NOT NULL,
            payload BLOB NOT NULL
        );
        CREATE INDEX IF NOT EXISTS expiry ON routes(expires);
    `);

    const removeExpired = db.prepare('DELETE FROM routes WHERE expires <= ?');
    const findActive = db.prepare('SELECT payload FROM routes WHERE id = ? AND expires > ?');

    // Check both quotas in the insert so concurrent writers cannot exceed them.
    const insertIfSpace = db.prepare(`
        INSERT INTO routes (id, expires, payload)
        SELECT :id, :expires, :payload
        FROM (
            SELECT count(*) AS active_count, coalesce(sum(length(payload)), 0) AS active_bytes
            FROM routes WHERE expires > :now
        )
        WHERE active_count < :maxCount AND active_bytes + length(:payload) <= :maxBytes
    `);

    return {
        save(payload: Buffer): RouteTransfer | undefined {
            const token = randomBytes(32).toString('base64url');
            const now = Date.now();
            const expires = unixSeconds(now + ttlMs);
            const result = insertIfSpace.run({
                id: tokenId(token),
                expires,
                payload,
                now: unixSeconds(now),
                maxCount: MAX_ACTIVE_TRANSFERS,
                maxBytes: MAX_ACTIVE_BYTES,
            });
            if (!result.changes) {
                return;
            }

            return {
                url: `${origin}/r/${token}`,
                expiresAt: new Date(expires * 1000).toISOString().replace('.000Z', 'Z'),
            };
        },

        read(token: string) {
            const row = findActive.get(tokenId(token), unixSeconds(Date.now()));
            if (row?.payload instanceof Uint8Array) {
                return Buffer.from(row.payload);
            }
        },

        purgeExpired() {
            removeExpired.run(unixSeconds(Date.now()));
        },
    };
}
