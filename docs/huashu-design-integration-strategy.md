# huashu-design 통합 전략

분석 대상: `C:\Users\USER\Desktop\notex\.tmp\huashu-design`

클론 기준 커밋: `a75835d docs: HTML-first 幻灯片架构 + grammar 模板 + moxt 实战经验`

## 결론

`huashu-design`은 Go 애플리케이션이나 SDK가 아니라, 에이전트가 고품질 디자인 산출물을 만들도록 강제하는 스킬 문서, starter HTML/JS 컴포넌트, Playwright 기반 변환 스크립트 묶음이다. Notex에 그대로 흡수할 핵심은 특정 언어 코드가 아니라 다음 5가지 운영 원칙이다.

1. HTML을 슬라이드/디자인 산출물의 원본으로 둔다.
2. PPTX/PDF/이미지는 HTML에서 파생한다.
3. 브랜드/제품/기존 디자인 맥락을 먼저 수집하고, 없으면 디자인 방향을 고른 뒤 시작한다.
4. PPTX를 편집 가능하게 만들려면 처음부터 제약 HTML로 작성한다.
5. Playwright로 렌더링, 콘솔 오류, 스크린샷을 검증한 뒤 제공한다.

현재 Notex는 `ppt` 변환에서 LLM이 마크다운 개요를 만들고, 프론트엔드가 그 개요를 파싱해 마스터 덱 형태로 렌더링한다. 일부 슬라이드는 Gemini 이미지 생성으로 PNG가 만들어지고, export는 `deck.md`, `metadata.json`, `slides/*.png` ZIP이다. 따라서 Notex의 다음 단계는 "이미지 슬라이드 생성기"가 아니라 "HTML deck 생성기 + export worker"가 되어야 한다.

## 라이선스 제약

`huashu-design`의 라이선스는 Personal Use Only다. 학습, 개인 연구, 개인 창작은 허용되지만 회사, 팀, 제품, 유료 납품, 상업 서비스에 통합하려면 사전 서면 허가가 필요하다.

따라서 실무 선택지는 둘 중 하나다.

- 개인 로컬 용도: 코드를 참고하거나 일부를 가져와 실험할 수 있다.
- 배포/제품/팀 도구 용도: 원본 코드, 프롬프트, 자산을 그대로 복사하지 말고 허가를 받거나, 아이디어만 참고해 자체 구현한다.

## huashu-design의 핵심 구조

중요 파일:

- `SKILL.md`: 전체 운영 규칙. 디자인 컨텍스트 수집, anti AI-slop, PPT/HTML 우선 전략, 검증 절차가 들어 있다.
- `references/slide-decks.md`: 슬라이드 생성 핵심. HTML first, 2페이지 showcase, PDF/PPTX 분기 규칙.
- `references/editable-pptx.md`: 편집 가능 PPTX를 위한 HTML 제약 4가지.
- `references/design-styles.md`: 20개 디자인 철학 라이브러리.
- `references/scene-templates.md`: PPT, 인포그래픽, 커버, PDF 등 산출물별 템플릿.
- `references/design-context.md`: 기존 디자인 시스템과 브랜드 자산을 먼저 읽는 규칙.
- `references/content-guidelines.md`: 흔한 AI 디자인 패턴을 피하는 규칙.
- `assets/deck_index.html`: 여러 HTML 슬라이드를 iframe으로 묶는 deck shell.
- `assets/deck_stage.js`: 단일 HTML deck용 web component.
- `scripts/export_deck_pdf.mjs`: 각 HTML 슬라이드를 Playwright PDF로 렌더링하고 `pdf-lib`으로 병합.
- `scripts/export_deck_pptx.mjs`, `scripts/html2pptx.js`: DOM computed style을 읽어 `pptxgenjs` 객체로 변환.
- `scripts/verify.py`: Playwright 스크린샷 및 콘솔 오류 검증.

의존성:

- PDF export: Node.js, `playwright`, `pdf-lib`
- editable PPTX export: Node.js, `playwright`, `pptxgenjs`, `sharp`
- video export: Node.js, Playwright, `ffmpeg`
- 검증: Python Playwright 또는 Node Playwright

## Notex의 현재 PPT 흐름

현재 관련 파일:

- `backend/prompt.go`: `pptPrompt`와 템플릿 프리셋.
- `backend/agent.go`: `GenerateTransformation`, `ParsePPTSlides`.
- `backend/server.go`: `buildPPTDeckMetadata`, `generatePPTSlideImages`, `servePPTNoteExport`.
- `backend/frontend/static/app.js`: PPT 개요 파싱, 마스터 덱 렌더링, 이미지/개요 혼합 표시.
- `backend/frontend/static/app-core.js`: 프론트엔드 PPT 템플릿 옵션.
- `backend/frontend/static/style.css`: PPT stage와 master deck CSS.

현재 강점:

- Go 서버, 저장소, 인증, 노트 메타데이터, 비동기 상태 관리가 이미 있다.
- PPT 변환 타입과 프론트 미리보기가 이미 있다.
- 소스 기반 RAG와 Gemini 이미지 생성이 연결되어 있다.

현재 한계:

- HTML deck 파일이 원본으로 저장되지 않는다.
- PDF/PPTX export가 없다.
- 슬라이드 이미지가 최종 산출물처럼 동작해서 텍스트 편집성이 사라진다.
- PPTX가 필요할 때 지켜야 하는 HTML 제약을 생성 시작 전에 선택하지 않는다.
- 서버 측 Playwright 검증 단계가 없다.

## 권장 아키텍처

Go 포팅보다 Node sidecar worker를 붙이는 방식을 권장한다.

이유:

- `html2pptx.js`는 Playwright의 computed style과 `pptxgenjs`에 강하게 의존한다.
- Go에서 Chromium 렌더링, CSS computed style 추출, OOXML PPTX 생성을 재구현하면 구현량과 유지보수 비용이 크다.
- Notex의 핵심 백엔드는 인증, 저장, 노트, 작업 orchestration이다. 렌더링/export만 별도 worker로 분리하는 것이 경계가 선명하다.

구조:

```text
Notex Go server
  - 노트/소스/인증/작업 상태
  - LLM으로 deck spec 생성
  - design worker 호출
  - 산출물 URL, export 상태 저장

Design worker, Node.js
  - deck spec -> slides/*.html, index.html 렌더
  - Playwright screenshot 검증
  - HTML -> PDF
  - HTML -> editable PPTX
  - 선택적으로 MP4/GIF export

Storage
  - data/design-jobs/<job-id>/index.html
  - data/design-jobs/<job-id>/slides/01-cover.html
  - data/design-jobs/<job-id>/exports/deck.pdf
  - data/design-jobs/<job-id>/exports/deck.pptx
  - data/design-jobs/<job-id>/screenshots/*.png
```

## 단계별 도입안

### Phase 0. 법적/운영 기준 확정

- 개인 로컬 실험인지, 배포 가능한 제품 기능인지 먼저 결정한다.
- 배포 가능한 기능이면 원본 코드 복사 대신 자체 구현하거나 허가를 받는다.
- `.tmp/huashu-design`은 분석용 clone이므로 커밋하지 않는다.

### Phase 1. prompt와 UX에 HTML-first 개념만 반영

비용이 가장 낮은 첫 단계다.

작업:

- `backend/prompt.go`의 PPT prompt에 HTML-first 결과 전략을 반영한다.
- "PPTX 편집 가능"과 "시각 보존 PDF/HTML"을 생성 전에 선택하도록 UI를 바꾼다.
- `ppt` note metadata에 `deck_source: "outline"` 또는 `deck_source: "html"` 같은 필드를 추가할 준비를 한다.
- 현재 이미지 생성은 "고급 PNG 미리보기"로 낮추고, 원본 산출물은 outline 또는 HTML deck으로 둔다.

이 단계에서는 외부 Node worker 없이도 현재 품질을 조금 올릴 수 있다.

### Phase 2. deck spec JSON 도입

LLM이 자유 마크다운을 내는 대신 검증 가능한 JSON을 만들게 한다.

예시:

```json
{
  "title": "전략 브리핑",
  "format": "visual_html",
  "theme": {
    "style_id": "fathom",
    "surface": "#F8F6F0",
    "ink": "#18202A",
    "primary": "#2F6FED"
  },
  "slides": [
    {
      "id": "01-cover",
      "role": "cover",
      "title": "핵심 결론",
      "subtitle": "짧은 보조 문장",
      "facts": [],
      "layout": "cover"
    }
  ]
}
```

Go에서 이 JSON을 validate하고, 프론트엔드 렌더링과 HTML worker 입력을 같은 구조로 공유한다. 이러면 현재 `ParsePPTSlides`의 fragile한 마크다운 파싱을 점진적으로 줄일 수 있다.

### Phase 3. HTML deck 생성

처음부터 AI가 전체 HTML을 마음대로 쓰게 하지 말고, deterministic renderer를 먼저 둔다.

권장 방식:

- Go 또는 Node worker가 deck spec을 받아 템플릿으로 `slides/*.html`을 생성한다.
- 각 slide는 독립 HTML이다.
- `assets/deck_index.html`과 같은 구조의 `index.html`을 만든다.
- 프론트엔드 미리보기는 저장된 `index.html`을 sandboxed iframe으로 보여준다.

editable PPTX 모드일 때는 처음부터 아래 규칙을 강제한다.

- body는 `960pt x 540pt` 또는 동등한 `1280px x 720px`
- 텍스트는 `p`, `h1`-`h6`, `li`에만 둔다.
- 텍스트 태그에는 background/border/shadow를 넣지 않는다.
- 이미지는 CSS background가 아니라 `img` 태그로 둔다.
- gradient, web component, 복잡한 SVG를 쓰지 않는다.

visual HTML/PDF 모드일 때는 CSS 자유도를 높이고 editable PPTX를 약속하지 않는다.

### Phase 4. Node export worker

별도 패키지로 둔다.

```text
design-worker/
  package.json
  src/server.ts 또는 src/cli.ts
  src/renderDeck.ts
  src/exportPdf.ts
  src/exportPptx.ts
  src/verify.ts
  Dockerfile
```

API 예시:

```http
POST /v1/decks/render
POST /v1/decks/export
POST /v1/decks/verify
GET /v1/jobs/:id
```

Go 설정:

```text
DESIGN_WORKER_ENABLED=true
DESIGN_WORKER_URL=http://127.0.0.1:8787
DESIGN_WORKER_TIMEOUT_SECONDS=600
DESIGN_OUTPUT_DIR=./data/design-jobs
```

Docker로 분리할 경우:

- Node 22 기반 이미지
- `npm install playwright pdf-lib pptxgenjs sharp`
- `npx playwright install --with-deps chromium`
- MP4까지 할 경우 `ffmpeg` 포함
- `data/uploads`와 `data/design-jobs`를 volume mount

### Phase 5. export UX 개선

현재 ZIP export를 확장한다.

- HTML export: `index.html`, `slides/*.html`, `assets/*`
- PDF export: `exports/deck.pdf`
- PPTX export: `exports/deck.pptx`, 단 editable 모드에서만 기본 활성화
- 기존 PNG ZIP: legacy 또는 "이미지 묶음 다운로드"로 유지

프론트엔드에는 "HTML", "PDF", "PPTX", "PNG ZIP" 버튼을 분리하는 것이 좋다.

## 통합 옵션 비교

| 옵션 | 설명 | 장점 | 단점 | 추천도 |
|---|---|---|---|---|
| 프롬프트만 반영 | huashu의 규칙을 Notex prompt와 UI에 반영 | 빠름, Go-only 유지 | export 품질 개선은 제한적 | 단기 추천 |
| Go로 전부 포팅 | HTML/PDF/PPTX 변환까지 Go로 구현 | 단일 바이너리 | CSS/PPTX 변환 구현량 큼 | 비추천 |
| Node CLI worker | Go가 `node` CLI를 실행 | 구현 단순, 현재 구조에 붙이기 쉬움 | 배포 환경에 Node 필요 | 중기 추천 |
| Docker microservice | Node worker를 별도 컨테이너로 호스팅 | 격리, 확장, 의존성 안정 | 운영 복잡도 증가 | 장기 추천 |
| 외부 SaaS 호스팅 | worker를 별도 서버로 운영 | Go 앱 가벼움 | 인증, 파일 전달, 비용, 보안 고려 필요 | 팀/상용이면 검토 |

## 보안 기준

HTML 렌더링 worker는 LLM 생성물을 브라우저에서 실행한다. 반드시 격리가 필요하다.

- worker가 임의 파일 경로를 읽지 못하게 job 디렉터리 내부 path만 허용한다.
- Playwright context에 timeout을 둔다.
- 가능하면 외부 네트워크를 차단하거나 allowlist를 둔다.
- 프론트엔드 미리보기는 `iframe sandbox`로 제공한다.
- 생성 HTML에 API key나 사용자 토큰을 주입하지 않는다.
- export worker 요청은 내부 네트워크나 shared secret으로 보호한다.
- 업로드 자산과 생성 산출물의 path traversal을 테스트한다.

## Notex 코드 변경 후보

1. `backend/types.go`
   - `TransformationRequest`에 `ExportFormat`, `DesignMode`, `Template` 추가 검토.
   - 또는 기존 `Style`에 format/template을 넣는 현재 방식을 유지하되 metadata schema를 문서화.

2. `backend/prompt.go`
   - `pptPrompt`를 deck spec JSON 출력으로 전환하거나 병행.
   - style preset을 2개에서 확장하되, huashu 원문 복사 대신 자체 설명으로 재작성.

3. `backend/agent.go`
   - `ParsePPTSlides` 유지하면서 `ParseDeckSpec` 추가.
   - 기존 markdown output은 legacy fallback으로 유지.

4. `backend/server.go`
   - `startPPTSlideGeneration` 옆에 `startDeckHTMLGeneration` 추가.
   - `serveDeckAsset`, `serveDeckExport` 추가.
   - worker job 상태를 note metadata에 저장.

5. `backend/frontend/static/app.js`
   - 현재 master deck renderer는 legacy preview로 유지.
   - HTML deck이 있으면 iframe preview 우선.
   - export 버튼을 형식별로 분리.

6. `.env.example`, `backend/config.go`
   - design worker 설정 추가.

7. 테스트
   - deck spec validation test
   - note metadata migration/normalization test
   - export endpoint test
   - worker disabled fallback test

## 구현 우선순위

1. 라이선스 방침 확정.
2. `.tmp/huashu-design`은 참고용으로 유지하되 커밋하지 않기.
3. `ppt` 생성 옵션에 "HTML/PDF용 시각 덱"과 "편집 가능 PPTX용 제약 덱" 분기 추가.
4. deck spec JSON 생성과 검증 추가.
5. Node worker를 로컬 CLI로 붙여 HTML -> PDF export부터 구현.
6. HTML -> PPTX는 editable 모드에서만 추가.
7. Docker 분리는 로컬 CLI가 안정화된 뒤 진행.

## 최종 권장안

처음부터 Docker microservice로 크게 벌리지 말고, `design-worker`를 repo 내부 별도 Node 패키지로 만든 뒤 Go가 내부 CLI처럼 호출하는 방식으로 시작한다. 이 경계가 안정되면 같은 worker를 Docker로 감싸면 된다.

즉, 1차 목표는 다음이다.

```text
Notex ppt note
  -> deck spec JSON
  -> data/design-jobs/<id>/slides/*.html
  -> index.html preview
  -> export_deck_pdf
  -> 선택적으로 export_deck_pptx
```

이 경로가 Notex의 현재 구조와 가장 잘 맞고, Go 코드베이스를 유지하면서 huashu-design의 실제 핵심인 HTML-first design pipeline을 흡수하는 방법이다.
