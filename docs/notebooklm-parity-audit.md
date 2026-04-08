# NotebookLM Parity Audit

Date: 2026-03-30

Scope:
- Checked the Studio cards shown in the current UI.
- Excluded TTS/audio-style features such as `podcast`.
- Compared current behavior against NotebookLM help documentation for browser features.

Official references:
- https://support.google.com/notebooklm/answer/16206563?hl=en
- https://support.google.com/notebooklm/answer/16213268?hl=en
- https://support.google.com/notebooklm/answer/16212283?hl=en
- https://support.google.com/notebooklm/answer/16958963
- https://support.google.com/notebooklm/answer/16757456
- https://support.google.com/notebooklm/answer/16758265
- https://support.google.com/notebooklm/answer/16262519?hl=en

## Summary

NotebookLM browser Studio currently centers on:
- Notes
- Mind Maps
- Reports
- Data Tables
- Flashcards / Quizzes
- Slide Decks
- Infographics
- Audio / Video Overviews

In this repo, several cards are close enough to NotebookLM, but a few are clearly custom or misleading:
- `insight` is not a local NotebookLM-like feature right now. The UI opens an external site instead of using the app's own transform flow.
- `data_chart` is a custom Notex feature, not a NotebookLM Studio artifact.
- `outline` and `glossary` exist in NotebookLM as note quick-actions or study-guide sub-results, not as first-class Studio artifacts in the same way they are exposed here.
- `quiz`, `mindmap`, `data_table`, and `ppt` exist conceptually, but the current implementation is materially simpler than NotebookLM.

## Feature Matrix

| Card | NotebookLM status | Current Notex behavior | Parity | Recommendation |
| --- | --- | --- | --- | --- |
| `summary` | Adjacent. NotebookLM shows a generated source summary in chat, but not as a main Studio artifact in the same way. | Generates a markdown note from all sources. | Partial | Keep, but treat as custom summary rather than strict parity. |
| `faq` | Official report type. | Generates markdown FAQ note. | Medium | Acceptable, but still missing export and NotebookLM-style artifact controls. |
| `study_guide` | Official report type. | Generates markdown study guide note. | Medium | Acceptable, but missing export and richer study interactions. |
| `outline` | NotebookLM note quick action, not a primary Studio artifact from sources. | Generates a standalone note directly from sources. | Low | Mark as custom or move under note actions. |
| `timeline` | Official report type. | Generates markdown timeline note. | Medium | Acceptable, but missing artifact-level controls/export. |
| `glossary` | Appears in NotebookLM as part of note/study-guide workflows, not a primary Studio artifact. | Generates a standalone glossary note. | Low | Mark as custom or fold into study guide flow. |
| `quiz` | Official, but NotebookLM provides interactive flashcards/quizzes with difficulty, count, explain, hints, and progress. | Generates a static markdown quiz only. | Low | Rename to custom quiz or implement interactive study UI. |
| `mindmap` | Official interactive artifact. | Generates Mermaid and renders it visually. | Medium-low | Current output is visual only; missing branch expand/collapse, node-driven Q&A, and download flow. |
| `infograph` | Official artifact. | Generates an image plus optional style selection. | Medium | Closest visual parity, but still missing orientation/detail/language/export/share flow. |
| `ppt` | Official Slide Deck artifact. | Generates text outline, then background-renders slide images and shows them in a deck viewer. | Medium-low | Good start, but lacks revise flow, slideshow mode, PDF/PPTX export, and artifact controls. |
| `insight` | No matching first-class NotebookLM Studio artifact. | UI opens `https://insight.rpcx.io` instead of local transform flow. | None | Remove, relabel as external, or rebuild as a true in-app feature. |
| `data_table` | Official artifact. | Generates markdown tables inside a note. | Medium-low | Keep only if clearly labeled; missing structured table artifact, citations export, and Sheets export. |
| `data_chart` | Not a standard NotebookLM Studio artifact. | Generates ECharts JSON and renders charts in note view. | None | Keep only as explicit custom feature, not NotebookLM parity. |

## Concrete Code Findings

1. `insight` does not behave like other transforms.
   - In `backend/frontend/static/app.js`, `handleTransform()` special-cases `insight` and opens an external site instead of calling `/api/notebooks/:id/transform`.
   - There is local backend transform code for `insight`, but the current UI path does not use it.
   - The backend implementation also shells out to `./DeepInsight`, `/bin/cat`, and `/bin/rm`, so it is not ready as a normal Windows in-app feature in the current environment.

2. Interactive NotebookLM study behavior is mostly absent.
   - `quiz` is rendered as normal markdown, not as flashcards/quizzes with explain, hint, score, or progress memory.
   - `mindmap` is rendered from Mermaid, but there is no node selection workflow tied back into chat.

3. Export/share/revision flows are missing across several artifact types.
   - NotebookLM docs call out Docs/Sheets export for reports and data tables, PNG export for infographics, and PDF/PPTX plus revise flow for slide decks.
   - This repo currently stores generated notes locally and renders them in the same note view without those artifact-specific controls.

4. Some cards are custom features, not NotebookLM equivalents.
   - `data_chart` is custom.
   - `outline` and `glossary` are exposed more prominently here than in NotebookLM.

## Recommended Product Cleanup

If the goal is "closer to NotebookLM", the safest cleanup is:

1. Remove or relabel `insight`.
2. Mark `data_chart`, `outline`, and `glossary` as custom features.
3. Mark `quiz`, `mindmap`, `data_table`, and `ppt` as partial NotebookLM parity.
4. Keep `faq`, `study_guide`, `timeline`, and `infograph` as the strongest NotebookLM-like cards.

## Suggested Next Implementation Pass

If we want to close the biggest gaps in order:

1. Fix `insight` first: either remove it from the grid or make it a real in-app transform.
2. Upgrade `quiz` into an interactive viewer instead of plain markdown.
3. Upgrade `mindmap` from static Mermaid rendering into a selectable, explorable graph.
4. Add artifact-specific export actions for `data_table`, `infograph`, and `ppt`.
