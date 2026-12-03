use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("changed_files", |table| {
            table.id();
            table.big_integer("session_id");
            table.string("path").length(1024);
            table.string("status");
            table.long_text("before").nullable();
            table.long_text("after").nullable();
            table.big_integer("added").default(0);
            table.big_integer("removed").default(0);
            table.boolean("too_large").default(false);
            table.timestamps();
            table.unique(["session_id", "path"]);
        })
        .await?;

    // Sessions recorded until now never had their Change kept.
    tx.schema()
        .alter("loom_sessions", |table| {
            table.boolean("change_kept").default(false);
        })
        .await
}
