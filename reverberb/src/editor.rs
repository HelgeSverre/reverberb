//! Plain, functional vizia editor (visual design is a deferred pass). One bank of 11
//! sliders bound to the active snapshot tab, plus Morph, Mix, and Output Gain. The
//! snapshot-count toggle (2/3) is GUI-only state persisted with the preset.

use nih_plug::prelude::{Editor, Param};
use nih_plug_vizia::vizia::prelude::*;
use nih_plug_vizia::widgets::{ParamSlider, RawParamEvent, ResizeHandle};
use nih_plug_vizia::{assets, create_vizia_editor, ViziaState, ViziaTheming};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use crate::params::{ReverberbParams, SnapshotParams};

/// Slider bank order + labels; one entry per snapshotted character param.
type Pick = fn(&SnapshotParams) -> &nih_plug::prelude::FloatParam;
fn knobs() -> [(&'static str, Pick); 11] {
    [
        ("Decay", |s| &s.decay),
        ("Damping", |s| &s.damping),
        ("Predelay", |s| &s.predelay),
        ("Low Cut", |s| &s.low_cut),
        ("Diffusion", |s| &s.diffusion),
        ("Mod Depth", |s| &s.mod_depth),
        ("Mod Rate", |s| &s.mod_rate),
        ("Width", |s| &s.width),
        ("In Hi Cut", |s| &s.input_high_cut),
        ("Freeze", |s| &s.freeze),
        ("Size", |s| &s.size),
    ]
}

#[derive(Lens)]
struct EditorData {
    params: Arc<ReverberbParams>,
    active_tab: usize,
    /// `Some(dst)` while the copy context menu for tab `dst` is open.
    copy_menu: Option<usize>,
    three_mode: bool,
}

enum EditorEvent {
    SelectTab(usize),
    OpenCopyMenu(usize),
    CloseCopyMenu,
    CopyFrom(usize),
    ToggleThreeMode,
}

impl Model for EditorData {
    fn event(&mut self, cx: &mut EventContext, event: &mut Event) {
        event.map(|e, _| match e {
            EditorEvent::SelectTab(i) => {
                self.active_tab = *i;
                self.copy_menu = None;
            }
            EditorEvent::OpenCopyMenu(i) => {
                // Right-click both selects the tab and opens its copy menu, so the copy
                // target is always the active snapshot.
                self.active_tab = *i;
                self.copy_menu = Some(*i);
            }
            EditorEvent::CloseCopyMenu => self.copy_menu = None,
            EditorEvent::CopyFrom(src) => {
                if let Some(dst) = self.copy_menu.take() {
                    copy_snapshot(cx, &self.params, *src, dst);
                }
            }
            EditorEvent::ToggleThreeMode => {
                self.three_mode = !self.three_mode;
                self.params
                    .snapshot_count
                    .store(if self.three_mode { 3 } else { 2 }, Ordering::Relaxed);
                self.copy_menu = None;
                if !self.three_mode && self.active_tab == 2 {
                    self.active_tab = 1;
                }
            }
        });

        // The wrapper sends this when the host restores plugin state (e.g. loading a
        // preset) while the editor is open. `three_mode` is otherwise only read once at
        // editor build time, so without this it can silently disagree with the restored
        // `snapshot_count` the audio thread is now using. Re-sync from the atomic here,
        // same invariant as ToggleThreeMode.
        event.map(|e, _| {
            if let RawParamEvent::ParametersChanged = e {
                self.three_mode = self.params.snapshot_count.load(Ordering::Relaxed) >= 3;
                self.copy_menu = None;
                if !self.three_mode && self.active_tab == 2 {
                    self.active_tab = 1;
                }
            }
        });
    }
}

/// Copy all 11 values of snapshot `src` into snapshot `dst`, as begin/set/end automation
/// gestures — exactly as if the user had dragged each knob to match.
fn copy_snapshot(cx: &mut EventContext, params: &ReverberbParams, src: usize, dst: usize) {
    if src == dst {
        return;
    }
    let (s, d) = (params.snapshot(src), params.snapshot(dst));
    for (sp, dp) in s.param_refs().into_iter().zip(d.param_refs()) {
        let v = sp.modulated_normalized_value();
        cx.emit(RawParamEvent::BeginSetParameter(dp.as_ptr()));
        cx.emit(RawParamEvent::SetParameterNormalized(dp.as_ptr(), v));
        cx.emit(RawParamEvent::EndSetParameter(dp.as_ptr()));
    }
}

pub(crate) fn default_state() -> Arc<ViziaState> {
    ViziaState::new(|| (860, 480))
}

pub(crate) fn create(
    params: Arc<ReverberbParams>,
    editor_state: Arc<ViziaState>,
) -> Option<Box<dyn Editor>> {
    create_vizia_editor(editor_state, ViziaTheming::Custom, move |cx, _| {
        assets::register_noto_sans_light(cx);

        EditorData {
            three_mode: params.snapshot_count.load(Ordering::Relaxed) >= 3,
            params: params.clone(),
            active_tab: 0,
            copy_menu: None,
        }
        .build(cx);

        VStack::new(cx, |cx| {
            Label::new(cx, "Reverberb")
                .font_size(24.0)
                .height(Pixels(36.0));

            // Snapshot tabs + 2/3-mode toggle.
            HStack::new(cx, |cx| {
                for i in 0..2usize {
                    tab_button(cx, i);
                }
                Binding::new(cx, EditorData::three_mode, |cx, three| {
                    if three.get(cx) {
                        tab_button(cx, 2);
                    }
                });
                Button::new(
                    cx,
                    |cx| cx.emit(EditorEvent::ToggleThreeMode),
                    |cx| {
                        Label::new(
                            cx,
                            EditorData::three_mode.map(|t| {
                                if *t {
                                    String::from("Snapshots: 3")
                                } else {
                                    String::from("Snapshots: 2")
                                }
                            }),
                        )
                    },
                )
                .left(Pixels(24.0));
            })
            .height(Pixels(32.0))
            .col_between(Pixels(4.0));

            // Copy context menu (opened by right-clicking a tab).
            Binding::new(cx, EditorData::copy_menu, |cx, menu| {
                if let Some(dst) = menu.get(cx) {
                    let three = EditorData::three_mode.get(cx);
                    HStack::new(cx, move |cx| {
                        Label::new(cx, &format!("Copy into {} from:", dst + 1))
                            .height(Pixels(28.0));
                        let src_count = if three { 3 } else { 2 };
                        for src in (0..src_count).filter(|s| *s != dst) {
                            Button::new(
                                cx,
                                move |cx| cx.emit(EditorEvent::CopyFrom(src)),
                                move |cx| Label::new(cx, &format!("{}", src + 1)),
                            );
                        }
                        Button::new(
                            cx,
                            |cx| cx.emit(EditorEvent::CloseCopyMenu),
                            |cx| Label::new(cx, "cancel"),
                        );
                    })
                    .height(Pixels(28.0))
                    .col_between(Pixels(4.0));
                }
            });

            // The 11-param bank, bound to the active snapshot, in two rows.
            Binding::new(cx, EditorData::active_tab, |cx, tab| {
                let tab = tab.get(cx);
                VStack::new(cx, |cx| {
                    for row in knobs().chunks(6) {
                        let row = row.to_vec();
                        HStack::new(cx, |cx| {
                            for (label, pick) in row {
                                VStack::new(cx, |cx| {
                                    Label::new(cx, label).font_size(12.0).height(Pixels(16.0));
                                    ParamSlider::new(cx, EditorData::params, move |p| {
                                        pick(p.snapshot(tab))
                                    })
                                    .width(Pixels(120.0))
                                    .height(Pixels(24.0));
                                })
                                .row_between(Pixels(4.0))
                                .width(Pixels(132.0))
                                .height(Pixels(48.0));
                            }
                        })
                        .col_between(Pixels(8.0))
                        .height(Pixels(48.0));
                    }
                })
                .row_between(Pixels(16.0))
                .top(Pixels(16.0))
                .height(Pixels(112.0));
            });

            // Global row: Morph, Mix, Output Gain.
            HStack::new(cx, |cx| {
                type GPick = fn(&ReverberbParams) -> &nih_plug::prelude::FloatParam;
                let globals: [(&str, GPick); 3] = [
                    ("Morph", |p| &p.morph),
                    ("Mix", |p| &p.mix),
                    ("Output Gain", |p| &p.output_gain),
                ];
                for (label, pick) in globals {
                    VStack::new(cx, |cx| {
                        Label::new(cx, label).font_size(12.0).height(Pixels(16.0));
                        ParamSlider::new(cx, EditorData::params, move |p| pick(p))
                            .width(Pixels(180.0))
                            .height(Pixels(24.0));
                    })
                    .row_between(Pixels(4.0))
                    .width(Pixels(190.0))
                    .height(Pixels(48.0));
                }
            })
            .col_between(Pixels(24.0))
            .top(Pixels(24.0))
            .height(Pixels(48.0));
        })
        .row_between(Pixels(8.0))
        .child_left(Pixels(16.0))
        .child_right(Pixels(16.0))
        .child_top(Pixels(8.0));

        ResizeHandle::new(cx);
    })
}

/// One snapshot tab button: click selects, right-click selects + opens the copy menu.
fn tab_button(cx: &mut Context, i: usize) {
    Button::new(
        cx,
        move |cx| cx.emit(EditorEvent::SelectTab(i)),
        move |cx| {
            Label::new(
                cx,
                EditorData::active_tab.map(move |t| {
                    if *t == i {
                        format!("[{}]", i + 1)
                    } else {
                        format!(" {} ", i + 1)
                    }
                }),
            )
        },
    )
    .on_mouse_down(move |cx, button| {
        if button == MouseButton::Right {
            cx.emit(EditorEvent::OpenCopyMenu(i));
        }
    });
}
