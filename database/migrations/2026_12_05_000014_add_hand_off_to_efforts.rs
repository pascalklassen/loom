use laravel::db::AnyTransaction;

/// What a Map's hand-off needs: an Effort's Map, the Decisions it rests on, the Efforts blocking
/// it and whether it is Blocked; the Map's own pull request and Merge Gate runs; and the research
/// note a research Decision wrote.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.big_integer("map_id").nullable().index();
            table.json("decision_ids").nullable();
            table.json("blocked_by").nullable();
            table.boolean("blocked").default(false);
        })
        .await?;

    tx.schema()
        .alter("maps", |table| {
            table.big_integer("pr_number").nullable();
            table.string("pr_url").nullable();
        })
        .await?;

    tx.schema()
        .alter("gate_runs", |table| {
            table.big_integer("map_id").nullable().index();
        })
        .await?;

    tx.schema()
        .alter("decisions", |table| {
            table.string("note_path").length(1024).nullable();
        })
        .await
}
