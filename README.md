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
