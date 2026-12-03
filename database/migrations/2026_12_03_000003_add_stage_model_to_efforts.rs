use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.string("stage_model").nullable();
            table.string("stage_reasoning_level").nullable();
        })
        .await
}
