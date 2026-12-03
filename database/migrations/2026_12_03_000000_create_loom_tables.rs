use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("projects", |table| {
            table.id();
            table.string("name");
            table.string("path").length(1024).unique();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("efforts", |table| {
            table.id();
            table.big_integer("project_id").index();
            table.string("title");
            table.text("idea");
            table.string("slug");
            table.string("branch");
            table.string("worktree_path").length(1024);
            table.string("stage");
            table.string("busy").nullable();
            table.text("error").nullable();
            table.string("spec_title").nullable();
            table.long_text("spec_body").nullable();
            table.big_integer("spec_issue").nullable();
            table.json("review").nullable();
            table.boolean("review_fixed").default(false);
            table.string("pr_title").nullable();
            table.long_text("pr_body").nullable();
            table.big_integer("pr_number").nullable();
            table.string("pr_url").length(1024).nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("tickets", |table| {
            table.id();
            table.big_integer("effort_id").index();
            table.big_integer("position");
            table.string("title");
            table.text("what_to_build");
            table.json("acceptance_criteria");
            table.json("blocked_by");
            table.big_integer("issue_number").nullable();
            table.string("state");
            table.string("branch").nullable();
            table.string("worktree_path").length(1024).nullable();
            table.big_integer("session_id").nullable();
            table.text("summary").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("drafts", |table| {
            table.id();
            table.big_integer("effort_id").index();
            table.big_integer("session_id");
            table.string("kind");
            table.string("status");
            table.json("payload");
            table.text("feedback").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("gate_runs", |table| {
            table.id();
            table.big_integer("effort_id").index();
            table.big_integer("ticket_id").nullable();
            table.string("trigger");
            table.string("name");
            table.text("command");
            table.string("status");
            table.big_integer("exit_code").nullable();
            table.long_text("output");
            table.string("head_sha").nullable();
            table.timestamp("finished_at").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("loom_sessions", |table| {
            table.id();
            table.big_integer("project_id").nullable().index();
            table.big_integer("effort_id").nullable().index();
            table.big_integer("ticket_id").nullable();
            table.string("kind");
            table.string("title");
            table.string("cwd").length(1024);
            table.string("claude_session_id");
            table.boolean("claude_started").default(false);
            table.string("mcp_token").unique();
            table.string("state");
            table.string("permission_mode");
            table.string("model").nullable();
            table.big_integer("last_seq").default(0);
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("transcript_events", |table| {
            table.id();
            table.big_integer("session_id");
            table.big_integer("seq");
            table.string("kind");
            table.json("data");
            table.timestamp("created_at");
            table.unique(["session_id", "seq"]);
        })
        .await?;

    tx.schema()
        .create("waiting_points", |table| {
            table.id();
            table.big_integer("session_id").index();
            table.string("request_id").nullable();
            table.string("kind");
            table.string("status");
            table.json("payload");
            table.timestamps();
        })
        .await
}
