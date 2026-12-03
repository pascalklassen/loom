use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("accounts", |table| {
            table.id();
            table.string("name").unique();
            table.string("config_dir").length(1024).unique();
            table.boolean("current").default(false);
            table.timestamps();
        })
        .await?;

    tx.schema()
        .alter("loom_sessions", |table| {
            table.big_integer("account_id").nullable().index();
        })
        .await?;

    tx.schema()
        .alter("usage_samples", |table| {
            table.big_integer("account_id").nullable().index();
        })
        .await
}
