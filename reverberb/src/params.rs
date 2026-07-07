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

    #[nested(id_prefix = "p1", group = "Snapshot 1")]
    pub p1: SnapshotParams,
    #[nested(id_prefix = "p2", group = "Snapshot 2")]
    pub p2: SnapshotParams,
    #[nested(id_prefix = "p3", group = "Snapshot 3")]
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

#[cfg(test)]
mod tests {
    use super::*;
    use nih_plug::prelude::Params;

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
