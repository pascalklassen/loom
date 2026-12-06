use laravel::db::{self, AnyTransaction, values};

/// Profiles and every piece of work belong to a User. What exists already is the implicit User's,
/// the one User a Desktop Loom has had all along, so each row and the Current Profile carry over.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    let implicit = db::query!("SELECT id FROM users WHERE implicit = 1")
        .scalar::<i64>()
        .await?
        .ok_or_else(|| laravel::Error::msg("the implicit User is missing"))?;

    for table in ["profiles", "loom_sessions", "efforts", "maps", "triages", "retros", "releases"] {
        tx.schema()
            .alter(table, |blueprint| {
                blueprint.foreign_id("user_id").nullable().index();
            })
            .await?;

        db::table(table).update(values! { user_id: implicit }).await?;

        tx.schema()
            .alter(table, |blueprint| {
                blueprint.foreign_id("user_id").change();
            })
            .await?;
    }

    Ok(())
}
