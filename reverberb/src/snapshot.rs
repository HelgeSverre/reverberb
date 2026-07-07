//! Snapshot morphing: the Morph host param is always interpreted as a fixed 3-segment
//! mapping (0..0.5 lerps snapshot 1->2, 0.5..1 lerps 2->3) regardless of the GUI-only
//! active-snapshot-count state. In 2-snapshot mode the caller passes snapshot 2's values
//! for `s3`, so morph positions above 0.5 simply hold snapshot 2 — automation lanes mean
//! the same thing in either mode and toggling 2<->3 never causes a jump.

use crate::dsp::PlateParams;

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
