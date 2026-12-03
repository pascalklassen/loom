use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("releases", |table| {
            table.id();
            table.big_integer("project_id").index();
            table.string("state");
            table.string("version");
            table.string("bump");
            table.long_text("notes");
            table.string("tag").nullable();
            table.boolean("tagged").default(false);
            table.string("url").nullable();
            table.string("busy").nullable();
            table.text("error").nullable();
            table.timestamp("published_at").nullable();
            table.timestamps();
        })
        .await?;

    tx.schema()
        .alter("efforts", |table| {
            table.string("bump").nullable();
            table.text("bump_reason").nullable();
            table.big_integer("release_id").nullable().index();
        })
        .await?;

    tx.schema()
        .alter("gate_runs", |table| {
            table.big_integer("effort_id").nullable().change();
            table.big_integer("release_id").nullable().index();
        })
        .await
}
