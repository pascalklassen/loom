# Loom

Loom is a personal software factory: a local app that drives Claude Code, both for open-ended conversation and for taking a piece of work from an idea to a merged change.

## Language

**Project**:
A local folder registered with Loom, in which Claude Code works: a git repository, or a Folder Project.
_Avoid_: Repo, workspace

**Folder Project**:
A Project whose folder is not a git repository. Loom keeps a git repository of its own for it, outside the folder, and touches the folder only when an Effort merges.
_Avoid_: Plain project, non-git project

**Snapshot**:
Loom's copy of the paths a Folder Project chose, taken when an Effort starts and again when it merges.
_Avoid_: Copy, sync, mirror

**Tracker**:
Where Loom publishes a Project's Specs and Tickets: GitHub issues, or Markdown files in the Project.
_Avoid_: Issue tracker, ticketing system

**Local Tracker**:
The Tracker that publishes a Spec and its Tickets as Markdown files on the Effort's branch, so they land in the Base branch with its Merge.
_Avoid_: Local files, local tickets

**Issue**:
A request filed in a Project's Tracker that no Effort or Map published, which waits for Triage or to be acted on.
_Avoid_: Ticket, request, report

**Bug report**:
An Issue saying something is broken, which the user filed from inside Loom or someone opened in the Tracker.
_Avoid_: Bug ticket, defect

**Triage**:
Deciding what an Issue is, a bug or an enhancement, and what happens to it next: it needs more information, it is ready for an Effort, it is ready for the user to do by hand, or it won't be done.
_Avoid_: Grooming, sorting, inbox

**Retro**:
Claude Code looking back over a Chat or an Effort for what made the work harder than it should have been, in the Project's own guidance and checks or in Loom's Skills, and proposing Issues to put it right. It runs in a Session of its own and changes nothing itself.
_Avoid_: Retrospective, post-mortem, review

**Architecture scan**:
How an Effort's Grill may begin: Claude Code explores the Project for Deepening opportunities and ranks them in a report, the user picks the one the Effort will carry, and the rest are proposed as Issues.
_Avoid_: Architecture review, audit

**Deepening opportunity**:
A place in a Project where several shallow modules could become one deeper module, with its files, the problem, the proposed change and its benefits.
_Avoid_: Candidate, refactoring, tech debt

**Agent Brief**:
The contract Triage writes for an Issue that is ready for an Effort: its current and desired behaviour, the interfaces involved, acceptance criteria and what is out of scope.
_Avoid_: Spec, description

**Claude Code**:
The locally installed Claude agent, with its own login, plugins and permissions, that Loom drives rather than reimplements.
_Avoid_: The CLI, the model

**Profile**:
A Claude login that Claude Code runs under, with its own subscription, Usage limit, plugins and settings. The user names it and can rename it. In a Served Loom, each Profile is one User's own, and only they see it and start Sessions under it.
_Avoid_: Account, login, user

**Current Profile**:
The Profile that new Sessions start under, in Loom and in the terminal alike. A Session keeps the Profile it started under for good. In a Served Loom, each User has a Current Profile of their own.
_Avoid_: Active profile, default profile, current account

**Served Loom**:
Loom running headless on a server, which several Users reach from their browsers and must sign in to. The Loom installed as a desktop app has no Users and asks nobody to sign in.
_Avoid_: Web version, hosted mode, server mode

**User**:
A person who signs in to a Served Loom, and publishes their work to GitHub as themselves. Every User sees every Project, and every Project's Issues and Releases, but only their own Profiles, Chats, Efforts, Maps, Triages and Retros. No User is above another. Signing in and out is a User's; logging in is only ever a Profile's, to Claude.
_Avoid_: Account, member, login

**Reasoning level**:
How hard Claude Code thinks before it answers, from low to max, chosen alongside the model. Each model supports its own set of levels, and some support none.
_Avoid_: Effort, thinking, thinking budget

**Usage limit**:
How much of a Profile's Claude subscription Claude Code may spend before Anthropic stops it, measured as the share used of each window the Profile has: a 5-hour window, a Weekly limit, and on some plans a weekly limit for Fable models alone.
_Avoid_: Rate limit, quota

**5-hour window**:
The Usage limit that resets five hours after it starts counting.

**Weekly limit**:
The Usage limit across all models that resets once a week.

**Usage credits**:
Paid usage that lets Claude Code carry on past a Usage limit instead of stopping.
_Avoid_: Overage, extra usage

**Usage estimate**:
Loom's guess, as a range, at how much of the 5-hour window a Ticket will use, or of the Weekly limit for a Profile without one, from the size Claude Code gave it and what earlier Tickets of that size used.
_Avoid_: Cost, budget

**Session**:
One resumable Claude Code conversation. A Chat is one Session, and so are the Triage of an Issue and a Retro; an Effort or a Map owns several.
_Avoid_: Run, thread

**Chat**:
A free-form conversation with Claude Code, with no Stages. It belongs to a Project or to none. In a Served Loom, only the User who started it sees it.
_Avoid_: Conversation

**Effort**:
One piece of work in a Project that travels through Stages, from an idea to a change merged into the Base branch.
_Avoid_: Feature, task, workflow, pipeline

**Stage**:
One step of an Effort. Only the user moves an Effort from one Stage to the next.
_Avoid_: Step, phase

**Route**:
The Stages an Effort travels: Full, Quick or Bug. The user chooses it when the Effort starts and may change it between Full and Quick when the Effort leaves Grill.
_Avoid_: Workflow, flow, type, track

**Map**:
A piece of work in a Project too big and too unclear for one Effort, which resolves Decisions until the way to its Destination is clear and then hands off Efforts. A Map never builds code itself: it merges only its documents.
_Avoid_: Epic, initiative, roadmap, wayfinder

**Destination**:
What reaching the end of a Map looks like: the Efforts, or the decision, that it is finding its way to.
_Avoid_: Goal, outcome

**Decision**:
One open question of a Map, small enough for a single Session, resolved by research, a prototype, grilling, or a task that must be done before a decision can be made.
_Avoid_: Ticket, decision ticket, waypoint

**HITL**:
A Decision that needs the user in the loop to resolve: a grilling, a Prototype, or a task only the user can do. It waits on the Frontier until the user starts it.
_Avoid_: Interactive, manual

**AFK**:
A Decision Claude Code can resolve alone, such as research or a task it can do itself. Loom starts it once it is on the Frontier.
_Avoid_: Autonomous, background, unattended

**Frontier**:
The open Decisions of a Map that nothing blocks any more: each Decision blocking them is resolved or out of scope.
_Avoid_: Ready, takeable, queue

**Fog**:
What a Map knows is coming but can't yet phrase as a Decision, listed on the Map as Not yet specified. A Map hands off only once no Fog is left.
_Avoid_: Unknowns, backlog

**Prototype**:
Throwaway code that answers one design question, kept on a local branch of its own and never merged. Only the verdict it reached carries on.
_Avoid_: Spike, mockup, demo

**Base branch**:
The branch of a Project that its Efforts merge into. In a Folder Project, it is the folder itself.
_Avoid_: Target branch, main

**Pull**:
Loom brings a Project's own checkout level with its remote, when the user asks from the Project or from a Chat whose Commit the remote refused: in git by rebasing the current branch onto what it tracks, in SVN by updating. Conflicts go to the Chat to resolve, or to a new Chat in the Project. A Folder Project has no Pull.
_Avoid_: Update, sync, catch up

**Fast-forward**:
Loom moves the checkout's Base branch up to the remote's by itself after it lands work there (an Effort's Merge, a Map's or a Triage's documents, a Release), but only when that needs no merge or rebase and touches none of the user's uncommitted changes. Otherwise it leaves the checkout alone and says so.
_Avoid_: Auto-pull, sync

**Skill**:
A packaged set of instructions that Claude Code follows, which Loom invokes but never interprets.

**Waiting point**:
A moment in a Session where Claude Code cannot continue until the user responds: a permission request or a question.
_Avoid_: Prompt, approval

**Question round**:
A set of numbered questions Claude Code asks together, each with a recommended answer, which the user answers and submits as one.
_Avoid_: Questionnaire, form

**Transcript**:
Loom's own record of everything that happened in a Session: what Claude Code said and did, and what the user replied and decided.
_Avoid_: History, log

**Notice**:
A line Loom itself adds to a Transcript to say what happened around the conversation, such as a restart cutting a turn off.

**Spec**:
The written-up design of an Effort: the problem, the solution, user stories, and the implementation and testing decisions.
_Avoid_: PRD, plan

**Ticket**:
One vertical slice of a Spec, small enough for a single Session, that names the Tickets blocking it.
_Avoid_: Slice, issue, task

**Draft**:
Something that waits for the user's approval before Loom acts on it: a Spec, a set of Tickets, a charted Map, the Efforts a Map hands off, the outcome of a Triage or the Issues a Retro or an Architecture scan proposes that Claude Code has submitted, or a Release that Loom has prepared.
_Avoid_: Proposal, submission

**Release**:
A numbered version of a Project that the user cuts, bundling every Effort merged into the Base branch since the previous Release. Loom tags it, writes its Release notes and publishes it with its Artifacts. In a Served Loom, every User sees a Release, and only the User who cut it drives it.
_Avoid_: Deploy, ship, publish

**Version**:
The number a Release carries, following the Project's versioning scheme.
_Avoid_: Tag

**Bump**:
How far an Effort moves the Version: major, minor, patch or none. Claude Code proposes it with the Spec, or with the finished work on a Route without one, and the user may change it until the Effort merges. A Release takes the largest Bump of its Efforts, unless the user overrides it.
_Avoid_: Increment, release type

**Release branch**:
The branch of a Project that its Releases are tagged on, which Loom fast-forwards to the Base branch for each Release. Unless the Project names one, it is the Base branch itself.
_Avoid_: Main, production branch

**Release notes**:
Loom's account of what a Release contains, written from its Efforts and grouped by Bump.
_Avoid_: Changelog entry

**Artifact**:
A file a Project declares it builds for each Release, which Loom attaches to the published Release.
_Avoid_: Asset, binary, build

**Update**:
A Published Release of Loom itself that is newer than the Loom that's running, which Loom installs over itself when the user asks.
_Avoid_: Upgrade, new version

**Change**:
What an Effort, a Ticket or a Session did to a Project's files, file by file. An Effort's Change is exactly what it merges into the Base branch; a Session's Change is only what Claude Code edited through its own file tools.
_Avoid_: Diff, patch, changeset

**Worktree**:
A separate checkout of a Project on its own branch, which Loom creates for one Effort or for one Ticket of it.
_Avoid_: Checkout, sandbox

**Document**:
A glossary, an ADR or an `.out-of-scope/` record: what a Session writes down about a Project's language and decisions, beside its code. Documents are all a Triage lands, and Loom commits the ones an Effort's Sessions leave uncommitted before its Tickets are cut. A Map lands its research notes and Tracker files along with its Documents.
_Avoid_: Docs, notes

## Session states

**Working**:
The Session's turn is running.

**Needs you**:
The Session is stopped at a Waiting point until the user responds.

**Idle**:
The turn has finished and the Session waits for the user's next message.

**Interrupted**:
The Session was cut off mid-turn, because Loom restarted or Claude Code stopped. It continues when the user next sends it a message.

**Ended**:
The Session is closed for good. It can be read but not continued.

## Session actions

**Stop**:
Cuts the current turn short, which leaves the Session Idle.
_Avoid_: Cancel, abort

**End**:
Closes the Session for good.
_Avoid_: Close, delete

**Delete**:
Loom forgets a Session for good, its Transcript with it, after Ending it if it isn't Ended yet. It cannot be undone. The user Deletes a Chat this way; a Retro's or an Effort's Sessions go when it is Deleted.
_Avoid_: Remove, archive

**Reap**:
Loom lets an Idle Session's Claude Code process go after a long quiet spell. The Session stays Idle and picks the conversation up with its next message.

**Commit**:
Loom records the files of a Chat's Project that the user chose in the Project's version control, with a message the user approved, and publishes them: in git by committing and pushing, in SVN by committing to the server.
_Avoid_: Save, sync

## Effort states

**Blocked**:
An Effort a Map handed off that waits for the Efforts blocking it to merge or End. It has no branch or Session yet, and the user starts it once nothing blocks it.

## Effort actions

**End**:
Gives up an Effort before it merges. Loom ends its Sessions, removes its Worktrees and branches, and closes its pull request and issues. The Effort can still be read but no longer moves.
_Avoid_: Cancel, abandon, delete

**Delete**:
Loom forgets an Effort for good, its Sessions and their Transcripts with it, after Ending it if it isn't Ended yet. It cannot be undone.
_Avoid_: Remove, archive

## Routes

**Full**:
The Route for work that takes several Sessions: Grill, Spec, Tickets, Implement, Review, Gates, Merge.

**Quick**:
The Route for work one Session can build without a Spec: Grill, Implement, Review, Gates, Merge.

**Bug**:
The Route for something broken, starting from a bug report instead of an idea: Diagnose, Review, Gates, Merge.

## Stages

**Grill**:
The user and Claude Code interview each other until the Effort's design is agreed.

**Diagnose**:
Claude Code builds a feedback loop that reproduces the bug, finds its cause and fixes it with a regression test.

**Spec**:
The agreed design is written up as a Spec.

**Tickets**:
The Spec is broken into Tickets.

**Implement**:
Claude Code builds the Tickets, several at a time, each in its own Worktree, and Loom merges each finished Ticket into the Effort's branch. On the Quick Route, the Grill's Session builds the agreed design itself, in the Effort's Worktree.

**Review**:
Claude Code reviews the Effort's whole change, and its findings are fixed.

**Gates**:
Loom runs the Project's Gates against the Effort's change.

**Merge**:
The Effort's change is merged into the Base branch, through a pull request or by Loom itself.

## Map states

**Charting**:
In the Map's Charting Session, Claude Code and the user name the Map's Destination and its first Decisions, which wait as a Draft.

**Wayfinding**:
The Map's Decisions are resolved, each in its own Session, until none is open and nothing is left unspecified.

**Handing off**:
The Map's hand-off Session proposes the Efforts it hands off, which wait as a Draft, and its documents merge into the Base branch.

**Done**:
The Map has handed off its Efforts and merged its documents.

## Map actions

**End**:
Gives up a Map. Loom ends its Sessions and removes its Worktrees and branches, and the Efforts it already handed off carry on.

**Reopen**:
Puts a resolved Decision back on the Map, to be resolved again.

## Release states

**Draft**:
Loom has prepared the Release, its Version and its Release notes, and waits for the user to approve them.

**Gating**:
Loom has made the Release's version commit and runs the Release Gates and Merge Gates on it.

**Publishing**:
Loom pushes the version commit, tags it, builds the Artifacts and publishes the Release.

**Published**:
The Release is tagged and public, with its Release notes and Artifacts.

**Failed**:
A step of the Release went wrong. Until it is tagged, the Release can be retried or ended; once tagged, only retried.

**Ended**:
The user gave the Release up before it was tagged. Its Efforts go out with the next Release.

## Gates

**Gate**:
A check a Project declares, which a change must pass before Loom moves it on. Loom runs it, never Claude Code.
_Avoid_: Check, hook

**Ticket Gate**:
A Gate that must pass before a Ticket's work is merged into the Effort's branch.

**Merge Gate**:
A Gate that must pass before an Effort merges into the Base branch.

**Release Gate**:
A Gate that must pass on the exact commit of a Release before Loom tags it.
