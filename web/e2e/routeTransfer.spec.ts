import { expect, test } from '@playwright/test'

const bbox = [35.2137, 31.7773, 35.224, 31.7801]
const snappedWaypoints = {
    type: 'LineString',
    coordinates: [
        [35.2137, 31.7801, 800],
        [35.224, 31.7773, 820],
    ],
}
const firstPath = {
    bbox,
    points: snappedWaypoints,
    snapped_waypoints: snappedWaypoints,
    points_order: [0, 1],
    points_encoded: false,
    distance: 1200,
    time: 230000,
    ascend: 20,
    descend: 0,
    instructions: [{ sign: 4, interval: [1, 1], text: 'Arrive at destination', time: 0, distance: 0 }],
    details: {},
}
const secondPath = {
    ...firstPath,
    description: 'Garden lane',
    distance: 1900,
    time: 450000,
    points: {
        type: 'LineString',
        coordinates: [
            [35.2137, 31.7801, 800],
            [35.221743, 31.778971, 815],
            [35.224, 31.7773, 820],
        ],
    },
    instructions: [
        { sign: 2, interval: [1, 2], text: 'Turn right onto Garden lane', time: 90000, distance: 600 },
        { sign: 4, interval: [2, 2], text: 'Arrive at destination', time: 0, distance: 0 },
    ],
}

test('sends the selected path and shows its temporary QR link', async ({ page, context }) => {
    const errors: Error[] = []
    page.on('pageerror', error => errors.push(error))
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, request => request.abort())
    await page.route('**/info?*', request =>
        request.fulfill({
            json: { bbox, profiles: [{ name: 'bike' }], version: '11.1', elevation: true, encoded_values: {} },
        }),
    )
    await page.route('**/route?*', request =>
        request.fulfill({
            json: {
                info: { copyright: [], took: 1, road_data_timestamp: '' },
                paths: [firstPath, secondPath],
            },
        }),
    )
    const url = 'https://planner.example.com/r/' + 'A'.repeat(43)
    let attempt = 0
    await page.route('**/api/routes', async request => {
        if (attempt++ === 0) {
            await request.fulfill({ status: 429 })
            return
        }
        expect(request.request().postDataJSON()).toEqual({
            version: 1,
            name: 'Garden ride',
            paths: [{ points: secondPath.points, instructions: secondPath.instructions }],
        })
        await request.fulfill({ status: 201, json: { url, expiresAt: new Date(Date.now() + 900000).toISOString() } })
    })

    await page.goto('/?point=31.7801,35.2137&point=31.7773,35.224&profile=bike')
    await page.getByText('Via Garden lane').click()
    const send = page.getByRole('button', { name: 'Send to RideWing' })
    await send.click()
    const dialog = page.getByRole('dialog', { name: 'Send to RideWing' })
    await dialog.getByLabel('Route name').fill(' Garden ride ')
    await dialog.getByRole('button', { name: 'Create QR code' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Too many transfers. Wait a moment and try again.')
    await dialog.getByRole('button', { name: 'Create QR code' }).click()
    const qr = dialog.getByRole('img', { name: 'Scan this QR code to import your route' })
    await expect(qr).toBeVisible()
    expect(await qr.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await expect(dialog.getByLabel('Route link')).toHaveValue(url)
    await dialog.getByRole('button', { name: 'Copy link' }).click()
    await expect(dialog.getByRole('status')).toHaveText('Link copied.')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(send).toBeFocused()

    for (const name of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) {
        const module = await page.request.get('/' + name)
        expect(module.ok()).toBe(true)
        expect(module.headers()['content-type']).toContain('javascript')
    }
    expect(errors).toEqual([])
})
