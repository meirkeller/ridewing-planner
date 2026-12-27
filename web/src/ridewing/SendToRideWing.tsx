import { useId, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import type { Path } from './routeTransfer';
import { createRouteTransfer, type RouteTransfer } from './routeTransfer';
import styles from './SendToRideWing.module.css';

type ReadyTransfer = RouteTransfer & { image: string };

export default function SendToRideWing({ path, initialName = 'Cycling route' }: { path: Path; initialName?: string }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const link = useRef<HTMLInputElement>(null);
    const titleId = useId();
    const [route, setRoute] = useState(path);
    const [name, setName] = useState('Cycling route');
    const [transfer, setTransfer] = useState<ReadyTransfer>();
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [copyStatus, setCopyStatus] = useState('');

    function open() {
        setRoute(path);
        setName(initialName);
        setTransfer(undefined);
        setError('');
        setCopyStatus('');
        dialog.current?.showModal();
    }

    async function send(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (sending || !name.trim()) {
            return;
        }

        setSending(true);
        setError('');
        try {
            const result = await createRouteTransfer(name.trim(), route);
            const image = await QRCode.toDataURL(result.url, { width: 264, margin: 4, errorCorrectionLevel: 'M' });
            setTransfer({ ...result, image });
        } catch (error) {
            setError(
                error instanceof Error && error.name === 'Error'
                    ? error.message
                    : 'Could not create a route link. Try again.',
            );
        } finally {
            setSending(false);
        }
    }

    async function copyLink() {
        if (!transfer) {
            return;
        }
        try {
            await navigator.clipboard.writeText(transfer.url);
            setCopyStatus('Link copied.');
        } catch {
            link.current?.focus();
            link.current?.select();
            setCopyStatus('Link selected. Use your device’s Copy command.');
        }
    }

    return (
        <div className={styles.transfer}>
            <button ref={button} className={styles.sendButton} type="button" onClick={open}>
                Send to RideWing
            </button>
            <dialog
                ref={dialog}
                className={styles.dialog}
                aria-labelledby={titleId}
                onClose={() => button.current?.focus()}
                onCancel={event => {
                    if (sending) {
                        event.preventDefault();
                    }
                }}
            >
                <header className={styles.header}>
                    <h2 id={titleId}>Send to RideWing</h2>
                    <p>
                        {(route.distance / 1000).toFixed(1)} km
                        {Number.isFinite(route.ascend) ? ' · ' + Math.round(route.ascend) + ' m climbing' : ''}
                    </p>
                </header>
                {transfer ? (
                    <div className={styles.ready}>
                        <p>In RideWing on your iPhone, choose Routes → Add route → Scan route QR code.</p>
                        <img
                            alt="Scan this QR code to import your route"
                            src={transfer.image}
                            width={224}
                            height={224}
                        />
                        <p className={styles.expiration}>
                            Link expires at{' '}
                            <time dateTime={transfer.expiresAt}>
                                {new Date(transfer.expiresAt).toLocaleTimeString([], {
                                    hour: 'numeric',
                                    minute: '2-digit',
                                })}
                            </time>
                            . Anyone with this link can view the route until it expires.
                        </p>
                        <label className={styles.field}>
                            Route link
                            <input
                                ref={link}
                                readOnly
                                value={transfer.url}
                                onFocus={event => event.currentTarget.select()}
                            />
                        </label>
                        <p role="status" className={styles.status}>
                            {copyStatus}
                        </p>
                        <footer className={styles.actions}>
                            <button type="button" onClick={() => dialog.current?.close()}>
                                Done
                            </button>
                            <button type="button" className={styles.primary} onClick={copyLink}>
                                Copy link
                            </button>
                        </footer>
                    </div>
                ) : (
                    <form onSubmit={send}>
                        <label className={styles.field}>
                            Route name
                            <input
                                autoFocus
                                required
                                maxLength={120}
                                value={name}
                                disabled={sending}
                                onFocus={event => event.currentTarget.select()}
                                onChange={event => setName(event.target.value)}
                            />
                        </label>
                        {error && (
                            <p className={styles.error} role="alert">
                                {error}
                            </p>
                        )}
                        <footer className={styles.actions}>
                            <button type="button" disabled={sending} onClick={() => dialog.current?.close()}>
                                Cancel
                            </button>
                            <button type="submit" className={styles.primary} disabled={sending || !name.trim()}>
                                {sending ? 'Creating link…' : 'Create QR code'}
                            </button>
                        </footer>
                    </form>
                )}
            </dialog>
        </div>
    );
}
