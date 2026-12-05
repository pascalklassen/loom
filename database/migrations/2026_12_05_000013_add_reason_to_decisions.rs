use laravel::db::AnyTransaction;

/// Why a Decision was ruled out of scope or invalidated.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("decisions", |table| {
            table.text("reason").nullable();
        })
        .await
}
