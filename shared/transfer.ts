export interface TransferPayload {
    version: 1;
    name: string;
    paths: [{ points: { type: string; coordinates: number[][] }; instructions?: unknown[] }];
}
export interface RouteTransfer {
    url: string;
    expiresAt: string;
}
