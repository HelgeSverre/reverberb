(() => {
  'use strict';

  const controls = {
    decay: [75, 47, 'Pull either side of the O out to lengthen the echo trail.', true],
    damping: [82, 28, 'Fade the last letters from acid yellow to newsprint.', false],
    predelay: [34, 26, 'Open the gap between KA and the first D.', true],
    lowCut: [7, 50, 'Raise the cutoff to strip away the heavy waves on the gong.', false],
    diffusion: [85, 14, 'Scatter the screentone dots around the echoes.', true],
    depth: [49, 42, 'Bend the elastic type and push it farther off its baseline.', false],
    rate: [34, 80, 'Speed up the uppercuts and add more impact shards.', false],
    width: [42, 67, 'Pull the red and black ink plates apart.', false],
    highCut: [38, 10, 'Lower the cutoff to blunt the punch and extinguish the lightning.', false],
    freeze: [92, 48, 'Grow ice over the punctuation and stop the action.', true],
    size: [70, 10, 'Pull the top or bottom of the O out to make the room bigger.', true],
    mix: [28, 48, 'Flood the dry ink outlines with yellow.', false],
    gain: [19, 71, 'Inflate the glove and the blast at contact.', false],
    morph: [76, 95, 'Blend the three poses of the punching arm.', true],
  };

  const canvas = document.querySelector('#comic');
  const ctx = canvas.getContext('2d', { alpha: false });
  const W = canvas.width,
    H = canvas.height;
  const ink = '#120f0d',
    paper = '#fffaf0',
    yellow = '#ffea00',
    red = '#ff2112',
    cyan = '#00f7fc';
  const { sin, cos, PI } = Math;
  const tau = PI * 2;
  const rand = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function layer(paint) {
    const sheet = document.createElement('canvas');
    sheet.width = W;
    sheet.height = H;
    paint?.(sheet.getContext('2d'));
    return sheet;
  }

  function shape(c, path, fill, stroke, width = 1) {
    const p = typeof path === 'string' ? new Path2D(path) : path;
    if (fill) {
      c.fillStyle = fill;
      c.fill(p, 'evenodd');
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.stroke(p);
    }
    return p;
  }

  function polygon(c, points, fill, stroke, width) {
    const path = new Path2D();
    for (let i = 0; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
    path.closePath();
    return shape(c, path, fill, stroke, width);
  }

  function dot(c, x, y, r, fill, stroke, w) {
    const p = new Path2D();
    p.arc(x, y, r, 0, tau);
    shape(c, p, fill, stroke, w);
  }

  // A tapered brush with a split end, starting at the tip.
  function streak(c, x, y, angle, len, w, color) {
    const a = cos(angle),
      b = sin(angle);
    const dx = a * len,
      dy = b * len,
      u = -b * w,
      v = a * w;
    polygon(c, [x, y, x + dx - u, y + dy - v, x + dx * 0.61, y + dy * 0.61, x + dx + u, y + dy + v], color);
  }

  function burst(radius, treble) {
    const r = rand(645);
    const pts = [];
    const rays = 33;
    for (let i = 0; i < rays; i++) {
      const a = (tau * i) / rays;
      for (const [angle, scale] of [
        [a, 0.54 + r() * 0.12 - treble * 0.12],
        [a + (0.45 * tau) / rays, 0.59 + treble * (0.22 + r() * 0.65)],
      ]) {
        pts.push(radius * scale * cos(angle), radius * scale * sin(angle));
      }
    }
    polygon(ctx, pts, paper, ink, 6);
  }

  function screentone(c, x, y, rx, ry, step, color) {
    c.save();
    c.translate(x, y);
    c.rotate(-0.32);
    const r = rand(101);
    for (let j = -ry; j < ry; j += step) {
      for (let i = -rx; i < rx; i += step) {
        const dist = 1 - (i / rx) ** 2 - (j / ry) ** 2;
        if (dist > 0)
          dot(c, i + r() * 2, j + r() * 2, step * (0.14 + 0.48 * dist) * (0.78 + r() * 0.4), color);
      }
    }
    c.restore();
  }

  const ground = layer((c) => {
    c.fillStyle = paper;
    c.fillRect(0, 0, W, H);
    shape(c, 'M0 870L1672 340V941H0Z', yellow);
    shape(c, 'M0 949L1672 429V941Z', red);
    shape(c, 'M0 940L1520 527L1730 550L1380 941Z', ink);
    shape(c, 'M0 0H1672L0 450Z', yellow);
    shape(c, 'M120 0H1599L1180 138L1240 91L790 231L885 166L387 264Z', red);
    screentone(c, 1216, 908, 654, 225, 12, ink);
    screentone(c, 925, 800, 441, 111, 10, yellow);
    screentone(c, 1518, 604, 537, 104, 13, ink);
    screentone(c, 1531, 675, 402, 66, 13, red);
    screentone(c, 1670, 33, 490, 68, 11, ink);
    screentone(c, 664, 41, 412, 77, 9, ink);
    const r = rand(143);
    for (let i = 0; i < 13; i++) {
      const x = i * 75 + r() * 45;
      const y = 900 + r() * 81;
      dot(c, x, y, 80, paper, ink, 5);
      screentone(c, x + 19, y + 20, 48, 23, 5, ink);
    }
  });

  const speedLines = layer((c) => {
    const r = rand(42);
    // Bands of speed lines cross the edges of the page.
    for (let i = 0; i < 1100; i++) {
      const top = r() < 0.54;
      const x = 395 + r() * 1430;
      const y = top ? 514 - x * 0.33 - r() * 332 : 1080 - x * 0.34 + r() * 219;
      const angle = top ? -0.98 + x * 0.00042 + r() * 0.13 : -0.47 + r() * 0.23;
      const color = [red, ink, ink, ink, '#ff7921', yellow, paper][i % 7];
      streak(c, x, y, angle, 20 + r() ** 2 * 560, 0.5 + r() ** 5 * 27, color);
    }
    for (let i = 0; i < 550; i++) {
      const a = -0.89 + r() * 0.77,
        d = 140 + r() * 780;
      streak(
        c,
        271 + cos(a) * d,
        678 + sin(a) * d,
        a,
        9 + r() ** 3 * 280,
        0.3 + r() ** 4 * 5,
        i % 4 ? ink : red,
      );
    }
  });

  // Fixed paper grain avoids sparkling as the type moves.
  const grain = layer((c) => {
    const r = rand(143);
    for (let i = 0; i < 73000; i++) {
      const size = 0.4 + r() ** 9 * 2.5;
      const x = r() * W,
        y = r() * H;
      c.fillStyle = i % 3 ? 'rgba(35,11,0,.51)' : 'rgba(255,255,239,.74)';
      c.fillRect(x, y, size, size * r() * 1.49);
    }
    for (let i = 0; i < 1150; i++) {
      const x = r() * W,
        y = r() * H;
      const color = i % 2 ? '#fff8debd' : '#180905cb';
      for (let j = 0; j < 7; j++) {
        const a = tau * r(),
          rad = r() ** 2 * 24;
        dot(c, x + cos(a) * rad, y + sin(a) * rad, 0.35 + r() ** 3 * 1.7, color);
      }
    }
  });

  // The user's AI concept is an atlas of inked cels. Each piece is clipped
  // in the original 1672 × 941 coordinate space and has its own rigid pivot.
  const sheet = new Image();
  sheet.src = '../unhinged/13-ka-doom.png';
  function cel(path) {
    if (!sheet.naturalWidth) return;
    ctx.save();
    ctx.clip(path);
    ctx.drawImage(sheet, 0, 0);
    ctx.restore();
  }

  const masthead = new Path2D(
    'M0 0H622L560 33L679 32L554 78L601 110L499 107L548 134L448 136L496 198L373 151L379 177L353 158L369 222L303 167L293 192L270 161L264 181L232 170L213 195L176 176L182 193L0 180Z',
  );
  const gong = new Path2D(
    'M0 179L47 192L72 140L101 133L112 181L210 215L231 228L215 171L231 168L269 228Q310 240 300 300Q324 370 297 489L272 445L282 614L215 663L277 697L250 764L0 836Z',
  );
  const shrimp = new Path2D(
    'M0 818Q86 753 122 742L174 731L171 722Q127 697 58 745Q75 696 160 707Q170 688 195 699Q203 682 222 684L237 666L224 689Q236 697 232 710L266 671L275 677L247 713L279 696L288 700L245 724L257 757L267 791L253 820L276 852L267 895L310 857L353 895L387 941H0Z',
  );
  const arm = new Path2D(
    'M208 812L260 778L281 765L276 733L283 719Q248 701 254 665Q271 595 351 607Q420 613 417 685Q414 715 385 737Q374 785 352 779L310 814L249 853L233 846Z',
  );
  const smoke = new Path2D(
    'M373 941Q337 855 410 850Q424 792 499 834L511 890Q558 847 605 881Q663 773 745 877L791 893Q850 833 896 918Q945 875 999 941Z',
  );

  // Each wave starts at the boss of the gong. The low cut limits how much
  // brass it can cross before fading, so the cutoff is readable even paused.
  function pressureWaves(cutoff, phase) {
    const bass = Math.log(1000 / cutoff) / Math.log(50);
    const weight = Math.sqrt(bass);
    const reach = 0.18 + 0.82 * weight;
    ctx.save();
    ctx.translate(194, 500);
    ctx.rotate(-0.23);
    ctx.scale(0.71, 1);
    for (let i = 0; i < 7; i++) {
      const t = (i + phase / tau) / 7;
      const energy = Math.min(1, t * 11, Math.max(0, (reach - t) * 7)) * weight;
      if (energy <= 0) continue;
      const radius = 30 + 315 * t;
      const band = new Path2D();
      band.arc(0, 0, radius, 1.56, 5.64);
      band.arc(0, 0, radius - 16 * energy, 5.64, 1.56, true);
      band.closePath();
      ctx.globalAlpha = Math.min(1, energy * 2);
      const heat = Math.round(130 + 103 * cos(t * 7 * PI));
      shape(ctx, band, 'rgb(255,' + heat + ',12)', ink, 4 + 7 * energy);
      const rim = new Path2D();
      rim.arc(0, 0, radius + 5 * energy, 2.3, 4.95);
      shape(ctx, rim, null, paper, 6 * energy);
    }
    ctx.restore();
  }

  // Razor-edged lightning occupies the treble end of the panel. The same
  // cutoff sets its reach, the sharpness of the impact and the density of ink.
  function lightning(treble, phase) {
    if (treble <= 0) return;
    ctx.save();
    ctx.lineJoin = 'round';
    for (let i = 0; i < 4; i++) {
      const strength = Math.max(0, Math.min(1, treble * 1.7 - i * 0.23));
      if (strength === 0) continue;
      const surge = 0.9 + 0.1 * cos(phase * 2 + i);
      ctx.save();
      ctx.translate(448 + i * 73, 264 - i * 15);
      ctx.scale(strength * surge, strength * (1 + 0.08 * sin(phase + i)));
      const bolt = new Path2D('M0 0 L76 -116 L43 -102 L134 -260 L202 -281 L107 -148 L154 -167 Z');
      shape(ctx, bolt, i % 2 ? cyan : yellow, ink, 10);
      shape(ctx, 'M27 -35 L97 -131 L70 -124 L159 -253 L92 -142 L124 -155 Z', paper);
      ctx.restore();
    }
    ctx.restore();
  }

  function impact(p, phase, kick, live, treble) {
    const power = (p.gain + 30) / 42;
    const hit = 1 - kick;
    const pose = Math.min(lastSnapshot.hidden ? 50 : 100, p.morph) / 50 - 1;
    const angle = pose * 0.24 + hit * 0.32 * live;
    const lift = power * 0.31 + 0.78 + kick * 0.07 * live;
    const x = 232 + lift * (102 * cos(angle) + 130 * sin(angle));
    const y = 814 + lift * (102 * sin(angle) - 130 * cos(angle));

    ctx.save();
    ctx.translate(169, 202);
    ctx.rotate(-0.035 * kick * live);
    ctx.translate(-169, -202);
    cel(gong);
    pressureWaves(p.lowCut, phase);
    ctx.restore();
    cel(masthead);
    cel(smoke);

    const r = rand(651);
    const blast = 133 + power * 134 + live * kick * 56;
    lightning(treble, phase);
    ctx.save();
    ctx.translate(x - 28, y - 10);
    ctx.scale(1, 0.78);
    burst(blast, treble);
    for (let i = 0; i < 180; i++) {
      const a = r() * tau;
      const d = blast * (0.12 + r() * 0.44);
      streak(
        ctx,
        d * cos(a),
        d * sin(a),
        a,
        (0.1 + r() * 0.6) * blast * (0.1 + treble * 1.5),
        0.6 + r() ** 3 * 6,
        i % 5 ? ink : paper,
      );
    }
    ctx.restore();
    for (let i = 0; i < 4 + Math.sqrt(p.rate) * 7; i++) {
      const a = -0.47 + r() * 1.26;
      const t = (r() + phase / tau) % 1;
      const d = blast * (0.35 + t * 0.81);
      const w = (11 + r() * 32) * sin(t * PI);
      ctx.save();
      ctx.translate(x + d * cos(a), y + d * sin(a) * 0.84);
      ctx.rotate(a + t * 3.2);
      ctx.scale(w, w);
      polygon(ctx, [-0.6, 0.4, 0.2, -0.9, 0.8, 0.65, -0.3, 0.78], ink, ink, 0.14);
      polygon(ctx, [-0.6, 0.4, 0.2, -0.9, 0.15, 0.23], paper);
      polygon(ctx, [0.24, -0.76, 0.72, 0.58, 0.25, 0.3], yellow);
      polygon(ctx, [-0.56, 0.46, 0.09, 0.29, -0.31, 0.73], '#ffc332');
      ctx.restore();
    }

    ctx.save();
    ctx.translate(232, 814);
    ctx.rotate(angle);
    ctx.scale(lift, lift);
    ctx.translate(-232, -814);
    cel(arm);
    ctx.restore();
    cel(shrimp);
  }

  // Hand-lettered outlines. Sample the contours once to fray the ink into
  // individual brush hairs, so every mark moves with its letter.
  function glyph(d, seed, roughness = 1) {
    const guide = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    guide.setAttribute('d', d);
    const edge = new Path2D(),
      flecks = new Path2D(),
      r = rand(seed);
    const len = guide.getTotalLength();
    for (let i = 0; i < len; i += 2 + r() * 4) {
      const { x, y } = guide.getPointAtLength(i);
      const w = (0.45 + r() ** 3 * 7) * roughness;
      const h = (5 + r() ** 4 * 50) * roughness * (r() > 0.62 ? -1 : 1);
      const path = i % 5 > 1 ? edge : flecks;
      path.moveTo(x, y);
      path.lineTo(x - h * (0.23 + r() * 0.39), y + h);
      path.lineTo(x + w, y);
      path.closePath();
    }
    return { body: new Path2D(d), edge, flecks };
  }

  const K = glyph(
    'M-90 161L-68 -98L-74 -95L-66 -124L-15 -163L-24 -5L59 -157L101 -178L27 -5L97 98L36 138L-22 29L-38 133Z',
    19,
  );
  const A = glyph(
    'M-107 153L-31 -107L-36 -100L-23 -132L47 -164L70 64L93 108L72 102L36 162L13 48L-34 73L-45 121Z M-27 15L6 -76L13 0Z',
    24,
  );
  const dash = glyph('M-47 35L-33 -13L46 -35L29 13Z', 94, 0.68);
  const D = glyph(
    'M-106 240L-73 119L-42 -96L-78 -79L-44 -205Q22 -252 80 -177C168 -53 80 106 -106 240Z M-25 78L6 -114C79 -84 33 34 -25 78Z',
    88,
  );
  const oval = glyph(
    'M10 -290C78 -295 96 -133 89 -14S55 284 -12 290C-87 298 -99 133 -89 -13S-58 -283 10 -290Z M18 -139C-2 -134 -32 46 -19 142C-1 174 35 -90 18 -139Z',
    78,
    0.72,
  );
  const echo = glyph(
    'M43 -172C95 -166 68 -29 56 21S-6 179 -47 171C-92 161 -83 60 -57 -28S6 -171 43 -172Z M16 -81C-3 -69 -32 37 -27 79C-8 95 38 -82 16 -81Z',
    76,
    0.65,
  );
  const M = glyph(
    'M-82 80L-28 -60L-4 -66L-4 -13L40 -72L66 -80L52 47L13 64L24 -7L-6 56L-25 66L-25 22L-47 72Z',
    14,
    0.43,
  );
  const bang = glyph('M-21 42L-8 -103L30 -115L7 35Z M-3 75C-8 108 -46 105 -37 74S3 44 -3 75Z', 83, 0.3);

  function print(g, x, y, sx, sy, tilt, split, color, faded = 0) {
    const { body, edge, flecks } = g;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.scale(sx, sy);
    ctx.lineJoin = 'round';
    ctx.translate(split, split * 1.44);
    shape(ctx, body, red, red, 29);
    shape(ctx, edge, red);
    ctx.translate(-split, 5 - split * 1.44);
    shape(ctx, body, ink, ink, 27);
    shape(ctx, edge, ink, ink, 6);
    ctx.translate(0, -5);
    shape(ctx, body, color, color, 2);
    shape(ctx, edge, color);
    shape(ctx, flecks, ink);
    if (faded > 0) {
      ctx.clip(body, 'evenodd');
      ctx.globalAlpha = faded;
      ctx.fillStyle = paper;
      ctx.fillRect(-100, -180, 200, 360);
      ctx.globalAlpha = faded * 0.64;
      screentone(ctx, 42, 29, 142, 276, 11, ink);
    }
    ctx.restore();
  }

  // The cyan Bézier outline follows the same transform as the main O.
  const handles = {};
  function positionHandle(id, x, y) {
    const handle = handles[id];
    const key = handle.parentElement.dataset.key;
    const dx = (x / W) * 100 - controls[key][0];
    const dy = (y / H) * 100 - controls[key][1];
    handle.style.transform = 'translate(' + dx + 'cqw,' + dy * 0.5625 + 'cqw)';
  }
  function proof(x, y, sx, sy, tilt) {
    const traces = new Path2D(
      'M10 -290C78 -295 96 -133 89 -14S55 284 -12 290C-87 298 -99 133 -89 -13S-58 -283 10 -290Z',
    );
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.save();
    ctx.translate(-86, 9);
    ctx.scale(0.76, 0.73);
    shape(ctx, traces, '#fff9d151', '#fffbce99', 17);
    ctx.restore();
    ctx.save();
    ctx.scale(sx, sy);
    shape(ctx, traces, null, ink, 13);
    shape(ctx, traces, null, cyan, 7);
    ctx.restore();
    for (const sign of [-1, 1]) {
      const u = -11 * sign * sx,
        v = 290 * sign * sy;
      const a = 90 * sign,
        b = -sign * Math.min(37, y - 290 * sy - 15);
      const arm = new Path2D();
      arm.moveTo(u - a, v - b);
      arm.lineTo(u + a, v + b);
      shape(ctx, arm, null, ink, 10);
      shape(ctx, arm, null, cyan, 5);
      dot(ctx, u + a, v + b, 11, cyan, ink, 3);
      dot(ctx, u - a, v - b, 11, cyan, ink, 3);
      ctx.strokeStyle = ink;
      ctx.fillStyle = cyan;
      ctx.lineWidth = 3;
      for (const [edge, tx, ty] of [
        [sign < 0 ? 'top' : 'bottom', u, v],
        [sign < 0 ? 'left' : 'right', 89 * sign * sx, -13 * sy],
      ]) {
        ctx.fillRect(tx - 11, ty - 11, 22, 22);
        ctx.strokeRect(tx - 11, ty - 11, 22, 22);
        positionHandle(edge, x + tx * cos(tilt) - ty * sin(tilt), y + tx * sin(tilt) + ty * cos(tilt));
      }
    }
    ctx.restore();
  }

  function ice(x, y, height, freeze, time) {
    if (!freeze) return;
    const r = rand(91);
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.translate(x - 21 * sign, y + sign * height * 0.47);
      ctx.scale(1, sign);
      const reach = freeze ** 0.78 * 221;
      for (let i = 0; i < 7; i++) {
        const u = 14 - ((i + 1) * reach) / 7;
        const v = u * 0.19;
        const h = 3 + r() ** 1.3 * reach * 0.92,
          w = 3 + reach * 0.105;
        polygon(
          ctx,
          [u - w, v - 7, u - 0.4 * w, v + h * 0.65, u, v + h, u + w, v + 5, u + w * 0.6, v - 19],
          '#c4fcff',
          ink,
          4,
        );
        polygon(ctx, [u - w, v - 9, u, v + h, u, v + 11, u + w, v + 6], '#fff');
        polygon(ctx, [u + w, v + 6, u, v + h, u + w * 0.3, v + 23], '#219eca');
        polygon(ctx, [u, v - 11, u - w * 0.7, v + 6, u, v + 3], ink);
        if (i % 4 === 0) {
          const dx = u + r() * 32,
            dy = v + h + 18 + sin(time + i) * 6;
          polygon(ctx, [dx - 8, dy, dx, dy - 11, dx + 5, dy + 1, dx - 2, dy + 11], '#acf7ff', ink, 3);
        }
      }
      ctx.restore();
    }
  }

  // A slowly disintegrating screen of ink behind the echo trail.
  let screenKey = -1;
  const screen = layer();
  function dots(diffusion) {
    const key = Math.round(diffusion);
    if (key !== screenKey) {
      screenKey = key;
      const d = key / 100;
      const c = screen.getContext('2d');
      c.clearRect(0, 0, W, H);
      c.save();
      const r = rand(54);
      c.translate(1549, 276);
      c.rotate(-0.34);
      c.fillStyle = ink;
      c.beginPath();
      for (let j = -24; j < 24; j++) {
        for (let i = -42; i < 24; i++) {
          const spread = 0.48 + d * 0.89;
          const dist = Math.hypot(j / 23, i / 40);
          const x = i * 12 * spread + (r() - 0.5) * d * 21;
          const y = j * 10 * spread + (r() - 0.5) * d * 17;
          const h = (0.55 + r()) * (4.8 - 3.7 * dist);
          if (dist < 1 && h > 0) {
            c.moveTo(x + h, y);
            c.arc(x, y, h, 0, tau);
          }
        }
      }
      c.fill();
      c.restore();
    }
    ctx.drawImage(screen, 0, 0);
  }

  function draw(p, time, phase) {
    const live = 1 - p.freeze / 100;
    const kick = Math.pow((1 + cos(phase)) * 0.5, 5);
    const depth = p.depth / 100;
    const swing = live * depth * sin(phase);
    const split = p.width * 0.144;
    const gap = (p.predelay - 42) * 0.58;
    const x = 946 + gap * 0.39 + 17 * swing;
    const y = 344 + 20 * swing - 9 * kick * live;
    const sx = 0.55 + p.decay * 0.006;
    const size = (p.size - 0.5) / 1.5;
    const sy = ((y - 23) / 290) * (0.5 + 0.5 * size * (1.65 - 0.65 * size));
    const tilt = depth * 0.078 + 0.101 * swing;
    const mix = p.mix / 100;
    const color = 'rgb(255,' + Math.round(247 - mix * 25) + ',' + Math.round(233 * (1 - mix) ** 3) + ')';
    const end = 1418 + p.decay * 1.98;
    const run = (end - x) / 655;
    const decay = 0.51 + p.decay * 0.0063;
    const wobble = (i) => live * (1 + depth * 36) * sin(phase + i * 0.64);
    const rise = (i) => y - 18 - i * 8.4 + wobble(i);
    const tail = p.damping / 100;
    const treble = Math.log(p.highCut / 1000) / Math.log(20);
    ctx.drawImage(ground, 0, 0);
    ctx.globalAlpha = treble;
    ctx.drawImage(speedLines, 0, 0);
    ctx.globalAlpha = 1;
    dots(p.diffusion);
    impact(p, phase, kick, live, treble);
    print(K, 369 - gap * 0.16, 415 - wobble(0), 1, 0.94 + live * kick * 0.06, -0.018, split, color);
    print(A, 510 - gap * 0.27, 450 - wobble(1), 1, 0.96, 0.07, split, color);
    print(dash, 621 + gap * 0.23, 416 - wobble(2), 1 + gap * 0.005, 1, 0, split, color);

    for (let i = 1; i >= 0; i--) {
      const tx = end - (1 - i) * 53 * run;
      const ty = rise(6) - i * 15 - 29;
      print(bang, tx, ty, run * decay, decay, 0.047, split * 0.47, color, tail * 0.66);
      if (i === 1) ice(tx, ty, 228 * decay, p.freeze / 100, time);
    }
    print(M, x + 496 * run, rise(5) + 17, run * 0.81, 0.93 * decay, 0.08, split * 0.46, color, tail * 0.64);
    positionHandle('freeze', end - 15, rise(6) - 36);
    positionHandle('predelay', 621 + gap * 0.23, 416 - wobble(2));
    positionHandle('decay', x + 243 * run, rise(2));
    for (let i = 3; i >= 0; i--) {
      const scale = [1, 0.69, 0.456, 0.326][i];
      const height = scale * (1 + (decay - 1) * (i + 1) * 0.31) + 0.11;
      const weight = [0.97, 0.69, 0.56, 0.44][i] * run;
      const tx = x + [152, 265, 353, 426][i] * run;
      const ty = rise(i + 1) + (3 - i) * 5;
      print(
        echo,
        tx,
        ty,
        weight,
        height,
        0.014 * wobble(i) * depth,
        split * scale,
        color,
        tail * (i + 1) * 0.18,
      );
    }
    print(
      D,
      757 + gap * 0.57,
      430 - wobble(3),
      1 - gap * 0.001,
      0.94 + live * kick * 0.059,
      -0.033,
      split,
      color,
    );
    print(oval, x, y, sx, sy, tilt, split, color);
    ctx.drawImage(grain, 0, 0);
    proof(x, y, sx, sy, tilt);

    // Physical gap after KA, including a measurement cap at either end.
    ctx.save();
    ctx.translate(473 - gap * 0.27, 300);
    ctx.rotate(-0.17);
    const w = 196 + gap;
    const bracket = new Path2D();
    bracket.moveTo(0, 0);
    bracket.lineTo(w, 0);
    for (const u of [0, w]) {
      bracket.moveTo(u, -15);
      bracket.lineTo(u, 15);
    }
    shape(ctx, bracket, null, ink, 9);
    shape(ctx, bracket, null, cyan, 5);
    ctx.restore();
  }

  function preview(canvas, p, i) {
    const c = canvas.getContext('2d');
    const [x, y, w, h] = [
      [904, 655, 258, 226],
      [1162, 645, 230, 218],
      [1401, 657, 238, 218],
    ][i];
    c.fillStyle = paper;
    c.fillRect(0, 0, 240, 180);
    const path = new Path2D('M33 17 L238 1 L211 161 L1 180Z');
    c.save();
    c.clip(path);
    if (sheet.naturalWidth) c.drawImage(sheet, x, y, w, h, 0, 0, 240, 180);
    c.restore();
    shape(c, path, null, ink, 6);
  }

  let lastSnapshot;
  function start() {
    runInstrument({ name: 'Ka-Doooom', key: 'kaboom', controls, draw, preview });
    lastSnapshot = document.querySelector('#snapshots [data-index="2"]');
    const edges = { top: 'size', bottom: 'size', left: 'decay', right: 'decay' };
    for (const id of [...Object.keys(edges), 'freeze', 'predelay', 'decay']) {
      const handle = document.createElement('span');
      handle.className = 'handle';
      const key = edges[id] ?? id;
      if (edges[id]) handle.dataset.edge = id;
      document.querySelector('#stage [data-key="' + key + '"]').append(handle);
      handles[id] = handle;
    }
  }
  if (sheet.complete) start();
  else {
    sheet.onload = start;
    sheet.onerror = start;
  }
})();
