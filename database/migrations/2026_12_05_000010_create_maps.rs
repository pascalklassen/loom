use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("maps", |table| {
            table.id();
            table.big_integer("project_id").index();
            table.string("title");
            table.text("idea");
            table.string("slug");
            table.string("branch");
            table.string("worktree_path").length(1024);
            table.string("state");
            table.timestamp("ended_at").nullable();
            table.text("destination").nullable();
            table.long_text("notes").nullable();
            table.json("fog");
            table.json("out_of_scope");
            table.big_integer("issue_number").nullable();
            table.string("busy").nullable();
            table.text("error").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .alter("loom_sessions", |table| {
            table.big_integer("map_id").nullable().index();
        })
        .await
}
