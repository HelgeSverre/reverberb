// Classic script so each study also works by opening its index.html directly.
function runInstrument(scene) {
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const names = { bloom: 'Black Bloom', 'fatal-reflection': 'Fatal Reflection', kaboom: 'Ka-Doooom' };
  // Display units. Normalized coefficients and stereo width are shown as percentages.
  const definitions = {
    size: ['Size', 0.5, 2, 0.01, '×'],
    decay: ['Decay', 0, 100, 1, '%'],
    predelay: ['Predelay', 0, 250, 1, ' ms'],
    damping: ['Damping', 0, 100, 1, '%'],
    diffusion: ['Diffusion', 0, 100, 1, '%'],
    lowCut: ['Low Cut', 20, 1000, 1, ' Hz'],
    highCut: ['In Hi Cut', 1000, 20000, 10, ' Hz'],
    depth: ['Depth', 0, 100, 1, '%'],
    rate: ['Rate', 0.01, 8, 0.01, ' Hz'],
    width: ['Width', 0, 200, 1, '%'],
    freeze: ['Freeze', 0, 100, 1, '%'],
    mix: ['Mix', 0, 100, 1, '%'],
    gain: ['Output', -30, 12, 0.1, ' dB'],
    morph: ['Morph', 0, 100, 1, '%'],
  };
  const keys = Object.keys(definitions);
  const defaults = [
    {
      size: 0.71,
      decay: 34,
      predelay: 8,
      damping: 64,
      diffusion: 37,
      lowCut: 85,
      highCut: 5200,
      depth: 15,
      rate: 0.25,
      width: 55,
      freeze: 0,
    },
    {
      size: 1.36,
      decay: 78,
      predelay: 42,
      damping: 26,
      diffusion: 84,
      lowCut: 205,
      highCut: 14600,
      depth: 38,
      rate: 0.7,
      width: 122,
      freeze: 31,
    },
    {
      size: 1.94,
      decay: 96,
      predelay: 132,
      damping: 13,
      diffusion: 64,
      lowCut: 720,
      highCut: 19200,
      depth: 83,
      rate: 2.7,
      width: 184,
      freeze: 82,
    },
  ];
  const globals = { mix: 62, gain: 0, morph: 50 };
  const local = Object.keys(defaults[0]);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function limit(k, v) {
    const [, min, max, step] = definitions[k];
    return +clamp(Math.round(v / step) * step, min, max).toFixed(2);
  }
  const factory = () => ({
    bank: defaults.map((p) => ({ ...p })),
    global: { ...globals },
    edit: 1,
    count: 3,
  });
  // Pass the patch in the URL fragment when comparing renderers. No server or storage.
  function restore() {
    const fresh = factory();
    try {
      const obj = JSON.parse(decodeURIComponent(location.hash.slice(1)));
      function read(target, source) {
        for (const k of Object.keys(target))
          if (Number.isFinite(source?.[k])) target[k] = limit(k, source[k]);
      }
      fresh.bank.forEach((p, i) => read(p, obj.bank?.[i]));
      read(fresh.global, obj.global);
      fresh.count = obj.count === 2 ? 2 : 3;
      if (Number.isInteger(obj.edit)) fresh.edit = clamp(obj.edit, 0, fresh.count - 1);
    } catch {
      /* Default patch. */
    }
    return fresh;
  }
  let state = restore();
  const source = (k) => (Object.hasOwn(globals, k) ? state.global : state.bank[state.edit]);
  const value = (k) => source(k)[k];
  function effective() {
    const pos = state.global.morph / 50;
    const left = pos <= 1 ? 0 : 1;
    const a = state.bank[left],
      b = state.bank[Math.min(left + 1, state.count - 1)];
    const p = { ...state.global };
    for (const k of local) p[k] = a[k] + (b[k] - a[k]) * (pos - left);
    return p;
  }
  function fmt(k) {
    const n = value(k);
    if (k === 'morph') return Math.round(n) + '%';
    if (k === 'highCut') return +(n / 1000).toFixed(2) + ' kHz';
    return (k === 'size' ? n.toFixed(2) : +n.toFixed(2)) + definitions[k][4];
  }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduce.matches,
    auto = false,
    sweep = 0,
    phase = 0,
    seconds = 0;
  let current = effective(),
    target = current,
    last = 0,
    dirty = true;
  let previewDirty = new Set([0, 1, 2]);
  stage.dataset.labels = 'focus';
  stage.setAttribute('aria-label', scene.name + ' reverb study');
  stage.insertAdjacentHTML('beforeend', '<div id="snapshots" role="group" aria-label="Snapshots"></div>');
  $('instrument').insertAdjacentHTML(
    'beforeend',
    `
    <div id="bar">
      <select aria-label="Compare designs" id="scene"></select>
      <button id="pause" type="button">Pause</button>
      <button id="auto" type="button" aria-pressed="false">Auto Morph</button>
      <button id="count" type="button"></button>
      <button id="labels" type="button" title="Cycle through all labels, artwork and focus view">Labels · Focus</button>
      <span id="notice"></span>
      <button id="reset" type="button">Reset</button>
      <button id="guide" type="button">Guide</button>
    </div><div id="mobile" aria-label="Parameter values"></div>`,
  );
  for (const [id, name] of Object.entries(names))
    $('scene').add(new Option(name, id, false, id === scene.key));
  $('scene').onchange = (e) => {
    const dest = e.target.value;
    $('scene').value = scene.key;
    location.href = '../' + dest + '/index.html#' + encodeURIComponent(JSON.stringify(state));
  };
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'dialogTitle');
  document.body.append(dialog);
  function open(title, html, small = true) {
    dialog.classList.toggle('compact', small);
    dialog.innerHTML =
      '<header><h2 id="dialogTitle">' + title + '</h2><button aria-label="Close">✕</button></header>' + html;
    dialog.querySelector('header button').onclick = () => dialog.close();
    dialog.showModal();
  }
  function editTitle(k) {
    return definitions[k][0] + (local.includes(k) ? ' · Snapshot ' + (state.edit + 1) : ' · Global');
  }
  function input(k) {
    const [, min, max, step] = definitions[k];
    return `<input type="number" aria-label="${editTitle(k)}" data-key="${k}" value="${+value(k).toFixed(2)}" min="${min}" max="${max}" step="${step}" required>`;
  }
  function number(k) {
    if (k === 'morph') auto = false;
    const [, min, max, , unit] = definitions[k];
    open(
      editTitle(k),
      `<p>${scene.controls[k][2]}</p><form>${input(k)} ${unit}<button>Apply</button></form>
      <p>${min} to ${max}${unit} · Arrow keys for small changes</p>`,
    );
    dialog.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      set(k, dialog.querySelector('input').valueAsNumber);
      dialog.close();
    };
    dialog.querySelector('input').select();
    refresh();
  }
  $('guide').onclick = () => {
    auto = false;
    refresh();
    open(
      scene.name + ' · Editing snapshot ' + (state.edit + 1),
      `
      <p>Drag a word or marked spot to change it. Hold Shift for precision. Click to type a number, use the arrow keys to nudge, or press Home and End to reach the limits. ${scene.gesture || ''}</p>
      <p>Click a snapshot to hear its shape and edit it. Shift-click to edit at the current blend. Right-click to copy. Drag across the three images to morph. In two-snapshot mode the second sound holds above 50%.</p>
      <p>The eleven local values belong to the selected snapshot. The scene shows the blend. Mix, Output and Morph are global. This is a silent visual study.</p>
      ${keys.map((k) => `<label><span>${definitions[k][0]} ${definitions[k][4]}</span>${input(k)}<small>${scene.controls[k][2]}</small></label>`).join('')}`,
      false,
    );
    for (const el of dialog.querySelectorAll('input')) {
      el.oninput = () => {
        if (el.validity.valid) set(el.dataset.key, el.valueAsNumber);
      };
      el.onchange = () => {
        el.value = value(el.dataset.key);
      };
    }
  };
  const labels = [];
  function set(k, n) {
    if (!Number.isFinite(n)) return;
    if (k === 'morph') auto = false;
    source(k)[k] = limit(k, n);
    if (local.includes(k)) previewDirty.add(state.edit);
    refresh();
  }
  function select(i, editOnly) {
    state.edit = i;
    if (!editOnly) {
      auto = false;
      state.global.morph = 50 * i;
    }
    refresh();
  }
  function menu(i) {
    open(
      'Snapshot ' + (i + 1),
      '<p>Keep the current Morph position while editing, or replace this snapshot with a copy.</p><div class="actions"><button id="editOnly">Edit only</button>' +
        state.bank
          .slice(0, state.count)
          .map((_, j) => (i === j ? '' : '<button data-from="' + j + '">Copy from ' + (j + 1) + '</button>'))
          .join('') +
        '</div>',
    );
    $('editOnly').onclick = () => {
      select(i, true);
      dialog.close();
    };
    for (const btn of dialog.querySelectorAll('[data-from]'))
      btn.onclick = () => {
        state.bank[i] = { ...state.bank[btn.dataset.from] };
        previewDirty.add(i);
        select(i, true);
        dialog.close();
      };
  }

  // Capture the entire gesture, even when the pointer leaves its small visual target.
  function connect(el, k, index) {
    const thumb = index !== undefined;
    const [, min, max, step] = definitions[k];
    let drag = null,
      moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      moved = false;
      drag = { x: e.clientX, y: e.clientY, start: value(k), id: e.pointerId, edge: e.target.dataset.edge };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      el.classList.add('drag');
      const travel = clamp(stage.clientWidth * 0.25, 130, 380);
      if (thumb) {
        const a = thumbs[0].getBoundingClientRect(),
          b = thumbs[1].getBoundingClientRect();
        set('morph', (50 * (e.clientX - a.left - a.width / 2)) / (b.left - a.left));
      } else {
        // For a resize handle, moving away from the center always increases its value.
        const outward = { left: -dx, right: dx, top: -dy, bottom: dy }[drag.edge];
        const distance = outward ?? dx + (scene.corner === k ? dy : -dy);
        const delta = distance / (travel * (e.shiftKey ? 8 : 1));
        const v = ['rate', 'lowCut', 'highCut'].includes(k)
          ? drag.start * Math.pow(max / min, delta)
          : drag.start + (max - min) * delta;
        set(k, v);
      }
    });
    el.addEventListener('lostpointercapture', () => {
      el.classList.remove('drag');
      drag = null;
    });
    el.addEventListener('click', (e) => {
      if (moved && e.detail !== 0) return;
      if (thumb) select(index, e.shiftKey);
      else number(k);
    });
    el.addEventListener('keydown', (e) => {
      const directions = { ArrowRight: 1, ArrowUp: 1, ArrowDown: -1, ArrowLeft: -1 };
      if (e.key === 'Home' || e.key === 'End') set(k, e.key === 'Home' ? min : max);
      else if (Object.hasOwn(directions, e.key))
        set(k, value(k) + directions[e.key] * step * (e.shiftKey ? 10 : 1));
      else return;
      e.preventDefault();
    });
    el.onpointerenter = () => {
      if (!thumb) $('notice').textContent = scene.controls[k][2];
    };
    el.onpointerleave = status;
  }
  const thumbs = state.bank.map((_, i) => {
    const el = document.createElement('button');
    el.className = 'snap';
    el.dataset.index = i;
    el.innerHTML = '<canvas width="240" height="180"></canvas><span>' + (i + 1) + '</span>';
    el.title = 'Snapshot ' + (i + 1) + ' · Recall and edit. Shift-click to edit only. Right-click to copy.';
    el.setAttribute('aria-label', 'Snapshot ' + (i + 1));
    el.oncontextmenu = (e) => {
      e.preventDefault();
      menu(i);
    };
    $('snapshots').append(el);
    connect(el, 'morph', i);
    return el;
  });
  for (const k of keys) {
    const [x, y, hint, primary] = scene.controls[k];
    for (const parent of [stage, $('mobile')]) {
      const el = document.createElement('button');
      el.className = 'param' + (primary ? ' primary' : '');
      el.dataset.key = k;
      el.style.setProperty('--x', x + '%');
      el.style.setProperty('--y', y + '%');
      el.innerHTML = '<span class="tag">' + definitions[k][0] + ' <b></b></span>';
      el.setAttribute('aria-description', hint + ' Drag or click to edit.');
      parent.append(el);
      labels.push([el, k, el.querySelector('b')]);
      connect(el, k);
    }
  }
  // The bloom can also be sculpted by pulling directly on its body in two axes.
  if (scene.field) {
    const [horizontal, vertical] = scene.field;
    const a = stage.querySelector('[data-key="' + horizontal + '"]');
    const b = stage.querySelector('[data-key="' + vertical + '"]');
    let origin;
    stage.classList.add('field');
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || e.target.closest('button')) return;
      origin = { x: e.clientX, y: e.clientY, w: value(horizontal), h: value(vertical) };
      stage.setPointerCapture(e.pointerId);
      a.classList.add('drag');
      b.classList.add('drag');
    });
    stage.addEventListener('pointermove', (e) => {
      if (!origin || !stage.hasPointerCapture(e.pointerId)) return;
      const distance = stage.clientWidth * (e.shiftKey ? 4 : 0.55);
      const span = (k) => definitions[k][2] - definitions[k][1];
      set(horizontal, origin.w + ((e.clientX - origin.x) / distance) * span(horizontal));
      set(vertical, origin.h + ((origin.y - e.clientY) / distance) * span(vertical));
    });
    stage.addEventListener('lostpointercapture', () => {
      if (!origin) return;
      origin = null;
      a.classList.remove('drag');
      b.classList.remove('drag');
    });
  }
  function status() {
    const t = state.global.morph / 50;
    const muted =
      state.edit === 0 ? t >= 1 : state.edit === 2 ? t <= 1 : t === 0 || (state.count === 3 && t === 2);
    const message = muted
      ? 'Editing ' + (state.edit + 1) + ' outside blend'
      : scene.hint || 'Drag to shape · Click to type';
    if ($('notice').textContent !== message) $('notice').textContent = message;
  }
  function updateLabels() {
    for (const [el, k, b] of labels) {
      const text = fmt(k);
      if (b.textContent !== text) b.textContent = text;
      const aria = editTitle(k) + ' ' + text;
      if (el.getAttribute('aria-label') !== aria) el.setAttribute('aria-label', aria);
    }
  }
  function refresh() {
    dirty = true;
    target = effective();
    updateLabels();
    for (const [i, btn] of thumbs.entries()) {
      btn.hidden = i >= state.count;
      btn.setAttribute('aria-pressed', String(i === state.edit));
    }
    $('count').textContent = state.count + ' snapshots';
    $('count').title = 'Switch between two and three snapshots';
    $('pause').textContent = paused ? '▶ Play' : 'Ⅱ Pause';
    $('auto').setAttribute('aria-pressed', String(auto));
    if (!stage.querySelector('.param:hover')) status();
  }
  $('count').onclick = () => {
    state.count = 5 - state.count;
    state.edit = Math.min(state.edit, state.count - 1);
    refresh();
  };
  $('pause').onclick = () => {
    paused = !paused;
    refresh();
  };
  $('auto').onclick = () => {
    auto = !auto;
    if (auto) {
      paused = false;
      sweep = Math.acos(1 - (2 * state.global.morph) / 100);
    }
    refresh();
  };
  $('labels').onclick = () => {
    const next = { focus: 'all', all: 'art', art: 'focus' }[stage.dataset.labels];
    stage.dataset.labels = next;
    $('labels').textContent = 'Labels · ' + next[0].toUpperCase() + next.slice(1);
  };
  $('reset').onclick = () => {
    state = factory();
    auto = false;
    phase = seconds = 0;
    previewDirty = new Set([0, 1, 2]);
    refresh();
  };
  reduce.addEventListener('change', (e) => {
    if (e.matches) {
      paused = true;
      refresh();
    }
  });
  stage.addEventListener('redraw', () => {
    dirty = true;
  });
  new ResizeObserver(() => {
    dirty = true;
  }).observe(stage);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.08, (now - last) / 1000) : 0;
    last = now;
    if (paused && !dirty) return;
    if (!paused && auto) {
      sweep += dt * 0.46;
      state.global.morph = 50 * (1 - Math.cos(sweep));
      target = effective();
      updateLabels();
      if (!stage.querySelector('.param:hover')) status();
    }
    // Interpolate the parameters, never the images. Keep oscillator phase continuous.
    const ease = paused ? 1 : 1 - Math.exp(-dt * 15);
    for (const k of keys) current[k] += (target[k] - current[k]) * ease;
    if (!paused) {
      const flow = 1 - current.freeze / 100;
      seconds += dt * flow;
      phase = (phase + dt * flow * 2 * Math.PI * current.rate) % (2 * Math.PI);
    }
    for (const i of previewDirty)
      scene.preview(thumbs[i].firstElementChild, { ...state.bank[i], ...globals }, i);
    previewDirty.clear();
    scene.draw(current, seconds, phase);
    dirty = false;
  }
  refresh();
  requestAnimationFrame(frame);
}
