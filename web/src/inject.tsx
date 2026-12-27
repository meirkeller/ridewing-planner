import ImportGPX from './ridewing/ImportGPX';
import { createRoot, type Root } from 'react-dom/client';
import SendToRideWing from './ridewing/SendToRideWing';
import type { Path } from './ridewing/routeTransfer';

// Maps ba8d256 renders a single result on short screens and an array on desktop.
// Read the committed list props, never a guessed index or the last network response.
function selection() {
    const summaries = document.querySelectorAll('[class~="src-sidebar-RoutingResult-module__selectedResultSummary"]');
    if (summaries.length !== 1) {
        return;
    }
    const area = summaries[0].parentElement;
    const list = area?.parentElement?.parentElement;
    if (!area || list?.tagName !== 'UL') {
        return;
    }
    const key = Object.keys(list).find(k => k.startsWith('__reactProps$'));
    if (!key) {
        return;
    }
    type Result = { props?: { isSelected?: boolean; path?: Path; allPaths?: Path[] } };
    const children = (list as unknown as Record<string, { children?: Result | Result[] }>)[key]?.children;
    const results = Array.isArray(children) ? children : [children];
    const selected = results.filter(result => result?.props?.isSelected === true);
    if (selected.length !== 1 || list.children[results.indexOf(selected[0])] !== area.parentElement) {
        return;
    }
    const props = selected[0]?.props;
    const path = props?.path;
    if (
        !path ||
        !Array.isArray(props?.allPaths) ||
        !props.allPaths.includes(path) ||
        path.points?.type !== 'LineString' ||
        !Array.isArray(path.points.coordinates) ||
        path.points.coordinates.length < 2 ||
        !Number.isFinite(path.distance) ||
        !Number.isFinite(path.ascend) ||
        !Array.isArray(path.instructions)
    ) {
        return;
    }
    return { area, path };
}

let mounted: { host: HTMLElement; root: Root; path: Path } | undefined;
let importer: { host: HTMLElement; root: Root } | undefined;
function refresh() {
    const search = document.querySelector('[data-search-box]')?.parentElement;
    if (importer && (!search || importer.host.parentElement !== search)) {
        importer.root.unmount();
        importer.host.remove();
        importer = undefined;
    }
    if (search && !importer) {
        const host = document.createElement('div');
        search.append(host);
        const root = createRoot(host);
        importer = { host, root };
        root.render(<ImportGPX />);
    }
    const current = selection();
    if (mounted) {
        if (current?.path === mounted.path && current.area.nextElementSibling === mounted.host) {
            return;
        }
        mounted.root.unmount();
        mounted.host.remove();
        mounted = undefined;
    }
    if (!current) {
        return;
    }
    const host = document.createElement('div');
    current.area.after(host);
    const root = createRoot(host);
    mounted = { host, root, path: current.path };
    root.render(<SendToRideWing path={current.path} />);
}
new MutationObserver(refresh).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
});
refresh();
