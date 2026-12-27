import Fastify, { LogController } from 'fastify'
import config from './plugins/config.ts'
import requests from './plugins/requests.ts'
import storage from './plugins/storage.ts'
import transfers from './routes/transfers.ts'
import maps from './routes/maps.ts'

export function buildApp(env: NodeJS.ProcessEnv = process.env) {
    const app = Fastify({
        bodyLimit: 8 << 20,
        requestTimeout: 20000,
        connectionTimeout: 60000,
        logger: { level: 'error' },
        logController: new LogController({ disableRequestLogging: true }),
        ajv: { customOptions: { strictTuples: false, coerceTypes: false, removeAdditional: false } },
    })
    app.register(config, { env })
    app.register(requests)
    app.register(storage)
    app.register(transfers)
    app.register(maps)
    app.get('/healthz', async () => 'ok\n')
    return app
}
