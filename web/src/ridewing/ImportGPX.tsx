import { useRef, useState } from 'react';
import { readGPX, type Course } from './gpx';
import SendToRideWing from './SendToRideWing';
import styles from './SendToRideWing.module.css';

export default function ImportGPX() {
    const dialog = useRef<HTMLDialogElement>(null);
    const [courses, setCourses] = useState<Course[]>([]);
    const [index, setIndex] = useState(0);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const selected = courses[index];
    async function load(file: File) {
        setBusy(true);
        setCourses([]);
        setIndex(0);
        setError('');
        try {
            setCourses(await readGPX(file));
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not read this GPX file.');
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            <button className={styles.importButton} type="button" onClick={() => dialog.current?.showModal()}>
                Import GPX
            </button>
            <dialog ref={dialog} className={styles.dialog} aria-label="Import GPX">
                <header className={styles.header}>
                    <h2>Import GPX</h2>
                    <p>Choose a track or route from your device.</p>
                </header>
                <input
                    aria-label="GPX file"
                    type="file"
                    accept=".gpx,application/gpx+xml"
                    disabled={busy}
                    onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) {
                            void load(file);
                        }
                    }}
                />
                {busy && <p role="status">Reading file…</p>}
                {error && (
                    <p className={styles.error} role="alert">
                        {error}
                    </p>
                )}
                {selected && (
                    <>
                        {courses.length > 1 ? (
                            <label className={styles.field}>
                                Track or route
                                <select value={index} onChange={e => setIndex(Number(e.target.value))}>
                                    {courses.map((c, i) => (
                                        <option key={i} value={i}>
                                            {i + 1}. {c.name} · {(c.path.distance / 1000).toFixed(2)} km
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ) : (
                            <h3>{selected.name}</h3>
                        )}
                        <svg className={styles.preview} viewBox="0 0 320 132" role="img" aria-label="GPX outline">
                            <polyline
                                points={selected.outline}
                                fill="none"
                                stroke="#196044"
                                strokeWidth="2.5"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                            />
                        </svg>
                        <p>
                            {(selected.path.distance / 1000).toFixed(2)} km ·{' '}
                            {selected.path.points.coordinates.length.toLocaleString()} points
                            {Number.isFinite(selected.path.ascend)
                                ? ' · ' + Math.round(selected.path.ascend) + ' m climbing'
                                : ' · No full elevation profile'}
                        </p>
                        <p>
                            Send the original line without turn directions. For sparse routes, points connect in
                            straight lines.
                        </p>
                        <SendToRideWing path={selected.path} initialName={selected.name.slice(0, 120)} />
                        <p>Editing recalculates a bike route from up to 24 stops. The path may change.</p>
                    </>
                )}
                <footer className={styles.actions}>
                    <button type="button" onClick={() => dialog.current?.close()}>
                        Close
                    </button>
                    {selected && (
                        <a className={styles.edit} href={selected.editURL} target="_blank" rel="noopener noreferrer">
                            Edit in planner ↗
                        </a>
                    )}
                </footer>
            </dialog>
        </>
    );
}
