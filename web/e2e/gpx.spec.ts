import { test, expect } from '@playwright/test';

test('GPX preview, original line transfer and editable loop', async ({ page }) => {
    const live = !!process.env.PLANNER_URL;
    if (!live) {
        await page.route('**/maps/', route =>
            route.fulfill({
                contentType: 'text/html; charset=utf-8',
                body: '<div><div data-search-box></div></div><script defer src="/ridewing.js"></script>',
            }),
        );
    }
    const uploads: unknown[] = [];
    await page.route('**/api/routes', route => {
        uploads.push(route.request().postDataJSON());
        return route.fulfill({
            status: 201,
            json: {
                url: 'https://planner.example.com/r/' + 'B'.repeat(43),
                expiresAt: new Date(Date.now() + 900000).toISOString(),
            },
        });
    });
    await page.goto('/maps/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Import GPX' }).click({ timeout: 6000 });
    const input = page.getByLabel('GPX file');
    const load = (data: string) =>
        input.setInputFiles({ name: 'ride.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(data) });
    await load('<gpx>bad');
    await expect(page.getByRole('alert')).toContainText('valid GPX');
    await load('<gpx><trk><trkseg><trkpt lat="91" lon="0"/><trkpt lat="0" lon="0"/></trkseg></trk></gpx>');
    await expect(page.getByRole('alert')).toContainText('coordinates');
    const coords = [
        [35.2137, 31.7801, 800],
        [35.221743, 31.778971, 815],
        [35.224, 31.7773, 820],
        [35.2137, 31.7801, 800],
    ];
    const points = coords
        .map(([x, y, z]) => '<trkpt lon="' + x + '" lat="' + y + '"><ele>' + z + '</ele></trkpt>')
        .join('');
    await load(
        '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Loop</name><trkseg>' +
            points +
            '</trkseg><trkseg>' +
            points +
            '</trkseg></trk><rte><rtept lat="31" lon="35"/><rtept lat="32" lon="35"/></rte></gpx>',
    );
    const choice = page.getByRole('combobox');
    await choice.selectOption('2');
    await expect(page.getByText(/No full elevation/)).toBeVisible();
    await choice.selectOption('1');
    await expect(page.getByRole('img', { name: 'GPX outline' })).toBeVisible();
    expect(uploads).toHaveLength(0);
    await page.getByRole('button', { name: 'Send to RideWing' }).click();
    await expect(page.getByLabel('Route name')).toHaveValue('Loop · Segment 2');
    await page.getByRole('button', { name: 'Create QR code' }).click();
    await expect(page.getByLabel('Route link')).toBeVisible();
    expect(uploads).toEqual([
        {
            name: 'Loop · Segment 2',
            version: 1,
            paths: [{ points: { type: 'LineString', coordinates: coords }, instructions: [] }],
        },
    ]);
    await page.getByRole('button', { name: 'Done' }).click();
    const link = page.getByRole('link', { name: /Edit in planner/ });
    const params = new URL((await link.getAttribute('href'))!, page.url()).searchParams;
    expect(params.get('profile')).toBe('bike');
    expect(params.getAll('point')).toEqual(coords.map(([x, y]) => y.toFixed(6) + ',' + x.toFixed(6)));
    if (live) {
        const popup = page.waitForEvent('popup');
        await link.click();
        const editor = await popup;
        await expect(editor.getByRole('button', { name: 'Send to RideWing' })).toBeVisible({ timeout: 12000 });
    }
});

test('dense tracks keep endpoints with at most 24 edit stops', async ({ page }) => {
    await page.route('**/maps/', route =>
        route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: '<div><div data-search-box></div></div><script defer src="/ridewing.js"></script>',
        }),
    );
    await page.goto('/maps/');
    await page.getByText('Import GPX', { exact: true }).first().click();
    const data = Array.from(
        { length: 200 },
        (_, i) => '<trkpt lat="' + (31 + i / 1000) + '" lon="' + (35 + (i % 2) / 1000) + '"/>',
    ).join('');
    await page.getByLabel('GPX file').setInputFiles({
        name: 'big.gpx',
        mimeType: 'application/gpx+xml',
        buffer: Buffer.from('<gpx><trk><trkseg>' + data + '</trkseg></trk></gpx>'),
    });
    const link = await page.getByRole('link', { name: /Edit in planner/ }).getAttribute('href');
    const points = new URL(link!, page.url()).searchParams.getAll('point');
    expect(points).toHaveLength(24);
    expect(points[0]).toBe('31.000000,35.000000');
    expect(points.at(-1)).toBe('31.199000,35.001000');
});
