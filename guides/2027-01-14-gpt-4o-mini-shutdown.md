# gpt-4o-mini shuts down on January 14. Test the switch before then.

On **January 14, 2027** OpenAI shuts down `gpt-4o`, `gpt-4o-mini`, `gpt-4.1` and `gpt-4.1-mini`,
including their dated snapshots. OpenAI's suggested replacement for all four is `gpt-6-luna`.
After that date, requests naming those models fail. ([OpenAI deprecations](https://developers.openai.com/api/docs/deprecations))

The code change is one string. Whether your feature still works afterwards is a different question,
and the only way to answer it is to run your own inputs through both models before the deadline.

## Who is affected

Anyone whose code, config or environment variables name one of these models:

| Model ID | Shutdown | OpenAI's replacement |
| --- | --- | --- |
| gpt-4o, gpt-4o-2024-08-06, gpt-4o-2024-11-20 | 2027-01-14 | gpt-6-luna |
| gpt-4o-mini, gpt-4o-mini-2024-07-18 | 2027-01-14 | gpt-6-luna |
| gpt-4.1, gpt-4.1-2025-04-14 | 2027-01-14 | gpt-6-luna |
| gpt-4.1-mini, gpt-4.1-mini-2025-04-14 | 2027-01-14 | gpt-6-luna |
| claude-opus-4-5-20251101 (Anthropic) | 2027-01-22 | claude-opus-5-5 |

Find every reference in a repository in a few seconds, with no install beyond Node 18:

```bash
npx github:CrunchyJohnHaven/model-sunset path/to/your/repo
```

It lists each retiring model with days left, the replacement, and every file and line, and it
separates real code from docs and tests. Add it to CI with `--fail-within 30`.

## What we found: a string swap fails every time

We ran three common workloads through `gpt-4o-mini` and `gpt-6-luna` on December 15, 2026. Every
output was graded by fixed rules, not by another model:

- **Memory extraction**, using the open-source [mem0](https://github.com/mem0ai/mem0) project's real
  prompt and request settings, checked for valid JSON and the right facts (24 conversations).
- **Support ticket routing**, checked for the exact queue label (24 tickets).
- **Text to SQL**, checked by running the generated SQL and comparing rows with a reference query on
  the same SQLite database (20 questions).

Each workload ran four ways: the old model, the new model with only the name changed, the new model
with the request fixed for a reasoning model, and the same with reasoning turned off.

| Request | Memory extraction | Ticket routing | Text to SQL |
| --- | --- | --- | --- |
| gpt-4o-mini, unchanged | 24/24 | 22/24 | 20/20 |
| gpt-6-luna, only the model name changed | 0/24, all HTTP 400 | 0/24, all HTTP 400 | 0/20, all HTTP 400 |
| gpt-6-luna, `max_completion_tokens`, no sampling params | 24/24 | **0/24**, empty answers | 20/20 |
| same, plus `reasoning_effort: "none"` | 23/24 | 23/24 | 20/20 |

The whole run cost $0.0095.

**1. Every swapped request failed.** All 68 calls returned HTTP 400: "Unsupported parameter:
'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." `gpt-6-luna` is a
reasoning model. The mem0 project's own code also drops `temperature` and `top_p` for the GPT-6 family;
we removed those in the fixed request and did not test them separately.

**2. Fixing the parameter is not enough.** With the default reasoning effort, the ticket router went
from 22 of 24 to 0 of 24. It allowed 10 output tokens, as many classifiers do, and the model spent all
of them on reasoning: 19 calls came back with an empty string and 5 with an error saying the output
limit was reached. Nothing here would show up in a unit test with a mocked model.

**3. `reasoning_effort: "none"` brought it back** to 23 of 24, at about the same cost. Routing got
slower: median 968 ms against 569 ms on `gpt-4o-mini`.

**4. Watch the small changes.** With reasoning off, one English conversation came back with its facts
written in French. The facts were right; the language was not. One case in 24 is within noise for a
single run, which is why you test on your own inputs instead of trusting an average.

**Cost.** `gpt-6-luna` lists at $0.10 input and $0.50 output per million tokens, below `gpt-4o-mini`'s
$0.15 and $0.60. On these workloads the fixed requests cost the same or less. Reasoning tokens bill as
output, so a higher reasoning effort can change that.

These are small sets, one run each: a demonstration of what to check, not a benchmark. Full results:
[results/2026-12-15/REPORT.md](../results/2026-12-15/REPORT.md).

## A checklist for the next four weeks

1. Run the scanner and list every place a retiring model is named, including env files and infra config.
2. Collect 30 to 100 real inputs per feature from logs, with what a correct output looks like.
3. Run them through the old and new model with your real request parameters.
4. Fix parameter errors first, then compare pass rates, latency and cost.
5. Set `reasoning_effort` deliberately, and raise `max_completion_tokens` wherever you set a small limit. Reasoning tokens count against it.
6. Ship behind a flag or a percentage rollout before January 14, not on it.

The scanner and the test runner are open source in this repository (`bin/model-migrate.mjs`, with the three
test suites in `suites/`). If you would rather hand this off, we run it on your own inputs and send back a
verified report.
