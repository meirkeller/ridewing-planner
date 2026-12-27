export function renderLandingPage(url: string) {
    return `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>RideWing · Import route</title>
    <style>
        body { font: 18px system-ui; color: #132622; background: #eff5f2; margin: 12vh auto; padding: 1rem; max-width: 26rem }
        a { display: inline-block; background: #006b50; color: white; padding: 1rem; border-radius: 1rem; text-decoration: none }
    </style>
</head>
<body>
    <main>
        <h1>Import your route</h1>
        <p>Review this route on your iPhone before saving it.</p>
        <a href="ridewing://import?url=${encodeURIComponent(url)}">Open in RideWing</a>
        <p>Or copy this page’s address into the RideWing route scanner.</p>
    </main>
</body>
</html>`;
}
