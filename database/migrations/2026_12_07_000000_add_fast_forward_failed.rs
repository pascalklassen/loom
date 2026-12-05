use laravel::db::AnyTransaction;

/// Why the Project's checkout wasn't Fast-forwarded after an Effort, a Map, a Triage or a Release
/// landed on the remote's Base branch.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    for table in ["efforts", "maps", "triages", "releases"] {
        tx.schema()
            .alter(table, |table| {
                table.text("fast_forward_failed").nullable();
            })
            .await?;
    }

    Ok(())
}
