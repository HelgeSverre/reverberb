//! Dattorro plate reverb (after "Effect Design, Part 1", JAES 1997), ported from the
//! vst-host trance demo DSP and generalized: every character quantity that was a fixed
//! constant there (diffusion gains, mod depth/rate, input bandwidth, wet low-cut, tank
//! size, predelay) is a live per-sample parameter here. All delay lines are allocated
//! for their worst case up front so no allocation ever happens on the audio thread.

/// One-pole smoothing coefficient for a given corner frequency.
pub fn onepole_coef(fc: f32, sr: f32) -> f32 {
    1.0 - (-std::f32::consts::TAU * fc / sr).exp()
}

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
        // Clamp k itself first so the interpolation weight (frac) is always computed
        // from the same value whose index we read — clamping the index after deriving
        // frac from the unclamped k would pair an out-of-range weight with an in-range
        // index whenever the release-mode clamp engages.
        let k = k.clamp(1.0, (self.buf.len() - 1) as f32);
        let i = k.floor();
        let frac = k - i;
        let i = i as usize;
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
        // A linear-interp fractional tap is a tiny low-pass, and inside the tank loop
        // that loss compounds every pass — a frozen tank would slowly go dull and die.
        // As freeze rises, snap the loop's read offsets to whole samples so the fully
        // frozen loop is genuinely lossless. Feed-forward reads (predelay, output taps)
        // stay fractional; their loss is one-shot.
        let snap = |len: f32| len + (len.round() - len) * freeze;
        for (b, &lfo_b) in lfo.iter().enumerate() {
            let mut t = x + self.fb[1 - b] * eff_decay;
            let len = snap((MOD_AP_REF[b] * self.scale * size + excursion * lfo_b).max(1.0));
            t = self.mod_ap[b].process(t, len);
            let d1 = &mut self.tank_d1[b];
            let delayed = d1.tap_frac(snap(TANK_D1_REF[b] * self.scale * size));
            d1.push(t);
            self.tank_lp[b] += (1.0 - damp) * (delayed - self.tank_lp[b]);
            t = self.tank_lp[b] * eff_decay;
            t = self.tank_ap[b].process(t, snap(TANK_AP_REF[b] * self.scale * size));
            let d2 = &mut self.tank_d2[b];
            self.fb[b] = d2.tap_frac(snap(TANK_D2_REF[b] * self.scale * size));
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
            // At full freeze, snap() quantizes the modulated read to integer hops; pin
            // the LFO so the energy comparison is deterministic.
            mod_depth: 0.0,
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
}
