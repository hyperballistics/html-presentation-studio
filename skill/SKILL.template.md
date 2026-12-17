---
name: html-presentation-studio
description: Create, edit, review, or export portable HTML presentation workspaces when a task needs local HTML slides, a structured slide-model source, agent-safe writeback, chapter-based production and review in Studio, deterministic HTML/PDF delivery, or implementation of a contracted training slide group in Studio. Do not use for ordinary websites, apps, PPTX authoring, or documents that do not need this workspace contract.
metadata:
  short-description: Build portable HTML presentation workspaces
---

# HTML Presentation Studio

For an existing workspace, start with its `AGENTS.md`. Use the references it points to. Installed references can supplement methods when compatible, not replace project rules, approval boundaries, or the version agreed in a ticket. If the workspace has no SOP route, do not silently enable chapter collaboration; confirm the scope and rules with the user first.

Project facts and approvals come only from the current assignment and its authorized workspace sources. Examples and bundled assets illustrate methods; do not use them as production content, evidence, or permission. Do not load SOP replay inputs or answer keys for production work.

## Elite copy preflight

For Chinese presentations addressed to executives, decision-makers, or clients, start from the audience’s decision, make one supported claim per slide, and keep figures, sources, and qualifiers intact. Prefer direct, concrete phrasing. These are copy defaults, not permission to rewrite approved content or bypass review.

## Routing

- **Create a new workspace:** read `references/new-workspace.md`, then copy the bundled template into a task-owned directory. Do not edit the skill's source copy.
- **Coordinate chapter-based production, gated review, or rework in Studio:** follow the workspace's SOP route. Start from the assigned batch task packet and read only its role, stage, and material standard ([packaged SOP index](references/sop/README.md)). Confirm the actual Markdown before formal production and the actual Studio pages afterward. An explicitly authorized preview task may write source before draft confirmation; it does not grant approval. Use direct single-page save for independently valid revisions within an approved contract and task. Use one visible batch for registration, reordering, or changes that must take effect together. If the required operation is unsupported, report before registration or writing. Do not load this route for routine layout, playback, export, or single-object tasks.
- **Produce or refine training slides in Studio:** read `references/training-slide-production.md` for page-group production, targeted revisions, or a layout-only pass. Use the confirmed course contract for teaching content and the workspace model for editable slides. Respect the requested scope and review surface; do not redesign the course storyline.
- **Design a discussion or learner exercise:** before drafting, use `references/sop/discussion-design.md` to select and source a facilitation pattern. Test the actual learner and instructor moves and the reveal before reporting pass.
- **Elite presentation copy:** before drafting or reviewing executive-, decision-maker-, or client-facing Chinese copy, or when the ticket selects Elite, read the workspace's bundled guide (installed equivalent: `references/elite-business-style.md`). Skip a second copy of the same version. No separate `$elite-business-style` invocation is required. Skip the full guide for layout-only work, playback, export, and technical maintenance.
- **Produce or review a business plan, product proposal, or partnership deck:** follow the workspace route or read [business deck production](references/business-deck-production.md) for argument design, visuals, and playback checks. Skip for copy-only, technical, and routine export tasks.
- **Polish or review existing Chinese slide copy or speaker notes:** follow the workspace route, or use the [bundled Humanizer-zh guide](references/humanizer-zh/README.md) if the workspace has no equivalent. Keep facts, qualifiers, and author voice intact. Review-only requests are read-only.
- **Agent-mediated single-object edits:** this route takes precedence over the chapter and copy routes. Read the target workspace's `agents/protocol.md` and the specified request receipt. Return only the scoped proposal. Do not run `--apply`; only the user may adopt it. Chapter ticket authorization does not apply to this route.
- **Cross-page handoff or narrative drift:** use the target workspace’s context check when supported. Read generated page facts only if needed; use `STORYLINE.md` for author intent and the target page for written-back content. Do not mark someone else’s narrative as reviewed.
- **Browser or layout verification:** read `references/verification.md` only when UI, layout, interaction, or export output must be checked visually.
- **Operational details and troubleshooting:** read `references/operations.md` only when the target workspace's own documentation does not answer the command or lifecycle question.

## Invariants

- The target workspace owns its data. The skill template is only a starting point.
- `slide-model` is the sole content maintenance source; display HTML is a projection.
- Keep the workbench local and single-instance. Do not expose it to a network.
- Prefer the smallest useful file set and report exactly what was verified.

## Asset

The reusable template is stored under `assets/html-presentation-studio-template`. Never modify it as user content; copy it to a task-owned directory first.

For packaging, installation, invocation policy, and progressive-disclosure rules, read `SHARING.md` only when maintaining or sharing the skill itself.
