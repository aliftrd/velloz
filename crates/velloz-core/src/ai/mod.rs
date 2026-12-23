pub mod assistant;

pub use assistant::{
    AiAction, AiAssistantInput, AiAssistantResult, AiDiagnosticItem, AiProvider, AiRequestPatch,
    AiSuggestedEndpoint, run_assistant, run_smart_local,
};
