# Reverberb animated studies

Open [Black Bloom](index.html), [Fatal Reflection](../fatal-reflection/index.html) or [Ka-Doooom](../kaboom/index.html) directly in a browser. Keep the folders together. The visual prototypes run silently without a build step, server or network dependencies. Run [`just ui`](../../README.md#quick-start) from the repository root to hear the native Ka-Doom editor with a built-in test signal.

## Try it

1. Pull on the body of the bloom. Horizontal motion changes Decay and vertical motion changes Size. Try the comb for Diffusion, then raise Freeze until the filaments stop.
2. Click a miniature to recall and edit that snapshot. Shift-click selects it for editing while leaving Morph alone. Right-click the destination to copy another snapshot into it.
3. Drag across the miniatures or click **Auto Morph**. Use **Pause** to inspect a frame. With reduced motion enabled, press **Play** to start.
4. Use the bottom-left menu to take the patch into another design. In Ka-Doooom, pull the O sideways for Decay or vertically for Size. Drag the gong for Low Cut and the lightning for Input High Cut.

Drag a label or dot to edit it. Hold Shift to move slowly. Click to type a number. Arrow keys nudge and Home or End reaches the limits. **Labels** cycles through focus, all and artwork views. **Guide** also provides numeric entry for every parameter. **Reset** restores the three example snapshots.

The eleven local readouts show the **edited snapshot**. The artwork shows the **effective blend**. At 0%, 50% and 100% the artwork matches snapshots 1, 2 and 3 respectively. Interpolation follows [the plugin’s morph calculation](../../plugin/Parameters.hpp) in the parameter’s own units, including Hz. In two-snapshot mode positions above 50% hold snapshot 2. The third snapshot is preserved. Mix and Output are global.

## Visual vocabulary

| Parameter | Black Bloom | Fatal Reflection | Ka-Doooom |
| --- | --- | --- | --- |
| Size | Canopy scale and curl | Bounds of the original window | Height of the first O |
| Decay | Reach of trailing fibers | Lifetime and number of copies | Width of the first O and length of the echo trail |
| Predelay | Gap after the spark | Distance to the first copy | Space after KA |
| Damping | Fading tip highlights | Progressively darkened copies | Ink fading toward paper |
| Diffusion | Splay and scatter | Pixel debris at the bin | Halftone breakup |
| Low Cut | Weight of the lower plume | Reflected floor fragments | Weight and reach of expanding rings on the gong |
| Input High Cut | Upper strands and sparkles | Source glints | Lightning, speed lines and sharpness of the impact |
| Mod Depth | Wave excursion | Offset from the cascade path | Letter displacement |
| Mod Rate | Wave spacing and speed | Ripple frequency | Strike rhythm and shards |
| Width | Separation of the plumes | Speakers and color separation | Separation of ink plates |
| Freeze | Branching ice | Ice cube and icicles | Frozen punctuation |
| Mix | Seed versus illuminated plume | Original ghost versus copies | Paper versus yellow ink |
| Output Gain | Light intensity | Speaker bursts and ghost intensity | Glove and blast size |
| Morph | Blend between three specimens | Blend between three disks | Blend between three action cels |

## Rendering notes

[instrument.js](instrument.js) owns the patch, editing, interpolation, animation clock and drag targets for all three designs. The three starting snapshots deliberately have different characters. Settings pass between scenes in the URL fragment. There is no persistent preset store.

[bloom.js](bloom.js) generates seeded families of cubic curves. Strands twist around each guide, and a phase-continuous oscillator bends them as the rate changes. A recursive branching pass builds the ice. [particles.js](particles.js) batches points into an additive WebGL pass with a soft luminous core. The small previews and browsers without WebGL use Canvas 2D.

[Fatal Reflection](../fatal-reflection/desktop.js) redraws a perspective cascade and particle debris over a generated wallpaper with separate ghost and icon assets. [Ka-Doooom](../kaboom/kaboom.js) draws the lettering and effects procedurally, using the [concept PNG](../unhinged/13-ka-doom.png) for the character, props and snapshot art.

For a native editor, feed the renderer the effective parameters and a separate copy of the selected bank. Keep the phase accumulator, random seeds and drawing buffers on the UI side. These studies visualize parameter settings. They do not measure a live impulse response or run the reverb DSP.
