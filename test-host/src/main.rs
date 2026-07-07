//! Standalone test host for Reverberb: loads the bundled VST3 via the vst3-host crate,
//! runs it in a cpal duplex chain (separate input+output streams bridged by an SPSC
//! ring — cpal has no duplex streams), and embeds the plugin's native editor in an egui
//! window. The reverb input switches at runtime between built-in deterministic test
//! signals and live system input.

// eframe 0.34 deprecated the `update` hook in favor of `ui` (called per-viewport), but the
// embedded-editor pattern in the vst3-host examples still builds panels straight off the
// `Context` inside `update`; `ui` is left as a required no-op. Mirrors
// `vst3-host/examples/embedded_editor.rs`.
#![allow(deprecated)]

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use eframe::egui;
use raw_window_handle::HasWindowHandle;
use vst3_host::audio::AudioBuffers;
use vst3_host::{EditorRect, EmbeddedEditor, Plugin, Vst3Host};

const SAMPLE_RATE: f64 = 48_000.0;
const BLOCK: usize = 512;

#[derive(Clone, Copy, PartialEq)]
enum Source {
    Impulse,
    NoiseBurst,
    Pluck,
    LiveInput,
}

impl Source {
    fn from_u8(v: u8) -> Self {
        match v {
            0 => Source::Impulse,
            1 => Source::NoiseBurst,
            2 => Source::Pluck,
            _ => Source::LiveInput,
        }
    }
    fn to_u8(self) -> u8 {
        match self {
            Source::Impulse => 0,
            Source::NoiseBurst => 1,
            Source::Pluck => 2,
            Source::LiveInput => 3,
        }
    }
}

/// Deterministic, allocation-free looping test signals (runs on the audio thread).
struct TestSignal {
    t: usize,
    rng: u32,
}

impl TestSignal {
    fn new() -> Self {
        Self {
            t: 0,
            rng: 0x1234_5678,
        }
    }

    fn white(&mut self) -> f32 {
        self.rng = self.rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.rng >> 8) as f32 / (1 << 24) as f32 * 2.0 - 1.0
    }

    /// One mono sample of the selected generator.
    fn next(&mut self, sr: f32, source: Source) -> f32 {
        let out = match source {
            // A single-sample click every second: the raw impulse response.
            Source::Impulse => {
                if self.t.is_multiple_of(sr as usize) {
                    1.0
                } else {
                    0.0
                }
            }
            // 50 ms of noise every 1.5 s: broadband excitation for the tail character.
            Source::NoiseBurst => {
                if self.t % ((1.5 * sr) as usize) < (0.05 * sr) as usize {
                    0.5 * self.white()
                } else {
                    0.0
                }
            }
            // An exponentially decaying two-partial tone every 1.2 s.
            Source::Pluck => {
                let t = (self.t % (1.2 * sr) as usize) as f32 / sr;
                let ph = std::f32::consts::TAU * 220.0 * t;
                0.4 * (-t / 0.3).exp() * (ph.sin() + 0.5 * (2.0 * ph).sin())
            }
            Source::LiveInput => 0.0, // fed from the input ring, not the generator
        };
        self.t += 1;
        out
    }
}

struct AudioEngine {
    _input_stream: Option<cpal::Stream>,
    _output_stream: cpal::Stream,
}

fn start_audio(plugin: Arc<Mutex<Plugin>>, source: Arc<AtomicU8>) -> Result<AudioEngine, String> {
    let host = cpal::default_host();

    // Live input -> SPSC ring -> output callback. On under-run the plugin gets silence.
    let (mut prod, mut cons) = rtrb::RingBuffer::<f32>::new(SAMPLE_RATE as usize * 2);

    let input_stream = host.default_input_device().and_then(|dev| {
        let in_ch = dev.default_input_config().ok()?.channels() as usize;
        let cfg = cpal::StreamConfig {
            channels: in_ch as u16,
            sample_rate: SAMPLE_RATE as u32,
            buffer_size: cpal::BufferSize::Default,
        };
        let stream = dev
            .build_input_stream(
                cfg,
                move |data: &[f32], _: &_| {
                    // Up/down-mix whatever the device gives us to interleaved stereo.
                    for frame in data.chunks(in_ch) {
                        let l = frame[0];
                        let r = frame[1.min(in_ch - 1)];
                        let _ = prod.push(l);
                        let _ = prod.push(r);
                    }
                },
                |e| eprintln!("input stream error: {e}"),
                None,
            )
            .map_err(|e| eprintln!("live input unavailable: {e}"))
            .ok()?;
        stream.play().ok()?;
        Some(stream)
    });
    if input_stream.is_none() {
        eprintln!("no live input device; the Live Input source will be silent");
    }

    let out_dev = host
        .default_output_device()
        .ok_or("no output device".to_string())?;
    let cfg = cpal::StreamConfig {
        channels: 2,
        sample_rate: SAMPLE_RATE as u32,
        buffer_size: cpal::BufferSize::Default,
    };
    let mut gen = TestSignal::new();
    let mut scratch = AudioBuffers::new(2, 2, BLOCK, SAMPLE_RATE);
    let output_stream = out_dev
        .build_output_stream(
            cfg,
            move |data: &mut [f32], _: &_| {
                data.fill(0.0);
                // The GUI may briefly hold the plugin (embed, resize); skip the block
                // rather than blocking the audio thread.
                let Ok(mut plugin) = plugin.try_lock() else {
                    return;
                };
                let src = Source::from_u8(source.load(Ordering::Relaxed));
                let frames_total = data.len() / 2;
                let mut done = 0;
                while done < frames_total {
                    let frames = (frames_total - done).min(BLOCK);
                    for ch in scratch.inputs.iter_mut().chain(scratch.outputs.iter_mut()) {
                        ch.resize(frames, 0.0);
                        ch.fill(0.0);
                    }
                    scratch.block_size = frames;
                    for i in 0..frames {
                        let (l, r) = match src {
                            Source::LiveInput => {
                                (cons.pop().unwrap_or(0.0), cons.pop().unwrap_or(0.0))
                            }
                            _ => {
                                let s = gen.next(SAMPLE_RATE as f32, src);
                                (s, s)
                            }
                        };
                        scratch.inputs[0][i] = l;
                        scratch.inputs[1][i] = r;
                    }
                    if plugin.process_audio(&mut scratch).is_ok() {
                        for i in 0..frames {
                            data[(done + i) * 2] = scratch.outputs[0][i];
                            data[(done + i) * 2 + 1] = scratch.outputs[1][i];
                        }
                    }
                    done += frames;
                }
            },
            |e| eprintln!("output stream error: {e}"),
            None,
        )
        .map_err(|e| e.to_string())?;
    output_stream.play().map_err(|e| e.to_string())?;

    Ok(AudioEngine {
        _input_stream: input_stream,
        _output_stream: output_stream,
    })
}

struct App {
    plugin: Arc<Mutex<Plugin>>,
    source: Arc<AtomicU8>,
    editor: Option<EmbeddedEditor>,
    editor_size: (i32, i32),
    tried_embed: bool,
    error: Option<String>,
    _audio: AudioEngine,
}

impl eframe::App for App {
    // eframe 0.34 requires `ui`; this host builds its panels on the `Context` in `update`
    // (still called each frame, deprecated but functional), so `ui` is unused.
    fn ui(&mut self, _ui: &mut egui::Ui, _frame: &mut eframe::Frame) {}

    fn update(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("controls").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label("Input:");
                let cur = Source::from_u8(self.source.load(Ordering::Relaxed));
                for (label, s) in [
                    ("Impulse", Source::Impulse),
                    ("Noise burst", Source::NoiseBurst),
                    ("Pluck", Source::Pluck),
                    ("Live input", Source::LiveInput),
                ] {
                    if ui.selectable_label(cur == s, label).clicked() {
                        self.source.store(s.to_u8(), Ordering::Relaxed);
                    }
                }
                if let Some(err) = &self.error {
                    ui.colored_label(egui::Color32::RED, err);
                }
            });
        });
        egui::CentralPanel::default().show(ctx, |ui| {
            let (rect, _) = ui.allocate_exact_size(
                egui::vec2(self.editor_size.0 as f32, self.editor_size.1 as f32),
                egui::Sense::hover(),
            );
            let editor_rect = EditorRect {
                x: rect.min.x,
                y: rect.min.y,
                width: rect.width(),
                height: rect.height(),
            };
            if !self.tried_embed {
                self.tried_embed = true;
                match frame.window_handle() {
                    Ok(h) => {
                        match EmbeddedEditor::embed(self.plugin.clone(), h.as_raw(), editor_rect) {
                            Ok(e) => self.editor = Some(e),
                            Err(e) => self.error = Some(format!("editor embed failed: {e}")),
                        }
                    }
                    Err(e) => self.error = Some(format!("no window handle: {e:?}")),
                }
            }
            if let Some(editor) = &self.editor {
                editor.set_rect(editor_rect);
            }
        });
        ctx.request_repaint();
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "target/bundled/Reverberb.vst3".to_string());

    let mut host = Vst3Host::builder()
        .sample_rate(SAMPLE_RATE)
        .block_size(BLOCK)
        .input_channels(2)
        .output_channels(2)
        .build()?;
    let mut plugin = host.load_plugin(&path)?;
    let editor_size = plugin.get_editor_size().unwrap_or((860, 480));
    // Work around a vst3-host 0.6 load-order quirk: `load_plugin` calls `IComponent::setActive`
    // before `IAudioProcessor::setupProcessing` has ever run, which nih-plug's wrapper rejects
    // (its `setActive(true)` requires a buffer config that only `setupProcessing` establishes),
    // so the component loads inactive. `reconfigure` runs `setupProcessing` unconditionally
    // (without touching the still-inactive component), which primes that buffer config so the
    // `setActive` inside `start_processing` succeeds. A no-op reconfigure to the same settings
    // the host was already built with, purely to sequence the calls correctly.
    plugin.reconfigure(SAMPLE_RATE, BLOCK)?;
    plugin.start_processing()?;

    let plugin = Arc::new(Mutex::new(plugin));
    let source = Arc::new(AtomicU8::new(Source::Impulse.to_u8()));
    let audio = start_audio(plugin.clone(), source.clone())?;

    let size = [editor_size.0 as f32 + 40.0, editor_size.1 as f32 + 100.0];
    eframe::run_native(
        "Reverberb Test Host",
        eframe::NativeOptions {
            viewport: egui::ViewportBuilder::default().with_inner_size(size),
            ..Default::default()
        },
        Box::new(move |_cc| {
            Ok(Box::new(App {
                plugin,
                source,
                editor: None,
                editor_size,
                tried_embed: false,
                error: None,
                _audio: audio,
            }))
        }),
    )
    .map_err(|e| format!("eframe: {e}"))?;
    Ok(())
}
