const DEBUG_UI = (() => {
    try {
        return localStorage.getItem('notex_debug') === '1';
    } catch (e) {
        return false;
    }
})();

function debugLog(...args) {
    if (DEBUG_UI) {
        console.log(...args);
    }
}

function escapeHtmlValue(text) {
    const div = document.createElement('div');
    div.textContent = text ?? '';
    return div.innerHTML;
}

function readLegacyToken() {
    try {
        return localStorage.getItem('token');
    } catch (e) {
        console.warn('Legacy token read error:', e);
        return null;
    }
}

function clearLegacyTokenStorage() {
    try {
        localStorage.removeItem('token');
    } catch (e) {
        console.warn('Legacy token clear error:', e);
    }
}

function clearLegacyTokenCookie() {
    document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
}

function sanitizeHtml(html) {
    if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
        return window.DOMPurify.sanitize(html);
    }

    console.warn('DOMPurify unavailable, falling back to escaped text rendering');
    return escapeHtmlValue(html);
}

function renderMarkdownSafe(markdown) {
    const source = typeof markdown === 'string' ? markdown : '';
    return sanitizeHtml(marked.parse(source));
}

const PPT_TEMPLATE_OPTIONS = [
    {
        id: 'basic-light',
        name: 'Red Editorial',
        description: '흰 종이, 붉은 강조, 큰 숫자와 얇은 편집 그리드로 구성합니다.',
        useCase: '정책자료, 리서치, 강의, 보고서를 잡지 지면처럼 고급스럽게 보여줘야 하는 자료',
        benchmark: 'Red-accent publication deck / editorial slide wall',
        instruction: '따뜻한 종이색 배경, 검정 본문, 깊은 붉은 포인트, 큰 슬라이드 번호, 얇은 헤더 레일, 좌우 비대칭 편집 그리드로 구성하세요. 카드형 앱 UI 느낌, 회색 대시보드 패널, 네온/유리질 효과, 큰 빈 박스는 피하고 각 장이 잡지 지면이나 전시 패널처럼 보이게 하세요.',
        tags: ['붉은 포인트', '출판형', '편집 지면'],
        preview: {
            surface: '#F6F1E7',
            surfaceInverse: '#A9040B',
            ink: '#18130F',
            primary: '#A9040B',
            accent: '#C8A46A',
            danger: '#A9040B',
            muted: '#867C6E',
        },
    },
    {
        id: 'basic-dark',
        name: 'NotebookLM Night',
        description: 'NotebookLM 감성을 유지한 채 어두운 배경과 높은 대비를 쓰는 야간 버전입니다.',
        useCase: '상황보고, 브리핑, 운영 현황처럼 어두운 화면에서 대비가 필요한 자료',
        benchmark: 'NotebookLM dark mode / high-contrast research board',
        instruction: 'NotebookLM 스타일을 유지하되 어두운 배경과 높은 대비를 사용하는 연구 보드형 슬라이드 덱으로 구성하세요. 차분한 네이비와 그래파이트 톤, 선명한 타이포, 절제된 블루 및 앰버 포인트를 사용하고, 앱 UI처럼 보이는 복잡한 패널과 과한 장식은 피하세요.',
        tags: ['NotebookLM', '다크', '대비형'],
        preview: {
            surface: '#101828',
            surfaceInverse: '#050814',
            ink: '#F8FAFC',
            primary: '#60A5FA',
            accent: '#F59E0B',
            danger: '#F87171',
            muted: '#94A3B8',
        },
    },
    {
        id: 'forensic-board',
        name: 'Forensic Claim Board',
        description: '계약, 감사, 정산, 청구 문서를 증빙 보드처럼 정리하는 정밀한 문서형 덱입니다.',
        useCase: '감사, 계약, 정산, 청구, 법무 검토처럼 증빙 흐름이 중요한 자료',
        benchmark: 'Evidence board / document dossier presentation',
        instruction: '감사 문서나 청구 패키지를 벽면 보드처럼 펼친 정밀한 문서형 덱으로 구성하세요. 문서 썸네일, 페이지 탭, 연결선, 표 구조, 증빙 칩, 큰 숫자 패널을 활용하고, 사진 인물이나 장식용 3D 아이콘 대신 실제 근거가 보이는 정보 디자인을 우선하세요.',
        tags: ['문서 보드', '증빙', '감사'],
        preview: {
            surface: '#F3F0E8',
            surfaceInverse: '#1C2228',
            ink: '#1F2328',
            primary: '#245C7A',
            accent: '#C48A2A',
            danger: '#A63D40',
            muted: '#6B7280',
        },
    },
    {
        id: 'pentagram-grid',
        name: 'Typographic Grid',
        description: '흑백과 한 가지 포인트 색, 거대한 제목, 엄격한 그리드로 설득하는 타이포그래피 중심 덱입니다.',
        useCase: '전략 방향, 핵심 메시지, 의사결정 보고처럼 문장 자체가 중요한 자료',
        benchmark: 'Pentagram-style typography / identity grid',
        instruction: '타이포그래피와 그리드가 주인공인 덱으로 구성하세요. 흑백과 한 가지 포인트 색, 큰 제목, 넓은 여백, 정밀한 선과 숫자만 사용하고 장식 일러스트나 촘촘한 카드 그리드는 피하세요.',
        tags: ['타이포그래피', '그리드', '고대비'],
        preview: {
            surface: '#FAFAF7',
            surfaceInverse: '#111111',
            ink: '#111111',
            primary: '#111111',
            accent: '#D92323',
            danger: '#D92323',
            muted: '#737373',
        },
    },
    {
        id: 'fathom-data',
        name: 'Scientific Data Narrative',
        description: '과학 저널처럼 차분한 데이터 시각화, 각주, 출처 체계를 갖춘 분석형 덱입니다.',
        useCase: '실험, 통계, 데이터 분석, 기술 검토처럼 수치와 근거를 함께 읽어야 하는 자료',
        benchmark: 'Scientific report / data visualization narrative',
        instruction: '과학 저널과 데이터 리포트의 질서를 가진 덱으로 구성하세요. 축이 분명한 차트, 각주, 출처 라벨, 주석선, 데이터 표를 단순화한 근거 패널을 우선하고 근거 없는 수치 장식은 만들지 마세요.',
        tags: ['데이터', '리포트', '각주'],
        preview: {
            surface: '#F7F8F6',
            surfaceInverse: '#172033',
            ink: '#172033',
            primary: '#243B5A',
            accent: '#2B8C99',
            danger: '#D9822B',
            muted: '#6C7480',
        },
    },
    {
        id: 'muller-swiss',
        name: 'Muller Swiss Grid',
        description: '스위스 모더니즘의 정렬, 반복, 비례, 제한된 색상으로 힘을 만드는 덱입니다.',
        useCase: '조직도, 비교표, 원칙 선언, 체계 정리처럼 정렬과 위계가 중요한 자료',
        benchmark: 'Swiss grid / modernist poster system',
        instruction: '12열 그리드를 연상시키는 강한 정렬과 비례 기반 도형, 큰 숫자, 선형 축으로 구성하세요. 제목과 본문 크기 대비를 크게 두고, 비정렬 플로팅 요소나 둥근 말풍선은 피하세요.',
        tags: ['스위스', '모더니즘', '정렬'],
        preview: {
            surface: '#F6F4EE',
            surfaceInverse: '#111111',
            ink: '#111111',
            primary: '#111111',
            accent: '#D3362D',
            danger: '#D3362D',
            muted: '#7A7A7A',
        },
    },
    {
        id: 'takram-system',
        name: 'Takram System Design',
        description: '제품, 리서치, 시스템 구조를 차분한 다이어그램과 모듈로 연결하는 전략형 덱입니다.',
        useCase: '프로세스, 시스템 구조, 제품 리서치, 업무 흐름처럼 관계를 설명해야 하는 자료',
        benchmark: 'Product research / system diagram deck',
        instruction: '복잡한 시스템을 차분한 다이어그램과 모듈로 설명하는 덱으로 구성하세요. 모듈, 흐름도, 시스템 맵, 연결선, 제품 스크린, 문서, 데이터가 함께 놓인 리서치 보드를 우선하세요.',
        tags: ['시스템', '리서치', '제품전략'],
        preview: {
            surface: '#F7F8FA',
            surfaceInverse: '#17212B',
            ink: '#17212B',
            primary: '#3267A8',
            accent: '#2F8F83',
            danger: '#C7902E',
            muted: '#6B7684',
        },
    },
    {
        id: 'quiet-minimal',
        name: 'Quiet Minimal',
        description: '종이감, 여백, 낮은 대비, 절제된 단어로 신뢰와 고급감을 만드는 미니멀 덱입니다.',
        useCase: '임원 보고, 요약 제안, 외부 공유처럼 정보량을 줄여 신뢰감을 줘야 하는 자료',
        benchmark: 'Quiet minimal / paper-like communication',
        instruction: '비워서 읽히게 하는 조용한 프리미엄 덱으로 구성하세요. 넓은 여백, 작은 캡션, 얇은 선, 한 장에 하나의 개념만 두는 낮은 정보 밀도를 유지하고 강한 네온이나 장식 아이콘은 피하세요.',
        tags: ['미니멀', '여백', '프리미엄'],
        preview: {
            surface: '#F7F2E8',
            surfaceInverse: '#1D1B18',
            ink: '#1D1B18',
            primary: '#2A2722',
            accent: '#A8B5A0',
            danger: '#8B5A4A',
            muted: '#8B857A',
        },
    },
    {
        id: 'slidev-editorial',
        name: 'Slidev Editorial',
        description: '세리프 헤드라인, 넓은 여백, 강한 섹션 리듬을 쓰는 편집형 프리미엄 덱입니다.',
        useCase: '기획서, 강연 자료, 스토리형 보고처럼 장면 전환과 읽는 리듬이 필요한 자료',
        benchmark: 'Slidev cover / section / two-cols layouts',
        instruction: 'Slidev의 cover, section, two-cols 감각을 바탕으로 큰 세리프 제목과 넓은 여백을 쓰는 편집형 덱으로 구성하세요. 표지와 엔딩은 포스터처럼 강하게 만들고, 본문은 두 개 안팎의 큰 패널과 문서/차트 중심의 정보 구조로 정리하세요.',
        tags: ['Slidev', '에디토리얼', '여백'],
        preview: {
            surface: '#FBF7EF',
            surfaceInverse: '#111827',
            ink: '#18212B',
            primary: '#2563EB',
            accent: '#F97316',
            danger: '#BE123C',
            muted: '#64748B',
        },
    },
    {
        id: 'marp-gaia',
        name: 'Marp Gaia',
        description: '평평한 색면, 큰 제목, 낮은 장식성으로 발표 현장에서 읽히는 클린 덱입니다.',
        useCase: '교육, 발표, 내부 공유처럼 화면에서 빠르게 읽혀야 하는 자료',
        benchmark: 'Marp Gaia / flat presentation theme',
        instruction: 'Marp Gaia 계열의 플랫한 색면과 직선 구분선을 활용하세요. 큰 제목, 낮은 그림자, 명확한 섹션 바, 단순한 정보판을 유지하고 복잡한 질감이나 과한 입체효과는 피하세요.',
        tags: ['Marp', '플랫', '발표용'],
        preview: {
            surface: '#F8F9F4',
            surfaceInverse: '#0F172A',
            ink: '#16202A',
            primary: '#0F766E',
            accent: '#EAB308',
            danger: '#B91C1C',
            muted: '#6B7280',
        },
    },
    {
        id: 'reveal-swiss',
        name: 'Reveal Swiss',
        description: '스위스 모더니즘 그리드와 고대비 타이포그래피로 읽히는 모던 덱입니다.',
        useCase: '기술 발표, 컨퍼런스, 비교 분석처럼 선명한 구조와 대비가 필요한 자료',
        benchmark: 'reveal.js themes / Swiss modernist grid',
        instruction: '스위스 모더니스트 그리드처럼 선명한 축, 단단한 정렬, 높은 대비를 유지하세요. 검은 선과 하나의 포인트 색만 강하게 쓰고, 둥근 말풍선이나 가벼운 스타트업 UI 느낌은 피하세요.',
        tags: ['reveal.js', '스위스', '그리드'],
        preview: {
            surface: '#F7F1E8',
            surfaceInverse: '#101418',
            ink: '#111827',
            primary: '#111827',
            accent: '#D9485F',
            danger: '#991B1B',
            muted: '#6B7280',
        },
    },
    {
        id: 'master-slate',
        name: 'Master Slate',
        description: '반복 레일, 플레이스홀더 질서, 안정적인 헤더와 푸터를 갖춘 기업형 덱입니다.',
        useCase: '정기 보고, 프로젝트 현황, 부서 공유처럼 일관된 보고서 구조가 필요한 자료',
        benchmark: 'PptxGenJS slide masters / structured corporate deck',
        instruction: '슬라이드 마스터처럼 반복되는 상단 레일, 하단 참고 영역, 안정된 플레이스홀더 구조를 유지하세요. 문서 카드, 표, 차트가 정렬된 보고서형 구성을 우선하고, 즉흥적인 장식 요소나 매 장마다 다른 규칙은 피하세요.',
        tags: ['마스터', '기업형', '정렬'],
        preview: {
            surface: '#F5F7FB',
            surfaceInverse: '#17202A',
            ink: '#18212B',
            primary: '#34547A',
            accent: '#B7791F',
            danger: '#9B2C2C',
            muted: '#667085',
        },
    },
];

const PPT_TEMPLATE_PROMPT_SPECS = {
    'basic-light': {
        dna: '출판 지면처럼 보이는 붉은 편집형 덱. 큰 숫자, 얇은 레일, 비대칭 칼럼으로 권위 있는 문서감을 만든다.',
        layoutSystem: '12열 편집 그리드, 좌측 대형 타이포그래피, 우측 근거 레일, 하단 출처 캡션을 기본 축으로 삼는다.',
        slideRhythm: ['cover=대형 제목과 붉은 레일', 'evidence=문서형 근거 카드', 'flow=얇은 연결선과 번호', 'close=큰 결론 문장'],
        required: ['큰 슬라이드 번호', '붉은 세로/가로 레일', '문서형 근거 박스', '출처 캡션'],
        avoid: ['회색 앱 대시보드', '유리질/네온 효과', '의미 없는 빈 박스'],
        sample: {
            title: '대한민국 육군참모총장',
            subtitle: '검정 본문과 깊은 붉은 포인트로 군 지휘체계의 핵심을 출판 지면처럼 정리합니다.',
            facts: [
                ['법적 근거', '군조직법 제10조'],
                ['지휘 체계', '국방부장관의 명을 받아 육군을 지휘·감독'],
                ['의전 서열', '군 의전서열 2위'],
                ['편집 원칙', '큰 제목, 얇은 레일, 붉은 증거선'],
            ],
            visuals: ['붉은 세로 레일', '큰 슬라이드 번호', '문서형 근거 박스', '출처 캡션'],
            layout: ['cover', 'red editorial wall', 'publication grid'],
        },
    },
    'basic-dark': {
        dna: '어두운 연구 보드형 덱. 네이비 배경, 고대비 텍스트, 블루/앰버 신호로 야간 상황판처럼 읽힌다.',
        layoutSystem: '딥 네이비 캔버스 위에 상태 레일, 소스 칩, 얕은 문서 레이어를 배치한다.',
        slideRhythm: ['cover=어두운 대형 헤드라인', 'status=상태 신호판', 'evidence=소스 칩 보드', 'close=액션 카드'],
        required: ['고대비 헤드라인', '블루/앰버 상태 포인트', '소스 칩', '어두운 문서 레이어'],
        avoid: ['멀티컬러 팔레트', '과한 글로우', '복잡한 앱 UI 패널'],
        sample: {
            title: '야간 상황 브리핑',
            subtitle: '어두운 화면에서도 현재 상태, 위험 신호, 다음 조치를 빠르게 구분합니다.',
            facts: [
                ['현재 상태', '운영 지표 3개 정상 범위'],
                ['주의 구간', '대기 항목 2건 추적 필요'],
                ['결정 필요', '다음 회의 전 승인 항목 1건'],
                ['시각 규칙', '네이비 배경, 블루/앰버 포인트'],
            ],
            visuals: ['고대비 상태 패널', '야간 모니터링 레일', '짧은 액션 카드'],
            layout: ['status board', 'dark mode', 'high contrast'],
        },
    },
    'forensic-board': {
        dna: '감사·계약·청구 자료를 증빙 보드처럼 펼치는 문서형 덱. 근거 흐름이 시각 구조의 주인공이다.',
        layoutSystem: '문서 썸네일, 페이지 탭, 연결선, 표 조각, 위험 칩을 벽면 보드처럼 정렬한다.',
        slideRhythm: ['cover=문서 스택', 'evidence=증빙 카드', 'flow=연결선', 'compare=좌우 문서 비교'],
        required: ['문서 썸네일', '증빙 칩', '표 조각', '연결선'],
        avoid: ['인물 사진', '스톡 이미지', '장식용 3D 아이콘'],
        sample: {
            title: '감사 증빙 보드',
            subtitle: '계약, 청구, 정산 자료를 증거 흐름이 보이도록 문서 보드 형태로 정리합니다.',
            facts: [
                ['증빙 묶음', '계약서 4건, 청구서 8건'],
                ['검토 기준', '금액, 일자, 승인권자 대조'],
                ['위험 표시', '누락 증빙 2건 별도 추적'],
                ['출력 형태', '문서 탭, 연결선, 확인 칩'],
            ],
            visuals: ['문서 썸네일', '연결선', '증빙 칩', '검토 표'],
            layout: ['evidence board', 'dossier', 'document grid'],
        },
    },
    'pentagram-grid': {
        dna: '문장과 그리드가 주인공인 타이포그래피 덱. 흑백과 한 가지 포인트 색으로 메시지를 밀어붙인다.',
        layoutSystem: '넓은 여백, 큰 제목, 엄격한 칼럼, 짧은 라벨과 선만 사용한다.',
        slideRhythm: ['cover=거대한 문장', 'fact=대형 숫자', 'compare=검은 선형 축', 'close=한 문장 선언'],
        required: ['거대한 제목', '엄격한 그리드', '단일 포인트 색', '짧은 라벨'],
        avoid: ['사진 콜라주', '장식 일러스트', '촘촘한 카드 그리드'],
        sample: {
            title: '전략 원칙 03',
            subtitle: '문장 자체의 힘이 살아나도록 흑백 대비와 한 가지 포인트 색으로 설득합니다.',
            facts: [
                ['원칙 1', '불필요한 장식 제거'],
                ['원칙 2', '정렬과 간격을 메시지의 일부로 사용'],
                ['원칙 3', '핵심 문장을 화면 중심에 배치'],
                ['형식', 'typographic grid'],
            ],
            visuals: ['거대한 제목', '단일 포인트 선', '엄격한 칼럼'],
            layout: ['swiss', 'typographic', 'large title'],
        },
    },
    'fathom-data': {
        dna: '과학 저널처럼 차분한 데이터 내러티브. 차트, 축, 각주, 출처가 장식이 아니라 판단 도구다.',
        layoutSystem: '축이 분명한 차트 영역, 데이터 표 조각, 주석선, 출처 레일로 구성한다.',
        slideRhythm: ['cover=분석 질문', 'fact=대형 수치', 'matrix=표와 차트', 'close=해석 요약'],
        required: ['축 라벨', '주석선', '출처 각주', '데이터 표 조각'],
        avoid: ['근거 없는 숫자', '감성적 배경 이미지', '네온 그래프'],
        sample: {
            title: '데이터 분석 요약',
            subtitle: '수치, 기준, 해석을 과학 저널처럼 차분한 구조로 함께 읽게 합니다.',
            facts: [
                ['표본', '128건'],
                ['변화율', '전월 대비 14.2% 증가'],
                ['신뢰 기준', '동일 조건 비교'],
                ['해석', '단기 변동보다 추세 확인 필요'],
            ],
            visuals: ['축이 분명한 차트', '각주', '데이터 표', '주석선'],
            layout: ['data narrative', 'scientific report', 'chart panel'],
        },
    },
    'muller-swiss': {
        dna: '스위스 모더니즘 기반의 정렬형 덱. 반복, 비례, 선형 축, 큰 숫자로 질서를 만든다.',
        layoutSystem: '12열 그리드, 강한 기준선, 큰 숫자와 직선 분할을 유지한다.',
        slideRhythm: ['cover=포스터형 제목', 'fact=큰 숫자', 'timeline=단일 축', 'matrix=정렬 표'],
        required: ['12열 그리드', '큰 숫자', '직선 기준선', '제한된 색상'],
        avoid: ['비정렬 플로팅 요소', '둥근 말풍선', '부드러운 파스텔 그라데이션'],
        sample: {
            title: '조직 체계 정렬',
            subtitle: '반복, 비례, 축을 활용해 조직도와 비교표를 단단하게 읽히도록 만듭니다.',
            facts: [
                ['열 구조', '12열 그리드'],
                ['강조 방식', '번호와 선으로 위계 구분'],
                ['적합 자료', '조직도, 원칙 선언, 비교표'],
                ['금지 요소', '비정렬 플로팅 요소'],
            ],
            visuals: ['스위스 그리드', '강한 숫자', '빨간 기준선'],
            layout: ['swiss grid', 'modernist', 'strict alignment'],
        },
    },
    'takram-system': {
        dna: '제품 리서치와 시스템 구조를 차분한 모듈과 연결선으로 설명하는 전략형 덱.',
        layoutSystem: '모듈 카드, 시스템 맵, 흐름선, 낮은 대비 패널로 원인-구조-결과를 연결한다.',
        slideRhythm: ['cover=시스템 질문', 'flow=모듈 맵', 'evidence=리서치 보드', 'compare=프로세스 분기'],
        required: ['모듈', '흐름선', '시스템 맵', '계층형 라벨'],
        avoid: ['마케팅 히어로', '정체 없는 추상 장식', '과한 미래감'],
        sample: {
            title: '업무 시스템 맵',
            subtitle: '복잡한 프로세스와 이해관계자 흐름을 모듈과 연결선으로 정리합니다.',
            facts: [
                ['입력', '문서, 회의록, 운영 지표'],
                ['처리', '분류, 요약, 검토, 승인'],
                ['출력', '브리핑, 액션 리스트, 추적 표'],
                ['핵심', 'system diagram'],
            ],
            visuals: ['모듈 카드', '흐름선', '리서치 보드', '제품 스크린'],
            layout: ['system map', 'process', 'diagram'],
        },
    },
    'quiet-minimal': {
        dna: '넓은 여백과 낮은 대비로 한 장에 하나의 결론만 남기는 조용한 프리미엄 덱.',
        layoutSystem: '큰 빈 여백, 작은 캡션, 얇은 선, 1개 핵심 문장과 1~2개 근거만 둔다.',
        slideRhythm: ['cover=한 문장', 'fact=작은 근거', 'section=비움', 'close=결론 문장'],
        required: ['넓은 여백', '작은 캡션', '얇은 선', '낮은 정보 밀도'],
        avoid: ['빽빽한 대시보드', '강한 네온', '무거운 그림자'],
        sample: {
            title: '핵심 결론만 남기기',
            subtitle: '넓은 여백과 낮은 대비로 임원 보고에 필요한 한 문장과 근거만 남깁니다.',
            facts: [
                ['결론', '현재 방향 유지, 위험 항목만 보완'],
                ['근거', '반복 확인된 지표 3개'],
                ['다음 단계', '승인 후 실행 계획 갱신'],
                ['톤', 'quiet minimal'],
            ],
            visuals: ['넓은 여백', '작은 캡션', '얇은 선', '절제된 근거 카드'],
            layout: ['quiet', 'minimal', 'single message'],
        },
    },
    'slidev-editorial': {
        dna: 'Slidev식 cover/section/two-cols 리듬을 가진 편집형 스토리 덱.',
        layoutSystem: '큰 세리프 제목, 넓은 여백, 두 개 안팎의 주 패널, 섹션 전환 리듬을 유지한다.',
        slideRhythm: ['cover=포스터형 표지', 'section=장면 전환', 'two-cols=본문', 'close=엔딩 포스터'],
        required: ['큰 세리프 제목', '섹션 리듬', '두 열 본문', '문서/차트 중심 패널'],
        avoid: ['작은 카드 다량 반복', '유리질 반투명 패널', '과한 블러'],
        sample: {
            title: '강연형 스토리 덱',
            subtitle: '표지, 섹션, 본문 장면의 리듬을 분명히 나누어 읽는 흐름을 만듭니다.',
            facts: [
                ['장면 1', '문제 정의'],
                ['장면 2', '핵심 전환'],
                ['장면 3', '실행 제안'],
                ['형식', 'cover / section / two-cols'],
            ],
            visuals: ['큰 세리프 제목', '섹션 포스터', '두 열 본문'],
            layout: ['editorial', 'story deck', 'section rhythm'],
        },
    },
    'marp-gaia': {
        dna: 'Marp Gaia 계열의 발표용 플랫 덱. 큰 제목과 색면으로 멀리서도 바로 읽히게 한다.',
        layoutSystem: '상단/측면 섹션 바, 플랫 색면, 직선 구분선, 단순 정보판을 사용한다.',
        slideRhythm: ['cover=큰 제목', 'section=색면 전환', 'fact=요점 카드', 'close=요약 블록'],
        required: ['플랫 색면', '큰 제목', '명확한 구분선', '섹션 바'],
        avoid: ['복잡한 질감', '장식적 곡선', '두꺼운 그림자'],
        sample: {
            title: '교육용 발표 화면',
            subtitle: '큰 제목과 단순한 색면으로 발표장에서 바로 읽히는 화면을 구성합니다.',
            facts: [
                ['읽기 거리', '후열에서도 핵심 문장 식별'],
                ['구성', '제목, 요점, 예시, 정리'],
                ['강조', '플랫 색면과 명확한 구분선'],
                ['용도', '교육, 내부 공유, 세미나'],
            ],
            visuals: ['플랫 섹션 바', '단순 카드', '명확한 요약 블록'],
            layout: ['flat presentation', 'education', 'large title'],
        },
    },
    'reveal-swiss': {
        dna: 'Reveal.js 감각의 하이컨트라스트 스위스 덱. 선명한 축과 단일 포인트 색으로 발표 흐름을 만든다.',
        layoutSystem: '검은 면과 밝은 면의 대비, 단단한 그리드, 직선 패널, 비교 축을 중심으로 한다.',
        slideRhythm: ['cover=고대비 표지', 'compare=비교 축', 'fact=대형 키워드', 'close=검은 엔딩'],
        required: ['고대비 면 분할', '단일 포인트 색', '직선 패널', '비교 축'],
        avoid: ['멀티컬러 팔레트', '둥근 말풍선', '가벼운 스타트업 UI'],
        sample: {
            title: '기술 발표 구조',
            subtitle: '선명한 대비와 축을 사용해 비교, 원리, 결론을 빠르게 이동하며 설명합니다.',
            facts: [
                ['주제', '아키텍처 비교'],
                ['핵심 축', '성능, 안정성, 운영 부담'],
                ['결론', '선택 기준을 먼저 제시'],
                ['스타일', 'reveal swiss grid'],
            ],
            visuals: ['고대비 타이포그래피', '비교 축', '단일 포인트 색'],
            layout: ['swiss', 'conference', 'comparison'],
        },
    },
    'master-slate': {
        dna: '반복 가능한 슬라이드 마스터 기반의 기업형 보고 덱. 상단 레일, 하단 참고 영역, 안정된 플레이스홀더가 핵심이다.',
        layoutSystem: '고정 상단 레일, 좌우 마스터 그리드, 표/차트 플레이스홀더, 하단 참고 영역을 유지한다.',
        slideRhythm: ['cover=보고서 표지', 'status=현황 표', 'matrix=이슈/조치 표', 'close=다음 단계'],
        required: ['반복 상단 레일', '하단 참고 영역', '정렬된 표 패널', '상태 칩'],
        avoid: ['즉흥적 장식', '슬라이드마다 다른 규칙', '과한 포스터형 변주'],
        sample: {
            title: '정기 보고 마스터',
            subtitle: '반복 헤더, 하단 참고 영역, 안정적인 표 구조로 매월 같은 규칙을 유지합니다.',
            facts: [
                ['보고 주기', '월간'],
                ['구성', '요약, 현황, 이슈, 다음 조치'],
                ['유지 요소', '상단 레일과 하단 출처'],
                ['강점', '일관된 플레이스홀더 구조'],
            ],
            visuals: ['반복 레일', '표 패널', '상태 칩', '참고 영역'],
            layout: ['master deck', 'corporate report', 'structured'],
        },
    },
};

PPT_TEMPLATE_OPTIONS.forEach(template => {
    template.promptSpec = PPT_TEMPLATE_PROMPT_SPECS[template.id] || {};
});

class LocalCache {
    constructor(ttlMinutes = 5) {
        this.ttl = ttlMinutes * 60 * 1000;
        this.prefix = 'armynotebook_cache_';
        this.legacyPrefix = 'notex_cache_';
    }

    _makeKey(key) {
        return `${this.prefix}${key}`;
    }

    _makeLegacyKey(key) {
        return `${this.legacyPrefix}${key}`;
    }

    get(key) {
        try {
            const fullKey = this._makeKey(key);
            let item = localStorage.getItem(fullKey);
            if (!item) {
                const legacyKey = this._makeLegacyKey(key);
                item = localStorage.getItem(legacyKey);
                if (item) {
                    localStorage.setItem(fullKey, item);
                    localStorage.removeItem(legacyKey);
                }
            }
            if (!item) return null;

            const data = JSON.parse(item);
            if (Date.now() > data.expiresAt) {
                localStorage.removeItem(fullKey);
                return null;
            }

            return data.value;
        } catch (e) {
            console.warn('Cache get error:', e);
            return null;
        }
    }

    set(key, value, customTTL = null) {
        try {
            const fullKey = this._makeKey(key);
            const ttl = customTTL || this.ttl;
            const data = {
                value,
                expiresAt: Date.now() + ttl
            };
            localStorage.setItem(fullKey, JSON.stringify(data));
        } catch (e) {
            console.warn('Cache set error:', e);
        }
    }

    delete(key) {
        try {
            const fullKey = this._makeKey(key);
            localStorage.removeItem(fullKey);
            localStorage.removeItem(this._makeLegacyKey(key));
        } catch (e) {
            console.warn('Cache delete error:', e);
        }
    }

    deletePattern(pattern) {
        try {
            const prefixes = [this._makeKey(pattern), this._makeLegacyKey(pattern)];
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && prefixes.some(prefix => key.startsWith(prefix))) {
                    keys.push(key);
                }
            }
            keys.forEach(key => localStorage.removeItem(key));
        } catch (e) {
            console.warn('Cache deletePattern error:', e);
        }
    }

    clear() {
        try {
            const prefixes = [this.prefix, this.legacyPrefix];
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && prefixes.some(prefix => key.startsWith(prefix))) {
                    keys.push(key);
                }
            }
            keys.forEach(key => localStorage.removeItem(key));
        } catch (e) {
            console.warn('Cache clear error:', e);
        }
    }

    cleanup() {
        try {
            const now = Date.now();
            const prefixes = [this.prefix, this.legacyPrefix];
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && prefixes.some(prefix => key.startsWith(prefix))) {
                    keys.push(key);
                }
            }
            keys.forEach(key => {
                try {
                    const item = localStorage.getItem(key);
                    if (item) {
                        const data = JSON.parse(item);
                        if (now > data.expiresAt) {
                            localStorage.removeItem(key);
                        }
                    }
                } catch (e) {
                    localStorage.removeItem(key);
                }
            });
        } catch (e) {
            console.warn('Cache cleanup error:', e);
        }
    }
}

