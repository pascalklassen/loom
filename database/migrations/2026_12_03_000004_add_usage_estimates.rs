use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("tickets", |table| {
            table.string("size").nullable();
            table.double("cost_usd").nullable();
        })
        .await?;

    tx.schema()
        .create("usage_samples", |table| {
            table.id();
            table.string("window");
            table.double("percent");
            table.double("cost_usd");
            table.timestamp("created_at");
        })
        .await
}
