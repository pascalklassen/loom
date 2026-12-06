//! Retros: a Session of its own that looks back over a Chat's or an Effort's evidence for what made
//! the work harder than it should have been, in the Project's environment and in Loom itself. Loom
//! gathers the evidence into one file outside the Project before the Session starts, and lists the
//! Trackers the Retro may file to with their open Issues. The Retro runs in the Project's own
//! folder, or in a scratch folder for a Chat with no Project, and changes nothing.
//! It proposes Issues as a Draft, and Loom files the ones the user ticks. The same Draft holds the
//! Deepening opportunities an Architecture scan's pick leaves over.

use laravel::model::{create, update};
use serde_json::{Value, json};

use super::github::Identity;
use super::{efforts, handoffs, project_config, triage};
use crate::models::draft::{kind as draft_kind, status as draft_status};
use crate::models::gate_run::status as gate_status;
use crate::models::session::{kind, state as session_state};
use crate::models::ticket::state as ticket_state;
use crate::models::{Draft, Effort, GateRun, Project, Retro, Session, Ticket, TranscriptEvent, User};
use crate::sessions::{NewSession, SessionHub};

/// The Tracker of the Project the work was done in.
pub const PROJECT: &str = "project";
/// The Tracker of Loom's own Project.
pub const LOOM: &str = "loom";
pub const TARGETS: [&str; 2] = [PROJECT, LOOM];

/// A Tracker a Retro may file Issues to: `project` or `loom`, and the Project it belongs to.
struct Target {
    name: &'static str,
    project: Project,
}

/// Where a Retro on work in `project` may file Issues: the Project's own Tracker when it is
/// GitHub, and Loom's when Loom's own Project is registered. Work in no Project files only to Loom.
async fn targets(project: Option<&Project>) -> laravel::Result<Vec<Target>> {
    let mut targets = Vec::new();

    if let Some(project) = project
        && triage::github_tracker(project).await.is_ok()
    {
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

/// The Project of that id, when there is one and Loom still has it.
async fn project_of(project_id: Option<i64>) -> laravel::Result<Option<Project>> {
    match project_id {
        Some(project_id) => Project::find(project_id).await,
        None => Ok(None),
    }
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

/// What a Retro looks back on.
enum LookedBackOn {
    Effort(Box<Effort>),
    Chat(Box<Session>),
}

impl LookedBackOn {
    fn title(&self) -> &str {
        match self {
            Self::Effort(effort) => &effort.title,
            Self::Chat(chat) => &chat.title,
        }
    }

    /// How the prompt and a filed Issue name it.
    fn name(&self) -> String {
        match self {
            Self::Effort(effort) => format!("the Effort \"{}\"", effort.title),
            Self::Chat(chat) => format!("the Chat \"{}\"", chat.title),
        }
    }

    /// Its name, with what finds it again in Loom: the Effort's slug, or the Chat's Session.
    fn traced(&self) -> String {
        match self {
            Self::Effort(effort) => format!("{} (`{}`)", self.name(), effort.slug),
            Self::Chat(chat) => format!("{} (Session {})", self.name(), chat.id),
        }
    }
}

/// Starts a Retro on the Effort, in whatever state it is: Loom writes its evidence, then opens the
/// Retro Session in the Project's own folder. The Effort and its Sessions are left as they are.
pub async fn start_on_effort(user: &User, effort: &Effort) -> laravel::Result<Session> {
    let project = Project::find_or_fail(effort.project_id).await?;
    let evidence = effort_evidence(effort, &project).await?;

    start(
        user,
        LookedBackOn::Effort(Box::new(effort.clone())),
        Some(project),
        &effort.slug,
        &evidence,
    )
    .await
}

/// Starts a Retro on the Chat, in whatever state it is: Loom writes its Transcript as the evidence,
/// then opens the Retro Session in the Chat's Project folder, or in a scratch folder of its own when
/// the Chat has no Project. The Chat's Session is left as it is.
pub async fn start_on_chat(user: &User, chat: &Session) -> laravel::Result<Session> {
    if chat.kind != kind::CHAT {
        return Err(laravel::Error::msg("A Retro looks back on a Chat or an Effort."));
    }

    let project = project_of(chat.project_id).await?;
    let evidence = chat_evidence(chat, project.as_ref()).await?;

    start(
        user,
        LookedBackOn::Chat(Box::new(chat.clone())),
        project,
        &format!("chat-{}", chat.id),
        &evidence,
    )
    .await
}

/// Writes the evidence, opens the Retro Session in the Project's folder or a scratch folder, records
/// the Retro, and sends the prompt naming the evidence and the targets. Refused with no target.
async fn start(
    user: &User,
    looked_back_on: LookedBackOn,
    project: Option<Project>,
    slug: &str,
    evidence: &str,
) -> laravel::Result<Session> {
    let targets = targets(project.as_ref()).await?;

    if targets.is_empty() {
        return Err(laravel::Error::msg(match project {
            Some(_) => {
                "A Retro files its Issues on GitHub, but this Project's Tracker isn't GitHub issues and Loom's own \
                 Project isn't registered."
            }
            None => {
                "A Retro on a Chat with no Project files its Issues to Loom, but Loom's own Project isn't \
                 registered."
            }
        }));
    }

    let identity = Identity::of(user);
    let mut listed = Vec::with_capacity(targets.len());
    for target in &targets {
        listed.push(target_text(target, &identity).await?);
    }

    let evidence = write_evidence(slug, evidence).await?;
    let setup = match &project {
        Some(project) => project_config::load(project).await.stage("retro"),
        None => project_config::default_stage("retro"),
    };
    let cwd = match &project {
        Some(project) => project.path.clone(),
        None => retros_folder()
            .join(laravel::str::uuid().to_string())
            .display()
            .to_string(),
    };
    let name = looked_back_on.name();
    let session = efforts::create_session(NewSession {
        user_id: user.id,
        project_id: project.as_ref().map(|project| project.id),
        effort_id: None,
        ticket_id: None,
        map_id: None,
        decision_id: None,
        kind: kind::RETRO,
        title: format!("Retro: {}", looked_back_on.title()),
        cwd,
        permission_mode: setup.permission_mode,
        model: setup.model,
        reasoning_level: setup.reasoning_level,
    })
    .await?;

    let hub = laravel::resolve::<SessionHub>().await?;

    match &looked_back_on {
        LookedBackOn::Effort(effort) => {
            create!(Retro {
                user_id: user.id,
                effort_id: effort.id,
                session_id: session.id,
                evidence_path: (Some(evidence.display().to_string())),
            })
            .await?;
            hub.changed("efforts", effort.id, effort.user_id);
        }
        LookedBackOn::Chat(chat) => {
            create!(Retro {
                user_id: user.id,
                chat_session_id: chat.id,
                session_id: session.id,
                evidence_path: (Some(evidence.display().to_string())),
            })
            .await?;
            hub.changed("sessions", chat.id, chat.user_id);
        }
    }

    let (holds, of_project) = match &looked_back_on {
        LookedBackOn::Effort(_) => (
            "every Session's Transcript, the failed Gate runs with their output, the latest Review findings, the \
             Drafts the user sent back with their feedback, and the stuck Tickets",
            project
                .as_ref()
                .map(|project| format!(" of the Project {}", project.name)),
        ),
        LookedBackOn::Chat(_) => (
            "the Chat's Transcript",
            project
                .as_ref()
                .map(|project| format!(" in the Project {}", project.name)),
        ),
    };
    let prompt = format!(
        "/{skill} {name}\n\n\
         Look back on {name}{of_project} for what made its work harder than it should have been: in the \
         Project's environment, and in Loom's own Skills and Stage prompts. Loom gathered its evidence into one \
         file, which you read and never change: `{evidence}`. It holds {holds}.\n\n\
         You change nothing yourself. Each finding is aimed at one of these targets, and only these:\n\n\
         {targets}",
        skill = setup.skill,
        of_project = of_project.unwrap_or_default(),
        evidence = evidence.display(),
        targets = listed.join("\n"),
    );

    hub.send(session.id, &prompt).await?;

    Session::find_or_fail(session.id).await
}

/// A target as the prompt lists it, with its open Issues read as the Retro's User, which a Retro
/// doesn't propose again. A User without a token to read them with gets none listed.
async fn target_text(target: &Target, identity: &Identity) -> laravel::Result<String> {
    let what = match target.name {
        PROJECT => "this Project's Tracker, for its guidance, checks and environment",
        _ => "Loom's own Tracker, for Loom's Skills and Stage prompts",
    };
    let mut text = format!("- `{}`: {what}.", target.name);

    if identity.is_missing() {
        return Ok(text);
    }

    let issues = triage::listed_issues(&target.project, identity).await?;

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

/// Where Loom keeps Retros' evidence and scratch folders, in its home, outside every Project.
fn retros_folder() -> std::path::PathBuf {
    laravel::config()
        .section::<crate::config::loom::Loom>()
        .home_path()
        .join("retros")
}

/// Writes the evidence to a file of its own in Loom's home, outside every Project. Its path.
async fn write_evidence(slug: &str, evidence: &str) -> laravel::Result<std::path::PathBuf> {
    let folder = retros_folder();
    tokio::fs::create_dir_all(&folder).await?;

    let path = std::path::absolute(folder.join(format!("{slug}-{}.md", laravel::str::random(8).to_lowercase())))?;
    tokio::fs::write(&path, evidence).await?;

    Ok(path)
}

/// Everything a Retro reads about the Chat, as Markdown: its Transcript.
async fn chat_evidence(chat: &Session, project: Option<&Project>) -> laravel::Result<String> {
    let place = match project {
        Some(project) => format!("in the Project {}", project.name),
        None => "in no Project".to_owned(),
    };
    let mut text = format!(
        "# Evidence for a Retro on the Chat \"{}\"\n\nThe Chat is {place}.\n\n## Transcript\n",
        chat.title
    );

    text.push_str(&transcript_text(chat).await?);

    Ok(text)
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
        .filter(Session::effort_id.eq(effort.id) & Session::user_id.eq(effort.user_id))
        .order_by(Session::id.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Transcripts\n");

    for session in sessions {
        text.push_str(&transcript_text(&session).await?);
    }

    Ok(text)
}

/// The Session's Transcript, under a heading naming it.
async fn transcript_text(session: &Session) -> laravel::Result<String> {
    let mut text = format!(
        "\n### Session {}: {} ({} Session, {})\n",
        session.id,
        session.title,
        session.kind,
        crate::models::session::state::label(&session.state),
    );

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

/// Every Draft the user sent back, with their feedback: only sending back leaves feedback on a
/// Draft, and the rework that follows supersedes it, so its status no longer says it was sent back.
async fn sent_back_text(effort: &Effort) -> laravel::Result<String> {
    let drafts = Draft::query()
        .filter(Draft::effort_id.eq(effort.id) & Draft::feedback.is_not_null() & Draft::feedback.ne(""))
        .order_by(Draft::id.asc())
        .get()
        .await?;
    let mut text = String::from("\n## Drafts the user sent back\n");

    if drafts.is_empty() {
        text.push_str("\nThe user sent no Draft back.\n");
    }

    for draft in drafts {
        text.push_str(&format!(
            "\n### A {} Draft the user sent back{}\n\nThe user's feedback:\n\n{}\n\nWhat was drafted:\n\n{}\n",
            draft.kind,
            if draft.status == draft_status::SUPERSEDED {
                ", and Claude Code reworked"
            } else {
                ""
            },
            quoted(draft.feedback.as_deref().unwrap_or_default()),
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

/// Puts the Issues a Retro Session proposes in front of the user as a Draft, in place of any it
/// proposed before. Refuses an Issue aimed at a target this Retro can't file to.
pub async fn issues_proposed(session: &Session, issues: Vec<Value>) -> laravel::Result<Result<(), String>> {
    let Some(retro) = Retro::first_where(Retro::session_id.eq(session.id)).await? else {
        return Ok(Err("This Session is no Retro.".to_owned()));
    };
    let project = project_of(session.project_id).await?;
    let targets = targets(project.as_ref()).await?;

    for (index, issue) in issues.iter().enumerate() {
        let target = issue["target"].as_str().unwrap_or_default();

        if !targets.iter().any(|known| known.name == target) {
            let names: Vec<String> = targets.iter().map(|known| format!("`{}`", known.name)).collect();

            return Ok(Err(format!(
                "Issue {} is aimed at `{target}`, but this Retro can't file there. It may file to: {}.",
                index + 1,
                names.join(", ")
            )));
        }
    }

    let payload = json!({
        "issues": issues,
        "targets": targets
            .iter()
            .map(|target| (target.name.to_owned(), json!(target.project.id)))
            .collect::<serde_json::Map<_, _>>(),
        "origin": origin(&retro).await?,
    });

    supersede_pending(session.id).await?;

    create!(Draft {
        session_id: session.id,
        kind: draft_kind::PROPOSED_ISSUES,
        status: draft_status::PENDING,
        payload: (payload),
    })
    .await?;

    let hub = laravel::resolve::<SessionHub>().await?;
    hub.notice(
        session.id,
        "Submitted the proposed Issues as a Draft for your approval.",
        "info",
    )
    .await?;
    changed(&hub, &retro);

    Ok(Ok(()))
}

/// Applies the user's decision on proposed Issues. Approved, Loom files the ticked ones, by their
/// 1-based positions. A Retro then records how many, and is done; the Grill that proposed an
/// Architecture scan's leftovers carries on. Sent back, the Draft goes to the Retro Session with
/// the user's comment.
pub async fn decide_draft(
    mut draft: Draft,
    approve: bool,
    feedback: Option<String>,
    ticked: &[i64],
) -> laravel::Result<()> {
    let retro = Retro::first_where(Retro::session_id.eq(draft.session_id)).await?;
    let hub = laravel::resolve::<SessionHub>().await?;

    if !approve {
        let Some(retro) = retro else {
            return Err(laravel::Error::msg(NOT_REWORKABLE));
        };

        efforts::settle_draft(&mut draft, "proposed Issues", false, feedback).await?;
        changed(&hub, &retro);

        return Ok(());
    }

    if draft.status != draft_status::PENDING {
        laravel::abort!(409, "This Draft has already been decided.");
    }

    let filed = file_ticked(&mut draft, ticked).await?;

    if let Some(retro) = &retro {
        update!(Retro::query().filter(Retro::id.eq(retro.id)) { filed: filed }).await?;
    }

    efforts::settle_draft(&mut draft, "proposed Issues", true, None).await?;

    let Some(retro) = retro else {
        hub.notice(draft.session_id, &format!("Loom filed {}.", issue_count(filed)), "info")
            .await?;
        let owner = Session::find_or_fail(draft.session_id).await?.user_id;
        hub.changed("sessions", draft.session_id, owner);

        if let Some(effort_id) = draft.effort_id {
            hub.changed("efforts", effort_id, owner);
        }

        return Ok(());
    };

    if Session::find_or_fail(retro.session_id).await?.state != session_state::ENDED {
        hub.notice(
            retro.session_id,
            &format!("Loom filed {}, so this Retro is done.", issue_count(filed)),
            "info",
        )
        .await?;
        hub.end(retro.session_id).await?;
    }

    changed(&hub, &retro);

    Ok(())
}

/// Why proposed Issues no Retro made can't be sent back: the Grill that proposed an Architecture
/// scan's leftovers has no tool to propose them again.
pub const NOT_REWORKABLE: &str = "The opportunities left over can't be reworked. File the ones worth keeping, or none.";

/// Whether the user may send the proposed Issues back: only a Retro's can be proposed again.
pub async fn reworkable(draft: &Draft) -> laravel::Result<bool> {
    Ok(Retro::first_where(Retro::session_id.eq(draft.session_id))
        .await?
        .is_some())
}

fn issue_count(filed: i64) -> String {
    match filed {
        0 => "no Issues".to_owned(),
        1 => "1 Issue".to_owned(),
        filed => format!("{filed} Issues"),
    }
}

/// Puts the Architecture scan's Deepening opportunities the user didn't carry in front of them as
/// proposed Issues for the Project's Tracker: each an enhancement whose body is its card.
pub async fn leftovers_proposed<'a>(
    effort: &Effort,
    grill: &Session,
    project: &Project,
    leftovers: impl IntoIterator<Item = &'a Value>,
) -> laravel::Result<()> {
    let issues: Vec<Value> = leftovers
        .into_iter()
        .map(|opportunity| {
            json!({
                "title": opportunity["title"],
                "body": card(opportunity),
                "category": triage::ENHANCEMENT,
                "target": PROJECT,
            })
        })
        .collect();

    if issues.is_empty() {
        return Ok(());
    }

    create!(Draft {
        effort_id: effort.id,
        session_id: grill.id,
        kind: draft_kind::PROPOSED_ISSUES,
        status: draft_status::PENDING,
        payload: (json!({
            "issues": issues,
            "targets": { PROJECT: project.id },
            "origin": format!(
                "_Filed by Loom from the Architecture scan of {} in the Project {}._",
                LookedBackOn::Effort(Box::new(effort.clone())).traced(),
                project.name
            ),
        })),
    })
    .await?;

    laravel::resolve::<SessionHub>()
        .await?
        .notice(
            grill.id,
            "Proposed the opportunities left over as Issues, for your approval.",
            "info",
        )
        .await
}

/// A Deepening opportunity's card as Markdown, its diagrams in Mermaid blocks.
fn card(opportunity: &Value) -> String {
    let field = |key: &str| opportunity[key].as_str().map(str::trim).filter(|text| !text.is_empty());
    let strength = handoffs::STRENGTHS
        .iter()
        .find(|(strength, _)| field("strength") == Some(*strength))
        .map_or("Speculative", |(_, label)| label);
    let files: Vec<String> = opportunity["files"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(|file| format!("- `{file}`"))
        .collect();
    let mut text = format!("**Strength:** {strength}\n\n**Files:**\n\n{}\n", files.join("\n"));

    for (heading, key) in [
        ("Problem", "problem"),
        ("Proposed change", "change"),
        ("Benefits", "benefits"),
        ("ADR conflict", "adr_conflict"),
    ] {
        if let Some(section) = field(key) {
            text.push_str(&format!("\n## {heading}\n\n{section}\n"));
        }
    }

    for (heading, key) in [("Before", "before"), ("After", "after")] {
        if let Some(diagram) = field(key) {
            text.push_str(&format!("\n## {heading}\n\n{}\n", fenced(diagram, "mermaid")));
        }
    }

    text
}

/// Files the proposed Issues at the ticked positions, each on its target's Tracker with the line
/// naming where it came from. Each one's number is kept on the Draft as it is filed, so approving
/// again after a failure part-way files none twice. How many are filed.
async fn file_ticked(draft: &mut Draft, ticked: &[i64]) -> laravel::Result<i64> {
    let mut positions = ticked.to_vec();
    positions.sort_unstable();
    positions.dedup();

    let count = draft.payload["issues"].as_array().map_or(0, Vec::len) as i64;
    let identity = Identity::of_user(Session::find_or_fail(draft.session_id).await?.user_id).await?;

    if let Some(position) = positions.iter().find(|position| !(1..=count).contains(*position)) {
        return Err(laravel::Error::msg(format!(
            "The Draft has no Issue {position}, so Loom filed nothing."
        )));
    }

    for position in &positions {
        let index = (*position - 1) as usize;
        let issue = draft.payload["issues"][index].clone();

        if issue["number"].is_i64() {
            continue;
        }

        let field = |key: &str| issue[key].as_str().unwrap_or_default().trim().to_owned();
        let project_id = draft.payload["targets"][field("target")]
            .as_i64()
            .ok_or_else(|| laravel::Error::msg(format!("Issue {position} has no target to file to")))?;
        let project = Project::find_or_fail(project_id).await?;
        let body = format!(
            "{}\n\n{}",
            field("body"),
            draft.payload["origin"].as_str().unwrap_or_default()
        );
        let number = triage::file(&identity, &project, &field("title"), &body, &field("category")).await?;

        let mut payload = draft.payload.clone();
        payload["issues"][index]["number"] = json!(number);
        update!(draft { payload: payload }).await?;
    }

    Ok(positions.len() as i64)
}

/// The Retro Session was ended, so its proposed Issues no longer wait on the user.
pub async fn session_ended(session: &Session) -> laravel::Result<()> {
    let Some(retro) = Retro::first_where(Retro::session_id.eq(session.id)).await? else {
        return Ok(());
    };

    supersede_pending(session.id).await?;
    changed(&*laravel::resolve::<SessionHub>().await?, &retro);

    Ok(())
}

/// Forgets the Retros that looked back on a Chat Loom forgets, with their Sessions, their evidence
/// and the Issues they proposed. What they filed stays in the Tracker.
pub async fn delete_of_chat(chat_session_id: i64) -> laravel::Result<()> {
    delete_all(
        Retro::query()
            .filter(Retro::chat_session_id.eq(chat_session_id))
            .get()
            .await?,
    )
    .await
}

/// Forgets the Retros that looked back on an Effort Loom forgets, as `delete_of_chat`.
pub async fn delete_of_effort(effort_id: i64) -> laravel::Result<()> {
    delete_all(Retro::query().filter(Retro::effort_id.eq(effort_id)).get().await?).await
}

async fn delete_all(retros: Vec<Retro>) -> laravel::Result<()> {
    let hub = laravel::resolve::<SessionHub>().await?;

    for retro in retros {
        hub.delete(retro.session_id).await?;
        Draft::query()
            .filter(Draft::session_id.eq(retro.session_id))
            .delete()
            .await?;
        if let Some(evidence) = &retro.evidence_path
            && let Err(error) = tokio::fs::remove_file(evidence).await
            && error.kind() != std::io::ErrorKind::NotFound
        {
            laravel::report(laravel::Error::from(error));
        }

        retro.delete().await?;
    }

    Ok(())
}

/// The Session's proposed Issues that still wait on the user no longer do.
async fn supersede_pending(session_id: i64) -> laravel::Result<()> {
    update!(Draft::query().filter(
        Draft::session_id.eq(session_id)
            & Draft::kind.eq(draft_kind::PROPOSED_ISSUES)
            & Draft::status.eq(draft_status::PENDING)
    ) {
        status: draft_status::SUPERSEDED,
    })
    .await?;

    Ok(())
}

fn changed(hub: &SessionHub, retro: &Retro) {
    hub.changed("sessions", retro.session_id, retro.user_id);

    if let Some(effort_id) = retro.effort_id {
        hub.changed("efforts", effort_id, retro.user_id);
    }

    if let Some(chat_session_id) = retro.chat_session_id {
        hub.changed("sessions", chat_session_id, retro.user_id);
    }
}

/// Whether the Retro's proposed Issues wait on the user.
async fn needs_you(retro: &Retro) -> laravel::Result<bool> {
    Ok(Draft::query()
        .filter(
            Draft::session_id.eq(retro.session_id)
                & Draft::kind.eq(draft_kind::PROPOSED_ISSUES)
                & Draft::status.eq(draft_status::PENDING),
        )
        .count()
        .await?
        > 0)
}

/// The Effort's Retros, latest first, as its page lists them, and whether it offers another: only
/// where a Retro could file somewhere.
pub async fn of_effort(effort: &Effort, project: &Project) -> laravel::Result<(Vec<Value>, bool)> {
    listing(&LookedBackOn::Effort(Box::new(effort.clone())), Some(project)).await
}

/// The Chat's Retros and whether it offers another, as `of_effort`. Other Sessions have none.
pub async fn of_chat(session: &Session) -> laravel::Result<(Vec<Value>, bool)> {
    if session.kind != kind::CHAT {
        return Ok((Vec::new(), false));
    }

    let project = project_of(session.project_id).await?;

    listing(&LookedBackOn::Chat(Box::new(session.clone())), project.as_ref()).await
}

async fn listing(looked_back_on: &LookedBackOn, project: Option<&Project>) -> laravel::Result<(Vec<Value>, bool)> {
    let on = match looked_back_on {
        LookedBackOn::Effort(effort) => Retro::effort_id.eq(effort.id),
        LookedBackOn::Chat(chat) => Retro::chat_session_id.eq(chat.id),
    };
    let retros = Retro::query().filter(on).order_by(Retro::id.desc()).get().await?;
    let mut listed = Vec::with_capacity(retros.len());

    for retro in retros {
        listed.push(json!({
            "id": retro.id,
            "session_id": retro.session_id,
            "filed": retro.filed,
            "created_at": retro.created_at,
            "needs_you": needs_you(&retro).await?,
        }));
    }

    Ok((listed, !targets(project).await?.is_empty()))
}

/// Where the page goes once the Retro Session is ended: back to the Chat or Effort it looked back
/// on, while Loom still has it. Not a Retro Session, or looking back on what's gone: none.
pub async fn return_to(session: &Session) -> laravel::Result<Option<String>> {
    if session.kind != kind::RETRO {
        return Ok(None);
    }

    let Some(retro) = Retro::first_where(Retro::session_id.eq(session.id)).await? else {
        return Ok(None);
    };

    Ok(match looked_back_on(&retro).await? {
        Some(LookedBackOn::Effort(effort)) => Some(format!("/efforts/{}", effort.id)),
        Some(LookedBackOn::Chat(chat)) => Some(format!("/sessions/{}", chat.id)),
        None => None,
    })
}

/// The line an Issue filed from the Retro ends with, naming the Chat or Effort it came from, and
/// its Project, since the Issue may be filed on Loom's Tracker rather than the Project's.
async fn origin(retro: &Retro) -> laravel::Result<String> {
    let came_from = looked_back_on(retro)
        .await?
        .map_or_else(|| "work Loom no longer has".to_owned(), |on| on.traced());
    let project = project_of(
        Session::find(retro.session_id)
            .await?
            .and_then(|session| session.project_id),
    )
    .await?;
    let place = match project {
        Some(project) => format!(" in the Project {}", project.name),
        None => String::new(),
    };

    Ok(format!("_Filed by Loom from a Retro on {came_from}{place}._"))
}

/// The Effort or the Chat Session the Retro looks back on, while Loom still has it.
async fn looked_back_on(retro: &Retro) -> laravel::Result<Option<LookedBackOn>> {
    if let Some(effort_id) = retro.effort_id {
        return Ok(Effort::find(effort_id)
            .await?
            .map(|effort| LookedBackOn::Effort(Box::new(effort))));
    }

    match retro.chat_session_id {
        Some(chat_session_id) => Ok(Session::find(chat_session_id)
            .await?
            .map(|chat| LookedBackOn::Chat(Box::new(chat)))),
        None => Ok(None),
    }
}

/// The Retro a Retro Session is, as its page shows it: with the Chat or Effort it looks back on.
pub async fn of_session(session: &Session) -> laravel::Result<Option<Value>> {
    if session.kind != kind::RETRO {
        return Ok(None);
    }

    let Some(retro) = Retro::first_where(Retro::session_id.eq(session.id)).await? else {
        return Ok(None);
    };
    let (effort, chat) = match looked_back_on(&retro).await? {
        Some(LookedBackOn::Effort(effort)) => (Some(json!({ "id": effort.id, "title": effort.title })), None),
        Some(LookedBackOn::Chat(chat)) => (None, Some(json!({ "id": chat.id, "title": chat.title }))),
        None => (None, None),
    };

    let drafts = Draft::query()
        .filter(Draft::session_id.eq(session.id) & Draft::kind.eq(draft_kind::PROPOSED_ISSUES))
        .order_by(Draft::id.desc())
        .get()
        .await?;

    Ok(Some(json!({
        "id": retro.id,
        "filed": retro.filed,
        "created_at": retro.created_at,
        "effort": effort,
        "chat": chat,
        "needs_you": needs_you(&retro).await?,
        "drafts": drafts,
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
