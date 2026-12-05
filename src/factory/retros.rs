//! Retros: a Session of its own that looks back over an Effort's evidence for what made the work
//! harder than it should have been, in the Project's environment and in Loom itself. Loom gathers
//! the evidence into one file outside the Project before the Session starts, and lists the Trackers
//! the Retro may file to with their open Issues. The Retro runs in the Project's own folder and
//! changes nothing.

use laravel::model::create;
use serde_json::{Value, json};

use super::{efforts, project_config, triage};
use crate::models::draft::status as draft_status;
use crate::models::gate_run::status as gate_status;
use crate::models::session::kind;
use crate::models::ticket::state as ticket_state;
use crate::models::{Draft, Effort, GateRun, Project, Retro, Session, Ticket, TranscriptEvent};
use crate::sessions::{NewSession, SessionHub};

/// The Tracker of the Project the work was done in.
pub const PROJECT: &str = "project";
/// The Tracker of Loom's own Project.
pub const LOOM: &str = "loom";

/// A Tracker a Retro may file Issues to: `project` or `loom`, and the Project it belongs to.
struct Target {
    name: &'static str,
    project: Project,
}

/// Where a Retro on work in `project` may file Issues: the Project's own Tracker when it is
/// GitHub, and Loom's when Loom's own Project is registered.
async fn targets(project: &Project) -> laravel::Result<Vec<Target>> {
    let mut targets = Vec::new();

    if triage::github_tracker(project).await.is_ok() {
        targets.push(Target {
            name: PROJECT,
            project: project.clone(),
        });
    }

    if let Some(loom) = loom_project().await? {
        targets.push(Target {
            name: LOOM,
            project: loom,
        });
    }

    Ok(targets)
}

/// Whether a Retro on work in `project` could file anywhere at all.
pub async fn can_file(project: &Project) -> laravel::Result<bool> {
    Ok(triage::github_tracker(project).await.is_ok() || loom_project().await?.is_some())
}

/// Loom's own Project, when it is registered: the one the Report-a-bug dialog names as Loom.
async fn loom_project() -> laravel::Result<Option<Project>> {
    for project in Project::all().await? {
        if let Ok(config) = triage::github_tracker(&project).await
            && triage::is_loom(config.github_url.as_deref())
        {
            return Ok(Some(project));
        }
    }

    Ok(None)
}

/// Starts a Retro on the Effort, in whatever state it is: Loom writes its evidence, then opens the
/// Retro Session in the Project's own folder. The Effort and its Sessions are left as they are.
pub async fn start_on_effort(effort: &Effort) -> laravel::Result<Session> {
    let project = Project::find_or_fail(effort.project_id).await?;
    let targets = targets(&project).await?;

    if targets.is_empty() {
        return Err(laravel::Error::msg(
            "A Retro files its Issues on GitHub, but this Project's Tracker isn't GitHub issues and Loom's own \
             Project isn't registered.",
        ));
    }

    let mut listed = Vec::with_capacity(targets.len());
    for target in &targets {
        listed.push(target_text(target).await?);
    }

    let evidence = write_evidence(&effort.slug, &effort_evidence(effort, &project).await?).await?;
    let setup = project_config::load(&project).await.stage("retro");
    let session = efforts::create_session(NewSession {
        project_id: Some(project.id),
        effort_id: None,
        ticket_id: None,
        map_id: None,
        decision_id: None,
        kind: kind::RETRO,
        title: format!("Retro: {}", effort.title),
        cwd: project.path.clone(),
        permission_mode: setup.permission_mode,
        model: setup.model,
        reasoning_level: setup.reasoning_level,
    })
    .await?;

    create!(Retro {
        effort_id: effort.id,
        session_id: session.id,
    })
    .await?;

    let hub = laravel::resolve::<SessionHub>().await?;
    hub.changed("efforts", effort.id);

    let prompt = format!(
        "/{skill} the Effort \"{title}\"\n\n\
         Look back on the Effort \"{title}\" of the Project {project} for what made its work harder than it should \
         have been: in the Project's environment, and in Loom's own Skills and Stage prompts. Loom gathered its \
         evidence into one file, which you read and never change: `{evidence}`. It holds every Session's \
         Transcript, the failed Gate runs with their output, the latest Review findings, the Drafts the user sent \
         back with their feedback, and the stuck Tickets.\n\n\
         You change nothing yourself. Each finding is aimed at one of these targets, and only these:\n\n\
         {targets}",
        skill = setup.skill,
        title = effort.title,
        project = project.name,
        evidence = evidence.display(),
        targets = listed.join("\n"),
    );

    hub.send(session.id, &prompt).await?;

    Session::find_or_fail(session.id).await
}

/// A target as the prompt lists it, with its open Issues, which a Retro doesn't propose again.
async fn target_text(target: &Target) -> laravel::Result<String> {
    let what = match target.name {
        PROJECT => "this Project's Tracker, for its guidance, checks and environment",
        _ => "Loom's own Tracker, for Loom's Skills and Stage prompts",
    };
    let issues = triage::listed_issues(&target.project).await?;
    let mut text = format!("- `{}`: {what}.", target.name);

    if issues.is_empty() {
        text.push_str(" It has no open Issues.");
    } else {
        text.push_str(" Its open Issues, which you don't propose again:");

        for issue in issues {
            text.push_str(&format!("\n  - #{} {}", issue.number, issue.title));
        }
    }

    Ok(text)
}

/// Writes the evidence to a file of its own in Loom's home, outside every Project. Its path.
async fn write_evidence(slug: &str, evidence: &str) -> laravel::Result<std::path::PathBuf> {
    let folder = laravel::config()
        .section::<crate::config::loom::Loom>()
        .home_path()
        .join("retros");
    tokio::fs::create_dir_all(&folder).await?;

    let path = std::path::absolute(folder.join(format!("{slug}-{}.md", laravel::str::random(8).to_lowercase())))?;
    tokio::fs::write(&path, evidence).await?;

    Ok(path)
}

/// Everything a Retro reads about the Effort, as Markdown.
async fn effort_evidence(effort: &Effort, project: &Project) -> laravel::Result<String> {
    let standing = if effort.ended_at.is_some() {
        format!("ended in its {} Stage", effort.stage)
    } else {
        format!("in its {} Stage", effort.stage)
    };
    let mut text = format!(
        "# Evidence for a Retro on the Effort \"{}\"\n\n\
         The Effort is in the Project {}, on the {} Route, {standing}. Its idea:\n\n{}\n",
        effort.title,
        project.name,
        effort.route,
        quoted(&effort.idea),
    );

    text.push_str(&sessions_text(effort).await?);
    text.push_str(&failed_gates_text(effort).await?);
    text.push_str(&review_text(effort));
    text.push_str(&sent_back_text(effort).await?);
    text.push_str(&stuck_tickets_text(effort).await?);

    Ok(text)
}

async fn sessions_text(effort: &Effort) -> laravel::Result<String> {
    let sessions = Session::query()
        .filter(Session::effort_id.eq(effort.id))
        .order_by(Session::id.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Transcripts\n");

    for session in sessions {
        text.push_str(&format!(
            "\n### Session {}: {} ({} Session, {})\n",
            session.id,
            session.title,
            session.kind,
            crate::models::session::state::label(&session.state),
        ));

        let events = TranscriptEvent::query()
            .filter(TranscriptEvent::session_id.eq(session.id))
            .order_by(TranscriptEvent::seq.asc())
            .get()
            .await?;

        for event in events {
            if let Some(shown) = event_text(&event.kind, &event.data) {
                text.push('\n');
                text.push_str(&shown);
                text.push('\n');
            }
        }
    }

    Ok(text)
}

/// One Transcript event as the evidence shows it. Thinking and Loom's bookkeeping are left out.
fn event_text(event_kind: &str, data: &Value) -> Option<String> {
    let text = |key: &str| data[key].as_str().unwrap_or_default().trim().to_owned();
    let by = if data["parent_tool_use_id"].is_string() {
        "Claude Code's sub-agent"
    } else {
        "Claude Code"
    };

    match event_kind {
        "user" => Some(format!("**User:**\n\n{}", text("text"))),
        "assistant_text" => Some(format!("**{by}:**\n\n{}", text("text"))),
        "tool_use" => Some(format!(
            "**{by} used `{}`:**\n\n{}",
            text("name"),
            fenced(
                &serde_json::to_string_pretty(&data["input"]).unwrap_or_default(),
                "json"
            )
        )),
        "tool_result" => {
            let failed = if data["is_error"].as_bool() == Some(true) {
                ", which failed"
            } else {
                ""
            };

            Some(format!("**Tool result{failed}:**\n\n{}", fenced(&text("content"), "")))
        }
        "notice" => Some(format!("**Notice ({}):** {}", text("level"), text("text"))),
        "result" if data["is_error"].as_bool() == Some(true) => {
            let errors: Vec<&str> = data["errors"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();

            Some(format!(
                "**The turn ended in an error ({}).** {}",
                text("subtype"),
                errors.join(" ")
            ))
        }
        _ => None,
    }
}

async fn failed_gates_text(effort: &Effort) -> laravel::Result<String> {
    let runs = GateRun::query()
        .filter(GateRun::effort_id.eq(effort.id) & GateRun::status.is_in([gate_status::FAILED, gate_status::ERRORED]))
        .order_by(GateRun::id.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Failed Gate runs\n");

    if runs.is_empty() {
        text.push_str("\nNo Gate run failed.\n");
    }

    for run in runs {
        let exit = run
            .exit_code
            .map(|code| format!(", exit code {code}"))
            .unwrap_or_default();

        text.push_str(&format!(
            "\n### {} ({} Gate), {}{exit}, at {}\n\nIt ran `{}`:\n\n{}\n",
            run.name,
            run.trigger,
            run.status,
            run.created_at,
            run.command,
            fenced(&run.output, ""),
        ));
    }

    Ok(text)
}

fn review_text(effort: &Effort) -> String {
    let mut text = String::from("\n## The latest Review findings\n");
    let Some(review) = &effort.review else {
        text.push_str("\nThe Effort has no Review yet.\n");
        return text;
    };
    let field = |finding: &Value, key: &str| finding[key].as_str().unwrap_or_default().trim().to_owned();

    text.push_str(&format!("\n{}\n", field(review, "summary")));

    for finding in review["findings"].as_array().into_iter().flatten() {
        let file = finding["file"]
            .as_str()
            .map(|file| format!(" in `{file}`"))
            .unwrap_or_default();

        text.push_str(&format!(
            "\n- **{}** ({}, {}){file}: {}\n",
            field(finding, "title"),
            field(finding, "severity"),
            field(finding, "axis"),
            field(finding, "detail"),
        ));
    }

    text
}

async fn sent_back_text(effort: &Effort) -> laravel::Result<String> {
    let drafts = Draft::query()
        .filter(Draft::effort_id.eq(effort.id) & Draft::status.eq(draft_status::CHANGES_REQUESTED))
        .order_by(Draft::id.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Drafts the user sent back\n");

    if drafts.is_empty() {
        text.push_str("\nThe user sent no Draft back.\n");
    }

    for draft in drafts {
        text.push_str(&format!(
            "\n### A {} Draft, sent back at {}\n\nThe user's feedback:\n\n{}\n\nWhat was drafted:\n\n{}\n",
            draft.kind,
            draft.updated_at,
            quoted(draft.feedback.as_deref().unwrap_or("(none)")),
            fenced(
                &serde_json::to_string_pretty(&draft.payload).unwrap_or_default(),
                "json"
            ),
        ));
    }

    Ok(text)
}

async fn stuck_tickets_text(effort: &Effort) -> laravel::Result<String> {
    let tickets = Ticket::query()
        .filter(Ticket::effort_id.eq(effort.id) & Ticket::state.eq(ticket_state::STUCK))
        .order_by(Ticket::position.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Stuck Tickets\n");

    if tickets.is_empty() {
        text.push_str("\nNo Ticket is stuck.\n");
    }

    for ticket in tickets {
        let session = ticket
            .session_id
            .map(|session_id| format!(" Its Session is Session {session_id} above."))
            .unwrap_or_default();

        text.push_str(&format!(
            "\n### Ticket {}: {}\n\n{}\n\nAcceptance criteria:\n\n{}\n{session}\n",
            ticket.position,
            ticket.title,
            ticket.what_to_build.trim(),
            efforts::checklist(&ticket.criteria()),
        ));
    }

    Ok(text)
}

/// `text` in a code block whose fence no run of backticks inside it can close.
fn fenced(text: &str, language: &str) -> String {
    let longest = text
        .split(|character| character != '`')
        .map(str::len)
        .max()
        .unwrap_or(0);
    let fence = "`".repeat(longest.max(2) + 1);

    format!("{fence}{language}\n{}\n{fence}", text.trim_end())
}

fn quoted(text: &str) -> String {
    text.trim()
        .lines()
        .map(|line| format!("> {line}").trim_end().to_owned())
        .collect::<Vec<_>>()
        .join("\n")
}

/// The Effort's Retros, latest first, as its page lists them.
pub async fn of_effort(effort_id: i64) -> laravel::Result<Vec<Retro>> {
    Retro::query()
        .filter(Retro::effort_id.eq(effort_id))
        .order_by(Retro::id.desc())
        .get()
        .await
}

/// The Retro a Retro Session is, as its page shows it: with the Effort it looks back on.
pub async fn of_session(session: &Session) -> laravel::Result<Option<Value>> {
    if session.kind != kind::RETRO {
        return Ok(None);
    }

    let Some(retro) = Retro::first_where(Retro::session_id.eq(session.id)).await? else {
        return Ok(None);
    };
    let effort = match retro.effort_id {
        Some(effort_id) => Effort::find(effort_id).await?,
        None => None,
    };

    Ok(Some(json!({
        "id": retro.id,
        "filed": retro.filed,
        "created_at": retro.created_at,
        "effort": effort.map(|effort| json!({ "id": effort.id, "title": effort.title })),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fence_is_longer_than_any_run_of_backticks_inside_it() {
        assert_eq!(fenced("plain", ""), "```\nplain\n```");
        assert_eq!(fenced("a ```rust``` block", "md"), "````md\na ```rust``` block\n````");
    }
}
