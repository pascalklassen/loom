use laravel::db::AnyTransaction;

/// The User whose work each Session is. Every Session so far is the implicit User's, the first User
/// there was.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("loom_sessions", |table| {
            table.big_integer("user_id").default(1).index();
        })
        .await
}
