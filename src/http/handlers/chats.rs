use laravel::auth::Authenticated;
use laravel::config::Section;
use laravel::prelude::*;

use crate::config::loom::Loom;
use crate::factory::retros;
use crate::models::session::{PERMISSION_MODES, kind};
use crate::models::{Project, Retro, Session, SessionPolicy, User};
use crate::sessions::{NewSession, SessionHub};

#[laravel::input]
#[validate(anyone)]
pub struct NewChat {
    prompt: Option<String>,
    project_id: Option<i64>,
    model: Option<String>,
    #[validate(one_of("low", "medium", "high", "xhigh", "max"))]
    reasoning_level: Option<String>,
    permission_mode: Option<String>,
    skill: Option<String>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    hub: Inject<SessionHub>,
    loom: Section<Loom>,
    Valid(input): Valid<NewChat>,
) -> laravel::Result<Redirect> {
    let prompt = input.prompt.unwrap_or_default();
    let skill = input
        .skill
        .map(|skill| skill.trim_start_matches('/').to_owned())
        .filter(|skill| !skill.is_empty());

    if prompt.trim().is_empty() && skill.is_none() {
        laravel::validation::invalid!(prompt => "Write a message or pick a Skill.");
    }

    let project = match input.project_id {
        Some(project_id) => Some(Project::find_or_fail(project_id).await?),
        None => None,
    };

    // A Chat in no Project gets a folder of its own, so what Claude Code writes stays contained.
    let cwd = match &project {
        Some(project) => project.path.clone(),
        None => loom
            .home_path()
            .join("chats")
            .join(laravel::str::uuid().to_string())
            .display()
            .to_string(),
    };

    let permission_mode = input
        .permission_mode
        .filter(|mode| PERMISSION_MODES.contains(&mode.as_str()));
    let title: String = if prompt.trim().is_empty() {
        skill.clone().unwrap_or_default()
    } else {
        prompt.trim().to_owned()
    };

    let session = hub
        .create(NewSession {
            user_id: user.id,
            project_id: project.map(|project| project.id),
            effort_id: None,
            ticket_id: None,
            map_id: None,
            decision_id: None,
            kind: kind::CHAT,
            title: title.lines().next().unwrap_or_default().chars().take(80).collect(),
            cwd,
            permission_mode: permission_mode.unwrap_or_else(|| "default".to_owned()),
            model: input.model,
            reasoning_level: input.reasoning_level,
        })
        .await?;

    let message = match skill {
        Some(skill) => format!("/{skill} {prompt}").trim().to_owned(),
        None => prompt,
    };

    if let Err(error) = hub.send(session.id, &message).await {
        hub.notice(session.id, &error.to_string(), "error").await?;
    }

    Ok(Redirect::to(format!("/sessions/{}", session.id)))
}

/// Deletes the Chat: ends it if it isn't Ended yet, then forgets it, its Transcript and its Retros.
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    hub: Inject<SessionHub>,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(SessionPolicy::drive, &session).await?;
    if session.kind != kind::CHAT {
        laravel::abort!(404);
    }

    let gone: Vec<String> = std::iter::once(session.id)
        .chain(
            Retro::query()
                .filter(Retro::chat_session_id.eq(session.id))
                .get()
                .await?
                .into_iter()
                .map(|retro| retro.session_id),
        )
        .map(|id| format!("/sessions/{id}"))
        .collect();

    retros::delete_of_chat(session.id).await?;
    hub.delete(session.id).await?;

    Ok(super::away_from(&request, &gone, "/"))
}
