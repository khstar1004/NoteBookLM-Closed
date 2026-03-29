// LocalCache - 로컬 캐시 관리 클래스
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

class LocalCache {
    constructor(ttlMinutes = 5) {
        this.ttl = ttlMinutes * 60 * 1000; // 밀리초로 변환
        this.prefix = 'armynotebook_cache_';
        this.legacyPrefix = 'notex_cache_';
    }

    // 캐시 키 생성
    _makeKey(key) {
        return `${this.prefix}${key}`;
    }

    _makeLegacyKey(key) {
        return `${this.legacyPrefix}${key}`;
    }

    // 캐시 조회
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

            // 만료 여부 확인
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

    // 캐시 설정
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

    // 캐시 삭제
    delete(key) {
        try {
            const fullKey = this._makeKey(key);
            localStorage.removeItem(fullKey);
            localStorage.removeItem(this._makeLegacyKey(key));
        } catch (e) {
            console.warn('Cache delete error:', e);
        }
    }

    // 접두사 기준 캐시 삭제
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

    // 모든 캐시 비우기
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

    // 만료된 캐시 정리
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
                    // 파싱 오류를 무시하고 유효하지 않은 항목 삭제
                    localStorage.removeItem(key);
                }
            });
        } catch (e) {
            console.warn('Cache cleanup error:', e);
        }
    }
}

class OpenNotebook {
    constructor() {
        this.notebooks = [];
        this.currentNotebook = null;
        this.apiBase = '/api';
        this.currentChatSession = null;
        this.chatSessions = []; // 세션 목록 저장
        this.currentPublicToken = null;

        // Auth state
        this.token = localStorage.getItem('token');
        this.currentUser = null;

        // Sync token from localStorage to cookie for image loading
        if (this.token) {
            document.cookie = `token=${this.token}; path=/; SameSite=Lax`;
        }

        // 로컬 캐시 초기화 (5분TTL)
        this.cache = new LocalCache(5);

        // Resource Tab Manager
        this.resourceTabManager = new ResourceTabManager(this);

        // Infograph styles
        this.infographStyles = [];
        this.selectedInfographStyle = null; // null means default
        this.infographStylesLoaded = false;

        // Note type name mapping
        this.noteTypeNameMap = {
            summary: '요약',
            faq: '자주 묻는 질문',
            study_guide: '학습 가이드',
            outline: '개요',
            podcast: '팟캐스트',
            timeline: '타임라인',
            glossary: '용어집',
            quiz: '퀴즈',
            mindmap: '마인드맵',
            infograph: '인포그래픽',
            ppt: '슬라이드',
            insight: '인사이트 보고서',
            data_table: '데이터 표',
            data_chart: '데이터 차트'
        };

        // Prompt scenarios data - 미리 정의된 프롬프트 예시
        this.promptScenarios = [
            { icon: 'search', display_text: '핵심 관점 요약', prompt: '이 글의 핵심 관점을 요약해줘.' },
            { icon: 'question', display_text: '핵심 질문 3개', prompt: '이 글에 대해 핵심 질문 3개를 뽑아줘.' },
            { icon: 'lightbulb', display_text: '개념 설명', prompt: '문서의 중요한 개념을 설명해줘.' },
            { icon: 'compare', display_text: '관점 비교', prompt: '문서의 서로 다른 관점을 비교해줘.' },
            { icon: 'action', display_text: '실행 제안', prompt: '구체적이고 실행 가능한 제안을 해줘.' },
            { icon: 'detail', display_text: '심층 분석', prompt: '문서의 특정 부분을 자세히 분석해줘.' },
            { icon: 'example', display_text: '예시 더 보기', prompt: '관련 예시를 더 많이 제시해줘.' },
            { icon: 'simplify', display_text: '쉽게 설명하기', prompt: '복잡한 개념을 쉽게 설명해줘.' },
            { icon: 'extend', display_text: '주제 확장', prompt: '이 주제를 확장해줘.' },
            { icon: 'creative', display_text: '다른 각도에서 생각', prompt: '다른 관점에서 생각해줘.' },
            { icon: 'expert', display_text: '전문가 종합기', prompt: '당신은 [분야]에서 15년 경력의 전문가입니다. 이 자료를 분석하고, 해당 분야의 실무자가 즉시 혁신적이라고 판단할 만한 핵심 통찰 3개를 찾아주세요. 각 통찰이 왜 중요한지, 어떤 기존 통념에 도전하는지도 설명해 주세요.' },
            { icon: 'conflict', display_text: '모순 찾기', prompt: '이 자료들 사이의 서로 다른 주장과 모순을 모두 찾아주세요. 각 모순에 대해 어떤 자료의 근거가 더 강한지, 그리고 그 이유도 설명해 주세요.' },
            { icon: 'blueprint', display_text: '실행 청사진', prompt: '자료에 언급된 실행 가능한 단계, 도구, 프레임워크, 기술을 모두 추출해 주세요. 각 단계의 선행 조건, 예상 결과, 잠재적 함정까지 포함한 실행 계획으로 정리해 주세요.' },
            { icon: 'generate', display_text: '질문 생성기', prompt: '이 자료를 바탕으로, 전문가가 물을 만하지만 아직 답이 없는 질문 15개를 생성해 주세요. 분야 발전이나 현재 이해의 공백을 드러낼 수 있는 질문을 우선해 주세요.' },
            { icon: 'assumption', display_text: '가정 파악기', prompt: '이 자료에서 명시되지 않은 가정들을 찾아주세요. 각 가정의 중요도(1-10)와 오류 가능성도 평가해 주세요. 가정이 틀렸을 경우 어떤 변화가 생기는지도 설명해 주세요.' },
            { icon: 'framework', display_text: '프레임워크 구성기', prompt: '이 자료의 개념들을 통합하는 프레임워크를 만들어 주세요. 핵심 구성 요소, 요소 간 관계, 적용을 위한 의사결정 트리, 프레임워크가 실패할 수 있는 경계 상황까지 포함해 주세요.' },
            { icon: 'evidence', display_text: '증거 매핑기', prompt: '이 자료의 주요 주장마다 근거를 추출하고, 그 강도를 평가해 주세요. 근거가 약한데도 높은 확신으로 서술된 주장도 표시해 주세요.' },
            { icon: 'users', display_text: '이해관계자 번역기', prompt: '이 자료의 핵심 내용을 [경영진, 엔지니어, 최종 사용자] 세 가지 대상에게 각각 맞게 번역해 주세요. 대상별로 중요하게 보는 점과 즉시 이해할 수 있는 언어와 예시를 사용해 주세요.' },
            { icon: 'timeline', display_text: '타임라인 구성기', prompt: '이 자료에서 날짜, 사건, 이정표, 시간 관련 정보를 모두 추출해 주세요. 해당 주제가 어떻게 발전해 왔는지 보여 주는 포괄적인 타임라인으로 정리해 주세요.' },
            { icon: 'weakness', display_text: '약점 탐지기', prompt: '매우 엄격한 동료 평가자처럼 행동해 주세요. 이 자료의 방법론적 결함, 논리적 허점, 과장된 주장, 근거가 부족한 부분을 찾아 주세요. 각 약점에 대해 보완하려면 어떤 추가 근거가 필요한지도 제안해 주세요.' }
        ];

        this.init();
    }

    async init() {
        await this.initAuth();
        await this.loadConfig();
        await this.loadInfographStyles();
        this.bindEvents();
        this.initResizers();
        this.initNotebookNameEditor();
        this.initPromptScenariosPanel();

        // 만료된 캐시 정리
        this.cache.cleanup();

        const handledRoute = await this.handleInitialRoute();
        this.applyConfig();

        if (!handledRoute) {
            this.switchView('landing');
        }
    }

    async handleInitialRoute() {
        const publicToken = this.getPublicNotebookTokenFromURL();
        if (publicToken) {
            await this.loadPublicNotebook(publicToken);
            return true;
        }

        await this.loadNotebooks();

        const notebookId = this.getNotebookIdFromURL();
        if (!notebookId) {
            return false;
        }

        return this.openNotebookFromURL(notebookId);
    }

    getPublicNotebookTokenFromURL() {
        const path = window.location.pathname;
        const match = path.match(/^\/public\/([a-f0-9-]+)$/);
        return match ? match[1] : null;
    }

    getNotebookIdFromURL() {
        const path = window.location.pathname;
        const match = path.match(/^\/notes\/([a-f0-9-]+)$/);
        return match ? match[1] : null;
    }

    async openNotebookFromURL(notebookId) {
        const notebook = this.notebooks.find(nb => nb.id === notebookId);
        if (!notebook) {
            if (!this.currentUser) {
                this.showWarn('로그인 후 개인 노트북을 확인할 수 있습니다');
            } else {
                this.showWarn('노트북이 존재하지 않거나 접근 권한이 없습니다');
            }
            return false;
        }

        await this.selectNotebook(notebookId, { updateHistory: false });
        return true;
    }

    // Load public notebook by token
    async loadPublicNotebook(token) {
        try {
            this.setStatus('공개 노트북 불러오는 중...');

            const [notebook, sources, notes] = await Promise.all([
                fetch(`/public/notebooks/${token}`).then(r => {
                    if (!r.ok) throw new Error('노트북을 불러오지 못했습니다');
                    return r.json();
                }),
                fetch(`/public/notebooks/${token}/sources`).then(r => {
                    if (!r.ok) throw new Error('자료를 불러오지 못했습니다');
                    return r.json();
                }),
                fetch(`/public/notebooks/${token}/notes`).then(r => {
                    if (!r.ok) throw new Error('노트를 불러오지 못했습니다');
                    return r.json();
                })
            ]);

            this.currentNotebook = notebook;
            this.currentPublicToken = token;

            // 먼저 노트 목록 탭을 표시합니다 (컨테이너 생성)
            this.showNotesListTab();

            // 소스 목록 렌더링
            await this.renderSourcesList(sources);

            // notes를 컴팩트 그리드 뷰로 렌더링 (컨테이너 생성됨)
            await this.renderNotesCompactGridPublic(notes);

            // 읽기 전용 모드로 설정
            this.setReadOnlyMode(true);

            this.switchView('workspace');
            this.setStatus('공개 노트북: ' + notebook.name);
        } catch (error) {
            console.error('공개 노트북을 불러오는 중 오류가 발생했습니다:', error);
            this.showError('공개 노트북을 불러오는 중 오류가 발생했습니다');
            this.switchView('landing');
        }
    }

    // Handle back to list button click
    async handleBackToList() {
        // Clear public notebook state
        this.currentPublicToken = null;
        this.currentNotebook = null;

        // Reset public notebooks cache to ensure fresh load
        this._publicNotebooksLoaded = false;

        // Reload user's notebooks
        await this.loadNotebooks();

        // Clear status
        this.setStatus('준비 완료');

        // Switch to landing view
        this.switchView('landing');
    }

    // 읽기 전용 모드 설정
    setReadOnlyMode(readOnly) {
        const workspace = document.getElementById('workspaceContainer');
        if (readOnly) {
            workspace.classList.add('readonly-mode');
            // 편집 기능 비활성화
            const addSourceBtn = document.getElementById('btnAddSource');
            if (addSourceBtn) addSourceBtn.style.display = 'none';

            // 편집 버튼 숨기기
            document.querySelectorAll('.transform-card').forEach(btn => {
                btn.style.pointerEvents = 'none';
                btn.style.opacity = '0.5';
            });

            // 채팅 기능 숨기기
            const chatWrapper = document.querySelector('.chat-messages-wrapper');
            if (chatWrapper) chatWrapper.style.display = 'none';
            const chatInput = document.querySelector('.chat-input-wrapper');
            if (chatInput) chatInput.style.display = 'none';

            // 공개 배지 표시
            this.showPublicBadge();
        } else {
            workspace.classList.remove('readonly-mode');
            const addSourceBtn = document.getElementById('btnAddSource');
            if (addSourceBtn) addSourceBtn.style.display = '';

            document.querySelectorAll('.transform-card').forEach(btn => {
                btn.style.pointerEvents = '';
                btn.style.opacity = '';
            });

            const chatWrapper = document.querySelector('.chat-messages-wrapper');
            if (chatWrapper) chatWrapper.style.display = '';

            const chatInput = document.querySelector('.chat-input-wrapper');
            if (chatInput) chatInput.style.display = '';

            const badge = document.querySelector('.public-badge');
            if (badge) badge.remove();
        }
    }

    // 공개 배지 표시
    showPublicBadge() {
        // 기존 배지 제거
        const existingBadge = document.querySelector('.public-badge');
        if (existingBadge) existingBadge.remove();

        const nameDisplay = document.getElementById('currentNotebookName');
        if (nameDisplay && !document.querySelector('.public-badge')) {
            const badge = document.createElement('div');
            badge.className = 'public-badge';
            badge.innerHTML = `
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M5 9l2-2 2 2m-4 0l2-2 2-2"/>
                </svg>
                <span>공개</span>
            `;
            nameDisplay.parentNode.appendChild(badge);
        }
    }

    // Update URL when notebook is selected
    updateURL(notebookId) {
        const newURL = `/notes/${notebookId}`;
        if (window.location.pathname === newURL) {
            return;
        }
        window.history.pushState({ notebookId }, '', newURL);
    }

    async loadConfig() {
        // Config loading - no longer needed, all features enabled
    }

    applyConfig() {
        // All features enabled by default, no config to apply
    }

    // Load infograph styles from API
    async loadInfographStyles() {
        if (this.infographStylesLoaded) return;

        try {
            const response = await this.api('/v2/infograph/styles');
            this.infographStyles = response.styles || [];
            this.infographStylesLoaded = true;
            debugLog(`[InfographStyles] Loaded ${this.infographStyles.length} styles`);
        } catch (error) {
            console.warn('[InfographStyles] 스타일을 불러오지 못했습니다:', error);
            // Use fallback styles
            this.infographStyles = [
                { id: 'craft-handmade', name: '손그림 종이공예 스타일', description: '손그림과 종이공예 미학, 따뜻하고 유기적인 느낌' },
                { id: 'cyberpunk-neon', name: '사이버펑크 네온 스타일', description: '어두운 배경의 네온 발광 효과와 미래지향적 미학' },
                { id: 'kawaii', name: '일본풍 귀여운 스타일', description: '일본식 귀여운 스타일, 큰 눈과 부드러운 색감' },
                { id: 'technical-schematic', name: '공학 청사진 스타일', description: '공학 도면 느낌의 정밀한 기하학적 선' },
            ];
            this.infographStylesLoaded = true;
        }
    }

    // Toggle infograph style dropdown
    toggleInfographStyleDropdown() {
        const dropdown = document.getElementById('infographStyleDropdown');
        if (!dropdown) return;

        const isVisible = dropdown.style.display !== 'none';
        if (isVisible) {
            this.hideInfographStyleDropdown();
        } else {
            this.showInfographStyleDropdown();
        }
    }

    // Show infograph style dropdown
    async showInfographStyleDropdown() {
        const dropdown = document.getElementById('infographStyleDropdown');
        const list = document.getElementById('infographStyleList');

        if (!dropdown || !list) return;

        // Load styles if not loaded
        await this.loadInfographStyles();

        // Render styles
        list.innerHTML = this.infographStyles.map(style => `
            <div class="style-item ${this.selectedInfographStyle === style.id ? 'selected' : ''}" data-style-id="${style.id}">
                <div class="style-item-name">
                    ${this.selectedInfographStyle === style.id ? '<span class="check-icon">✓</span>' : ''}
                    ${style.name}
                </div>
                <div class="style-item-desc">${style.description}</div>
            </div>
        `).join('');

        // Add "Default" option at top
        const defaultItem = document.createElement('div');
        defaultItem.className = `style-item ${this.selectedInfographStyle === null ? 'selected' : ''}`;
        defaultItem.dataset.styleId = '';
        defaultItem.innerHTML = `
            <div class="style-item-name">
                ${this.selectedInfographStyle === null ? '<span class="check-icon">✓</span>' : ''}
                기본 스타일
            </div>
            <div class="style-item-desc">시스템 기본 손그림 종이공예 스타일을 사용합니다</div>
        `;
        list.prepend(defaultItem);

        // Bind click events
        list.querySelectorAll('.style-item').forEach(item => {
            item.addEventListener('click', () => {
                const styleId = item.dataset.styleId || null;
                this.selectInfographStyle(styleId);
            });
        });

        dropdown.style.display = 'flex';
    }

    // Hide infograph style dropdown
    hideInfographStyleDropdown() {
        const dropdown = document.getElementById('infographStyleDropdown');
        if (dropdown) {
            dropdown.style.display = 'none';
        }
    }

    // Select an infograph style and trigger generation
    selectInfographStyle(styleId) {
        this.selectedInfographStyle = styleId || null;
        this.hideInfographStyleDropdown();

        // Update the style picker button to show selected style
        const stylePickerBtn = document.querySelector('.style-picker-btn');
        if (stylePickerBtn) {
            if (styleId) {
                const style = this.infographStyles.find(s => s.id === styleId);
                stylePickerBtn.title = `스타일: ${style ? style.name : styleId}`;
            } else {
                stylePickerBtn.title = '스타일 선택';
            }
        }

        // Auto-trigger infograph generation
        if (this.currentNotebook) {
            const infographCard = document.querySelector('.transform-card[data-type="infograph"]');
            if (infographCard) {
                this.handleTransform('infograph', infographCard);
            }
        }
    }

    initResizers() {
        const resizerLeft = document.getElementById('resizerLeft');
        const resizerRight = document.getElementById('resizerRight');
        const grid = document.querySelector('.main-grid');

        if (!resizerLeft || !resizerRight) return;

        let isDragging = false;
        let currentResizer = null;

        const startDragging = (e, resizer) => {
            isDragging = true;
            currentResizer = resizer;
            resizer.classList.add('dragging');
            document.body.style.cursor = 'col-resize';
            e.preventDefault();
        };

        const stopDragging = () => {
            if (!isDragging) return;
            isDragging = false;
            currentResizer.classList.remove('dragging');
            document.body.style.cursor = '';
            currentResizer = null;
        };

        const drag = (e) => {
            if (!isDragging) return;

            const gridRect = grid.getBoundingClientRect();
            if (currentResizer === resizerLeft) {
                const width = e.clientX - gridRect.left;
                if (width > 150 && width < 600) {
                    grid.style.setProperty('--left-width', `${width}px`);
                }
            } else if (currentResizer === resizerRight) {
                const width = gridRect.right - e.clientX;
                if (width > 200 && width < 600) {
                    grid.style.setProperty('--right-width', `${width}px`);
                }
            }
        };

        resizerLeft.addEventListener('mousedown', (e) => startDragging(e, resizerLeft));
        resizerRight.addEventListener('mousedown', (e) => startDragging(e, resizerRight));
        document.addEventListener('mousemove', drag);
        document.addEventListener('mouseup', stopDragging);
    }

    bindEvents() {
        const safeAddEventListener = (id, event, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener(event, handler);
        };

        safeAddEventListener('btnNewNotebook', 'click', () => this.showNewNotebookModal());
        safeAddEventListener('btnNewNotebookLanding', 'click', () => this.showNewNotebookModal());
        safeAddEventListener('btnShareNotebook', 'click', () => {
            if (this.currentNotebook) {
                this.showShareDialog(this.currentNotebook);
            }
        });

        // Share modal events
        safeAddEventListener('btnCloseShareModal', 'click', () => this.closeShareModal());
        safeAddEventListener('btnCancelShare', 'click', () => this.closeShareModal());
        safeAddEventListener('btnCopyLink', 'click', () => this.copyShareLink());
        safeAddEventListener('btnToggleShare', 'click', () => this.toggleShareFromModal());

        // Auth events
        safeAddEventListener('btnLogin', 'click', () => this.handleLogin());
        safeAddEventListener('btnLogout', 'click', () => this.handleLogout());
        safeAddEventListener('btnLoginWorkspace', 'click', () => this.handleLogin());
        safeAddEventListener('btnLogoutWorkspace', 'click', () => this.handleLogout());

        safeAddEventListener('btnBackToList', 'click', () => this.handleBackToList());
        safeAddEventListener('btnToggleRight', 'click', () => this.toggleRightPanel());
        safeAddEventListener('btnToggleLeft', 'click', () => this.toggleLeftPanel());
        safeAddEventListener('btnShowNotesDetails', 'click', () => this.showNotesListTab());
        safeAddEventListener('btnCloseNotesList', 'click', (e) => {
            e.stopPropagation();
            this.closeNotesListTab();
        });
        safeAddEventListener('btnCloseNote', 'click', (e) => {
            e.stopPropagation();
            this.closeNoteTab();
        });

        // Panel tabs
        document.querySelectorAll('.tab-btn').forEach(tab => {
            tab.addEventListener('click', () => {
                this.switchPanelTab(tab.dataset.tab);
            });
        });
        
        safeAddEventListener('newNotebookForm', 'submit', (e) => this.handleCreateNotebook(e));
        safeAddEventListener('btnCloseNotebookModal', 'click', () => this.closeModals());
        safeAddEventListener('btnCancelNotebook', 'click', () => this.closeModals());

        safeAddEventListener('btnAddSource', 'click', () => this.showAddSourceModal());
        safeAddEventListener('btnCloseSourceModal', 'click', () => this.closeModals());
        const dropZone = document.getElementById('dropZone');
        if (dropZone) {
            dropZone.addEventListener('click', () => document.getElementById('fileInput').click());
            dropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropZone.classList.add('drag-over');
            });
            dropZone.addEventListener('dragleave', () => {
                dropZone.classList.remove('drag-over');
            });
            dropZone.addEventListener('drop', (e) => this.handleDrop(e));
        }
        
        safeAddEventListener('fileInput', 'change', (e) => this.handleFileUpload(e));
        safeAddEventListener('textSourceForm', 'submit', (e) => this.handleTextSource(e));
        safeAddEventListener('urlSourceForm', 'submit', (e) => this.handleURLSource(e));
        safeAddEventListener('btnCancelText', 'click', () => this.closeModals());
        safeAddEventListener('btnCancelURL', 'click', () => this.closeModals());

        document.querySelectorAll('.source-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.source-tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.source-content').forEach(c => c.classList.remove('active'));
                tab.classList.add('active');
                const targetId = `source${tab.dataset.source.charAt(0).toUpperCase() + tab.dataset.source.slice(1)}`;
                const target = document.getElementById(targetId);
                if (target) target.classList.add('active');
            });
        });

        document.querySelectorAll('.transform-card').forEach(card => {
            card.addEventListener('click', (e) => {
                // Check if the click is on the style picker button
                if (e.target.closest('.style-picker-btn')) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.toggleInfographStyleDropdown();
                    return;
                }
                e.preventDefault();
                this.handleTransform(card.dataset.type, card);
            });
        });

        // Style dropdown close button
        const styleDropdownClose = document.querySelector('.style-dropdown-close');
        if (styleDropdownClose) {
            styleDropdownClose.addEventListener('click', () => {
                this.hideInfographStyleDropdown();
            });
        }

        // Close style dropdown when clicking outside
        document.addEventListener('click', (e) => {
            const dropdown = document.getElementById('infographStyleDropdown');
            const stylePickerBtn = document.querySelector('.style-picker-btn');
            if (dropdown && dropdown.style.display !== 'none') {
                if (!dropdown.contains(e.target) && !stylePickerBtn?.contains(e.target)) {
                    this.hideInfographStyleDropdown();
                }
            }
        });

        safeAddEventListener('btnCustomTransform', 'click', (e) => {
            this.handleTransform('custom', e.currentTarget);
        });

        safeAddEventListener('chatForm', 'submit', (e) => this.handleChat(e));

        // Chat sessions management
        safeAddEventListener('btnSaveChatSession', 'click', () => this.saveCurrentSession());
        safeAddEventListener('btnNewChatSession', 'click', () => this.handleNewChatSession());
        safeAddEventListener('btnClearSessions', 'click', () => this.handleClearSessions());

        safeAddEventListener('modalOverlay', 'click', (e) => {
            if (e.target.id === 'modalOverlay') {
                this.closeModals();
            }
        });

        // Handle browser back/forward buttons
        window.addEventListener('popstate', async () => {
            const publicToken = this.getPublicNotebookTokenFromURL();
            if (publicToken) {
                await this.loadPublicNotebook(publicToken);
                return;
            }

            const notebookId = this.getNotebookIdFromURL();
            if (notebookId) {
                await this.openNotebookFromURL(notebookId);
                return;
            }

            if (window.location.pathname === '/') {
                this.switchView('landing', { updateHistory: false });
            }
        });
    }

    // API 메서드
    async api(endpoint, options = {}) {
        const timeout = options.timeout || 300000; // 기본 300초
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeout);

        const defaults = {
            cache: 'no-store',
            signal: controller.signal
        };

        // Set Content-Type header (but not for FormData - let browser set it)
        if (!(options.body instanceof FormData)) {
            defaults.headers = {
                'Content-Type': 'application/json',
            };
        } else {
            defaults.headers = {};
        }

        if (this.token) {
            defaults.headers['Authorization'] = `Bearer ${this.token}`;
        }

        let url = `${this.apiBase}${endpoint}`;
        if (!options.method || options.method === 'GET') {
            const separator = url.includes('?') ? '&' : '?';
            url += `${separator}_t=${Date.now()}`;
        }

        try {
            const response = await fetch(url, { ...defaults, ...options });
            clearTimeout(id);

            if (!response.ok) {
                const error = await response.json().catch(() => ({ error: '요청 실패' }));
                const requestError = new Error(error.error || '요청 실패');
                requestError.status = response.status;
                throw requestError;
            }

            if (response.status === 204) {
                return null;
            }

            return response.json();
        } catch (error) {
            clearTimeout(id);
            if (error.name === 'AbortError') {
                throw new Error('요청 시간이 초과되었습니다. 잠시 후 다시 시도하세요');
            }
            throw error;
        }
    }

    // Auth Methods
    async initAuth() {
        if (!this.token) {
            this.updateAuthUI();
            return;
        }

        try {
            const user = await this.api('/auth/me');
            this.currentUser = user;
            this.updateAuthUI();
        } catch (error) {
            console.warn('Auth check failed:', error);
            this.handleLogout();
        }
    }

    getUserAvatarSrc(user) {
        if (user?.avatar_url) {
            return user.avatar_url;
        }

        const label = (user?.name || user?.email || 'U').trim();
        const initial = Array.from(label)[0] || 'U';
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
                <rect width="64" height="64" rx="32" fill="#1f2937"></rect>
                <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle"
                    font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#f9fafb">${initial.toUpperCase()}</text>
            </svg>
        `;

        return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    }

    getLoginProviderName(provider) {
        const providerNames = {
            local: 'ID/PW',
            test: '테스트 계정',
            github: 'GitHub',
            google: 'Google'
        };
        return providerNames[provider] || provider;
    }

    setLoginModalError(message = '') {
        const errorEl = document.getElementById('loginError');
        if (!errorEl) return;

        errorEl.textContent = message;
        errorEl.classList.toggle('hidden', !message);
    }

    async applyLoginState(data, statusMessage) {
        this.token = data.token;
        this.currentUser = data.user;
        localStorage.setItem('token', this.token);
        document.cookie = `token=${this.token}; path=/; SameSite=Lax`;

        await this.initAuth();

        if (!this.currentPublicToken) {
            await this.loadNotebooks();
        }

        this.closeLoginModal();

        if (statusMessage) {
            this.setStatus(statusMessage);
        }
    }

    updateAuthUI() {
        // Landing page auth UI
        const authContainer = document.getElementById('authContainer');
        const btnLogin = document.getElementById('btnLogin');
        const userProfile = document.getElementById('userProfile');
        const userAvatar = document.getElementById('userAvatar');
        const userName = document.getElementById('userName');

        // Workspace auth UI
        const btnLoginWorkspace = document.getElementById('btnLoginWorkspace');
        const userProfileWorkspace = document.getElementById('userProfileWorkspace');
        const userAvatarWorkspace = document.getElementById('userAvatarWorkspace');
        const userNameWorkspace = document.getElementById('userNameWorkspace');

        if (this.currentUser) {
            const providerName = this.getLoginProviderName(this.currentUser.provider);
            const hashIdDisplay = this.currentUser.hash_id ? `사용자ID: ${this.currentUser.hash_id}\n` : '';
            const accountLabel = this.currentUser.provider === 'local' ? 'ID' : '계정';
            const accountValue = this.currentUser.email || this.currentUser.name || '-';
            const tooltipText = `로그인 방식: ${providerName}\n${hashIdDisplay}${accountLabel}: ${accountValue}`;
            const avatarSrc = this.getUserAvatarSrc(this.currentUser);

            // Update landing page
            if (btnLogin) btnLogin.classList.add('hidden');
            if (userProfile) userProfile.classList.remove('hidden');
            if (userAvatar) {
                userAvatar.src = avatarSrc;
                userAvatar.title = tooltipText;
            }
            if (userName) userName.textContent = this.currentUser.name;

            // Update workspace
            if (btnLoginWorkspace) btnLoginWorkspace.classList.add('hidden');
            if (userProfileWorkspace) userProfileWorkspace.classList.remove('hidden');
            if (userAvatarWorkspace) {
                userAvatarWorkspace.src = avatarSrc;
                userAvatarWorkspace.title = tooltipText;
            }
            if (userNameWorkspace) userNameWorkspace.textContent = this.currentUser.name;
        } else {
            // Update landing page
            if (btnLogin) btnLogin.classList.remove('hidden');
            if (userProfile) userProfile.classList.add('hidden');

            // Update workspace
            if (btnLoginWorkspace) btnLoginWorkspace.classList.remove('hidden');
            if (userProfileWorkspace) userProfileWorkspace.classList.add('hidden');
        }
    }

    handleLogin() {
        // Show login modal
        this.showLoginModal();
    }

    showLoginModal() {
        // Create or get existing modal
        let modal = document.getElementById('loginModal');
        if (!modal) {
            // Create modal dynamically
            modal = document.createElement('div');
            modal.id = 'loginModal';
            modal.className = 'login-modal';
            modal.innerHTML = `
                <div class="login-modal-content">
                    <div class="login-modal-header">
                        <h3>로그인</h3>
                        <button class="btn-close-login" id="btnCloseLoginModal">×</button>
                    </div>
                    <div class="login-modal-body">
                        <p class="login-modal-copy">등록된 로컬 계정의 아이디와 비밀번호를 입력하세요.</p>
                        <form id="loginForm" class="login-form">
                            <label class="login-field">
                                <span>아이디</span>
                                <input id="loginId" type="text" autocomplete="username" placeholder="아이디" />
                            </label>
                            <label class="login-field">
                                <span>비밀번호</span>
                                <input id="loginPassword" type="password" autocomplete="current-password" placeholder="비밀번호" />
                            </label>
                            <div id="loginError" class="login-error hidden"></div>
                            <button type="submit" class="btn-login-submit" id="btnSubmitLogin">로그인</button>
                        </form>
                        <button class="btn-login-provider btn-test-login" id="btnLoginTest" style="display: none;">
                            <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M8 0C3.58 0 0 3.58 0 8s3.58 8 8 8 8-3.58 8-8-3.58-8-8-8zm1 12H7V7h2v5zm0-6H7V4h2v2z"/>
                            </svg>
                            테스트 계정 로그인
                        </button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);

            // Add event listeners
            document.getElementById('btnCloseLoginModal').addEventListener('click', () => {
                this.closeLoginModal();
            });
            document.getElementById('loginForm').addEventListener('submit', (event) => {
                event.preventDefault();
                this.loginWithCredentials();
            });
            document.getElementById('btnLoginTest').addEventListener('click', () => {
                this.loginWithTestAccount();
            });
            modal.addEventListener('click', (event) => {
                if (event.target === modal) {
                    this.closeLoginModal();
                }
            });
        }

        const loginIdInput = document.getElementById('loginId');
        const passwordInput = document.getElementById('loginPassword');
        if (loginIdInput) loginIdInput.value = '';
        if (passwordInput) passwordInput.value = '';
        this.setLoginModalError('');

        // Check if test mode is enabled and show test login button
        this.checkTestMode().then(enabled => {
            const testBtn = document.getElementById('btnLoginTest');
            if (testBtn) {
                testBtn.style.display = enabled ? 'flex' : 'none';
            }
        });

        modal.classList.add('active');
        requestAnimationFrame(() => loginIdInput?.focus());
    }

    async checkTestMode() {
        try {
            const response = await fetch('/auth/test-mode');
            if (response.ok) {
                const data = await response.json();
                return data.enabled || false;
            }
        } catch (error) {
            console.warn('테스트 모드를 확인하지 못했습니다:', error);
        }
        return false;
    }

    async loginWithCredentials() {
        const loginIdInput = document.getElementById('loginId');
        const passwordInput = document.getElementById('loginPassword');
        const submitButton = document.getElementById('btnSubmitLogin');

        const loginId = loginIdInput?.value?.trim() || '';
        const password = passwordInput?.value || '';

        if (!loginId || !password) {
            this.setLoginModalError('아이디와 비밀번호를 모두 입력하세요.');
            return;
        }

        this.setLoginModalError('');

        if (submitButton) {
            submitButton.disabled = true;
            submitButton.textContent = '로그인 중...';
        }

        try {
            const response = await fetch('/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: loginId,
                    password
                })
            });

            if (!response.ok) {
                const error = await response.json().catch(() => ({}));
                throw new Error(error.error || '로그인에 실패했습니다.');
            }

            const data = await response.json();
            await this.applyLoginState(data, '로그인되었습니다');
        } catch (error) {
            console.error('로컬 로그인 실패:', error);
            this.setLoginModalError(error.message);
        } finally {
            if (submitButton) {
                submitButton.disabled = false;
                submitButton.textContent = '로그인';
            }
        }
    }

    async loginWithTestAccount() {
        const testButton = document.getElementById('btnLoginTest');
        this.setLoginModalError('');

        if (testButton) {
            testButton.disabled = true;
        }

        try {
            const response = await fetch('/auth/test-login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || '테스트 로그인에 실패했습니다');
            }

            const data = await response.json();
            await this.applyLoginState(data, '테스트 계정으로 로그인되었습니다');
        } catch (error) {
            console.error('테스트 로그인 실패:', error);
            this.setLoginModalError('테스트 로그인 실패: ' + error.message);
        } finally {
            if (testButton) {
                testButton.disabled = false;
            }
        }
    }

    closeLoginModal() {
        const modal = document.getElementById('loginModal');
        if (modal) {
            modal.classList.remove('active');
        }
        const passwordInput = document.getElementById('loginPassword');
        if (passwordInput) {
            passwordInput.value = '';
        }
        this.setLoginModalError('');
    }

    handleLogout() {
        this.token = null;
        this.currentUser = null;
        localStorage.removeItem('token');

        // Also remove token cookie
        document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';

        // Clear cache
        this.cache.delete('notebooks');

        this.updateAuthUI();

        // Clear data
        this.notebooks = [];
        this.renderNotebooks();
        this.switchView('landing');
    }

    // 노트북 메서드
    async loadNotebooks() {
        // Always load public notebooks showcase (regardless of private notebooks)
        await this.loadPublicNotebooksShowcase();

        try {
            // 먼저 캐시에서 조회 시도
            const cached = this.cache.get('notebooks');
            if (cached) {
                this.notebooks = cached;
                this.renderNotebooks();
                this.updateFooter();
            }

            // 서버에서 최신 데이터 가져오기（(통계 포함)
            const notebooks = await this.api('/notebooks/stats');
            this.notebooks = notebooks;

            // 캐시 업데이트
            this.cache.set('notebooks', notebooks);

            this.renderNotebooks();
            this.updateFooter();
        } catch (error) {
            // 401 Unauthorized is expected for non-logged-in users, don't show error
            if (error.status === 401) {
                console.warn('사용자가 로그인하지 않아 개인 노트북 불러오기를 건너뜁니다');
            } else {
                this.showError('노트북을 불러오는 중 오류가 발생했습니다');
            }
        }
    }

    renderNotebooks() {
        this.renderNotebookCards();
        this.loadPublicNotebooksShowcase();
    }

    renderNotebookCards() {
        const container = document.getElementById('notebookGridLanding');
        const template = document.getElementById('notebookCardTemplate');
        const meta = document.getElementById('landingNotebookMeta');

        container.innerHTML = '';
        container.classList.toggle('notebook-grid-compact', this.notebooks.length <= 2);
        if (meta) {
            meta.textContent = `${this.notebooks.length}개의 노트북`;
        }

        if (this.notebooks.length === 0) {
            const emptyTitle = this.currentUser ? '첫 번째 리서치 스튜디오를 열어 보세요' : '로그인하고 개인 노트북을 시작하세요';
            const emptyHint = this.currentUser
                ? '자료를 모으고 질문하고 결과물로 전환할 작업 공간을 만듭니다.'
                : '로그인하면 내 노트북을 저장하고 이어서 작업할 수 있습니다.';
            const actionLabel = this.currentUser ? '첫 노트북 만들기' : '로그인하고 시작';
            container.innerHTML = `
                <div class="empty-state">
                    <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M20 17h17a5 5 0 0 1 5 5v20H25a5 5 0 0 0-5 5z"/>
                        <path d="M20 17a5 5 0 0 0-5 5v25a5 5 0 0 1 5-5h22"/>
                        <path d="M28 27h12"/>
                        <path d="M28 34h15"/>
                    </svg>
                    <p>${emptyTitle}</p>
                    <p class="empty-hint">${emptyHint}</p>
                    <button class="btn-primary" onclick="app.showNewNotebookModal()">${actionLabel}</button>
                </div>
            `;
            return;
        }

        this.notebooks.forEach((nb, index) => {
            const clone = template.content.cloneNode(true);
            const card = clone.querySelector('.notebook-card');

            card.dataset.id = nb.id;
            card.dataset.tone = this.getVisualTone(index);
            card.classList.toggle('is-public', Boolean(nb.is_public));
            card.querySelector('.notebook-card-kicker').textContent = nb.is_public ? 'PUBLIC NOTEBOOK' : 'PRIVATE NOTEBOOK';
            card.querySelector('.notebook-card-name').textContent = nb.name;
            card.querySelector('.notebook-card-desc').textContent = nb.description || '자료와 생각을 유기적으로 엮는 작업 노트북';

            // API에서 가져온 통계를 직접 사용
            card.querySelector('.stat-sources').textContent = `${nb.source_count || 0} 자료`;
            card.querySelector('.stat-notes').textContent = `${nb.note_count || 0} 노트`;
            card.querySelector('.stat-date').textContent = this.formatDate(nb.created_at);

            // 공유 버튼 상태 업데이트
            const shareCardBtn = clone.querySelector('.btn-share-card');
            if (shareCardBtn) {
                if (nb.is_public) {
                    shareCardBtn.classList.add('active');
                    shareCardBtn.setAttribute('title', '공개됨');
                } else {
                    shareCardBtn.classList.remove('active');
                    shareCardBtn.setAttribute('title', '공유');
                }

                // Share button event
                shareCardBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.showShareDialog(nb);
                });
            }

            card.addEventListener('click', (e) => {
                if (!e.target.closest('.btn-delete-card') && !e.target.closest('.btn-share-card')) {
                    this.selectNotebook(nb.id);
                }
            });

            const deleteCardBtn = card.querySelector('.btn-delete-card');
            deleteCardBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (confirm('이 노트북을 삭제하시겠습니까?')) {
                    this.deleteNotebook(nb.id);
                }
            });

            container.appendChild(clone);
        });

        if (this.currentUser) {
            const createTile = document.createElement('button');
            createTile.type = 'button';
            createTile.className = 'notebook-grid-action';
            createTile.innerHTML = `
                <span class="notebook-grid-action-mark" aria-hidden="true">+</span>
                <strong>새 노트북 만들기</strong>
                <p>새 작업 공간을 열고 자료 수집부터 바로 시작합니다.</p>
            `;
            createTile.addEventListener('click', () => this.showNewNotebookModal());
            container.appendChild(createTile);
        }
    }

    // Load and render public notebooks showcase
    async loadPublicNotebooksShowcase() {
        // Prevent duplicate calls
        if (this._publicNotebooksLoaded) return;
        this._publicNotebooksLoaded = true;

        try {
            const response = await fetch('/public/notebooks');
            if (!response.ok) return;

            const notebooks = await response.json();
            this.renderPublicNotebooksShowcase(notebooks);
        } catch (error) {
            console.error('공개 노트북 쇼케이스를 불러오는 중 오류가 발생했습니다:', error);
        }
    }

    // Cache to avoid duplicate calls
    _publicNotebooksLoaded = false;

    renderPublicNotebooksShowcase(notebooks) {
        const container = document.getElementById('publicShowcase');
        const grid = document.getElementById('publicShowcaseGrid');

        if (!container || !grid) return;

        grid.innerHTML = '';

        if (notebooks.length === 0) {
            container.style.display = 'none';
            return;
        }

        container.style.display = 'block';

        notebooks.forEach((nb, index) => {
            const card = document.createElement('a');
            card.className = 'public-showcase-card';
            card.href = `/public/${nb.public_token}`;
            card.dataset.tone = this.getVisualTone(index + 1);

            // Generate background style if cover image exists
            if (nb.cover_image_url) {
                card.style.backgroundImage = `url('${nb.cover_image_url}')`;
                card.style.backgroundSize = 'cover';
                card.style.backgroundPosition = 'center';
                card.classList.add('has-cover-image');
            }

            card.innerHTML = `
                <div class="public-showcase-card-content">
                    <div class="public-showcase-card-badge">
                        ${this.getArchiveBadgeIcon()}
                        OPEN ARCHIVE
                    </div>
                    <h3 class="public-showcase-card-title">${this.escapeHtml(nb.name)}</h3>
                    <p class="public-showcase-card-desc">${this.escapeHtml(nb.description || '커뮤니티가 공개한 리서치 노트북')}</p>
                    <div class="public-showcase-card-footer">
                        <div class="public-showcase-card-stats">
                            <span>${nb.source_count || 0} 자료</span>
                            <span>${nb.note_count || 0} 노트</span>
                        </div>
                        <div class="public-showcase-card-meta">
                            <span class="public-showcase-card-date">${this.formatDate(nb.created_at)}</span>
                            <span class="public-showcase-card-cta">열어보기</span>
                        </div>
                    </div>
                </div>
            `;

            grid.appendChild(card);
        });
    }

    switchView(view, options = {}) {
        const landing = document.getElementById('landingPage');
        const workspace = document.getElementById('workspaceContainer');
        const header = document.querySelector('.app-header');
        document.body.dataset.view = view === 'workspace' ? 'workspace' : 'landing';

        if (view === 'workspace') {
            landing.classList.add('hidden');
            workspace.classList.remove('hidden');
            header.classList.add('hidden');
        } else {
            landing.classList.remove('hidden');
            workspace.classList.add('hidden');
            header.classList.remove('hidden');
            this.currentNotebook = null;
            this.renderNotebookCards();
            this.setStatus('라이브러리 준비 완료');
            this.updateFooter();
            // Update URL to root when returning to landing page
            if (options.updateHistory !== false && window.location.pathname !== '/') {
                window.history.pushState({}, '', '/');
            }
        }
    }

    toggleRightPanel() {
        const grid = document.querySelector('.main-grid');
        grid.classList.toggle('right-collapsed');
    }

    toggleLeftPanel() {
        const grid = document.querySelector('.main-grid');
        grid.classList.toggle('left-collapsed');
    }

    switchPanelTab(tab) {
        // Update tab buttons
        document.querySelectorAll('.tab-btn').forEach(t => {
            t.classList.toggle('active', t.dataset.tab === tab);
        });

        // Hide all resource preview containers
        document.querySelectorAll('.resource-preview-container').forEach(el => {
            el.style.display = 'none';
        });

        // Update content visibility
        const chatMessages = document.getElementById('chatMessages');
        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        const noteViewContainer = document.querySelector('.note-view-container');
        const notesDetailsView = document.querySelector('.notes-details-view');
        const sessionsPanel = document.getElementById('chatSessionsPanel');

        // Reset chatMessages to use CSS default (remove inline style)
        if (chatMessages) {
            chatMessages.style.display = '';
        }

        if (tab === 'note') {
            chatWrapper.style.display = 'none';
            if (sessionsPanel) sessionsPanel.classList.add('hidden');
            if (notesDetailsView) notesDetailsView.style.display = 'none';
            if (noteViewContainer) {
                noteViewContainer.style.display = 'flex';
            }
        } else if (tab === 'chat') {
            chatWrapper.style.display = 'flex';
            if (sessionsPanel) sessionsPanel.classList.add('hidden');
            if (notesDetailsView) notesDetailsView.style.display = 'none';
            if (noteViewContainer) {
                noteViewContainer.style.display = 'none';
            }
        } else if (tab === 'sessions') {
            // Show sessions panel, hide chat messages
            chatWrapper.style.display = 'flex';
            if (chatMessages) chatMessages.style.display = 'none';
            if (sessionsPanel) {
                sessionsPanel.classList.remove('hidden');
                // Load sessions when tab is shown
                this.loadChatSessions();
            }
            if (notesDetailsView) notesDetailsView.style.display = 'none';
            if (noteViewContainer) noteViewContainer.style.display = 'none';
        } else if (tab === 'notes_list') {
            chatWrapper.style.display = 'none';
            if (sessionsPanel) sessionsPanel.classList.add('hidden');
            if (noteViewContainer) noteViewContainer.style.display = 'none';
            if (notesDetailsView) {
                notesDetailsView.style.display = 'flex';
                // Only render if not in public mode (public mode already has data loaded)
                if (!this.currentPublicToken) {
                    this.renderNotesCompactGrid();
                }
            }
        } else if (tab.toString().startsWith('resource_')) {
            // Handle resource preview tabs
            chatWrapper.style.display = 'none';
            if (notesDetailsView) notesDetailsView.style.display = 'none';
            if (noteViewContainer) noteViewContainer.style.display = 'none';

            const resourceContainer = document.querySelector(`.resource-preview-container[data-tab-id="${tab}"]`);
            if (resourceContainer) {
                resourceContainer.style.display = 'flex';
            }
        }
    }

    async showNotesListTab() {
        const tabBtn = document.getElementById('tabBtnNotesList');
        tabBtn.classList.remove('hidden');

        // Ensure notesDetailsView container exists
        let notesDetailsView = document.querySelector('.notes-details-view');
        if (!notesDetailsView) {
            const chatWrapper = document.querySelector('.chat-messages-wrapper');
            notesDetailsView = document.createElement('div');
            notesDetailsView.className = 'notes-details-view';
            notesDetailsView.innerHTML = '<div class="notes-compact-grid"></div>';
            chatWrapper.insertAdjacentElement('afterend', notesDetailsView);
        }

        this.switchPanelTab('notes_list');
    }

    closeNotesListTab() {
        const tabBtn = document.getElementById('tabBtnNotesList');
        tabBtn.classList.add('hidden');
        
        const notesDetailsView = document.querySelector('.notes-details-view');
        if (notesDetailsView) notesDetailsView.style.display = 'none';
        
        if (tabBtn.classList.contains('active')) {
            this.switchPanelTab('chat');
        }
    }

    closeNoteTab() {
        const noteViewContainer = document.querySelector('.note-view-container');
        if (noteViewContainer) noteViewContainer.remove();
        
        const tabBtnNote = document.getElementById('tabBtnNote');
        if (tabBtnNote) tabBtnNote.style.display = 'none';

        this.switchPanelTab('chat');
    }

    async renderNotesCompactGrid() {
        if (!this.currentNotebook) return;

        const container = document.querySelector('.notes-compact-grid');
        if (!container) return;

        try {
            const notes = await this.api(`/notebooks/${this.currentNotebook.id}/notes`);
            if (!notes.length) {
                container.innerHTML = `
                    <div class="notes-empty-state">
                        <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M16 6 L36 6 L40 10 L40 50 L16 50 Z"/>
                            <polyline points="36,6 36,10 40,10"/>
                        </svg>
                        <h3>노트가 없습니다</h3>
                        <p>자료를 변환하면 이 공간에 노트가 카드 형태로 표시됩니다.</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = '';

            notes.forEach((note, index) => {
                const card = document.createElement('div');
                card.className = 'compact-note-card';
                card.dataset.noteId = note.id;
                card.dataset.type = note.type;
                card.dataset.tone = this.getVisualTone(index);

                const plainText = note.content
                    .replace(/^#+\s+/gm, '')
                    .replace(/\*\*/g, '')
                    .replace(/\*/g, '')
                    .replace(/`/g, '')
                    .replace(/\n+/g, ' ')
                    .trim();

                card.innerHTML = `
                    <button class="btn-delete-compact-note" title="삭제노트">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M4.5 4.5L9.5 9.5M9.5 4.5L4.5 9.5"/>
                        </svg>
                    </button>
                    <div class="note-type">${this.escapeHtml(this.noteTypeNameMap[note.type] || note.type)}</div>
                    <h4 class="note-title">${this.escapeHtml(note.title)}</h4>
                    <p class="note-preview">${this.escapeHtml(plainText)}</p>
                    <div class="note-footer">
                        <span>${this.formatDate(note.created_at)}</span>
                        <span>${note.source_ids?.length || 0} 자료</span>
                    </div>
                `;

                // Delete button event
                const deleteBtn = card.querySelector('.btn-delete-compact-note');
                deleteBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (confirm('이 노트를 삭제하시겠습니까?')) {
                        this.deleteNote(note.id);
                    }
                });

                card.addEventListener('click', () => this.viewNote(note));
                container.appendChild(card);
            });
        } catch (error) {
            console.error('그리드용 노트를 불러오는 중 오류가 발생했습니다:', error);
        }
    }

    // Render notes compact grid for public notebooks (without API call)
    async renderNotesCompactGridPublic(notes) {
        const container = document.querySelector('.notes-compact-grid');
        if (!container) return;

        if (!notes.length) {
            container.innerHTML = `
                <div class="notes-empty-state">
                    <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M16 6 L36 6 L40 10 L40 50 L16 50 Z"/>
                        <polyline points="36,6 36,10 40,10"/>
                    </svg>
                    <h3>노트가 없습니다</h3>
                    <p>이 공개 노트북에는 아직 노트가 생성되지 않았습니다.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = '';

        notes.forEach((note, index) => {
            const card = document.createElement('div');
            card.className = 'compact-note-card';
            card.dataset.type = note.type;
            card.dataset.tone = this.getVisualTone(index + 1);

            const plainText = note.content
                .replace(/^#+\s+/gm, '')
                .replace(/\*\*/g, '')
                .replace(/\*/g, '')
                .replace(/`/g, '')
                .replace(/\n+/g, ' ')
                .trim();

            card.innerHTML = `
                <div class="note-type">${this.escapeHtml(this.noteTypeNameMap[note.type] || note.type)}</div>
                <h4 class="note-title">${this.escapeHtml(note.title)}</h4>
                <p class="note-preview">${this.escapeHtml(plainText)}</p>
                <div class="note-footer">
                    <span>${this.formatDate(note.created_at)}</span>
                    <span>${note.source_ids?.length || 0} 자료</span>
                </div>
            `;

            card.addEventListener('click', () => this.viewNote(note));
            container.appendChild(card);
        });
    }

    async selectNotebook(id, options = {}) {
        this.currentNotebook = this.notebooks.find(nb => nb.id === id);
        if (!this.currentNotebook) {
            this.showWarn('선택한 노트북을 찾지 못했습니다');
            return;
        }
        this.currentPublicToken = null;  // Clear public token when selecting regular notebook

        const nameDisplay = document.getElementById('currentNotebookName');
        nameDisplay.textContent = this.currentNotebook.name;
        nameDisplay.classList.add('editable');

        // Update URL to /notes/:id for shareable links
        if (options.updateHistory !== false) {
            this.updateURL(id);
        }

        // 공유 버튼 상태 업데이트
        this.updateShareButtonState();

        // Exit readonly mode when switching to private notebook
        this.setReadOnlyMode(false);

        this.switchView('workspace');

        // Reset tab to notes list and remove any existing note view
        this.showNotesListTab();
        const noteView = document.querySelector('.note-view-container');
        if (noteView) noteView.remove();

        await Promise.all([
            this.loadSources(),
            this.loadNotes(),
            this.loadChatSessions()
        ]);

        this.setStatus(`현재 선택: ${this.currentNotebook.name}`);
    }

    // 공유 버튼 상태 업데이트
    updateShareButtonState() {
        const shareBtn = document.getElementById('btnShareNotebook');
        const shareText = document.getElementById('shareButtonText');
        if (!shareBtn || !this.currentNotebook) return;

        if (this.currentNotebook.is_public) {
            shareText.textContent = '공개됨';
            shareBtn.classList.add('active');
        } else {
            shareText.textContent = '공유';
            shareBtn.classList.remove('active');
        }
    }

    // 공유 다이얼로그 표시
    showShareDialog(notebook) {
        this.currentShareNotebook = notebook;
        const modal = document.getElementById('shareModal');
        const overlay = document.getElementById('modalOverlay');

        // 노트북 이름 설정
        document.getElementById('shareNotebookName').textContent = notebook.name;

        // 상태 표시 업데이트
        this.updateShareModalState(notebook);

        // 모달 표시
        modal.classList.add('active');
        overlay.classList.add('active');
    }

    // 공유 다이얼로그 상태 업데이트
    updateShareModalState(notebook) {
        const statusIcon = document.getElementById('shareStatusIcon');
        const statusText = document.getElementById('shareStatusText');
        const linkSection = document.getElementById('shareLinkSection');
        const linkInput = document.getElementById('shareLinkInput');
        const toggleBtn = document.getElementById('btnToggleShare');

        if (notebook.is_public) {
            statusIcon.className = 'status-icon public';
            statusIcon.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 9l2-2 2 2m-4 0l2-2 2-2"/></svg>';
            statusText.textContent = '노트북 공개됨';
            linkSection.style.display = 'flex';
            linkInput.value = `${window.location.origin}/public/${notebook.public_token}`;
            toggleBtn.textContent = '공개 취소';
            toggleBtn.className = 'btn-secondary';
        } else {
            statusIcon.className = 'status-icon private';
            statusIcon.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="8" height="4" rx="1"/></svg>';
            statusText.textContent = '노트북 비공개';
            linkSection.style.display = 'none';
            toggleBtn.textContent = '공개하기';
            toggleBtn.className = 'btn-primary';
        }
    }

    // 공유 다이얼로그 닫기
    closeShareModal() {
        const modal = document.getElementById('shareModal');
        const overlay = document.getElementById('modalOverlay');
        modal.classList.remove('active');
        overlay.classList.remove('active');
        this.currentShareNotebook = null;
    }

    // 공유 링크 복사
    copyShareLink() {
        const linkInput = document.getElementById('shareLinkInput');
        linkInput.select();
        linkInput.setSelectionRange(0, 99999); // For mobile devices

        navigator.clipboard.writeText(linkInput.value).then(() => {
            this.showToast('링크를 클립보드에 복사했습니다', 'success');
        }).catch(() => {
            // Fallback
            try {
                document.execCommand('copy');
                this.showToast('링크를 클립보드에 복사했습니다', 'success');
            } catch (err) {
                this.showError('복사에 실패했습니다. 직접 복사해주세요');
            }
        });
    }

    // 노트북 공개 상태 전환(다이얼로그에서 호출)
    async toggleShareFromModal() {
        if (!this.currentShareNotebook) return;

        const newPublicState = !this.currentShareNotebook.is_public;
        try {
            const result = await this.api(`/notebooks/${this.currentShareNotebook.id}/public`, {
                method: 'PUT',
                body: JSON.stringify({ is_public: newPublicState })
            });

            // 현재 노트북 업데이트
            if (this.currentNotebook && this.currentNotebook.id === this.currentShareNotebook.id) {
                this.currentNotebook = result;
                this.updateShareButtonState();
            }

            // 노트북 목록 데이터 업데이트
            const nb = this.notebooks.find(n => n.id === this.currentShareNotebook.id);
            if (nb) {
                nb.is_public = result.is_public;
                nb.public_token = result.public_token;
            }

            // 다이얼로그 상태 업데이트
            this.currentShareNotebook = result;
            this.updateShareModalState(result);

            // 노트북 목록 새로고침
            this.renderNotebooks();

            this.showToast(newPublicState ? '노트북이 공개되었습니다' : '노트북 공개를 취소했습니다', 'success');
        } catch (error) {
            this.showError(`작업 실패: ${error.message}`);
        }
    }

    initNotebookNameEditor() {
        const nameDisplay = document.getElementById('currentNotebookName');
        const nameEditor = document.getElementById('notebookNameEditor');
        const nameInput = document.getElementById('notebookNameInput');
        const saveBtn = document.getElementById('btnSaveNotebookName');
        const cancelBtn = document.getElementById('btnCancelNotebookName');

        // 더블클릭으로 편집 모드 진입
        nameDisplay.addEventListener('dblclick', () => {
            this.startEditingNotebookName();
        });

        // 저장 버튼 클릭
        saveBtn.addEventListener('click', () => {
            this.saveNotebookName();
        });

        // 취소 버튼 클릭
        cancelBtn.addEventListener('click', () => {
            this.cancelEditNotebookName();
        });

        // 입력 필드 엔터 저장
        nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                this.saveNotebookName();
            } else if (e.key === 'Escape') {
                this.cancelEditNotebookName();
            }
        });
    }

    startEditingNotebookName() {
        const nameDisplay = document.getElementById('currentNotebookName');
        const nameEditor = document.getElementById('notebookNameEditor');
        const nameInput = document.getElementById('notebookNameInput');

        nameInput.value = this.currentNotebook.name;
        nameDisplay.classList.add('hidden');
        nameEditor.classList.remove('hidden');
        nameInput.focus();
        nameInput.select();
    }

    async saveNotebookName() {
        const nameInput = document.getElementById('notebookNameInput');
        const newName = nameInput.value.trim();

        if (!newName) {
            this.showError('노트북 이름은 비워둘 수 없습니다');
            return;
        }

        if (newName === this.currentNotebook.name) {
            this.cancelEditNotebookName();
            return;
        }

        try {
            this.showLoading('저장 중...');

            const updated = await this.api(`/notebooks/${this.currentNotebook.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    name: newName,
                    description: this.currentNotebook.description
                })
            });

            // 로컬 데이터 업데이트
            this.currentNotebook.name = newName;
            this.currentNotebook.updated_at = updated.updated_at;

            // 노트북 목록 데이터 업데이트
            const nb = this.notebooks.find(n => n.id === this.currentNotebook.id);
            if (nb) {
                nb.name = newName;
                nb.updated_at = updated.updated_at;
            }

            // 캐시 무효화
            this.cache.delete('notebooks');

            // 표시 업데이트
            document.getElementById('currentNotebookName').textContent = newName;
            this.cancelEditNotebookName();
            this.hideLoading();
            this.setStatus('노트북 이름이 업데이트되었습니다');

        } catch (error) {
            this.hideLoading();
            this.showError(error.message);
        }
    }

    cancelEditNotebookName() {
        const nameDisplay = document.getElementById('currentNotebookName');
        const nameEditor = document.getElementById('notebookNameEditor');

        nameDisplay.classList.remove('hidden');
        nameEditor.classList.add('hidden');
    }

    // Initialize prompt scenarios panel
    initPromptScenariosPanel() {
        const header = document.querySelector('.prompt-scenarios-header');
        if (header) {
            header.addEventListener('click', () => this.togglePromptScenariosPanel());
        }
        this.renderPromptScenarios();
    }

    // Render prompt scenarios buttons
    renderPromptScenarios() {
        const container = document.querySelector('.prompt-scenarios-container');
        if (!container) return;

        container.innerHTML = '';
        this.promptScenarios.forEach((scenario, index) => {
            const btn = document.createElement('button');
            btn.className = 'prompt-scenario-btn';
            btn.dataset.prompt = scenario.prompt;
            btn.dataset.variant = this.getVisualTone(index);
            btn.title = scenario.display_text;
            btn.innerHTML = `
                <span class="prompt-scenario-index">${String(index + 1).padStart(2, '0')}</span>
                <span class="prompt-scenario-icon">${this.getIcon(scenario.icon)}</span>
                <span class="prompt-scenario-text">${scenario.display_text}</span>
            `;
            btn.addEventListener('click', () => this.handlePromptScenarioClick(scenario.prompt));
            container.appendChild(btn);
        });
    }

    // Handle prompt scenario button click
    handlePromptScenarioClick(prompt) {
        const chatInput = document.getElementById('chatInput');
        if (chatInput) {
            chatInput.value = prompt;
            chatInput.focus();
            // 입력 이벤트 발생으로 입력 가능 상태 전환
            chatInput.dispatchEvent(new Event('input'));
        }
    }

    // Toggle prompt scenarios panel collapse/expand
    togglePromptScenariosPanel() {
        const panel = document.querySelector('.prompt-scenarios-panel');
        const header = document.querySelector('.prompt-scenarios-header');
        const icon = header.querySelector('.chevron-icon');

        if (panel.classList.contains('collapsed')) {
            panel.classList.remove('collapsed');
            icon.classList.remove('rotated');
        } else {
            panel.classList.add('collapsed');
            icon.classList.add('rotated');
        }
    }

    // Get SVG icon by name
    getIcon(name) {
        const icons = {
            search: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path></svg>`,
            question: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><path d="M12 17h.01"></path></svg>`,
            lightbulb: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6"></path><path d="M10 22h4"></path><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 12 3.5a4.65 4.65 0 0 0-4.5 4.5v1.29c0 .75-.15 1.48-.5 2.11"></path></svg>`,
            compare: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="18"></rect><rect x="14" y="3" width="7" height="18"></rect><path d="M10 9h4"></path><path d="M10 15h4"></path></svg>`,
            action: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>`,
            detail: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.35-4.35"></path><path d="M11 8v6"></path><path d="M8 11h6"></path></svg>`,
            example: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path><path d="M8 7h6"></path><path d="M8 11h8"></path><path d="M8 15h6"></path></svg>`,
            simplify: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"></path><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><path d="M9 9h.01"></path><path d="M15 9h.01"></path></svg>`,
            extend: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="16"></line><line x1="8" y1="12" x2="16" y2="12"></line></svg>`,
            creative: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2z"></path></svg>`,
            expert: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>`,
            conflict: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Z"></path><path d="M12 12v6"></path><path d="M12 6v2"></path></svg>`,
            blueprint: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line></svg>`,
            generate: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 22h14a2 2 0 0 0 2-2V7.5L14.5 2H6a2 2 0 0 0-2 2v4"></path><polyline points="14 2 14 8 20 8"></polyline><path d="M3 15h6"></path><path d="M6 12v6"></path></svg>`,
            assumption: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>`,
            framework: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>`,
            evidence: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`,
            users: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`,
            timeline: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line><path d="M3 6h.01"></path><path d="M3 12h.01"></path><path d="M3 18h.01"></path><path d="M21 18h.01"></path><path d="M21 12h.01"></path><path d="M21 6h.01"></path></svg>`,
            weakness: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path></svg>`
        };
        return icons[name] || icons.search;
    }

    showNewNotebookModal() {
        if (!this.currentUser) {
            this.setStatus('노트북을 만들려면 로그인하세요');
            this.showLoginModal();
            this.setLoginModalError('노트북을 만들려면 먼저 로그인하세요.');
            return;
        }
        document.getElementById('newNotebookModal').classList.add('active');
        document.getElementById('modalOverlay').classList.add('active');
        document.querySelector('#newNotebookForm input[name="name"]').focus();
    }

    async handleCreateNotebook(e) {
        e.preventDefault();
        const form = e.target;
        const data = new FormData(form);

        this.showLoading('처리 중...');

        try {
            const notebook = await this.api('/notebooks', {
                method: 'POST',
                body: JSON.stringify({
                    name: data.get('name'),
                    description: data.get('description') || undefined,
                }),
            });

            // 캐시 무효화
            this.cache.delete('notebooks');

            this.notebooks.push(notebook);
            this.renderNotebooks();
            this.selectNotebook(notebook.id);
            this.closeModals();
            form.reset();
            this.hideLoading();
        } catch (error) {
            this.hideLoading();
            this.showError(error.message);
        }
    }

    async deleteNotebook(id) {
        try {
            await this.api(`/notebooks/${id}`, { method: 'DELETE' });

            // 캐시 무효화
            this.cache.delete('notebooks');
            this.cache.deletePattern(`sources_${id}`);
            this.cache.deletePattern(`notes_${id}`);
            this.cache.deletePattern(`chat_${id}`);

            this.notebooks = this.notebooks.filter(nb => nb.id !== id);

            if (this.currentNotebook?.id === id) {
                this.currentNotebook = null;
                this.clearContentAreas();
                this.switchView('landing');
            }

            this.renderNotebooks();
            this.updateFooter();
        } catch (error) {
            this.showError('노트북 삭제 실패: ' + error.message);
        }
    }

    clearContentAreas() {
        const sourcesContainer = document.getElementById('sourcesGrid');
        sourcesContainer.innerHTML = `
            <div class="empty-state">
                <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1">
                    <path d="M20 8 L44 8 L48 12 L48 56 L20 56 Z"/>
                    <polyline points="44,8 44,12 48,12"/>
                    <line x1="28" y1="24" x2="40" y2="24"/>
                    <line x1="28" y1="32" x2="40" y2="32"/>
                    <line x1="28" y1="40" x2="36" y2="40"/>
                </svg>
                <p>새 자료를 추가해 시작하세요</p>
                <p class="empty-hint">지원 PDF, TXT, MD, DOCX, HTML</p>
            </div>
        `;

        const notesContainer = document.getElementById('notesList');
        notesContainer.innerHTML = `
            <div class="empty-state">
                <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M12 4 L36 4 L40 8 L40 44 L12 44 Z"/>
                    <polyline points="36,4 36,8 40,8"/>
                </svg>
                <p>노트가 없습니다</p>
                <p class="empty-hint">변환 기능을 사용해 자료에서 노트를 생성하세요</p>
            </div>
        `;

        const chatContainer = document.getElementById('chatMessages');
        chatContainer.innerHTML = `
            <div class="chat-welcome">
                <svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="20" cy="12" r="6"/>
                    <path d="M8 38 C8 28 14 22 20 22 C26 22 32 28 32 38"/>
                </svg>
                <h3>자료와 대화</h3>
                <p>노트북 내용에 대해 질문해 보세요</p>
            </div>
        `;

        this.currentChatSession = null;
    }

    // 자료 메서드
    async loadSources() {
        if (!this.currentNotebook) return;

        const container = document.getElementById('sourcesGrid');
        const template = document.getElementById('sourceTemplate');

        try {
            // 먼저 캐시에서 조회 시도
            const cacheKey = `sources_${this.currentNotebook.id}`;
            const cached = this.cache.get(cacheKey);

            // 서버에서 최신 데이터 가져오기
            const sources = await this.api(`/notebooks/${this.currentNotebook.id}/sources`);

            // 캐시 업데이트
            this.cache.set(cacheKey, sources);

            if (sources.length === 0) {
                this.clearContentAreas();
                return;
            }

            container.innerHTML = '';

            sources.forEach(source => {
                const clone = template.content.cloneNode(true);
                const card = clone.querySelector('.source-card');
                this.populateSourceCard(card, source);
                container.appendChild(clone);
            });

            // Start polling for processing sources
            this.startPollingForProcessingSources(sources);

            this.updateFooter();
        } catch (error) {
            console.error('자료를 불러오는 중 오류가 발생했습니다:', error);
        }
    }

    // Start polling for any processing sources
    startPollingForProcessingSources(sources) {
        if (!this.processingSources) {
            this.processingSources = new Map();
        }

        // Clear existing polling intervals
        this.clearPollingIntervals();

        sources.forEach(source => {
            if (this.isSourcePending(source)) {
                // Add to processing list
                this.processingSources.set(source.id, source);
                // Start polling for this source
                this.pollSourceStatus(source.id);
            }
        });
    }

    ensurePollingState() {
        if (!(this.pollingIntervals instanceof Map)) {
            this.pollingIntervals = new Map();
        }

        if (!(this.pollingInFlight instanceof Set)) {
            this.pollingInFlight = new Set();
        }
    }

    clearPollingInterval(sourceId) {
        this.ensurePollingState();

        const interval = this.pollingIntervals.get(sourceId);
        if (interval) {
            clearInterval(interval);
            this.pollingIntervals.delete(sourceId);
        }

        this.pollingInFlight.delete(sourceId);
    }

    // Clear all polling intervals
    clearPollingIntervals() {
        this.ensurePollingState();

        for (const interval of this.pollingIntervals.values()) {
            clearInterval(interval);
        }

        this.pollingIntervals.clear();
        this.pollingInFlight.clear();
    }

    getSourceIcon(type) {
        const stroke = 'stroke-linecap="round" stroke-linejoin="round"';
        const icons = {
            file: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" ${stroke}><path d="M13 7.5h10l5 5V31a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V10.5a3 3 0 0 1 3-3z"/><path d="M23 7.5V13h5"/><path d="M16 20h8"/><path d="M16 25h10"/></svg>`,
            text: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" ${stroke}><path d="M8 8.5h24v23H8z"/><circle cx="11" cy="13" r="1.5"/><circle cx="11" cy="20" r="1.5"/><circle cx="11" cy="27" r="1.5"/><path d="M15.5 13H28"/><path d="M15.5 20H25"/><path d="M15.5 27H28"/></svg>`,
            url: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" ${stroke}><circle cx="20" cy="20" r="11.5"/><path d="M8.5 20h23"/><path d="M20 8.5c3.2 3.6 4.8 7.4 4.8 11.5S23.2 27.9 20 31.5"/><path d="M20 8.5c-3.2 3.6-4.8 7.4-4.8 11.5S16.8 27.9 20 31.5"/></svg>`,
            insight: `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" ${stroke}><path d="M20 8l2.9 7.1L30 18l-7.1 2.9L20 28l-2.9-7.1L10 18l7.1-2.9L20 8z"/><circle cx="20" cy="20" r="11.5" opacity="0.45"/></svg>`,
        };
        return icons[type] || icons.file;
    }

    getSourceTypeLabel(type) {
        const labels = {
            file: 'FILE',
            text: 'TEXT',
            url: 'WEB',
            insight: 'INSIGHT',
        };
        return labels[type] || String(type || 'source').toUpperCase();
    }

    getVisualTone(index = 0) {
        const tones = ['aurora', 'ember', 'cobalt', 'sage'];
        return tones[Math.abs(index) % tones.length];
    }

    formatFileSize(bytes) {
        if (!bytes) return null;
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    getSourceMetaText(source) {
        return this.formatFileSize(source.file_size)
            || (this.isSourcePending(source) ? '대기 중...' : source.type === 'url' ? '웹 자료' : '텍스트 자료');
    }

    isSourcePending(source) {
        return source.status === 'pending' || source.status === 'processing';
    }

    getSourceErrorMessage(source) {
        const rawMessage = String(source.error_msg || '').trim();
        const sourceName = String(source.name || '').toLowerCase();
        const looksLikeDocumentError = /markitdown|pdf|docx|pptx|xlsx|html|extract|convert|parse|unsupported|exit status/i.test(rawMessage)
            || /\.(pdf|docx?|pptx?|xlsx?|html?)$/i.test(sourceName);
        const looksLikeMediaError = /ffmpeg|vosk|whisper|audio|video|subtitle|transcrib/i.test(rawMessage)
            || /\.(mp3|wav|m4a|aac|ogg|flac|mp4|mov|avi|mkv|webm)$/i.test(sourceName);
        const looksLikeNetworkError = /yt-dlp|timeout|connection|dns|network|fetch|download|http|https|url/i.test(rawMessage)
            || source.type === 'url';

        if (!rawMessage) {
            return '자료 처리에 실패했습니다.';
        }

        if (looksLikeNetworkError) {
            return '웹 자료를 가져오지 못했습니다.';
        }

        if (looksLikeMediaError) {
            return '오디오 또는 비디오 자료를 처리하지 못했습니다.';
        }

        if (looksLikeDocumentError) {
            return '문서 내용을 추출하지 못했습니다.';
        }

        return rawMessage.length > 180 ? `${rawMessage.slice(0, 177)}...` : rawMessage;
    }

    getSourceRecoveryHint(source) {
        const rawMessage = String(source.error_msg || '').trim();
        const sourceName = String(source.name || '').toLowerCase();
        const looksLikeDocumentError = /markitdown|pdf|docx|pptx|xlsx|html|extract|convert|parse|unsupported|exit status/i.test(rawMessage)
            || /\.(pdf|docx?|pptx?|xlsx?|html?)$/i.test(sourceName);
        const looksLikeMediaError = /ffmpeg|vosk|whisper|audio|video|subtitle|transcrib/i.test(rawMessage)
            || /\.(mp3|wav|m4a|aac|ogg|flac|mp4|mov|avi|mkv|webm)$/i.test(sourceName);
        const looksLikeNetworkError = /yt-dlp|timeout|connection|dns|network|fetch|download|http|https|url/i.test(rawMessage)
            || source.type === 'url';

        if (looksLikeNetworkError) {
            return 'URL 접근 여부와 다운로드 도구(yt-dlp), 서버 네트워크 설정을 확인한 뒤 다시 시도하세요.';
        }

        if (looksLikeMediaError) {
            return 'ffmpeg 또는 vosk-transcriber 구성이 준비되어 있는지 확인한 뒤 다시 업로드하세요.';
        }

        if (looksLikeDocumentError) {
            return '문서 추출 도구(markitdown) 구성이 준비되어 있는지 확인한 뒤 다시 업로드하세요.';
        }

        return '문제가 계속되면 자료를 다시 추가하거나 다른 형식으로 변환해 업로드하세요.';
    }

    clearSourceCardStatus(card) {
        card.querySelector('.source-progress')?.remove();
        card.querySelector('.source-error')?.remove();
    }

    createSourceProgressIndicator(status, progress) {
        const progressIndicator = document.createElement('div');
        progressIndicator.className = 'source-progress';
        progressIndicator.innerHTML = `
            <div class="progress-bar-small">
                <div class="progress-fill-small" style="width: ${this.getProgressValue(status, progress)}%"></div>
            </div>
            <div class="progress-text-small">${this.getStatusText(status, progress)}</div>
        `;
        return progressIndicator;
    }

    createSourceErrorIndicator(source) {
        const errorIndicator = document.createElement('div');
        errorIndicator.className = 'source-error';

        const message = document.createElement('div');
        message.className = 'source-error-title';
        message.textContent = this.getSourceErrorMessage(source);
        errorIndicator.appendChild(message);

        const hint = this.getSourceRecoveryHint(source);
        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'source-error-hint';
            hintEl.textContent = hint;
            errorIndicator.appendChild(hintEl);
        }

        return errorIndicator;
    }

    bindSourceCard(card, { publicView = false } = {}) {
        const removeBtn = card.querySelector('.btn-remove-source');
        card.dataset.publicView = publicView ? 'true' : 'false';

        if (removeBtn) {
            removeBtn.style.display = publicView ? 'none' : '';
        }

        if (card.dataset.handled === 'true') {
            return;
        }

        card.dataset.handled = 'true';

        removeBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (card.dataset.publicView === 'true') {
                return;
            }

            const source = card._sourceData;
            if (source?.id) {
                this.removeSource(source.id);
            }
        });

        card.addEventListener('click', () => {
            const source = card._sourceData;
            if (source) {
                this.handleSourceCardClick(source);
            }
        });
    }

    populateSourceCard(card, source, { publicView = false } = {}) {
        card._sourceData = source;
        card.dataset.id = source.id;
        card.dataset.type = source.type;
        card.dataset.status = source.status || 'completed';
        card.querySelector('.source-type-badge').textContent = this.getSourceTypeLabel(source.type);
        card.querySelector('.source-name').textContent = source.name;
        card.querySelector('.source-meta').textContent = this.getSourceMetaText(source);
        card.querySelector('.chunk-count').textContent = source.chunk_count || 0;
        card.querySelector('.source-icon').innerHTML = this.getSourceIcon(source.type);

        this.clearSourceCardStatus(card);

        if (this.isSourcePending(source)) {
            card.appendChild(this.createSourceProgressIndicator(source.status, source.progress || 0));
        } else if (source.status === 'error') {
            card.appendChild(this.createSourceErrorIndicator(source));
        }

        this.bindSourceCard(card, { publicView });
    }

    handleSourceCardClick(source) {
        if (source.status === 'error') {
            const message = this.getSourceErrorMessage(source);
            const hint = this.getSourceRecoveryHint(source);
            this.showWarn(hint ? `${message}\n\n${hint}` : message);
            return;
        }

        if (this.isSourcePending(source)) {
            this.showWarn('자료를 처리하는 중입니다. 완료되면 미리보기를 열 수 있습니다.');
            return;
        }

        this.resourceTabManager.openTab(source);
    }

    // Render sources from data (for public notebooks)
    async renderSourcesList(sources) {
        const container = document.getElementById('sourcesGrid');
        const template = document.getElementById('sourceTemplate');

        if (!container || !template) return;

        container.innerHTML = '';

        if (sources.length === 0) {
            this.clearContentAreas();
            return;
        }

        sources.forEach(source => {
            const clone = template.content.cloneNode(true);
            const card = clone.querySelector('.source-card');
            this.populateSourceCard(card, source, { publicView: true });
            container.appendChild(clone);
        });

        this.updateFooter();
    }

    // Render notes from data (for public notebooks)
    async renderNotesList(notes) {
        const container = document.getElementById('notesList');
        const template = document.getElementById('noteTemplate');

        if (!container || !template) return;

        container.innerHTML = '';

        if (notes.length === 0) {
            return;
        }

        notes.forEach(note => {
            const clone = template.content.cloneNode(true);
            const item = clone.querySelector('.note-item');

            item.dataset.id = note.id;
            item.dataset.type = note.type;
            item.querySelector('.note-type-badge').textContent = this.noteTypeNameMap[note.type] || note.type.toUpperCase();
            item.querySelector('.note-title').textContent = note.title;

            const plainText = note.content
                .replace(/^#+\s+/gm, '')
                .replace(/\*\*/g, '')
                .replace(/\*/g, '')
                .replace(/`/g, '')
                .replace(/\ \[([^\]]+)\]\([^)]+\)/g, '$1')
                .replace(/\n+/g, ' ')
                .trim();

            item.querySelector('.note-preview').textContent = plainText;
            item.querySelector('.note-date').textContent = this.formatDate(note.created_at);
            item.querySelector('.note-sources').textContent = `${note.source_ids?.length || 0} 자료`;

            // Remove delete button for public notebooks
            const deleteBtn = item.querySelector('.btn-delete-note');
            if (deleteBtn) {
                deleteBtn.style.display = 'none';
            }

            item.addEventListener('click', (e) => {
                if (!e.target.closest('.btn-delete-note')) {
                    this.viewNote(note);
                }
            });

            container.appendChild(clone);
        });

        this.updateFooter();
    }

    showAddSourceModal() {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }
        document.getElementById('addSourceModal').classList.add('active');
        document.getElementById('modalOverlay').classList.add('active');
    }

    async handleFileUpload(e) {
        const files = e.target.files;
        if (!files.length) return;

        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        // Close modal immediately
        this.closeModals();

        for (const file of files) {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('notebook_id', this.currentNotebook.id);

            try {
                const response = await this.api('/upload', {
                    method: 'POST',
                    body: formData,
                });
                
                // Add to processing list and show card immediately
                this.addProcessingSource(response);
                
                // Add card to UI immediately with progress
                this.addSourceCardToGrid(response);
                
                // Start polling for status
                this.pollSourceStatus(response.id);
            } catch (error) {
                this.showError(`업로드 실패: ${file.name} - ${error.message}`);
            }
        }

        await this.updateCurrentNotebookCounts();
        document.getElementById('fileInput').value = '';
    }

    addProcessingSource(source) {
        // Add to the sources list with processing status
        if (!this.processingSources) {
            this.processingSources = new Map();
        }
        this.processingSources.set(source.id, source);
    }
    
    addSourceCardToGrid(source) {
        const sourcesGrid = document.getElementById('sourcesGrid');
        if (!sourcesGrid) return;

        if (sourcesGrid.querySelector('.empty-state')) {
            sourcesGrid.innerHTML = '';
        }

        const template = document.getElementById('sourceTemplate');
        const clone = template.content.cloneNode(true);
        const card = clone.querySelector('.source-card');

        this.populateSourceCard(card, source);

        // Insert at the beginning of the grid
        sourcesGrid.insertBefore(clone, sourcesGrid.firstChild);
    }

    async pollSourceStatus(sourceId) {
        debugLog(`[Poll] Starting poll for source: ${sourceId}`);
        this.ensurePollingState();
        if (this.pollingIntervals.has(sourceId)) {
            return;
        }

        const runPoll = async () => {
            if (this.pollingInFlight.has(sourceId)) {
                return;
            }

            this.pollingInFlight.add(sourceId);

            try {
                const response = await this.api(`/sources/${sourceId}`);
                const source = response;

                debugLog(`[Poll] Source ${sourceId}: status=${source.status}, progress=${source.progress}`);

                // Update processing status
                if (this.processingSources) {
                    this.processingSources.set(sourceId, source);
                    this.updateProcessingUI();
                }

                // Check if processing is complete or failed
                if (source.status === 'completed' || source.status === 'error') {
                    debugLog(`[Poll] Source ${sourceId} finished: ${source.status}`);
                    this.clearPollingInterval(sourceId);

                    if (this.processingSources) {
                        if (source.status === 'completed') {
                            // Keep status as processing briefly so the user can see completion.
                            this.processingSources.set(sourceId, { ...source, status: 'processing', progress: 100 });
                            this.updateProcessingUI();
                            await new Promise(resolve => setTimeout(resolve, 1200));
                        } else {
                            this.processingSources.set(sourceId, source);
                            this.updateProcessingUI();
                        }
                    }

                    // Update card with final data (removes progress bar)
                    await this.updateSourceCard(sourceId);

                    // Remove from processing list
                    if (this.processingSources && this.processingSources.has(sourceId)) {
                        this.processingSources.delete(sourceId);
                    }
                }
            } catch (error) {
                console.error('자료 상태를 폴링하는 중 오류가 발생했습니다:', error);
                this.clearPollingInterval(sourceId);
            } finally {
                this.pollingInFlight.delete(sourceId);
            }
        };

        const pollInterval = setInterval(() => {
            void runPoll();
        }, 1000); // Poll every 1 second for smoother progress

        // Track the interval for cleanup
        this.pollingIntervals.set(sourceId, pollInterval);
        void runPoll();
    }

    updateProcessingUI() {
        if (!this.processingSources || this.processingSources.size === 0) {
            return;
        }
        
        // Update each processing source card
        for (const [id, source] of this.processingSources) {
            const card = document.querySelector(`.source-card[data-id="${id}"]`);
            if (!card) {
                // Card doesn't exist, reload sources
                this.loadSources();
                return;
            }

            card._sourceData = source;
            card.dataset.status = source.status || '';
            card.querySelector('.source-meta').textContent = this.getSourceMetaText(source);
            card.querySelector('.chunk-count').textContent = source.chunk_count || 0;
            this.clearSourceCardStatus(card);

            if (this.isSourcePending(source)) {
                card.appendChild(this.createSourceProgressIndicator(source.status, source.progress || 0));
            } else if (source.status === 'error') {
                card.appendChild(this.createSourceErrorIndicator(source));
            } else if (source.status === 'completed') {
                card.appendChild(this.createSourceProgressIndicator('processing', 100));
            }
        }
    }

    getStatusText(status, progress) {
        switch (status) {
            case 'pending':
                return '대기 중...';
            case 'processing':
                return `처리 중... ${progress}%`;
            case 'completed':
                return '완료 ✓';
            case 'error':
                return '처리 실패';
            default:
                return `${progress}%`;
        }
    }

    getProgressValue(status, progress) {
        switch (status) {
            case 'pending':
                return 1; // Show at least 1% for pending state
            case 'processing':
            case 'completed':
            case 'error':
                return progress;
            default:
                return progress || 1;
        }
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    async updateSourceCard(sourceId) {
        try {
            const source = await this.api(`/sources/${sourceId}`);
            const card = document.querySelector(`.source-card[data-id="${sourceId}"]`);
            if (!card) {
                // Card not found, reload all sources
                await this.loadSources();
                return;
            }

            this.populateSourceCard(card, source, {
                publicView: card.dataset.publicView === 'true',
            });
        } catch (error) {
            console.error('자료 카드를 업데이트하는 중 오류가 발생했습니다:', error);
            // Fallback to reload all sources
            await this.loadSources();
        }
    }

    async handleTextSource(e) {
        e.preventDefault();
        const form = e.target;
        const data = new FormData(form);

        this.showLoading('처리 중...');

        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/sources`, {
                method: 'POST',
                body: JSON.stringify({
                    name: data.get('name'),
                    type: 'text',
                    content: data.get('content'),
                }),
            });

            this.hideLoading();
            this.closeModals();
            form.reset();
            await this.loadSources();
            await this.updateCurrentNotebookCounts();
        } catch (error) {
            this.hideLoading();
            this.showError(error.message);
        }
    }

    async handleURLSource(e) {
        e.preventDefault();
        const form = e.target;
        const data = new FormData(form);

        this.showLoading('URL 내용을 불러오는 중...');

        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/sources`, {
                method: 'POST',
                body: JSON.stringify({
                    name: data.get('name') || data.get('url'),
                    type: 'url',
                    url: data.get('url'),
                }),
            });

            this.hideLoading();
            this.closeModals();
            form.reset();
            await this.loadSources();
            await this.updateCurrentNotebookCounts();
        } catch (error) {
            this.hideLoading();
            this.showError(error.message);
        }
    }

    handleDrop(e) {
        e.preventDefault();
        document.getElementById('dropZone').classList.remove('drag-over');

        const files = e.dataTransfer.files;
        if (!files.length) return;

        document.getElementById('fileInput').files = files;
        this.handleFileUpload({ target: { files } });
    }

    async removeSource(id) {
        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/sources/${id}`, {
                method: 'DELETE',
            });
            await this.loadSources();
            await this.updateCurrentNotebookCounts();
        } catch (error) {
            this.showError('자료 제거에 실패했습니다');
        }
    }

    // 노트 메서드
    async loadNotes() {
        if (!this.currentNotebook) return;

        const container = document.getElementById('notesList');
        const template = document.getElementById('noteTemplate');
        const countHeader = document.querySelector('.section-notes .panel-title');

        try {
            // 먼저 캐시에서 조회 시도
            const cacheKey = `notes_${this.currentNotebook.id}`;
            const cached = this.cache.get(cacheKey);

            // 서버에서 최신 데이터 가져오기
            const notes = await this.api(`/notebooks/${this.currentNotebook.id}/notes`);

            // 캐시 업데이트
            this.cache.set(cacheKey, notes);
            
            if (countHeader) {
                countHeader.textContent = `노트 (${notes.length})`;
            }

            if (notes.length === 0) {
                container.innerHTML = `
                    <div class="empty-state">
                        <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M12 4 L36 4 L40 8 L40 44 L12 44 Z"/>
                            <polyline points="36,4 36,8 40,8"/>
                        </svg>
                        <p>노트가 없습니다</p>
                        <p class="empty-hint">변환 기능을 사용해 자료에서 노트를 생성하세요</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = '';

            notes.forEach(note => {
                const clone = template.content.cloneNode(true);
                const item = clone.querySelector('.note-item');

                item.dataset.id = note.id;
                item.querySelector('.note-type-badge').textContent = this.noteTypeNameMap[note.type] || note.type.toUpperCase();
                item.querySelector('.note-title').textContent = note.title;

                const plainText = note.content
                    .replace(/^#+\s+/gm, '')
                    .replace(/\*\*/g, '')
                    .replace(/\*/g, '')
                    .replace(/`/g, '')
                    .replace(/\ \[([^\]]+)\]\([^)]+\)/g, '$1')
                    .replace(/\n+/g, ' ')
                    .trim();

                item.querySelector('.note-preview').textContent = plainText;
                item.querySelector('.note-date').textContent = this.formatDate(note.created_at);
                item.querySelector('.note-sources').textContent = `${note.source_ids?.length || 0} 자료`;

                const deleteBtn = item.querySelector('.btn-delete-note');
                deleteBtn.addEventListener('click', () => {
                    this.deleteNote(note.id);
                });

                item.addEventListener('click', (e) => {
                    if (!e.target.closest('.btn-delete-note')) {
                        this.viewNote(note);
                    }
                });

                container.appendChild(clone);
            });

            this.updateFooter();
        } catch (error) {
            console.error('노트를 불러오는 중 오류가 발생했습니다:', error);
        }
    }

    async viewNote(note) {
        // Debug: log note metadata
        debugLog('viewNote - metadata:', note.metadata);
        debugLog('viewNote - image_url:', note.metadata?.image_url);
        debugLog('viewNote - currentPublicToken:', this.currentPublicToken);

        // Rewrite image URLs for public notebooks
        const content = this.rewriteImageUrlsForPublic(note.content);
        const renderedContent = marked.parse(content);

        // 인포그래픽 오류 안내 HTML
        let infographicErrorHTML = '';
        if (note.type === 'infograph' && note.metadata?.image_error) {
            const fullPrompt = note.content + '\n\n**주의: 자료의 언어와 상관없이 한국어로 답변해 주세요**';
            const escapedPrompt = this.escapeHtml(fullPrompt);
            const escapedError = this.escapeHtml(note.metadata.image_error);

            infographicErrorHTML = `
                <div class="infographic-error-banner">
                    <div class="error-banner-content">
                        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="10" cy="10" r="8"/>
                            <line x1="10" y1="7" x2="10" y2="13"/>
                            <line x1="10" y1="16" x2="10" y2="16"/>
                        </svg>
                        <div>
                            <strong>이미지 생성 실패</strong>
                            <p>${escapedError}</p>
                        </div>
                    </div>
                    <div class="error-banner-prompt">
                        <strong>생성된 프롬프트(수동 생성용):</strong>
                        <pre>${escapedPrompt}</pre>
                    </div>
                </div>
            `;
        }

        // Rewrite image URL for infographics if present
        const originalImageUrl = note.metadata?.image_url || null;
        const infographicImageUrl = originalImageUrl
            ? this.rewriteImageUrlsForPublic(originalImageUrl)
            : null;

        debugLog('viewNote - originalImageUrl:', originalImageUrl);
        debugLog('viewNote - infographicImageUrl:', infographicImageUrl);

        const infographicHTML = infographicImageUrl
            ? `<div class="infographic-container">
                 <img src="${infographicImageUrl}" alt="Infographic" class="infographic-image" onerror="console.error('이미지를 불러오지 못했습니다:', this.src)">
                 <div class="infographic-actions">
                    <a href="${infographicImageUrl}" target="_blank" class="btn-text">큰 이미지 보기</a>
                 </div>
               </div>`
            : '';

        // PPT Slider HTML
        let pptSliderHTML = '';
        if (note.metadata?.slides && note.metadata.slides.length > 0) {
            const slides = note.metadata.slides.map(src => {
                const rewritten = this.rewriteImageUrlsForPublic(src);
                debugLog('viewNote - slide original:', src, 'rewritten:', rewritten);
                return rewritten;
            });
            pptSliderHTML = `
                <div class="ppt-viewer-container" id="pptViewer">
                    <div class="ppt-slides-wrapper">
                        ${slides.map((src, index) => `
                            <div class="ppt-slide ${index === 0 ? 'active' : ''}" data-index="${index}">
                                <img src="${src}" alt="Slide ${index + 1}" onerror="console.error('슬라이드를 불러오지 못했습니다:', this.src)">
                                <div class="ppt-slide-counter">${index + 1} / ${slides.length}</div>
                            </div>
                        `).join('')}
                    </div>
                    <div class="ppt-controls">
                        <button class="btn-ppt-nav prev" id="btnPptPrev">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"></polyline></svg>
                        </button>
                        <button class="btn-ppt-nav next" id="btnPptNext">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"></polyline></svg>
                        </button>
                    </div>
                </div>
            `;
        }

        // Determine if we should show the text content
        const showMarkdownContent = (note.type !== 'infograph' && note.type !== 'ppt') || (!note.metadata?.image_url && !note.metadata?.slides);

        // Show the Note tab button
        const tabBtnNote = document.getElementById('tabBtnNote');
        if (tabBtnNote) {
            tabBtnNote.style.display = 'flex';
        }

        // Remove existing note view if any
        const existingNoteView = document.querySelector('.note-view-container');
        if (existingNoteView) {
            existingNoteView.remove();
        }

        // Create note view container and insert it after chat-messages-wrapper
        const noteViewHTML = `
            <div class="note-view-container">
                <div class="note-view-header">
                    <div class="note-view-info">
                        <span class="note-view-type">${note.type}</span>
                        <span class="note-view-title-text">${note.title}</span>
                    </div>
                    <div class="note-view-actions">
                        <button class="btn-copy-note" id="btnCopyNote" title="Markdown 복사">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="3" y="3" width="10" height="10" rx="1"/>
                                <path d="M7 3 L7 1 C7 1 13 1 13 1 L13 13 L11 13"/>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="note-view-content">
                    ${infographicErrorHTML}
                    ${infographicHTML}
                    ${pptSliderHTML}
                    <div class="markdown-content" style="${showMarkdownContent ? '' : 'display:none'}">${renderedContent}</div>
                </div>
            </div>
        `;

        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        chatWrapper.insertAdjacentHTML('afterend', noteViewHTML);

        // PPT Navigation Logic
        if (note.metadata?.slides) {
            let currentSlide = 0;
            const slidesCount = note.metadata.slides.length;
            const slideElements = document.querySelectorAll('.ppt-slide');
            
            const showSlide = (n) => {
                slideElements[currentSlide].classList.remove('active');
                currentSlide = (n + slidesCount) % slidesCount;
                slideElements[currentSlide].classList.add('active');
            };

            document.getElementById('btnPptPrev').addEventListener('click', () => showSlide(currentSlide - 1));
            document.getElementById('btnPptNext').addEventListener('click', () => showSlide(currentSlide + 1));
            
            // Key navigation
            const keyHandler = (e) => {
                if (e.key === 'ArrowLeft') showSlide(currentSlide - 1);
                if (e.key === 'ArrowRight') showSlide(currentSlide + 1);
            };
            document.addEventListener('keydown', keyHandler);
            // Cleanup handler on container remove? We'll leave it for now or add observer
        }

        // Render Mermaid diagrams if any
        if (window.mermaid) {
            try {
                mermaid.initialize({ 
                    startOnLoad: false, 
                    theme: 'base',
                    securityLevel: 'loose',
                    fontFamily: 'var(--font-sans)',
                    themeVariables: {
                        // Vibrant WeChat Green Theme
                        primaryColor: '#ecfdf5', // Lighter, more vibrant green background
                        primaryTextColor: '#065f46', // Deep emerald for text
                        primaryBorderColor: '#10b981', // Bright emerald border
                        lineColor: '#10b981', // Bright line color
                        secondaryColor: '#f0fdf4',
                        tertiaryColor: '#ffffff',
                        fontSize: '14px',
                        mainBkg: '#ecfdf5',
                        nodeBorder: '#10b981',
                        clusterBkg: '#f0fdf4',
                        // Mindmap specific vibrancy
                        nodeTextColor: '#065f46',
                        edgeColor: '#34d399' // Slightly lighter green for edges
                    },
                    mindmap: {
                        useMaxWidth: true,
                        padding: 20
                    }
                });
                
                const contentArea = document.querySelector('.note-view-content');
                const mermaidBlocks = contentArea.querySelectorAll('pre code.language-mermaid');
                
                // Helper to fix common mermaid errors
                const sanitizeMermaid = (code) => {
                    let sanitized = code.trim();

                    // 1. If it's a graph and has unquoted brackets, try to wrap them
                    if (sanitized.startsWith('graph')) {
                        // Fix things like: A --> socket() --> B
                        sanitized = sanitized.replace(/(\s+)-->(\s+)([^"\s][^-\n>]*\([^)]*\)[^-\n>]*)/g, '$1-->$2"$3"');
                        sanitized = sanitized.replace(/([^"\s][^-\n>]*\([^)]*\)[^-\n>]*)\s+-->/g, '"$1" -->');
                    }

                    // 2. Fix mindmap - handle special characters in node labels
                    if (sanitized.startsWith('mindmap')) {
                        const lines = sanitized.split('\n');
                        const processedLines = [];

                        for (let i = 0; i < lines.length; i++) {
                            let line = lines[i];
                            const trimmed = line.trim();

                            // Skip empty lines and the mindmap declaration
                            if (!trimmed || trimmed === 'mindmap') {
                                processedLines.push(line);
                                continue;
                            }

                            // Fix root - handle various formats
                            // Formats to handle:
                            // - root((content)) - already correct
                            // - root(content) - need double parens
                            // - root content - need double parens
                            // - root "content" - need double parens
                            if (trimmed.startsWith('root')) {
                                // Extract content from root
                                let rootContent = '';
                                // Match root followed by content in various formats
                                const rootMatch = trimmed.match(/^root\s*(?:\(?\(?["']?(.+?)["']?\)?\)?\))?$/);
                                if (rootMatch && rootMatch[1]) {
                                    rootContent = rootMatch[1].replace(/&quot;/g, '').replace(/["']/g, '').trim();
                                    const indentMatch = line.match(/^(\s*)/);
                                    const indent = indentMatch ? indentMatch[1] : '';
                                    processedLines.push(indent + 'root((' + rootContent + '))');
                                    continue;
                                }
                                // Fallback: just wrap everything after "root" in double parens
                                line = line.replace(/root\s*(.+)/, 'root(($1))');
                                processedLines.push(line);
                                continue;
                            }

                            // For other nodes, check if they contain special characters that need quoting
                            // Special chars: parentheses, brackets, braces, quotes, colons, semicolons
                            const hasSpecialChars = /[\(\)\[\]\{\}"':;,\s]{2,}/.test(trimmed);
                            const alreadyQuoted = /^["'].*["']$/.test(trimmed) || /^\(.*\)$/.test(trimmed) || /^\[.*\]$/.test(trimmed);

                            if (hasSpecialChars && !alreadyQuoted && trimmed.length > 0) {
                                // Extract indentation and node content
                                const indentMatch = line.match(/^(\s*)/);
                                const indent = indentMatch ? indentMatch[1] : '';
                                const content = trimmed;

                                // Wrap in quotes and preserve the original brackets for styling
                                // Replace inner parentheses that are part of the content with quoted version
                                processedLines.push(indent + '"' + content.replace(/"/g, '\\"') + '"');
                            } else {
                                processedLines.push(line);
                            }
                        }

                        sanitized = processedLines.join('\n');
                    }

                    return sanitized;
                };

                for (let i = 0; i < mermaidBlocks.length; i++) {
                    const block = mermaidBlocks[i];
                    const pre = block.parentElement;
                    const rawCode = block.textContent;
                    const cleanCode = sanitizeMermaid(rawCode);
                    
                    const id = `mermaid-diag-${Date.now()}-${i}`;
                    
                    try {
                        const { svg } = await mermaid.render(id, cleanCode);
                        const container = document.createElement('div');
                        container.className = 'mermaid-diagram';
                        container.innerHTML = svg;
                        pre.parentNode.replaceChild(container, pre);
                    } catch (renderErr) {
                        console.error('Mermaid Render Error:', renderErr);
                        // Final fallback: If rendering failed, try one more time by stripping ALL parentheses from labels
                        try {
                            const lastResort = cleanCode.replace(/\(|\)/g, '');
                            const { svg } = await mermaid.render(`${id}-retry`, lastResort);
                            const container = document.createElement('div');
                            container.className = 'mermaid-diagram';
                            container.innerHTML = svg;
                            pre.parentNode.replaceChild(container, pre);
                        } catch (e) {
                            pre.innerHTML = `<div style="color:red; font-size:12px; padding:10px;">렌더링 실패: ${renderErr.message}</div>`;
                        }
                    }
                }
            } catch (err) {
                console.error('Mermaid general error:', err);
            }
        }

        // Render MathJax if available
        if (window.MathJax && window.MathJax.typesetPromise) {
            try {
                await MathJax.typesetPromise([document.querySelector('.note-view-content')]);
            } catch (e) {
                console.warn('MathJax rendering error:', e);
            }
        }

        // Render ECharts if note type is data_chart
        if (note.type === 'data_chart') {
            try {
                const contentArea = document.querySelector('.note-view-content');
                const markdownContent = document.querySelector('.markdown-content');

                // Try to parse the note content as JSON for chart options
                let charts = [];
                try {
                    // Check if content contains JSON array or object
                    const jsonMatch = note.content.match(/(\[[\s\S]*\])|(\{[\s\S]*\})/);
                    if (jsonMatch) {
                        const parsed = JSON.parse(jsonMatch[0]);
                        if (Array.isArray(parsed)) {
                            // New format: array of {title, option}
                            charts = parsed.map(item => ({
                                title: item.title || '',
                                option: item.option
                            }));
                        } else if (parsed.charts) {
                            // Old format: {charts: [{title, option}]}
                            charts = parsed.charts.map(item => ({
                                title: item.title || '',
                                option: item.option
                            }));
                        } else if (parsed.option) {
                            // Single chart format: {option: {...}}
                            charts = [{ title: '', option: parsed.option }];
                        }
                    }
                } catch (e) {
                    console.warn('차트 JSON을 파싱하지 못했습니다:', e);
                }

                if (charts.length > 0) {
                    // Create chart containers
                    const chartContainer = document.createElement('div');
                    chartContainer.className = 'charts-container';

                    charts.forEach((chart, index) => {
                        const chartWrapper = document.createElement('div');
                        chartWrapper.className = 'chart-wrapper';

                        const chartDiv = document.createElement('div');
                        chartDiv.className = 'chart-div';
                        chartDiv.id = `chart-${note.id}-${index}`;

                        chartWrapper.appendChild(chartDiv);
                        chartContainer.appendChild(chartWrapper);

                        // Initialize ECharts
                        const echartsInstance = echarts.init(chartDiv, {
                            renderer: 'canvas',
                            useDirtyRect: true
                        });

                        echartsInstance.setOption(chart.option);

                        // Resize after 2 seconds to ensure proper display
                        setTimeout(() => {
                            echartsInstance.resize();
                        }, 2000);

                        // Responsive resize
                        window.addEventListener('resize', () => {
                            echartsInstance.resize();
                        });
                    });

                    // Insert charts before markdown content
                    contentArea.insertBefore(chartContainer, markdownContent);
                    markdownContent.style.display = 'none';
                }
            } catch (error) {
                console.error('차트를 렌더링하는 중 오류가 발생했습니다:', error);
            }
        }

        // Switch to note tab
        this.switchPanelTab('note');

        // Copy button
        const copyBtn = document.getElementById('btnCopyNote');
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(note.content);
                const originalHTML = copyBtn.innerHTML;
                copyBtn.innerHTML = `
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="4,8 6,10 12,4"/>
                    </svg>
                `;
                copyBtn.classList.add('copied');
                setTimeout(() => {
                    copyBtn.innerHTML = originalHTML;
                    copyBtn.classList.remove('copied');
                }, 2000);
                this.setStatus('복사 완료!');
            } catch (err) {
                this.showError('복사 실패');
            }
        });

        // Highlight the selected note in the sidebar
        document.querySelectorAll('.note-item').forEach(el => {
            el.classList.remove('selected');
        });
        const noteItem = document.querySelector(`.note-item[data-id="${note.id}"]`);
        if (noteItem) {
            noteItem.classList.add('selected');
        }
    }

    async deleteNote(id) {
        // Immediately remove from UI
        const noteCard = document.querySelector(`.compact-note-card[data-note-id="${id}"]`);
        if (noteCard) {
            noteCard.remove();
        }

        // Also remove from notes list sidebar
        const noteItem = document.querySelector(`.note-item[data-id="${id}"]`);
        if (noteItem) {
            noteItem.remove();
        }

        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/notes/${id}`, {
                method: 'DELETE',
            });
            await this.loadNotes();
            await this.updateCurrentNotebookCounts();

            // If notes_list tab is active or visible, refresh it
            const tabBtnNotesList = document.getElementById('tabBtnNotesList');
            if (tabBtnNotesList && !tabBtnNotesList.classList.contains('hidden')) {
                this.renderNotesCompactGrid();
            }
        } catch (error) {
            this.showError('노트 삭제 실패');
            // Reload to restore if deletion failed
            await this.loadNotes();
            this.renderNotesCompactGrid();
        }
    }

    // 변환 메서드
    async handleTransform(type, element) {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        // 인사이트 버튼: 새 창에서 열기 insight.rpcx.io
        if (type === 'insight') {
            window.open('https://insight.rpcx.io', '_blank');
            return;
        }

        const sources = await this.api(`/notebooks/${this.currentNotebook.id}/sources`);
        if (sources.length === 0) {
            this.showError('먼저 자료를 추가하세요');
            return;
        }

        const customPrompt = document.getElementById('customPrompt').value;
        const typeName = this.noteTypeNameMap[type] || '내용';

        // 1. 애니메이션 시작
        if (element) {
            element.classList.add('loading');
        }

        // 2. 추가 플레이스홀더 노트
        const notesContainer = document.getElementById('notesList');
        const template = document.getElementById('noteTemplate');
        const placeholder = template.content.cloneNode(true).querySelector('.note-item');
        
        placeholder.classList.add('placeholder');
        placeholder.querySelector('.note-title').textContent = `${typeName} 생성 중...`;
        placeholder.querySelector('.note-preview').textContent = 'AI가 자료를 분석하고 노트를 작성 중입니다. 잠시만 기다려 주세요...';
        placeholder.querySelector('.note-date').textContent = '방금';
        placeholder.querySelector('.note-type-badge').textContent = type.toUpperCase();
        
        // 플레이스홀더일 때 삭제 버튼 미표시
        const delBtn = placeholder.querySelector('.btn-delete-note');
        if (delBtn) delBtn.style.display = 'none';
        
        // 노트 없음 상태가 있으면 먼저 비우기
        const emptyState = notesContainer.querySelector('.empty-state');
        if (emptyState) emptyState.remove();
        
        notesContainer.prepend(placeholder);
        placeholder.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        try {
            const sourceIds = sources.map(s => s.id);
            const requestBody = {
                type: type,
                prompt: customPrompt || undefined,
                source_ids: sourceIds,
                length: 'medium',
                format: 'markdown',
            };

            // Add style parameter for infograph type
            if (type === 'infograph' && this.selectedInfographStyle) {
                requestBody.style = this.selectedInfographStyle;
            }

            const note = await this.api(`/notebooks/${this.currentNotebook.id}/transform`, {
                method: 'POST',
                body: JSON.stringify(requestBody),
            });

            // 3. 애니메이션 중지 및 플레이스홀더 업데이트
            if (element) element.classList.remove('loading');

            // 플레이스홀더 내용 교체
            placeholder.classList.remove('placeholder');
            placeholder.dataset.id = note.id;
            placeholder.querySelector('.note-title').textContent = note.title;
            
            const plainText = note.content
                .replace(/^#+\s+/gm, '')
                .replace(/\*\*/g, '')
                .replace(/\*/g, '')
                .replace(/`/g, '')
                .replace(/\ \[([^\]]+)\]\([^)]+\)/g, '$1')
                .replace(/\n+/g, ' ')
                .trim();
            
            placeholder.querySelector('.note-preview').textContent = plainText;
            placeholder.querySelector('.note-sources').textContent = `${note.source_ids?.length || 0} 자료`;

            // 삭제 버튼 복원 및 이벤트 바인딩
            if (delBtn) {
                delBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.deleteNote(note.id);
                });
            }

            // 보기 이벤트 바인딩
            placeholder.addEventListener('click', (e) => {
                if (!e.target.closest('.btn-delete-note')) {
                    this.viewNote(note);
                }
            });

            await this.updateCurrentNotebookCounts();
            this.updateFooter();
            document.getElementById('customPrompt').value = '';

            // 인포그래픽 생성 실패 여부 확인
            if (type === 'infograph' && note.metadata?.image_error) {
                this.showWarn(`인포그래픽 이미지 생성 실패: ${note.metadata.image_error}\n\n생성된 프롬프트는 노트에서 확인할 수 있습니다`);
            } else {
                this.setStatus(`${typeName} 생성 완료`);
            }

            // If type is insight, refresh sources list to show the injected insight report
            if (type === 'insight') {
                await this.loadSources();
            }

            // If notes_list tab is active or visible, refresh it
            const tabBtnNotesList = document.getElementById('tabBtnNotesList');
            if (tabBtnNotesList && !tabBtnNotesList.classList.contains('hidden')) {
                this.renderNotesCompactGrid();
            }
        } catch (error) {
            if (element) element.classList.remove('loading');
            placeholder.remove(); // 실패하면 플레이스홀더 제거
            this.showError(error.message);
        }
    }

    // 채팅 메서드
    async loadChatSessions() {
        if (!this.currentNotebook) return;

        try {
            const sessions = await this.api(`/notebooks/${this.currentNotebook.id}/chat/sessions`);
            this.chatSessions = sessions || [];

            // Update session list UI if exists
            const sessionList = document.getElementById('chatSessionList');

            if (sessionList) {
                if (this.chatSessions.length === 0) {
                    sessionList.innerHTML = '<p class="text-muted">대화 기록이 없습니다</p>';
                } else {
                    sessionList.innerHTML = sessions.map(session => `
                        <div class="chat-session-item ${session.id === this.currentChatSession ? 'active' : ''}"
                             data-session-id="${session.id}">
                            <div class="session-content">
                                <div class="session-title">${session.title || '새 대화'}</div>
                                <div class="session-time">${this.formatTime(session.updated_at)}</div>
                            </div>
                            <button class="btn-delete-session" data-session-id="${session.id}" title="삭제대화">
                                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M2 4h10M5 4v8M9 4v8M3 4l1 9M11 4l-1 9"/>
                                </svg>
                            </button>
                        </div>
                    `).join('');

                    // Add click handlers for session switching
                    sessionList.querySelectorAll('.chat-session-item').forEach(item => {
                        const sessionId = item.dataset.sessionId;
                        item.addEventListener('click', (e) => {
                            // Don't switch session if delete button was clicked
                            if (e.target.closest('.btn-delete-session')) return;
                            this.switchChatSession(sessionId);
                        });

                        // Add delete handler
                        const deleteBtn = item.querySelector('.btn-delete-session');
                        if (deleteBtn) {
                            deleteBtn.addEventListener('click', (e) => {
                                e.stopPropagation();
                                this.handleDeleteSession(sessionId);
                            });
                        }
                    });
                }
            }

            // Only reset chat messages view if no current session
            if (!this.currentChatSession) {
                await this.loadNotebookOverview();
            }
        } catch (error) {
            console.error('대화를 불러오는 중 오류가 발생했습니다:', error);
        }
    }

    // Handle new chat session
    async handleNewChatSession() {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        // Check if there's a current session with messages to save
        if (this.currentChatSession) {
            const chatMessages = document.getElementById('chatMessages');
            const messages = chatMessages.querySelectorAll('.chat-message');
            if (messages.length > 0) {
                // Session has messages, it's already saved
                this.currentChatSession = null;
                this.switchPanelTab('chat');
                this.showWelcomeMessage();
                this.setStatus('새 대화를 시작했습니다');
                return;
            }
        }

        // If there's no current session, just clear and show welcome
        this.currentChatSession = null;
        this.switchPanelTab('chat');
        this.showWelcomeMessage();
        this.setStatus('새 대화를 시작했습니다');
    }

    // Show welcome message
    showWelcomeMessage() {
        const container = document.getElementById('chatMessages');
        container.innerHTML = `
            <div class="chat-welcome">
                <span class="chat-welcome-kicker">ArmyNotebook Copilot</span>
                <div class="chat-welcome-emblem" aria-hidden="true">
                    <img src="/static/army-notebook-badge.svg" alt="" class="chat-welcome-emblem-mark">
                </div>
                <h3>자료를 쌓는 대신, 판단을 끌어내세요</h3>
                <p>ArmyNotebook은 근거를 한곳에 모으고, 질문을 압축하고, 결과물을 바로 생산하는 리서치 워크벤치입니다.</p>
                <div class="chat-welcome-pills">
                    <button type="button" class="welcome-prompt-chip" data-prompt="이 노트북의 핵심 개념을 요약해줘.">핵심 요약</button>
                    <button type="button" class="welcome-prompt-chip" data-prompt="자료들 사이의 공통점과 차이를 비교해줘.">관점 비교</button>
                    <button type="button" class="welcome-prompt-chip" data-prompt="가장 중요한 질문 5개를 뽑아줘.">질문 추출</button>
                </div>
            </div>
        `;

        container.querySelectorAll('.welcome-prompt-chip').forEach((button) => {
            button.addEventListener('click', () => {
                const input = document.getElementById('chatInput');
                input.value = button.dataset.prompt || '';
                input.focus();
            });
        });
    }

    // Save current session
    async saveCurrentSession() {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        try {
            // If there's a current session, check if it has messages
            if (this.currentChatSession) {
                const chatMessages = document.getElementById('chatMessages');
                const messages = chatMessages.querySelectorAll('.chat-message');
                if (messages.length === 0) {
                    this.setStatus('현재 세션에 메시지가 없어 저장할 필요가 없습니다');
                    return;
                }
                await this.loadChatSessions();
                this.setStatus('세션이 저장되었습니다');
                return;
            }

            // No current session - show message that empty session doesn't need saving
            this.setStatus('현재 세션에 메시지가 없어 저장할 필요가 없습니다');
        } catch (error) {
            console.error('세션을 저장하는 중 오류가 발생했습니다:', error);
            this.showError(`저장 실패: ${error.message}`);
        }
    }

    // Switch to a chat session
    switchChatSession(sessionId) {
        this.currentChatSession = sessionId;
        // Switch to chat tab
        this.switchPanelTab('chat');
        // Reload messages for this session
        this.loadChatMessages(sessionId);
        // Update active state in UI
        document.querySelectorAll('.chat-session-item').forEach(item => {
            item.classList.toggle('active', item.dataset.sessionId === sessionId);
        });
    }

    // Load chat messages for a session
    async loadChatMessages(sessionId) {
        if (!this.currentNotebook || !sessionId) return;

        try {
            const session = await this.api(`/notebooks/${this.currentNotebook.id}/chat/sessions/${sessionId}`);
            const container = document.getElementById('chatMessages');
            container.innerHTML = ''; // Clear welcome/overview

            // Display all messages
            if (session.messages && session.messages.length > 0) {
                session.messages.forEach(msg => {
                    const sources = msg.sources || [];
                    this.addMessage(msg.role, msg.content, sources, false);
                });
            }

            // Scroll to bottom
            container.scrollTop = container.scrollHeight;
        } catch (error) {
            console.error('대화 메시지를 불러오는 중 오류가 발생했습니다:', error);
            this.showError('대화 메시지를 불러오는 중 오류가 발생했습니다');
        }
    }

    // Handle delete session
    async handleDeleteSession(sessionId) {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        if (!confirm('이 대화를 삭제하시겠습니까?')) {
            return;
        }

        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/chat/sessions/${sessionId}`, {
                method: 'DELETE'
            });

            // If deleting current session, clear it
            if (this.currentChatSession === sessionId) {
                this.currentChatSession = null;
                await this.loadNotebookOverview();
            }

            // Refresh session list
            this.loadChatSessions();
            this.setStatus('대화를 삭제했습니다');
        } catch (error) {
            console.error('세션을 삭제하는 중 오류가 발생했습니다:', error);
            this.showError(`삭제 실패: ${error.message}`);
        }
    }

    // Handle clear all sessions
    async handleClearSessions() {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        const sessions = this.chatSessions || [];
        if (sessions.length === 0) {
            this.showError('대화 기록이 없습니다');
            return;
        }

        if (!confirm(`모든 대화 기록을 비우시겠습니까? 이 작업으로 대화 ${sessions.length}개가 삭제됩니다.`)) {
            return;
        }

        try {
            await this.api(`/notebooks/${this.currentNotebook.id}/chat/sessions`, {
                method: 'DELETE'
            });

            // Clear current session
            this.currentChatSession = null;
            await this.loadNotebookOverview();

            // Refresh session list
            this.loadChatSessions();
            this.setStatus('대화 기록을 비웠습니다');
        } catch (error) {
            console.error('세션을 비우는 중 오류가 발생했습니다:', error);
            this.showError(`비우기 실패: ${error.message}`);
        }
    }

    // Format time for display
    formatTime(timestamp) {
        if (!timestamp) return '';

        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;

        // Less than 1 minute
        if (diff < 60000) {
            return '방금';
        }

        // Less than 1 hour
        if (diff < 3600000) {
            return `${Math.floor(diff / 60000)}분 전`;
        }

        // Less than 1 day
        if (diff < 86400000) {
            return `${Math.floor(diff / 3600000)}시간 전`;
        }

        // Less than 7 days
        if (diff < 604800000) {
            return `${Math.floor(diff / 86400000)}일 전`;
        }

        // Otherwise show date
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        return `${month}-${day}`;
    }

    async loadNotebookOverview() {
        if (!this.currentNotebook) return;

        // Only show welcome message when there's no current session
        // Overview should only be shown when there's an active session with summary
        if (!this.currentChatSession) {
            this.showWelcomeMessage();
            return;
        }

        // If there's a current session, try to load the session's summary from metadata
        try {
            const session = await this.api(`/notebooks/${this.currentNotebook.id}/chat/sessions/${this.currentChatSession}`);
            if (session.metadata && session.metadata.summary) {
                // Show session summary if available
                this.displayOverview({
                    summary: session.metadata.summary,
                    questions: []
                });
            } else {
                this.showWelcomeMessage();
            }
        } catch (error) {
            console.error('세션 요약을 불러오는 중 오류가 발생했습니다:', error);
            this.showWelcomeMessage();
        }
    }

    displayOverview(overview) {
        const container = document.getElementById('chatMessages');
        container.innerHTML = '';

        // 개요 카드 생성
        const overviewCard = document.createElement('div');
        overviewCard.className = 'chat-overview';

        // 요약 섹션
        if (overview.summary && overview.summary.trim()) {
            const summaryDiv = document.createElement('div');
            summaryDiv.className = 'overview-summary';
            summaryDiv.innerHTML = `
                <div class="overview-header">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                        <line x1="16" y1="13" x2="8" y2="13"></line>
                        <line x1="16" y1="17" x2="8" y2="17"></line>
                        <polyline points="10 9 9 9 8 9"></polyline>
                    </svg>
                    <span>노트북개요</span>
                </div>
                <div class="overview-content">${overview.summary}</div>
            `;
            overviewCard.appendChild(summaryDiv);
        }

        // 질문 섹션
        if (overview.questions && overview.questions.length > 0) {
            const questionsDiv = document.createElement('div');
            questionsDiv.className = 'overview-questions';
            questionsDiv.innerHTML = `
                <div class="overview-header">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"></circle>
                        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                        <path d="M12 17h.01"></path>
                    </svg>
                    <span>탐색 질문</span>
                </div>
            `;

            const questionsList = document.createElement('ul');
            overview.questions.forEach((question, index) => {
                const li = document.createElement('li');
                li.className = 'overview-question';
                li.textContent = `${index + 1}. ${question}`;
                li.addEventListener('click', () => {
                    const input = document.getElementById('chatInput');
                    input.value = question;
                    input.focus();
                });
                questionsList.appendChild(li);
            });

            questionsDiv.appendChild(questionsList);
            overviewCard.appendChild(questionsDiv);
        }

        container.appendChild(overviewCard);
        this.currentChatSession = null;
    }

    async handleChat(e) {
        e.preventDefault();

        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        const input = document.getElementById('chatInput');
        const message = input.value.trim();

        if (!message) return;

        this.addMessage('user', message);
        input.value = '';

        const sources = await this.api(`/notebooks/${this.currentNotebook.id}/sources`);
        if (sources.length === 0) {
            this.addMessage('assistant', '먼저 노트북에 자료를 추가해 주세요.');
            return;
        }

        this.setStatus('생각 중...');

        try {
            const response = await this.api(`/notebooks/${this.currentNotebook.id}/chat`, {
                method: 'POST',
                body: JSON.stringify({
                    message: message,
                    session_id: this.currentChatSession || undefined,
                }),
            });

            this.addMessage('assistant', response.message, response.sources, response.metadata);
            this.currentChatSession = response.session_id;
            this.setStatus('준비 완료');
        } catch (error) {
            this.addMessage('assistant', `오류: ${error.message}`);
            this.setStatus('오류');
        }
    }

    addMessage(role, content, sources = [], metadata = null) {
        const container = document.getElementById('chatMessages');
        const template = document.getElementById('messageTemplate');

        const welcome = container.querySelector('.chat-welcome');
        if (welcome) welcome.remove();

        const clone = template.content.cloneNode(true);
        const message = clone.querySelector('.chat-message');

        message.dataset.role = role;

        const avatar = message.querySelector('.message-avatar');
        avatar.innerHTML = this.getRoleAvatar(role);
        const messageRole = message.querySelector('.message-role');
        if (messageRole) {
            messageRole.textContent = role === 'assistant' ? 'ARMYNOTEBOOK AI' : 'YOU';
        }

        const messageText = message.querySelector('.message-text');
        if (role === 'assistant') {
            messageText.innerHTML = marked.parse(content);
        } else {
            messageText.textContent = content;
        }

        // Display conversation summary if available
        if (metadata && metadata.conversation_summary && metadata.conversation_summary.trim()) {
            const summaryDiv = document.createElement('div');
            summaryDiv.className = 'conversation-summary';
            summaryDiv.innerHTML = `
                <div class="summary-header">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                        <line x1="16" y1="13" x2="8" y2="13"></line>
                        <line x1="16" y1="17" x2="8" y2="17"></line>
                        <polyline points="10 9 9 9 8 9"></polyline>
                    </svg>
                    <span>대화요약</span>
                </div>
                <div class="summary-content">${metadata.conversation_summary}</div>
            `;
            container.appendChild(summaryDiv);
        }

        if (sources.length > 0) {
            const sourcesContainer = message.querySelector('.message-sources');
            sources.forEach(source => {
                const tag = document.createElement('span');
                tag.className = 'source-tag';
                tag.textContent = source.name || source.id;
                sourcesContainer.appendChild(tag);
            });
        } else {
            const sourcesContainer = message.querySelector('.message-sources');
            if (sourcesContainer) {
                sourcesContainer.classList.add('hidden');
            }
        }

        container.appendChild(clone);

        // Render MathJax for the new message if available
        if (window.MathJax && window.MathJax.typesetPromise && role === 'assistant') {
            MathJax.typesetPromise([messageText]).catch(err => {
                console.warn('MathJax rendering error:', err);
            });
        }

        container.scrollTop = container.scrollHeight;
    }

    // UI 메서드
    closeModals() {
        document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
        document.getElementById('modalOverlay').classList.remove('active');
        this.hideLoading();
    }

    showLoading(text) {
        document.getElementById('loadingText').textContent = text || '처리 중...';
        document.getElementById('loadingOverlay').classList.add('active');
    }

    hideLoading() {
        document.getElementById('loadingOverlay').classList.remove('active');
    }

    setStatus(text) {
        document.getElementById('footerStatus').textContent = text;
    }

    // 유틸 메서드: HTML 특수 문자 이스케이프
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    getRoleAvatar(role) {
        if (role === 'assistant') {
            return `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M8 10a4 4 0 1 1 8 0v1.5a4 4 0 0 1-8 0z"/>
                    <path d="M6 18c1.2-2 3.3-3 6-3s4.8 1 6 3"/>
                    <path d="M12 3v2"/>
                </svg>
            `;
        }

        return `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="8.5" r="3.5"/>
                <path d="M5.5 19c1.6-3 4-4.5 6.5-4.5S16.9 16 18.5 19"/>
            </svg>
        `;
    }

    getArchiveBadgeIcon() {
        return `
            <svg class="badge-mark" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M8 1.25 14 4.7v6.6L8 14.75 2 11.3V4.7L8 1.25Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.1"/>
                <path d="M5.3 6.2h5.4M5.3 8.3h5.4M5.3 10.4h3.7" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
            </svg>
        `;
    }

    // Rewrite image URLs for public notebooks
    // No longer needed - backend handles access control based on notebook public status
    rewriteImageUrlsForPublic(content) {
        // Keep original URLs - backend will handle access control
        return content;
    }

    // 공통 토스트 알림 메서드
    showToast(message, type = 'error') {
        const colors = {
            error: 'var(--accent-red)',
            warn: 'var(--accent-orange)',
            success: 'var(--accent-green)'
        };

        const toast = document.createElement('div');
        toast.className = `${type}-toast`;
        toast.style.cssText = `
            position: fixed; bottom: 60px; right: 20px; padding: 12px 20px;
            background: ${colors[type]}; color: white; font-family: var(--font-mono);
            font-size: 0.75rem; border-radius: 4px; box-shadow: var(--shadow-medium);
            animation: slideIn 0.3s ease; z-index: 3000; white-space: pre-wrap; max-width: 400px;
        `;
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    }

    showError(message) {
        this.setStatus(`오류: ${message}`);
        this.showToast(message, 'error');
    }

    showWarn(message) {
        this.showToast(message, 'warn');
    }

    updateFooter() {
        const workspace = document.getElementById('workspaceContainer');
        const isWorkspaceView = workspace && !workspace.classList.contains('hidden');

        if (!isWorkspaceView) {
            document.getElementById('footerStats').textContent = `${this.notebooks.length} 노트북`;
            return;
        }

        const sourceCount = document.querySelectorAll('.source-card').length;
        const noteCount = document.querySelectorAll('.note-item, .compact-note-card').length;
        document.getElementById('footerStats').textContent = `${sourceCount} 자료 · ${noteCount} 노트`;
    }

    formatDate(dateString) {
        const date = new Date(dateString);
        const now = new Date();
        const diff = now - date;

        if (diff < 60000) return '방금';
        if (diff < 3600000) return `${Math.floor(diff / 60000)}분 전`;
        if (diff < 86400000) return `${Math.floor(diff / 3600000)}시간 전`;

        return date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
    }

    async updateCurrentNotebookCounts() {
        if (!this.currentNotebook) return;

        const [sources, notes] = await Promise.all([
            this.api(`/notebooks/${this.currentNotebook.id}/sources`),
            this.api(`/notebooks/${this.currentNotebook.id}/notes`)
        ]);

        const notebookCard = document.querySelector(`.notebook-card[data-id="${this.currentNotebook.id}"]`);
        if (notebookCard) {
            notebookCard.querySelector('.stat-sources').textContent = `${sources.length} 자료`;
            notebookCard.querySelector('.stat-notes').textContent = `${notes.length} 노트`;
        }
    }
}

// ============================================
// Resource Tab Manager
// ============================================
class ResourceTabManager {
    constructor(app) {
        this.app = app;
        this.openTabs = new Map();  // tabId -> { sourceId, sourceName, sourceType, element }
        this.activeTabId = null;
        this.nextTabId = 1;
        this.previewers = new Map();  // tabId -> Previewer instance
    }

    openTab(source) {
        // Check if tab already exists
        for (const [tabId, tab] of this.openTabs) {
            if (tab.sourceId === source.id) {
                this.switchTab(tabId);
                return;
            }
        }

        const tabId = `resource_${this.nextTabId++}`;
        const tabData = {
            tabId,
            sourceId: source.id,
            sourceName: source.name,
            sourceType: source.type,
            source: source
        };
        this.openTabs.set(tabId, tabData);

        // Create tab button
        this.createTabButton(tabData);

        // Create tab content
        this.createTabContent(tabData);

        // Switch to new tab
        this.switchTab(tabId);
    }

    closeTab(tabId) {
        const tab = this.openTabs.get(tabId);
        if (!tab) return;

        // Remove tab button
        const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
        if (tabBtn) tabBtn.remove();

        // Remove tab content
        const tabContent = document.querySelector(`.resource-preview-container[data-tab-id="${tabId}"]`);
        if (tabContent) tabContent.remove();

        // Destroy previewer
        const previewer = this.previewers.get(tabId);
        if (previewer && previewer.destroy) {
            previewer.destroy();
        }
        this.previewers.delete(tabId);

        this.openTabs.delete(tabId);

        // Switch to another tab if active was closed
        if (this.activeTabId === tabId) {
            const remainingTabs = Array.from(this.openTabs.keys());
            if (remainingTabs.length > 0) {
                this.switchTab(remainingTabs[0]);
            } else {
                this.activeTabId = null;
                this.app.switchPanelTab('chat');
            }
        }
    }

    switchTab(tabId) {
        this.activeTabId = tabId;

        // Update tab button states
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });

        // Update content visibility
        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        const noteViewContainer = document.querySelector('.note-view-container');
        const notesDetailsView = document.querySelector('.notes-details-view');

        // Hide all resource preview containers
        document.querySelectorAll('.resource-preview-container').forEach(el => {
            el.style.display = 'none';
        });

        // Show selected tab content
        const tabContent = document.querySelector(`.resource-preview-container[data-tab-id="${tabId}"]`);
        if (tabContent) {
            chatWrapper.style.display = 'none';
            if (notesDetailsView) notesDetailsView.style.display = 'none';
            if (noteViewContainer) noteViewContainer.style.display = 'none';
            tabContent.style.display = 'flex';
        }
    }

    closeAllResourceTabs() {
        const tabIds = Array.from(this.openTabs.keys());
        tabIds.forEach(tabId => this.closeTab(tabId));
    }

    createTabButton(tabData) {
        const tabsContainer = document.getElementById('centerPanelTabs');
        if (!tabsContainer) return;

        const tabBtn = document.createElement('button');
        tabBtn.className = 'tab-btn';
        tabBtn.dataset.tab = tabData.tabId;
        tabBtn.innerHTML = `
            <span class="tab-title">${this.truncateText(tabData.sourceName, 20)}</span>
        `;

        // Tab click event
        tabBtn.addEventListener('click', () => {
            this.switchTab(tabData.tabId);
        });

        // notes_list 탭 뒤에 삽입(노트 목록 탭), 없으면 맨 끝에 추가
        const notesListTab = tabsContainer.querySelector('.tab-btn[data-tab="notes_list"]');
        if (notesListTab && !notesListTab.classList.contains('hidden')) {
            notesListTab.insertAdjacentElement('afterend', tabBtn);
        } else {
            tabsContainer.appendChild(tabBtn);
        }
    }

    createTabContent(tabData) {
        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        if (!chatWrapper) return;

        const template = document.getElementById('resourcePreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        const container = clone.querySelector('.resource-preview-container');
        container.dataset.tabId = tabData.tabId;

        // Set title
        container.querySelector('.resource-title').textContent = tabData.sourceName;

        // Close button event
        container.querySelector('[data-action="close"]').addEventListener('click', () => {
            this.closeTab(tabData.tabId);
        });

        // Create previewer based on source type
        const body = container.querySelector('.resource-body');
        const previewer = this.createPreviewer(tabData, body);
        this.previewers.set(tabData.tabId, previewer);

        // Insert after chat wrapper
        chatWrapper.insertAdjacentElement('afterend', container);

        // Load preview
        previewer.load();
    }

    createPreviewer(tabData, body) {
        const sourceType = this.determineSourceType(tabData.source);

        switch (sourceType) {
            case 'text':
                return new TextPreviewer(this.app, tabData, body);
            case 'image':
                return new ImagePreviewer(this.app, tabData, body);
            case 'audio':
                return new AudioPreviewer(this.app, tabData, body);
            case 'pdf':
                return new PdfPreviewer(this.app, tabData, body);
            case 'url':
                return new UrlPreviewer(this.app, tabData, body);
            default:
                return new TextPreviewer(this.app, tabData, body);
        }
    }

    determineSourceType(source) {
        if (source.type === 'url') return 'url';

        if (source.type === 'text') return 'text';

        if (source.file_name) {
            const ext = source.file_name.toLowerCase().split('.').pop();
            const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'];
            const audioExtensions = ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'];
            const pdfExtensions = ['pdf'];

            if (pdfExtensions.includes(ext)) return 'pdf';
            if (imageExtensions.includes(ext)) return 'image';
            if (audioExtensions.includes(ext)) return 'audio';
        }

        // Default to text
        return 'text';
    }

    truncateText(text, maxLength) {
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength - 3) + '...';
    }
}

// ============================================
// Base Previewer Class
// ============================================
class BasePreviewer {
    constructor(app, tabData, container) {
        this.app = app;
        this.tabData = tabData;
        this.container = container;
        this.loadingEl = null;
        this.errorEl = null;
        this.contentEl = null;
    }

    load() {
        throw new Error('load() must be implemented');
    }

    destroy() {
        // Override if needed
    }

    showLoading() {
        this.contentEl?.classList.add('hidden');
        this.errorEl?.classList.add('hidden');
        this.loadingEl?.classList.remove('hidden');
        // Clear the inline display style on the resource-body container
        this.container.style.display = '';
    }

    hideLoading() {
        this.loadingEl?.classList.add('hidden');
    }

    showError(message) {
        this.loadingEl?.classList.add('hidden');
        this.contentEl?.classList.add('hidden');
        this.errorEl?.classList.remove('hidden');
        // Clear the inline display style on the resource-body container
        this.container.style.display = '';
        const errorMsgEl = this.errorEl?.querySelector('.error-message');
        if (errorMsgEl) {
            errorMsgEl.textContent = message;
        } else if (this.errorEl) {
            // Fallback if error-message element doesn't exist
            this.errorEl.textContent = message;
        }
    }

    showContent() {
        this.loadingEl?.classList.add('hidden');
        this.errorEl?.classList.add('hidden');
        this.contentEl?.classList.remove('hidden');
        // Clear the inline display style on the resource-body container
        this.container.style.display = '';
        // Also show the resource-body by removing inline style
        const resourceBody = this.container.closest('.resource-preview-content')?.querySelector('.resource-body');
        if (resourceBody) {
            resourceBody.style.display = '';
        }
    }

    async fetchSource() {
        try {
            const endpoint = this.app.currentPublicToken
                ? `/public/notebooks/${this.app.currentPublicToken}/sources/${this.tabData.sourceId}`
                : `/api/notebooks/${this.app.currentNotebook.id}/sources/${this.tabData.sourceId}`;

            const headers = {};
            if (this.app.token && !this.app.currentPublicToken) {
                headers['Authorization'] = `Bearer ${this.app.token}`;
            }

            const response = await fetch(endpoint, { headers });
            if (!response.ok) throw new Error('자료를 가져오지 못했습니다');
            return await response.json();
        } catch (error) {
            console.error('자료를 가져오는 중 오류가 발생했습니다:', error);
            throw error;
        }
    }
}

// ============================================
// Text Previewer
// ============================================
class TextPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.searchQuery = '';
        this.matches = [];
        this.currentMatchIndex = -1;
        this.rawText = ''; // Store original markdown text for search
    }

    load() {
        // Create text preview UI
        const template = document.getElementById('textPreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);

        // Now setup elements after template is appended
        this.setupElements();
        this.bindEvents();

        this.loadContent();
    }

    setupElements() {
        // Get elements from the preview template content (this.container is the resource-body div)
        // The text/content was added from textPreviewTemplate, so query this.container directly
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');

        // Don't query .resource-body again - this.container IS the resource-body div
        // The text-content element should be a child of this.container
        this.contentEl = this.container.querySelector('.text-content');
        this.searchInput = this.container.querySelector('.text-search-input');
        this.searchPrevBtn = this.container.querySelector('.btn-search-prev');
        this.searchNextBtn = this.container.querySelector('.btn-search-next');
        this.searchClearBtn = this.container.querySelector('.btn-search-clear');
        this.searchCountEl = this.container.querySelector('.search-count');
    }

    bindEvents() {
        this.searchInput.addEventListener('input', (e) => {
            this.search(e.target.value);
        });

        this.searchPrevBtn.addEventListener('click', () => {
            this.navigateMatch(-1);
        });

        this.searchNextBtn.addEventListener('click', () => {
            this.navigateMatch(1);
        });

        this.searchClearBtn.addEventListener('click', () => {
            this.searchInput.value = '';
            this.search('');
            this.searchInput.focus();
        });
    }

    async loadContent() {
        this.showLoading();

        try {
            const source = await this.fetchSource();
            const text = source.content || '';

            if (text) {
                // Store raw text for search
                this.rawText = text;
                // Render markdown to HTML
                this.contentEl.innerHTML = marked.parse(text);
                this.showContent();
            } else {
                this.showError('이 자료에는 표시할 텍스트가 없습니다');
            }
        } catch (error) {
            this.showError('텍스트를 불러오는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    search(query) {
        this.searchQuery = query;
        // Reset to original rendered markdown when clearing search
        this.contentEl.innerHTML = marked.parse(this.rawText);

        if (!query) {
            this.matches = [];
            this.currentMatchIndex = -1;
            this.updateSearchUI();
            return;
        }

        // Find matches in raw text
        const text = this.rawText;
        this.matches = [];
        let match;
        const regex = new RegExp(query.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'gi');

        while ((match = regex.exec(text)) !== null) {
            this.matches.push({
                start: match.index,
                end: match.index + match[0].length,
                text: match[0]
            });
        }

        if (this.matches.length > 0) {
            this.currentMatchIndex = 0;
            this.highlightMatches();
            this.scrollToMatch(this.currentMatchIndex);
        } else {
            this.currentMatchIndex = -1;
        }

        this.updateSearchUI();
    }

    highlightMatches() {
        // Highlight matches in the raw text, then re-render
        const text = this.rawText;
        let html = '';
        let lastIndex = 0;

        this.matches.forEach((match, index) => {
            // Escape text before the match
            html += this.escapeHtml(text.substring(lastIndex, match.start));
            const isActive = index === this.currentMatchIndex;
            html += `<span class="search-highlight ${isActive ? 'active' : ''}">${this.escapeHtml(match.text)}</span>`;
            lastIndex = match.end;
        });

        // Add remaining text after last match
        html += this.escapeHtml(text.substring(lastIndex));

        // Set as raw markdown with highlight spans, then render
        this.contentEl.innerHTML = marked.parse(html);
    }

    scrollToMatch(index) {
        if (index < 0 || index >= this.matches.length) return;

        const match = this.matches[index];
        const textNodes = this.contentEl.querySelectorAll('.search-highlight');
        const targetNode = textNodes[index];

        if (targetNode) {
            targetNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    navigateMatch(direction) {
        if (this.matches.length === 0) return;

        this.currentMatchIndex += direction;

        if (this.currentMatchIndex < 0) {
            this.currentMatchIndex = this.matches.length - 1;
        } else if (this.currentMatchIndex >= this.matches.length) {
            this.currentMatchIndex = 0;
        }

        this.highlightMatches();
        this.scrollToMatch(this.currentMatchIndex);
        this.updateSearchUI();
    }

    updateSearchUI() {
        if (this.matches.length > 0) {
            this.searchCountEl.textContent = `${this.currentMatchIndex + 1} / ${this.matches.length}`;
            this.searchPrevBtn.disabled = false;
            this.searchNextBtn.disabled = false;
        } else {
            this.searchCountEl.textContent = this.searchQuery ? '일치 없음' : '';
            this.searchPrevBtn.disabled = true;
            this.searchNextBtn.disabled = true;
        }
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// ============================================
// Image Previewer
// ============================================
class ImagePreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.scale = 1.0;
        this.rotation = 0;
        this.isDragging = false;
        this.lastMousePos = { x: 0, y: 0 };
        this.translateX = 0;
        this.translateY = 0;
    }

    load() {
        const template = document.getElementById('imagePreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);

        this.setupElements();
        this.bindEvents();

        this.loadContent();
    }

    setupElements() {
        // Get elements from preview template content
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');

        // Don't query .resource-body - this.container IS the resource-body div
        // Image preview elements are direct children of this.container
        this.zoomInBtn = this.container.querySelector('.btn-image-zoom-in');
        this.zoomOutBtn = this.container.querySelector('.btn-image-zoom-out');
        this.resetBtn = this.container.querySelector('.btn-image-reset');
        this.rotateLeftBtn = this.container.querySelector('.btn-image-rotate-left');
        this.rotateRightBtn = this.container.querySelector('.btn-image-rotate-right');
        this.zoomLevelEl = this.container.querySelector('.zoom-level');
        this.viewport = this.container.querySelector('.image-viewport');
        this.img = this.container.querySelector('.image-preview-img');
    }

    bindEvents() {
        this.zoomInBtn.addEventListener('click', () => this.zoom(0.2));
        this.zoomOutBtn.addEventListener('click', () => this.zoom(-0.2));
        this.resetBtn.addEventListener('click', () => this.reset());
        this.rotateLeftBtn.addEventListener('click', () => this.rotate(-90));
        this.rotateRightBtn.addEventListener('click', () => this.rotate(90));

        // Mouse wheel zoom
        this.viewport.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.1 : 0.1;
            this.zoom(delta);
        });

        // Drag to pan - save handler references for cleanup
        this.mouseMoveHandler = (e) => {
            if (!this.isDragging) return;
            const dx = e.clientX - this.lastMousePos.x;
            const dy = e.clientY - this.lastMousePos.y;
            this.translateX += dx;
            this.translateY += dy;
            this.lastMousePos = { x: e.clientX, y: e.clientY };
            this.updateTransform();
        };

        this.mouseUpHandler = () => {
            this.isDragging = false;
            this.viewport.style.cursor = 'grab';
        };

        this.viewport.addEventListener('mousedown', (e) => {
            this.isDragging = true;
            this.lastMousePos = { x: e.clientX, y: e.clientY };
            this.viewport.style.cursor = 'grabbing';
        });

        document.addEventListener('mousemove', this.mouseMoveHandler);
        document.addEventListener('mouseup', this.mouseUpHandler);
    }

    async loadContent() {
        this.showLoading();

        try {
            const source = await this.fetchSource();
            const fileUrl = source.file_name ? `/api/files/${source.file_name}` : null;

            if (fileUrl) {
                // Fetch image with authentication first
                const headers = {};
                if (this.app.token && !this.app.currentPublicToken) {
                    headers['Authorization'] = `Bearer ${this.app.token}`;
                }

                const response = await fetch(fileUrl, { headers });
                if (!response.ok) {
                    throw new Error(`이미지를 불러오지 못했습니다: ${response.status}`);
                }

                const blob = await response.blob();
                this.img.src = URL.createObjectURL(blob);

                this.img.addEventListener('load', () => {
                    this.showContent();
                    this.reset();
                }, { once: true });

                this.img.addEventListener('error', () => {
                    this.showError('이미지를 불러오는 중 오류가 발생했습니다');
                }, { once: true });
            } else {
                this.showError('이 자료에는 표시할 이미지가 없습니다');
            }
        } catch (error) {
            console.error('Image loading error:', error);
            this.showError('이미지를 불러오는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    zoom(delta) {
        this.scale = Math.max(0.1, Math.min(5, this.scale + delta));
        this.updateTransform();
        this.updateZoomLevel();
    }

    rotate(angle) {
        this.rotation = (this.rotation + angle) % 360;
        this.updateTransform();
    }

    reset() {
        this.scale = 1.0;
        this.rotation = 0;
        this.translateX = 0;
        this.translateY = 0;
        this.updateTransform();
        this.updateZoomLevel();
    }

    updateTransform() {
        this.img.style.transform = `translate(${this.translateX}px, ${this.translateY}px) scale(${this.scale}) rotate(${this.rotation}deg)`;
    }

    updateZoomLevel() {
        this.zoomLevelEl.textContent = Math.round(this.scale * 100) + '%';
    }

    destroy() {
        // Clean up event listeners to prevent memory leaks
        if (this.mouseMoveHandler) {
            document.removeEventListener('mousemove', this.mouseMoveHandler);
        }
        if (this.mouseUpHandler) {
            document.removeEventListener('mouseup', this.mouseUpHandler);
        }
    }
}

// ============================================
// Audio Previewer
// ============================================
class AudioPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.audio = null;
    }

    load() {
        const template = document.getElementById('audioPreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);

        this.setupElements();
        this.bindEvents();

        this.loadContent();
    }

    setupElements() {
        // Get elements from preview template content
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');

        // Don't query .resource-body - this.container IS the resource-body div
        // Audio preview elements are direct children of this.container
        this.audio = this.container.querySelector('.audio-player');
        this.playBtn = this.container.querySelector('.btn-audio-play');
        this.iconPlay = this.container.querySelector('.icon-play');
        this.iconPause = this.container.querySelector('.icon-pause');
        this.progressBar = this.container.querySelector('.audio-progress-bar');
        this.progressFill = this.container.querySelector('.audio-progress-fill');
        this.currentTimeEl = this.container.querySelector('.current-time');
        this.durationEl = this.container.querySelector('.duration');
        this.muteBtn = this.container.querySelector('.btn-audio-mute');
        this.iconVolumeHigh = this.container.querySelector('.icon-volume-high');
        this.iconVolumeLow = this.container.querySelector('.icon-volume-low');
        this.iconMute = this.container.querySelector('.icon-mute');
        this.volumeSlider = this.container.querySelector('.audio-volume-slider');
        this.transcriptToggle = this.container.querySelector('.btn-transcript-toggle');
        this.transcriptContent = this.container.querySelector('.transcript-content');
        this.transcriptText = this.container.querySelector('.transcript-text');
    }

    bindEvents() {
        this.playBtn.addEventListener('click', () => this.togglePlay());
        this.audio.addEventListener('timeupdate', () => this.updateProgress());
        this.audio.addEventListener('loadedmetadata', () => this.updateDuration());
        this.audio.addEventListener('ended', () => this.onEnded());

        this.progressBar.addEventListener('click', (e) => {
            const rect = this.progressBar.getBoundingClientRect();
            const percent = (e.clientX - rect.left) / rect.width;
            this.audio.currentTime = percent * this.audio.duration;
        });

        this.muteBtn.addEventListener('click', () => this.toggleMute());
        this.volumeSlider.addEventListener('input', (e) => {
            this.audio.volume = e.target.value;
            this.updateVolumeIcons();
        });

        this.transcriptToggle.addEventListener('click', () => {
            this.transcriptContent.classList.toggle('collapsed');
            this.transcriptToggle.textContent = this.transcriptContent.classList.contains('collapsed') ? '펼치기' : '접기';
        });

        // Keyboard shortcut - save handler reference for cleanup
        this.keydownHandler = (e) => {
            if (e.key === ' ') {
                e.preventDefault();
                this.togglePlay();
            }
        };

        this.container.addEventListener('keydown', this.keydownHandler);
    }

    async loadContent() {
        this.showLoading();

        try {
            const source = await this.fetchSource();

            const fileUrl = source.file_name ? `/api/files/${source.file_name}` : null;

            if (fileUrl) {
                // Fetch audio with authentication first
                const headers = {};
                if (this.app.token && !this.app.currentPublicToken) {
                    headers['Authorization'] = `Bearer ${this.app.token}`;
                }

                const response = await fetch(fileUrl, { headers });
                if (!response.ok) {
                    throw new Error(`오디오를 불러오지 못했습니다: ${response.status}`);
                }

                const blob = await response.blob();
                this.audio.src = URL.createObjectURL(blob);

                this.audio.addEventListener('loadeddata', () => {
                    this.showContent();
                }, { once: true });

                this.audio.addEventListener('error', () => {
                    this.showError('오디오를 불러오는 중 오류가 발생했습니다');
                }, { once: true });
            } else {
                this.showError('이 자료에는 재생할 오디오가 없습니다');
            }

            // Load transcript
            if (source.content) {
                if (this.transcriptText) {
                    this.transcriptText.textContent = source.content;
                }
                // Don't add collapsed class - keep transcript visible by default
                // User can click the toggle button to collapse/expand
                this.transcriptContent.classList.remove('collapsed');
                this.transcriptToggle.textContent = '접기';
            } else {
                this.transcriptContent.style.display = 'none';
                this.transcriptToggle.parentElement.style.display = 'none';
            }
        } catch (error) {
            console.error('Audio loading error:', error);
            this.showError('오디오를 불러오는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    togglePlay() {
        if (this.audio.paused) {
            this.audio.play();
            this.iconPlay.style.display = 'none';
            this.iconPause.style.display = 'block';
        } else {
            this.audio.pause();
            this.iconPlay.style.display = 'block';
            this.iconPause.style.display = 'none';
        }
    }

    onEnded() {
        this.iconPlay.style.display = 'block';
        this.iconPause.style.display = 'none';
    }

    updateProgress() {
        const percent = (this.audio.currentTime / this.audio.duration) * 100;
        this.progressFill.style.width = percent + '%';
        this.currentTimeEl.textContent = this.formatTime(this.audio.currentTime);
    }

    updateDuration() {
        this.durationEl.textContent = this.formatTime(this.audio.duration);
    }

    formatTime(seconds) {
        if (isNaN(seconds)) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    toggleMute() {
        this.audio.muted = !this.audio.muted;
        this.updateVolumeIcons();
    }

    updateVolumeIcons() {
        if (this.audio.muted || this.audio.volume === 0) {
            this.iconVolumeHigh.style.display = 'none';
            this.iconVolumeLow.style.display = 'none';
            this.iconMute.style.display = 'block';
        } else if (this.audio.volume < 0.5) {
            this.iconVolumeHigh.style.display = 'none';
            this.iconVolumeLow.style.display = 'block';
            this.iconMute.style.display = 'none';
        } else {
            this.iconVolumeHigh.style.display = 'block';
            this.iconVolumeLow.style.display = 'none';
            this.iconMute.style.display = 'none';
        }
    }

    destroy() {
        // Clean up keyboard event listener
        if (this.keydownHandler) {
            this.container.removeEventListener('keydown', this.keydownHandler);
        }
    }
}

// ============================================
// PDF Previewer
// ============================================
class PdfPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.pdfDoc = null;
        this.currentPage = 1;
        this.totalPages = 0;
        this.scale = 1.0;
        this.canvas = null;
        this.ctx = null;
    }

    load() {
        const template = document.getElementById('pdfPreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);

        this.setupElements();
        this.bindEvents();

        this.loadContent();
    }

    setupElements() {
        // Get elements from preview template content
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
        this.contentEl = this.container.querySelector('.pdf-viewport');

        // Don't query .resource-body - this.container IS the resource-body div
        // PDF preview elements are direct children of this.container
        this.prevPageBtn = this.container.querySelector('.btn-pdf-prev');
        this.nextPageBtn = this.container.querySelector('.btn-pdf-next');
        this.zoomInBtn = this.container.querySelector('.btn-pdf-zoom-in');
        this.zoomOutBtn = this.container.querySelector('.btn-pdf-zoom-out');
        this.fitWidthBtn = this.container.querySelector('.btn-pdf-fit-width');
        this.currentPageEl = this.container.querySelector('.current-page');
        this.totalPagesEl = this.container.querySelector('.total-pages');
        this.zoomLevelEl = this.container.querySelector('.pdf-zoom-level');
        this.canvas = this.container.querySelector('.pdf-canvas');
        this.ctx = this.canvas?.getContext('2d');
    }

    bindEvents() {
        this.prevPageBtn.addEventListener('click', () => this.changePage(-1));
        this.nextPageBtn.addEventListener('click', () => this.changePage(1));
        this.zoomInBtn.addEventListener('click', () => this.zoom(0.2));
        this.zoomOutBtn.addEventListener('click', () => this.zoom(-0.2));
        this.fitWidthBtn.addEventListener('click', () => this.fitWidth());
    }

    async loadContent() {
        this.showLoading();

        try {
            const source = await this.fetchSource();
            const fileUrl = source.file_name ? `/api/files/${source.file_name}` : null;

            if (!fileUrl) {
                this.showError('이 자료에는 표시할 PDF가 없습니다');
                return;
            }

            // Fetch PDF with authentication first
            const headers = {};
            if (this.app.token && !this.app.currentPublicToken) {
                headers['Authorization'] = `Bearer ${this.app.token}`;
            }

            const response = await fetch(fileUrl, { headers });
            if (!response.ok) {
                throw new Error(`PDF를 불러오지 못했습니다: ${response.status} ${response.statusText}`);
            }

            const pdfData = await response.arrayBuffer();

            // Check if pdfjsLib is available
            if (typeof pdfjsLib === 'undefined') {
                throw new Error('PDF.js 라이브러리가 로드되지 않았습니다');
            }

            // Load PDF using PDF.js with the fetched data
            const loadingTask = pdfjsLib.getDocument({ data: pdfData });
            this.pdfDoc = await loadingTask.promise;
            this.totalPages = this.pdfDoc.numPages;

            this.totalPagesEl.textContent = this.totalPages;
            this.updatePageButtons();

            this.showContent();
            this.renderPage(this.currentPage);
        } catch (error) {
            console.error('PDF loading error:', error);
            this.showError('PDF를 불러오는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    async renderPage(pageNum) {
        if (!this.pdfDoc) return;

        this.currentPage = pageNum;
        this.currentPageEl.textContent = pageNum;
        this.updatePageButtons();

        try {
            const page = await this.pdfDoc.getPage(pageNum);
            const viewport = page.getViewport({ scale: this.scale });

            this.canvas.height = viewport.height;
            this.canvas.width = viewport.width;

            const renderContext = {
                canvasContext: this.ctx,
                viewport: viewport
            };

            await page.render(renderContext).promise;
        } catch (error) {
            console.error('PDF render error:', error);
        }
    }

    changePage(delta) {
        const newPage = this.currentPage + delta;
        if (newPage >= 1 && newPage <= this.totalPages) {
            this.renderPage(newPage);
        }
    }

    zoom(delta) {
        this.scale = Math.max(0.25, Math.min(3, this.scale + delta));
        this.updateZoomLevel();
        this.renderPage(this.currentPage);
    }

    fitWidth() {
        const containerWidth = this.container.querySelector('.pdf-viewport')?.clientWidth || 800;
        if (!this.pdfDoc || this.currentPage < 1) return;

        this.pdfDoc.getPage(this.currentPage).then(page => {
            const viewport = page.getViewport({ scale: 1.0 });
            this.scale = (containerWidth - 40) / viewport.width;
            this.updateZoomLevel();
            this.renderPage(this.currentPage);
        });
    }

    updatePageButtons() {
        this.prevPageBtn.disabled = this.currentPage <= 1;
        this.nextPageBtn.disabled = this.currentPage >= this.totalPages;
    }

    updateZoomLevel() {
        this.zoomLevelEl.textContent = Math.round(this.scale * 100) + '%';
    }

    destroy() {
        if (this.pdfDoc) {
            this.pdfDoc.destroy();
            this.pdfDoc = null;
        }
    }
}

// ============================================
// URL Previewer
// ============================================
class UrlPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.url = '';
    }

    load() {
        const template = document.getElementById('urlPreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);

        this.setupElements();
        this.bindEvents();

        this.loadContent();
    }

    setupElements() {
        // Get elements from preview template content
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');

        // Don't query .resource-body - this.container IS the resource-body div
        // URL preview elements are direct children of this.container
        this.urlInput = this.container.querySelector('.url-input');
        this.backBtn = this.container.querySelector('.btn-url-back');
        this.forwardBtn = this.container.querySelector('.btn-url-forward');
        this.refreshBtn = this.container.querySelector('.btn-url-refresh');
        this.externalBtn = this.container.querySelector('.btn-url-external');
        this.iframe = this.container.querySelector('.url-iframe');
        this.blockedEl = this.container.querySelector('.url-blocked');
        this.openExternalBtn = this.container.querySelector('.btn-open-external');
    }

    bindEvents() {
        this.backBtn.addEventListener('click', () => {
            if (this.iframe.contentWindow) {
                this.iframe.contentWindow.history.back();
            }
        });

        this.forwardBtn.addEventListener('click', () => {
            if (this.iframe.contentWindow) {
                this.iframe.contentWindow.history.forward();
            }
        });

        this.refreshBtn.addEventListener('click', () => {
            if (this.iframe.src) {
                this.iframe.src = this.iframe.src;
            }
        });

        this.iframe.addEventListener('load', () => {
            this.loadingEl?.classList.add('hidden');
        });

        this.iframe.addEventListener('error', () => {
            this.showBlocked();
        });

        this.openExternalBtn.addEventListener('click', () => {
            if (this.url) {
                window.open(this.url, '_blank');
            }
        });
    }

    async loadContent() {
        this.showLoading();

        try {
            const source = await this.fetchSource();
            this.url = source.url;

            if (this.url) {
                this.urlInput.value = this.url;
                this.externalBtn.href = this.url;
                this.openExternalBtn.href = this.url;

                // Set iframe src with a timeout to detect blocking
                this.iframe.src = this.url;

                // Show content after a short delay
                setTimeout(() => {
                    this.showContent();
                }, 500);

                // Check if the iframe was blocked
                setTimeout(() => {
                    if (this.iframe.contentWindow === null) {
                        this.showBlocked();
                    }
                }, 2000);
            } else {
                this.showError('이 자료에는 URL이 없습니다');
            }
        } catch (error) {
            this.showError('URL을 불러오는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    showBlocked() {
        this.iframe.style.display = 'none';
        this.blockedEl.style.display = 'flex';
        this.loadingEl?.classList.add('hidden');
    }
}

// 초기화
document.addEventListener('DOMContentLoaded', () => {
    window.app = new OpenNotebook();
});
