# Feature adoption in PostHog

Use this dashboard to see how many consenting accounts take meaningful actions, where setup stalls and who returns. A person with five judge profiles counts once. A submission imported from a judge says nothing about when the person used Trainer.

## Enable and verify

1. Deploy the API with migration `0021_analytics_preferences` before the web client. Railway's API pre-deploy step applies the migration. It adds an optional account preference and leaves existing training data untouched.
2. Set `POSTHOG_API_KEY` to the **project ingestion token** on the API only. Set `POSTHOG_HOST` to the matching ingestion host (default `https://us.i.posthog.com`). Delivery requires `RAILWAY_ENVIRONMENT_NAME=production`, falling back to `NODE_ENV=production` outside Railway. Remove the token and restart to disable delivery. Leave it unset in local development and CI.
3. Confirm the project from the [previous dashboard](https://us.posthog.com/project/488472/dashboard/1769260). For a controlled test, use a separate test project and a synthetic account. In **Judges → Optional usage analytics**, choose **On**. Open Problems, choose participated contests, mark a problem in progress, then change the displayed week in Weekly recap.
4. In PostHog's event activity, look for `trainer_opened`, `feature_viewed`, `problem_status_changed` with `feature=upsolving`, and `week_changed` with `feature=recap`. Check the same random distinct ID throughout. Turn analytics off and repeat. No further events should appear. Never use production credentials or training data for a local test.

## Build the Trainer adoption dashboard

In [Product analytics](https://us.posthog.com/project/488472/insights) create the following insights and save each to a new **Trainer adoption** dashboard. Filter every series and funnel step to event properties `schema_version = 2` and `environment = production`. Start at rollout, exclude staff and test traffic, and use one project timezone. Legacy data uses different event names and identities.

Define **Core use** in [Actions](https://posthog.com/docs/data/actions) by combining the core events below with OR. Alternatively combine those events inline in the insight. Filter to event property `class = core`. Use [Trends](https://posthog.com/docs/product-analytics/trends/overview) with **Unique users** for people. Total events divided by unique users measures frequency. Use [sequential funnels](https://posthog.com/docs/product-analytics/funnels) with unique users, allowing intermediate steps.

| Insight | Configuration | Decision |
| --- | --- | --- |
| 1. Weekly adoption | Core use by week, with and without a `feature` breakdown. Divide each feature's unique count by the overall weekly unique count. | Compare breadth of use. People can use several features, so shares can exceed 100% in total. |
| 2. Activation | First `trainer_opened` with `account_stage=new` → Core use within 7 days. Compare a separate path through judge setup. | See whether new accounts can start without a judge. Exclude incomplete windows. |
| 3. Practice | `feature_viewed` → `problem_launched` OR `problem_status_changed` within 1 day. Apply `feature=practice` on both steps. | Distinguish browsing from choosing work. Launch is intent, not proof of solving. |
| 4. Upsolving | Repeat the practice funnel for `feature=upsolving`. Split the final step by status or launch. | See whether the participated filter leads to active work. Quick links, redirects and direct visits share one destination. |
| 5. Contests | Weekly unique `contest_selected`. Separately, `feature_viewed` → `comparison_changed` OR `problem_launched` within 1 day, both filtered to `contest_review`. | Separate discovery from engagement with a loaded review. This measures people across contests. |
| 6. Weekly recap | `feature_viewed` with `feature=recap` → `week_changed` OR `team_changed` within 1 day. | Measure deliberate exploration separately from initial loads and scrolling. |
| 7. Guides | `guide_started` → `guide_completed` within 28 days. Hold `guide` constant across steps. Compare all completions and unique `animation_started` users. | Start is automatic on first saved progress. Count completions without a tracked start separately. |
| 8. Judge setup | `judge_setup_opened` → `judge_connected` → `judge_sync_succeeded` within 7 days, holding `provider` constant for Codeforces and QOJ. Compare `judge_sync_empty` and `judge_sync_failed`. For LeetCode use `leetcode_confirmed` or `leetcode_imported` after setup. | Separate validation from a sync that processed profiles. Replacing credentials does not count as a new connection. |
| 9. MCP | Weekly unique `mcp_tool_used`. Separately, `mcp_url_copied` → `mcp_tool_used` within 7 days. | See actual use, including clients configured elsewhere. Count successful first pages of authenticated judge_attempts, including empty results. Exclude list, discovery, failures and continuation pages. |
| 10. Return visits | [Retention](https://posthog.com/docs/product-analytics/retention) with Core use for both start and return. Choose first ever occurrence, weekly intervals and returns in the specified week. Repeat with a feature filter on both sides. | Compare week 1 and week 4 for mature cohorts. First observed use is bounded by rollout and consent. |

## Event contract

The [allowlist and classification](packages/api/src/analytics.ts) are authoritative. Each observation has one event name, a fixed feature and class, version and environment. Additional properties are limited to a provider, public guide ID, manual status or account stage. The Node SDK adds library and delivery metadata. There is no extra catch-all click event.

| Class | Events |
| --- | --- |
| Core | `problem_launched`, `problem_status_changed`, `private_problem_completed`, `journal_saved`, `revisit_recorded`, `weak_topic_practice_opened`, `contest_selected`, `comparison_changed`, `week_changed`, `team_changed`, `guide_completed`, `animation_started`, `friends_changed`, `leaderboard_scope_changed`, `mcp_tool_used` |
| Reach | `trainer_opened`, `feature_viewed`, `guide_started` |
| Setup | `judge_setup_opened`, `judge_connected`, `judge_sync_succeeded`, `judge_sync_empty`, `judge_sync_failed`, `profiles_changed`, `leetcode_confirmed`, `leetcode_imported`, `mcp_url_copied` |
| Maintenance | `contest_refetched`, `friend_sync_requested`, `judge_disconnected` |

The first consented app entry within 24 hours of account creation is tagged new. Other entries are returning. Opening a tab is not a sign-in. Status changes count saved transitions to in_progress or review_later. Clearing a status, refreshing a query, undoing a revisit, and replaying a sync subscription do not count. Guides may be completed again after an explicit reset.

## Privacy and limits

- Collection is off by default. The server checks current consent for web, job and MCP events. Turning it off clears the random identifier. Enabling it again creates a new one. Already delivered events remain subject to project retention. Never merge these identities with old Clerk IDs or backfill history.
- No browser SDK, replay, automatic pageviews, exception forwarding, request headers, raw searches, URLs, credentials, profile data, code, journal contents, submissions or MCP payloads go to PostHog. Scheduled catalog jobs are excluded. Inspect service health separately.
- Delivery is best effort. The server bounds concurrent deliveries, skips network retries and limits client operations to 120 per account per minute. In-process replay protection covers operation IDs within that window. Restarts, separate replicas and reused MCP request IDs can affect counts.
- Opt-in bias, missing historical starts, blocked requests and re-enabling analytics affect reach and retention. Do not interpret these as counts of every registered account.
