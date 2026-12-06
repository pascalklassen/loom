use laravel::model::model;
use laravel::time::Timestamp;

use super::{Effort, Map, Release, Session, Triage, User, effort, map, release, session, triage};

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
    /// What the user said to excluding the Project's Worktrees from Defender's scans. None until
    /// Loom has asked.
    pub defender_exclusion: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Project {
    /// Whether any User who hasn't been removed still has a Chat, Effort, Map, Triage or Release
    /// open in the Project, or any other Session not yet ended. A removed User's work never holds
    /// the Project.
    pub async fn has_open_work(&self) -> laravel::Result<bool> {
        let users = User::ids_not_removed().await?;

        let sessions = Session::query()
            .filter(
                Session::project_id.eq(self.id)
                    & Session::user_id.is_in(users.clone())
                    & Session::state.ne(session::state::ENDED),
            )
            .count()
            .await?;
        let efforts = Effort::query()
            .filter(
                Effort::project_id.eq(self.id)
                    & Effort::user_id.is_in(users.clone())
                    & Effort::ended_at.is_null()
                    & Effort::stage.ne(effort::stage::DONE),
            )
            .count()
            .await?;
        let maps = Map::query()
            .filter(
                Map::project_id.eq(self.id)
                    & Map::user_id.is_in(users.clone())
                    & Map::ended_at.is_null()
                    & Map::state.ne(map::state::DONE),
            )
            .count()
            .await?;
        let triages = Triage::query()
            .filter(
                Triage::project_id.eq(self.id)
                    & Triage::user_id.is_in(users.clone())
                    & Triage::state.eq(triage::state::RUNNING),
            )
            .count()
            .await?;
        let releases = Release::query()
            .filter(
                Release::project_id.eq(self.id)
                    & Release::user_id.is_in(users)
                    & Release::state.is_in(release::state::OPEN),
            )
            .count()
            .await?;

        Ok(sessions + efforts + maps + triages + releases > 0)
    }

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

pub mod defender_exclusion {
    pub const EXCLUDED: &str = "excluded";
    pub const DECLINED: &str = "declined";
}

pub mod snapshot_state {
    pub const TAKING: &str = "taking";
    pub const DONE: &str = "done";
    pub const FAILED: &str = "failed";
}
