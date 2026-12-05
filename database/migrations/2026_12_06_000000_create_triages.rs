use laravel::db::AnyTransaction;

/// Triage: the Triage of an Issue, with its Session, Worktree and the pull request its documents
/// land by; a Draft's Triage and a Merge Gate run's; and the Issue an Effort was started from.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("triages", |table| {
            table.id();
            table.big_integer("project_id").index();
            table.big_integer("issue_number");
            table.string("title");
            table.big_integer("session_id").nullable();
            table.string("branch");
            table.string("worktree_path").length(1024);
            table.string("forked_from");
            table.string("state");
            table.string("outcome").nullable();
            table.big_integer("pr_number").nullable();
            table.string("pr_url").nullable();
            table.string("busy").nullable();
            table.text("error").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .alter("drafts", |table| {
            table.big_integer("triage_id").nullable().index();
        })
        .await?;

    tx.schema()
        .alter("gate_runs", |table| {
            table.big_integer("triage_id").nullable().index();
        })
        .await?;

    tx.schema()
        .alter("efforts", |table| {
            table.big_integer("issue_number").nullable();
        })
        .await
}
