use laravel::db::AnyTransaction;

/// What the user said when Loom offered to exclude the Project's Worktrees from Defender's scans.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("projects", |table| {
            table.string("defender_exclusion").nullable();
        })
        .await
}
