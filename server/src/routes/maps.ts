import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { readFile } from 'node:fs/promises';
import { proxyGraphHopper } from '../graphhopper.ts';

const assetSegment = /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/;

function redirectToMaps(req: FastifyRequest, reply: FastifyReply) {
    const start = req.url.indexOf('?');
    return reply.redirect('/maps/' + (start < 0 ? '' : req.url.slice(start)), 307);
}

const maps: FastifyPluginAsync = async app => {
    for (const [file, mime] of [
        ['ridewing.js', 'application/javascript'],
        ['ridewing.css', 'text/css'],
    ]) {
        const asset = await readFile(new URL('../../../web/dist/' + file, import.meta.url));
        app.get('/' + file, async (_, reply) => reply.type(mime).send(asset));
    }

    app.get('/', redirectToMaps);
    app.get('/maps', redirectToMaps);
    app.get('/info', (req, reply) => proxyGraphHopper('/info', req, reply));
    app.post('/route', { config: { pool: 'routing' } }, (req, reply) => proxyGraphHopper('/route', req, reply));
    app.get<{ Params: { '*': string } }>('/maps/*', (req, reply) => {
        const file = req.params['*'];
        if (file && !file.split('/').every(part => assetSegment.test(part))) {
            return reply.code(404).send('Not found');
        }
        return proxyGraphHopper('/maps/' + file, req, reply);
    });
};

export default maps;
