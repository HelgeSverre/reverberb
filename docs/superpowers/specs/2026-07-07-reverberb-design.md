# Reverberb — Design

## Summary

A CLAP + VST3 plate reverb plugin, porting the working Dattorro plate reverb DSP out of
`~/code/vst-host/vst3-host/examples/dsp/mod.rs` (built for that project's trance demo) into a
standalone Rust plugin using `nih_plug` + `nih_plug_vizia`. Distinguishing feature: every
"character" parameter has three snapshot variants (A/B/C) and a single Morph knob crossfades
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
| `mod_depth` | Tank LFO excursion (fixed ±12 samples today) — 0 = static/metallic, higher = lush/chorused | `excursion` |
| `mod_rate` | Tank LFO speed (fixed ~0.9Hz today) | `lfo_inc` |
| `width` | Stereo width of the wet signal only (new M/S stage, doesn't exist today) | new |
| `input_high_cut` (Hz) | Pre-tank input low-pass (fixed 10kHz today) — darkens/brightens the whole tail | `in_lp_coef` |
| `freeze` | Continuous 0–1 "freeze amount": crossfades between normal input feed and an infinite-sustain gated tank | new, built on existing tank feedback path |
| `size` | Scales the tank's delay-line lengths (currently fixed constants: 4453/4217/3720/3163 etc.) — small plate ↔ huge hall | `tank_d1`, `tank_d2`, `tank_ap`, `mod_ap` lengths |

**Morph (1):** 0–1. With 2 active snapshots, linear A→B. With 3 active, 0–0.5 lerps A→B and
0.5–1 lerps B→C.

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

Two params need special handling beyond a plain coefficient smoother, both already required
independent of morphing:

- **Predelay / Size** — both change a *read offset* into a delay buffer, not just a
  coefficient. To support this without allocating on the audio thread, every affected `Delay`
  (`predelay`, `tank_d1`, `tank_d2`, `tank_ap`'s internal delay, `mod_ap`'s internal delay) is
  pre-allocated at a generous max length up front (e.g. ~2x the paper's reference lengths for
  the tank, ~250ms for predelay), and read via the existing `tap_frac` fractional-interpolation
  path at a smoothed, continuously-varying offset — the same technique the original code
  already uses for the tank's LFO excursion wobble, just applied more broadly and driven by a
  param instead of an LFO.
- **Freeze** — implemented as a continuous gate/crossfade on the tank's input feed (rather than
  a hard on/off switch), so it can be smoothed and morphed exactly like any other continuous
  param, with no special-cased discontinuity.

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
- Drive cpal audio in/out.
- Embed the plugin's native editor as a child view via `vst3-host`'s existing `EmbeddedEditor`
  (egui-widgets feature, macOS).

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
