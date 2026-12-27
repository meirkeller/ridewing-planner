import type { Path } from './routeTransfer';

export interface Course {
    name: string;
    path: Path;
    editURL: string;
    outline: string;
}

function children(node: Element, tag: string) {
    return Array.from(node.children).filter(el => el.localName === tag && el.namespaceURI === node.namespaceURI);
}

function decimal(text: string | null, limit: number) {
    const value = text?.trim() ?? '';
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || Math.abs(Number(value)) > limit) {
        throw new Error('Check the coordinates and elevation in this GPX file.');
    }
    return Number(value);
}

const radians = Math.PI / 180;
function metres([x, y]: number[], [lon, lat]: number[]) {
    const h =
        Math.sin(((lat - y) * radians) / 2) ** 2 +
        Math.cos(lat * radians) * Math.cos(y * radians) * Math.sin(((lon - x) * radians) / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// Split the section with the largest deviation first, preserving bends and loop endpoints.
// Limit the number of draggable stops and the size of the Maps URL.
function stops(points: number[][], route: boolean) {
    if (route && points.length <= 24) {
        return points;
    }
    const indices = [0, points.length - 1];
    while (indices.length < 24) {
        let best = indices.length === 2 && Math.hypot(...points[points.length - 1].slice(0, 2)) < 20 ? 0 : 20 ** 2,
            split = 0,
            slot = 0;
        for (let j = 1; j < indices.length; j++) {
            const a = points[indices[j - 1]],
                b = points[indices[j]];
            const dx = b[0] - a[0],
                dy = b[1] - a[1];
            for (let i = indices[j - 1] + 1; i < indices[j]; i++) {
                const x = points[i][0] - a[0],
                    y = points[i][1] - a[1];
                const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
                const error = (x - t * dx) ** 2 + (y - t * dy) ** 2;
                if (error > best) {
                    best = error;
                    split = i;
                    slot = j;
                }
            }
        }
        if (!split) {
            break;
        }
        indices.splice(slot, 0, split);
    }
    return indices.map(i => points[i]);
}

function course(name: string, nodes: Element[], route: boolean): Course {
    const coords = nodes.map(node => {
        const point = [decimal(node.getAttribute('lon'), 180), decimal(node.getAttribute('lat'), 90)];
        const ele = children(node, 'ele')[0];
        if (ele) {
            point.push(decimal(ele.textContent, 100000));
        }
        return point;
    });
    let distance = 0,
        ascend = 0;
    const elevation = coords.every(c => c.length === 3);
    const scale = 111195,
        lonScale = scale * Math.cos(coords[0][1] * radians);
    let x = 0,
        y = 0,
        left = 0,
        right = 0,
        top = 0,
        bottom = 0;
    const xy = coords.map((point, i) => {
        if (i) {
            const prev = coords[i - 1];
            distance += metres(prev, point);
            if (elevation) {
                ascend += Math.max(0, point[2] - prev[2]);
            }
            x += (((point[0] - prev[0] + 540) % 360) - 180) * lonScale;
            y -= (point[1] - prev[1]) * scale;
            left = Math.min(x, left);
            right = Math.max(x, right);
            top = Math.min(y, top);
            bottom = Math.max(y, bottom);
        }
        return [x, y, i];
    });
    const zoom = Math.min(300 / (right - left || 1), 112 / (bottom - top || 1));
    const outline = xy
        .map(([x, y]) =>
            [160 + (x - (right + left) / 2) * zoom, 66 + (y - (top + bottom) / 2) * zoom]
                .map(v => v.toFixed(1))
                .join(','),
        )
        .join(' ');
    const params = new URLSearchParams();
    for (const [, , i] of stops(xy, route)) {
        const [lon, lat] = coords[i];
        params.append('point', lat.toFixed(6) + ',' + lon.toFixed(6));
    }
    params.set('profile', 'bike');
    return {
        name,
        outline,
        editURL: '/maps/?' + params,
        path: {
            distance,
            ascend: elevation ? ascend : NaN,
            points: { type: 'LineString', coordinates: coords },
            instructions: [],
        },
    };
}

export async function readGPX(file: File) {
    if (file.size > 16 * 1024 * 1024) {
        throw new Error('Choose a GPX file up to 16 MB.');
    }
    const xml = await file.text();
    if (/<!DOCTYPE/i.test(xml)) {
        throw new Error('GPX files with document type declarations are unsupported.');
    }
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const root = doc.documentElement;
    if (root.localName !== 'gpx' || doc.querySelector('parsererror')) {
        throw new Error('Choose a valid GPX file.');
    }
    const courses: Course[] = [];
    let count = 0;
    for (const part of Array.from(root.children)) {
        if (part.namespaceURI !== root.namespaceURI || !['trk', 'rte'].includes(part.localName)) {
            continue;
        }
        const route = part.localName === 'rte';
        const name =
            children(part, 'name')[0]?.textContent?.trim() || file.name.replace(/\.gpx$/i, '') || 'Cycling route';
        const segments = route ? [part] : children(part, 'trkseg');
        segments.forEach((segment, i) => {
            const nodes = children(segment, route ? 'rtept' : 'trkpt');
            count += nodes.length;
            if (count > 50000) {
                throw new Error('Choose a GPX file with at most 50,000 points.');
            }
            if (nodes.length < 2) {
                return;
            }
            const result = course(segments.length > 1 ? name + ' · Segment ' + (i + 1) : name, nodes, route);
            if (result.path.distance >= 10) {
                courses.push(result);
            }
        });
    }
    if (!courses.length) {
        throw new Error('Choose a GPX track or route with at least two points and 10 metres of travel.');
    }
    return courses;
}
