use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("projects", |table| {
            table.string("git_dir").length(1024).nullable();
            table.string("snapshot_state").nullable();
            table.text("snapshot_error").nullable();
        })
        .await
}
