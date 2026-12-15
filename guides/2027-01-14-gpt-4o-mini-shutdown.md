# gpt-4o-mini shuts down on January 14. Test the switch before then.

DRAFT, not published. Sections marked RESULTS PENDING fill in from the test run.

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

## Why a string swap is not the whole job

`gpt-6-luna` is a reasoning model. `gpt-4o-mini` is not. That difference changes three things
your code may depend on:

1. **Request parameters.** Reasoning models on Chat Completions take `max_completion_tokens`
   rather than `max_tokens`, and the GPT-6 family rejects client-set sampling parameters such as
   `temperature` and `top_p`, according to the mem0 project's own compatibility code.
   An app that sends `temperature=0` may get an error instead of an answer. RESULTS PENDING: confirm
   with a real call.
2. **Hidden output tokens.** Reasoning tokens count against the output limit and the bill. A
   classifier that allows 10 output tokens can get an empty answer if the model spends them
   thinking. RESULTS PENDING.
3. **Speed and cost per call.** `gpt-6-luna` lists at $0.10 input and $0.50 output per million
   tokens, below `gpt-4o-mini`'s $0.15 and $0.60. But at the default reasoning effort (medium)
   each call can produce many more output tokens. Whether a call ends up cheaper depends on your
   workload. RESULTS PENDING.

## What we tested

We ran three common workloads through `gpt-4o-mini` and `gpt-6-luna`, once with only the model
name changed ("as-is") and once with the request adjusted for a reasoning model ("adapted"). Every
output was graded by deterministic checks, not by another model:

- **Memory extraction**, using the open-source mem0 project's real prompt and request settings,
  checked for valid JSON and the right facts (24 conversations).
- **Support ticket routing**, checked for the exact queue label (24 tickets).
- **Text to SQL**, checked by running the generated SQL and comparing rows with a reference
  query on the same SQLite database (20 questions).

RESULTS PENDING: table of pass rate, API errors, p50 and p90 latency, cost per 1,000 calls, for each arm.

## A checklist for the next four weeks

1. Run the scanner and list every place a retiring model is named, including env files and infra config.
2. Collect 30 to 100 real inputs per feature from logs, with what a correct output looks like.
3. Run them through the old and new model with your real request parameters.
4. Fix parameter errors first, then compare pass rates, latency and cost.
5. Set `reasoning_effort` deliberately. The default is not the cheapest or the fastest.
6. Ship behind a flag or a percentage rollout before January 14, not on it.

The runner we used is open source in the same repository (`bin/model-migrate.mjs`). If you would rather
hand this off, we run it for you on your own inputs and send back a verified report.
