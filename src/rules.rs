use laravel::validation::{Field, RuleError, ValidationRule};

use crate::factory::project_config;

/// A list of paths relative to a folder, none of which leads outside it.
pub struct PathsInsideTheFolder;

impl ValidationRule for PathsInsideTheFolder {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        let all_inside = field.value.and_then(|value| value.as_array()).is_none_or(|paths| {
            paths
                .iter()
                .all(|path| path.as_str().is_some_and(project_config::names_a_path_inside))
        });

        if all_inside {
            Ok(())
        } else {
            Err(field.reject("Choose only paths inside the folder."))
        }
    }
}
