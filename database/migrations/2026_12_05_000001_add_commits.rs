use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("projects", |table| {
            table.text("commit_style").nullable();
            table.string("commit_model").nullable();
        })
        .await?;

    tx.schema()
        .alter("loom_sessions", |table| {
            table.text("unpublished").nullable();
            table.boolean("unpublished_behind").default(false);
        })
        .await
}
