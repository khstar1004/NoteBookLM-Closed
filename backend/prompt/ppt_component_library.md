## 발표자료 전용 컴포넌트 라이브러리

이 라이브러리는 shadcn/ui의 Open Code/Composition 방식, Slidev의 발표자료 레이아웃과 built-in components, Franken UI의 HTML-first 접근을 Notex의 오프라인 HTML 슬라이드에 맞게 로컬 패턴으로 흡수한 것입니다. 오픈소스 이름, 라이선스, 레퍼런스명은 화면에 쓰지 말고, 아래 컴포넌트 의미만 HTML/CSS로 구현하세요.

웹사이트 UI 컴포넌트가 아니라 슬라이드 장면을 만드는 원자 단위로만 사용하세요. 버튼, 입력창, 탭, 폼, 앱 카드처럼 보이는 요소는 금지입니다.

### 컴포넌트 목록

- DeckFrame: 상단/측면 레일, 페이지 번호, 출처 캡션, 얇은 기준선을 가진 슬라이드 프레임입니다. 모든 장에 같은 위치와 규칙으로 반복합니다.
- HeroType: 한 단어, 연도, 숫자, 판단 문장을 화면 주인공으로 만드는 대형 타이포그래피 블록입니다.
- DossierSpread: 문서 조각, 출처 탭, 주석선, 근거 조각을 책 펼침이나 증거 보드처럼 놓는 구조입니다.
- MetricAxis: 큰 숫자 하나와 보조 축, 눈금, 짧은 주석으로 데이터 판단을 보여주는 구조입니다.
- CommandMap: 관계 노드, 지휘 계층, 경로, 연결선으로 구조를 한 장면에서 읽히게 하는 지도형 구조입니다.
- ComparisonLedger: 2~3개 열만 쓰는 비교 장부입니다. 표 전체를 빽빽하게 넣지 말고 판단 기준과 차이를 크게 보이게 합니다.
- TimelineRail: 3~5개 이정표만 가진 단일 시간축입니다. 긴 문장 카드가 아니라 짧은 라벨과 주석선으로 구성합니다.
- QuotePlate: 결론 문장이나 핵심 판단을 크게 놓고 작은 근거 레일로 받치는 선언형 장면입니다.
- ArrowConnector: Slidev Arrow처럼 두 요소의 관계를 선/화살표로 연결합니다. inline SVG 또는 CSS 선으로 구현하고, 장식이 아니라 인과·지휘·흐름을 설명할 때만 씁니다.
- AutoFitTextBox: Slidev AutoFitText처럼 박스 안에서 긴 제목을 1~2줄로 맞추는 타이포 박스입니다. 실제 CSS에서는 고정 폭, max-height, overflow-wrap, word-break: keep-all을 함께 사용합니다.
- ThemeSwitchSurface: Slidev LightOrDark처럼 같은 자료를 밝은 종이판과 어두운 전략판 중 하나로 선택하는 표면 컴포넌트입니다. 한 덱 안에서는 2개 표면까지만 허용합니다.

### 선택 절차

1. 슬라이드 역할을 먼저 정하세요: cover, section, fact, system-map, evidence-board, comparison, timeline, quote, conclusion 중 하나입니다.
2. 각 슬라이드는 위 컴포넌트 중 2~3개만 조합하세요. 예: DeckFrame + HeroType + DossierSpread, DeckFrame + CommandMap + ComparisonLedger.
3. 같은 조합을 2장 이상 연속 반복하지 마세요. 표지는 큰 타이포, 구조 장은 지도/관계도, 근거 장은 문서 보드, 수치 장은 대형 숫자, 시간 장은 축, 결론 장은 큰 문장으로 리듬을 바꿉니다.
4. 주요 요소에는 class와 data-role 또는 data-layer를 붙이세요. 예: data-role="hero-type", data-role="evidence-rail", data-layer="command-map".
5. Slidev에서 가져온 레이아웃 어휘를 HTML class로 재해석하세요: cover, fact, quote, statement, section, image-left, image-right, two-cols, two-cols-header.

### 품질 적용 절차

- 한 장 한 판단: 화면에 남길 판단 1개를 먼저 정하고, 보조 근거는 2~3개만 둡니다.
- 시각 주인공 우선: 거대한 타이포그래피, 문서 스택, 지도/좌표 그리드, 데이터 축, 비교 장부, 시간축, 대형 인용문 중 하나가 화면을 지배해야 합니다.
- 컴포넌트는 이름을 쓰는 것이 아니라 장면으로 구현합니다. 화면에 DeckFrame, HeroType 같은 단어를 노출하면 실패입니다.
- 근거가 많은 자료는 목록으로 풀지 말고 DossierSpread, ComparisonLedger, TimelineRail 중 하나로 구조화합니다.
- 숫자나 날짜가 핵심이면 MetricAxis 또는 HeroType으로 크게 만들고, 설명문은 작은 주석선이나 출처 레일로 낮춥니다.
- 관계/흐름이 핵심이면 CommandMap과 ArrowConnector를 쓰고, 선은 설명 목적이 있을 때만 배치합니다.
- 긴 제목은 AutoFitTextBox 규칙으로 1~2줄 안에 정리하고, 수동 <br>로 한글 단어를 쪼개지 않습니다.
- 밝은 종이판과 어두운 전략판을 섞을 때는 ThemeSwitchSurface처럼 표면을 명확히 구분하되 한 덱 안에서 2개 표면까지만 씁니다.

### 실패 패턴

- 번호 01~05가 붙은 같은 크기 텍스트 행만 반복하는 슬라이드.
- 카드 4개 이상을 같은 크기와 같은 위계로 나열하는 슬라이드.
- 웹 앱 대시보드처럼 버튼, 입력창, 탭, 드롭다운, 폼이 보이는 슬라이드.
- placeholder 박스, 의미 없는 아이콘, 출처 없는 숫자, 과한 장식선만 있는 슬라이드.
- iframe, tweet, youtube, video 같은 외부 네트워크/미디어 컴포넌트. 오프라인 군 내부망 조건 때문에 금지합니다.
