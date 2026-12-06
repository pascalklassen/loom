use laravel::db::AnyTransaction;

/// A Profile's name is unique among its User's Profiles only, so two Users may each have a
/// "personal".
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("profiles", |table| {
            table.drop_index("profiles_name_unique");
            table.unique(["user_id", "name"]);
        })
        .await
}
