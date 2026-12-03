use laravel::model::{model, update};
use laravel::time::Timestamp;

/// A Claude login that Claude Code runs under: its whole config dir, credentials and all.
#[model]
pub struct Account {
    pub id: i64,
    pub name: String,
    pub config_dir: String,
    /// Whether new Sessions start under this Account. At most one Account is current.
    #[default]
    pub current: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Account {
    /// The Account new Sessions start under, if any Account is registered.
    pub async fn find_current() -> laravel::Result<Option<Account>> {
        Account::first_where(Account::current.eq(true)).await
    }

    /// The id of the Current Account, if any Account is registered.
    pub async fn current_id() -> laravel::Result<Option<i64>> {
        Ok(Self::find_current().await?.map(|account| account.id))
    }

    /// Makes this the Account new Sessions start under, in Loom and in the terminal.
    pub async fn make_current(&self) -> laravel::Result<()> {
        let id = self.id;

        laravel::db::transaction(async |_| {
            update!(Account::query().filter(Account::id.ne(id)) { current: false }).await?;
            update!(Account::query().filter(Account::id.eq(id)) { current: true }).await?;
            Ok(())
        })
        .await
    }
}
