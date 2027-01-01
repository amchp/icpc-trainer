# ICPC Trainer

ICPC Trainer tracks competitive-programming judge data so local training views can reason about contests, problems, users, and submissions consistently across providers.

## Language

**Judge**:
An external competitive-programming platform that provides contests, problems, users, and submissions.
_Avoid_: Provider, online judge

**Contest**:
A judge-hosted collection of problems that should be trained or reviewed together.
_Avoid_: Round, gym

**Contest Stars**:
A numeric **Contest** difficulty rating. Higher values mean a harder **Contest**.
_Avoid_: Raw score, solved count

**Problem**:
A single task on a **Judge**. Each catalog problem belongs to exactly one **Contest**.
_Avoid_: Task, lesson exercise, learning challenge

**Private Problem**:
An **App User** saves a **Private Problem** with a link, title and personal rating. Rating filters use this estimate. Only the owner can see it or edit its details, including an optional contest name, contest link and tags. The name and link can be saved independently. The **Problems** table lists these rows under the **User Problems** judge. A contest link never establishes **Contest Participation**. Personal completion unlocks difficulty feedback and does not create a **Submission** or **Problem Solve**.

**Submission**:
A **Judge User**'s attempt at a **Problem** on a **Judge**. A **Judge User** may have many **Submissions** for the same **Problem**.
_Avoid_: Attempt, run

**Problem Solve**:
A **Judge User**'s distinct **Problem** with at least one accepted **Submission**. It occurs at the earliest accepted Submission; later accepted Submissions for the same Problem do not create another Problem Solve.
_Avoid_: Accepted submission count, solved submission

**App User**:
A person signed into ICPC Trainer through Clerk. App Users own **Judge Credentials** and choose which **Judge Users** are Profiles or Friends for their workspace.
_Avoid_: User, judge account, handle

**Login Identity**:
A Google or GitHub identity managed and linked by Clerk for an **App User**.
_Avoid_: Judge Credential, provider credential

**Judge User**:
A canonical handle/profile on a **Judge**, shared globally by `(username, judge)`.
_Avoid_: App User, login, account user

**Contest Participation**:
Evidence that a **Judge User** participated in a **Contest**, without requiring problem-level **Submission** detail. Participation can support **Contest Finder**, but it does not make a **Contest** simulated unless distinct identified **Problems** are known.
_Avoid_: Contest submission, partial submission

**Profile**:
A **Judge User** attached to a specific **App User** for tracking their own solved problems and upsolving. Profiles are app-scoped ownership relationships; the same **Judge User** can be Profile for one **App User** and Friend for another.
_Avoid_: Primary user, account user, teammate

**Friend**:
A **Judge User** attached to a specific **App User** whose **Contest Participation** ranks **Contest Finder** results. Friends do not affect **Upsolving** status.
_Avoid_: Contact, peer

**Class**:
The one global, admin-curated set of up to 100 existing **Judge Users** with synchronized accepted **Submissions**. Class membership can overlap an **App User**'s Profiles or Friends.
_Avoid_: App User class, personal class, roster role

**Leaderboard**:
The protected ranking of canonical **Judge Users** by distinct **Problems** first solved through stored accepted **Submissions**, optionally narrowed by viewer-local dates, Judge, Profiles, Friends, or Class.
_Avoid_: App User ranking, live Judge ranking

**Judge Credential**:
Saved authentication material owned by exactly one **App User** that lets ICPC Trainer access a **Judge**. Different **App Users** may save the same judge credential material, and credentials are stored separately from **Profiles**.
_Avoid_: Login Identity, primary user

**Judges Page**:
The app page where an **App User** manages **Judge Credentials**.
_Avoid_: Account, primary user

**Simulated Contest**:
A **Contest** that is simulated for a specific **Judge User** because that **Judge User** has submissions to at least two distinct identified **Problems** in that **Contest**. Simulation is shared through the canonical **Judge User**: if two **App Users** attach the same **Judge User**, they see the same simulated contests for that handle.
_Avoid_: Imported contest, participated contest

**Unsimulated Contest**:
A **Contest** known to the app but not simulated for the relevant **Judge User**.
_Avoid_: Pending contest

**Judge Sync State**:
The backend-owned state of an active judge synchronization run, including whether it is running and its latest progress events.
_Avoid_: Frontend sync state, sync progress cache

Codeforces synchronization reads Submissions in pages from newest to oldest for both Profiles and Friends. The first sync initializes local submission history, including Submissions whose Problems are not imported; later syncs stop fetching pages at the first recorded Submission. Outstanding verdicts keep the fetch boundary open until judging finishes. Stored history preserves earlier Contest Participation and lets Profiles retry missing Contest Problems without downloading old Submissions again. Friends never trigger Contest problem lookups. QOJ keeps profile progress separate from the paginated, timestamped submission feed. A profile sync reads through the first page with a known submission. A snapshot-only sync preserves verified timestamps.

**Upsolving**:
Reviewing **Problems** from **Simulated Contests** using **Profile** **Submission** status and difficulty metrics.

A **Simulated Contest** can meet the two-problem threshold through individual practice alone. When Codeforces identifies every participating Profile's submissions as practice, the first successful practice import records a private cutoff of 400 points below the App User's contest-based practice level. Untouched problems rated at or below that cutoff stay in Find Problems without the Participated flag. Later level changes leave the cutoff alone. Provisional levels, unknown participation, timed runs, unrated problems, attempts and manual statuses preserve the usual Upsolving behavior. A later official or virtual run restores missed problems. This rule never creates a solve or changes the shared contest state used by Contest Finder.
_Avoid_: Gym view, contest split

**Contest Finder**:
The app page that ranks **Unsimulated Contests** using **Friend** **Contest Participation**.
_Avoid_: Gym finder

**Review Later**:
An **App User**'s private, manually selected **Problem** status for reading its solution later, which can be cleared to restore submission-based status. Unsuccessful **Profile Submissions** preserve this status; an accepted **Profile Submission** makes the **Problem** **Solved**.
Displayed as **In review** in the Problems interface; persisted as `review_later`.
_Avoid_: Submission verdict, scheduled reminder

**In Progress**:
An **App User**'s private, manually selected **Problem** status for a **Problem** they are actively working on, which can be cleared to restore submission-based status. Unsuccessful **Profile Submissions** preserve this status; an accepted **Profile Submission** makes the **Problem** **Solved**.
_Avoid_: Attempted, Submission verdict

**Solved**:
An **Upsolving Problem** status supported by at least one accepted **Profile Submission**. Accepted **Submissions** take precedence over **Review Later** and **In Progress**.
Displayed as **Completed** in the Upsolving interface; persisted as `solved`.

**Standard Status**:
A **Problem**'s status determined by **Profile Submissions**, without a manually selected **Review Later** or **In Progress** status. Reverting to **Standard Status** restores the status supported by the current **Submissions**.
_Avoid_: Previous manual status

**Leaderboard**:
The app page that ranks **Judge Users** by their number of **Problem Solves**, either all-time or within a selected date range.
_Avoid_: Scoreboard, App User ranking

**Class**:
The single application-wide set of **Judge Users** curated for **Leaderboard** filtering. Class membership is independent of an **App User**'s Profiles and Friends.
_Avoid_: Current Class, personal class, custom list, team

**Recently solved**:
A Home shortcut to **Weekly recap**, which opens on the latest activity for the selected team. For users who have only connected LeetCode, the shortcut opens **Problems** filtered to **Completed**. The **Completed** filter preserves the table columns, actions and sort order.

**Weekly recap**:
A timeline of team **Submissions** grouped by local calendar day. Weeks run from Monday through Sunday. The user can choose a week directly or scroll through adjacent weeks. The visible date controls the weekly totals. The selected submission stays in the detail pane while scrolling.

**Problem Journal**:
One private entry per **App User** and **Completed** problem, opened from the notebook icon beside the title of a problem with an eligible accepted submission in **Weekly recap**. Selecting the problem name opens the problem in a new tab and leaves the journal open with any unsaved changes. The user records mistakes, reading the editorial, or both, with solo or team context and optional topic tags and a note. Reading the editorial is recorded separately from mistakes. Only the user writes the note. Smooth solve is exclusive with all other choices. The journal and Add problem share a picker limited to Codeforces catalog tags. Previously saved custom tags can be kept or removed on their original record. Team context keeps the entry private. The journal never infers a reason from a verdict or changes the problem's status. A completed **Private Problem** supports the same journal for its owner. The Journal button queues all completed problems without an entry, independent of the visible week and selected team. Each problem appears once, ordered by most recent first acceptance, with undated personal completions last. The adjacent book button opens All completed problems. Saving advances to the next problem. Skipping leaves the problem available for later.

**Problems to revisit**:
The Practice page at `/revisit` ranks dated **Completed** problems at least 200 points above the existing practice estimate. The **Problem Journal** must record editorial use or a mistake recorded on multiple distinct dated solves. A problem becomes ready one calendar month after the first profile acceptance, a deferral or an assisted review, using UTC dates clamped to month end. The score combines time, difficulty fit and past difficulty. Unscored rows follow ready problems in the default order. Users can explain the approach from memory without submitting code. A review without help or a second review finishes the problem. Deferring uses no review. Review progress belongs to the private journal entry and disappears with it. This is separate from the journal queue for missing entries.

**Team filter**:
The **Problems** table counts submissions from all **Profiles** by default. Unchecking a profile removes its submissions from the status filter and Status column. Any checked profile’s acceptance counts as Completed. Without an acceptance, an attempt counts as Attempted and no submissions count as New. Manual marks remain personal. Friends never appear in the picker. The selection lasts until the page is reset or closed.

**Find Problems**:
The preset in the combined **Problems** view where a user browses saved Codeforces **Problems** by difficulty and tags, then selects a random visible **Problem** for practice. It restores the 800–2400 rating range, all tags, and unsolved problems. The **Upsolving** preset restores unsolved **Problems** from **Simulated Contests** across all judges and ratings.
_Avoid_: Problem finder, Codeforces catalog, practice picker

The **Problems** view combines **Find Problems** and **Upsolving** rows with shared search, Judge, status, tag, and rating filters. A **Problem** appears once per Judge and judge problem ID; its **Upsolving** status takes precedence when both sets contain it. Manual status actions are available for both **Find Problems** and **Upsolving** rows. These statuses remain private to the **App User**, and marking a catalog problem does not make its contest simulated. The table defaults to highest Score first. The URL records an explicit order in `sort` and `direction`. Changing or resetting filters preserves that order. **Recently solved** links specify newest first and **Weak topics** practice links specify lowest rating first. Rating bounds allow blank values for no limit; edits apply on Enter or when leaving the field.

The **Contests** view combines **Contest Finder** results and **Simulated Contests** with shared search, Judge, and participation filters. It preserves friend participation for discovery and solved-problem progress for simulated contests. `/find-problems` and `/contests` are the combined entry points. Both use ordinary URL filters such as `participation=participated` or `participation=not-participated`; Upsolving links directly to `/find-problems?participation=participated`, and Find contest links directly to `/contests?participation=not-participated`. Legacy `/upsolving`, `/contest-finder`, and `view` query parameters remain compatible with the participation filter.

The Duration filter includes contests up to the selected limit (2h, 3h, or 5h), including the exact limit. Any duration is the default and includes unknown lengths, shown as a dash. Catalog sync records durations from Codeforces and QOJ in seconds. A missing duration on a later sync preserves the last known value.

Contest titles open the original judge in a new tab. For **Simulated Contests**, the **History** action opens the contest review. Final, unfrozen Codeforces Gym ICPC standings support a timeline of elapsed time since the start of each run. It compares official and completed virtual entries separately and includes solo entries. Each distinct roster counts once per mode. Selecting multiple final solve totals pools their timed solves before computing medians and quartiles.

The clock includes work on other problems. Submission markers use synced verdicts within that window because historical records have no attempt identifier. Unknown outcomes are excluded from solve fractions. Solves without timestamps count toward the fraction only. Standings are requested on demand and peer identities stay on the server. When timing is unavailable, **History** shows catalog totals and progress across the viewer’s synced participating profiles, which may include later practice. Missing records stay unknown. QOJ history links to the contest’s Submissions and Standings tabs. QOJ ICPC virtual runs use the profile's start time, catalog duration, timestamped attempts and virtual standings. Ghosts and official accounts are excluded. Only matching profile results have timestamps filled in.

Regular Codeforces rounds compare official and completed virtual runs together, using only the viewer’s synced friends. Official solves come from final standings. Virtual solves require a synced acceptance marked VIRTUAL by Codeforces. The clock starts at each run’s own start time. Team IDs group virtual teammates and a friend counts once, preferring an official entry and then the earliest completed virtual. Practice is excluded.

**Learning Roadmap**:
A visual sequence of recommended **Learning Topics**. Its order guides a learner but never locks access to an available **Learning Guide**.
_Avoid_: Resource sidebar, prerequisite lock

**Learning Topic**:
A competitive-programming subject represented by one node in the **Learning Roadmap**.
_Avoid_: Resource link, lesson

**Learning Guide**:
An in-app lesson for an available **Learning Topic**, accessible without signing in or connecting a Judge.
_Avoid_: External resource, article link, class

**Animation Library**:
A searchable collection of animated algorithm tools and data-structure simulators for anyone learning or teaching algorithms, without requiring sign-in or a connected Judge, excluding problem-solution demonstrations. Related tools taught together in a **Learning Guide** share a search result and **Animation Workspace**.
_Avoid_: Separate animation website, source-code repository

**Animation Workspace**:
The destination opened by a learner from an **Animation Library** result, containing one tool or a group of related tools in lesson order, short explanations, and a link to the associated **Learning Guide**.
_Avoid_: Full lesson, guide section

**Learning Challenge**:
A teaching scenario inside a **Learning Guide** that asks the learner to reason before its analysis or tools are revealed. A Learning Challenge is not a judge **Problem**.
_Avoid_: Problem, task

Its statement separates the input, required output, and a small input/output example. Statement animations explain the given data and legal rules and may demonstrate the result for a concrete input, including valid and invalid examples. General algorithms, candidate-search procedures, and winning strategies stay in the solution disclosures. The statement content is available in English and Spanish.

**Problem-First Lesson**:
A **Learning Guide** lesson flow that presents a **Learning Challenge**, pauses for the learner's attempt, reveals an analysis tool, and then compares or applies solution approaches.
_Avoid_: Class, problem

**Learning Progress**:
An **App User**'s saved status for a **Learning Guide**.
_Avoid_: Quiz score, reading position

The authenticated home page (`/`) is an activity menu. Without a connected **Judge**, it offers **Connect a judge** and **Learn**. With at least one connected **Judge**, it offers **Find problems**, **Upsolving**, **Recently solved**, **Find contest**, **Learn**, **Add profiles**, **Add friends**, and **Connect a judge**. The shared judge-connection state controls the menu, independently of registered **Profiles** or synchronized **Submissions**. The question-mark link at the far right of the authenticated header opens this home menu directly. Skipping judge setup or successfully connecting Codeforces or QOJ returns to this dashboard.

## Example Dialogue

Dev: "Should sync fetch submissions for every Codeforces user?"

Domain expert: "For the App User's Profiles and Friends on the judge being synced. Only Profiles may trigger Contest problem lookups; Friends sync Submissions against saved Problems. Generic users and other App Users' rosters are outside this sync."

Dev: "If a Submission references a missing Problem, do we create the Problem immediately?"

Domain expert: "No. Problems come from Contests. If enough missing Problems point to a Contest, sync that Contest, then retry the Submissions."

Dev: "Can QOJ profile contests count even when profile problem submissions are ambiguous?"

Domain expert: "Yes. Store Contest Participation for the Contest Finder, and only store Submissions when they match known Problems."

Dev: "Should two accepted Submissions for the same Problem increase the Leaderboard score twice?"

Domain expert: "No. They represent one Problem Solve, dated at the earliest accepted Submission."

Dev: "If a Judge User is in Class, must that user also be in my Profiles or Friends?"

Domain expert: "No. Class is one application-wide Leaderboard list, independent of every App User's personal rosters."
