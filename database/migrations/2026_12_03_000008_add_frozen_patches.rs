use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.long_text("frozen_patch").nullable();
        })
        .await?;

    tx.schema()
        .alter("tickets", |table| {
            table.long_text("frozen_patch").nullable();
        })
        .await
}
