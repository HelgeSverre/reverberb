//! Plugin GUI. Stub until the editor task: real vizia layout lands there.

use nih_plug::prelude::Editor;
use nih_plug_vizia::ViziaState;
use std::sync::Arc;

use crate::params::ReverberbParams;

pub(crate) fn default_state() -> Arc<ViziaState> {
    ViziaState::new(|| (860, 480))
}

#[allow(dead_code)]
pub(crate) fn create(
    _params: Arc<ReverberbParams>,
    _editor_state: Arc<ViziaState>,
) -> Option<Box<dyn Editor>> {
    None
}
