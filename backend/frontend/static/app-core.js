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

