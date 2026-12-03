use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.timestamp("ended_at").nullable();
        })
        .await
}
