use nih_plug::prelude::*;
use std::sync::Arc;

pub mod dsp;
pub mod editor;
pub mod params;
pub mod snapshot;

pub struct Reverberb {
    params: Arc<ReverberbParams>,
}

#[derive(Params, Default)]
struct ReverberbParams {}

impl Default for Reverberb {
    fn default() -> Self {
        Self {
            params: Arc::new(ReverberbParams::default()),
        }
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

    fn process(
        &mut self,
        _buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        _context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        ProcessStatus::Normal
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
