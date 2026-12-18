(async function () {
  const controls = {
    size: [55, 82, 'Resize the original crash and every recursive copy.', true],
    decay: [84, 42, 'Keep more windows alive before they reach the trash.', true],
    predelay: [61, 12, 'Move the first echo away from the original crash.', true],
    diffusion: [89, 19, 'Disintegrate the last windows into scattered pixels.'],
    damping: [73, 26, 'Darken the glass of each successive copy.'],
    depth: [61, 46, 'Throw the stack farther out of line.'],
    rate: [70, 38, 'Increase the frequency of the traveling ripple.'],
    width: [7, 57, 'Move the speakers apart and split the copies into stereo trails.'],
    gain: [93, 57, 'Make the speakers project farther and energize the ghost.'],
    lowCut: [29, 74, 'Drain the heavy reflected pixels from the floor.'],
    highCut: [9, 31, 'Restore the high-frequency glints around the original.'],
    freeze: [11, 94, 'Encapsulate the ghost in ice and arrest the cascade.', true],
    mix: [30, 45, 'Fade between the dry ghost and its army of copies.'],
    morph: [80, 95, 'Blend the three saved crashes.', true],
  };
  const load = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  };
  const [ghost, icons] = await Promise.all([load('phantom.png'), load('icons.png')]);
  const canvas = document.getElementById('desktop');
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');
  const { sin, cos, round, pow, sqrt, PI } = Math;
  const rect = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(round(x), round(y), round(w), round(h));
  };
  const text = (s, x, y, size, color) => {
    ctx.font = 'bold ' + round(size) + 'px "Courier New",monospace';
    ctx.fillStyle = color;
    ctx.fillText(s, round(x), round(y));
  };
  function polygon(c, ...points) {
    ctx.fillStyle = c;
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(round(points[i]), round(points[i + 1]));
    ctx.closePath();
    ctx.fill();
  }
  function icon(n, x, y, w, h = w) {
    // Separate cutouts on an evenly spaced 3 x 2 sheet.
    const [sx, sy, sw, sh] = [
      [56, 545, 458, 430],
      [560, 542, 410, 435],
      [1070, 540, 355, 430],
    ][n];
    ctx.drawImage(icons, sx, sy, sw, sh, round(x - w / 2), round(y - h / 2), round(w), round(h));
  }
  function preview(el, p, i) {
    const c = el.getContext('2d');
    c.clearRect(0, 0, 240, 180);
    c.imageSmoothingEnabled = false;
    c.drawImage(icons, 92 + i * 480, 77, 394, 395, 4, 3, 232, 174);
  }
  function bevel(x, y, w, h, b) {
    rect(x + b, y + b, w, h, '#100018');
    rect(x, y, w, h, '#474352');
    rect(x, y, w - b, h - b, '#fff');
    rect(x + b, y + b, w - b * 2, h - b * 2, '#c8c9d0');
  }
  function windowFrame(x, y, w, h, level, frost, main = false) {
    const s = w / 620,
      b = Math.max(1, Math.round(6 * s));
    bevel(x, y, w, h, b);
    rect(x + b * 2, y + b * 2, w - 4 * b, h * 0.136, level > 0.5 ? '#231170' : '#0907d2');
    if (main) {
      rect(x + b * 2 + 7, y + b * 2 + 5, w - 4 * b - 14, h * 0.127, '#1115df');
      text('Reverberb.exe', x + w * 0.116, y + h * 0.131, w * 0.079, 'white');
      polygon(
        'white',
        x + w * 0.038,
        y + h * 0.07,
        x + w * 0.062,
        y + h * 0.07,
        x + w * 0.09,
        y + h * 0.043,
        x + w * 0.09,
        y + h * 0.133,
        x + w * 0.062,
        y + h * 0.104,
        x + w * 0.038,
        y + h * 0.104,
      );
      const wx = x + w * 0.08,
        wy = y + h * 0.215;
      polygon('black', wx, wy - 4, wx - 39 * s, wy + 58 * s, wx + 39 * s, wy + 58 * s);
      polygon('#ffec12', wx, wy + 6 * s, wx - 31 * s, wy + 53 * s, wx + 31 * s, wy + 53 * s);
      text('!', wx - 12 * s, wy + 49 * s, 43 * s, 'black');
      text('THIS SOUND', x + w * 0.18, y + h * 0.297, w * 0.081, 'black');
      text('WILL NOT QUIT.', x + w * 0.18, y + h * 0.39, w * 0.081, 'black');
    } else {
      const side = Math.max(3, round(0.119 * h));
      bevel(x + w - side - b * 3, y + 3 * b, side, side, Math.max(1, b * 0.4));
      if (w > 80) text('×', x + w - side - 3 * b, y + side + 2 * b, side * 1.2, 'black');
      rect(x + w * 0.06, y + h * 0.07, w * 0.41, Math.max(1, 3 * s), '#94f6ff');
      ctx.drawImage(ghost, x + w * 0.1, y + h * 0.19, w * 0.8, h * 0.75);
      rect(x, y, w, h, 'rgba(15,2,46,' + level + ')');
    }
    if (frost > 0.01) {
      const n = round(11 * frost);
      for (let i = 0; i < n; i++) {
        const z = x + (w * (i + 0.4)) / 11,
          length = h * (0.05 + 0.2 * (sin(i * 13) * 0.5 + 0.5)) * frost;
        polygon('#9cfcff', z - w * 0.052, y + h - b, z + w * 0.05, y + h - b, z, y + h + length);
        polygon('#efffff', z - w * 0.048, y + h - b, z - w * 0.014, y + h - b, z, y + h + length);
      }
    }
  }
  const reboot = document.getElementById('reboot');
  let born = -9,
    now = 0;
  reboot.onclick = () => {
    born = born === now ? -9 : now;
    document.getElementById('stage').dispatchEvent(new Event('redraw'));
  };
  // Arc length and perspective are recomputed from the current patch every frame.
  function draw(p, t, phase) {
    ctx.clearRect(0, 0, 1600, 900);
    ctx.imageSmoothingEnabled = false;
    if (t < now) born = -9;
    now = t;
    const ice = p.freeze * 0.01,
      wet = p.mix * 0.01,
      damp = p.damping * 0.01;
    const strength = pow(10, p.gain / 40),
      high = sqrt(p.highCut / 20000);
    const low = 1 - Math.log(p.lowCut / 20) / Math.log(50);
    const wobble = p.depth * 0.01,
      diff = p.diffusion * 0.01,
      stereo = p.width * 0.01;
    const size = p.size,
      delay = sqrt(p.predelay / 250),
      tail = p.decay * 0.01;
    const w = 368 + size * 181,
      h = 310 + size * 150;
    const x = 460 - w * 0.5,
      y = 330 - h * 0.51;
    const startX = x + w * 0.54,
      startY = y + h * 0.65;
    const life = Math.min(1, Math.max(0, (t - born) * 0.76));
    const split = 42 * (stereo - 1);
    const total = 3 + tail * 17,
      shift = (t * 1.2) % 1;
    const flow = 1 + sin(phase) * wobble * 0.2;
    // Body of the reflection. The low cut erases its deepest blocks first.
    for (let i = 0; i < 92; i++) {
      const u = (i * 0.618 + t * 0.14) % 1;
      ctx.globalAlpha = (1 - u) * (0.1 + 0.77 * low) * wet;
      const xx = 461 + sin(i * 830) * w * (0.41 + u * 0.3);
      rect(xx, y + h + u * 210, 6 + low * (cos(i) * 28 + 31), 4 + u * 11, i % 2 ? '#fc2fff' : '#37f8ff');
    }
    ctx.globalAlpha = 1;
    // The dry window is always legible. Wet copies have their own vanishing point.
    for (let i = 25; i >= 0; i--) {
      const age = i + shift,
        u = age / total;
      if (u > 1 || u > life) continue;
      const projection = 1 - pow(1 - u, 1.12);
      const scale = 0.49 * Math.exp(-2.6 * u) + 0.012,
        ww = w * scale,
        hh = h * scale;
      const wiggle = sin(phase - u * (7 + sqrt(p.rate) * 6));
      const xx =
        startX +
        (1 - projection) * (0.39 * w + delay * 267) +
        projection * (854 + split) +
        cos(phase - u * 9) * wobble * 64 * projection;
      const yy =
        (startY - delay * 56) * (1 - projection) +
        projection * 103 +
        wiggle * wobble * 77 * sin(PI * u) +
        12 * sin(PI * projection);
      const fade = Math.min(1, age * 2, (1 - u) * 10, (life - u) * 10);
      ctx.globalAlpha = Math.min(1, (0.08 + wet * 1.22) * fade * (1 - 0.48 * u * damp));
      if (stereo > 0) {
        rect(xx - ww * 0.5 - u * 38 * stereo, yy - hh * 0.41, ww * 0.94, hh * 0.94, 'rgba(26,228,254,.45)');
        rect(xx - ww * 0.5 + u * 32 * stereo, yy - hh * 0.57, ww * 0.95, hh * 0.95, 'rgba(253,9,183,.5)');
      }
      windowFrame(xx - ww / 2, yy - hh / 2, ww, hh, damp * sqrt(u) * 0.96, ice);
    }
    // Bit fragments follow ballistic arcs from the last echo into the bin.
    ctx.globalAlpha = 1;
    const colors = ['#4dffe6', '#ff62ff', '#fbf3ff', '#040342', '#68aaff', '#ffbd31'];
    for (let i = 0; i < 280; i++) {
      const u = (i * 0.637 + t * 0.81) % 1,
        spread = diff * (25 + u * 148);
      const xx = 1318 + split + 102 * sin(PI * u) - split * u + sin(i * 52.7) * spread;
      const yy = 98 + u * u * 240 + cos(i * 36.1) * spread * 0.38;
      const d = 3 + 8 * high * (sin(i) * 0.45 + 0.5);
      ctx.globalAlpha = Math.min(1, (0.06 + wet * 1.5) * life * tail * (0.1 + diff * 1.7));
      rect(xx, yy, d, d, colors[i % colors.length]);
    }
    ctx.globalAlpha = 1;
    icon(1, 1347, 375, 155 + 51 * tail, 174 + 26 * tail);
    // Direct signal and echoes share a source but have independent intensities.
    const sx = 164 - 60 * stereo,
      sy = 440 + stereo * 5;
    for (const side of [-1, 1]) {
      const xx = side === -1 ? sx : 1600 - sx;
      icon(2, xx, sy, 103, 149);
      for (let i = 0; i < 3; i++) {
        const len = (0.32 + 0.62 * strength) * flow * (43 - 6 * (i % 2));
        const from = xx - side * 54,
          to = from - side * len;
        const ty = sy + (i - 1) * 27;
        polygon('#ffef14', from, ty, to, ty + (i - 1) * 10 - 8, to, ty + (i - 1) * 10 + 8);
      }
    }
    windowFrame(x, y, w, h, 0, ice, true);
    reboot.style.left = (x + w - 18 - w * 0.083) / 16 + '%';
    reboot.style.top = (y + 14) / 9 + '%';
    reboot.style.width = (w * 0.087) / 16 + 'cqw';
    reboot.style.fontSize = (w * 0.083) / 16 + 'cqw';
    // Fresh pixel transients. High cut shortens and thins the bursts.
    for (let i = 0; i < 90; i++) {
      const u = (i * 0.791 + t * 0.53) % 1,
        a = i * 2.391;
      const radius = w * (0.4 + high * 0.43 * u);
      ctx.globalAlpha = (1 - u) * high;
      const xx = 460 + cos(a) * radius,
        yy = y + h * 0.74 + sin(a) * radius * 0.58;
      rect(xx, yy, 5 + u * 5, 5 + u * 5, colors[i % 6]);
    }
    ctx.globalAlpha = Math.min(1, 0.62 + (1 - wet) * 0.65 + strength * 0.16);
    const gw = w * 1.12,
      gh = gw * 0.75;
    ctx.drawImage(ghost, 460 - gw / 2, y + h * 0.375, gw, gh);
    ctx.globalAlpha = 1;
    // Ice grows radially rather than switching on at a threshold.
    const side = 127 + 240 * sqrt(ice);
    icon(0, 176, 823 - side * 0.39, side, side * 0.91);
    for (let i = 0; i < 65 * ice; i++) {
      const u = (i * 0.531 + t * 0.31) % 1;
      const d = 3 + (i % 6);
      rect(176 + sin(i * 7.3) * side * 0.51, 745 - u * side * 0.83, d, d, '#b3fbff');
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(x + w, y + h);
    ctx.lineTo(x + w + 72, y + h);
    ctx.lineTo(x + w + 72, y + h + 79);
    ctx.stroke();
    ctx.setLineDash([]);
    // Pixel resize cursor at the live corner of the window.
    ctx.save();
    ctx.translate(x + w, y + h);
    ctx.rotate(-PI / 4);
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'black';
    polygon('white', 0, -42, 20, -20, 7, -20, 7, 20, 20, 20, 0, 42, -20, 20, -7, 20, -7, -20, -20, -20);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  runInstrument({
    key: 'fatal-reflection',
    name: 'Fatal Reflection',
    controls,
    preview,
    draw,
    corner: 'size',
    gesture:
      'Drag the corner down and right to grow the window. Click × to dismiss the echoes and watch them return.',
  });
})();
