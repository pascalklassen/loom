//! Documents: the glossaries, ADRs and `.out-of-scope/` records a Session writes down beside a
//! Project's code, which Loom commits on its own, apart from the code.

use super::git;

/// What is uncommitted in a checkout, split into the Documents and everything else.
pub struct Uncommitted {
    pub documents: Vec<String>,
    pub others: Vec<String>,
}

pub async fn uncommitted(worktree: &str) -> laravel::Result<Uncommitted> {
    let (documents, others) = git::uncommitted_paths(worktree)
        .await?
        .into_iter()
        .partition(|path| is_document(path));

    Ok(Uncommitted { documents, others })
}

/// Commits `documents` alone, as Loom, authored by the User. Whether there were any.
pub async fn commit(worktree: &str, documents: &[String], user_id: i64, message: &str) -> laravel::Result<bool> {
    if documents.is_empty() {
        return Ok(false);
    }

    let paths: Vec<&str> = documents.iter().map(String::as_str).collect();

    git::output(worktree, &[&["add", "--all", "--"], paths.as_slice()].concat()).await?;
    git::output_as(
        &git::Author::of_user(user_id).await?,
        worktree,
        &[git::AS_LOOM.as_slice(), &["commit", "--quiet", "--message", message]].concat(),
    )
    .await?;

    Ok(true)
}

pub fn is_document(path: &str) -> bool {
    let path = path.trim_matches('"');
    let name = path.rsplit('/').next().unwrap_or(path);

    path.starts_with(".out-of-scope/")
        || name == "GLOSSARY.md"
        || name == "GLOSSARY-MAP.md"
        || path.starts_with("docs/adr/")
        || path.contains("/docs/adr/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_out_of_scope_records_glossaries_and_adrs_are_documents() {
        assert!(is_document(".out-of-scope/dark-mode.md"));
        assert!(is_document("GLOSSARY.md"));
        assert!(is_document("src/billing/GLOSSARY.md"));
        assert!(is_document("docs/adr/0010-triage.md"));
        assert!(is_document("src/billing/docs/adr/0001-x.md"));
        assert!(!is_document("src/main.rs"));
        assert!(!is_document("docs/efforts/spec.md"));
    }
}
