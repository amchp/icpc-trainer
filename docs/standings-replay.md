# Local contest re-sync and rating replay

The local job stores contest results for eligible Judge Users, including those without a Trainer account. It never adds Profiles, Friends, Class members, submissions or personal progress. It has no production mode. It leaves the catalog, live practice level and Friends bonus untouched.

## Published problem ratings

The local replay does not publish its results. A separate release can set `publishedRating` on selected Cup tasks in `contest_fields.tasks` and update the matching catalog rows together. Match by QOJ contest and problem ID. Only use a non-null candidate with a non-null display offset from earlier stages. Add the offset and round to the nearest hundred. This is an approximate team difficulty. Keep the archived `rating` unchanged for replay.

QOJ sync uses an explicit judge rating first, then the published value, then its usual solve-count estimate. Replacing a standings snapshot clears the old publication on that field. Recompute and republish after a rejudge. Internal entrant ratings remain independent of profile levels and Friends.

## Try the public sample

Use Node 24 and run from the repository root after installing dependencies and building the workspace.

```sh
pnpm --filter @icpc-trainer/server standings --sample
pnpm --filter @icpc-trainer/server standings --replay
pnpm --filter @icpc-trainer/server standings --replay --details
```

The default file is `apps/server/.local/standings.sqlite`. The first command joins the [season four schedule](https://assets.ucup.ac/data/seasons/4/schedule.json) and [rated stage archive](https://assets.ucup.ac/data/seasons/4/rating.json) by contest URL, then reads the published standings for each matching stage. Only active Cup team accounts with a numeric score for that stage qualify. A date establishes stage order. It does not tell us when an individual team started. A shared team account does not verify who actually participated.

Replay works offline. Detailed output contains local roster IDs, expected and actual solves, before and after ratings, problem IDs and candidate difficulties. Keep it and the database private. Individual names, raw pages, submissions and credentials are unnecessary for the replay.

## Re-sync previously imported contests

Use an absolute path to a **local working copy** of a Trainer SQLite database. Sync runs bundled migrations on the chosen file. It ignores the application's database URL and saved personal credentials.

```sh
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source cup
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source regular --limit 5
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source gym --limit 5
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source gym --replay
```

- Without `--sample`, only contests with saved catalog problems qualify. `cup` covers matched season four QOJ contests. Other QOJ pages with just aggregate counts or display names cannot establish a stable roster.
- `regular` reads [public Codeforces standings and rating changes](https://codeforces.com/apiHelp/methods). `gym` requires explicitly provided `STANDINGS_CF_KEY` and `STANDINGS_CF_SECRET` in the process environment. Only use authorized contests. Gym requests page by row. A failed import retains the previous snapshot and returns a nonzero exit code.
- The default limit is 30 requests for distinct contests per run. Repeat to skip saved contests, or pass `--after codeforces:123` to continue after a reported key in the same source. `--refresh` requests saved fields again. A changed revision replaces the field atomically. Replay always rebuilds in chronological order.
- A field keeps task order, source, timing, scoring format, revision and capture time. Each entry keeps sorted Judge User IDs, rank, score, penalty, mode, outcomes and available timing. Codeforces point rounds retain task points. A single local query loads official rating changes for Gym members, ordered by publication time. There is no network lookup per profile.
- Only official ICPC groups with at least 30 active parties are replayed. Keep different sources, durations, roster sizes and exact rosters separate. Virtual rows are retained for a separate diagnostic. Prior exposure is unknown, so they never update official history. An unattempted task counts as unsolved in a complete result. A task with any unknown or nonbinary result is skipped for the entire group.

## Starting and keeping internal ratings

In the baseline, on the first official Gym run for an exact roster, take the arithmetic mean of the members' latest positive regular Codeforces ratings published strictly before the start. If the current rating is missing, use that member's earlier solo rating for the same duration after three completed Gym runs, otherwise the contest star base. For example, 1600, 2200 and an unknown member in a four-star contest start at (1600 + 2200 + 2000) / 3, rounded to 1933. The team's later runs use its own prior. Team results never change a member's solo rating. The Cup archive identifies a shared account with no reliable member list, so it receives its own rating without averaging.

The `newTeams` section compares the member average with the star base on the same first appearances with at least one known member. Both use the same task estimates with that team removed. Scores average equally over qualifying contest groups. No eligible data produces null scores. `seededMembers` counts how many slots used earlier evidence on that run.

Ordinary replay reads an up-to-date local database. To migrate a local file and store a snapshot, run

```sh
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source gym --replay --save-ratings
pnpm --filter @icpc-trainer/server standings --file /path/to/copy.sqlite --source gym --replay --trial --save-ratings
```

The `standings_ratings` table stores the latest rating, game count and last finish time per model, source, duration and exact roster. Treat fewer than three runs as provisional. A changed import invalidates the affected source's snapshots, including Gym when a regular round changes. Replay rebuilds from the event history and replaces the requested snapshot atomically. Keep these trial outputs private.

## How to read the numbers

Every eligible starter in the group counts once on every complete task. In team contests one roster counts once. New entrants and teams with zero solves count too. For example, if six teams solve a problem and 994 others only try different problems, the detailed report shows `solved = 6`, `participants = 1000` and `solveRate = 0.006`. This measures difficulty under contest conditions, including time pressure and task selection. Idle registrations and later practice are excluded.

For the baseline, start at the contest star base when no eligible seed exists. Bootstrap with Wider recalculated on the other entries. Once at least 31 parties and 60% of the group have three earlier runs, fit difficulty using **all** active parties, including provisional ratings. Match average logistic solve probability across 25-point strength buckets to the smoothed rate `(solves + 2) / (participants + 4)`. Omit each target's strength and result from its own prediction. Apply one change per roster, 32 points per solve above or below expectation, limited to ±100. All settings are experimental.

The December 29 local sample yielded 2,427 entries, 508 distinct team accounts and 24 stages. Eighteen stages qualified for comparison. Each stage has equal weight.

| Test | Baseline | Trial | Lower is better |
| --- | ---: | ---: | --- |
| Pre-contest ranking for 1,124 returning team appearances | 15.19 | 13.43 | Mean absolute percentile error, rating frozen after three stages vs evolving |
| Retrospective prediction of 12,765 team-task outcomes | 0.3258 | 0.2598 | Log loss, Wider recalculated on the same peers vs field-adjusted difficulty |
| Same predictions with trial difficulty | 0.3077 | 0.2598 | Log loss, frozen vs evolving team rating |

The ranking comparison uses tied midranks by total known solves, ignoring penalties. It uses prior ratings only. The solve comparison requires peers' results from the event being examined. Its Wider baseline uses the same evolving team ratings. The optional `alignedWider` control corrects that baseline by the median gap on earlier comparable fields.

We kept the same returning teams for evaluation. Expanding the difficulty calculation from returning teams to all active teams moved the raw estimates by a median of 21 points in absolute value across 205 tasks. Mean log loss went from 0.25997 to 0.25980 and ranking error went from 13.39 to 13.43 percentile points. The change makes participation counts more representative. Predictive accuracy was essentially unchanged.

Absolute ratings remain uncertain. The candidate and player ratings share a floating team scale. For illustration, add the stage's `displayOffset` to both to express them near the archived Wider scale. This is the median gap from earlier comparable Cup tasks against all-row Wider estimates. Those archives may contain later practice. The offset never enters evaluation or updates.

| Task | Solves / starters | Wider on current archive | Raw trial | Earlier offset | Approximate display |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Count Triangular Sequences](https://qoj.ac/problem/15446) | 57 / 87 | 2200 | 2020 | +293 | 2300 |
| [Game of Pipes](https://qoj.ac/problem/15450) | 6 / 87 | 2700 | 2617 | +293 | 2900 |
| [Jewel Guards](https://qoj.ac/problem/17159) | 68 / 80 | 2100 | 1811 | +242 | 2100 |
| [Ball Dumping Golf](https://qoj.ac/problem/17717) | 58 / 88 | 2200 | 2047 | +227 | 2300 |

The sample includes repeat teams and tasks from one series. Later archive revisions are possible. Test fresh independent contests and exact rosters before applying any display conversion or changing published ratings.

## Checking the strength of a field

For calibrated problems, `--details` includes `byStrength`. Returning parties are grouped by their ratings **before** the contest, from quartile 1 (lowest) to 4 (highest). Ties stay together using their midpoint rank, so group sizes can differ. Parties with fewer than three prior runs have a null quartile. Every group contributes to the full solve rate. Each group's expected count sums the individual probabilities calculated from the other contestants' results. This is a retrospective check.

For [Jewel Guards](https://qoj.ac/problem/17159), the 85% solve rate hides a large difference.

| Pre-contest group | Solved / started | Expected solves |
| --- | ---: | ---: |
| Lowest quarter | 8 / 17 | 10.8 |
| Second quarter | 15 / 17 | 14.3 |
| Third quarter | 17 / 17 | 15.8 |
| Highest quarter | 17 / 17 | 16.6 |
| Fewer than three prior runs | 11 / 12 | 9.2 |

In each of the 15 earlier stages, teams that later entered this contest averaged more known solves than the other teams in that same stage. The gap averaged 1.03 solves, weighting stages equally. Only 21 of 80 teams had solved Jewel Guards an hour after the start. Elapsed contest time includes work on other tasks.

The model already credits some field strength. Holding 68 solves in 80 entries fixed and setting every team to the four-star starting rating of 2000 gives a raw difficulty of 1720. Using the teams' prior ratings gives 1811. Both are on a team scale. The illustrative 2100 display estimate cannot establish individual practice difficulty. To calibrate that, compare against timed solo runs with independent prior ratings and check errors by strength on unseen contests.

## Trying a steeper solve curve

For the Cup, add `--trial` to replay to test a 200-point probability scale and a smoothed solve rate of `(solves + 0.5) / (participants + 1)`. The baseline uses 400 and the two extra solves and misses described above. Smaller scale makes differences in prior strength count more. Each model replays the entire history independently. Log loss uses natural logarithms and penalizes confidently wrong forecasts. A value of 0.1 does not mean a 10% mistake rate.

In a local sensitivity test, we compared scales of 100, 150, 200, 250, 300 and 400 and three smoothing choices. We selected the lowest mean log loss on the first 12 eligible Cup stages. The last six stages had already appeared in previous baseline reports, so this is an exploratory chronological comparison. Each forecast uses the other parties' results in that stage.

| Configuration | First 12 stages | Last 6 stages (4,069 outcomes) |
| --- | ---: | ---: |
| Baseline | 0.2597 | 0.2601 |
| Trial | 0.2446 | 0.2451 |
| Gym aggregate smoothing at scale 400 | 0.2611 | 0.2642 |

The trial lowered log loss in all six later stages. Ranking error over all 18 stages changed from 13.43 to 13.44 percentile points. The approximate team display for Jewel Guards moved from 2100 to 2200. Neither figure establishes solo difficulty.

For the third row, we tested transferring the solve-rate distribution of 1,029 four-star Gym problems from 82 local contests. Each task with at least 50 participants and valid counts contributed one solve fraction. Given mean m and population variance v, use k = m(1 − m)/v − 1. This adds mk ≈ 1.223 successes and (1 − m)k ≈ 3.793 misses to each fit. These aggregate snapshots can include later practice, so we excluded them from the selected model. They cannot test member averaging. The Gym checks below use dated standings and individual rating histories instead.

## Codeforces Gym validation

For Gym, `--trial` fills missing ratings with the mean of known official ratings in the same contest, mode and roster size, falling back to the star base if none exist. It keeps the 400-point team curve and tests a gentler 800-point solo curve. Both use two extra solves and misses. These settings are experimental.

Run `--source gym --replay` with and without `--trial` to see `gymChecks`. This separate diagnostic tests starting estimates without the three-event history requirement. It uses only regular-round ratings published before the original contest, even for later virtual runs. It excludes anyone already in the official field from that contest's virtual check and keeps disjoint rosters in start order. Within each group of at least 30 parties, everyone contributes to the task estimate. Only rosters with at least one known member are scored. The target's own result is always omitted. The count-only comparison uses the smoothed solve fraction on the other entries. Reported losses weight each contest and roster-size group equally.

We used 130,630 rating changes from 11 regular rounds and 13 dated Gym contests selected from the local catalog. We explored settings on 10 contests and then checked three additional contests (105535, 105383 and 105297) without changing the settings. These are different events, not a prospective time split. Competitors can recur. Regular round coverage is incomplete.

| Separate three-contest check | Outcomes | Solve counts only | Member baseline | Trial |
| --- | ---: | ---: | ---: | ---: |
| Virtual teams | 3,912 | 0.3695 | 0.3072 | 0.2981 |
| Virtual solo entrants | 1,188 | 0.4515 | 0.3723 | 0.3421 |
| Official solo entrants in one group | 168 | 0.3907 | 0.3854 | 0.3175 |

Only 63 of the 326 scored virtual team entries in the separate check had ratings for all members. Across all 13 contests official solo performance was weaker than counts alone (0.4207 versus 0.4049 on 612 outcomes). No official team group qualified, so `newTeams` has no real official team estimate yet. Virtual results can include prior practice. Keep the models separate and test additional official fields before publishing ratings.

## Adaptive replay

Use `--adaptive` in place of `--trial` to run a third model. Baseline, trial and adaptive snapshots can coexist. For scratch databases created by earlier drafts with standings migrations numbered 0010 or 0011, use a fresh copy of the base database and reimport the standings. Those slots now belong to the problem journal and virtual runs. The standings tables start at 0012.

```sh
pnpm --filter @icpc-trainer/server standings --source cup --replay --adaptive --save-ratings
pnpm --filter @icpc-trainer/server standings --source gym --replay --adaptive --save-ratings
```

- **Cup teams** use the other teams' results to estimate expected solves from the first contest. The history threshold for reporting difficulty and validation stays in place. Starting with 0.25 units of information, add the sum of p(1 − p) over tasks. Multiply excess solves by (200 / ln 10) divided by this total and cap the update at ±200. Carry forward the total divided by one plus 0.02 times the total to allow for drift. The information score controls how quickly a rating moves. It is not a calibrated confidence interval.
- **Cup timing** adds a small adjustment to excess solves after forecasts are scored. Each timed solve earns 0.05 solve per standard deviation earlier than the task mean, capped at ±0.1. Require five timed solves and a minimum denominator of 20 minutes. Elapsed time includes other work, so the effect is intentionally limited.
- **Gym teams** start halfway between the average and highest member slot after filling missing ratings as in the trial. For 1800, 2000 and 2200 this gives 2100. Once a roster has history, its own rating takes over.
- **Gym solo forecasts** estimate how strongly historical skill predicts success on each problem. A two-parameter logistic fit holds out the target's strength and result and pulls the slope toward the trial's 800-point curve. The slope can flatten when strong and weak peers solve at similar rates. This changes the probability forecast. The displayed difficulty still uses the ordinary field fit. The adaptive model smooths solve counts by adding half a solve and half a miss. The pooled control stays fixed at two of each.

### Evidence and limits

We compared Cup update sizes, timing weights and drift using the first 12 eligible stages. On the last six stages, solve log loss moved from 0.2451 to 0.2431 and mean absolute rank error from 13.36 to 12.98 percentile points. Each measure improved in four of six stages. The same stages had appeared in previous experiments. Across 194 tasks with a display offset, 29 estimates went up and five went down. Jewel Guards stayed near 2200 on the approximate team scale.

We used the original 13 Gym contests to compare team weighting, smoothing and solo prediction methods. We then applied the selected settings to four additional Gym contests (106252, 106270, 106315 and 106396). Only pre-event regular ratings were eligible. We used the same entrants, missing-data rules and evaluation groups for both models. Each prediction still requires the other entrants' results on the task.

| Additional Gym contests | Outcomes | Trial log loss | Adaptive log loss |
| --- | ---: | ---: | ---: |
| Virtual teams | 2,902 | 0.2595 | 0.2400 |
| Virtual solo | 1,040 | 0.3093 | 0.2930 |
| Official solo | 1,451 | 0.3925 | 0.3876 |

There were just two official solo groups and no qualifying official team group in this check. The apparent gains are exploratory. Validate on more official fields before using any of these estimates in practice recommendations.
