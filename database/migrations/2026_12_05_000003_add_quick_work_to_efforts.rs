use laravel::db::AnyTransaction;

/// What a Quick Effort's Grill Session recommends for its Route, and the summary it finishes with
/// in place of a Spec.
pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("efforts", |table| {
            table.string("recommended_route").nullable();
            table.text("route_reason").nullable();
            table.long_text("summary").nullable();
        })
        .await
}
