# Agent workflow (poteto-mode)

This repository runs under `.agents/skills/poteto-mode/SKILL.md`.

## Rules

- Coordinator follows `.agents/skills/poteto-mode/SKILL.md` and its playbooks, delegating slice work and fresh-context reviews to Paseo workers.
- All delegated workers run on Paseo profile `SWE-2.1` (`devin/swe-2-1-medium`, `modeId: "bypass"`, `thinkingOptionId: "high"`, `features: { "auto_accept": true }`).
- Every worker kickoff opens with `Read /home/duongvm/projects/discord-crawler/.agents/skills/poteto-mode/worker.md before anything else.` followed by the goal, scope, and bar.
- Parallel implementation workers run in isolated Git worktrees on disjoint file scopes.
- Every slice gets a fresh-context review before merge into `main`. Reviewers are read-only and never share author context.
- Fixes and follow-ups go to fresh agents by default unless preserving uncommitted checkout state is needed.
- Security invariant: Discord `Authorization` and `X-*` headers stay in memory only and never appear on disk, in logs, in stdout/stderr, or in error messages.
- Language: All worker kickoffs, progress reports, reviews, and handbacks are written in Vietnamese (keep technical/academic terms in English).
