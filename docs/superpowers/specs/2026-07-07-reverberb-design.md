# Reverberb — Design

## Summary

A CLAP + VST3 plate reverb plugin, porting the working Dattorro plate reverb DSP out of
`~/code/vst-host/vst3-host/examples/dsp/mod.rs` (built for that project's trance demo) into a
standalone Rust plugin using `nih_plug` + `nih_plug_vizia`. Distinguishing feature: every
"character" parameter has three snapshot variants (1/2/3) and a single Morph knob crossfades
between them, so one plugin instance can hold up to three full reverb characters and glide
between them under automation.

This is a fresh, standalone repo (`~/code/reverberb`), independent of `vst-host`. `vst-host`
itself is untouched — only its DSP module is read as reference/source material to port from.

Delayay (the existing bare CLAP/C delay skeleton) is an intentional non-goal here — it gets
revisited later as a second pass reusing this repo's architecture and test harness.

## Source material

`vst-host/vst3-host/examples/dsp/mod.rs` already contains, as demo-only code (explicitly not
part of that crate's public library surface):

- `Delay` — circular buffer with integer (`tap`) and fractional-interpolated (`tap_frac`) reads.
- `Allpass` — Schroeder lattice allpass over a `Delay`, with a `process_mod` variant for
  modulated (fractional) read length.
- `PingPong` — tempo-synced stereo delay (reference only; not used here, relevant to a future
  Delayay pass).
- `PlateReverb` — the reverb itself: input diffusion (4 series allpasses), a two-branch
  figure-of-eight tank (Griesinger/Lexicon topology per Dattorro's 1997 JAES paper), each
  branch built from a modulated allpass, long delay, damping low-pass, second allpass, second
  long delay, cross-feeding the other branch; a 7-tap-per-side output matrix; wet-signal
  low-cut; and pre-delay.

We port `Delay`, `Allpass`, and `PlateReverb` into `reverberb/src/dsp.rs`, generalizing several
previously-hardcoded constants into live parameters (see below).

## Repo layout

```
reverberb/
├── reverberb/           # the plugin crate (cdylib), nih_plug
│   ├── src/
│   │   ├── lib.rs       # ClapPlugin + Vst3Plugin impl, process()
│   │   ├── dsp.rs       # ported Delay / Allpass / PlateReverb, generalized for params
│   │   ├── params.rs    # nih_plug Params struct, all 36 automatable params
│   │   ├── snapshot.rs  # per-snapshot value struct + morph interpolation
│   │   └── editor.rs    # nih_plug_vizia editor
│   └── Cargo.toml
├── xtask/               # nih_plug_xtask, `cargo xtask bundle reverberb --release`
├── test-host/           # standalone egui binary, depends on the vst3-host crate
├── docs/superpowers/specs/
├── justfile
└── Cargo.toml           # workspace root
```

License: `GPL-3.0-or-later` (nih-plug's VST3 wrapper requires GPL compatibility without a
commercial Steinberg license — matches the existing `monolizer` project's choice). Author/
vendor metadata matches `monolizer`'s `Cargo.toml` pattern (Helge Sverre Hessevik Liseth /
Helge Sverre).

Formats: both CLAP and VST3 from the same nih-plug codebase. VST3 is also what the test host
loads via `vst3-host`.

## Parameters

**Global (2, always live, not snapshotted):**

- `mix` — dry/wet blend, 0–1.
- `output_gain` — output trim, dB.

**Snapshotted (11 character params × 3 variants = 33), named `p{1,2,3}_<name>`:**

| Param | What it changes | Source in `PlateReverb` |
|---|---|---|
| `decay` | Tank feedback / decay time | existing `decay` field |
| `damping` | HF loss in the tank feedback loop | existing `damping` field |
| `predelay` (ms) | Gap before the reverb tail starts | existing fixed-length `predelay: Delay`, made param-driven (see below) |
| `low_cut` (Hz) | Wet-signal low cut, currently fixed ~250Hz | `wet_locut_coef` |
| `diffusion` | Scales all 4 input-diffusion allpass gains together (fixed 0.75/0.75/0.625/0.625 today) | `in_diffusion` gains |
| `mod_depth` | Tank LFO excursion (fixed ±12 samples today), max ±48 reference samples, sample-rate scaled — 0 = static/metallic, higher = lush/chorused | `excursion` |
| `mod_rate` | Tank LFO speed (fixed ~0.9Hz today) | `lfo_inc` |
| `width` | Stereo width of the wet signal only (new M/S stage, doesn't exist today) | new |
| `input_high_cut` (Hz) | Pre-tank input low-pass (fixed 10kHz today) — darkens/brightens the whole tail | `in_lp_coef` |
| `freeze` | Continuous 0–1 "freeze amount": a macro over the tank loop — gates the input feed while driving effective loop gain toward 1.0 and effective damping toward 0 (see Morph mechanics) | new, built on existing tank feedback path |
| `size` | Scales the tank's delay-line lengths (currently fixed constants: 4453/4217/3720/3163 etc.) *and* the 7-per-side output tap offsets by the same factor, 0.5x–2.0x of the paper's reference lengths — small plate ↔ huge hall | `tank_d1`, `tank_d2`, `tank_ap`, `mod_ap` lengths; `taps_l`/`taps_r` offsets |

**Morph (1):** 0–1, always interpreted as a fixed 3-segment mapping regardless of the active
snapshot count: 0–0.5 lerps snapshot 1→2, 0.5–1 lerps 2→3. In 2-snapshot mode, snapshot 3
mirrors snapshot 2, so morph values above 0.5 simply hold snapshot 2's sound. This keeps the
Morph host param's meaning independent of the GUI-only snapshot-count state — a morph
automation lane or shared preset denotes the same interpolation position in either mode, and
toggling 2↔3 never re-maps existing automation or causes a jump (only whether the 2→3
segment has distinct content changes).

**Total automatable host params: 36** (2 global + 33 snapshotted + 1 morph).

**Not a host param — GUI-only, persisted with the preset via nih-plug's `#[persist]` state:**
active snapshot count (2 or 3).

## Morph mechanics & automation safety

Every snapshotted param already needs a per-param smoother to make raw automation click-free
(this was true even before morphing). Morphing composes with that for free: each processing
block, the *effective* value of each of the 11 character params is computed as the
morph-weighted lerp across the active snapshots' raw values, and that effective value is fed
into the same smoother the param would have used anyway. A lerp of smoothly-changing inputs is
itself smooth, so no new category of audio-thread risk is introduced by morphing — it's the
existing per-param smoothing plan, just fed a computed target instead of a single automated
target.

Three params need special handling beyond a plain coefficient smoother, each already required
independent of morphing:

- **Predelay / Size** — both change a *read offset* into a delay buffer, not just a
  coefficient. To support this without allocating on the audio thread, every affected `Delay`
  (`predelay`, `tank_d1`, `tank_d2`, `tank_ap`'s internal delay, `mod_ap`'s internal delay) is
  pre-allocated at a derived max length up front:
  `size_max (2.0) × sample-rate-scaled reference length + max LFO excursion (±48 reference
  samples, sample-rate scaled) + 1 sample interpolation guard` for the tank lines, and 250ms
  for predelay. (The original `Allpass::new` only adds +64 samples of headroom, sized for the
  old fixed ±12 excursion — not enough once `size` and `mod_depth` are live params; `Delay::tap`
  debug-asserts on out-of-range offsets and `tap_frac` silently clamps in release, so an
  under-derived bound would quietly cap the size range below what the knob claims.) All reads
  go via the existing `tap_frac` fractional-interpolation path at a smoothed, continuously-
  varying offset — the same technique the original code already uses for the tank's LFO
  excursion wobble, just applied more broadly and driven by a param instead of an LFO. The
  7-per-side output tap offsets (`taps_l`/`taps_r`) scale by the same size factor as the delay
  lines they read from, read via `tap_frac` at smoothed scaled offsets, so the early-reflection
  pattern keeps tracking the room size and taps always stay inside each line's effective
  length.
- **Freeze** — a macro over three tank-loop quantities, driven by the single continuous 0–1
  freeze amount: the input-feed gain lerps 1→0, effective loop decay lerps from the snapshot's
  decay value →1.0 (lifting the existing 0.98 decay clamp only inside the freeze path), and
  effective damping lerps →0, so the fully-frozen tank is genuinely lossless. Gating the input
  feed alone would not freeze anything — decay (clamped ≤0.98) and the damping low-pass keep
  draining the tail. Stability invariant: the input-feed gain must reach 0 before loop gain
  reaches 1.0, so total energy stays bounded at every intermediate freeze value — and, since
  freeze is itself snapshotted and morphable, at every intermediate morph position between a
  frozen and an unfrozen snapshot. Because freeze remains one continuous param, it smooths and
  morphs exactly like any other, with no special-cased discontinuity.

## GUI (nih_plug_vizia)

Visual design/skin is explicitly deferred to a follow-up pass — this ships a plain, functional
layout: one bank of 11 knobs for the character params, plus Mix, Output Gain, and Morph.

Snapshot switching works as a tab switcher, not three duplicate panels: three buttons labeled
1/2/3 (2/3 depending on the active-snapshot-count mode) select which underlying `p{n}_*` params
the single knob bank is currently bound to and displaying. Snapshot 1 is the default view — a
user who never touches snapshots 2/3 or Morph experiences it as an ordinary single-scene
reverb with no extra complexity surfaced.

Right-clicking a snapshot tab button opens a small context menu: "Copy from 1 / 2 / 3" (menu
excludes the tab you right-clicked on) — copies that snapshot's 11 values into the currently
active one, applied exactly as if the user had dragged each knob to match.

A separate small control (not a host param) toggles between 2 and 3 active snapshots; this is
part of the patch/preset, set while sound-designing, not something ridden live.

## Test host

A standalone egui binary (`test-host/`), independent of the plugin's own vizia editor —
same relationship any real DAW has to a hosted plugin's GUI. It depends on the `vst3-host`
crate (path or git dependency on the local `~/code/vst-host` repo) to:

- Discover/load the freshly-bundled `Reverberb.vst3`.
- Embed the plugin's native editor as a child view via `vst3-host`'s existing `EmbeddedEditor`
  (egui-widgets feature, macOS).

`vst3-host`'s realtime entry points are output-only (`play`) or live-capture duplex
(`play_with_input`); its signal-generator abstraction only feeds the offline WAV renderer. So
test-host owns its own duplex cpal stream and calls the plugin's realtime processor directly,
with an input-source enum (test-signal generator variants vs. captured live input) selected
via an atomic flag — rather than relying on `vst3-host`'s playback helpers.

Audio source is switchable at runtime between two modes:

- **Built-in test signal generator** — a looping impulse click, a short noise burst, and a
  plucked tone, for a deterministic, self-contained sanity check of the impulse response and
  tail character.
- **Live input passthrough** — routes the default system input device through the plugin, for
  playing/singing through it like a real unit.

## Testing

- Unit tests on the ported DSP: no NaN/Inf in output, impulse response actually decays over
  time, decay/damping/size/predelay stay well-behaved (no divide-by-zero, no runaway feedback)
  across their full param range. No numerical oracle diff against the original `vst-host` demo
  render — manual A/B listening in the test host is the accepted check for porting fidelity.
- `just check` — fmt-check + clippy + `cargo test`, mirroring the convention already used in
  `vst-host` and `delayay`.
- `just test-host` — rebuilds, bundles (via xtask), and launches the test host pointed at the
  fresh build, in one step.

## Non-goals for this pass

- Visual/skin design ("quirky but usable" personality) — deferred to a dedicated design pass
  after DSP, params, and build chain are solid.
- Delayay rewrite — a future second pass, reusing this repo's test harness and architecture
  patterns, not part of this spec.
- A numerical regression oracle against the original demo DSP — explicitly declined; manual
  listening is the check.
- AU (Audio Unit) packaging — CLAP + VST3 only for now.

## Deferred / Open Questions

### From 2026-07-07 review

- **Size/predelay morphing is a Doppler pitch-glide — accept as character, or engineer away?**
  Morphing between a small-plate and huge-hall snapshot sweeps the tank read offsets across
  thousands of samples, and a moving fractional read tap pitch-shifts everything in the line —
  the sustaining tail audibly dives or rises for the duration of the sweep. The LFO-excursion
  precedent the spec cites is ±12 samples at ~0.9Hz, two to three orders of magnitude smaller;
  `tap_frac` is memory-safe at any offset but does not address audio quality. Decide before
  DSP work locks in the single-tap read architecture: either explicitly accept the Doppler
  glide as the plugin's morph character (with a slow, documented smoothing time-constant for
  size/predelay), or specify dual-tap crossfade reads for size changes. (adversarial review,
  P1)
