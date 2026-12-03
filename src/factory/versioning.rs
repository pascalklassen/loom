//! Version numbers and the files that carry them. Only SemVer is spoken here so far.

use std::fmt;
use std::ops::Range;

use regex::Regex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Version {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
}

/// How far an Effort moves the Version. Ordered, so a Release takes the largest.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Bump {
    None,
    Patch,
    Minor,
    Major,
}

/// How a version file is read and rewritten.
#[derive(Debug, Clone, PartialEq)]
pub enum FileKind {
    Cargo,
    Npm,
    Pyproject,
    /// A regex whose first group is the version.
    Pattern(String),
}

impl Version {
    pub fn parse(text: &str) -> Option<Self> {
        let mut parts = text.trim().split('.');
        let mut number = || -> Option<u64> {
            let part = parts.next()?;

            (!part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
                .then(|| part.parse().ok())
                .flatten()
        };
        let version = Self {
            major: number()?,
            minor: number()?,
            patch: number()?,
        };

        parts.next().is_none().then_some(version)
    }

    /// The Version after `bump`. While the major version is 0, a breaking change bumps the minor.
    pub fn bumped(self, bump: Bump) -> Self {
        match bump {
            Bump::None => self,
            Bump::Patch => Self {
                patch: self.patch + 1,
                ..self
            },
            Bump::Major if self.major > 0 => Self {
                major: self.major + 1,
                minor: 0,
                patch: 0,
            },
            Bump::Minor | Bump::Major => Self {
                minor: self.minor + 1,
                patch: 0,
                ..self
            },
        }
    }
}

impl fmt::Display for Version {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

impl Bump {
    pub const NAMES: [&str; 4] = ["none", "patch", "minor", "major"];

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "none" => Some(Self::None),
            "patch" => Some(Self::Patch),
            "minor" => Some(Self::Minor),
            "major" => Some(Self::Major),
            _ => None,
        }
    }

    /// How far `to` is from `from`, for a Version the user set by hand.
    pub fn between(from: Version, to: Version) -> Self {
        if to.major > from.major {
            Self::Major
        } else if to.minor > from.minor {
            Self::Minor
        } else if to > from {
            Self::Patch
        } else {
            Self::None
        }
    }

    pub fn as_str(self) -> &'static str {
        Self::NAMES[self as usize]
    }
}

/// The version a file of this kind carries.
pub fn read(kind: &FileKind, text: &str) -> Option<String> {
    locate(kind, text).ok().map(|range| text[range].to_owned())
}

/// The file with its version set to `version`.
pub fn write(kind: &FileKind, text: &str, version: &str) -> Result<String, String> {
    let range = locate(kind, text)?;

    Ok(format!("{}{version}{}", &text[..range.start], &text[range.end..]))
}

/// Where in the file its version is.
fn locate(kind: &FileKind, text: &str) -> Result<Range<usize>, String> {
    match kind {
        FileKind::Cargo => toml_version(text, &["package", "workspace.package"]),
        FileKind::Pyproject => toml_version(text, &["project", "tool.poetry"]),
        FileKind::Npm => json_top_level_version(text),
        FileKind::Pattern(pattern) => {
            let pattern = Regex::new(pattern).map_err(|error| format!("the pattern is not a regex: {error}"))?;

            pattern
                .captures(text)
                .and_then(|captures| captures.get(1))
                .map(|found| found.range())
                .ok_or_else(|| "the pattern matches nothing, or has no group for the version".to_owned())
        }
    }
}

/// The version string in the first of `sections` the TOML file has.
fn toml_version(text: &str, sections: &[&str]) -> Result<Range<usize>, String> {
    let header = Regex::new(r"(?m)^[ \t]*\[([^\[\]\r\n]+)\][ \t]*\r?$").expect("header regex");
    let version = Regex::new(r#"(?m)^[ \t]*version[ \t]*=[ \t]*"([^"\r\n]*)""#).expect("version regex");
    let headers: Vec<_> = header.captures_iter(text).collect();

    for section in sections {
        let Some(index) = headers.iter().position(|captures| captures[1].trim() == *section) else {
            continue;
        };
        let start = headers[index].get(0).expect("whole match").end();
        let end = headers
            .get(index + 1)
            .map_or(text.len(), |next| next.get(0).expect("whole match").start());

        if let Some(found) = version.captures(&text[start..end]).and_then(|captures| captures.get(1)) {
            return Ok(start + found.start()..start + found.end());
        }
    }

    Err(format!("no `version` under [{}]", sections.join("] or [")))
}

/// The `version` string of a JSON file's outermost object, read without reformatting the file.
fn json_top_level_version(text: &str) -> Result<Range<usize>, String> {
    let bytes = text.as_bytes();
    let mut depth = 0;
    let mut index = 0;
    let mut strings_at_top: Vec<Range<usize>> = Vec::new();

    while index < bytes.len() {
        match bytes[index] {
            b'{' | b'[' => depth += 1,
            b'}' | b']' => depth -= 1,
            b'"' => {
                let start = index + 1;
                index += 1;

                while index < bytes.len() && bytes[index] != b'"' {
                    index += if bytes[index] == b'\\' { 2 } else { 1 };
                }

                if depth == 1 {
                    strings_at_top.push(start..index.min(bytes.len()));

                    // A key followed by its string value: `"version": "1.0.0"`.
                    if let [.., key, value] = strings_at_top.as_slice()
                        && &text[key.clone()] == "version"
                        && text[key.end + 1..value.start - 1].trim() == ":"
                    {
                        return Ok(value.clone());
                    }
                }
            }
            _ => {}
        }

        index += 1;
    }

    Err("no top-level `version`".to_owned())
}

/// `Cargo.lock` with the entry of the package `name` moved to `version`.
pub fn write_cargo_lock(text: &str, name: &str, version: &str) -> String {
    let entry = Regex::new(&format!(
        r#"(?m)^\[\[package\]\]\r?\nname = "{}"\r?\nversion = "([^"]*)""#,
        regex::escape(name)
    ))
    .expect("lock entry regex");

    match entry.captures(text).and_then(|captures| captures.get(1)) {
        Some(found) => format!("{}{version}{}", &text[..found.start()], &text[found.end()..]),
        None => text.to_owned(),
    }
}

/// The package name a `Cargo.toml` declares.
pub fn cargo_package_name(text: &str) -> Option<String> {
    let name = Regex::new(r#"(?m)^\[package\][^\[]*?^[ \t]*name[ \t]*=[ \t]*"([^"]+)""#).expect("name regex");

    Some(name.captures(text)?[1].to_owned())
}

/// The Version a tag names, when it follows the Project's tag format, such as `v{version}`.
pub fn from_tag(format: &str, tag: &str) -> Option<Version> {
    let (prefix, suffix) = format.split_once("{version}")?;

    Version::parse(tag.strip_prefix(prefix)?.strip_suffix(suffix)?)
}

pub fn tag_for(format: &str, version: Version) -> String {
    format.replace("{version}", &version.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(text: &str) -> Version {
        Version::parse(text).unwrap()
    }

    #[test]
    fn a_bump_moves_the_version_and_resets_what_follows() {
        assert_eq!(v("1.4.2").bumped(Bump::Patch), v("1.4.3"));
        assert_eq!(v("1.4.2").bumped(Bump::Minor), v("1.5.0"));
        assert_eq!(v("1.4.2").bumped(Bump::Major), v("2.0.0"));
        assert_eq!(v("1.4.2").bumped(Bump::None), v("1.4.2"));
    }

    #[test]
    fn while_the_major_version_is_zero_a_breaking_change_bumps_the_minor_version() {
        assert_eq!(v("0.3.1").bumped(Bump::Major), v("0.4.0"));
        assert_eq!(v("0.3.1").bumped(Bump::Minor), v("0.4.0"));
        assert_eq!(v("0.3.1").bumped(Bump::Patch), v("0.3.2"));
    }

    #[test]
    fn only_plain_semver_versions_parse() {
        assert_eq!(Version::parse(" 10.0.7 "), Some(v("10.0.7")));
        assert_eq!(Version::parse("1.2"), None);
        assert_eq!(Version::parse("1.2.3-rc.1"), None);
        assert_eq!(Version::parse("v1.2.3"), None);
        assert!(v("0.10.0") > v("0.9.9"));
    }

    #[test]
    fn the_largest_bump_wins() {
        assert_eq!(
            [Bump::Patch, Bump::Major, Bump::None].into_iter().max(),
            Some(Bump::Major)
        );
        assert_eq!(Bump::parse("minor"), Some(Bump::Minor));
        assert_eq!(Bump::parse("huge"), None);
        assert_eq!(Bump::Minor.as_str(), "minor");
        assert_eq!(Bump::between(v("0.3.1"), v("1.0.0")), Bump::Major);
        assert_eq!(Bump::between(v("1.3.1"), v("1.5.0")), Bump::Minor);
        assert_eq!(Bump::between(v("1.3.1"), v("1.3.4")), Bump::Patch);
        assert_eq!(Bump::between(v("1.3.1"), v("1.3.1")), Bump::None);
    }

    #[test]
    fn a_tag_names_a_version_through_the_projects_format() {
        assert_eq!(from_tag("v{version}", "v1.2.3"), Some(v("1.2.3")));
        assert_eq!(from_tag("v{version}", "1.2.3"), None);
        assert_eq!(
            from_tag("release-{version}-final", "release-0.1.0-final"),
            Some(v("0.1.0"))
        );
        assert_eq!(from_tag("v{version}", "v1.2.3-rc.1"), None);
        assert_eq!(tag_for("v{version}", v("2.0.0")), "v2.0.0");
    }

    const CARGO: &str = "[package]\nname = \"loom\"\nversion = \"0.1.0\"\nedition = \"2024\"\n\n[dependencies]\nserde = { version = \"1\" }\n\n[dependencies.tokio]\nversion = \"1\"\n";

    #[test]
    fn a_cargo_manifest_carries_the_version_of_its_package() {
        assert_eq!(read(&FileKind::Cargo, CARGO).as_deref(), Some("0.1.0"));
        assert_eq!(cargo_package_name(CARGO).as_deref(), Some("loom"));

        let written = write(&FileKind::Cargo, CARGO, "0.2.0").unwrap();

        assert_eq!(written, CARGO.replacen("0.1.0", "0.2.0", 1));
        assert!(
            written.contains("[dependencies.tokio]\nversion = \"1\""),
            "a dependency's version moved"
        );
    }

    #[test]
    fn a_workspace_manifest_carries_its_version_in_workspace_package() {
        let text = "[workspace]\nmembers = []\n\n[workspace.package]\nversion = \"3.0.0\"\n";

        assert_eq!(read(&FileKind::Cargo, text).as_deref(), Some("3.0.0"));
        assert!(
            write(&FileKind::Cargo, text, "3.1.0")
                .unwrap()
                .contains("version = \"3.1.0\"")
        );
    }

    #[test]
    fn cargo_lock_moves_only_the_projects_own_entry() {
        let lock = "[[package]]\nname = \"libc\"\nversion = \"0.1.0\"\n\n[[package]]\nname = \"loom\"\nversion = \"0.1.0\"\ndependencies = [\n \"libc\",\n]\n";

        assert_eq!(
            write_cargo_lock(lock, "loom", "0.2.0"),
            "[[package]]\nname = \"libc\"\nversion = \"0.1.0\"\n\n[[package]]\nname = \"loom\"\nversion = \"0.2.0\"\ndependencies = [\n \"libc\",\n]\n"
        );
    }

    #[test]
    fn a_package_json_carries_its_top_level_version() {
        let text = "{\n  \"name\": \"web\",\n  \"dependencies\": { \"a\": { \"version\": \"9.9.9\" } },\n  \"version\": \"1.0.0\"\n}\n";

        assert_eq!(read(&FileKind::Npm, text).as_deref(), Some("1.0.0"));
        assert_eq!(
            write(&FileKind::Npm, text, "1.1.0").unwrap(),
            text.replace("\"version\": \"1.0.0\"", "\"version\": \"1.1.0\"")
        );
        assert!(write(&FileKind::Npm, "{ \"private\": true }", "1.0.0").is_err());
    }

    #[test]
    fn a_pyproject_carries_its_version_under_project() {
        let text = "[build-system]\nrequires = []\n\n[project]\nname = \"tool\"\nversion = \"0.5.0\"\n";

        assert_eq!(read(&FileKind::Pyproject, text).as_deref(), Some("0.5.0"));
        assert!(
            write(&FileKind::Pyproject, text, "0.6.0")
                .unwrap()
                .ends_with("version = \"0.6.0\"\n")
        );
    }

    #[test]
    fn any_other_file_names_its_version_with_a_pattern() {
        let kind = FileKind::Pattern(r#"APP_VERSION = '([^']+)'"#.to_owned());
        let text = "NAME = 'x'\nAPP_VERSION = '2.3.4'\n";

        assert_eq!(read(&kind, text).as_deref(), Some("2.3.4"));
        assert_eq!(
            write(&kind, text, "2.4.0").unwrap(),
            "NAME = 'x'\nAPP_VERSION = '2.4.0'\n"
        );
        assert!(write(&kind, "nothing here", "1.0.0").is_err());
    }

    #[test]
    fn crlf_files_keep_their_line_endings() {
        let text = "[package]\r\nname = \"a\"\r\nversion = \"1.0.0\"\r\n";

        assert_eq!(
            write(&FileKind::Cargo, text, "1.0.1").unwrap(),
            "[package]\r\nname = \"a\"\r\nversion = \"1.0.1\"\r\n"
        );
    }
}
