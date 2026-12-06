use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};

use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Notify, mpsc};

/// Variables the Claude Code session that started Loom leaves behind. A child that inherits them
/// behaves as part of that session, so Loom never passes them on.
const INHERITED_SESSION_VARIABLES: [&str; 12] = [
    "CLAUDECODE",
    "CLAUDE_PID",
    "CLAUDE_EFFORT",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_CODE_SSE_PORT",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_CHILD_NOTES_DIR",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
];

const STDERR_TAIL: usize = 4_000;

/// How to start Claude Code for one Session.
#[derive(Debug, Clone, Default)]
pub struct Launch {
    pub program: String,
    pub script: Option<String>,
    /// The config dir of the Profile Claude Code runs under. None leaves Loom's own environment.
    pub config_dir: Option<PathBuf>,
    pub cwd: PathBuf,
    pub session_id: String,
    /// Whether Claude Code already holds this conversation, so it is resumed rather than created.
    pub resume: bool,
    pub model: Option<String>,
    pub reasoning_level: Option<String>,
    pub permission_mode: String,
    pub mcp_config: Option<PathBuf>,
    pub plugin_dir: Option<PathBuf>,
    pub allowed_tools: Vec<String>,
    pub disallowed_tools: Vec<String>,
    /// A one-off question rather than a conversation, which Claude Code doesn't keep to resume.
    pub one_off: bool,
}

impl Launch {
    pub fn arguments(&self) -> Vec<String> {
        let mut arguments: Vec<String> = self.script.iter().cloned().collect();

        arguments.extend(
            [
                "-p",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages",
                "--replay-user-messages",
                // Sends permission requests to Loom over stdout instead of denying them.
                "--permission-prompt-tool",
                "stdio",
                "--permission-mode",
            ]
            .map(str::to_owned),
        );
        arguments.push(self.permission_mode.clone());

        arguments.push(if self.resume { "--resume" } else { "--session-id" }.to_owned());
        arguments.push(self.session_id.clone());

        if let Some(model) = &self.model {
            arguments.extend(["--model".to_owned(), model.clone()]);
        }

        if let Some(reasoning_level) = &self.reasoning_level {
            arguments.extend(["--effort".to_owned(), reasoning_level.clone()]);
        }

        if let Some(mcp_config) = &self.mcp_config {
            arguments.extend(["--mcp-config".to_owned(), mcp_config.display().to_string()]);
        }

        if let Some(plugin_dir) = &self.plugin_dir {
            arguments.extend(["--plugin-dir".to_owned(), plugin_dir.display().to_string()]);
        }

        if !self.allowed_tools.is_empty() {
            arguments.push("--allowedTools".to_owned());
            arguments.push(self.allowed_tools.join(","));
        }

        if !self.disallowed_tools.is_empty() {
            arguments.push("--disallowedTools".to_owned());
            arguments.push(self.disallowed_tools.join(","));
        }

        if self.one_off {
            arguments.extend(["--no-session-persistence", "--max-turns", "1"].map(str::to_owned));
        }

        arguments
    }
}

pub enum Output {
    Message(Value),
    /// Claude Code is gone. Carries its exit code and the end of what it wrote to stderr.
    Exited {
        code: Option<i32>,
        stderr: String,
    },
}

/// A running Claude Code process. Dropping it kills the process and everything it started.
pub struct Claude {
    input: mpsc::UnboundedSender<String>,
    kill: Arc<Notify>,
}

/// Claude Code under a Profile's config dir, with its stdio piped and none of the variables that
/// would make it part of another session or let it publish. Killed when dropped.
pub(crate) fn command(program: &str, config_dir: Option<&std::path::Path>) -> Command {
    let mut command = Command::new(program);

    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_remove("APP_KEY")
        // Only Loom publishes, and as the work's User (ADR 0002): an agent never holds a token.
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .kill_on_drop(true);

    for variable in INHERITED_SESSION_VARIABLES {
        command.env_remove(variable);
    }

    if let Some(config_dir) = config_dir {
        command.env("CLAUDE_CONFIG_DIR", config_dir);
    }

    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);

    command
}

impl Claude {
    pub fn start(launch: &Launch) -> std::io::Result<(Self, mpsc::UnboundedReceiver<Output>)> {
        let mut command = command(&launch.program, launch.config_dir.as_deref());
        command.args(launch.arguments()).current_dir(&launch.cwd);

        let mut child = command.spawn()?;
        let pid = child.id();
        let mut stdin = child.stdin.take().expect("stdin is piped");
        let mut lines = BufReader::new(child.stdout.take().expect("stdout is piped")).lines();
        let mut stderr = child.stderr.take().expect("stderr is piped");

        let (input, mut inputs) = mpsc::unbounded_channel::<String>();
        let (outputs, output) = mpsc::unbounded_channel();
        let kill = Arc::new(Notify::new());
        let killed = Arc::clone(&kill);

        let stderr_tail = Arc::new(Mutex::new(String::new()));
        let tail = Arc::clone(&stderr_tail);

        tokio::spawn(async move {
            let mut buffer = [0_u8; 1024];

            while let Ok(read) = stderr.read(&mut buffer).await {
                if read == 0 {
                    break;
                }

                let mut tail = tail.lock().expect("stderr tail");
                tail.push_str(&String::from_utf8_lossy(&buffer[..read]));

                if tail.len() > STDERR_TAIL {
                    let cut = tail.ceil_char_boundary(tail.len() - STDERR_TAIL);
                    tail.drain(..cut);
                }
            }
        });

        tokio::spawn(async move {
            let mut accepting_input = true;

            loop {
                tokio::select! {
                    line = lines.next_line() => match line {
                        Ok(Some(line)) => {
                            if let Ok(message) = serde_json::from_str::<Value>(&line) {
                                let _ = outputs.send(Output::Message(message));
                            }
                        }
                        Ok(None) | Err(_) => break,
                    },
                    line = inputs.recv(), if accepting_input => match line {
                        Some(line) => {
                            let written = async {
                                stdin.write_all(line.as_bytes()).await?;
                                stdin.write_all(b"\n").await?;
                                stdin.flush().await
                            };

                            if written.await.is_err() {
                                accepting_input = false;
                            }
                        }
                        None => accepting_input = false,
                    },
                    () = killed.notified() => {
                        kill_tree(pid).await;
                        let _ = child.start_kill();
                    }
                }
            }

            let code = child.wait().await.ok().and_then(|status| status.code());
            let stderr = stderr_tail.lock().expect("stderr tail").clone();
            let _ = outputs.send(Output::Exited { code, stderr });
        });

        Ok((Self { input, kill }, output))
    }

    /// Writes one message to Claude Code. Returns whether it could still be handed over.
    pub fn send(&self, message: &Value) -> bool {
        self.input.send(message.to_string()).is_ok()
    }

    pub fn kill(&self) {
        self.kill.notify_one();
    }
}

impl Drop for Claude {
    fn drop(&mut self) {
        self.kill();
    }
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Ends the processes Claude Code started along with it: a background task would otherwise outlive
/// its Session and keep the Worktree's files open.
#[cfg(windows)]
async fn kill_tree(pid: Option<u32>) {
    let Some(pid) = pid else { return };

    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .await;
}

#[cfg(not(windows))]
async fn kill_tree(_pid: Option<u32>) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn launch() -> Launch {
        Launch {
            program: "claude".into(),
            session_id: "0000".into(),
            permission_mode: "default".into(),
            ..Launch::default()
        }
    }

    #[test]
    fn a_new_conversation_is_created_under_looms_id() {
        let arguments = launch().arguments().join(" ");

        assert!(arguments.contains("--session-id 0000"));
        assert!(!arguments.contains("--resume"));
        assert!(arguments.contains("--permission-prompt-tool stdio"));
    }

    #[test]
    fn a_known_conversation_is_resumed() {
        let arguments = Launch {
            resume: true,
            ..launch()
        }
        .arguments()
        .join(" ");

        assert!(arguments.contains("--resume 0000"));
        assert!(!arguments.contains("--session-id"));
    }

    #[test]
    fn tool_rules_are_passed_as_one_list_each() {
        let arguments = Launch {
            allowed_tools: vec!["mcp__loom__ask_questions".into(), "mcp__loom__submit_spec".into()],
            disallowed_tools: vec!["Bash(git push *)".into()],
            ..launch()
        }
        .arguments();

        assert!(arguments.contains(&"mcp__loom__ask_questions,mcp__loom__submit_spec".to_owned()));
        assert!(arguments.contains(&"Bash(git push *)".to_owned()));
    }
}
