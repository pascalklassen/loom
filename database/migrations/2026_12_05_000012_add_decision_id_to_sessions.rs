use laravel::db::AnyTransaction;

/// The Decision a Session resolves.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("loom_sessions", |table| {
            table.big_integer("decision_id").nullable().index();
        })
        .await
}
