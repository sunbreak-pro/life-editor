---
name: code-review
description: Structured code review checklist and output format. Use when reviewing code changes, PRs, diffs, or when the user asks for feedback on code quality. Triggers include "review", "PR review", 「PR のレビュー」, "diff", "code quality", "security check", and any request to evaluate code for correctness, security, performance, or maintainability.
---

# Code Review

Read the full diff, understand the purpose (commit message / PR description), then report findings in the format below.

## Scope

- **Correctness**: logic errors, edge cases, wrong assumptions about data shape, missing error handling at system boundaries
- **Security** (quick pass only): injection, exposed secrets, unvalidated input reaching a sink, missing auth checks. When the diff touches auth / authz, secrets, DB or IPC boundaries, read `references/security.md` and follow its steps and finding format for the deep audit.
- **Performance**: N+1, unnecessary re-renders, missing memoization on expensive work, unbounded fetching
- **Maintainability**: unclear naming, dead code, functions doing too much, duplicated logic, `any` / type assertions hiding real type issues
- **Comments** (lines the diff adds or changes only): check them against the Comments line in the global `CLAUDE.md` Code Conventions. Flag a comment that restates the code, a bare issue number with no reason, a plan step number, or a language other than the one the file already uses. Old comments outside the diff are not findings.

## Output

Categorize each finding:

- **Blocking** — must fix before merge (bugs, security, data loss)
- **Important** — should fix (performance, maintainability, missing edge cases)
- **Suggestion** — nice to have

```
### [Blocking|Important|Suggestion] <brief title>

**File**: `path/to/file.ts:42`
**Issue**: Description of the problem
**Fix**: Suggested resolution
```

End with the count per category, the overall assessment (approve / request changes / needs discussion), and key risks if any Blocking finding exists.
