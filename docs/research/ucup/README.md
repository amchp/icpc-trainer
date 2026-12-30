# Do stronger fields change problem ratings?

**Use prior team performance for team practice recommendations. Keep Wider as the catalog default.** On seven Universal Cup stages, knowing how a team performed previously helped predict its solves. Adjusting difficulty for the precise mix of teams added a small and inconsistent gain. This offline experiment makes no changes to the app.

## Five examples from the four-star QOJ catalog

| Problem | Archived Wider | Refreshed Wider | Repeat teams | Wider on repeats | Adjusted | Rounded |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Jewel Guards](https://qoj.ac/problem/17159) | 2100 | 2100 | 57/68 | 2000 | 2052 | 2100 |
| [Ball Dumping Golf](https://qoj.ac/problem/17717) | 2200 | 2200 | 51/71 | 2000 | 2179 | 2200 |
| [Count Triangular Sequences](https://qoj.ac/problem/15446) | 2200 | 2200 | 46/64 | 2000 | 2281 | 2300 |
| [Game of Pipes](https://qoj.ac/problem/15450) | 2600 | 2700 | 6/64 | 2400 | 2889 | 2900 |
| [Good Permutations](https://qoj.ac/problem/17156) | 2400 | 2500 | 13/68 | 2300 | 2658 | 2700 |

Archived Wider applies the existing estimator to the December 29, 2026 catalog sample. Refreshed Wider uses every listed row in the public standings, including potentially unrated or later runs. Both are descriptive. The last three columns use the same subset of repeat teams.

**Count Triangular Sequences** illustrates the selection effect. Just 8 of 21 teams in the lower two prior-performance bands solved it, compared with 38 of 43 in the upper two. Treating this field like a generic four-star field makes the task look easier. The first estimate relies on just one earlier calibration stage. Dropping one calibration problem at a time gives 2266–2297. For Jewel Guards that check spans 2047–2060, crossing the rounding boundary. These ranges measure sensitivity to individual calibration tasks only.

Across 80 evaluated problems, 32 estimates rose, 26 fell and 22 held after rounding against archived Wider. Only three moved at least 300 points. All six Game of Pipes solves were in the highest band. The small count warrants caution.

## What improved?

For each eligible team and task, omit that team from the peer counts and field composition, then predict its outcome using the other teams' results. This tests retrospective calibration. The other results would be unavailable before the contest. We average natural-log loss by task and then equally by stage. Lower is better.

| Method | Mean log loss |
| --- | ---: |
| Same smoothed solve rate for everyone | 0.3590 |
| Team band plus Wider recalculated on remaining repeat teams | 0.3833 |
| Team band plus difficulty assuming the historical mix of bands | 0.2705 |
| Team band plus difficulty using the actual remaining field | 0.2684 |

The actual-field estimate beat the pooled forecast in all seven stages (25.2% lower loss). Holding the team prediction method fixed, replacing the historical mix with the actual field helped in four stages and reduced average loss by only 0.8%. That substitution changed 29 rounded ratings. The archived Wider comparison with the same team bands scored 0.3076, but its counts may include the predicted teams. It is excluded from the held-out comparison.

There were 5,085 team-problem predictions. Teams recur, tasks share a clock and the seven stages come from one series. This sample cannot establish an absolute solo scale or generalize to Gym. No official Codeforces ratings are changed.

## Reproduce with Node 24 or later

Run from the repository root. The replay reads the two aggregate files and imports the current QOJ estimator. Its JSON includes every evaluated problem ID, band counts, training sensitivity and per-stage loss in the order given by `summary.models`.

```sh
node docs/research/ucup/replay.mjs
```

To audit the public inputs, optionally run `node docs/research/ucup/collect.mjs` and compare stdout with `fields.json`. The collector requests one public season file and eight HTML standings pages. The pages can change. It never requests credentials, looks up Trainer accounts or writes individual rows. The earlier catalog totals in `catalog.json` are fixed for comparison.

1. Match the [season four archive](https://assets.ucup.ac/data/seasons/4/rating.json) by contest URL, then join numeric stage scores to public standings by Cup team ID. Examples include [Poland](https://contest.ucup.ac/contest/2668/standings), [Warsaw](https://contest.ucup.ac/contest/3347/standings) and [Kyoto](https://contest.ucup.ac/contest/3575/standings). Participation in Trainer and Friends have no role.
2. Require an active row and at least three earlier numeric stage scores. Average the last five available finish percentiles, with ties at midrank. Split at 25, 50 and 75 percent. Ignore season totals, later performances and the current result when assigning bands.
3. Use 100-point solves within five hours. Exclude rows with out-of-window solves. Treat absent cells on included rows as unsolved and drop a task if any included cell is nonbinary, including 97 points. Shenyang starts the calibration. The other seven stages follow in date order. These public snapshots lack verified finality and exact per-run membership. A season team ID is a proxy for an unchanged roster.
4. Fit each band's strength R by matching expected and observed solves against earlier archived Wider tasks with probability `1 / (1 + 10^((D − R)/400))`. Pool adjacent bands when their strengths reverse. The absolute scale inherits errors in the anchors. Historical snapshots may include later revisions.
5. Solve for D such that the average probability across the field equals `(solves + 2) / (teams + 4)`. For the historical-mix comparison use band proportions across earlier team-task observations. Fit on all eligible rows for display and leave one out for evaluation. The same total solves and field produce the same D regardless of who solved the task.

## Before changing the catalog

Retain authorized final rows for every eligible entrant, including people without Trainer accounts. Keep scoped roster keys, verified membership, mode, size, timing, revision and binary outcomes. Separate solo, team and virtual histories. Unknown cells must remain unknown. Update each exact team once and never assign its result to individual members.

Run the candidate alongside Wider on fresh stages with frozen pre-start histories. Compare against the simpler historical-mix model using independent contest groups and check stability near rounding boundaries. Keep aggregate-only estimates when identity, finality or coverage is uncertain.
