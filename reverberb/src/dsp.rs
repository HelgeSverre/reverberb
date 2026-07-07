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
