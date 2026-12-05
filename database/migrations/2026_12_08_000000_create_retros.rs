use laravel::db::AnyTransaction;

/// Retros: the Effort each looks back on, its Session, and how many Issues it filed.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("retros", |table| {
            table.id();
            table.big_integer("effort_id").nullable().index();
            table.big_integer("session_id").index();
            table.big_integer("filed").default(0);
            table.timestamps();
        })
        .await
}
