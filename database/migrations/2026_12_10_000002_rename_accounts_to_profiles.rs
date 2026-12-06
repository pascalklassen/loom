use laravel::db::AnyTransaction;

/// An Account is now a Profile: the table and the columns that point at it are renamed, keeping
/// every row, so each name, config dir and the Current Profile carry over.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema().rename("accounts", "profiles").await?;

    tx.schema()
        .alter("profiles", |table| {
            table.rename_index("accounts_name_unique", "profiles_name_unique");
            table.rename_index("accounts_config_dir_unique", "profiles_config_dir_unique");
        })
        .await?;

    tx.schema()
        .alter("loom_sessions", |table| {
            table.rename_column("account_id", "profile_id");
            table.rename_index("loom_sessions_account_id_index", "loom_sessions_profile_id_index");
        })
        .await?;

    tx.schema()
        .alter("usage_samples", |table| {
            table.rename_column("account_id", "profile_id");
            table.rename_index("usage_samples_account_id_index", "usage_samples_profile_id_index");
        })
        .await
}
