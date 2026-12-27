import { createHash, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import fp from 'fastify-plugin'
import type { RouteTransfer } from '../../../shared/transfer.ts'

interface Transfers {
    save(payload: Buffer): RouteTransfer | undefined
    read(token: string): Buffer | undefined
}
declare module 'fastify' {
    interface FastifyInstance {
        transfers: Transfers
    }
}

const hash = (token: string) => createHash('sha256').update(token).digest()
const seconds = (ms: number) => Math.floor(ms / 1000)

export default fp(
    async function storage(app) {
        const { database, ttlMs, origin } = app.config
        const db = new DatabaseSync(database)
        let timer: NodeJS.Timeout | undefined
        app.addHook('onClose', async () => {
            clearInterval(timer)
            db.close()
        })
        db.exec(`PRAGMA secure_delete=ON;
                CREATE TABLE IF NOT EXISTS routes (id BLOB PRIMARY KEY, expires INTEGER NOT NULL, payload BLOB NOT NULL);
                CREATE INDEX IF NOT EXISTS expiry ON routes(expires);`)
        const remove = db.prepare('DELETE FROM routes WHERE expires <= ?')
        const find = db.prepare('SELECT payload FROM routes WHERE id=? AND expires>?')
        const insert = db.prepare(`INSERT INTO routes(id,expires,payload) SELECT ?,?,?
                WHERE (SELECT coalesce(sum(length(payload)),0) FROM routes WHERE expires>?) + ? <= ?
                AND (SELECT count(*) FROM routes WHERE expires>?) < 1000`)
        const purge = () => remove.run(seconds(Date.now()))
        purge()
        timer = setInterval(() => {
            try {
                purge()
            } catch {
                app.log.error('Transfer cleanup failed')
            }
        }, 60000).unref()
        app.decorate('transfers', {
            save(payload: Buffer) {
                const token = randomBytes(32).toString('base64url')
                const now = Date.now()
                const expiry = seconds(now + ttlMs)
                const result = insert.run(
                    hash(token),
                    expiry,
                    payload,
                    seconds(now),
                    payload.length,
                    128 << 20,
                    seconds(now),
                )
                if (!result.changes) return
                return {
                    url: origin + '/r/' + token,
                    expiresAt: new Date(expiry * 1000).toISOString().replace('.000Z', 'Z'),
                }
            },
            read(token: string) {
                const row = find.get(hash(token), seconds(Date.now()))
                if (row?.payload instanceof Uint8Array) return Buffer.from(row.payload)
            },
        })
    },
    { name: 'storage', dependencies: ['config'] },
)
