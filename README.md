# model-sunset

**gpt-4o, gpt-4o-mini, gpt-4.1 and gpt-4.1-mini shut down on January 14, 2027.** In our test, swapping in `gpt-6-luna` by name failed on every request, and fixing that one parameter still left a ticket classifier returning empty answers. Read [the guide](guides/2027-01-14-gpt-4o-mini-shutdown.md).

Finds LLM model IDs in a codebase that are retired or scheduled to shut down, with days left,
the provider's recommended replacement, and every file:line that references them.

It is the free first piece of a larger bet: **verified model migrations**. When a provider retires a
model, a team has to switch, and the hard part is not the one-line edit but knowing nothing regressed.
The runner for that is `bin/model-migrate.mjs`.

```bash
node bin/model-sunset.mjs path/to/repo                    # human-readable report
node bin/model-sunset.mjs path/to/repo --json             # machine-readable
node bin/model-sunset.mjs . --fail-within 30              # CI: exit 1 if a model in code shuts down within 30 days
```

Exit codes: 0 fine, 1 a model in code shuts down within `--fail-within` days, 2 a model in code is already retired.
References in docs, changelogs, tests, evals and recorded benchmark results are reported but never fail the run.

GitHub Action (from this folder):

```yaml
- uses: actions/checkout@v4
- uses: CrunchyJohnHaven/model-sunset@main
  with:
    fail-within: "30"
```

## Data

`data/retirements.json` is hand-built from the official deprecation pages of OpenAI and Anthropic,
retrieved 2026-12-14. Google, Mistral, AWS Bedrock and Azure are not covered yet. Dates can move;
each entry carries its source URL. Verify before acting.

## Known limits (v0.1)

- It cannot tell a model that is actually called from one listed in a pricing table or model registry.
- Model IDs assembled at runtime (env vars, string concatenation) are invisible to it.
- Short IDs such as `o1` and `o3` can match unrelated tokens; boundaries reduce but do not remove this.

## Tested against

On 2026-12-14, six popular open-source LLM repos (gpt-researcher, simonw/llm, dspy, browser-use, mem0, crewAI)
all still reference gpt-4o, gpt-4o-mini or gpt-4.1 outside tests and docs. OpenAI shuts those down on 2027-01-14.
Many of those references are registry entries, not defaults, so this shows exposure, not breakage.

Tests: `npm test` (node:test, zero dependencies).

## Want it checked for you?

Before January 14 we run your real prompts and request settings through the replacement model and send back,
within 48 hours, a pass/fail report per case, the latency and cost change, and the exact request changes
that make it pass. [Open an issue titled "Migration check"](https://github.com/CrunchyJohnHaven/model-sunset/issues/new?title=Migration%20check)
and say roughly how many prompts or features use a retiring model. You only pay if the report is delivered.
