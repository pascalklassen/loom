use laravel::db::AnyTransaction;

/// The file a Retro's evidence was written to, so it goes when what the Retro looked back on is
/// deleted.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("retros", |table| {
            table.text("evidence_path").nullable();
        })
        .await
}
