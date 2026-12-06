//! The tools through which an agent hands work to Loom. An agent never publishes anything itself:
//! it submits, ends its turn, and Loom (or the user, for a Draft) takes it from there.

use laravel::model::{create, update};
use serde_json::{Value, json};

use super::project_config::{self, MergeVia};
use super::versioning::Bump;
use super::{efforts, git, maps, retros, triage};
use crate::models::decision::{kind as decision_kind, state as decision_state};
use crate::models::draft::{kind as draft_kind, status as draft_status};
use crate::models::effort::{route, stage};
use crate::models::map::state as map_state;
use crate::models::session::kind;
use crate::models::waiting_point::{kind as waiting_kind, status as waiting_status};
use crate::models::{Decision, Draft, Effort, Map, Project, Session, WaitingPoint};
use crate::sessions::SessionHub;

pub struct Outcome {
    pub text: String,
    pub is_error: bool,
}

impl Outcome {
    fn done(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: false,
        }
    }

    fn refused(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            is_error: true,
        }
    }
}

/// The tools the Session is offered: its kind's, and `submit_scan` for the Grill of an Effort that
/// began with an Architecture scan.
pub async fn tools_for(session: &Session) -> laravel::Result<Vec<&'static str>> {
    let mut tools = tools_of_kind(&session.kind).to_vec();

    if session.kind == kind::GRILL && effort_of(session).await?.architecture {
        tools.insert(1, "submit_scan");
    }

    Ok(tools)
}

/// The tools a Session of this kind is offered. Claude Code learns them once, when the Session
/// starts, so a Grill Session has `finish_work` before it knows whether it will build the work.
fn tools_of_kind(session_kind: &str) -> &'static [&'static str] {
    match session_kind {
        kind::GRILL => &["ask_questions", "recommend_route", "submit_spec", "finish_work"],
        kind::DIAGNOSE => &["ask_questions", "finish_work"],
        kind::TICKETS => &["ask_questions", "submit_tickets"],
        kind::IMPLEMENT | kind::FIX => &["finish_work"],
        kind::REVIEW => &["submit_review"],
        kind::PR => &["submit_pr_body"],
        kind::CHART => &["ask_questions", "submit_map"],
        kind::DECISION => &["ask_questions", "resolve_decision"],
        kind::HAND_OFF => &["ask_questions", "submit_efforts"],
        kind::TRIAGE => &["ask_questions", "submit_triage"],
        kind::RETRO => &["ask_questions", "propose_issues"],
        _ => &["ask_questions"],
    }
}

pub async fn definitions(session: &Session) -> laravel::Result<Vec<Value>> {
    Ok(tools_for(session).await?.iter().map(|tool| definition(tool)).collect())
}

/// How strongly the scan recommends a Deepening opportunity, and how its card names that.
pub const STRENGTHS: [(&str, &str); 3] = [
    ("strong", "Strong"),
    ("worth_exploring", "Worth exploring"),
    ("speculative", "Speculative"),
];

fn definition(tool: &str) -> Value {
    let (description, properties, required): (&str, Value, &[&str]) = match tool {
        "ask_questions" => (
            "Put one round of questions in front of the user as a form. After calling this, end your turn: the \
             answers arrive as the next user message.",
            json!({
                "questions": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string", "description": "A short name for the question." },
                            "body": { "type": "string", "description": "The question itself, in markdown." },
                            "options": { "type": "array", "items": { "type": "string" }, "description": "Short choices, if the question has them." },
                            "recommendation": { "type": "string", "description": "The answer you recommend." },
                        },
                        "required": ["title", "body", "recommendation"],
                    },
                },
            }),
            &["questions"],
        ),
        "submit_scan" => (
            "Hand Loom the Architecture scan's report: the Deepening opportunities you found, ranked. Loom shows \
             each as a card, and the user carries one of them or sends the scan round again with feedback. After \
             calling this, end your turn: their pick or their feedback arrives as the next message.",
            json!({
                "opportunities": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string", "description": "A short name for the opportunity, which the Effort takes if the user carries it." },
                            "files": { "type": "array", "minItems": 1, "items": { "type": "string" }, "description": "The files it touches, relative to the Project." },
                            "problem": { "type": "string", "description": "What makes the code shallow today, in markdown." },
                            "change": { "type": "string", "description": "The proposed deepening, in markdown." },
                            "benefits": { "type": "string", "description": "What it buys, in markdown." },
                            "strength": { "type": "string", "enum": STRENGTHS.map(|(strength, _)| strength) },
                            "adr_conflict": { "type": "string", "description": "The ADR it would reopen, and how, if any." },
                            "before": { "type": "string", "description": "A Mermaid diagram of the shape today." },
                            "after": { "type": "string", "description": "A Mermaid diagram of the shape after the change." },
                        },
                        "required": ["title", "files", "problem", "change", "benefits", "strength"],
                    },
                },
                "top": { "type": "integer", "minimum": 1, "description": "The 1-based position, in this list, of your top recommendation." },
            }),
            &["opportunities", "top"],
        ),
        "submit_spec" => (
            "Submit the Spec as a Draft for the user to approve or send back. When the Project versions its Releases, also propose the Effort's Bump. After calling this, end your turn.",
            json!({
                "title": { "type": "string" },
                "body": { "type": "string", "description": "The whole Spec, in markdown." },
                "bump": {
                    "type": "string",
                    "enum": Bump::NAMES,
                    "description": "How far this change moves the Project's Version: major for a breaking change, minor for a new feature, patch for a fix, none for docs, tests or tooling.",
                },
                "bump_reason": { "type": "string", "description": "Why that Bump, in one line." },
            }),
            &["title", "body"],
        ),
        "recommend_route" => (
            "Once the user confirms the design, recommend how the Effort leaves Grill: quick, when this Session \
             can build it right away, or full, when it needs a Spec and Tickets. Loom shows your recommendation \
             next to the user's two moves. After calling this, end your turn.",
            json!({
                "route": { "type": "string", "enum": [route::QUICK, route::FULL] },
                "reason": { "type": "string", "description": "Why that Route, in one line." },
            }),
            &["route", "reason"],
        ),
        "submit_tickets" => (
            "Submit the Tickets as a Draft for the user to approve or send back. List blockers first. After \
             calling this, end your turn.",
            json!({
                "tickets": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string" },
                            "what_to_build": { "type": "string" },
                            "acceptance_criteria": { "type": "array", "items": { "type": "string" } },
                            "blocked_by": {
                                "type": "array",
                                "items": { "type": "integer" },
                                "description": "1-based positions, in this list, of the Tickets that block this one.",
                            },
                            "size": {
                                "type": "string",
                                "enum": ["S", "M", "L"],
                                "description": "How much work the Ticket is, next to the others: S, M or L.",
                            },
                        },
                        "required": ["title", "what_to_build", "acceptance_criteria", "blocked_by", "size"],
                    },
                },
            }),
            &["tickets"],
        ),
        "submit_map" => (
            "Submit the charted Map as a Draft for the user to approve or send back. Refer to every Decision by \
             its title, never by a number. List blockers first. After calling this, end your turn.",
            json!({
                "destination": { "type": "string", "description": "Where the Map leads: what is true once it is done, in markdown." },
                "notes": { "type": "string", "description": "What the charting settled that every Decision should know, in markdown." },
                "fog": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "What is not yet specified well enough to be a Decision, one line each.",
                },
                "out_of_scope": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "What the Map deliberately leaves out, one line each.",
                },
                "decisions": {
                    "type": "array",
                    "minItems": 1,
                    "items": charted_decision_schema(
                        "A short, unique name the Decision is referred to by.",
                        json!({
                            "type": "array",
                            "items": { "type": "integer" },
                            "description": "1-based positions, in this list, of the Decisions that block this one.",
                        }),
                    ),
                },
            }),
            &["destination", "fog", "out_of_scope", "decisions"],
        ),
        "resolve_decision" => (
            "Resolve the Decision Loom started this Session for. Loom commits anything left uncommitted in \
             this Worktree and merges it into the Map's branch, or for a prototype Decision moves it to a local \
             Prototype branch that never merges. It records the answer and reshapes the Map as the resolution \
             says; no Draft is needed. Refer to every Decision by its title. After calling this, end your turn: \
             if the merge conflicts, a message tells you what to do.",
            json!({
                "answer": {
                    "type": "string",
                    "description": "The decision made, or what was found or done, in markdown; for a prototype, its verdict and the question it settled. Refer to other Decisions by name.",
                },
                "gist": { "type": "string", "description": "The answer in one line, as the Map lists it." },
                "decisions": {
                    "type": "array",
                    "description": "Decisions this resolution charts: fog it made specifiable, or questions it raised.",
                    "items": charted_decision_schema(
                        "A short name, unique on the Map, the Decision is referred to by.",
                        json!({
                            "type": "array",
                            "items": { "type": ["string", "integer"] },
                            "description": "The Decisions that block this one: a Decision already on the Map by its title, or one earlier in this list by its 1-based position.",
                        }),
                    ),
                },
                "fog_graduated": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Lines of the Map's Not yet specified list this resolution cleared, exactly as the Map lists them.",
                },
                "fog_added": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Fog this resolution revealed: what is coming but can't be phrased as a Decision yet, one line each.",
                },
                "out_of_scope": {
                    "type": "array",
                    "description": "Open Decisions this resolution places beyond the Destination.",
                    "items": ruling_out(),
                },
                "invalidated": {
                    "type": "array",
                    "description": "Open Decisions this resolution made moot.",
                    "items": ruling_out(),
                },
            }),
            &["answer", "gist"],
        ),
        "submit_efforts" => (
            "Submit the Efforts the Map hands off as a Draft for the user to approve or send back. An empty list \
             hands off no Efforts, for a Map whose Destination was a decision rather than something to build. \
             List blockers first, and refer to every Decision by its title. After calling this, end your turn.",
            json!({
                "efforts": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string" },
                            "idea": {
                                "type": "string",
                                "description": "What the Effort builds and why, in markdown, as the user would start it; for a bug Route, the bug report.",
                            },
                            "route": {
                                "type": "string",
                                "enum": route::ALL,
                                "description": "The Route you suggest: quick when one Session can build it right after grilling, full when it needs a Spec and Tickets, bug when it fixes something broken.",
                            },
                            "decisions": {
                                "type": "array",
                                "items": { "type": "string" },
                                "description": "The resolved Decisions the Effort rests on, by title. Loom loads each one's answer into its first prompt.",
                            },
                            "blocked_by": {
                                "type": "array",
                                "items": { "type": "integer" },
                                "description": "1-based positions, in this list, of the Efforts that must merge before this one can start.",
                            },
                        },
                        "required": ["title", "idea", "route", "decisions", "blocked_by"],
                    },
                },
            }),
            &["efforts"],
        ),
        "finish_work" => (
            "Tell Loom the work is complete: tests pass and everything is committed on the current branch. Loom \
             then runs the Project's Gates and merges. When you built a Quick Effort in its Grill Session or fixed \
             a Bug Effort in its Diagnose Session, also propose its Bump, as a Spec would. After calling this, end your turn.",
            json!({
                "summary": {
                    "type": "string",
                    "description": "What was built, in a few lines. For a Quick Effort: what was agreed and built, which stands in for its Spec. For a Bug Effort: the cause the diagnosis proved, and the fix.",
                },
                "bump": {
                    "type": "string",
                    "enum": Bump::NAMES,
                    "description": "Only for a Quick or Bug Effort, when the Project versions its Releases: how far this change moves the Project's Version.",
                },
                "bump_reason": { "type": "string", "description": "Why that Bump, in one line." },
            }),
            &["summary"],
        ),
        "submit_triage" => (
            "Submit the outcome of this Triage as a Draft for the user to approve or send back. Loom applies it \
             to the Issue once approved: it sets the category and state labels, posts your comment under an AI \
             disclaimer, and for wontfix closes the Issue. For any state but needs-info, the documents you wrote \
             (`.out-of-scope/`, the glossary, ADRs) land on the Base branch and the Triage is done. After calling \
             this, end your turn.",
            json!({
                "category": { "type": "string", "enum": triage::CATEGORIES },
                "state": {
                    "type": "string",
                    "enum": triage::OUTCOMES,
                    "description": "needs-info: waiting on the reporter; ready-for-agent: an Effort can build it from the Agent Brief; ready-for-human: a person must do it; wontfix: it won't be done.",
                },
                "comment": {
                    "type": "string",
                    "description": "The comment Loom posts on the Issue, in markdown, without the disclaimer: the Triage Notes for needs-info, the Agent Brief for ready-for-agent, the brief and why it can't be delegated for ready-for-human, the reason for wontfix.",
                },
            }),
            &["category", "state", "comment"],
        ),
        "propose_issues" => (
            "Propose the Issues you found as a Draft. The user ticks the ones Loom files, each on its target's \
             Tracker labelled with its category and needs-triage, or requests changes. An empty list says you \
             found nothing worth filing. After calling this, end your turn: if the user requests changes, their \
             comment arrives as the next message.",
            json!({
                "issues": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": { "type": "string" },
                            "body": {
                                "type": "string",
                                "description": "The Issue in markdown: what happened, quoting its evidence, and the fix you suggest. Loom adds a line naming where it came from.",
                            },
                            "category": { "type": "string", "enum": triage::CATEGORIES },
                            "target": {
                                "type": "string",
                                "enum": retros::TARGETS,
                                "description": "Whose Tracker it is filed on: project for this Project's, loom for Loom's own. Only the targets Loom listed for you.",
                            },
                        },
                        "required": ["title", "body", "category", "target"],
                    },
                },
            }),
            &["issues"],
        ),
        "submit_review" => (
            "Submit the review of the Effort's change. An empty findings list means it passed. After calling \
             this, end your turn.",
            json!({
                "summary": { "type": "string" },
                "findings": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "axis": { "type": "string", "enum": ["standards", "spec"] },
                            "severity": { "type": "string", "enum": ["blocker", "important", "nit"] },
                            "title": { "type": "string" },
                            "detail": { "type": "string" },
                            "file": { "type": "string" },
                            "line": { "type": "integer" },
                        },
                        "required": ["axis", "severity", "title", "detail"],
                    },
                },
            }),
            &["summary", "findings"],
        ),
        _ => (
            "Submit the title and body of the Effort's pull request, or of its merge commit when its Project \
             merges locally. Loom opens the pull request or merges. After calling this, end your turn.",
            json!({ "title": { "type": "string" }, "body": { "type": "string" } }),
            &["title", "body"],
        ),
    };

    json!({
        "name": tool,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required },
    })
}

/// An open Decision a resolution rules out, and why.
/// A Decision a Session charts, with what its title must be unique among and how it names its
/// blockers.
fn charted_decision_schema(title: &str, blocked_by: Value) -> Value {
    json!({
        "type": "object",
        "properties": {
            "title": { "type": "string", "description": title },
            "question": { "type": "string", "description": "What resolving it answers, in markdown." },
            "kind": { "type": "string", "enum": decision_kind::ALL },
            "hitl": {
                "type": "boolean",
                "description": "True when resolving it needs the user in the loop (HITL: grilling, prototypes, tasks only they can do); false when Claude Code can resolve it alone (AFK).",
            },
            "blocked_by": blocked_by,
        },
        "required": ["title", "question", "kind", "hitl", "blocked_by"],
    })
}

fn ruling_out() -> Value {
    json!({
        "type": "object",
        "properties": {
            "decision": { "type": "string", "description": "The Decision's title." },
            "reason": { "type": "string", "description": "Why, in one line, as the Map shows it." },
        },
        "required": ["decision", "reason"],
    })
}

pub async fn call(session: &Session, tool: &str, arguments: &Value) -> Outcome {
    let handled = match tools_for(session).await {
        Ok(tools) if !tools.contains(&tool) => {
            return Outcome::refused(format!("`{tool}` is not a tool this Session has."));
        }
        Ok(_) => handle(session, tool, arguments).await,
        Err(error) => Err(error),
    };

    handled.unwrap_or_else(|error| {
        let refusal = Outcome::refused(format!("Loom couldn't take this: {error}"));
        laravel::report(error);

        refusal
    })
}

async fn handle(session: &Session, tool: &str, arguments: &Value) -> laravel::Result<Outcome> {
    match tool {
        "ask_questions" => ask_questions(session, arguments).await,
        "submit_scan" => submit_scan(session, arguments).await,
        "recommend_route" => recommend_route(session, arguments).await,
        "submit_spec" => submit_spec(session, arguments).await,
        "submit_tickets" => submit_tickets(session, arguments).await,
        "finish_work" => finish_work(session, arguments).await,
        "submit_review" => submit_review(session, arguments).await,
        "submit_map" => submit_map(session, arguments).await,
        "resolve_decision" => resolve_decision(session, arguments).await,
        "submit_efforts" => submit_efforts(session, arguments).await,
        "submit_triage" => submit_triage(session, arguments).await,
        "propose_issues" => propose_issues(session, arguments).await,
        _ => submit_pr_body(session, arguments).await,
    }
}

async fn ask_questions(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(questions) = arguments["questions"]
        .as_array()
        .filter(|questions| !questions.is_empty())
    else {
        return Ok(Outcome::refused("`questions` must hold at least one question."));
    };

    let hub = laravel::resolve::<SessionHub>().await?;
    let round_is_open = hub
        .pending_waiting_points(session.id)
        .await?
        .iter()
        .any(|waiting_point| waiting_point.kind == waiting_kind::ROUND);

    if round_is_open {
        return Ok(Outcome::refused(
            "A round is already in front of the user. End your turn and wait for their answers.",
        ));
    }

    let mut round = Vec::new();

    for question in questions {
        let (Some(title), Some(body)) = (text(question, "title"), text(question, "body")) else {
            return Ok(Outcome::refused("Every question needs a `title` and a `body`."));
        };

        round.push(json!({
            "title": title,
            "body": body,
            "options": question["options"].as_array().cloned().unwrap_or_default(),
            "recommendation": text(question, "recommendation").unwrap_or_default(),
        }));
    }

    let waiting_point = create!(WaitingPoint {
        session_id: session.id,
        kind: waiting_kind::ROUND,
        status: waiting_status::PENDING,
        payload: (json!({ "questions": round })),
    })
    .await?;

    hub.append(session.id, "waiting_point", crate::sessions::shown(&waiting_point))
        .await?;

    Ok(Outcome::done(
        "The questions are in front of the user. End your turn now; their answers arrive as the next message.",
    ))
}

async fn submit_scan(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(opportunities) = arguments["opportunities"].as_array().filter(|found| !found.is_empty()) else {
        return Ok(Outcome::refused(
            "`opportunities` must hold at least one Deepening opportunity.",
        ));
    };

    let mut report = Vec::new();

    for (index, opportunity) in opportunities.iter().enumerate() {
        let position = index + 1;
        let fields = ["title", "problem", "change", "benefits"].map(|field| text(opportunity, field));

        let [Some(title), Some(problem), Some(change), Some(benefits)] = fields else {
            return Ok(Outcome::refused(format!(
                "Opportunity {position} needs a `title`, `problem`, `change` and `benefits`."
            )));
        };

        let files = lines(&opportunity["files"]);

        if files.is_empty() {
            return Ok(Outcome::refused(format!(
                "Opportunity {position} needs `files`: the paths it touches, as a list of strings."
            )));
        }

        let Some(strength) = text(opportunity, "strength")
            .filter(|strength| STRENGTHS.iter().any(|(known, _)| *known == strength.as_str()))
        else {
            return Ok(Outcome::refused(format!(
                "Opportunity {position} needs a `strength`: strong, worth_exploring or speculative."
            )));
        };

        report.push(json!({
            "title": title,
            "files": files,
            "problem": problem,
            "change": change,
            "benefits": benefits,
            "strength": strength,
            "adr_conflict": text(opportunity, "adr_conflict"),
            "before": text(opportunity, "before"),
            "after": text(opportunity, "after"),
        }));
    }

    let Some(top) = arguments["top"]
        .as_u64()
        .filter(|top| (1..=report.len() as u64).contains(top))
    else {
        return Ok(Outcome::refused(format!(
            "`top` must be the 1-based position of your top recommendation, from 1 to {}.",
            report.len()
        )));
    };

    if effort_of(session).await?.stage != stage::GRILL {
        return Ok(Outcome::refused(
            "The Effort has left Grill, so its opportunity is settled.",
        ));
    }

    let hub = laravel::resolve::<SessionHub>().await?;
    let scan_is_open = hub
        .pending_waiting_points(session.id)
        .await?
        .iter()
        .any(|waiting_point| waiting_point.kind == waiting_kind::SCAN);

    if scan_is_open {
        return Ok(Outcome::refused(
            "A report is already in front of the user. End your turn and wait for their pick.",
        ));
    }

    let waiting_point = create!(WaitingPoint {
        session_id: session.id,
        kind: waiting_kind::SCAN,
        status: waiting_status::PENDING,
        payload: (json!({ "opportunities": report, "top": top })),
    })
    .await?;

    hub.append(session.id, "waiting_point", crate::sessions::shown(&waiting_point))
        .await?;
    hub.settle(session.id).await?;

    Ok(Outcome::done(
        "The report is in front of the user. End your turn now; the opportunity they carry, or their feedback \
         for another scan, arrives as the next message.",
    ))
}

async fn recommend_route(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let (Some(recommended), Some(reason)) = (text(arguments, "route"), text(arguments, "reason")) else {
        return Ok(Outcome::refused(
            "A recommendation needs a `route` and a one-line `reason`.",
        ));
    };

    if recommended != route::QUICK && recommended != route::FULL {
        return Ok(Outcome::refused(format!(
            "`route` is `{recommended}`, but must be quick or full."
        )));
    }

    let mut effort = effort_of(session).await?;

    if effort.stage != stage::GRILL {
        return Ok(Outcome::refused("The Effort has left Grill, so its Route is settled."));
    }

    update!(effort {
        recommended_route: &recommended,
        route_reason: &reason
    })
    .await?;
    laravel::resolve::<SessionHub>()
        .await?
        .changed("efforts", effort.id, effort.user_id);

    Ok(Outcome::done(
        "Loom shows your recommendation next to the user's moves. End your turn now.",
    ))
}

async fn submit_spec(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let (Some(title), Some(body)) = (text(arguments, "title"), text(arguments, "body")) else {
        return Ok(Outcome::refused("A Spec needs a `title` and a `body`."));
    };

    let effort = effort_of(session).await?;
    let bump = text(arguments, "bump");

    if let Some(bump) = &bump
        && Bump::parse(bump).is_none()
    {
        return Ok(Outcome::refused(format!(
            "`bump` is `{bump}`, but must be major, minor, patch or none."
        )));
    }

    if (bump.is_none() || text(arguments, "bump_reason").is_none()) && versions_its_releases(&effort).await? {
        return Ok(Outcome::refused(
            "This Project versions its Releases, so the Spec needs a `bump` (major, minor, patch or none) and a one-line `bump_reason`.",
        ));
    }

    if effort.stage != stage::SPEC {
        return Ok(Outcome::refused(
            "The Effort is not in its Spec Stage. Only the user moves an Effort between Stages: tell them the \
             Effort is ready for its Spec and end your turn.",
        ));
    }

    submit_draft(
        session,
        draft_kind::SPEC,
        json!({ "title": title, "body": body, "bump": bump, "bump_reason": text(arguments, "bump_reason") }),
    )
    .await?;

    Ok(Outcome::done(
        "The Spec is a Draft in front of the user. End your turn now. If they request changes, their comment \
         arrives as the next message.",
    ))
}

async fn submit_tickets(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(tickets) = arguments["tickets"].as_array().filter(|tickets| !tickets.is_empty()) else {
        return Ok(Outcome::refused("`tickets` must hold at least one Ticket."));
    };

    let mut drafted = Vec::new();

    for (index, ticket) in tickets.iter().enumerate() {
        let position = index as i64 + 1;

        let (Some(title), Some(what_to_build)) = (text(ticket, "title"), text(ticket, "what_to_build")) else {
            return Ok(Outcome::refused(format!(
                "Ticket {position} needs a `title` and `what_to_build`."
            )));
        };

        let Some(size) = text(ticket, "size").filter(|size| crate::models::ticket::SIZES.contains(&size.as_str()))
        else {
            return Ok(Outcome::refused(format!(
                "Ticket {position} needs a `size`: S, M or L."
            )));
        };

        let blocked_by = match earlier_blockers(ticket, position) {
            Ok(blocked_by) => blocked_by,
            Err(blocker) => {
                return Ok(Outcome::refused(format!(
                    "Ticket {position} is blocked by position {blocker}, but a blocker must come earlier in the \
                     list. Reorder the Tickets so blockers come first and submit again."
                )));
            }
        };

        drafted.push(json!({
            "title": title,
            "what_to_build": what_to_build,
            "acceptance_criteria": ticket["acceptance_criteria"].as_array().cloned().unwrap_or_default(),
            "blocked_by": blocked_by,
            "size": size,
        }));
    }

    let effort = effort_of(session).await?;

    if effort.stage != stage::TICKETS {
        return Ok(Outcome::refused("The Effort is not in its Tickets Stage."));
    }

    submit_draft(session, draft_kind::TICKETS, json!({ "tickets": drafted })).await?;

    Ok(Outcome::done(
        "The Tickets are a Draft in front of the user. End your turn now. If they request changes, their comment \
         arrives as the next message.",
    ))
}

/// Puts a Draft in front of the user for the Session's Effort or Map, superseding any earlier one
/// of its kind that wasn't approved.
async fn submit_draft(session: &Session, draft_kind: &str, payload: Value) -> laravel::Result<()> {
    let earlier = match session.map_id {
        Some(map_id) => Draft::map_id.eq(map_id),
        None => Draft::effort_id.eq(session.effort_id),
    };

    update!(Draft::query().filter(earlier & Draft::kind.eq(draft_kind) & Draft::status.ne(draft_status::APPROVED)) {
        status: draft_status::SUPERSEDED,
    })
    .await?;

    create!(Draft {
        effort_id: session.effort_id,
        map_id: session.map_id,
        session_id: session.id,
        kind: draft_kind,
        status: draft_status::PENDING,
        payload: (payload),
    })
    .await?;

    let hub = laravel::resolve::<SessionHub>().await?;
    let what = match draft_kind {
        draft_kind::SPEC => "the Spec",
        draft_kind::TICKETS => "the Tickets",
        draft_kind::EFFORTS => "the Efforts",
        _ => "the Map",
    };

    hub.notice(
        session.id,
        &format!("Submitted {what} as a Draft for your approval."),
        "info",
    )
    .await?;

    if let Some(effort_id) = session.effort_id {
        hub.changed("efforts", effort_id, session.user_id);
    }
    if let Some(map_id) = session.map_id {
        hub.changed("maps", map_id, session.user_id);
    }

    Ok(())
}

async fn submit_map(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(destination) = text(arguments, "destination") else {
        return Ok(Outcome::refused("A Map needs a `destination`."));
    };
    let Some(decisions) = arguments["decisions"]
        .as_array()
        .filter(|decisions| !decisions.is_empty())
    else {
        return Ok(Outcome::refused(
            "`decisions` must hold at least one Decision. When nothing is foggy and the work fits one Effort, \
             tell the user so instead and end your turn.",
        ));
    };

    let mut drafted: Vec<Value> = Vec::new();

    for (index, decision) in decisions.iter().enumerate() {
        let position = index as i64 + 1;
        let taken = |title: &str| drafted.iter().any(|earlier| earlier["title"] == title);
        let charted = match charted_decision(decision, position, taken) {
            Ok(charted) => charted,
            Err(refusal) => return Ok(Outcome::refused(refusal)),
        };

        let blocked_by = match earlier_blockers(decision, position) {
            Ok(blocked_by) => blocked_by,
            Err(blocker) => {
                return Ok(Outcome::refused(format!(
                    "\"{}\" is blocked by position {blocker}, but a blocker must come earlier in the list. \
                     Reorder the Decisions so blockers come first and submit again.",
                    charted.title
                )));
            }
        };

        drafted.push(json!({
            "title": charted.title,
            "question": charted.question,
            "kind": charted.kind,
            "hitl": charted.hitl,
            "blocked_by": blocked_by,
        }));
    }

    let map = map_of(session).await?;

    if map.is_over() || map.state != map_state::CHARTING {
        return Ok(Outcome::refused("The Map is no longer being charted."));
    }

    submit_draft(
        session,
        draft_kind::MAP,
        json!({
            "destination": destination,
            "notes": text(arguments, "notes"),
            "fog": lines(&arguments["fog"]),
            "out_of_scope": lines(&arguments["out_of_scope"]),
            "decisions": drafted,
        }),
    )
    .await?;

    Ok(Outcome::done(
        "The Map is a Draft in front of the user. End your turn now. If they request changes, their comment \
         arrives as the next message.",
    ))
}

async fn resolve_decision(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let (Some(answer), Some(gist)) = (text(arguments, "answer"), text(arguments, "gist")) else {
        return Ok(Outcome::refused(
            "A resolution needs an `answer` and a one-line `gist`.",
        ));
    };

    if gist.contains('\n') {
        return Ok(Outcome::refused("The `gist` is the answer in one line."));
    }

    let map = map_of(session).await?;
    let decision = match session.decision_id {
        Some(decision_id) => Decision::find_or_fail(decision_id).await?,
        None => return Err(laravel::Error::msg("this Session resolves no Decision")),
    };

    if map.is_over() {
        return Ok(Outcome::refused("The Map is over, so its Decisions no longer resolve."));
    }

    if decision.state != decision_state::RUNNING || decision.session_id != Some(session.id) {
        return Ok(Outcome::refused(format!(
            "\"{}\" isn't running in this Session, so there is nothing to resolve. End your turn.",
            decision.title
        )));
    }

    let decisions = maps::decisions_of(map.id).await?;
    let resolution = match reshaping(arguments, &map, &decision, &decisions) {
        Ok(reshaping) => maps::Resolution {
            answer,
            gist,
            ..reshaping
        },
        Err(refusal) => return Ok(Outcome::refused(refusal)),
    };

    maps::decision_resolved(&decision, resolution).await?;

    Ok(Outcome::done(
        "Loom is taking your work, into the Map's branch or for a prototype onto a Prototype branch, and \
         resolving the Decision. End your turn now. If the merge conflicts, a message will tell you what to do.",
    ))
}

async fn submit_efforts(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(efforts) = arguments["efforts"].as_array() else {
        return Ok(Outcome::refused(
            "`efforts` must be a list. An empty one hands off no Efforts, when the Destination was a decision.",
        ));
    };

    let map = map_of(session).await?;

    if map.is_over() || map.state != map_state::HANDING_OFF {
        return Ok(Outcome::refused("The Map isn't handing off its Efforts."));
    }

    let decisions = maps::decisions_of(map.id).await?;
    let mut drafted = Vec::new();

    for (index, effort) in efforts.iter().enumerate() {
        match drafted_effort(effort, index as i64 + 1, &decisions) {
            Ok(effort) => drafted.push(effort),
            Err(refusal) => return Ok(Outcome::refused(refusal)),
        }
    }

    submit_draft(session, draft_kind::EFFORTS, json!({ "efforts": drafted })).await?;

    Ok(Outcome::done(
        "The Efforts are a Draft in front of the user. End your turn now. If they request changes, their comment \
         arrives as the next message.",
    ))
}

/// An Effort a hand-off proposes, checked for a title, an idea and a Route, Decisions it rests on
/// that the Map resolved, and blockers earlier in the list.
fn drafted_effort(effort: &Value, position: i64, decisions: &[Decision]) -> Result<Value, String> {
    let (Some(title), Some(idea)) = (text(effort, "title"), text(effort, "idea")) else {
        return Err(format!("Effort {position} needs a `title` and an `idea`."));
    };

    let Some(effort_route) = text(effort, "route").filter(|found| route::ALL.contains(&found.as_str())) else {
        return Err(format!("\"{title}\" needs a `route`: full, quick or bug."));
    };

    let mut rests_on: Vec<String> = Vec::new();

    for name in effort["decisions"].as_array().into_iter().flatten() {
        let name = name.as_str().map(str::trim).unwrap_or_default();
        let Some(found) = decisions
            .iter()
            .find(|decision| decision.title == name && decision.state == decision_state::RESOLVED)
        else {
            let resolved: Vec<String> = decisions
                .iter()
                .filter(|decision| decision.state == decision_state::RESOLVED)
                .map(|decision| format!("\"{}\"", decision.title))
                .collect();

            return Err(format!(
                "\"{title}\" rests on \"{name}\", but the Map has no resolved Decision called that. Name resolved \
                 Decisions by their exact title: {}.",
                resolved.join(", ")
            ));
        };

        if !rests_on.contains(&found.title) {
            rests_on.push(found.title.clone());
        }
    }

    let blocked_by = earlier_blockers(effort, position).map_err(|blocker| {
        format!(
            "\"{title}\" is blocked by position {blocker}, but a blocker must come earlier in the list. Reorder \
             the Efforts so blockers come first and submit again."
        )
    })?;

    Ok(json!({
        "title": title,
        "idea": idea,
        "route": effort_route,
        "decisions": rests_on,
        "blocked_by": blocked_by,
    }))
}

/// How a resolution reshapes the Map, checked against the Map's Decisions and fog as they are: new
/// Decisions with their blockers, fog graduated and added, and open Decisions ruled out.
fn reshaping(
    arguments: &Value,
    map: &Map,
    resolving: &Decision,
    decisions: &[Decision],
) -> Result<maps::Resolution, String> {
    let on_map = |title: &str| decisions.iter().find(|decision| decision.title == title);
    let mut charted: Vec<maps::NewDecision> = Vec::new();

    for (index, decision) in arguments["decisions"].as_array().into_iter().flatten().enumerate() {
        let position = index as i64 + 1;
        let taken = |title: &str| on_map(title).is_some() || charted.iter().any(|earlier| earlier.title == title);
        let mut new = charted_decision(decision, position, taken)?;

        for blocker in decision["blocked_by"].as_array().into_iter().flatten() {
            let blocker = match blocker {
                Value::String(title) => match on_map(title.trim()) {
                    Some(found) => maps::Blocker::Named(found.title.clone()),
                    None => {
                        return Err(format!(
                            "\"{}\" is blocked by \"{title}\", but the Map has no Decision called that. Name a \
                             Decision on the Map by its exact title, or one earlier in `decisions` by its position.",
                            new.title
                        ));
                    }
                },
                _ => match blocker.as_i64() {
                    Some(earlier) if (1..position).contains(&earlier) => maps::Blocker::New(earlier),
                    _ => {
                        return Err(format!(
                            "\"{}\" is blocked by position {blocker}, but a position must point to a Decision \
                             earlier in `decisions`. Reorder them so blockers come first and resolve again.",
                            new.title
                        ));
                    }
                },
            };

            new.blocked_by.push(blocker);
        }

        charted.push(new);
    }

    let fog = lines(&map.fog);
    let fog_graduated = lines(&arguments["fog_graduated"]);

    if let Some(unknown) = fog_graduated.iter().find(|line| !fog.contains(line)) {
        return Err(format!(
            "\"{unknown}\" isn't on the Map's Not yet specified list. Graduate fog by its exact line: {}.",
            fog.iter()
                .map(|line| format!("\"{line}\""))
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }

    let mut ruled_out: Vec<maps::RuledOut> = Vec::new();

    for (key, state) in [
        ("out_of_scope", decision_state::OUT_OF_SCOPE),
        ("invalidated", decision_state::INVALIDATED),
    ] {
        for ruling in arguments[key].as_array().into_iter().flatten() {
            let (Some(title), Some(reason)) = (text(ruling, "decision"), text(ruling, "reason")) else {
                return Err(format!(
                    "Each entry in `{key}` needs the `decision` it rules out, by title, and the `reason`."
                ));
            };
            let Some(found) = on_map(&title) else {
                return Err(format!("The Map has no Decision called \"{title}\" to rule out."));
            };

            if found.id == resolving.id {
                return Err(format!(
                    "\"{title}\" is the Decision you are resolving: resolve it with its answer instead."
                ));
            }

            if found.state != decision_state::OPEN {
                return Err(format!(
                    "\"{title}\" isn't open, so it can't be ruled out: only a Decision nobody is resolving can be."
                ));
            }

            if ruled_out.iter().any(|earlier| earlier.title == title) {
                return Err(format!("\"{title}\" is ruled out twice."));
            }

            ruled_out.push(maps::RuledOut { title, state, reason });
        }
    }

    Ok(maps::Resolution {
        decisions: charted,
        fog_graduated,
        fog_added: lines(&arguments["fog_added"]),
        ruled_out,
        ..Default::default()
    })
}

/// A Decision a Session charts, checked for what every Decision needs: a title not `taken` yet, a
/// question, a kind and whether it is HITL. Its blockers are the caller's to read.
fn charted_decision(
    decision: &Value,
    position: i64,
    taken: impl Fn(&str) -> bool,
) -> Result<maps::NewDecision, String> {
    let (Some(title), Some(question)) = (text(decision, "title"), text(decision, "question")) else {
        return Err(format!("Decision {position} needs a `title` and a `question`."));
    };

    if taken(&title) {
        return Err(format!(
            "Two Decisions are called \"{title}\". Decisions are referred to by name, so give each its own."
        ));
    }

    let Some(kind) = text(decision, "kind").filter(|found| decision_kind::ALL.contains(&found.as_str())) else {
        return Err(format!(
            "\"{title}\" needs a `kind`: research, prototype, grilling or task."
        ));
    };

    let Some(hitl) = decision["hitl"].as_bool() else {
        return Err(format!(
            "\"{title}\" needs `hitl`: true when it needs the user in the loop, false when it doesn't."
        ));
    };

    Ok(maps::NewDecision {
        title,
        question,
        kind,
        hitl,
        blocked_by: Vec::new(),
    })
}

async fn finish_work(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let summary = text(arguments, "summary").unwrap_or_default();

    if session.kind == kind::GRILL || session.kind == kind::DIAGNOSE {
        return finish_effort(session, &summary, arguments).await;
    }

    if session.kind == kind::IMPLEMENT {
        efforts::ticket_finished(session, &summary).await?;
    } else {
        efforts::fix_finished(session, &summary).await?;
    }

    Ok(Outcome::done(
        "Loom is checking the work now. End your turn. If a Gate fails or the merge conflicts, a message will \
         tell you what to fix.",
    ))
}

/// The Effort's own Session finished building it, with no Tickets: a Quick Effort's Grill Session,
/// or a Bug Effort's Diagnose Session.
async fn finish_effort(session: &Session, summary: &str, arguments: &Value) -> laravel::Result<Outcome> {
    let effort = effort_of(session).await?;
    let building = match session.kind.as_str() {
        kind::DIAGNOSE => effort.route == route::BUG && effort.stage == stage::DIAGNOSE,
        _ => effort.route == route::QUICK && effort.stage == stage::IMPLEMENT,
    };

    if !building {
        return Ok(Outcome::refused(
            "This Session isn't building the Effort. Only the user moves an Effort between Stages: tell them the \
             design is agreed and end your turn.",
        ));
    }

    if summary.is_empty() {
        return Ok(Outcome::refused(
            "The `summary` stands in for the Spec: say what was agreed and built, or for a bug, the cause you \
             proved and how you fixed it.",
        ));
    }

    let bump = text(arguments, "bump");
    let bump_reason = text(arguments, "bump_reason");
    let parsed = bump.as_deref().map(Bump::parse);

    if let (Some(bump), Some(None)) = (&bump, parsed) {
        return Ok(Outcome::refused(format!(
            "`bump` is `{bump}`, but must be major, minor, patch or none."
        )));
    }

    if (bump.is_none() || bump_reason.is_none()) && versions_its_releases(&effort).await? {
        return Ok(Outcome::refused(
            "This Project versions its Releases, so finishing the work needs a `bump` (major, minor, patch or none) and a one-line `bump_reason`.",
        ));
    }

    let uncommitted = git::uncommitted(&effort.worktree_path).await?;

    if !uncommitted.is_empty() {
        return Ok(Outcome::refused(format!(
            "The Worktree has uncommitted changes:\n\n```\n{uncommitted}\n```\n\nCommit what belongs to the work \
             (or remove what doesn't), then call `finish_work` again."
        )));
    }

    efforts::work_finished(effort, session.id, summary, parsed.flatten(), bump_reason).await?;

    Ok(Outcome::done(
        "Loom has the work. End your turn now: the user moves the Effort on to its Review.",
    ))
}

async fn submit_review(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(findings) = arguments["findings"].as_array() else {
        return Ok(Outcome::refused(
            "`findings` must be a list; an empty one means the review passed.",
        ));
    };

    let mut effort = effort_of(session).await?;
    let review = json!({ "summary": text(arguments, "summary").unwrap_or_default(), "findings": findings });
    let count = findings.len();

    update!(effort {
        review: review,
        review_fixed: false
    })
    .await?;

    let hub = laravel::resolve::<SessionHub>().await?;
    let text = match count {
        0 => "Submitted the review: no findings.".to_owned(),
        1 => "Submitted the review: 1 finding.".to_owned(),
        count => format!("Submitted the review: {count} findings."),
    };

    hub.notice(session.id, &text, "info").await?;
    hub.changed("efforts", effort.id, effort.user_id);

    Ok(Outcome::done("Loom has the review. End your turn now."))
}

async fn submit_pr_body(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let (Some(title), Some(body)) = (text(arguments, "title"), text(arguments, "body")) else {
        return Ok(Outcome::refused("The write-up needs a `title` and a `body`."));
    };

    let effort = effort_of(session).await?;
    let project = Project::find_or_fail(effort.project_id).await?;
    let local = project_config::load(&project).await.merge_via == MergeVia::Local;

    efforts::pull_request_written(effort, &title, &body).await?;

    Ok(Outcome::done(if local {
        "Loom has the merge commit message. End your turn now."
    } else {
        "Loom is opening the pull request. End your turn now."
    }))
}

async fn submit_triage(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let (Some(category), Some(state), Some(comment)) = (
        text(arguments, "category"),
        text(arguments, "state"),
        text(arguments, "comment"),
    ) else {
        return Ok(Outcome::refused(
            "An outcome needs a `category`, a `state` and the `comment` Loom posts.",
        ));
    };

    if !triage::CATEGORIES.contains(&category.as_str()) {
        return Ok(Outcome::refused(format!(
            "`category` is `{category}`, but must be one of: {}.",
            triage::CATEGORIES.join(", ")
        )));
    }

    if !triage::OUTCOMES.contains(&state.as_str()) {
        return Ok(Outcome::refused(format!(
            "`state` is `{state}`, but must be one of: {}.",
            triage::OUTCOMES.join(", ")
        )));
    }

    if let Err(refusal) = triage::outcome_submitted(
        session,
        triage::Outcome {
            category,
            state,
            comment,
        },
    )
    .await?
    {
        return Ok(Outcome::refused(refusal));
    }

    Ok(Outcome::done(
        "The outcome is a Draft in front of the user. End your turn now. If they request changes, their comment \
         arrives as the next message.",
    ))
}

async fn propose_issues(session: &Session, arguments: &Value) -> laravel::Result<Outcome> {
    let Some(issues) = arguments["issues"].as_array() else {
        return Ok(Outcome::refused(
            "`issues` must be a list. An empty one says you found nothing worth filing.",
        ));
    };

    let mut proposed = Vec::with_capacity(issues.len());

    for (index, issue) in issues.iter().enumerate() {
        let position = index + 1;
        let (Some(title), Some(body), Some(category), Some(target)) = (
            text(issue, "title"),
            text(issue, "body"),
            text(issue, "category"),
            text(issue, "target"),
        ) else {
            return Ok(Outcome::refused(format!(
                "Issue {position} needs a `title`, a `body`, a `category` and a `target`."
            )));
        };

        if !triage::CATEGORIES.contains(&category.as_str()) {
            return Ok(Outcome::refused(format!(
                "Issue {position}'s `category` is `{category}`, but must be one of: {}.",
                triage::CATEGORIES.join(", ")
            )));
        }

        if !retros::TARGETS.contains(&target.as_str()) {
            return Ok(Outcome::refused(format!(
                "Issue {position}'s `target` is `{target}`, but must be one of: {}.",
                retros::TARGETS.join(", ")
            )));
        }

        proposed.push(json!({ "title": title, "body": body, "category": category, "target": target }));
    }

    if let Err(refusal) = retros::issues_proposed(session, proposed).await? {
        return Ok(Outcome::refused(refusal));
    }

    Ok(Outcome::done(
        "The proposed Issues are a Draft in front of the user. End your turn now. If they request changes, \
         their comment arrives as the next message.",
    ))
}

async fn versions_its_releases(effort: &Effort) -> laravel::Result<bool> {
    let project = Project::find_or_fail(effort.project_id).await?;

    Ok(project_config::load(&project).await.versioning.is_some())
}

async fn effort_of(session: &Session) -> laravel::Result<Effort> {
    match session.effort_id {
        Some(effort_id) => Effort::find_or_fail(effort_id).await,
        None => Err(laravel::Error::msg("this Session belongs to no Effort")),
    }
}

async fn map_of(session: &Session) -> laravel::Result<Map> {
    match session.map_id {
        Some(map_id) => Map::find_or_fail(map_id).await,
        None => Err(laravel::Error::msg("this Session belongs to no Map")),
    }
}

/// The 1-based positions the entry at `position` of a submitted list names in its `blocked_by`, or
/// the first that doesn't come earlier in the list. Blockers come first, which also rules out a
/// cycle.
fn earlier_blockers(entry: &Value, position: i64) -> Result<Vec<i64>, i64> {
    let blocked_by: Vec<i64> = entry["blocked_by"]
        .as_array()
        .map(|blockers| blockers.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();

    match blocked_by.iter().find(|blocker| **blocker < 1 || **blocker >= position) {
        Some(blocker) => Err(*blocker),
        None => Ok(blocked_by),
    }
}

/// The non-empty lines of a list of strings.
fn lines(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

fn text(value: &Value, key: &str) -> Option<String> {
    value[key]
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_owned)
}
