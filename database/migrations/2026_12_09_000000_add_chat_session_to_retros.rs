use laravel::db::AnyTransaction;

/// The Chat Session a Retro looks back on, for a Retro on a Chat rather than an Effort.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("retros", |table| {
            table.big_integer("chat_session_id").nullable().index();
        })
        .await
}
