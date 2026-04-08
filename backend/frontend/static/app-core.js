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
        name: 'NotebookLM Editorial',
        description: '연구 노트처럼 읽히는 밝은 편집형 덱입니다. 출처 칩과 문서 카드 중심으로 구성합니다.',
        benchmark: 'NotebookLM slide decks / research notebook layout',
        instruction: 'NotebookLM 스타일의 연구 노트형 발표 자료로 구성하세요. 따뜻한 아이보리 배경, 선명한 헤드라인, 얇은 그리드, 출처 칩, 주석형 카드, 그리고 2~4개의 큰 정보 블록을 유지하세요. 앱 UI처럼 보이는 패널, 과도한 장식, 촘촘한 작은 카드, 인물 사진은 피하고, 각 슬라이드는 독립적으로 읽히는 문서 페이지처럼 설계하세요.',
        tags: ['NotebookLM', '에디토리얼', '소스 중심'],
        preview: {
            surface: '#F8F6F0',
            surfaceInverse: '#1C2228',
            ink: '#18202A',
            primary: '#2F6FED',
            accent: '#D99A2B',
            danger: '#B63A3A',
            muted: '#667085',
        },
    },
    {
        id: 'basic-dark',
        name: 'NotebookLM Night',
        description: 'NotebookLM 감성을 유지한 채 어두운 배경과 높은 대비를 쓰는 야간 버전입니다.',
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

