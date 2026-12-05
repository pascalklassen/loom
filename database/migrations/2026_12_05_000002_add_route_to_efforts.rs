use laravel::db::AnyTransaction;

/// Efforts from before Routes travelled every Stage, so they are Full.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.string("route").default("full");
        })
        .await
}
