# Reverberb

[![Build with CMake](https://img.shields.io/badge/build-CMake-blue)](#build)
![VST3](https://img.shields.io/badge/VST3-supported-success)
![CLAP](https://img.shields.io/badge/CLAP-supported-success)

**Reverberb is a stereo plate reverb that lets you stretch a drum hit into a long, shifting tail by pulling on the letters of KA-DOOM.**

Give the snare a short, bright splash in the verse. Save a darker, wider plate in the second snapshot and automate Morph to let the last hit ring into the chorus.

[Install](#install) · [Quick start](#quick-start) · [Controls](#controls) · [Build](#build) · [References](#references)

[![Reverberb’s Ka-Doom editor with three snapshots, 78% decay and 42 ms predelay](docs/screenshots/reverberb.png)](docs/screenshots/reverberb.png)

## What it does

- **Shape the tail.** Pull the sides of the large O apart to extend decay. Drag its top or bottom to change the size of the space.
- **Keep the attack clear.** Open the gap between KA and DOOM to delay the wet signal. Thin out the low end at the gong and tame bright transients at the lightning bolt.
- **Move between spaces.** Swipe across two or three snapshots to blend eleven settings at once. The animated artwork follows the blend.
- **Hold a chord.** Raise Freeze while the tail is ringing, then play over it. Lower Freeze to let new sound into the plate.

## Formats and systems

Reverberb is a stereo audio effect. Load it on a stereo track or send audio to it on a return with Mix at 100%. It has no sidechain or MIDI ports.

| Format | Bundle | Build targets | Routing |
| --- | --- | --- | --- |
| VST3 | `Reverberb.vst3` | macOS, Linux, Windows | 2 in, 2 out |
| CLAP | `Reverberb.clap` | macOS, Linux, Windows | 2 in, 2 out |

Both formats and the standalone preview have been tested on Apple Silicon macOS. Linux and Windows builds are unverified.

## Install

[Build from source](#build), then copy the entire bundle from `output/` into the matching folder. On macOS and Linux, `just install` builds and replaces both user-local bundles.

| System | VST3 | CLAP |
| --- | --- | --- |
| macOS | `~/Library/Audio/Plug-Ins/VST3` | `~/Library/Audio/Plug-Ins/CLAP` |
| Linux | `~/.vst3` | `~/.clap` |
| Windows | `%LOCALAPPDATA%\Programs\Common\VST3` | `%LOCALAPPDATA%\Programs\Common\CLAP` |

Local macOS builds have ad hoc signatures and no notarisation. Rescan plugins in your DAW and look for **Reverberb** under Reverb.

**Upgrading from the original nih-plug version?** Back up the old bundles before installing. The DPF versions reuse the filenames and have new plugin IDs and a different state format. Older sessions and presets need their original plugins.

## Quick start

1. Run `just ui` from the checkout with the [build tools](#build) installed. A plucked note repeats every 1.35 seconds through the plate. In a DAW, insert Reverberb on a stereo track and loop a short phrase instead.
2. In the preview, select **Snare** and switch between **Dry** and **Reverberb**. Listen for the space after each hit. **Click** gives you a shorter impulse. **Mute** silences the preview until you select a sound again.
3. Click snapshot **2** and pull either side of the large O out until **Decay** reads about 80%. Drag across the two cards to hear the tail change from short to long. The snapshots start identical.

The preview generates its own audio and opens no microphone input. Its test signals and monitor buttons are exclusive to `just ui`. The DAW plugins process the audio you send them.

## Controls

### The comic

Click **Labels** to reveal all values. Drag a label or cyan square up or right to increase a value. Hold Shift for fine adjustments or scroll to nudge. Click a value to type in the displayed unit, then press Enter to apply or Esc to cancel. Double-click or right-click a control to restore its default.

| Control | Range | Default | What changes |
| --- | --- | --- | --- |
| **Mix** | 0–100% | 35% | Fills the letters with yellow as the wet signal replaces the dry signal. |
| **Output** | −30 to +12 dB | 0 dB | Inflates the glove and changes the level of the whole mix. |
| **Morph** | 0–100% | 0% | Blends the settings on adjacent cards. |
| **Decay** | 0–100% | 50% | The side handles on the O stretch the echo trail and increase feedback. |
| **Damping** | 0–100% | 30% | Fades the last letters as each repeat loses more treble. |
| **Predelay** | 0–250 ms | 10 ms | Drag the dash or bracket to separate the attack from the first reflections. |
| **Low Cut** | 20–1,000 Hz | 250 Hz | Thins the waves on the gong and removes bass from the wet output. |
| **Diffusion** | 0–100% | 75% | Scatters dots behind the echoes and spreads the attack into denser reflections. |
| **Depth** | 0–100% | 25% | Bends the letters and increases pitch movement in the tail. |
| **Rate** | 0.01–8 Hz | 0.9 Hz | Sets the speed of the punches and delay modulation. |
| **Width** | 0–200% | 100% | Separates the ink colours. The wet signal goes from mono through normal stereo to extra wide. |
| **Hi Cut** | 1,000–20,000 Hz | 10,000 Hz | Lower it to dim the lightning and filter treble before it reaches the plate. |
| **Freeze** | 0–100% | 0% | Grows ice on the punctuation as the plate holds the existing tail and shuts out new input. |
| **Size** | 0.5–2× | 1× | The top and bottom handles on the O stretch the delays inside the plate. |

**Pause** stops the animation while audio continues. In the preview this switch reads **Anim On** or **Anim Off**.

### Snapshots and automation

- Click a card to recall and edit it. Shift-click to edit it without moving Morph. The cyan number and **Edit** show which card receives changes.
- Right-click the destination card, then click a source card to copy its settings. Press Esc to cancel.
- Click **2 Snapshots** to reveal the third card. The three positions are 0%, 50% and 100%. With two cards, Morph holds snapshot 2 above 50%. Hiding card 3 preserves its settings.
- Mix, Output and Morph are global. Each card stores the other eleven controls. Labels show the settings on the card being edited. The drawing shows the blend you hear.

See the [parameter map](#parameters-and-automation) and [saved state](#presets-and-state).

## How it works

```text
Stereo input ─┬─ dry stereo ─────────────────────────────────────────────┐
              └─ mono sum → predelay → high cut → four input diffusers  │
                         → two cross-fed, modulated delay branches       │
                         → stereo taps → low cut → width ────────────────┤
                                                              mix → output gain
```

The Dattorro-style figure-eight plate keeps one continuous tail as you morph. Changing Size or Predelay moves the delay read positions, so sustained notes glide in pitch during the sweep. The dry path adds no latency. See the [DSP reference](#dsp).

### Repository layout

| Path | Purpose |
| --- | --- |
| [plugin/Plate.hpp](plugin/Plate.hpp) and [plugin/Parameters.hpp](plugin/Parameters.hpp) | Delay lines, plate, smoothing, controls and snapshot interpolation. |
| [plugin/ReverberbPlugin.cpp](plugin/ReverberbPlugin.cpp) and [plugin/Preview.hpp](plugin/Preview.hpp) | DPF audio processing, saved state and standalone test signals. |
| [plugin/Comic.hpp](plugin/Comic.hpp), [plugin/Artwork.hpp](plugin/Artwork.hpp) and [plugin/ReverberbUI.cpp](plugin/ReverberbUI.cpp) | Shared geometry, drawing and gestures. |
| [assets/ui/](assets/ui/) and [mockups/](mockups/) | Embedded artwork, fonts, design studies and interactive browser prototypes. |
| [tests/](tests/) | Impulse, automation, control, freeze and preview checks. |

## Build

Install a C++17 toolchain, Git, CMake 3.20 or newer, Ninja, just and uv. On macOS use the Xcode command line tools. On Linux install pkg-config and the X11 and OpenGL development packages. For standalone audio on Linux include ALSA, PulseAudio or SDL2 development files.

From the [source checkout](https://github.com/HelgeSverre/reverberb), run

```sh
just build
just test
just ui
```

The first build fetches a pinned DPF checkout with Pugl. Its resource generator runs through uv and embeds all fonts and artwork. The bundles go to `output/`.

| Command | Result |
| --- | --- |
| `just preview` | Build the self-playing preview in `build/bin/ReverberbPreview` without launching it. |
| `just standalone` | Build `build/bin/Reverberb` for live stereo input. |
| `just check` | Check formatting with clang-format, run the C++ tests and build both bundles. |
| `just validate-hosts` | On macOS or Linux, run pluginval at strictness 10 and clap-validator when available. |
| `just install` | Build and copy both bundles to the [user plugin folders](#install) on macOS or Linux. |

The default build [patches its own copy of DPF](cmake/dpf.patch) to reject incomplete CLAP state and handle single-frame audio blocks. For a local checkout with Pugl, pass `-DREVERBERB_DPF_DIR=/path/to/DPF` to CMake. This leaves that checkout unchanged and skips the patch.

To test the audio engine and control mapping without fetching DPF, run

```sh
cmake -S . -B build/tests -G Ninja -DREVERBERB_BUILD_PLUGIN=OFF
cmake --build build/tests
ctest --test-dir build/tests --output-on-failure
```

## References

[Parameters and automation](#parameters-and-automation) · [MIDI](#midi) · [Presets and state](#presets-and-state) · [DSP](#dsp) · [Sources](#sources)

### Parameters and automation

The index is the zero-based position in the DPF parameter array. Format-specific host IDs can differ. The keys and values below use the processor's units. The editor displays a ratio of 1 as 100% for percentage controls. Snapshot count, animation, label visibility and edit selection are outside the automation map.

<details>
<summary>All 36 parameters</summary>

| Index | Parameter | Key | Range | Default | Automation |
| ---: | --- | --- | --- | --- | --- |
| 0 | Mix | `mix` | 0 to 1 | 0.35 | Yes |
| 1 | Output Gain | `output_gain` | -30 to 12 dB | 0 dB | Yes |
| 2 | Morph | `morph` | 0 to 1 | 0 | Yes |
| 3 | 1 · Decay | `p1_decay` | 0 to 1 | 0.5 | Yes |
| 4 | 1 · Damping | `p1_damping` | 0 to 1 | 0.3 | Yes |
| 5 | 1 · Predelay | `p1_predelay` | 0 to 250 ms | 10 ms | Yes |
| 6 | 1 · Low Cut | `p1_low_cut` | 20 to 1000 Hz | 250 Hz | Yes |
| 7 | 1 · Diffusion | `p1_diffusion` | 0 to 1 | 0.75 | Yes |
| 8 | 1 · Mod Depth | `p1_mod_depth` | 0 to 1 | 0.25 | Yes |
| 9 | 1 · Mod Rate | `p1_mod_rate` | 0.01 to 8 Hz | 0.9 Hz | Yes |
| 10 | 1 · Width | `p1_width` | 0 to 2 | 1 | Yes |
| 11 | 1 · Input High Cut | `p1_input_high_cut` | 1000 to 20000 Hz | 10000 Hz | Yes |
| 12 | 1 · Freeze | `p1_freeze` | 0 to 1 | 0 | Yes |
| 13 | 1 · Size | `p1_size` | 0.5 to 2× | 1× | Yes |
| 14 | 2 · Decay | `p2_decay` | 0 to 1 | 0.5 | Yes |
| 15 | 2 · Damping | `p2_damping` | 0 to 1 | 0.3 | Yes |
| 16 | 2 · Predelay | `p2_predelay` | 0 to 250 ms | 10 ms | Yes |
| 17 | 2 · Low Cut | `p2_low_cut` | 20 to 1000 Hz | 250 Hz | Yes |
| 18 | 2 · Diffusion | `p2_diffusion` | 0 to 1 | 0.75 | Yes |
| 19 | 2 · Mod Depth | `p2_mod_depth` | 0 to 1 | 0.25 | Yes |
| 20 | 2 · Mod Rate | `p2_mod_rate` | 0.01 to 8 Hz | 0.9 Hz | Yes |
| 21 | 2 · Width | `p2_width` | 0 to 2 | 1 | Yes |
| 22 | 2 · Input High Cut | `p2_input_high_cut` | 1000 to 20000 Hz | 10000 Hz | Yes |
| 23 | 2 · Freeze | `p2_freeze` | 0 to 1 | 0 | Yes |
| 24 | 2 · Size | `p2_size` | 0.5 to 2× | 1× | Yes |
| 25 | 3 · Decay | `p3_decay` | 0 to 1 | 0.5 | Yes |
| 26 | 3 · Damping | `p3_damping` | 0 to 1 | 0.3 | Yes |
| 27 | 3 · Predelay | `p3_predelay` | 0 to 250 ms | 10 ms | Yes |
| 28 | 3 · Low Cut | `p3_low_cut` | 20 to 1000 Hz | 250 Hz | Yes |
| 29 | 3 · Diffusion | `p3_diffusion` | 0 to 1 | 0.75 | Yes |
| 30 | 3 · Mod Depth | `p3_mod_depth` | 0 to 1 | 0.25 | Yes |
| 31 | 3 · Mod Rate | `p3_mod_rate` | 0.01 to 8 Hz | 0.9 Hz | Yes |
| 32 | 3 · Width | `p3_width` | 0 to 2 | 1 | Yes |
| 33 | 3 · Input High Cut | `p3_input_high_cut` | 1000 to 20000 Hz | 10000 Hz | Yes |
| 34 | 3 · Freeze | `p3_freeze` | 0 to 1 | 0 | Yes |
| 35 | 3 · Size | `p3_size` | 0.5 to 2× | 1× | Yes |

</details>

### MIDI

Reverberb has no MIDI input or output.

### Presets and state

There are no factory presets. All three snapshots initialise with the same values. The host saves the 36 parameters and the `snapshot-count` state, which defaults to two. Recalling a session restores Morph and the hidden third snapshot. The editor's zoom, animation switch, label mode and edit selection are independent of the saved sound.

### DSP

Each channel draws seven signed taps from the two delay branches. Delay lengths scale with sample rate and Size. Decay feedback tops out at 0.98 before Freeze, and diffusion at 0.96. Freeze closes the input to the tank at 80%. At 100% it brings feedback to unity, removes damping and rounds the internal delay taps to whole samples to reduce energy loss.

The processor reads targets at the start of each block and every 64 frames within it. It interpolates between adjacent snapshots before smoothing. Mix ramps over 20 ms, Output over 50 ms on a logarithmic curve, Predelay and Freeze over 100 ms, Size over 200 ms and the other snapshot controls over 30 ms.

The regression tests compare one second of wet stereo impulse energy at 44.1, 48 and 96 kHz for both the default plate and a larger modulated plate. They also check freeze sustain, extreme settings, snapshot transitions, moving handles and the preview's dry and processed output.

### Sources

| Source | What it documents |
| --- | --- |
| [Plate and smoothing](plugin/Plate.hpp) | Delay lengths, modulation, tap signs, feedback and filtering. |
| [Parameter definitions](plugin/Parameters.hpp) | Ranges, defaults, ramp times and snapshot interpolation. |
| [Regression tests](tests/Test.cpp) | Reference impulse measurements and expected control behaviour. |
| [DPF at the pinned revision](https://github.com/DISTRHO/DPF/tree/4238e1c7f0351bbe488d79f0899c540543ac7583) | Plugin wrappers, standalone audio and native editor support. |
| [Ka-Doom prototype](mockups/kaboom/index.html) | Interactive artwork and the original gesture mapping. |

## Licence and credits

Reverberb by Helge Sverre Hessevik Liseth is licensed under [GPL-3.0-or-later](https://www.gnu.org/licenses/gpl-3.0.html). The native editor uses DPF, DGL and NanoVG. The embedded Noto Sans fonts are distributed under the [SIL Open Font Licence](assets/NotoSans-LICENSE.txt).

The [AI-generated Ka-Doom concept](mockups/unhinged/13-ka-doom.png) inspired the animated comic. The editor combines printed layers with live geometry. To re-export the layers after changing the browser prototype, run `node mockups/kaboom/export.cjs` with Playwright and Chromium available. Normal builds use the checked-in artwork.
