// Optional art tool. Run with Node and Playwright's Chromium when the prototype's
// printed layers change. The plug-in only needs the checked-in PNGs.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

function exportLayers() {
  const files = {};
  function save(name, canvas, x = 0, y = 0, w = canvas.width, h = canvas.height) {
    const crop = document.createElement('canvas');
    crop.width = w;
    crop.height = h;
    crop.getContext('2d').drawImage(canvas, -x, -y);
    files[name] = crop.toDataURL().split(',')[1];
  }
  save('ground', ground);
  save('speed', speedLines);
  save('grain', grain);
  for (const [name, mask, ...bounds] of [
    ['title', masthead, 0, 0, 682, 224],
    ['gong', gong, 0, 130, 328, 710],
    ['arm', arm, 203, 594, 220, 263],
    ['shrimp', shrimp, 0, 660, 391, 281],
    ['smoke', smoke, 333, 786, 670, 155],
  ]) {
    ctx.clearRect(0, 0, W, H);
    cel(mask);
    save(name, canvas, ...bounds);
  }
  for (let i = 0; i < 3; i++) {
    const card = document.createElement('canvas');
    card.width = 240;
    card.height = 180;
    preview(card, null, i);
    save('pose' + (i + 1), card);
  }

  // A centered, unclipped patch of dots which can spread past the panel edges.
  dots(100);
  save('tone', screen, 100, 0, 1380, 941);

  // Separate white masks let the renderer move the red plate independently
  // of the black one and tint each impression of the same letter.
  for (const [name, glyph, w, h] of [
    ['k', K, 320, 490], ['a', A, 320, 490], ['dash', dash, 190, 190],
    ['d', D, 320, 620], ['o', oval, 280, 700], ['echo', echo, 230, 440],
    ['m', M, 230, 250], ['bang', bang, 140, 320],
  ]) {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.lineJoin = 'round';
    shape(ctx, glyph.body, '#fff', '#fff', 29);
    shape(ctx, glyph.edge, '#fff', '#fff', 6);
    save(name + '-plate', canvas, 0, 0, w, h);
    ctx.clearRect(-w / 2, -h / 2, w, h);
    shape(ctx, glyph.body, '#fff', '#fff', 2);
    shape(ctx, glyph.edge, '#fff');
    ctx.globalCompositeOperation = 'destination-out';
    shape(ctx, glyph.flecks, '#fff');
    ctx.restore();
    save(name, canvas, 0, 0, w, h);
  }
  window.layers = files;
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
  try {
    const page = await browser.newPage();
    await page.route('http://art.test/**', route => {
      const file = path.join(__dirname, '..', new URL(route.request().url()).pathname);
      if (file !== path.join(__dirname, 'kaboom.js')) return route.fulfill({ path: file });
      // Run in the prototype's closure instead of mounting the web controls.
      const body = fs.readFileSync(file, 'utf8')
        .replace('alpha: false', 'alpha: true')
        .replace('c.fillRect(0, 0, 240, 180);', '')
        .replace('c.translate(1549, 276)', 'c.translate(790, 470)')
        .replace('function start() {', () => 'function start() { (' + exportLayers + ')(); return;');
      return route.fulfill({ contentType: 'text/javascript', body });
    });
    await page.goto('http://art.test/kaboom/index.html');
    await page.waitForFunction(() => window.layers);
    const dest = path.resolve(__dirname, '../../assets/ui');
    fs.mkdirSync(dest, { recursive: true });
    const files = await page.evaluate(() => window.layers);
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(dest, name + '.png'), Buffer.from(data, 'base64'));
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
