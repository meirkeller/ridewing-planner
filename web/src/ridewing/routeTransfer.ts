import type { RouteTransfer, TransferPayload } from '../../../shared/transfer';
export type { RouteTransfer } from '../../../shared/transfer';
export interface Path {
    distance: number;
    ascend: number;
    points: { type: string; coordinates: number[][] };
    instructions: Array<{ points?: unknown; [key: string]: unknown }>;
}

export async function createRouteTransfer(name: string, path: Path): Promise<RouteTransfer> {
    // Maps adds a copy of each instruction's coordinates for rendering. Intervals already reference the full geometry.
    const instructions = (path.instructions ?? []).map(({ points: _points, ...instruction }) => instruction);
    const response = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
            version: 1,
            name,
            paths: [{ points: path.points, instructions }],
        } satisfies TransferPayload),
    });
    if (!response.ok) {
        if (response.status === 413) {
            throw new Error('This route is too large to send.');
        }
        if (response.status === 429) {
            throw new Error('Too many transfers. Wait a moment and try again.');
        }
        throw new Error('Could not create a route link. Try again.');
    }

    const transfer = (await response.json()) as RouteTransfer;
    const url = new URL(transfer.url);
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/r\/[A-Za-z0-9_-]{43}$/.test(url.pathname) ||
        !Number.isFinite(Date.parse(transfer.expiresAt))
    ) {
        throw new Error('The planner returned an invalid route link.');
    }
    return transfer;
}
