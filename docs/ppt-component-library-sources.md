# PPT Component Library Sources

Notex PPT generation is HTML-first and must work in an offline military network. Do not add external CDNs, remote media components, or runtime dependencies to generated slide HTML.

The managed prompt files are:

- `backend/prompt/ppt_component_library.md`: abstract slide scene components and quality rules.
- `backend/prompt/ppt_element_library.md`: concrete public-sector and military PPT insert elements.

They are embedded by `backend/prompt.go` through `pptPresentationComponentLibraryPrompt()` and `pptPresentationElementLibraryPrompt()`, then injected into `backend/prompt/ppt.md` via `{{ppt_component_library}}` and `{{ppt_element_library}}`.

The local prompt-level component library borrows patterns from these open-source sources:

- shadcn/ui: MIT-licensed open code and registry model. We use the "copy into your project and own it" idea, not the React runtime.
- Slidev: MIT-licensed presentation system. We reuse its slide-specific layout vocabulary (`cover`, `fact`, `quote`, `section`, `image-left`, `image-right`, `two-cols`) and component ideas (`Arrow`, `AutoFitText`, `LightOrDark`) as HTML/CSS patterns.
- Franken UI: MIT-licensed HTML-first component library inspired by shadcn/ui. We use it as the reference for framework-light, semantic HTML component composition.

Implementation rule: translate these into local, self-contained HTML/CSS slide primitives such as `DeckFrame`, `HeroType`, `DossierSpread`, `MetricAxis`, `CommandMap`, `ComparisonLedger`, `TimelineRail`, `QuotePlate`, `ArrowConnector`, `AutoFitTextBox`, and `ThemeSwitchSurface`. Do not display source project names or license labels on generated slides.

Quality-management rule: keep source/licensing notes in this docs file, keep scene-level component selection and failure-pattern rules in `backend/prompt/ppt_component_library.md`, and keep concrete reusable public-sector/military insert elements in `backend/prompt/ppt_element_library.md`.
