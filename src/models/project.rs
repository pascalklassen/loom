use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub path: String,
    /// Loom's own git repository for a Folder Project, whose work tree is the folder (ADR 0007).
    /// None for a git Project.
    pub git_dir: Option<String>,
    /// How a Folder Project's first Snapshot is going. None for a git Project.
    pub snapshot_state: Option<String>,
    /// Why the first Snapshot failed, when it did.
    pub snapshot_error: Option<String>,
    /// How this machine's Commits in the Project are written, over what `.loom/config.yaml` says.
    pub commit_style: Option<String>,
    /// The model that drafts a Commit's message here, over what `.loom/config.yaml` says.
    pub commit_model: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Project {
    pub fn is_folder(&self) -> bool {
        self.git_dir.is_some()
    }

    /// The git repository the Project's Effort branches and Worktrees live in: its own, or for a
    /// Folder Project, Loom's repository for the folder.
    pub fn repository(&self) -> &str {
        self.git_dir.as_deref().unwrap_or(&self.path)
    }

    /// Why Efforts can't start in the Project yet, if they can't.
    pub fn efforts_refused(&self) -> Option<String> {
        match self.snapshot_state.as_deref() {
            None | Some(snapshot_state::DONE) => None,
            Some(snapshot_state::FAILED) => {
                Some("The first Snapshot of this folder failed, so Efforts can't start.".to_owned())
            }
            Some(_) => Some(
                "Loom is still taking the first Snapshot of this folder. Efforts can start once it is done.".to_owned(),
            ),
        }
    }
}

pub mod snapshot_state {
    pub const TAKING: &str = "taking";
    pub const DONE: &str = "done";
    pub const FAILED: &str = "failed";
}
