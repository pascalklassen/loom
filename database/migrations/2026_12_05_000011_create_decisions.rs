use laravel::db::AnyTransaction;

/// A Map's Decisions, and Drafts that belong to a Map rather than an Effort.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("decisions", |table| {
            table.id();
            table.big_integer("map_id").index();
            table.big_integer("position");
            table.string("title");
            table.text("question");
            table.string("kind");
            table.boolean("hitl");
            table.json("blocked_by");
            table.string("state");
            table.long_text("answer").nullable();
            table.text("gist").nullable();
            table.string("prototype_branch").nullable();
            table.big_integer("session_id").nullable();
            table.string("branch").nullable();
            table.string("worktree_path").length(1024).nullable();
            table.big_integer("issue_number").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .alter("drafts", |table| {
            table.big_integer("effort_id").nullable().change();
            table.big_integer("map_id").nullable().index();
        })
        .await
}
