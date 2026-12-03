use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("loom_sessions", |table| {
            table.string("reasoning_level").nullable();
        })
        .await
}
