//! Loom's look in the terminal: the greens of its logo, and a shuttle passing through the warp.

use cliclack::{Theme, ThemeState};
use console::Style;
use laravel::console::Console;

const WARP: &str = "#4a7563";
const WEFT: &str = "#2d5a47";

struct LoomTheme;

impl Theme for LoomTheme {
    fn bar_color(&self, state: &ThemeState) -> Style {
        match state {
            ThemeState::Active => Style::new().color256(72),
            ThemeState::Cancel => Style::new().red(),
            ThemeState::Submit => Style::new().bright().black(),
            ThemeState::Error(_) => Style::new().yellow(),
        }
    }

    fn spinner_chars(&self) -> String {
        // One frame a character, as the shuttle turns; the last is shown once the work is done.
        "┃╲━╱┃╲━╱╋".to_owned()
    }
}

/// Puts Loom's theme on the prompts and spinners, and weaves its mark above what follows.
pub fn weave(console: &mut Console) {
    cliclack::set_theme(LoomTheme);

    console.new_line();
    console.markup(format!(
        "  <fg={WEFT}>━━</><fg={WARP}>┃</><fg={WEFT}>━━━━</>  <options=bold>loom</>"
    ));
    console.markup(format!(
        "  <fg={WARP}>┃</><fg={WEFT}>━━━━</><fg={WARP}>┃</><fg={WEFT}>━</>  <fg=gray>a personal software factory</>"
    ));
    console.new_line();
}
