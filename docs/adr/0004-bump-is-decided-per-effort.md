# The Bump is decided per Effort by the user, not read from commit messages

A Release's Version follows from the Bumps of the Efforts it contains: Claude Code proposes each Effort's Bump with its Spec, the user approves or changes it until the Effort merges, and the Release takes the largest. Loom never derives a Bump from Conventional Commit prefixes, although this repo uses them.

Commits inside an Effort are written by agents Ticket by Ticket, so their prefixes describe a step, not the change: a `feat:` on one Ticket doesn't make the Effort a feature, and nothing checks that a breaking change says so. The Effort is the unit the user approves, so it is where the decision belongs, in the same spirit as a step Loom ran being a fact and a step an agent reports being a claim (ADR 0002). Tools like semantic-release parse commits; changesets ask a human per change. Loom does the latter.

## Consequences

- A Bump can be checked but not decided by a Gate: every Gate run gets `LOOM_BUMP`, so a Project can declare one such as `cargo semver-checks --release-type $LOOM_BUMP`.
- Changes that reach the Base branch outside an Effort have no Bump. The user sets one, or an exact Version, when cutting the Release; Efforts merged without a Bump count as `patch` and are flagged in the Release's Draft.
