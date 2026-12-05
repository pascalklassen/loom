use laravel::db::AnyTransaction;

/// Whether an Effort began with an Architecture scan, whose Grill runs at the scan's Stage setup.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.boolean("architecture").default(false);
        })
        .await
}
