pub mod interpolator;
pub mod rawbody;

pub use interpolator::{VariableContext, interpolate, resolve_dynamic_var};
pub use rawbody::interpolate_raw_body;
