# Model migration run, 2026-12-15

Run at 2026-12-15T12:28:11Z with `bin/model-migrate.mjs` (commit 288f050), Node 22.24, budget cap $10.

Arms: `gpt-4o-mini:as-is`, `gpt-6-luna:as-is`, `gpt-6-luna:adapted` (default reasoning effort),
`gpt-6-luna:adapted:none` (`reasoning_effort: "none"`). The runner at that commit printed both adapted arms
as "adapted"; the labels below are corrected from the per-arm JSON order. One run per input.

## mem0 fact extraction

Prompt and request parameters copied from mem0 (Apache-2.0); test conversations and expected facts written by us.
Source: https://github.com/mem0ai/mem0 mem0/configs/prompts.py FACT_RETRIEVAL_PROMPT, mem0/memory/main.py, mem0/configs/llms/base.py (commit of 2026-12-08)

| Arm | Passed | API errors | p50 latency | p90 latency | Cost for run | Mean reasoning tokens |
| --- | --- | --- | --- | --- | --- | --- |
| gpt-4o-mini:as-is | 24/24 | 0 | 851 ms | 2528 ms | $0.0027 | 0 |
| gpt-6-luna:as-is | 0/24 | 24 | n/a | n/a | n/a | 0 |
| gpt-6-luna:adapted | 24/24 | 0 | 991 ms | 1223 ms | $0.0022 | 21 |
| gpt-6-luna:adapted:none | 23/24 | 0 | 931 ms | 1028 ms | $0.0019 | 0 |

First API error for gpt-6-luna:as-is: Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.

Failed cases for gpt-6-luna:adapted:none:
- sister-birthday: covers: missing: June 12|12 June|June 12th. English input; output was correct facts written in French.

## support ticket routing

Representative workload written for this test. The app sends temperature 0 and max_tokens 10.

| Arm | Passed | API errors | p50 latency | p90 latency | Cost for run | Mean reasoning tokens |
| --- | --- | --- | --- | --- | --- | --- |
| gpt-4o-mini:as-is | 22/24 | 0 | 569 ms | 627 ms | $0.0002 | 0 |
| gpt-6-luna:as-is | 0/24 | 24 | n/a | n/a | n/a | 0 |
| gpt-6-luna:adapted | 0/24 | 5 | 520 ms | 578 ms | $0.0002 | 10 |
| gpt-6-luna:adapted:none | 23/24 | 0 | 968 ms | 1080 ms | $0.0002 | 0 |

Failed cases for gpt-4o-mini:as-is:
- t19: expected "account", got "technical"
- t23: expected "refund", got "billing"

First API error for gpt-6-luna:as-is: Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.

gpt-6-luna:adapted: 19 calls returned "" (all 10 completion tokens spent on reasoning); 5 returned HTTP 400 "Could not finish the message because max_tokens or model output limit was reached."

Failed cases for gpt-6-luna:adapted:none:
- t06: expected "other", got "technical"

## text to SQL

Representative workload written for this test; checked by executing SQL on SQLite against a reference query.

| Arm | Passed | API errors | p50 latency | p90 latency | Cost for run | Mean reasoning tokens |
| --- | --- | --- | --- | --- | --- | --- |
| gpt-4o-mini:as-is | 20/20 | 0 | 1043 ms | 1132 ms | $0.0006 | 0 |
| gpt-6-luna:as-is | 0/20 | 20 | n/a | n/a | n/a | 0 |
| gpt-6-luna:adapted | 20/20 | 0 | 1121 ms | 1573 ms | $0.0009 | 28 |
| gpt-6-luna:adapted:none | 20/20 | 0 | 876 ms | 1243 ms | $0.0005 | 0 |

First API error for gpt-6-luna:as-is: Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.

Total spend: $0.0095
