# Reverberb Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A CLAP + VST3 plate reverb plugin (nih_plug + nih_plug_vizia) porting the Dattorro plate reverb from `~/code/vst-host/vst3-host/examples/dsp/mod.rs`, with 3 morphable parameter snapshots, plus a standalone egui test host built on the `vst3-host` crate.

**Architecture:** Cargo workspace with three crates: `reverberb` (the plugin cdylib+lib), `xtask` (nih_plug bundler), `test-host` (egui binary hosting the bundled VST3 via a path dependency on `~/code/vst-host/vst3-host`). Inside the plugin: `dsp.rs` holds the generalized reverb (every character quantity is a live per-sample parameter, all delay lines pre-allocated at derived max length), `snapshot.rs` holds the fixed 3-segment morph lerp, `params.rs` the 36 host params (3 × 11 snapshotted via `#[nested(id_prefix = "p{n}")]` + mix/output_gain/morph), `lib.rs` wires morph→standalone-smoothers→dsp per ≤64-sample sub-block, `editor.rs` is a plain vizia layout with a snapshot tab switcher.

**Tech Stack:** Rust (stable, ≥1.92 for the test-host's egui 0.34), nih_plug + nih_plug_vizia (git master), vst3-host 0.6 (path dep, `egui-widgets` feature), eframe 0.34, cpal 0.18, rtrb 0.3.

## Global Constraints

- License: `GPL-3.0-or-later`. Authors: `Helge Sverre Hessevik Liseth <helge.sverre@gmail.com>`. Homepage: `https://helgesver.re`. Vendor string: `Helge Sverre Hessevik Liseth`.
- Plugin name `Reverberb`; CLAP ID `no.helgesverre.reverberb`; VST3 class ID `*b"ReverberbPlateFx"` (exactly 16 bytes).
- Host param IDs exactly: `mix`, `output_gain`, `morph`, and `p{1,2,3}_{decay,damping,predelay,low_cut,diffusion,mod_depth,mod_rate,width,input_high_cut,freeze,size}` — 36 total.
- Snapshot count (2 or 3) is NOT a host param; persisted via `#[persist = "snapshot-count"]` as `Arc<AtomicU32>`.
- Morph mapping is fixed regardless of snapshot count: 0–0.5 lerps snapshot 1→2, 0.5–1 lerps 2→3; in 2-snapshot mode the audio thread substitutes snapshot 2's values for snapshot 3.
- No allocation on the audio thread (`assert_process_allocs` feature stays ON). All delay lines allocated at derived max: `ref_len × (sr/29761) × 2.0 + 48 × (sr/29761) + 2` for tank lines; 250 ms + 2 for predelay.
- `nih_plug = { git = "https://github.com/robbert-vdh/nih-plug.git", features = ["assert_process_allocs"] }`, `nih_plug_vizia` from the same git.
- The original `vst-host` repo is read-only reference; never modify it.
- `just check` = `cargo fmt --all --check` + `cargo clippy --workspace --all-targets -- -D warnings` + `cargo test --workspace`. Every task must leave `just check` green (fix clippy lints without changing behavior).

## Design decisions locked by this plan (from spec open questions)

- **Doppler glide on size/predelay morph: ACCEPTED as the plugin's morph character.** Single fractional read tap, no dual-tap crossfade. Kept musical by slow smoothing constants: size 200 ms, predelay 100 ms (documented in code where the smoothers are built).
- **Freeze macro mapping:** input-feed gain = `(1 − 1.25·freeze).max(0)` (silent at freeze ≥ 0.8); effective decay = `decay + (1 − decay)·freeze` where `decay` is pre-clamped to ≤ 0.98 (so loop gain hits 1.0 only at freeze = 1.0, after the feed is already silent); effective damping = `damping × 0.8 × (1 − freeze)`. Freeze smoothed over 100 ms.
- **Diffusion mapping:** param 0–1, default 0.75; allpass gains = `[d, d, d·(0.625/0.75), d·(0.625/0.75)]` with `d` clamped to ≤ 0.96 in the DSP so a unit-circle allpass pole is unreachable. Default reproduces the paper's 0.75/0.625.
- **GUI uses `ParamSlider`s, not custom knobs** — the stock nih_plug_vizia widget; actual knob widgets belong to the deferred visual-design pass.
- **Right-click copy target:** right-clicking a tab selects it AND opens the copy menu for it, so "copy into the right-clicked tab" and the spec's "into the currently active one" coincide.

## File structure

```
reverberb/                          # repo root (already a git repo)
├── Cargo.toml                      # workspace: ["reverberb", "xtask", "test-host"] + release profile
├── .cargo/config.toml              # `xtask` cargo alias
├── bundler.toml                    # bundle name "Reverberb"
├── justfile                        # check / fmt-check / clippy / test / bundle / test-host
├── .gitignore                      # /target
├── README.md                       # task 9
├── reverberb/
│   ├── Cargo.toml                  # cdylib + lib, nih_plug + nih_plug_vizia
│   └── src/
│       ├── lib.rs                  # Plugin/ClapPlugin/Vst3Plugin impl, process() wiring
│       ├── dsp.rs                  # Delay / Allpass / PlateReverb / PlateParams + unit tests
│       ├── snapshot.rs             # lerp + fixed 3-segment morph + unit tests
│       ├── params.rs               # SnapshotParams / ReverberbParams + param-ID test
│       └── editor.rs               # vizia editor (stubbed in task 5, real in task 7)
├── xtask/
│   ├── Cargo.toml
│   └── src/main.rs
└── test-host/
    ├── Cargo.toml                  # vst3-host path dep, eframe, cpal, rtrb
    └── src/main.rs                 # cpal duplex + test signals + EmbeddedEditor
```

---

### Task 1: Workspace scaffolding + minimal bundling plugin

**Files:**
- Create: `Cargo.toml` (workspace root), `.cargo/config.toml`, `bundler.toml`, `justfile`, `.gitignore`, `reverberb/Cargo.toml`, `reverberb/src/lib.rs` (temporary minimal passthrough), `xtask/Cargo.toml`, `xtask/src/main.rs`

**Interfaces:**
- Produces: a workspace where `cargo xtask bundle reverberb --release` emits `target/bundled/Reverberb.vst3` and `target/bundled/Reverberb.clap`, and `just check` passes. Later tasks replace `reverberb/src/lib.rs` wholesale.

- [ ] **Step 1: Write the workspace files**

`Cargo.toml` (root):

```toml
[workspace]
members = ["reverberb", "xtask", "test-host"]
resolver = "2"

[profile.release]
lto = "thin"
strip = "symbols"

[profile.profiling]
inherits = "release"
debug = true
strip = "none"
```

NOTE: `test-host` is listed now but created in Task 8. Until then, keep it out: use `members = ["reverberb", "xtask"]` in this task; Task 8 adds `"test-host"`.

`.cargo/config.toml`:

```toml
[alias]
xtask = "run --package xtask --release --"
```

`bundler.toml`:

```toml
[reverberb]
name = "Reverberb"
```

`.gitignore`:

```
/target
```

`justfile`:

```just
default: check

check: fmt-check clippy test

fmt-check:
    cargo fmt --all --check

clippy:
    cargo clippy --workspace --all-targets -- -D warnings

test:
    cargo test --workspace

bundle:
    cargo xtask bundle reverberb --release
```

`xtask/Cargo.toml`:

```toml
[package]
name = "xtask"
version = "0.1.0"
edition = "2021"
license = "GPL-3.0-or-later"
publish = false

[dependencies]
nih_plug_xtask = { git = "https://github.com/robbert-vdh/nih-plug.git" }
```

`xtask/src/main.rs`:

```rust
fn main() -> nih_plug_xtask::Result<()> {
    nih_plug_xtask::main()
}
```

`reverberb/Cargo.toml`:

```toml
[package]
name = "reverberb"
version = "0.1.0"
edition = "2021"
authors = ["Helge Sverre Hessevik Liseth <helge.sverre@gmail.com>"]
license = "GPL-3.0-or-later"
homepage = "https://helgesver.re"
description = "Morphing Dattorro plate reverb"

[lib]
crate-type = ["cdylib", "lib"]

[dependencies]
nih_plug = { git = "https://github.com/robbert-vdh/nih-plug.git", features = ["assert_process_allocs"] }
nih_plug_vizia = { git = "https://github.com/robbert-vdh/nih-plug.git" }
```

`reverberb/src/lib.rs` (temporary — replaced in Task 6):

```rust
use nih_plug::prelude::*;
use std::sync::Arc;

pub struct Reverberb {
    params: Arc<ReverberbParams>,
}

#[derive(Params, Default)]
struct ReverberbParams {}

impl Default for Reverberb {
    fn default() -> Self {
        Self {
            params: Arc::new(ReverberbParams::default()),
        }
    }
}

impl Plugin for Reverberb {
    const NAME: &'static str = "Reverberb";
    const VENDOR: &'static str = "Helge Sverre Hessevik Liseth";
    const URL: &'static str = env!("CARGO_PKG_HOMEPAGE");
    const EMAIL: &'static str = "helge.sverre@gmail.com";
    const VERSION: &'static str = env!("CARGO_PKG_VERSION");

    const AUDIO_IO_LAYOUTS: &'static [AudioIOLayout] = &[AudioIOLayout {
        main_input_channels: NonZeroU32::new(2),
        main_output_channels: NonZeroU32::new(2),
        ..AudioIOLayout::const_default()
    }];

    const SAMPLE_ACCURATE_AUTOMATION: bool = true;

    type SysExMessage = ();
    type BackgroundTask = ();

    fn params(&self) -> Arc<dyn Params> {
        self.params.clone()
    }

    fn process(
        &mut self,
        _buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        _context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        ProcessStatus::Normal
    }
}

impl ClapPlugin for Reverberb {
    const CLAP_ID: &'static str = "no.helgesverre.reverberb";
    const CLAP_DESCRIPTION: Option<&'static str> = Some("Morphing Dattorro plate reverb");
    const CLAP_MANUAL_URL: Option<&'static str> = Some(Self::URL);
    const CLAP_SUPPORT_URL: Option<&'static str> = None;
    const CLAP_FEATURES: &'static [ClapFeature] =
        &[ClapFeature::AudioEffect, ClapFeature::Stereo, ClapFeature::Reverb];
}

impl Vst3Plugin for Reverberb {
    const VST3_CLASS_ID: [u8; 16] = *b"ReverberbPlateFx";
    const VST3_SUBCATEGORIES: &'static [Vst3SubCategory] =
        &[Vst3SubCategory::Fx, Vst3SubCategory::Reverb];
}

nih_export_clap!(Reverberb);
nih_export_vst3!(Reverberb);
```

- [ ] **Step 2: Verify it builds and bundles**

Run: `cargo build && cargo xtask bundle reverberb --release`
Expected: succeeds; `ls target/bundled/` shows `Reverberb.vst3` and `Reverberb.clap`. (First build compiles nih_plug from git — takes a few minutes.)

- [ ] **Step 3: Verify `just check` passes**

Run: `just check`
Expected: fmt, clippy (`-D warnings`), and `cargo test --workspace` (0 tests) all pass. Run `cargo fmt --all` first if fmt-check complains.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: workspace scaffolding with minimal bundling nih_plug plugin"
```

---

### Task 2: `dsp.rs` — Delay and Allpass primitives

**Files:**
- Create: `reverberb/src/dsp.rs` (module + inline `#[cfg(test)]` tests)
- Modify: `reverberb/src/lib.rs` — add `pub mod dsp;` under the existing `use` lines

**Interfaces:**
- Produces: `pub struct Delay` with `new(len: usize)`, `reset()`, `push(x: f32)`, `tap(k: usize) -> f32`, `tap_frac(k: f32) -> f32`; `pub struct Allpass { pub delay: Delay, pub g: f32 }` with `with_capacity(max_len: usize, g: f32)`, `reset()`, `process(x: f32, len: f32) -> f32`; `pub fn onepole_coef(fc: f32, sr: f32) -> f32`. Task 3 builds `PlateReverb` on these in the same file.

- [ ] **Step 1: Write the failing tests**

Create `reverberb/src/dsp.rs`:

```rust
//! Dattorro plate reverb (after "Effect Design, Part 1", JAES 1997), ported from the
//! vst-host trance demo DSP and generalized: every character quantity that was a fixed
//! constant there (diffusion gains, mod depth/rate, input bandwidth, wet low-cut, tank
//! size, predelay) is a live per-sample parameter here. All delay lines are allocated
//! for their worst case up front so no allocation ever happens on the audio thread.

/// One-pole smoothing coefficient for a given corner frequency.
pub fn onepole_coef(fc: f32, sr: f32) -> f32 {
    1.0 - (-std::f32::consts::TAU * fc / sr).exp()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_tap_reads_k_pushes_ago() {
        let mut d = Delay::new(8);
        for i in 0..8 {
            d.push(i as f32);
        }
        // Last push was 7.0; tap(1) is the most recent sample.
        assert_eq!(d.tap(1), 7.0);
        assert_eq!(d.tap(3), 5.0);
        assert_eq!(d.tap(8), 0.0);
    }

    #[test]
    fn tap_frac_interpolates_linearly() {
        let mut d = Delay::new(8);
        d.push(10.0);
        d.push(20.0);
        // tap(1) = 20.0, tap(2) = 10.0 -> halfway between is 15.0.
        assert!((d.tap_frac(1.5) - 15.0).abs() < 1e-6);
        assert!((d.tap_frac(1.0) - 20.0).abs() < 1e-6);
    }

    #[test]
    fn allpass_is_stable_and_nonzero() {
        let mut ap = Allpass::with_capacity(64, 0.7);
        let mut peak: f32 = 0.0;
        for i in 0..1024 {
            let x = if i == 0 { 1.0 } else { 0.0 };
            let y = ap.process(x, 32.0);
            assert!(y.is_finite());
            peak = peak.max(y.abs());
        }
        assert!(peak > 0.0);
        assert!(peak < 4.0);
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p reverberb dsp`
Expected: FAIL to compile — `Delay` / `Allpass` not found.

- [ ] **Step 3: Implement Delay and Allpass**

Insert between `onepole_coef` and the tests module:

```rust
/// A simple circular delay line. `push` writes one sample; `tap(k)` reads the sample
/// written `k` pushes ago (`k >= 1`).
pub struct Delay {
    buf: Vec<f32>,
    w: usize,
}

impl Delay {
    pub fn new(len: usize) -> Self {
        Self {
            buf: vec![0.0; len.max(2)],
            w: 0,
        }
    }

    pub fn reset(&mut self) {
        self.buf.fill(0.0);
        self.w = 0;
    }

    pub fn push(&mut self, x: f32) {
        self.buf[self.w] = x;
        self.w = (self.w + 1) % self.buf.len();
    }

    pub fn tap(&self, k: usize) -> f32 {
        let n = self.buf.len();
        debug_assert!(k >= 1 && k <= n);
        self.buf[(self.w + n - k) % n]
    }

    /// Fractional tap with linear interpolation, for modulated / smoothed read offsets.
    /// Out-of-range offsets clamp to the buffer in release builds; the capacity
    /// derivation in `PlateReverb::new` is what keeps this clamp from ever engaging.
    pub fn tap_frac(&self, k: f32) -> f32 {
        let i = k.floor();
        let frac = k - i;
        let i = (i as usize).clamp(1, self.buf.len() - 1);
        self.tap(i) * (1.0 - frac) + self.tap(i + 1) * frac
    }
}

/// A Schroeder lattice allpass over a delay line, always read at a fractional length so
/// the length itself can be a smoothed, modulated parameter. `g` is public because the
/// diffusion parameter scales it live.
pub struct Allpass {
    pub delay: Delay,
    pub g: f32,
}

impl Allpass {
    pub fn with_capacity(max_len: usize, g: f32) -> Self {
        Self {
            delay: Delay::new(max_len),
            g,
        }
    }

    pub fn reset(&mut self) {
        self.delay.reset();
    }

    pub fn process(&mut self, x: f32, len: f32) -> f32 {
        let z = self.delay.tap_frac(len);
        let v = x + self.g * z;
        let y = z - self.g * v;
        self.delay.push(v);
        y
    }
}
```

In `reverberb/src/lib.rs`, after the `use` statements add:

```rust
pub mod dsp;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p reverberb dsp`
Expected: 3 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add reverberb/src/dsp.rs reverberb/src/lib.rs
git commit -m "feat: port Delay and Allpass primitives with fractional taps"
```

---

### Task 3: `dsp.rs` — generalized PlateReverb

**Files:**
- Modify: `reverberb/src/dsp.rs` (append types + tests)

**Interfaces:**
- Consumes: `Delay`, `Allpass`, `onepole_coef` from Task 2.
- Produces: `#[derive(Clone, Copy, Debug, PartialEq)] pub struct PlateParams` with fields `decay, damping, predelay_ms, low_cut_hz, diffusion, mod_depth, mod_rate_hz, width, input_high_cut_hz, freeze, size` (all `f32`) and a `Default` impl; `pub struct PlateReverb` with `new(sr: f32)`, `reset()`, `process_sample(l: f32, r: f32, p: &PlateParams) -> (f32, f32)` (returns WET only, width already applied); consts `DATTORRO_SR`, `MIN_SIZE = 0.5`, `MAX_SIZE = 2.0`, `MAX_EXCURSION_REF = 48.0`, `MAX_PREDELAY_MS = 250.0`.

- [ ] **Step 1: Write the failing tests**

Append inside the existing `#[cfg(test)] mod tests` in `reverberb/src/dsp.rs`:

```rust
    const SR: f32 = 48_000.0;

    fn energy(l: &[f32], r: &[f32]) -> f32 {
        l.iter().zip(r).map(|(a, b)| a * a + b * b).sum()
    }

    fn run(
        rev: &mut PlateReverb,
        p: &PlateParams,
        secs: f32,
        mut input: impl FnMut(usize) -> f32,
    ) -> (Vec<f32>, Vec<f32>) {
        let n = (secs * SR) as usize;
        let (mut l, mut r) = (Vec::with_capacity(n), Vec::with_capacity(n));
        for i in 0..n {
            let x = input(i);
            let (wl, wr) = rev.process_sample(x, x, p);
            l.push(wl);
            r.push(wr);
        }
        (l, r)
    }

    #[test]
    fn impulse_response_decays() {
        let mut rev = PlateReverb::new(SR);
        let p = PlateParams::default();
        let (l, r) = run(&mut rev, &p, 3.0, |i| if i == 0 { 1.0 } else { 0.0 });
        assert!(l.iter().chain(&r).all(|x| x.is_finite()));
        let w = (0.75 * SR) as usize; // 0.75 s windows
        let head = energy(&l[w / 3..w], &r[w / 3..w]); // 0.25 s..0.75 s: tail is ringing
        let tail = energy(&l[l.len() - w..], &r[r.len() - w..]); // last 0.75 s
        assert!(head > 0.0, "reverb produced no output");
        assert!(
            tail < head * 0.05,
            "tail did not decay: head={head}, tail={tail}"
        );
    }

    #[test]
    fn no_nan_or_blowup_at_param_extremes() {
        for decay in [0.0, 1.0] {
            for damping in [0.0, 1.0] {
                for size in [MIN_SIZE, MAX_SIZE] {
                    for freeze in [0.0, 1.0] {
                        for mod_depth in [0.0, 1.0] {
                            let p = PlateParams {
                                decay,
                                damping,
                                size,
                                freeze,
                                mod_depth,
                                predelay_ms: MAX_PREDELAY_MS,
                                mod_rate_hz: 8.0,
                                width: 2.0,
                                diffusion: 1.0,
                                low_cut_hz: 20.0,
                                input_high_cut_hz: 20_000.0,
                            };
                            let mut rev = PlateReverb::new(SR);
                            let mut rng = 1u32;
                            let (l, r) = run(&mut rev, &p, 0.5, |_| {
                                rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
                                (rng >> 8) as f32 / (1 << 24) as f32 * 2.0 - 1.0
                            });
                            assert!(
                                l.iter().chain(&r).all(|x| x.is_finite() && x.abs() < 100.0),
                                "blowup at {p:?}"
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn freeze_sustains_the_tail() {
        let mut rev = PlateReverb::new(SR);
        let mut p = PlateParams {
            mod_depth: 0.0, // linear-interp read of a wobbling tap is slightly lossy; pin it
            ..PlateParams::default()
        };
        // Excite the tank, then freeze fully.
        let mut rng = 7u32;
        run(&mut rev, &p, 0.2, |_| {
            rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
            (rng >> 8) as f32 / (1 << 24) as f32 * 2.0 - 1.0
        });
        p.freeze = 1.0;
        let (l1, r1) = run(&mut rev, &p, 1.0, |_| 0.0);
        let (l2, r2) = run(&mut rev, &p, 1.0, |_| 0.0);
        let (e1, e2) = (energy(&l1, &r1), energy(&l2, &r2));
        assert!(e1 > 0.0, "nothing to freeze");
        assert!(e2 > e1 * 0.9, "frozen tank lost energy: {e1} -> {e2}");
        assert!(e2 < e1 * 1.1, "frozen tank gained energy: {e1} -> {e2}");
    }

    #[test]
    fn max_size_and_excursion_stay_in_bounds() {
        // Runs under debug assertions: an under-derived buffer capacity would trip the
        // debug_assert in Delay::tap.
        let p = PlateParams {
            size: MAX_SIZE,
            mod_depth: 1.0,
            mod_rate_hz: 8.0,
            predelay_ms: MAX_PREDELAY_MS,
            ..PlateParams::default()
        };
        for sr in [44_100.0, 48_000.0, 96_000.0, 192_000.0] {
            let mut rev = PlateReverb::new(sr);
            for i in 0..(sr as usize / 2) {
                let x = if i % 1000 == 0 { 1.0 } else { 0.0 };
                let (wl, wr) = rev.process_sample(x, x, &p);
                assert!(wl.is_finite() && wr.is_finite());
            }
        }
    }

    #[test]
    fn reset_silences_the_tail() {
        let mut rev = PlateReverb::new(SR);
        let p = PlateParams::default();
        run(&mut rev, &p, 0.5, |i| if i == 0 { 1.0 } else { 0.0 });
        rev.reset();
        let (l, r) = run(&mut rev, &p, 0.5, |_| 0.0);
        assert_eq!(energy(&l, &r), 0.0);
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p reverberb dsp`
Expected: FAIL to compile — `PlateReverb` / `PlateParams` not found.

- [ ] **Step 3: Implement PlateParams and PlateReverb**

Append to `reverberb/src/dsp.rs` (above the tests module):

```rust
/// The reference sample rate Dattorro's delay lengths are specified at.
pub const DATTORRO_SR: f32 = 29_761.0;
/// `size` scales the tank's delay lengths and output taps; lines are allocated for
/// `MAX_SIZE` up front.
pub const MIN_SIZE: f32 = 0.5;
pub const MAX_SIZE: f32 = 2.0;
/// Maximum tank LFO excursion in reference-rate samples (the original used a fixed 12).
pub const MAX_EXCURSION_REF: f32 = 48.0;
pub const MAX_PREDELAY_MS: f32 = 250.0;

/// Reference delay lengths (in samples at `DATTORRO_SR`) from the paper.
const IN_DIFF_REF: [f32; 4] = [142.0, 107.0, 379.0, 277.0];
const MOD_AP_REF: [f32; 2] = [672.0, 908.0];
const TANK_D1_REF: [f32; 2] = [4453.0, 4217.0];
const TANK_AP_REF: [f32; 2] = [1800.0, 2656.0];
const TANK_D2_REF: [f32; 2] = [3720.0, 3163.0];
/// Output tap offsets and signs from the paper, per side.
const TAPS_L_REF: [f32; 7] = [266.0, 2974.0, 1913.0, 1996.0, 1990.0, 187.0, 1066.0];
const TAPS_R_REF: [f32; 7] = [353.0, 3627.0, 1228.0, 2673.0, 2111.0, 335.0, 121.0];
const TAP_SIGNS: [f32; 7] = [1.0, 1.0, -1.0, 1.0, -1.0, -1.0, -1.0];

/// Effective (already morphed and smoothed) values of the 11 character parameters, fed
/// to [`PlateReverb::process_sample`] once per sample.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PlateParams {
    /// Tank feedback, 0..1 — roughly "decay time" (clamped to 0.98 outside of freeze).
    pub decay: f32,
    /// High-frequency loss in the tank, 0..1.
    pub damping: f32,
    /// Gap before the reverb tail starts, 0..MAX_PREDELAY_MS.
    pub predelay_ms: f32,
    /// Wet-signal low-cut corner.
    pub low_cut_hz: f32,
    /// Scales all four input-diffusion allpass gains, 0..1 (0.75 = paper default).
    pub diffusion: f32,
    /// Tank LFO excursion as a fraction of MAX_EXCURSION_REF, 0..1.
    pub mod_depth: f32,
    /// Tank LFO speed in Hz.
    pub mod_rate_hz: f32,
    /// Wet-only stereo width (M/S), 0..2, 1 = unchanged.
    pub width: f32,
    /// Pre-tank input low-pass corner.
    pub input_high_cut_hz: f32,
    /// Freeze macro, 0..1: gates the input feed while lifting loop gain toward 1 and
    /// damping toward 0.
    pub freeze: f32,
    /// Tank scale, MIN_SIZE..MAX_SIZE of the paper's reference lengths.
    pub size: f32,
}

impl Default for PlateParams {
    fn default() -> Self {
        Self {
            decay: 0.5,
            damping: 0.3,
            predelay_ms: 10.0,
            low_cut_hz: 250.0,
            diffusion: 0.75,
            mod_depth: 0.25,
            mod_rate_hz: 0.9,
            width: 1.0,
            input_high_cut_hz: 10_000.0,
            freeze: 0.0,
            size: 1.0,
        }
    }
}

/// A plate reverb after Jon Dattorro — Griesinger's Lexicon figure-of-eight topology.
/// Input diffusion (4 series allpasses) feeds a two-branch tank whose branches cross-feed
/// each other; each branch is a modulated allpass, a long delay, a damping low-pass, and
/// another allpass + delay. Output is the paper's 7-taps-per-side matrix, then a wet
/// low-cut and an M/S width stage.
pub struct PlateReverb {
    sr: f32,
    /// sr / DATTORRO_SR — converts reference lengths to samples at the running rate.
    scale: f32,
    predelay: Delay,
    in_lp: f32,
    in_diffusion: [Allpass; 4],
    in_diff_len: [f32; 4],
    mod_ap: [Allpass; 2],
    tank_d1: [Delay; 2],
    tank_lp: [f32; 2],
    tank_ap: [Allpass; 2],
    tank_d2: [Delay; 2],
    /// Per-branch feedback value, read by the *other* branch.
    fb: [f32; 2],
    lfo_phase: f32,
    wet_locut: [f32; 2],
}

impl PlateReverb {
    pub fn new(sr: f32) -> Self {
        let scale = sr / DATTORRO_SR;
        // Worst case a tank line is ever read at: full `size`, plus the LFO's maximum
        // excursion, plus interpolation guard. Derived, not guessed — `Delay::tap`
        // debug-asserts on anything past it.
        let tank_cap =
            |r: f32| (r * scale * MAX_SIZE + MAX_EXCURSION_REF * scale).ceil() as usize + 2;
        let fixed_cap = |r: f32| (r * scale).ceil() as usize + 2;
        Self {
            sr,
            scale,
            predelay: Delay::new((MAX_PREDELAY_MS / 1000.0 * sr).ceil() as usize + 2),
            in_lp: 0.0,
            in_diffusion: [
                Allpass::with_capacity(fixed_cap(IN_DIFF_REF[0]), 0.75),
                Allpass::with_capacity(fixed_cap(IN_DIFF_REF[1]), 0.75),
                Allpass::with_capacity(fixed_cap(IN_DIFF_REF[2]), 0.625),
                Allpass::with_capacity(fixed_cap(IN_DIFF_REF[3]), 0.625),
            ],
            in_diff_len: IN_DIFF_REF.map(|n| (n * scale).max(1.0)),
            mod_ap: [
                Allpass::with_capacity(tank_cap(MOD_AP_REF[0]), 0.70),
                Allpass::with_capacity(tank_cap(MOD_AP_REF[1]), 0.70),
            ],
            tank_d1: [
                Delay::new(tank_cap(TANK_D1_REF[0])),
                Delay::new(tank_cap(TANK_D1_REF[1])),
            ],
            tank_lp: [0.0; 2],
            tank_ap: [
                Allpass::with_capacity(tank_cap(TANK_AP_REF[0]), 0.50),
                Allpass::with_capacity(tank_cap(TANK_AP_REF[1]), 0.50),
            ],
            tank_d2: [
                Delay::new(tank_cap(TANK_D2_REF[0])),
                Delay::new(tank_cap(TANK_D2_REF[1])),
            ],
            fb: [0.0; 2],
            lfo_phase: 0.0,
            wet_locut: [0.0; 2],
        }
    }

    pub fn reset(&mut self) {
        self.predelay.reset();
        self.in_lp = 0.0;
        for ap in self
            .in_diffusion
            .iter_mut()
            .chain(&mut self.mod_ap)
            .chain(&mut self.tank_ap)
        {
            ap.reset();
        }
        for d in self.tank_d1.iter_mut().chain(&mut self.tank_d2) {
            d.reset();
        }
        self.tank_lp = [0.0; 2];
        self.fb = [0.0; 2];
        self.wet_locut = [0.0; 2];
        self.lfo_phase = 0.0;
    }

    /// Process one stereo sample; returns the WET signal only (width already applied,
    /// dry/wet mixing is the caller's job).
    pub fn process_sample(&mut self, l: f32, r: f32, p: &PlateParams) -> (f32, f32) {
        let size = p.size.clamp(MIN_SIZE, MAX_SIZE);
        let freeze = p.freeze.clamp(0.0, 1.0);
        // Freeze is a macro over the tank loop. Stability invariant: the input feed is
        // silent from freeze = 0.8 up, strictly before the loop gain can reach 1.0 at
        // freeze = 1.0, so total energy stays bounded at every intermediate value.
        let in_gain = (1.0 - 1.25 * freeze).max(0.0);
        let decay = p.decay.clamp(0.0, 0.98);
        let eff_decay = decay + (1.0 - decay) * freeze;
        let damp = p.damping.clamp(0.0, 1.0) * 0.8 * (1.0 - freeze);

        let in_lp_coef = onepole_coef(p.input_high_cut_hz.clamp(20.0, 20_000.0), self.sr);
        let wet_locut_coef = onepole_coef(p.low_cut_hz.clamp(10.0, 2_000.0), self.sr);

        // Mono in: pre-delay (fractional read — the offset itself is a smoothed,
        // continuously varying parameter), gentle input band-limit, then the four
        // diffusion allpasses with gains scaled together by `diffusion`.
        let pre_len = (p.predelay_ms.clamp(0.0, MAX_PREDELAY_MS) / 1000.0 * self.sr).max(1.0);
        let x = self.predelay.tap_frac(pre_len);
        self.predelay.push(0.5 * (l + r));
        self.in_lp += in_lp_coef * (x - self.in_lp);
        let mut x = self.in_lp;
        // 0.96 cap keeps the allpass pole off the unit circle at full diffusion.
        let g1 = p.diffusion.clamp(0.0, 0.96);
        let g2 = g1 * (0.625 / 0.75);
        let gains = [g1, g1, g2, g2];
        for ((ap, &len), &g) in self
            .in_diffusion
            .iter_mut()
            .zip(&self.in_diff_len)
            .zip(&gains)
        {
            ap.g = g;
            x = ap.process(x, len);
        }
        let x = x * in_gain;

        // Tank: two branches in a figure-of-eight, each fed by the other's tail. The
        // quadrature LFO wobbles the branch allpass lengths so the tail stays lush.
        let excursion = p.mod_depth.clamp(0.0, 1.0) * MAX_EXCURSION_REF * self.scale;
        let (s, c) = self.lfo_phase.sin_cos();
        let lfo = [s, c];
        self.lfo_phase += std::f32::consts::TAU * p.mod_rate_hz.max(0.0) / self.sr;
        if self.lfo_phase > std::f32::consts::TAU {
            self.lfo_phase -= std::f32::consts::TAU;
        }
        for (b, &lfo_b) in lfo.iter().enumerate() {
            let mut t = x + self.fb[1 - b] * eff_decay;
            let len = (MOD_AP_REF[b] * self.scale * size + excursion * lfo_b).max(1.0);
            t = self.mod_ap[b].process(t, len);
            let d1 = &mut self.tank_d1[b];
            let delayed = d1.tap_frac(TANK_D1_REF[b] * self.scale * size);
            d1.push(t);
            self.tank_lp[b] += (1.0 - damp) * (delayed - self.tank_lp[b]);
            t = self.tank_lp[b] * eff_decay;
            t = self.tank_ap[b].process(t, TANK_AP_REF[b] * self.scale * size);
            let d2 = &mut self.tank_d2[b];
            self.fb[b] = d2.tap_frac(TANK_D2_REF[b] * self.scale * size);
            d2.push(t);
        }

        // The paper's output matrix: 7 taps per side, mirrored across the branches. Tap
        // offsets scale with `size` so the early-reflection pattern tracks the room.
        let tap_scale = self.scale * size;
        let tap_set = |taps: &[f32; 7], a: usize, this: &Self| {
            let b = 1 - a;
            TAP_SIGNS[0] * this.tank_d1[b].tap_frac(taps[0] * tap_scale)
                + TAP_SIGNS[1] * this.tank_d1[b].tap_frac(taps[1] * tap_scale)
                + TAP_SIGNS[2] * this.tank_ap[b].delay.tap_frac(taps[2] * tap_scale)
                + TAP_SIGNS[3] * this.tank_d2[b].tap_frac(taps[3] * tap_scale)
                + TAP_SIGNS[4] * this.tank_d1[a].tap_frac(taps[4] * tap_scale)
                + TAP_SIGNS[5] * this.tank_ap[a].delay.tap_frac(taps[5] * tap_scale)
                + TAP_SIGNS[6] * this.tank_d2[a].tap_frac(taps[6] * tap_scale)
        };
        let mut wl = 0.6 * tap_set(&TAPS_L_REF, 0, self);
        let mut wr = 0.6 * tap_set(&TAPS_R_REF, 1, self);

        // Wet low-cut so the tail never sits on the low end.
        self.wet_locut[0] += wet_locut_coef * (wl - self.wet_locut[0]);
        wl -= self.wet_locut[0];
        self.wet_locut[1] += wet_locut_coef * (wr - self.wet_locut[1]);
        wr -= self.wet_locut[1];

        // Wet-only stereo width (M/S).
        let m = 0.5 * (wl + wr);
        let s = 0.5 * (wl - wr) * p.width.clamp(0.0, 2.0);
        (m + s, m - s)
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p reverberb dsp`
Expected: 8 tests PASS. The extremes test iterates 32 corner combos of 0.5 s audio — it may take ~10 s in debug; that is expected.

- [ ] **Step 5: Run `just check`, fix lints, commit**

Run: `just check` — fix any clippy lint mechanically (e.g. `clippy::needless_range_loop`) without changing behavior.

```bash
git add reverberb/src/dsp.rs
git commit -m "feat: generalized Dattorro plate reverb with live character params"
```

---

### Task 4: `snapshot.rs` — fixed 3-segment morph

**Files:**
- Create: `reverberb/src/snapshot.rs`
- Modify: `reverberb/src/lib.rs` — add `pub mod snapshot;` next to `pub mod dsp;`

**Interfaces:**
- Consumes: `dsp::PlateParams`.
- Produces: `pub fn lerp(a: &PlateParams, b: &PlateParams, t: f32) -> PlateParams`; `pub fn morph(s1: &PlateParams, s2: &PlateParams, s3: &PlateParams, t: f32) -> PlateParams`. Task 6's process loop calls `morph` with `s3 = s2` in 2-snapshot mode.

- [ ] **Step 1: Write the failing tests**

Create `reverberb/src/snapshot.rs`:

```rust
//! Snapshot morphing: the Morph host param is always interpreted as a fixed 3-segment
//! mapping (0..0.5 lerps snapshot 1->2, 0.5..1 lerps 2->3) regardless of the GUI-only
//! active-snapshot-count state. In 2-snapshot mode the caller passes snapshot 2's values
//! for `s3`, so morph positions above 0.5 simply hold snapshot 2 — automation lanes mean
//! the same thing in either mode and toggling 2<->3 never causes a jump.

use crate::dsp::PlateParams;

#[cfg(test)]
mod tests {
    use super::*;

    fn snap(decay: f32, size: f32) -> PlateParams {
        PlateParams {
            decay,
            size,
            ..PlateParams::default()
        }
    }

    #[test]
    fn morph_endpoints_hit_snapshots_exactly() {
        let (s1, s2, s3) = (snap(0.1, 0.5), snap(0.5, 1.0), snap(0.9, 2.0));
        assert_eq!(morph(&s1, &s2, &s3, 0.0), s1);
        assert_eq!(morph(&s1, &s2, &s3, 0.5), s2);
        assert_eq!(morph(&s1, &s2, &s3, 1.0), s3);
    }

    #[test]
    fn morph_midpoints_interpolate_linearly() {
        let (s1, s2, s3) = (snap(0.0, 0.5), snap(0.4, 1.0), snap(0.8, 2.0));
        let quarter = morph(&s1, &s2, &s3, 0.25);
        assert!((quarter.decay - 0.2).abs() < 1e-6);
        assert!((quarter.size - 0.75).abs() < 1e-6);
        let three_quarters = morph(&s1, &s2, &s3, 0.75);
        assert!((three_quarters.decay - 0.6).abs() < 1e-6);
        assert!((three_quarters.size - 1.5).abs() < 1e-6);
    }

    #[test]
    fn two_snapshot_mode_holds_snapshot_two_past_half() {
        // 2-snapshot mode = caller passes s2 for s3.
        let (s1, s2) = (snap(0.1, 0.5), snap(0.5, 1.0));
        assert_eq!(morph(&s1, &s2, &s2, 0.75), s2);
        assert_eq!(morph(&s1, &s2, &s2, 1.0), s2);
    }

    #[test]
    fn morph_clamps_out_of_range_positions() {
        let (s1, s2, s3) = (snap(0.1, 0.5), snap(0.5, 1.0), snap(0.9, 2.0));
        assert_eq!(morph(&s1, &s2, &s3, -1.0), s1);
        assert_eq!(morph(&s1, &s2, &s3, 2.0), s3);
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p reverberb snapshot`
Expected: FAIL to compile — `morph` not found.

- [ ] **Step 3: Implement lerp and morph**

Insert above the tests module in `reverberb/src/snapshot.rs`:

```rust
/// Field-by-field linear interpolation between two snapshot value sets.
pub fn lerp(a: &PlateParams, b: &PlateParams, t: f32) -> PlateParams {
    let f = |a: f32, b: f32| a + (b - a) * t;
    PlateParams {
        decay: f(a.decay, b.decay),
        damping: f(a.damping, b.damping),
        predelay_ms: f(a.predelay_ms, b.predelay_ms),
        low_cut_hz: f(a.low_cut_hz, b.low_cut_hz),
        diffusion: f(a.diffusion, b.diffusion),
        mod_depth: f(a.mod_depth, b.mod_depth),
        mod_rate_hz: f(a.mod_rate_hz, b.mod_rate_hz),
        width: f(a.width, b.width),
        input_high_cut_hz: f(a.input_high_cut_hz, b.input_high_cut_hz),
        freeze: f(a.freeze, b.freeze),
        size: f(a.size, b.size),
    }
}

/// Fixed 3-segment morph across the snapshots (see module docs).
pub fn morph(s1: &PlateParams, s2: &PlateParams, s3: &PlateParams, t: f32) -> PlateParams {
    let t = t.clamp(0.0, 1.0);
    if t <= 0.5 {
        lerp(s1, s2, t * 2.0)
    } else {
        lerp(s2, s3, (t - 0.5) * 2.0)
    }
}
```

Add `pub mod snapshot;` to `reverberb/src/lib.rs`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p reverberb snapshot`
Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add reverberb/src/snapshot.rs reverberb/src/lib.rs
git commit -m "feat: fixed 3-segment snapshot morph"
```

---

### Task 5: `params.rs` — 36 host params + persisted snapshot count (+ editor stub)

**Files:**
- Create: `reverberb/src/params.rs`, `reverberb/src/editor.rs` (stub — only `default_state()` and a `create()` returning `None`; Task 7 fills it in)
- Modify: `reverberb/src/lib.rs` — add `pub mod editor;` and `pub mod params;`

**Interfaces:**
- Consumes: `dsp::{self, PlateParams}`, `snapshot` is not needed here; `editor::default_state()` from the stub.
- Produces: `pub struct SnapshotParams` (11 `FloatParam`s, field names `decay, damping, predelay, low_cut, diffusion, mod_depth, mod_rate, width, input_high_cut, freeze, size`) with `values() -> PlateParams` and `param_refs() -> [&FloatParam; 11]`; `pub struct ReverberbParams` with fields `editor_state: Arc<ViziaState>`, `snapshot_count: Arc<AtomicU32>`, `mix`, `output_gain`, `morph` (`FloatParam`s), `p1`/`p2`/`p3: SnapshotParams`, and `snapshot(i: usize) -> &SnapshotParams`. Task 6 (process) and Task 7 (editor) consume all of these.

- [ ] **Step 1: Write the editor stub**

Create `reverberb/src/editor.rs`:

```rust
//! Plugin GUI. Stub until the editor task: real vizia layout lands there.

use nih_plug::prelude::Editor;
use nih_plug_vizia::ViziaState;
use std::sync::Arc;

use crate::params::ReverberbParams;

pub(crate) fn default_state() -> Arc<ViziaState> {
    ViziaState::new(|| (860, 480))
}

pub(crate) fn create(
    _params: Arc<ReverberbParams>,
    _editor_state: Arc<ViziaState>,
) -> Option<Box<dyn Editor>> {
    None
}
```

- [ ] **Step 2: Write the failing test**

Create `reverberb/src/params.rs` with just the test scaffolding at the bottom (the test drives the whole file):

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use nih_plug::prelude::Params as _;

    #[test]
    fn param_ids_match_spec() {
        let p = ReverberbParams::default();
        let ids: Vec<String> = p.param_map().into_iter().map(|(id, _, _)| id).collect();
        assert_eq!(ids.len(), 36, "expected 36 host params, got {ids:?}");
        let mut expected = vec![
            "mix".to_string(),
            "output_gain".to_string(),
            "morph".to_string(),
        ];
        for n in 1..=3 {
            for name in [
                "decay",
                "damping",
                "predelay",
                "low_cut",
                "diffusion",
                "mod_depth",
                "mod_rate",
                "width",
                "input_high_cut",
                "freeze",
                "size",
            ] {
                expected.push(format!("p{n}_{name}"));
            }
        }
        for id in &expected {
            assert!(ids.contains(id), "missing param id {id}; have {ids:?}");
        }
    }

    #[test]
    fn snapshot_values_round_trip_defaults() {
        let p = ReverberbParams::default();
        assert_eq!(p.p1.values(), crate::dsp::PlateParams::default());
        assert_eq!(p.snapshot(2).values(), p.p3.values());
    }
}
```

Add to `reverberb/src/lib.rs` (order matters for readability, not compilation):

```rust
pub mod editor;
pub mod params;
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cargo test -p reverberb params`
Expected: FAIL to compile — `ReverberbParams` not found.

- [ ] **Step 4: Implement the params structs**

Insert above the tests module in `reverberb/src/params.rs`:

```rust
//! Host-facing parameters: 2 global (mix, output gain) + 1 morph + 3 snapshots x 11
//! character params = 36. Snapshot params are raw (unsmoothed) values — the effective
//! value fed to the DSP is the morph-weighted lerp, smoothed by standalone smoothers in
//! lib.rs. Defaults match `PlateParams::default()` so snapshot 1 out of the box sounds
//! like the original vst-host demo reverb.

use nih_plug::prelude::*;
use nih_plug_vizia::ViziaState;
use std::sync::atomic::AtomicU32;
use std::sync::Arc;

use crate::dsp::{self, PlateParams};
use crate::editor;

/// The 11 character parameters of one snapshot. Instantiated three times with id
/// prefixes `p1`/`p2`/`p3`, giving host param IDs like `p1_decay`.
#[derive(Params)]
pub struct SnapshotParams {
    #[id = "decay"]
    pub decay: FloatParam,
    #[id = "damping"]
    pub damping: FloatParam,
    #[id = "predelay"]
    pub predelay: FloatParam,
    #[id = "low_cut"]
    pub low_cut: FloatParam,
    #[id = "diffusion"]
    pub diffusion: FloatParam,
    #[id = "mod_depth"]
    pub mod_depth: FloatParam,
    #[id = "mod_rate"]
    pub mod_rate: FloatParam,
    #[id = "width"]
    pub width: FloatParam,
    #[id = "input_high_cut"]
    pub input_high_cut: FloatParam,
    #[id = "freeze"]
    pub freeze: FloatParam,
    #[id = "size"]
    pub size: FloatParam,
}

impl Default for SnapshotParams {
    fn default() -> Self {
        Self {
            decay: FloatParam::new("Decay", 0.5, FloatRange::Linear { min: 0.0, max: 1.0 }),
            damping: FloatParam::new("Damping", 0.3, FloatRange::Linear { min: 0.0, max: 1.0 }),
            predelay: FloatParam::new(
                "Predelay",
                10.0,
                FloatRange::Skewed {
                    min: 0.0,
                    max: dsp::MAX_PREDELAY_MS,
                    factor: 0.5,
                },
            )
            .with_unit(" ms"),
            low_cut: FloatParam::new(
                "Low Cut",
                250.0,
                FloatRange::Skewed {
                    min: 20.0,
                    max: 1000.0,
                    factor: FloatRange::skew_factor(-1.0),
                },
            )
            .with_unit(" Hz"),
            diffusion: FloatParam::new(
                "Diffusion",
                0.75,
                FloatRange::Linear { min: 0.0, max: 1.0 },
            ),
            mod_depth: FloatParam::new(
                "Mod Depth",
                0.25,
                FloatRange::Linear { min: 0.0, max: 1.0 },
            ),
            mod_rate: FloatParam::new(
                "Mod Rate",
                0.9,
                FloatRange::Skewed {
                    min: 0.01,
                    max: 8.0,
                    factor: FloatRange::skew_factor(-1.0),
                },
            )
            .with_unit(" Hz"),
            width: FloatParam::new("Width", 1.0, FloatRange::Linear { min: 0.0, max: 2.0 }),
            input_high_cut: FloatParam::new(
                "Input High Cut",
                10_000.0,
                FloatRange::Skewed {
                    min: 1000.0,
                    max: 20_000.0,
                    factor: FloatRange::skew_factor(-1.0),
                },
            )
            .with_unit(" Hz"),
            freeze: FloatParam::new("Freeze", 0.0, FloatRange::Linear { min: 0.0, max: 1.0 }),
            size: FloatParam::new(
                "Size",
                1.0,
                FloatRange::Linear {
                    min: dsp::MIN_SIZE,
                    max: dsp::MAX_SIZE,
                },
            ),
        }
    }
}

impl SnapshotParams {
    /// Current raw (host-modulated, unsmoothed) values as a DSP value set.
    pub fn values(&self) -> PlateParams {
        PlateParams {
            decay: self.decay.value(),
            damping: self.damping.value(),
            predelay_ms: self.predelay.value(),
            low_cut_hz: self.low_cut.value(),
            diffusion: self.diffusion.value(),
            mod_depth: self.mod_depth.value(),
            mod_rate_hz: self.mod_rate.value(),
            width: self.width.value(),
            input_high_cut_hz: self.input_high_cut.value(),
            freeze: self.freeze.value(),
            size: self.size.value(),
        }
    }

    /// The 11 params in a fixed order — used by the editor's knob bank and snapshot copy.
    pub fn param_refs(&self) -> [&FloatParam; 11] {
        [
            &self.decay,
            &self.damping,
            &self.predelay,
            &self.low_cut,
            &self.diffusion,
            &self.mod_depth,
            &self.mod_rate,
            &self.width,
            &self.input_high_cut,
            &self.freeze,
            &self.size,
        ]
    }
}

#[derive(Params)]
pub struct ReverberbParams {
    /// Editor window state, saved with the preset.
    #[persist = "editor-state"]
    pub editor_state: Arc<ViziaState>,
    /// GUI-only, preset-persisted: number of active snapshots (2 or 3). Not a host param.
    #[persist = "snapshot-count"]
    pub snapshot_count: Arc<AtomicU32>,

    #[id = "mix"]
    pub mix: FloatParam,
    #[id = "output_gain"]
    pub output_gain: FloatParam,
    #[id = "morph"]
    pub morph: FloatParam,

    #[nested(id_prefix = "p1", group_name = "Snapshot 1")]
    pub p1: SnapshotParams,
    #[nested(id_prefix = "p2", group_name = "Snapshot 2")]
    pub p2: SnapshotParams,
    #[nested(id_prefix = "p3", group_name = "Snapshot 3")]
    pub p3: SnapshotParams,
}

impl Default for ReverberbParams {
    fn default() -> Self {
        Self {
            editor_state: editor::default_state(),
            snapshot_count: Arc::new(AtomicU32::new(2)),
            mix: FloatParam::new("Mix", 0.35, FloatRange::Linear { min: 0.0, max: 1.0 })
                .with_smoother(SmoothingStyle::Linear(20.0))
                .with_unit(" %")
                .with_value_to_string(formatters::v2s_f32_percentage(0))
                .with_string_to_value(formatters::s2v_f32_percentage()),
            output_gain: FloatParam::new(
                "Output Gain",
                util::db_to_gain(0.0),
                FloatRange::Skewed {
                    min: util::db_to_gain(-30.0),
                    max: util::db_to_gain(12.0),
                    factor: FloatRange::gain_skew_factor(-30.0, 12.0),
                },
            )
            .with_smoother(SmoothingStyle::Logarithmic(50.0))
            .with_unit(" dB")
            .with_value_to_string(formatters::v2s_f32_gain_to_db(2))
            .with_string_to_value(formatters::s2v_f32_gain_to_db()),
            morph: FloatParam::new("Morph", 0.0, FloatRange::Linear { min: 0.0, max: 1.0 }),
            p1: SnapshotParams::default(),
            p2: SnapshotParams::default(),
            p3: SnapshotParams::default(),
        }
    }
}

impl ReverberbParams {
    /// Snapshot by zero-based index (0..=2); used by the editor's tab switcher.
    pub fn snapshot(&self, i: usize) -> &SnapshotParams {
        match i {
            0 => &self.p1,
            1 => &self.p2,
            _ => &self.p3,
        }
    }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo test -p reverberb params`
Expected: 2 tests PASS. If `param_ids_match_spec` reports IDs like `p1decay` (no underscore), adjust `expected` generation is NOT the fix — the derive inserts the underscore (`foo_bar` per nih_plug docs); if it genuinely doesn't, change `id_prefix = "p1"` to `id_prefix = "p1_"`... verify against actual output before touching anything.

- [ ] **Step 6: Run `just check`, commit**

```bash
git add reverberb/src/params.rs reverberb/src/editor.rs reverberb/src/lib.rs
git commit -m "feat: 36 host params with nested snapshot structs and persisted snapshot count"
```

---

### Task 6: `lib.rs` — process() wiring (morph → smoothers → DSP)

**Files:**
- Modify: `reverberb/src/lib.rs` — replace the Task-1 placeholder wholesale with the real plugin

**Interfaces:**
- Consumes: `dsp::{PlateParams, PlateReverb}`, `snapshot::morph`, `params::ReverberbParams`, `editor::create`.
- Produces: the final `Reverberb` plugin struct. Task 7 only touches `editor.rs`; Task 8 consumes the bundled artifact.

- [ ] **Step 1: Write the failing test**

The morph-to-smoother pipeline is testable without a host. Append to `reverberb/src/lib.rs` (this drives the `EffSmoothers` type):

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smoothers_converge_to_morph_target() {
        let sr = 48_000.0;
        let smoothers = EffSmoothers::new();
        let start = dsp::PlateParams::default();
        smoothers.reset(&start);
        let target = dsp::PlateParams {
            size: 2.0,
            decay: 0.9,
            ..start
        };
        smoothers.set_targets(sr, &target);
        let mut last = start;
        // Longest constant is size at 200 ms -> converged well within one second.
        for _ in 0..(sr as usize) {
            last = smoothers.next();
        }
        assert!((last.size - 2.0).abs() < 1e-3, "size did not converge: {last:?}");
        assert!((last.decay - 0.9).abs() < 1e-3);
        // And the first smoothed step must not jump straight to the target.
        smoothers.reset(&start);
        smoothers.set_targets(sr, &target);
        let first = smoothers.next();
        assert!(first.size < 1.1, "size jumped instead of ramping: {first:?}");
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p reverberb smoothers_converge`
Expected: FAIL to compile — `EffSmoothers` not found.

- [ ] **Step 3: Replace lib.rs with the full plugin**

`reverberb/src/lib.rs` becomes (keep the tests module from step 1 at the bottom):

```rust
use nih_plug::prelude::*;
use std::sync::atomic::Ordering;
use std::sync::Arc;

pub mod dsp;
pub mod editor;
pub mod params;
pub mod snapshot;

use dsp::{PlateParams, PlateReverb};
use params::ReverberbParams;

/// Morph targets are recomputed at most this many samples apart; the per-param smoothers
/// turn those block-rate steps into per-sample ramps.
const MAX_BLOCK_SIZE: usize = 64;

/// One standalone smoother per character param. Each block the morph-weighted lerp of the
/// snapshots' raw values is set as the target; `next()` yields the per-sample effective
/// value set. A lerp of smoothly-changing inputs is itself smooth, so morphing adds no new
/// click risk on top of this.
struct EffSmoothers {
    decay: Smoother<f32>,
    damping: Smoother<f32>,
    predelay_ms: Smoother<f32>,
    low_cut_hz: Smoother<f32>,
    diffusion: Smoother<f32>,
    mod_depth: Smoother<f32>,
    mod_rate_hz: Smoother<f32>,
    width: Smoother<f32>,
    input_high_cut_hz: Smoother<f32>,
    freeze: Smoother<f32>,
    size: Smoother<f32>,
}

impl EffSmoothers {
    fn new() -> Self {
        let fast = || Smoother::new(SmoothingStyle::Linear(30.0));
        Self {
            decay: fast(),
            damping: fast(),
            low_cut_hz: fast(),
            diffusion: fast(),
            mod_depth: fast(),
            mod_rate_hz: fast(),
            width: fast(),
            input_high_cut_hz: fast(),
            // Freeze ramps the tank loop toward lossless; keep it gentle.
            freeze: Smoother::new(SmoothingStyle::Linear(100.0)),
            // Size and predelay sweep read taps through the delay buffers. The resulting
            // Doppler-style pitch glide is the plugin's accepted morph character; these
            // slow constants are what keep it musical (see the design spec).
            predelay_ms: Smoother::new(SmoothingStyle::Linear(100.0)),
            size: Smoother::new(SmoothingStyle::Linear(200.0)),
        }
    }

    fn set_targets(&self, sr: f32, t: &PlateParams) {
        self.decay.set_target(sr, t.decay);
        self.damping.set_target(sr, t.damping);
        self.predelay_ms.set_target(sr, t.predelay_ms);
        self.low_cut_hz.set_target(sr, t.low_cut_hz);
        self.diffusion.set_target(sr, t.diffusion);
        self.mod_depth.set_target(sr, t.mod_depth);
        self.mod_rate_hz.set_target(sr, t.mod_rate_hz);
        self.width.set_target(sr, t.width);
        self.input_high_cut_hz.set_target(sr, t.input_high_cut_hz);
        self.freeze.set_target(sr, t.freeze);
        self.size.set_target(sr, t.size);
    }

    fn reset(&self, t: &PlateParams) {
        self.decay.reset(t.decay);
        self.damping.reset(t.damping);
        self.predelay_ms.reset(t.predelay_ms);
        self.low_cut_hz.reset(t.low_cut_hz);
        self.diffusion.reset(t.diffusion);
        self.mod_depth.reset(t.mod_depth);
        self.mod_rate_hz.reset(t.mod_rate_hz);
        self.width.reset(t.width);
        self.input_high_cut_hz.reset(t.input_high_cut_hz);
        self.freeze.reset(t.freeze);
        self.size.reset(t.size);
    }

    fn next(&self) -> PlateParams {
        PlateParams {
            decay: self.decay.next(),
            damping: self.damping.next(),
            predelay_ms: self.predelay_ms.next(),
            low_cut_hz: self.low_cut_hz.next(),
            diffusion: self.diffusion.next(),
            mod_depth: self.mod_depth.next(),
            mod_rate_hz: self.mod_rate_hz.next(),
            width: self.width.next(),
            input_high_cut_hz: self.input_high_cut_hz.next(),
            freeze: self.freeze.next(),
            size: self.size.next(),
        }
    }
}

pub struct Reverberb {
    params: Arc<ReverberbParams>,
    reverb: PlateReverb,
    smoothers: EffSmoothers,
    sample_rate: f32,
}

impl Default for Reverberb {
    fn default() -> Self {
        Self {
            params: Arc::new(ReverberbParams::default()),
            reverb: PlateReverb::new(44_100.0),
            smoothers: EffSmoothers::new(),
            sample_rate: 44_100.0,
        }
    }
}

impl Reverberb {
    /// Morph-weighted target values for the current block. In 2-snapshot mode snapshot 3
    /// mirrors snapshot 2, so the morph param's meaning never depends on the GUI state.
    fn morph_targets(&self) -> PlateParams {
        let s1 = self.params.p1.values();
        let s2 = self.params.p2.values();
        let s3 = if self.params.snapshot_count.load(Ordering::Relaxed) >= 3 {
            self.params.p3.values()
        } else {
            s2
        };
        snapshot::morph(&s1, &s2, &s3, self.params.morph.value())
    }
}

impl Plugin for Reverberb {
    const NAME: &'static str = "Reverberb";
    const VENDOR: &'static str = "Helge Sverre Hessevik Liseth";
    const URL: &'static str = env!("CARGO_PKG_HOMEPAGE");
    const EMAIL: &'static str = "helge.sverre@gmail.com";
    const VERSION: &'static str = env!("CARGO_PKG_VERSION");

    const AUDIO_IO_LAYOUTS: &'static [AudioIOLayout] = &[AudioIOLayout {
        main_input_channels: NonZeroU32::new(2),
        main_output_channels: NonZeroU32::new(2),
        ..AudioIOLayout::const_default()
    }];

    const SAMPLE_ACCURATE_AUTOMATION: bool = true;

    type SysExMessage = ();
    type BackgroundTask = ();

    fn params(&self) -> Arc<dyn Params> {
        self.params.clone()
    }

    fn editor(&mut self, _async_executor: AsyncExecutor<Self>) -> Option<Box<dyn Editor>> {
        editor::create(self.params.clone(), self.params.editor_state.clone())
    }

    fn initialize(
        &mut self,
        _audio_io_layout: &AudioIOLayout,
        buffer_config: &BufferConfig,
        _context: &mut impl InitContext<Self>,
    ) -> bool {
        self.sample_rate = buffer_config.sample_rate;
        self.reverb = PlateReverb::new(self.sample_rate);
        self.smoothers.reset(&self.morph_targets());
        true
    }

    fn reset(&mut self) {
        self.reverb.reset();
        self.smoothers.reset(&self.morph_targets());
    }

    fn process(
        &mut self,
        buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        _context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        for (_, mut block) in buffer.iter_blocks(MAX_BLOCK_SIZE) {
            self.smoothers
                .set_targets(self.sample_rate, &self.morph_targets());
            for mut frame in block.iter_samples() {
                let eff = self.smoothers.next();
                let mix = self.params.mix.smoothed.next();
                let gain = self.params.output_gain.smoothed.next();
                let l = *frame.get_mut(0).unwrap();
                let r = *frame.get_mut(1).unwrap();
                let (wl, wr) = self.reverb.process_sample(l, r, &eff);
                *frame.get_mut(0).unwrap() = (l + (wl - l) * mix) * gain;
                *frame.get_mut(1).unwrap() = (r + (wr - r) * mix) * gain;
            }
        }

        // Freeze can hold a tail forever; never let the host suspend us on silence.
        ProcessStatus::KeepAlive
    }
}

impl ClapPlugin for Reverberb {
    const CLAP_ID: &'static str = "no.helgesverre.reverberb";
    const CLAP_DESCRIPTION: Option<&'static str> = Some("Morphing Dattorro plate reverb");
    const CLAP_MANUAL_URL: Option<&'static str> = Some(Self::URL);
    const CLAP_SUPPORT_URL: Option<&'static str> = None;
    const CLAP_FEATURES: &'static [ClapFeature] =
        &[ClapFeature::AudioEffect, ClapFeature::Stereo, ClapFeature::Reverb];
}

impl Vst3Plugin for Reverberb {
    const VST3_CLASS_ID: [u8; 16] = *b"ReverberbPlateFx";
    const VST3_SUBCATEGORIES: &'static [Vst3SubCategory] =
        &[Vst3SubCategory::Fx, Vst3SubCategory::Reverb];
}

nih_export_clap!(Reverberb);
nih_export_vst3!(Reverberb);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p reverberb`
Expected: all tests PASS (dsp 8, snapshot 4, params 2, lib 1).

- [ ] **Step 5: Bundle and `just check`, commit**

Run: `cargo xtask bundle reverberb --release && just check`
Expected: bundles cleanly; check green.

```bash
git add reverberb/src/lib.rs
git commit -m "feat: wire morph, effective-value smoothers, and mix into process()"
```

---

### Task 7: `editor.rs` — vizia GUI with snapshot tabs, copy menu, 2/3 toggle

**Files:**
- Modify: `reverberb/src/editor.rs` — replace the stub wholesale

**Interfaces:**
- Consumes: `ReverberbParams::{snapshot, snapshot_count, mix, output_gain, morph}`, `SnapshotParams::param_refs`, `editor_state`.
- Produces: `default_state()` (unchanged signature) and a real `create(params, editor_state) -> Option<Box<dyn Editor>>`. Nothing downstream consumes more.

This is a GUI task — no unit test; the verification step is compiling, bundling, and eyeballing in the test host (Task 8) / any DAW. Layout is deliberately plain per spec: tab row (1/2/3 + snapshot-count toggle), copy menu row, two rows of labeled `ParamSlider`s for the 11 character params bound to the active snapshot, bottom row with Morph / Mix / Output Gain.

- [ ] **Step 1: Implement the editor**

Replace `reverberb/src/editor.rs` with:

```rust
//! Plain, functional vizia editor (visual design is a deferred pass). One bank of 11
//! sliders bound to the active snapshot tab, plus Morph, Mix, and Output Gain. The
//! snapshot-count toggle (2/3) is GUI-only state persisted with the preset.

use nih_plug::prelude::{Editor, Param};
use nih_plug_vizia::vizia::prelude::*;
use nih_plug_vizia::widgets::{ParamSlider, RawParamEvent, ResizeHandle};
use nih_plug_vizia::{assets, create_vizia_editor, ViziaState, ViziaTheming};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use crate::params::{ReverberbParams, SnapshotParams};

/// Slider bank order + labels; one entry per snapshotted character param.
type Pick = fn(&SnapshotParams) -> &nih_plug::prelude::FloatParam;
fn knobs() -> [(&'static str, Pick); 11] {
    [
        ("Decay", |s| &s.decay),
        ("Damping", |s| &s.damping),
        ("Predelay", |s| &s.predelay),
        ("Low Cut", |s| &s.low_cut),
        ("Diffusion", |s| &s.diffusion),
        ("Mod Depth", |s| &s.mod_depth),
        ("Mod Rate", |s| &s.mod_rate),
        ("Width", |s| &s.width),
        ("In Hi Cut", |s| &s.input_high_cut),
        ("Freeze", |s| &s.freeze),
        ("Size", |s| &s.size),
    ]
}

#[derive(Lens)]
struct EditorData {
    params: Arc<ReverberbParams>,
    active_tab: usize,
    /// `Some(dst)` while the copy context menu for tab `dst` is open.
    copy_menu: Option<usize>,
    three_mode: bool,
}

enum EditorEvent {
    SelectTab(usize),
    OpenCopyMenu(usize),
    CloseCopyMenu,
    CopyFrom(usize),
    ToggleThreeMode,
}

impl Model for EditorData {
    fn event(&mut self, cx: &mut EventContext, event: &mut Event) {
        event.map(|e, _| match e {
            EditorEvent::SelectTab(i) => {
                self.active_tab = *i;
                self.copy_menu = None;
            }
            EditorEvent::OpenCopyMenu(i) => {
                // Right-click both selects the tab and opens its copy menu, so the copy
                // target is always the active snapshot.
                self.active_tab = *i;
                self.copy_menu = Some(*i);
            }
            EditorEvent::CloseCopyMenu => self.copy_menu = None,
            EditorEvent::CopyFrom(src) => {
                if let Some(dst) = self.copy_menu.take() {
                    copy_snapshot(cx, &self.params, *src, dst);
                }
            }
            EditorEvent::ToggleThreeMode => {
                self.three_mode = !self.three_mode;
                self.params
                    .snapshot_count
                    .store(if self.three_mode { 3 } else { 2 }, Ordering::Relaxed);
                self.copy_menu = None;
                if !self.three_mode && self.active_tab == 2 {
                    self.active_tab = 1;
                }
            }
        });
    }
}

/// Copy all 11 values of snapshot `src` into snapshot `dst`, as begin/set/end automation
/// gestures — exactly as if the user had dragged each knob to match.
fn copy_snapshot(cx: &mut EventContext, params: &ReverberbParams, src: usize, dst: usize) {
    if src == dst {
        return;
    }
    let (s, d) = (params.snapshot(src), params.snapshot(dst));
    for (sp, dp) in s.param_refs().into_iter().zip(d.param_refs()) {
        let v = sp.modulated_normalized_value();
        cx.emit(RawParamEvent::BeginSetParameter(dp.as_ptr()));
        cx.emit(RawParamEvent::SetParameterNormalized(dp.as_ptr(), v));
        cx.emit(RawParamEvent::EndSetParameter(dp.as_ptr()));
    }
}

pub(crate) fn default_state() -> Arc<ViziaState> {
    ViziaState::new(|| (860, 480))
}

pub(crate) fn create(
    params: Arc<ReverberbParams>,
    editor_state: Arc<ViziaState>,
) -> Option<Box<dyn Editor>> {
    create_vizia_editor(editor_state, ViziaTheming::Custom, move |cx, _| {
        assets::register_noto_sans_light(cx);

        EditorData {
            three_mode: params.snapshot_count.load(Ordering::Relaxed) >= 3,
            params: params.clone(),
            active_tab: 0,
            copy_menu: None,
        }
        .build(cx);

        VStack::new(cx, |cx| {
            Label::new(cx, "Reverberb")
                .font_size(24.0)
                .height(Pixels(36.0));

            // Snapshot tabs + 2/3-mode toggle.
            HStack::new(cx, |cx| {
                for i in 0..2usize {
                    tab_button(cx, i);
                }
                Binding::new(cx, EditorData::three_mode, |cx, three| {
                    if three.get(cx) {
                        tab_button(cx, 2);
                    }
                });
                Button::new(
                    cx,
                    |cx| cx.emit(EditorEvent::ToggleThreeMode),
                    |cx| {
                        Label::new(
                            cx,
                            EditorData::three_mode.map(|t| {
                                if *t {
                                    String::from("Snapshots: 3")
                                } else {
                                    String::from("Snapshots: 2")
                                }
                            }),
                        )
                    },
                )
                .left(Pixels(24.0));
            })
            .height(Pixels(32.0))
            .col_between(Pixels(4.0));

            // Copy context menu (opened by right-clicking a tab).
            Binding::new(cx, EditorData::copy_menu, |cx, menu| {
                if let Some(dst) = menu.get(cx) {
                    let three = EditorData::three_mode.get(cx);
                    HStack::new(cx, move |cx| {
                        Label::new(cx, &format!("Copy into {} from:", dst + 1));
                        let src_count = if three { 3 } else { 2 };
                        for src in (0..src_count).filter(|s| *s != dst) {
                            Button::new(
                                cx,
                                move |cx| cx.emit(EditorEvent::CopyFrom(src)),
                                move |cx| Label::new(cx, &format!("{}", src + 1)),
                            );
                        }
                        Button::new(
                            cx,
                            |cx| cx.emit(EditorEvent::CloseCopyMenu),
                            |cx| Label::new(cx, "cancel"),
                        );
                    })
                    .height(Pixels(28.0))
                    .col_between(Pixels(4.0));
                }
            });

            // The 11-param bank, bound to the active snapshot, in two rows.
            Binding::new(cx, EditorData::active_tab, |cx, tab| {
                let tab = tab.get(cx);
                for row in knobs().chunks(6) {
                    let row = row.to_vec();
                    HStack::new(cx, |cx| {
                        for (label, pick) in row {
                            VStack::new(cx, |cx| {
                                Label::new(cx, label).font_size(12.0);
                                ParamSlider::new(cx, EditorData::params, move |p| {
                                    pick(p.snapshot(tab))
                                })
                                .width(Pixels(120.0));
                            })
                            .row_between(Pixels(4.0))
                            .width(Auto);
                        }
                    })
                    .col_between(Pixels(12.0))
                    .top(Pixels(16.0))
                    .height(Auto);
                }
            });

            // Global row: Morph, Mix, Output Gain.
            HStack::new(cx, |cx| {
                type GPick = fn(&ReverberbParams) -> &nih_plug::prelude::FloatParam;
                let globals: [(&str, GPick); 3] = [
                    ("Morph", |p| &p.morph),
                    ("Mix", |p| &p.mix),
                    ("Output Gain", |p| &p.output_gain),
                ];
                for (label, pick) in globals {
                    VStack::new(cx, |cx| {
                        Label::new(cx, label).font_size(12.0);
                        ParamSlider::new(cx, EditorData::params, pick).width(Pixels(180.0));
                    })
                    .row_between(Pixels(4.0))
                    .width(Auto);
                }
            })
            .col_between(Pixels(24.0))
            .top(Pixels(24.0))
            .height(Auto);
        })
        .child_left(Pixels(16.0))
        .child_right(Pixels(16.0))
        .child_top(Pixels(8.0));

        ResizeHandle::new(cx);
    })
}

/// One snapshot tab button: click selects, right-click selects + opens the copy menu.
fn tab_button(cx: &mut Context, i: usize) {
    Button::new(
        cx,
        move |cx| cx.emit(EditorEvent::SelectTab(i)),
        move |cx| {
            Label::new(
                cx,
                EditorData::active_tab.map(move |t| {
                    if *t == i {
                        format!("[{}]", i + 1)
                    } else {
                        format!(" {} ", i + 1)
                    }
                }),
            )
        },
    )
    .on_mouse_down(move |cx, button| {
        if button == MouseButton::Right {
            cx.emit(EditorEvent::OpenCopyMenu(i));
        }
    });
}
```

Known API risk points and their fallbacks (verify against the vizia fork nih_plug pins — do NOT guess; read compiler errors):
- `.on_mouse_down(|cx, MouseButton|)`: if the fork's `ActionModifiers` doesn't expose it, fall back to a small extra `Button` labeled `"▾"` right of each tab emitting `OpenCopyMenu(i)`.
- `Lens::get(cx)` inside `Binding` closures: if `menu.get(cx)` doesn't exist use `menu.get_val(cx)` / dereference per the fork's Lens API.
- `Label::new(cx, lens.map(...))` with `String`: if it wants `&str`, map to a leaked static or use `Label::new(cx, "")` + `.text(lens)` — match whatever `gain_gui_vizia` era code does.

- [ ] **Step 2: Compile and bundle**

Run: `cargo clippy -p reverberb --all-targets -- -D warnings && cargo xtask bundle reverberb --release`
Expected: compiles clean; bundle succeeds.

- [ ] **Step 3: Smoke-test the editor opens**

If a CLAP/VST3 host is handy (Reaper, Bitwig), load `target/bundled/Reverberb.clap` and verify: editor opens, tabs 1/2 visible (3 hidden), toggle reveals tab 3, sliders move params, right-click on a tab shows the copy row, copy replicates values. Otherwise defer visual verification to Task 8's test host and note that in the commit message.

- [ ] **Step 4: `just check`, commit**

```bash
git add reverberb/src/editor.rs
git commit -m "feat: vizia editor with snapshot tabs, copy menu, and 2/3 toggle"
```

---

### Task 8: `test-host/` — egui host with cpal duplex + test signals

**Files:**
- Create: `test-host/Cargo.toml`, `test-host/src/main.rs`
- Modify: `Cargo.toml` (root) — add `"test-host"` to `members`
- Modify: `justfile` — add the `test-host` recipe

**Interfaces:**
- Consumes: the bundled `target/bundled/Reverberb.vst3`; the `vst3-host` crate at `../vst-host/vst3-host` relative to the repo root (i.e. path dep `../../vst-host/vst3-host` from `test-host/`).
- Produces: `just test-host` → bundles the plugin and launches the host.

Key facts about `vst3-host` 0.6 this code is written against (verified from its source):
- Features: enable `egui-widgets` (pulls `egui 0.4` line — actually `egui = "0.34"`, `raw-window-handle = "0.6"`). `cpal-backend` not needed (we own the streams) but harmless; default features are fine.
- `Vst3Host::builder().sample_rate(f64).block_size(usize).input_channels(2).output_channels(2).build()?` then `host.load_plugin(path)? -> Plugin`. Sample rate/block size are locked in at load.
- `Plugin` is `Send`, not `Sync`; `plugin.start_processing()?` once (idempotent), then `plugin.process_audio(&mut AudioBuffers)?` per block. `AudioBuffers { inputs: Vec<Vec<f32>>, outputs: Vec<Vec<f32>>, sample_rate: f64, block_size: usize }` — planar f32, `[channel][sample]`; cpal is interleaved so we de/re-interleave.
- `EmbeddedEditor::embed(Arc<Mutex<Plugin>>, RawWindowHandle, EditorRect)` — macOS main-thread only, AppKit handle, `raw-window-handle 0.6` via `eframe::Frame::window_handle()`. Call `editor.set_rect(...)` every frame. `plugin.has_editor()`, `plugin.get_editor_size() -> Option<(i32,i32)>`.
- Because `EmbeddedEditor` needs `Arc<Mutex<Plugin>>`, the audio callback uses `try_lock` (skip the block if the GUI briefly holds it) instead of vst3-host's lock-free `RealtimePluginRunner` (which would need to own the `Plugin`). Fine for a test host.
- cpal 0.18: `StreamConfig { channels, sample_rate: <u32>, buffer_size }`, `build_*_stream(&cfg, data_fn, err_fn, None)` (4th arg = timeout).

- [ ] **Step 1: Write the crate**

`test-host/Cargo.toml`:

```toml
[package]
name = "test-host"
version = "0.1.0"
edition = "2021"
license = "GPL-3.0-or-later"
publish = false

[dependencies]
vst3-host = { path = "../../vst-host/vst3-host", features = ["egui-widgets"] }
eframe = "0.34"
raw-window-handle = "0.6"
cpal = "0.18"
rtrb = "0.3"
```

`test-host/src/main.rs`:

```rust
//! Standalone test host for Reverberb: loads the bundled VST3 via the vst3-host crate,
//! runs it in a cpal duplex chain (separate input+output streams bridged by an SPSC
//! ring — cpal has no duplex streams), and embeds the plugin's native editor in an egui
//! window. The reverb input switches at runtime between built-in deterministic test
//! signals and live system input.

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use eframe::egui;
use raw_window_handle::HasWindowHandle;
use vst3_host::audio::AudioBuffers;
use vst3_host::{EditorRect, EmbeddedEditor, Plugin, Vst3Host};

const SAMPLE_RATE: f64 = 48_000.0;
const BLOCK: usize = 512;

#[derive(Clone, Copy, PartialEq)]
enum Source {
    Impulse,
    NoiseBurst,
    Pluck,
    LiveInput,
}

impl Source {
    fn from_u8(v: u8) -> Self {
        match v {
            0 => Source::Impulse,
            1 => Source::NoiseBurst,
            2 => Source::Pluck,
            _ => Source::LiveInput,
        }
    }
    fn to_u8(self) -> u8 {
        match self {
            Source::Impulse => 0,
            Source::NoiseBurst => 1,
            Source::Pluck => 2,
            Source::LiveInput => 3,
        }
    }
}

/// Deterministic, allocation-free looping test signals (runs on the audio thread).
struct TestSignal {
    t: usize,
    rng: u32,
}

impl TestSignal {
    fn new() -> Self {
        Self { t: 0, rng: 0x1234_5678 }
    }

    fn white(&mut self) -> f32 {
        self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.rng >> 8) as f32 / (1 << 24) as f32 * 2.0 - 1.0
    }

    /// One mono sample of the selected generator.
    fn next(&mut self, sr: f32, source: Source) -> f32 {
        let out = match source {
            // A single-sample click every second: the raw impulse response.
            Source::Impulse => {
                if self.t % sr as usize == 0 {
                    1.0
                } else {
                    0.0
                }
            }
            // 50 ms of noise every 1.5 s: broadband excitation for the tail character.
            Source::NoiseBurst => {
                if self.t % (1.5 * sr) as usize < (0.05 * sr) as usize {
                    0.5 * self.white()
                } else {
                    0.0
                }
            }
            // An exponentially decaying two-partial tone every 1.2 s.
            Source::Pluck => {
                let t = (self.t % (1.2 * sr) as usize) as f32 / sr;
                let ph = std::f32::consts::TAU * 220.0 * t;
                0.4 * (-t / 0.3).exp() * (ph.sin() + 0.5 * (2.0 * ph).sin())
            }
            Source::LiveInput => 0.0, // fed from the input ring, not the generator
        };
        self.t += 1;
        out
    }
}

struct AudioEngine {
    _input_stream: Option<cpal::Stream>,
    _output_stream: cpal::Stream,
}

fn start_audio(
    plugin: Arc<Mutex<Plugin>>,
    source: Arc<AtomicU8>,
) -> Result<AudioEngine, String> {
    let host = cpal::default_host();

    // Live input -> SPSC ring -> output callback. On under-run the plugin gets silence.
    let (mut prod, mut cons) = rtrb::RingBuffer::<f32>::new(SAMPLE_RATE as usize * 2);

    let input_stream = host.default_input_device().and_then(|dev| {
        let in_ch = dev.default_input_config().ok()?.channels() as usize;
        let cfg = cpal::StreamConfig {
            channels: in_ch as u16,
            sample_rate: SAMPLE_RATE as u32,
            buffer_size: cpal::BufferSize::Default,
        };
        let stream = dev
            .build_input_stream(
                &cfg,
                move |data: &[f32], _: &_| {
                    // Up/down-mix whatever the device gives us to interleaved stereo.
                    for frame in data.chunks(in_ch) {
                        let l = frame[0];
                        let r = frame[1.min(in_ch - 1)];
                        let _ = prod.push(l);
                        let _ = prod.push(r);
                    }
                },
                |e| eprintln!("input stream error: {e}"),
                None,
            )
            .map_err(|e| eprintln!("live input unavailable: {e}"))
            .ok()?;
        stream.play().ok()?;
        Some(stream)
    });
    if input_stream.is_none() {
        eprintln!("no live input device; the Live Input source will be silent");
    }

    let out_dev = host
        .default_output_device()
        .ok_or("no output device".to_string())?;
    let cfg = cpal::StreamConfig {
        channels: 2,
        sample_rate: SAMPLE_RATE as u32,
        buffer_size: cpal::BufferSize::Default,
    };
    let mut gen = TestSignal::new();
    let mut scratch = AudioBuffers::new(2, 2, BLOCK, SAMPLE_RATE);
    let output_stream = out_dev
        .build_output_stream(
            &cfg,
            move |data: &mut [f32], _: &_| {
                data.fill(0.0);
                // The GUI may briefly hold the plugin (embed, resize); skip the block
                // rather than blocking the audio thread.
                let Ok(mut plugin) = plugin.try_lock() else {
                    return;
                };
                let src = Source::from_u8(source.load(Ordering::Relaxed));
                let frames_total = data.len() / 2;
                let mut done = 0;
                while done < frames_total {
                    let frames = (frames_total - done).min(BLOCK);
                    for ch in scratch.inputs.iter_mut().chain(scratch.outputs.iter_mut()) {
                        ch.resize(frames, 0.0);
                        ch.fill(0.0);
                    }
                    scratch.block_size = frames;
                    for i in 0..frames {
                        let (l, r) = match src {
                            Source::LiveInput => (
                                cons.pop().unwrap_or(0.0),
                                cons.pop().unwrap_or(0.0),
                            ),
                            _ => {
                                let s = gen.next(SAMPLE_RATE as f32, src);
                                (s, s)
                            }
                        };
                        scratch.inputs[0][i] = l;
                        scratch.inputs[1][i] = r;
                    }
                    if plugin.process_audio(&mut scratch).is_ok() {
                        for i in 0..frames {
                            data[(done + i) * 2] = scratch.outputs[0][i];
                            data[(done + i) * 2 + 1] = scratch.outputs[1][i];
                        }
                    }
                    done += frames;
                }
            },
            |e| eprintln!("output stream error: {e}"),
            None,
        )
        .map_err(|e| e.to_string())?;
    output_stream.play().map_err(|e| e.to_string())?;

    Ok(AudioEngine {
        _input_stream: input_stream,
        _output_stream: output_stream,
    })
}

struct App {
    plugin: Arc<Mutex<Plugin>>,
    source: Arc<AtomicU8>,
    editor: Option<EmbeddedEditor>,
    editor_size: (i32, i32),
    tried_embed: bool,
    error: Option<String>,
    _audio: AudioEngine,
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("controls").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label("Input:");
                let cur = Source::from_u8(self.source.load(Ordering::Relaxed));
                for (label, s) in [
                    ("Impulse", Source::Impulse),
                    ("Noise burst", Source::NoiseBurst),
                    ("Pluck", Source::Pluck),
                    ("Live input", Source::LiveInput),
                ] {
                    if ui.selectable_label(cur == s, label).clicked() {
                        self.source.store(s.to_u8(), Ordering::Relaxed);
                    }
                }
                if let Some(err) = &self.error {
                    ui.colored_label(egui::Color32::RED, err);
                }
            });
        });
        egui::CentralPanel::default().show(ctx, |ui| {
            let (rect, _) = ui.allocate_exact_size(
                egui::vec2(self.editor_size.0 as f32, self.editor_size.1 as f32),
                egui::Sense::hover(),
            );
            let editor_rect = EditorRect {
                x: rect.min.x,
                y: rect.min.y,
                width: rect.width(),
                height: rect.height(),
            };
            if !self.tried_embed {
                self.tried_embed = true;
                match frame.window_handle() {
                    Ok(h) => {
                        match EmbeddedEditor::embed(self.plugin.clone(), h.as_raw(), editor_rect)
                        {
                            Ok(e) => self.editor = Some(e),
                            Err(e) => self.error = Some(format!("editor embed failed: {e}")),
                        }
                    }
                    Err(e) => self.error = Some(format!("no window handle: {e:?}")),
                }
            }
            if let Some(editor) = &self.editor {
                editor.set_rect(editor_rect);
            }
        });
        ctx.request_repaint();
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "target/bundled/Reverberb.vst3".to_string());

    let mut host = Vst3Host::builder()
        .sample_rate(SAMPLE_RATE)
        .block_size(BLOCK)
        .input_channels(2)
        .output_channels(2)
        .build()?;
    let mut plugin = host.load_plugin(&path)?;
    let editor_size = plugin.get_editor_size().unwrap_or((860, 480));
    plugin.start_processing()?;

    let plugin = Arc::new(Mutex::new(plugin));
    let source = Arc::new(AtomicU8::new(Source::Impulse.to_u8()));
    let audio = start_audio(plugin.clone(), source.clone())?;

    let size = [editor_size.0 as f32 + 40.0, editor_size.1 as f32 + 100.0];
    eframe::run_native(
        "Reverberb Test Host",
        eframe::NativeOptions {
            viewport: egui::ViewportBuilder::default().with_inner_size(size),
            ..Default::default()
        },
        Box::new(move |_cc| {
            Ok(Box::new(App {
                plugin,
                source,
                editor: None,
                editor_size,
                tried_embed: false,
                error: None,
                _audio: audio,
            }))
        }),
    )
    .map_err(|e| format!("eframe: {e}"))?;
    Ok(())
}
```

Adjust to compiler reality where the vst3-host / cpal 0.18 / eframe 0.34 signatures differ in detail (exact closure arg types, `SampleRate` newtype vs u32, builder method names) — the structure above is the contract; read `~/code/vst-host/vst3-host/examples/embedded_editor.rs` and `src/playback.rs` when in doubt.

Root `Cargo.toml`: change members to `["reverberb", "xtask", "test-host"]`.

Append to `justfile`:

```just
# Rebuild, bundle, and launch the test host against the fresh build.
test-host: bundle
    cargo run -p test-host --release -- target/bundled/Reverberb.vst3
```

- [ ] **Step 2: Compile**

Run: `cargo clippy -p test-host --all-targets -- -D warnings`
Expected: clean after fixing any signature drift noted above.

- [ ] **Step 3: Run the test host end-to-end**

Run: `just test-host`
Expected: window opens with the source selector; the plugin editor appears embedded; Impulse mode produces an audible click + reverb tail once per second. Switch sources; drag Decay/Size/Freeze on tab 1 and hear the change. If no audio hardware is available in the environment, verify the binary at least loads the plugin (`cargo run -p test-host --release -- target/bundled/Reverberb.vst3` prints a stream error rather than panicking) and flag manual listening as pending for Helge.

- [ ] **Step 4: `just check`, commit**

```bash
git add test-host Cargo.toml justfile
git commit -m "feat: standalone egui test host with cpal duplex and test signals"
```

---

### Task 9: README + final verification

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write the README**

```markdown
# Reverberb

A CLAP + VST3 plate reverb (Dattorro / Griesinger figure-of-eight topology) with a
twist: every character parameter exists as three snapshots, and a single **Morph** knob
crossfades between them — one instance holds up to three reverb characters and glides
between them under automation.

Morphing **Size**/**Predelay** sweeps real delay-line read taps, so it Doppler
pitch-glides the sustaining tail. That is the intended character, not a bug.

## Parameters

- **Global:** Mix, Output Gain, Morph (0–0.5 = snapshot 1→2, 0.5–1 = 2→3).
- **Per snapshot (×3):** Decay, Damping, Predelay, Low Cut, Diffusion, Mod Depth,
  Mod Rate, Width, Input High Cut, Freeze, Size.
- The 2-vs-3 snapshot switch lives in the GUI and is saved with the preset; it is not a
  host parameter, and morph automation means the same thing in both modes.

## Building

```sh
just check       # fmt + clippy + tests
just bundle      # -> target/bundled/Reverberb.{vst3,clap}
just test-host   # bundle, then launch the standalone test host (needs ~/code/vst-host checked out)
```

The test host feeds the plugin a looping impulse / noise burst / plucked tone, or live
system input, and embeds the plugin's own editor (macOS).

## License

GPL-3.0-or-later (nih-plug's VST3 wrapper requires GPL compatibility).
```

- [ ] **Step 2: Full verification pass**

Run, in order, confirming each:

```sh
just check                                  # green
cargo xtask bundle reverberb --release      # Reverberb.vst3 + Reverberb.clap produced
just test-host                              # manual listening: impulse tail, morph glide, freeze
```

Manual listening checklist in the test host (spec's accepted porting-fidelity check):
tab 1 defaults sound like a plate; Decay/Damping/Size behave; Freeze at 1.0 holds the
tail indefinitely; set up two contrasting snapshots and sweep Morph — expect the
documented pitch-glide on Size differences, no clicks or blowups.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: README with build instructions and morph character notes"
```

---

## Self-review (done while writing this plan)

- **Spec coverage:** DSP port + generalized params (Tasks 2–3), morph mechanics + automation safety via block-target + standalone smoothers (Tasks 4, 6), 36 host params with exact IDs + persisted snapshot count (Task 5), max-length derivation for size/mod_depth/predelay (Task 3 `tank_cap` + bounds test), freeze macro with stability invariant (Task 3 + freeze test), GUI tab switcher / copy menu / 2-3 toggle (Task 7), test host with signal generator + live input via own duplex streams (Task 8), `just check`/`just test-host` (Tasks 1, 8), README (Task 9). Deferred per spec: skin design, Delayay, numerical oracle, AU.
- **Open question resolved:** Doppler glide accepted as character (header of this plan); smoothing constants 200 ms (size) / 100 ms (predelay) documented in `EffSmoothers::new`.
- **Type consistency:** `PlateParams` field names are used identically in `dsp.rs`, `snapshot.rs` (lerp/morph), `params.rs` (`values()`), and `lib.rs` (`EffSmoothers`); `param_refs()` order matches the editor's `knobs()` order (both fixed arrays of 11); `snapshot(i)` is 0-based everywhere.
- **Known API risks flagged inline, with fallbacks:** vizia `on_mouse_down` / `Label` lens / `Lens::get` (Task 7), cpal 0.18 + vst3-host signature drift (Task 8), `id_prefix` underscore behavior (Task 5 test catches it).
