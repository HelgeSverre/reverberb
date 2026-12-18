(() => {
  const { sin, cos, sqrt, pow, PI } = Math;
  const controls = {
    size: [30, 32, 'Inflate the canopy and uncurl its lobes.'],
    decay: [92, 7, 'Extend the trailing filaments and their loose tips.', true],
    predelay: [6.3, 76, 'Open a dark gap after the seed impulse.', true],
    lowCut: [23, 86, 'Thin the low, green undergrowth.'],
    highCut: [25, 15, 'Open the inlet to admit more violet threads and bright sparks.'],
    damping: [87, 34, 'Soften the light and remove fine highlights toward the tips.'],
    diffusion: [53, 16, 'Comb thick bundles into a cloud of fine strands.', true],
    depth: [43, 52, 'Increase the excursion of the central wave.', true],
    rate: [53, 50, 'Tighten the wave and speed up its ripples.', true],
    width: [70, 38, 'Pull the upper and lower stereo plumes apart.'],
    freeze: [49, 80, 'Grow an icy skeleton through the plumes and suspend motion.', true],
    mix: [7, 95, 'Trade the sharp dry star for the glowing wet field.', true],
    gain: [23, 95, 'Change the exposure of the whole bloom.', true],
    morph: [82.4, 96, 'Interpolate the stored shapes along one continuous path.', true],
  };
  // Guide bundles. Each cubic has two control points, an endpoint and a color family.
  // Neighboring strands share a flow but wind around the guide at different depths.
  const palette = [
    [0.43, 0.035, 1],
    [0.025, 1, 0.64],
    [1, 0.13, 0.53],
    [1, 0.51, 0.33],
  ];
  const guides = [
    [-15, 470, 155, 446, 152, 304, 1],
    [56, 391, 232, 418, 253, 189, 0],
    [155, 373, 332, 425, 326, 158, 0],
    [300, 366, 417, 422, 430, 95, 1],
    [259, 411, 587, 445, 536, 44, 0],
    [266, 431, 619, 341, 656, 52, 0],
    [387, 174, 560, 391, 790, 34, 2],
    [336, 113, 719, 406, 920, 53, 1],
    [398, 90, 788, 361, 1048, 54, 3],
    [416, 52, 933, 361, 1170, 51, 2],
    [461, -53, 968, 442, 1380, 93, 0],
    [462, -70, 866, 418, 1435, 156, 3],
    [550, -5, 1013, 388, 1480, 207, 2],
    [620, -11, 1045, 502, 1497, 239, 1],
    [525, 75, 1082, 527, 1508, 291, 0],
    [559, 54, 1196, 574, 1526, 337, 3],
    [498, 186, 951, 665, 1515, 386, 1],
    [446, 230, 1107, 735, 1450, 433, 0],
    [466, 376, 911, 740, 1438, 510, 1],
    [701, 793, 771, 343, 1400, 493, 2],
    [536, 766, 920, 425, 1310, 480, 0],
    [545, 950, 807, 482, 1255, 491, 1],
    [459, 931, 965, 485, 1159, 564, 3],
    [434, 831, 912, 627, 1086, 613, 1],
    [403, 900, 794, 696, 966, 727, 2],
    [290, 926, 697, 756, 820, 793, 0],
    [340, 871, 491, 737, 698, 827, 1],
    [336, 856, 443, 633, 567, 788, 0],
  ];
  // Fixed stratified seeds prevent the texture from boiling during edits.
  let seed = 8459;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const noise = Float32Array.from({ length: 65536 }, rand);
  const field = particleSurface(document.getElementById('field'));
  const comb = document.getElementById('comb');
  function render(surface, p, time, phase) {
    const { dot, thread, thumbnail: mini } = surface;
    const density = p.diffusion * 0.01,
      decay = p.decay * 0.01,
      damping = p.damping * 0.01;
    const stretch = (p.size - 0.5) / 1.5,
      width = p.width / 122;
    const high = Math.log(p.highCut / 1000) / Math.log(20);
    const cut = Math.log(p.lowCut / 20) / Math.log(50);
    const wet = p.mix / 100,
      frost = p.freeze / 100,
      depth = p.depth / 100;
    const light = pow(10, p.gain / 42);
    const power = light * (0.085 + wet * 1.4),
      dry = light * (1.3 - wet);
    const gap = Math.sqrt(p.predelay / 250);
    const X = 83,
      Y = 777,
      rootX = X + gap * 220,
      rootY = Y - gap * 115;
    const reach =
      (0.32 + 0.85 * Math.min(0.78, decay) + 0.19 * Math.max(0, decay - 0.78)) *
      (0.94 + 0.1 * stretch) *
      (1 - 0.16 * gap);
    const scale = 0.59 + 0.83 * Math.min(stretch, 0.6) + 0.18 * Math.max(0, stretch - 0.6);
    const speed = 5 + 4.4 * Math.sqrt(p.rate);
    const layers = mini ? 4 : 13;
    const samples = mini ? 64 : 176;
    let j = 0;
    // The dry click and the time before the first reflection.
    for (let i = 0; i < 17; i++) {
      const a = i * 2.4 + time * 0.03,
        x = cos(a),
        y = sin(a);
      const length = 18 + noise[i] * 115 * (1 - wet);
      thread(X, Y, X + length * x, Y + length * y, 0.92, 0.84, 0.63, 1, dry * 0.28);
      dot(X + length * x, Y + length * y, 2, 1, 0.78, 0.97, dry);
    }
    for (let i = 0; i < 19; i++) {
      const t = (i / 19 + time * 0.15) % 1;
      dot(X + (rootX - X) * t, Y + (rootY - Y) * t + sin(5 * t + i) * 4, 1.05, 1, 0.67, 0.9, 0.74 * dry);
    }
    for (const r of [3, 8, 19, 55]) dot(X, Y, r, 1, 0.72, 1, (dry * 13) / r);
    // Spine shape, stereo divergence and LFO control the spatial trajectory.
    // Twist distributes each ribbon's strands into a volumetric elliptical cross-section.
    for (let f = 0; f < guides.length; f++) {
      const [ax, ay, bx, by, cx, cy, group] = guides[f];
      const upper = f < 18;
      const tint = palette[group];
      const silk = [2, 5, 8, 10, 11, 13, 16, 19, 23].includes(f);
      const body = upper ? 0.42 + 0.7 * high : 1.45 - 1.15 * cut;
      const spread = (0.11 + density * 1.02) * (upper ? 1 : 0.85);
      const amplitude = (12 + 67 * depth) * (1 - 0.42 * frost);
      const curl = (1 - stretch) * 2.35;
      for (let l = 0; l < layers; l++) {
        const id = (f * 97 + l * 29) & 65535;
        const s = l / (layers - 1),
          bias = s - 0.5,
          angle = s * 2.2 + f * 1.68;
        const u = 1 - (silk ? 0.055 : 0.14) * noise[id] + 0.12 * bias;
        const peak = l === 0 || l === layers - 1;
        const tailNoise = noise[id + 5] - 0.5;
        const weight = (peak ? 1.32 : 0.72) * body * (0.25 + noise[id + 44]) * power;
        const n = mini ? samples : Math.round(samples * (0.55 + cx * 0.00048 + noise[id + 23] * 0.22));
        const phaseOffset = phase + f * 0.38;
        const cycle = (time * 0.095 + 0.017 * f) % 1;
        let lastX, lastY;
        for (let i = 0; i <= n; i++) {
          const t = i / n,
            k = 1 - t,
            t2 = t * t,
            t3 = t * t2;
          const a = 3 * t * k * k,
            b = 3 * t2 * k;
          let x = a * (ax - X) + b * (bx - X) + t3 * (cx - X);
          let y = a * (ay - Y) + b * (by - Y) + t3 * (cy - Y);
          const arc = sin(t * PI * 0.86);
          const spin = t * (10 + curl * 2) + angle + time * 0.29;
          const spiral = sin(spin);
          const leeway = spread * (16 + 96 * t + 34 * arc) * (silk ? 0.52 : 1);
          x += leeway * (sin(spin * 0.82 + f) * 0.73 + 1.25 * bias) * arc;
          y += leeway * (spiral * 0.61 + 1.08 * bias) * arc;
          x += t3 * (bias * 155 + cos(angle + time * 0.13) * 62);
          y += t3 * tailNoise * 100;
          // A shorter room winds inward around the stem.
          const mid = -0.36 * x;
          y =
            mid +
            (y - mid) * (0.34 + 0.66 * Math.min(width, 1) + 0.38 * Math.max(width - 1, 0)) +
            curl * arc * sin(5 * t + f * 0.45) * 48;
          const ripple = sin(t * speed * 1.76 - phaseOffset);
          y += amplitude * arc * ripple;
          x += amplitude * 0.83 * arc * cos(phaseOffset - t * speed + f * 0.1 + time * 0.38);
          x = rootX + x * reach * u;
          y = rootY + y * scale * (0.56 + 0.5 * Math.min(0.79, decay));
          // Roll the outer lobes back in at the canvas edge.
          if (y < 80) y = 80 + Math.sqrt((y - 14) * (y - 14) + 1600) - 77.18;
          if (y > 805) y = 805 - Math.sqrt((y - 869) * (y - 869) + 1600) + 75.47;
          if (x > 1460) x = 1460 - Math.sqrt((x - 1550) * (x - 1550) + 2500) + 102.96;
          const scatter = t3 * t3 * (0.48 + density * 2.1);
          const random = noise[++j & 65535];
          const z = 0.5 + 0.5 * cos(spin);
          const sparkle = (random > 0.975 ? 2.9 : 1) * (0.35 + z * 0.85);
          const pulse = 1 + 1.45 * Math.max(0, 1 - Math.abs(t - cycle) * 9);
          const brightness =
            weight *
            (0.23 + t) *
            sparkle *
            pulse *
            Math.exp(-damping * (2.7 * t + t3)) *
            (0.65 + 0.53 * high);
          const warm = t3 * (0.4 + 0.5 * noise[id + 2]),
            cold = frost * t * 0.71;
          const violet = upper ? Math.max(0, 0.86 - 1.27 * t) : 0;
          const red = tint[0] * (1 - warm - violet) + warm + cold * 0.52 + violet * 0.48;
          const green = tint[1] * (1 - warm - violet) + warm * 0.44 + cold * 0.45;
          const blue =
            (tint[2] * (1 - warm - violet) + violet + warm * 0.43) * (1 - damping * t * 0.63) + cold;
          const radius =
            (0.74 + random * 0.73 + (peak ? 0.47 : 0) + z * 0.5) *
            (mini ? 3.35 : 1) *
            (1 + 0.24 * (light - 1));
          const dust = scatter * noise[(j + 113) & 65535] * (peak ? 0.04 : 1);
          dot(
            x + (random - 0.5) * dust * 26,
            y + (noise[(j + 8) & 65535] - 0.5) * dust * 26,
            radius,
            red,
            green,
            blue,
            brightness,
          );
          if (!mini && (peak || (silk && l % 3 === 0)) && i > 0 && t < 0.97) {
            thread(
              lastX,
              lastY,
              x,
              y,
              0.94,
              red,
              green,
              blue,
              brightness * (1 - scatter * 0.23) * (silk ? 0.52 : 0.33),
            );
          }
          if (!mini && random > 0.95) {
            dot(x, y, 6 + random * 2, red, green, blue, brightness * 0.16);
            dot(x, y, 1.7, 1, 0.92, 1, brightness * high * 1.7);
          }
          if (!mini && t > 0.52) {
            const q = noise[(j + 43) & 65535],
              r = noise[(j + 11) & 65535];
            dot(
              x + (q - 0.5) * scatter * 79,
              y + (r - 0.5) * scatter * 77,
              0.74 + r,
              red,
              green,
              blue,
              brightness * 0.62 * density,
            );
          }
          lastX = x;
          lastY = y;
        }
      }
    }
    // A single time trace carries the modulation independent of the cloud density.
    for (let i = 0; i < 310; i++) {
      const t = i / 310;
      const x = rootX + t * 1240 * reach;
      const y =
        rootY - t * 370 * scale + sin(t * (7 + p.rate * 7) - phase) * t * 125 * depth - 104 * sin(t * PI);
      dot(x, y, 1.85, 1, 0.6, 0.74, power * (0.52 + sin(i * 0.6 + time) * 0.28) * t * 3.5);
    }
    growIce(surface, rootX, rootY, reach, scale, frost, power, time);
    surface.render();
  }
  function growIce({ dot, thread, thumbnail }, x, y, reach, scale, frost, power, t) {
    if (frost === 0) return;
    function branch(x, y, length, angle, order, seed, amount) {
      if (amount <= 0 || length < 2) return;
      const size = length * Math.min(1, amount),
        dx = cos(angle) * size,
        dy = sin(angle) * size;
      const w = order * 0.055;
      const ax = x + dx * 0.54 - w * dy,
        ay = y + dy * 0.54 + w * dx;
      const bx = x + dx * 0.64 + w * dy,
        by = y + dy * 0.64 - w * dx;
      const r = thumbnail ? 2.6 : 1;
      thread(x, y, x + dx, y + dy, r * 1.55, 0.76, 0.87, 1, power);
      thread(x, y, ax, ay, r, 0.63, 0.46, 1, power * 0.84);
      thread(bx, by, x + dx, y + dy, r, 0.75, 0.81, 1, power * 0.98);
      thread(ax, ay, x + dx, y + dy, r, 0.65, 0.97, 1, power * 0.86);
      thread(x, y, bx, by, r, 0.6, 0.72, 1, power * 0.68);
      dot(x, y, 4 * r, 0.68, 0.71, 1, power * 0.68);
      if (order < 1) return;
      const split = 0.26 + noise[seed] * 0.53;
      branch(ax, ay, length * 0.61, angle - split, order - 1, seed + 70, amount - 0.36);
      branch(bx, by, length * 0.48, angle + split, order - 1, seed + 152, amount - 0.58);
    }
    for (let vein = 0; vein < 4; vein++) {
      const growth = Math.min(1, (frost - 0.21 * vein) * 2.52);
      if (growth <= 0) continue;
      let px = x + 213 * reach,
        py = y + 64 * scale;
      for (let i = 0; i < 14; i++) {
        const a = -0.3 - vein * 0.32 + 0.25 * sin(i * 1.7 + vein * 3 + t * 0.19);
        const len = (63 + noise[91 * i + vein] * 23) * reach;
        branch(px, py, len, a, thumbnail ? 0 : 2, 91 * i + vein, growth * 14 - i);
        px += len * cos(a);
        py += len * sin(a);
      }
    }
  }
  const previews = new WeakMap();
  runInstrument({
    name: 'Black Bloom',
    key: 'bloom',
    controls,
    field: ['decay', 'size'],
    hint: 'Pull the bloom · Decay ↔  Size ↕',
    gesture: 'Pull the field itself sideways for Decay and vertically for Size.',
    draw(p, time, phase) {
      comb.style.transform =
        'translate(' +
        (p.diffusion - 84) * 0.18 +
        '%, ' +
        (84 - p.diffusion) * 0.45 +
        '%) rotate(' +
        (p.diffusion - 84) * 0.34 +
        'deg)';
      render(field, p, time, phase);
    },
    preview(canvas, p) {
      if (!previews.has(canvas)) previews.set(canvas, particleSurface(canvas, true));
      render(previews.get(canvas), p, 0, 0);
    },
  });
})();
