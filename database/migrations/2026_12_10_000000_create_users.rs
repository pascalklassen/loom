use laravel::db::{self, AnyTransaction};
use laravel::time::Timestamp;

/// Users, who sign in to a Served Loom, and the implicit User every request of a Desktop Loom acts
/// as. The implicit User has no password, so it can never sign in.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("users", |table| {
            table.id();
            table.string("name");
            table.string("email").unique();
            table.string("password").nullable();
            table.remember_token();
            table.text("github_token").nullable();
            table.string("github_login").nullable();
            table.timestamp("removed_at").nullable();
            table.boolean("implicit").default(false);
            table.timestamps();
        })
        .await?;

    let now = Timestamp::now();

    db::query!(
        "INSERT INTO users (name, email, implicit, created_at, updated_at) \
         VALUES ('Loom', 'implicit@loom.invalid', 1, {now}, {now})"
    )
    .insert()
    .await?;

    Ok(())
}
