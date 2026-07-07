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
    /// The `PlateParams` last handed to `smoothers.set_targets`. `Smoother::set_target`
    /// unconditionally restarts the ramp (recomputing step size from the *current*
    /// position), so calling it every block even with an unchanged target turns the
    /// documented Linear ramp into an asymptotic one that never actually reaches its
    /// target (it stalls on f32 rounding). Only re-targeting on an actual change keeps
    /// the ramp linear and lets it terminate exactly.
    last_targets: PlateParams,
}

impl Default for Reverberb {
    fn default() -> Self {
        Self {
            params: Arc::new(ReverberbParams::default()),
            reverb: PlateReverb::new(44_100.0),
            smoothers: EffSmoothers::new(),
            sample_rate: 44_100.0,
            last_targets: PlateParams::default(),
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
        let t = self.morph_targets();
        self.smoothers.reset(&t);
        self.last_targets = t;
        true
    }

    fn reset(&mut self) {
        self.reverb.reset();
        let t = self.morph_targets();
        self.smoothers.reset(&t);
        self.last_targets = t;
    }

    fn process(
        &mut self,
        buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        _context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        for (_, mut block) in buffer.iter_blocks(MAX_BLOCK_SIZE) {
            let targets = self.morph_targets();
            if targets != self.last_targets {
                self.smoothers.set_targets(self.sample_rate, &targets);
                self.last_targets = targets;
            }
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
    const CLAP_FEATURES: &'static [ClapFeature] = &[
        ClapFeature::AudioEffect,
        ClapFeature::Stereo,
        ClapFeature::Reverb,
    ];
}

impl Vst3Plugin for Reverberb {
    const VST3_CLASS_ID: [u8; 16] = *b"ReverberbPlateFx";
    const VST3_SUBCATEGORIES: &'static [Vst3SubCategory] =
        &[Vst3SubCategory::Fx, Vst3SubCategory::Reverb];
}

nih_export_clap!(Reverberb);
nih_export_vst3!(Reverberb);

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
        assert!(
            (last.size - 2.0).abs() < 1e-3,
            "size did not converge: {last:?}"
        );
        assert!((last.decay - 0.9).abs() < 1e-3);
        // And the first smoothed step must not jump straight to the target.
        smoothers.reset(&start);
        smoothers.set_targets(sr, &target);
        let first = smoothers.next();
        assert!(
            first.size < 1.1,
            "size jumped instead of ramping: {first:?}"
        );
    }

    /// Regression test for the per-block re-targeting bug: calling `set_targets`
    /// unconditionally every block (even when the target hasn't changed) restarts each
    /// Smoother's ramp from its current position every time, turning the documented
    /// Linear ramp into an asymptotic one that stalls short of the target on f32
    /// rounding. Mirrors `process()`'s block loop, re-targeting only when the morph
    /// target actually changes, and asserts freeze reaches exactly 1.0.
    #[test]
    fn block_loop_reaches_exact_freeze_target() {
        let sr = 48_000.0;
        let smoothers = EffSmoothers::new();
        let start = dsp::PlateParams::default();
        smoothers.reset(&start);
        let mut last_targets = start;

        let target = dsp::PlateParams {
            freeze: 1.0,
            ..start
        };

        let mut last = start;
        let total_samples = 2 * sr as usize;
        let mut samples_done = 0usize;
        while samples_done < total_samples {
            if target != last_targets {
                smoothers.set_targets(sr, &target);
                last_targets = target;
            }
            let block = MAX_BLOCK_SIZE.min(total_samples - samples_done);
            for _ in 0..block {
                last = smoothers.next();
            }
            samples_done += block;
        }

        assert_eq!(
            last.freeze, 1.0,
            "freeze did not reach exact target: {last:?}"
        );
    }
}
