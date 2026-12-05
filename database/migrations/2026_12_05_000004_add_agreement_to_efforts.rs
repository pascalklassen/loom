use laravel::db::AnyTransaction;

/// The Grill Session's closing message on a Quick Effort: the design agreed before it was built,
/// which its Review checks the change against.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.long_text("agreement").nullable();
        })
        .await
}
