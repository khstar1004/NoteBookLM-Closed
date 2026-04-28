class OpenNotebook {
    constructor() {
        this.notebooks = [];
        this.currentNotebook = null;
        this.apiBase = '/api';
        this.currentChatSession = null;
        this.chatSessions = []; // 세션 목록 저장
        this.currentPublicToken = null;
        this.notes = [];
        this.currentSources = [];
        this.currentNote = null;
        this.chatRequestInFlight = false;
        this.notePollingIntervals = new Map();
        this.notePollingInFlight = new Set();
        this.pptCompletionNotified = new Map();
        this.pptNotificationPermissionRequested = false;
        this.pptStageScaleObserver = null;
        this.pptHtmlFrameResizeObserver = null;
        this.pptHtmlFrameResizeHandler = null;
        this.secondaryTransformsExpanded = false;
        this.noteFilters = {
            query: '',
            type: 'all',
            sort: 'updated_desc'
        };
        this.notebookSearchQuery = '';

        // Auth state
        this.token = readLegacyToken();
        this.currentUser = null;

        // 로컬 캐시 초기화 (5분TTL)
        this.cache = new LocalCache(5);

        // Resource Tab Manager
        this.resourceTabManager = new ResourceTabManager(this);

        // Infograph styles
        this.infographStyles = [];
        this.selectedInfographStyle = null; // null means default
        this.infographStylesLoaded = false;
        this.pptTemplates = PPT_TEMPLATE_OPTIONS.map(template => ({
            ...template,
            preview: { ...template.preview },
        }));
        this.transformSetupState = null;
        this.transformSetupDrafts = {};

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
            hwp_document: '한글 문서',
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
            this.clearAllNotePolling();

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
            this.currentNote = null;
            this.currentSources = sources;
            this.notes = notes.map(note => this.normalizeNote(note));
            this.secondaryTransformsExpanded = false;

            // 먼저 노트 목록 탭을 표시합니다 (컨테이너 생성)
            this.showNotesListTab();

            // 소스 목록 렌더링
            await this.renderSourcesList(sources);

            // notes를 컴팩트 그리드 뷰로 렌더링 (컨테이너 생성됨)
            await this.renderNotesCompactGridPublic(notes);

            // 읽기 전용 모드로 설정
            this.setReadOnlyMode(true);
            this.updateHwpEditorLink();
            this.syncSecondaryTransformLane();
            this.updateStudioFocus();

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
        this.clearAllNotePolling();
        this.currentPublicToken = null;
        this.currentNotebook = null;
        this.currentSources = [];
        this.notes = [];
        this.currentNote = null;
        this.updateHwpEditorLink();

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
            const deleteNotebookBtn = document.getElementById('btnDeleteNotebook');
            if (deleteNotebookBtn) deleteNotebookBtn.style.display = 'none';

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
            const deleteNotebookBtn = document.getElementById('btnDeleteNotebook');
            if (deleteNotebookBtn) deleteNotebookBtn.style.display = '';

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

        this.updateStudioFocus();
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

    toggleSecondaryTransforms(forceExpanded = null) {
        const nextState = typeof forceExpanded === 'boolean'
            ? forceExpanded
            : !this.secondaryTransformsExpanded;

        this.secondaryTransformsExpanded = nextState;
        this.syncSecondaryTransformLane();
    }

    syncSecondaryTransformLane() {
        const lane = document.getElementById('secondaryTransformLane');
        const toggleBtn = document.getElementById('btnToggleSecondaryTransforms');
        if (!lane || !toggleBtn) return;

        lane.classList.toggle('is-collapsed', !this.secondaryTransformsExpanded);
        lane.classList.toggle('is-expanded', this.secondaryTransformsExpanded);
        toggleBtn.textContent = this.secondaryTransformsExpanded ? '보조 포맷 접기' : '보조 포맷 펼치기';
        toggleBtn.setAttribute('aria-expanded', this.secondaryTransformsExpanded ? 'true' : 'false');
    }

    getStudioFocusState() {
        const sourceCount = Array.isArray(this.currentSources) ? this.currentSources.length : 0;
        const noteCount = Array.isArray(this.notes) ? this.notes.length : 0;
        const noteTypes = new Set((this.notes || []).map(note => note?.type).filter(Boolean));
        const hasStructure = noteTypes.has('summary') || noteTypes.has('outline') || noteTypes.has('insight');
        const hasVisual = noteTypes.has('infograph') || noteTypes.has('ppt');
        const hasDataView = noteTypes.has('data_table') || noteTypes.has('data_chart');

        if (this.currentPublicToken) {
            return {
                title: '공개 아카이브 탐색 모드',
                description: '이 노트북은 참고용으로 열려 있습니다. 결과물 흐름을 살펴보고 필요한 포맷만 읽어보세요.',
                actionType: '',
                actionLabel: '',
                metrics: [
                    { label: `자료 ${sourceCount}개`, state: sourceCount > 0 ? 'ready' : 'pending' },
                    { label: `노트 ${noteCount}개`, state: noteCount > 0 ? 'ready' : 'pending' },
                    { label: '읽기 전용', state: 'muted' }
                ]
            };
        }

        if (sourceCount === 0) {
            return {
                title: '1단계. 자료를 먼저 쌓으세요',
                description: '지금 스튜디오는 너무 많은 버튼부터 보여줍니다. 실제로는 자료가 없으면 어떤 변환도 의미가 없습니다.',
                actionType: '',
                actionLabel: '',
                metrics: [
                    { label: '자료 없음', state: 'pending' },
                    { label: '구조화 대기', state: 'muted' },
                    { label: '결과물 대기', state: 'muted' }
                ]
            };
        }

        if (!hasStructure) {
            return {
                title: '2단계. 요약이나 개요로 뼈대를 만드세요',
                description: 'FAQ, 퀴즈, 팟캐스트보다 먼저 핵심 구조를 고정해야 이후 결과물 품질이 안정됩니다.',
                actionType: 'summary',
                actionLabel: '요약부터 시작',
                metrics: [
                    { label: `자료 ${sourceCount}개`, state: 'ready' },
                    { label: '핵심 구조 미완료', state: 'pending' },
                    { label: `노트 ${noteCount}개`, state: noteCount > 0 ? 'ready' : 'muted' }
                ]
            };
        }

        if (!hasVisual) {
            return {
                title: '3단계. 공유 가능한 결과물로 고정하세요',
                description: '핵심 구조는 잡혔습니다. 이제 슬라이드나 인포그래픽으로 결론을 빠르게 재사용 가능한 형태로 바꾸는 편이 낫습니다.',
                actionType: hasDataView ? 'ppt' : 'infograph',
                actionLabel: hasDataView ? '슬라이드 초안 만들기' : '인포그래픽 만들기',
                metrics: [
                    { label: `자료 ${sourceCount}개`, state: 'ready' },
                    { label: '구조화 완료', state: 'ready' },
                    { label: '시각 결과물 없음', state: 'pending' }
                ]
            };
        }

        return {
            title: '핵심 결과물은 이미 있습니다',
            description: '이제 필요한 보조 포맷만 펼쳐 쓰면 됩니다. FAQ, 퀴즈, 용어집은 메인 산출물을 만든 뒤에 붙는 파생물이어야 합니다.',
            actionType: 'insight',
            actionLabel: '외부 인사이트 확장',
            metrics: [
                { label: `자료 ${sourceCount}개`, state: 'ready' },
                { label: '구조화 완료', state: 'ready' },
                { label: '시각 결과물 준비됨', state: 'ready' }
            ]
        };
    }

    updateStudioFocus() {
        const titleEl = document.getElementById('studioFocusTitle');
        const textEl = document.getElementById('studioFocusText');
        const metricsEl = document.getElementById('studioFocusMetrics');
        const actionBtn = document.getElementById('btnStudioFocusAction');
        if (!titleEl || !textEl || !metricsEl || !actionBtn) return;

        if (!this.currentNotebook) {
            titleEl.textContent = '자료를 먼저 넣으세요';
            textEl.textContent = '변환은 자료가 모였을 때 가장 정확합니다.';
            metricsEl.innerHTML = '';
            actionBtn.classList.add('hidden');
            actionBtn.dataset.type = '';
            return;
        }

        const state = this.getStudioFocusState();
        titleEl.textContent = state.title;
        textEl.textContent = state.description;
        metricsEl.innerHTML = (state.metrics || []).map(metric => `
            <span class="studio-focus-pill is-${metric.state || 'muted'}">${this.escapeHtml(metric.label)}</span>
        `).join('');

        if (state.actionType && !this.currentPublicToken) {
            actionBtn.dataset.type = state.actionType;
            actionBtn.querySelector('span').textContent = state.actionLabel || '추천 작업 열기';
            actionBtn.classList.remove('hidden');
        } else {
            actionBtn.dataset.type = '';
            actionBtn.classList.add('hidden');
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

        if (this.transformSetupState?.type === 'infograph') {
            this.updateTransformSetupContext('infograph');
        }

        this.showToast(
            styleId ? '인포그래픽 스타일을 저장했습니다. 생성 시 적용됩니다.' : '인포그래픽 스타일을 기본값으로 되돌렸습니다.',
            'success'
        );
    }

    getSelectedInfographStyle() {
        if (!this.selectedInfographStyle) {
            return null;
        }

        return this.infographStyles.find(style => style.id === this.selectedInfographStyle) || null;
    }

    inferPptTemplateId(content = '') {
        const styleText = this.extractPptStyleInstructions(content).toLowerCase();
        if (!styleText) {
            return '';
        }

        if (styleText.includes('notebooklm night') || styleText.includes('notebooklm dark')) return 'basic-dark';
        if (styleText.includes('red-accent publication') || styleText.includes('붉은 포인트') || styleText.includes('출판형')) return 'basic-light';
        if (styleText.includes('notebooklm') || styleText.includes('research notebook') || styleText.includes('source notebook')) return 'basic-light';
        if (styleText.includes('light slides') || styleText.includes('genspark basic') || styleText.includes('basic light')) return 'basic-light';
        if (styleText.includes('dark slides') || styleText.includes('high-contrast')) return 'basic-dark';
        if (styleText.includes('typographic grid') || styleText.includes('pentagram')) return 'pentagram-grid';
        if (styleText.includes('scientific data') || styleText.includes('data narrative') || styleText.includes('fathom')) return 'fathom-data';
        if (styleText.includes('muller') || styleText.includes('swiss grid') || styleText.includes('modernist poster')) return 'muller-swiss';
        if (styleText.includes('takram') || styleText.includes('system design')) return 'takram-system';
        if (styleText.includes('quiet minimal') || styleText.includes('kenya hara')) return 'quiet-minimal';
        if (styleText.includes('marp gaia')) return 'marp-gaia';
        if (styleText.includes('reveal.js') || styleText.includes('swiss modernist')) return 'reveal-swiss';
        if (styleText.includes('slidev') || styleText.includes('editorial')) return 'slidev-editorial';
        if (styleText.includes('pptxgenjs') || styleText.includes('slide master')) return 'master-slate';
        if (styleText.includes('포렌식 클레임 보드') || styleText.includes('forensic')) return 'forensic-board';
        return '';
    }

    getPptTemplateOption(templateId, content = '') {
        const resolvedId = templateId || this.inferPptTemplateId(content);
        return this.pptTemplates.find(template => template.id === resolvedId) || null;
    }

    getTransformSetupConfig(type) {
        const typeName = this.noteTypeNameMap[type] || '변환';
        const base = {
            title: `${typeName} 설정`,
            subtitle: `자료를 ${typeName} 형식으로 만들기 전에 방향을 정하세요.`,
            presetLabel: '형식',
            defaultPreset: 'default',
            defaultLength: 'medium',
            generateLabel: `${typeName} 생성`,
            guidePlaceholder: '원하는 방향, 강조할 포인트, 제외할 요소를 적어주세요.',
            guideHelp: '예: 임원 보고용, 비교 중심, 근거 먼저 제시, 표는 간결하게 정리',
            presetOptions: [
                {
                    id: 'default',
                    title: '기본',
                    description: '자료의 핵심을 균형 있게 재구성합니다.',
                    instruction: `전체 자료를 바탕으로 균형 잡힌 ${typeName} 결과물을 작성하세요.`,
                },
                {
                    id: 'deep',
                    title: '상세',
                    description: '핵심 근거와 세부 맥락을 더 촘촘하게 담습니다.',
                    instruction: `핵심 근거와 맥락을 충분히 담은 상세한 ${typeName} 결과물을 작성하세요.`,
                },
            ],
        };

        const configs = {
            summary: {
                title: '요약 설정',
                subtitle: '빠르게 읽는 브리핑부터 밀도 높은 정리본까지 선택할 수 있습니다.',
                presetOptions: [
                    {
                        id: 'briefing',
                        title: '브리핑 문서',
                        description: '핵심 판단과 결론이 먼저 보이는 압축형 요약입니다.',
                        instruction: '의사결정자가 빠르게 읽을 수 있는 브리핑 문서 형태로 요약하세요. 핵심 판단과 결론을 먼저 제시하세요.',
                    },
                    {
                        id: 'deep_summary',
                        title: '상세 정리',
                        description: '배경, 근거, 세부 포인트까지 함께 정리합니다.',
                        instruction: '배경과 근거를 충분히 포함한 상세 정리 문서로 요약하세요.',
                    },
                ],
                guidePlaceholder: '예: 군수 관점 중심으로, 최근 변화만, 리스크와 시사점 포함',
            },
            faq: {
                title: 'FAQ 설정',
                subtitle: '누가 읽을 FAQ인지 정하면 질문 구성 방식이 달라집니다.',
                presetOptions: [
                    {
                        id: 'practical_faq',
                        title: '실무 FAQ',
                        description: '업무 중 바로 참고할 질문과 답변으로 구성합니다.',
                        instruction: '실무자가 바로 참고할 수 있는 FAQ로 작성하세요. 자주 부딪히는 질문을 우선 배치하세요.',
                    },
                    {
                        id: 'learning_faq',
                        title: '학습 FAQ',
                        description: '처음 읽는 사람도 이해하기 쉬운 설명형 FAQ입니다.',
                        instruction: '입문자가 이해하기 쉬운 설명형 FAQ로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 초심자 대상, 오해하기 쉬운 질문 우선, 정의 먼저 설명',
            },
            study_guide: {
                title: '학습 가이드 설정',
                subtitle: '시험 대비용인지, 개념 정리용인지에 따라 구조를 바꿉니다.',
                presetOptions: [
                    {
                        id: 'exam_ready',
                        title: '시험 대비',
                        description: '핵심 개념, 암기 포인트, 점검 질문을 중심으로 만듭니다.',
                        instruction: '시험 대비용 학습 가이드로 작성하세요. 핵심 개념, 암기 포인트, 점검 질문을 포함하세요.',
                    },
                    {
                        id: 'concept_mastery',
                        title: '개념 정리',
                        description: '개념 간 관계와 맥락을 이해하기 쉽게 풀어냅니다.',
                        instruction: '개념 간 관계와 맥락을 이해하기 쉬운 학습 가이드로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 용어 정의를 먼저, 표와 예시 포함, 자기점검 문제 5개 추가',
            },
            outline: {
                title: '개요 설정',
                subtitle: '문서 구조를 잡는 개요인지, 발표 흐름을 위한 개요인지 선택하세요.',
                presetOptions: [
                    {
                        id: 'structure_first',
                        title: '구조 우선',
                        description: '문서의 계층과 논리 순서를 선명하게 잡습니다.',
                        instruction: '문서 구조와 논리 계층이 먼저 보이도록 체계적인 개요를 작성하세요.',
                    },
                    {
                        id: 'story_flow',
                        title: '발표 흐름',
                        description: '앞뒤 연결이 자연스러운 서사형 개요를 만듭니다.',
                        instruction: '청중이 따라가기 쉬운 발표 흐름 중심의 개요를 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 보고서 목차 초안용, 3단 구조로, 중복 항목 제거',
            },
            hwp_document: {
                title: '한글 문서 생성',
                subtitle: '군 문서와 공무원 한글 문서 기본 템플릿에 맞춰 초안을 만들고 편집기로 엽니다.',
                presetLabel: '문서 유형',
                defaultPreset: 'military_plan',
                defaultLength: 'long',
                generateLabel: '한글 문서 초안 생성',
                guidePlaceholder: '예: 3박 4일 부대 행사계획, 일정표 포함, 준비물과 행정사항을 마지막에 정리',
                guideHelp: '군 문서 표제, 결재란, 문서정보, □/○/※ 항목, 세부계획 표, 준비물/행정사항 반영 여부를 생성 후 자동 점검합니다.',
                presetOptions: [
                    {
                        id: 'military_plan',
                        title: '군 계획서',
                        description: '작전, 훈련, 행사, 여행계획처럼 일정표와 준비물이 핵심인 군 문서입니다.',
                        instruction: '군 문서 전용 HWP 템플릿으로 작성하세요. 제목 상단 파란 구분선, 결재/검토 표, 개요 및 목적, 일시, 장소, 세부계획 표, 준비물, 행정사항, 안전 및 유의사항을 포함하세요.',
                    },
                    {
                        id: 'military_report',
                        title: '군 보고서',
                        description: '지휘관 보고, 상황 분석, 동원 병력, 조치사항을 정리합니다.',
                        instruction: '군 보고 문서 형식으로 작성하세요. 결재/검토 표, 문서정보, 개요 및 목적, 상황, 판단, 세부계획/대응방안, 동원 병력/소요, 행정사항, 지휘 및 협조사항을 포함하세요.',
                    },
                    {
                        id: 'military_notice',
                        title: '모집/공지',
                        description: '모집계획, 지원자격, 제출서류, 추진일정을 공고형 문서로 정리합니다.',
                        instruction: '군 모집공고 또는 공지형 한글 문서로 작성하세요. 제목 아래 공고 요지, 모집인원, 지원자격, 제출서류, 전형/추진일정, 행정사항을 포함하세요.',
                    },
                    {
                        id: 'report',
                        title: '보고서',
                        description: '목적, 배경, 분석, 결론과 조치사항을 갖춘 업무 문서입니다.',
                        instruction: '공공기관/군 업무 보고서 형식으로 작성하세요. 공무원 한글 문서 표제, 목적, 배경, 핵심 내용, 판단, 조치사항을 포함하세요.',
                    },
                    {
                        id: 'brief',
                        title: '브리핑',
                        description: '핵심 판단과 요점이 먼저 보이는 간결한 보고 문서입니다.',
                        instruction: '상급자 브리핑용 한글 문서 초안으로 작성하세요. 핵심 판단, 주요 근거, 요청 사항을 앞부분에 배치하고 공무원 문서 항목 체계를 유지하세요.',
                    },
                    {
                        id: 'memo',
                        title: '검토 메모',
                        description: '쟁점, 검토 의견, 후속 과제를 빠르게 확인하는 문서입니다.',
                        instruction: '검토 메모 형식으로 작성하세요. 쟁점, 검토 의견, 리스크, 후속 과제를 명확히 구분하고 번호식 장/절과 □/○ 항목을 사용하세요.',
                    },
                    {
                        id: 'minutes',
                        title: '회의록',
                        description: '논의 내용, 결정 사항, 담당자와 기한을 정리합니다.',
                        instruction: '회의록 형식의 한글 문서로 작성하세요. 회의 개요, 안건, 논의 요지, 결정 사항, 조치 과제를 공무원 문서 양식으로 포함하세요.',
                    },
                ],
            },
            podcast: {
                title: '팟캐스트 설정',
                subtitle: '설명형 오디오인지, 대화형 스크립트인지 방향을 정합니다.',
                presetOptions: [
                    {
                        id: 'explanatory',
                        title: '설명형',
                        description: '차분하게 풀어가는 해설 중심 오디오 구성입니다.',
                        instruction: '차분한 설명형 팟캐스트 스크립트로 작성하세요. 맥락 설명과 전환 문장을 충분히 넣으세요.',
                    },
                    {
                        id: 'conversational',
                        title: '대화형',
                        description: '질문과 반응이 살아 있는 대화형 구성입니다.',
                        instruction: '진행자와 게스트가 대화하듯 자연스러운 팟캐스트 스크립트로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 진행자 2인 구성, 군 전문 방송 톤, 도입 훅 추가',
            },
            timeline: {
                title: '타임라인 설정',
                subtitle: '사건의 시간 흐름만 볼지, 변화 원인까지 함께 볼지 선택하세요.',
                presetOptions: [
                    {
                        id: 'event_sequence',
                        title: '사건 중심',
                        description: '언제 무엇이 일어났는지 선명하게 정리합니다.',
                        instruction: '날짜와 사건 순서가 명확한 타임라인으로 작성하세요.',
                    },
                    {
                        id: 'cause_effect',
                        title: '원인과 변화',
                        description: '사건 사이의 연결과 전환점을 함께 설명합니다.',
                        instruction: '주요 사건뿐 아니라 변화의 원인과 결과도 함께 설명하는 타임라인을 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 조직 개편 기준, 분기점 강조, 최근 10년 중심',
            },
            glossary: {
                title: '용어집 설정',
                subtitle: '기초 용어 정리인지, 전문 용어 해설인지 선택하세요.',
                presetOptions: [
                    {
                        id: 'starter_terms',
                        title: '기본 용어',
                        description: '처음 읽는 사람에게 필요한 용어부터 정리합니다.',
                        instruction: '입문자도 이해할 수 있는 기본 용어집으로 작성하세요.',
                    },
                    {
                        id: 'expert_terms',
                        title: '심화 용어',
                        description: '전문 문맥과 차이를 함께 설명하는 심화 용어집입니다.',
                        instruction: '전문 용어의 차이와 맥락까지 설명하는 심화 용어집으로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 약어 풀어서, 혼동되는 용어 비교, 사례 한 줄 포함',
            },
            quiz: {
                title: '퀴즈 설정',
                subtitle: '이해 점검용인지, 난도 높은 평가용인지 먼저 정합니다.',
                presetOptions: [
                    {
                        id: 'checkup',
                        title: '이해 점검',
                        description: '핵심 개념을 확인하는 문제 위주로 만듭니다.',
                        instruction: '핵심 개념 이해 여부를 점검하는 퀴즈로 작성하세요.',
                    },
                    {
                        id: 'challenge',
                        title: '도전 문제',
                        description: '추론과 적용이 필요한 문제 비중을 높입니다.',
                        instruction: '추론과 적용 능력을 평가하는 도전 문제 중심 퀴즈로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 객관식 위주, 정답 해설 포함, 함정 문제 2개 추가',
            },
            mindmap: {
                title: '마인드맵 설정',
                subtitle: '계층을 먼저 볼지, 관계망을 먼저 볼지 선택하세요.',
                presetOptions: [
                    {
                        id: 'hierarchy',
                        title: '계층 구조',
                        description: '상위 개념과 하위 개념이 분명한 구조입니다.',
                        instruction: '상위-하위 관계가 분명한 계층 구조형 마인드맵으로 작성하세요.',
                    },
                    {
                        id: 'connections',
                        title: '관계 지도',
                        description: '주제 사이의 연결과 상호작용을 더 강조합니다.',
                        instruction: '개념 간 연결과 상호작용이 드러나는 관계 중심 마인드맵으로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 조직도처럼, 기능별 묶음, 중복 노드 제거',
            },
            infograph: {
                title: '인포그래픽 설정',
                subtitle: '한 장 포스터형인지, 정보판형인지 선택한 뒤 가이드를 더하세요.',
                presetOptions: [
                    {
                        id: 'poster',
                        title: '핵심 포스터',
                        description: '메시지가 빠르게 보이는 압축형 한 장 포스터입니다.',
                        instruction: '메시지가 빠르게 보이는 핵심 포스터형 인포그래픽으로 작성하세요.',
                    },
                    {
                        id: 'board',
                        title: '정보 보드',
                        description: '세부 데이터와 구조를 촘촘히 담는 정보판 형식입니다.',
                        instruction: '데이터와 구조를 촘촘히 담는 정보 보드형 인포그래픽으로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 감사 문서 톤, 비교표 중심, 붉은 경고색 최소화',
                guideHelp: '선택한 스타일과 함께 반영됩니다. 시각 톤, 포함할 도표, 강조할 숫자를 적어주세요.',
            },
            ppt: {
                title: '슬라이드 덱 설정',
                subtitle: '자료 성격에 맞는 시각 규칙을 고르면, LLM이 그 규칙 안에서 슬라이드를 조립합니다.',
                templateLabel: '템플릿',
                defaultTemplate: this.pptTemplates[0]?.id || 'basic-light',
                templateOptions: this.pptTemplates,
                presetOptions: [
                    {
                        id: 'detailed_deck',
                        title: '상세 덱',
                        description: '읽고 공유하기 좋은 문서형 슬라이드로 구성합니다.',
                        instruction: '읽고 공유하기 좋은 상세한 문서형 슬라이드 덱으로 작성하세요. 각 슬라이드에 제목, 부제, 구조, 핵심 근거를 충분히 담으세요.',
                    },
                    {
                        id: 'presenter_slides',
                        title: '발표자 슬라이드',
                        description: '핵심 문장과 장면 전환이 선명한 발표용 슬라이드입니다.',
                        instruction: '발표자가 말로 보완하기 좋은 발표자용 슬라이드로 작성하세요. 슬라이드당 텍스트 밀도는 낮추고 메시지 전환은 선명하게 유지하세요.',
                    },
                ],
                guidePlaceholder: '예: 밝은 바탕, 첫 장은 제목만, 본문은 2열 레이아웃',
                guideHelp: '기본 템플릿은 출발점입니다. 실제 화면 구성은 생성 시 LLM이 코드처럼 다시 조립합니다.',
            },
            data_table: {
                title: '데이터 표 설정',
                subtitle: '핵심 비교표인지, 상세 근거표인지 선택하세요.',
                presetOptions: [
                    {
                        id: 'executive_table',
                        title: '핵심 비교표',
                        description: '항목 간 차이가 바로 보이는 요약 표입니다.',
                        instruction: '핵심 비교 포인트가 바로 보이는 요약 표로 작성하세요.',
                    },
                    {
                        id: 'reference_table',
                        title: '상세 근거표',
                        description: '세부 수치와 보조 열이 포함된 참고용 표입니다.',
                        instruction: '세부 수치와 보조 열을 충분히 담은 참고용 상세 표로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 금액 열 강조, 단위 통일, 결측값 표시',
            },
            data_chart: {
                title: '데이터 차트 설정',
                subtitle: '추세를 보여줄지, 항목 비교를 보여줄지 선택하세요.',
                presetOptions: [
                    {
                        id: 'trend',
                        title: '추세 중심',
                        description: '시간 흐름이나 변화 방향이 드러나는 차트를 만듭니다.',
                        instruction: '시간 흐름과 변화 방향이 잘 드러나는 차트로 작성하세요.',
                    },
                    {
                        id: 'comparison',
                        title: '비교 중심',
                        description: '항목 간 격차와 상대 크기를 분명히 보여줍니다.',
                        instruction: '항목 간 비교와 격차가 선명한 차트로 작성하세요.',
                    },
                ],
                guidePlaceholder: '예: 막대차트 우선, 단위 표시, 색상은 2개만 사용',
            },
        };

        return {
            ...base,
            ...(configs[type] || {}),
        };
    }

    setTransformSetupDraft(type, patch = {}) {
        this.transformSetupDrafts[type] = {
            ...(this.transformSetupDrafts[type] || {}),
            ...patch,
        };
    }

    formatPptTemplateSpecList(items = []) {
        return (Array.isArray(items) ? items : [])
            .filter(Boolean)
            .map(item => `- ${item}`)
            .join('\n');
    }

    buildPptTemplatePromptPack(template = {}) {
        const preview = template.preview || {};
        const spec = template.promptSpec || {};
        const palette = [
            `surface: ${preview.surface || '#F3F0E8'}`,
            `inverse: ${preview.surfaceInverse || '#1C2228'}`,
            `ink: ${preview.ink || '#1F2328'}`,
            `primary: ${preview.primary || '#245C7A'}`,
            `accent: ${preview.accent || '#C48A2A'}`,
            `danger: ${preview.danger || '#A63D40'}`,
            `muted: ${preview.muted || '#6B7280'}`,
        ].join('\n');
        const slideRhythm = this.formatPptTemplateSpecList(spec.slideRhythm);
        const required = this.formatPptTemplateSpecList(spec.required);
        const avoid = this.formatPptTemplateSpecList(spec.avoid);

        return [
            `슬라이드 템플릿 지침:`,
            `선택된 템플릿 "${template.name}" (${template.benchmark})의 생성 계약을 실제 HTML/CSS 슬라이드에 반영하세요.`,
            `<TEMPLATE_PROMPT_SPEC id="${template.id || 'basic-light'}">`,
            `design_dna: ${spec.dna || template.description || template.instruction || '선택 템플릿의 시각 규칙을 유지'}`,
            `layout_system: ${spec.layoutSystem || template.instruction || '템플릿별 레이아웃 규칙을 유지'}`,
            `palette:\n${palette}`,
            slideRhythm ? `slide_rhythm:\n${slideRhythm}` : '',
            required ? `required_elements:\n${required}` : '',
            avoid ? `avoid:\n${avoid}` : '',
            `base_instruction: ${template.instruction || ''}`,
            `</TEMPLATE_PROMPT_SPEC>`,
            `위 TEMPLATE_PROMPT_SPEC는 화면에 노출하지 말고, 최종 슬라이드의 구조, 색, 위계, HTML/CSS 구성에만 반영하세요.`,
        ].filter(Boolean).join('\n');
    }

    buildHwpTemplatePromptPack(preset = {}) {
        const selectedProfile = String(preset?.id || '').startsWith('military') ? 'military' : 'public-official';
        return [
            '한글 문서 기본 템플릿 지침:',
            `selected_profile: ${selectedProfile}`,
            '<HWP_PUBLIC_OFFICIAL_TEMPLATE id="public-official-report">',
            'design_context: 사용자가 제공한 공무원 보고서/추진계획/회의자료/문서제목 양식 이미지를 기준으로 한 HWP 문서 양식입니다.',
            'title_block: 첫 줄은 큰 문서 제목, 앞뒤에는 얇은 장식선 또는 구분선을 둡니다. 다음 줄에는 작성일/부서/작성자/보고 대상 메타 정보를 한 줄로 배치합니다.',
            'section_system: 기본 보고서는 1. 개요, 2. 배경 및 검토, 3. 주요 내용, 4. 종합 판단 및 조치사항 순서로 작성합니다. 회의록/브리핑은 문서 유형에 맞춰 제목만 조정합니다.',
            'official_bullets: 큰 항목은 □, 세부 항목은 ○, 참고는 ※, 하위 절은 가./나./다.를 사용합니다.',
            'table_rule: 표가 필요하면 마크다운 표가 아니라 탭 구분 표를 사용하고, 표 제목/헤더/최소 2개 행/표 해석 1문장을 포함합니다.',
            'style_rule: 문체는 공무원 보고 문체로, 과장 없이 ~함/~필요/~검토/~추진 중심으로 씁니다.',
            'avoid: HTML/CSS/마크다운 코드블록/템플릿 설명 라벨/작성 지침/사용자 가이드 라벨을 최종 본문에 노출하지 않습니다.',
            '</HWP_PUBLIC_OFFICIAL_TEMPLATE>',
            '<HWP_MILITARY_TEMPLATE id="military-field-document">',
            'design_context: 사용자가 제공한 군 여행계획, 침공계획 보고, 해병대 모집계획 양식 이미지를 기준으로 한 군 문서 양식입니다.',
            'title_block: 중앙 굵은 제목, 상하 파란 구분선, 우측 결재란을 연상시키는 결재/검토 탭 표를 둡니다.',
            'admin_header: 구분/기안/검토/결재 또는 문서번호/보존기간/공개구분/작성부대/작성일 같은 문서정보 표를 둡니다. 자료에 없으면 확인 필요로 씁니다.',
            'plan_sections: 계획형은 □ 개요 및 목적, □ 일시, □ 장소, □ 대상/참가인원, □ 세부계획, □ 준비물, □ 행정사항, □ 안전 및 유의사항 순서로 작성합니다.',
            'report_sections: 보고형은 □ 개요 및 목적, □ 상황, □ 판단, □ 세부계획/대응방안, □ 동원 병력/소요, □ 행정사항, □ 지휘 및 협조사항 순서로 작성합니다.',
            'notice_sections: 모집/공지형은 공고 요지, 1. 모집인원, 2. 지원자격, 3. 제출서류, 4. 전형/추진일정, 5. 행정사항 순서로 작성합니다.',
            'schedule_table: 세부계획은 탭 구분 표로 작성하고 기본 열은 구분, 시간, 내용, 책임/담당, 비고입니다. 여러 날이면 일자별 블록을 나눕니다.',
            'military_tone: 군 보고 문체로 ~함, ~예정, ~필요, ~확인, ~조치, ~유지를 사용하고 자료에 없는 병력/장비/부대명/일정은 추정하지 않습니다.',
            '</HWP_MILITARY_TEMPLATE>',
            'selected_profile이 military이면 HWP_MILITARY_TEMPLATE을 우선 적용하고, public-official이면 HWP_PUBLIC_OFFICIAL_TEMPLATE을 우선 적용하세요. 템플릿 라벨은 화면에 출력하지 말고 최종 한글 문서의 제목, 결재란, 문서정보, 장/절 구조, 항목 체계, 표 구성에만 반영하세요.',
        ].join('\n');
    }

    getHwpDocumentPreviewSpec(presetId = 'military_plan') {
        const specs = {
            military_plan: {
                label: '군 계획서',
                profile: 'military',
                title: '18-3 오키나와 - 마야코지마 여행계획',
                subtitle: '작전, 훈련, 행사, 여행계획형 문서',
                summary: '일정표와 준비물, 행정사항이 한눈에 보이도록 군 문서 표제와 세부계획 표를 우선 배치합니다.',
                tags: ['결재란', '파란 구분선', '세부계획 표', '준비물'],
                admin: [
                    ['등록번호', '확인 필요'],
                    ['보존기간', '1년'],
                    ['공개구분', '비공개'],
                    ['작성부대', '확인 필요'],
                ],
                approval: ['기안', '검토', '결재'],
                sections: [
                    { title: '개요 및 목적', bullets: ['부대 행사 또는 이동 목적을 2문장 이내로 정리함', '안전관리와 통제 중점을 함께 명시함'] },
                    { title: '일시', bullets: ['기간, 집결 시간, 복귀 시간을 확인 필요 항목으로 구분함'] },
                    { title: '세부계획', bullets: ['일자별 시간표를 표로 작성하고 책임자를 함께 표기함'] },
                    { title: '준비물 및 행정사항', bullets: ['개인 준비물, 공용 준비물, 보고/연락체계를 분리함'] },
                ],
                table: {
                    caption: '세부계획',
                    headers: ['구분', '시간', '내용', '담당', '비고'],
                    rows: [
                        ['1일차', '08:00', '집결 및 인원점검', '행정반', '명단 확인'],
                        ['1일차', '09:00', '출발 및 이동통제', '통제관', '안전교육'],
                        ['2일차', '14:00', '주요 일정 수행', '담당자', '사진 기록'],
                    ],
                },
                checks: ['상단 결재/검토 표 유지', '□/○ 항목 체계 적용', '시간표는 탭 구분 표로 생성', '자료에 없는 값은 확인 필요 처리'],
                footer: '- 1 -',
            },
            military_report: {
                label: '군 보고서',
                profile: 'military',
                title: '차 행성 침공계획 [보고]',
                subtitle: '상황 분석, 동원 병력, 조치사항 보고형 문서',
                summary: '지휘관 보고에 필요한 상황, 판단, 대응방안, 동원 병력/소요를 좌우 균형형 보고서로 정리합니다.',
                tags: ['문서정보', '상황/판단', '동원 병력', '행정사항'],
                admin: [
                    ['문서번호', '확인 필요'],
                    ['작성일자', '확인 필요'],
                    ['보고대상', '확인 필요'],
                    ['보안등급', '확인 필요'],
                ],
                approval: ['기안', '검토', '결재'],
                sections: [
                    { title: '개요 및 목적', bullets: ['보고 배경과 핵심 판단을 첫 화면에서 확인 가능하게 정리함'] },
                    { title: '상황', bullets: ['현재 상황, 제한사항, 위험요인을 항목별로 구분함'] },
                    { title: '판단 및 대응방안', bullets: ['조치 우선순위와 필요 자원을 명확히 제시함'] },
                    { title: '행정사항', bullets: ['협조 부서, 보고 주기, 후속 확인사항을 정리함'] },
                ],
                table: {
                    caption: '동원 병력 및 소요',
                    headers: ['구분', '소요', '현황', '조치', '비고'],
                    rows: [
                        ['병력', '확인 필요', '자료 확인', '편성 검토', '추정 금지'],
                        ['장비', '확인 필요', '자료 확인', '가용성 확인', '추가 확인'],
                        ['지원', '확인 필요', '자료 확인', '협조 요청', '담당 지정'],
                    ],
                },
                checks: ['보고형 장/절 구조', '상황-판단-조치 흐름', '동원 병력 표 포함', '과장 없는 군 보고 문체'],
                footer: '- 1 -',
            },
            military_notice: {
                label: '모집/공지',
                profile: 'military',
                title: '제125기 해병대 사관후보생 모집계획',
                subtitle: '모집공고, 지원자격, 제출서류 공지형 문서',
                summary: '공고 요지 박스와 번호식 본문을 사용해 모집인원, 지원자격, 제출서류, 추진일정을 읽기 쉽게 구성합니다.',
                tags: ['공고 박스', '번호식 본문', '지원자격', '추진일정'],
                notice: '제125기 해병대 사관후보생 모집계획을 아래와 같이 공고합니다.',
                admin: [
                    ['기안', '확인 필요'],
                    ['검토', '확인 필요'],
                    ['결재', '확인 필요'],
                    ['전문', '확인 필요'],
                ],
                approval: ['기안', '검토', '결재'],
                sections: [
                    { title: '1. 모집인원', bullets: ['모집 계열과 인원을 표 또는 항목으로 구분함'] },
                    { title: '2. 지원자격', bullets: ['연령, 학력, 복무기간, 제한사항을 가./나. 체계로 정리함'] },
                    { title: '3. 제출서류', bullets: ['필수 제출물과 제출기한을 분리해 명시함'] },
                    { title: '4. 전형/추진일정', bullets: ['접수, 평가, 발표, 입영 일정을 순서대로 작성함'] },
                ],
                table: {
                    caption: '추진일정',
                    headers: ['구분', '일정', '내용', '담당', '비고'],
                    rows: [
                        ['접수', '확인 필요', '지원서 접수', '담당부서', '온라인/방문'],
                        ['평가', '확인 필요', '서류 및 면접', '평가반', '별도 통보'],
                        ['발표', '확인 필요', '합격자 공지', '담당부서', '확인 필요'],
                    ],
                },
                checks: ['공고 요지 박스', '지원자격 장/절', '제출서류/추진일정 포함', '날짜 미확정 시 확인 필요'],
                footer: '5 - 1',
            },
            report: {
                label: '보고서',
                profile: 'public',
                title: '업무 검토보고',
                subtitle: '목적, 배경, 분석, 결론과 조치사항',
                summary: '공무원 보고서의 문서 제목 양식, 메타 정보, □/○ 항목, 결론 및 조치사항 순서를 유지합니다.',
                tags: ['공무원 보고서', '문서 제목', '검토 의견', '조치사항'],
                meta: ['2026. 4. 28.(화)', '작성부서: 확인 필요', '보고대상: 확인 필요'],
                sections: [
                    { title: '1. 개요', bullets: ['보고 목적과 검토 범위를 간결하게 제시함'] },
                    { title: '2. 배경 및 검토', bullets: ['관련 경과, 현황, 쟁점을 근거 중심으로 정리함'] },
                    { title: '3. 주요 내용', bullets: ['핵심 검토 결과를 항목별로 구분함'] },
                    { title: '4. 종합 판단 및 조치사항', bullets: ['결론, 후속 조치, 담당 부서와 기한을 명시함'] },
                ],
                table: {
                    caption: '검토 요약',
                    headers: ['구분', '주요 내용', '검토 의견', '조치'],
                    rows: [
                        ['현황', '자료 확인', '추가 검토 필요', '담당 지정'],
                        ['쟁점', '확인 필요', '대안 비교', '후속 보고'],
                    ],
                },
                checks: ['문서 제목 양식', '□/○/※ 항목 사용', '표 해석 문장 포함', '최종 조치사항 정리'],
                footer: '- 1 -',
            },
            brief: {
                label: '브리핑',
                profile: 'public',
                title: '핵심 판단 브리핑',
                subtitle: '핵심 판단과 요청사항 우선 배치',
                summary: '상급자 브리핑용으로 결론을 앞에 두고 근거, 쟁점, 요청사항을 짧게 연결합니다.',
                tags: ['핵심 판단', '요청사항', '근거 요약', '간결한 문체'],
                meta: ['보고일: 확인 필요', '작성부서: 확인 필요', '대상: 확인 필요'],
                sections: [
                    { title: '□ 핵심 판단', bullets: ['첫 문단에서 결론과 필요한 의사결정을 명시함'] },
                    { title: '□ 주요 근거', bullets: ['정량/정성 근거를 3개 이내로 압축함'] },
                    { title: '□ 요청 사항', bullets: ['승인, 협조, 추가 검토 중 필요한 행동을 제시함'] },
                ],
                table: null,
                checks: ['결론 우선', '요점 3개 이내', '요청사항 명확화', '장황한 배경 설명 축소'],
                footer: '- 1 -',
            },
            memo: {
                label: '검토 메모',
                profile: 'public',
                title: '쟁점 검토 메모',
                subtitle: '쟁점, 검토 의견, 리스크, 후속 과제',
                summary: '짧은 검토 문서에 맞춰 쟁점과 의견을 분리하고 후속 과제를 체크리스트처럼 정리합니다.',
                tags: ['쟁점', '검토 의견', '리스크', '후속 과제'],
                meta: ['작성일: 확인 필요', '작성자: 확인 필요', '공유대상: 확인 필요'],
                sections: [
                    { title: '1. 쟁점', bullets: ['검토가 필요한 사안을 한 문장으로 정의함'] },
                    { title: '2. 검토 의견', bullets: ['대안별 장단점과 권고안을 구분함'] },
                    { title: '3. 리스크', bullets: ['불확실성과 보완 필요사항을 명시함'] },
                    { title: '4. 후속 과제', bullets: ['담당자와 기한을 확인 필요로 남겨 추적 가능하게 함'] },
                ],
                table: null,
                checks: ['쟁점/의견 분리', '리스크 명시', '후속 과제 포함', '짧은 문장 유지'],
                footer: '- 1 -',
            },
            minutes: {
                label: '회의록',
                profile: 'public',
                title: '회의 결과 보고',
                subtitle: '논의 내용, 결정 사항, 담당자와 기한',
                summary: '회의 개요, 안건, 논의 요지, 결정 사항, 조치 과제를 한글 문서 표준 구조로 정리합니다.',
                tags: ['회의 개요', '안건', '결정사항', '조치 과제'],
                meta: ['일시: 확인 필요', '장소: 확인 필요', '참석자: 확인 필요'],
                sections: [
                    { title: '1. 회의 개요', bullets: ['회의 목적, 참석자, 진행 시간을 정리함'] },
                    { title: '2. 안건 및 논의 요지', bullets: ['안건별 논의 내용을 요약함'] },
                    { title: '3. 결정 사항', bullets: ['확정된 사항과 보류된 사항을 구분함'] },
                    { title: '4. 조치 과제', bullets: ['담당자, 기한, 확인 방법을 표로 정리함'] },
                ],
                table: {
                    caption: '조치 과제',
                    headers: ['과제', '담당', '기한', '상태'],
                    rows: [
                        ['후속 검토', '확인 필요', '확인 필요', '예정'],
                        ['자료 보완', '확인 필요', '확인 필요', '진행'],
                    ],
                },
                checks: ['회의 개요 포함', '결정/보류 구분', '담당자와 기한 표기', '조치 과제 표 생성'],
                footer: '- 1 -',
            },
        };

        return specs[presetId] || specs.military_plan;
    }

    renderHwpDocumentPreview(spec = {}) {
        const isMilitary = spec.profile === 'military';
        const adminRows = spec.admin || [];
        const metaRows = spec.meta || [];
        const approval = spec.approval || ['기안', '검토', '결재'];
        const table = spec.table;
        const sections = spec.sections || [];

        const adminHtml = isMilitary ? `
            <div class="hwp-preview-admin-row">
                <table class="hwp-preview-info-table" aria-label="문서 정보">
                    <tbody>
                        ${adminRows.map(row => `
                            <tr>
                                <th>${this.escapeHtml(row[0])}</th>
                                <td>${this.escapeHtml(row[1])}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                <table class="hwp-preview-approval-table" aria-label="결재">
                    <thead>
                        <tr>${approval.map(item => `<th>${this.escapeHtml(item)}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                        <tr>${approval.map(() => '<td></td>').join('')}</tr>
                    </tbody>
                </table>
            </div>
        ` : `
            <div class="hwp-preview-public-meta">
                ${metaRows.map(item => `<span>${this.escapeHtml(item)}</span>`).join('')}
            </div>
        `;

        const noticeHtml = spec.notice ? `
            <div class="hwp-preview-notice-box">${this.escapeHtml(spec.notice)}</div>
        ` : '';

        const sectionHtml = sections.map(section => `
            <section class="hwp-preview-doc-section">
                <h5>${this.escapeHtml(section.title)}</h5>
                ${(section.bullets || []).map(line => `
                    <p><span>${isMilitary ? '○' : '□'}</span>${this.escapeHtml(line)}</p>
                `).join('')}
            </section>
        `).join('');

        const tableHtml = table ? `
            <section class="hwp-preview-doc-section hwp-preview-table-section">
                <h5>${this.escapeHtml(table.caption || '세부계획')}</h5>
                <table class="hwp-preview-plan-table">
                    <thead>
                        <tr>${(table.headers || []).map(header => `<th>${this.escapeHtml(header)}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                        ${(table.rows || []).map(row => `
                            <tr>${row.map(cell => `<td>${this.escapeHtml(cell)}</td>`).join('')}</tr>
                        `).join('')}
                    </tbody>
                </table>
            </section>
        ` : '';

        return `
            <div class="hwp-preview-card">
                <div class="hwp-preview-card-head">
                    <span class="hwp-preview-card-kicker">${this.escapeHtml(spec.label || '한글 문서')}</span>
                    <strong>문서 미리보기</strong>
                </div>
                <div class="hwp-document-preview ${isMilitary ? 'is-military' : 'is-public'}">
                    ${adminHtml}
                    <div class="hwp-preview-rule"></div>
                    <h4>${this.escapeHtml(spec.title || '한글 문서 초안')}</h4>
                    <p class="hwp-preview-subtitle">${this.escapeHtml(spec.subtitle || '')}</p>
                    ${noticeHtml}
                    <div class="hwp-preview-sections">
                        ${sectionHtml}
                        ${tableHtml}
                    </div>
                    <div class="hwp-preview-footer">${this.escapeHtml(spec.footer || '- 1 -')}</div>
                </div>
            </div>
        `;
    }

    updateHwpDocumentPreview(presetId) {
        const templateGrid = document.getElementById('transformSetupTemplateGrid');
        const previewPane = document.getElementById('transformSetupTemplatePreview');
        const templateHidden = document.getElementById('transformSetupTemplate');
        const noteEl = document.querySelector('#transformSetupTemplateSection .transform-template-list-note');
        if (!templateGrid || !previewPane) return;

        const spec = this.getHwpDocumentPreviewSpec(presetId);
        if (templateHidden) {
            templateHidden.value = presetId || '';
        }
        if (noteEl) {
            noteEl.textContent = '선택한 문서 유형에 맞춰 생성 프롬프트가 요구하는 HWP 구조를 미리 보여줍니다.';
        }

        templateGrid.innerHTML = `
            <article class="hwp-preview-guide-card">
                <span>${this.escapeHtml(spec.profile === 'military' ? '군 문서 템플릿' : '공무원 문서 템플릿')}</span>
                <strong>${this.escapeHtml(spec.label)}</strong>
                <p>${this.escapeHtml(spec.summary || '')}</p>
                <div class="hwp-preview-tags">
                    ${(spec.tags || []).map(tag => `<em>${this.escapeHtml(tag)}</em>`).join('')}
                </div>
            </article>
            <article class="hwp-preview-check-card">
                <span>생성 점검 기준</span>
                ${(spec.checks || []).map(item => `<p><b>✓</b>${this.escapeHtml(item)}</p>`).join('')}
            </article>
        `;
        previewPane.innerHTML = this.renderHwpDocumentPreview(spec);
    }

    buildTransformPrompt(type, preset, guide, options = {}) {
        const parts = [];

        if (preset?.instruction) {
            parts.push(`결과 형식 지침:\n${preset.instruction}`);
        }

        if (type === 'infograph') {
            const selectedStyle = this.getSelectedInfographStyle();
            if (selectedStyle) {
                parts.push(`시각 스타일 지침:\n선택된 인포그래픽 스타일 "${selectedStyle.name}"의 미학을 유지하세요.`);
            }
        }

        if (type === 'ppt' && options.template) {
            parts.push(this.buildPptTemplatePromptPack(options.template));
        }

        if (type === 'hwp_document') {
            parts.push(this.buildHwpTemplatePromptPack(preset));
        }

        if (guide) {
            parts.push(`사용자 가이드:\n${guide}`);
        }

        return parts.join('\n\n').trim();
    }

    updateTransformSetupContext(type) {
        const contextSection = document.getElementById('transformSetupContextSection');
        const context = document.getElementById('transformSetupContext');
        if (!contextSection || !context) return;

        let html = '';

        if (type === 'infograph') {
            const selectedStyle = this.getSelectedInfographStyle();
            html = `
                <div class="transform-setup-context-card">
                    <span class="context-label">스타일</span>
                    <strong>${this.escapeHtml(selectedStyle?.name || '기본 스타일')}</strong>
                    <p>${this.escapeHtml(selectedStyle?.description || '시스템 기본 인포그래픽 스타일이 적용됩니다.')}</p>
                </div>
            `;
        } else if (type === 'hwp_document') {
            const config = this.getTransformSetupConfig(type);
            const activePresetId = document.getElementById('transformSetupPreset')?.value
                || this.transformSetupDrafts[type]?.presetId
                || config.defaultPreset;
            const selectedPreset = config.presetOptions.find(option => option.id === activePresetId) || config.presetOptions[0];
            const isMilitary = String(selectedPreset?.id || '').startsWith('military');
            html = `
                <div class="transform-setup-context-card">
                    <span class="context-label">기본 양식</span>
                    <strong>${isMilitary ? '군 문서 전용 HWP 템플릿' : '공무원 보고서 HWP 템플릿'}</strong>
                    <p>${isMilitary
                        ? '중앙 표제, 파란 구분선, 결재/검토 표, 문서정보, □/○/※ 항목 체계를 생성 프롬프트에 주입합니다.'
                        : '문서 제목 양식, 작성일/부서/보고 대상 메타, □/○/※ 항목, 표와 조치사항 구성을 생성 프롬프트에 주입합니다.'}</p>
                </div>
                <div class="transform-setup-context-card">
                    <span class="context-label">자동 점검</span>
                    <strong>가이드 반영 검수</strong>
                    <p>${isMilitary
                        ? '세부계획 표, 준비물, 행정사항, 안전 유의사항, 모집공고 구성과 기본 양식 누락을 검토하고 실패하면 재작성합니다.'
                        : '목적, 배경, 주요 내용, 종합 판단, 조치사항과 사용자 가이드 반영 누락을 검토하고 실패하면 재작성합니다.'}</p>
                </div>
            `;
        } else if (type === 'ppt') {
            const config = this.getTransformSetupConfig(type);
            const activeTemplateId = document.getElementById('transformSetupTemplate')?.value
                || this.transformSetupDrafts[type]?.templateId
                || config.defaultTemplate;
            const template = this.getPptTemplateOption(activeTemplateId);
            const spec = template?.promptSpec || {};
            html = `
                <div class="transform-setup-context-card">
                    <span class="context-label">템플릿</span>
                    <strong>${this.escapeHtml(template?.name || '기본 템플릿')}</strong>
                    <p>${this.escapeHtml(spec.dna || template?.description || '선택한 템플릿 프롬프트에 맞춘 샘플 슬라이드가 표시됩니다.')}</p>
                </div>
                <div class="transform-setup-context-card">
                    <span class="context-label">생성 계약</span>
                    <strong>${this.escapeHtml(spec.layoutSystem || '템플릿별 HTML/CSS 생성 규칙')}</strong>
                    <p>${this.escapeHtml((spec.required || template?.tags || []).slice(0, 4).join(' · ') || '선택한 템플릿의 구조와 금지 요소를 실제 생성 프롬프트에 주입합니다.')}</p>
                </div>
            `;
        }

        if (!html) {
            contextSection.hidden = true;
            context.innerHTML = '';
            return;
        }

        contextSection.hidden = false;
        context.innerHTML = html;
    }

    openTransformSetup(type, element) {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        const modal = document.getElementById('transformSetupModal');
        const overlay = document.getElementById('modalOverlay');
        const titleEl = document.getElementById('transformSetupTitle');
        const subtitleEl = document.getElementById('transformSetupSubtitle');
        const presetGrid = document.getElementById('transformSetupPresetGrid');
        const presetHidden = document.getElementById('transformSetupPreset');
        const templateSection = document.getElementById('transformSetupTemplateSection');
        const templateGrid = document.getElementById('transformSetupTemplateGrid');
        const templateHidden = document.getElementById('transformSetupTemplate');
        const templateLabel = document.getElementById('transformSetupTemplateLabel');
        const templateHelper = document.getElementById('transformSetupTemplateHelper');
        const presetLabel = document.getElementById('transformSetupPresetLabel');
        const lengthGroup = document.getElementById('transformSetupLengthGroup');
        const lengthHidden = document.getElementById('transformSetupLength');
        const typeHidden = document.getElementById('transformSetupType');
        const guideEl = document.getElementById('transformSetupGuide');
        const helpEl = document.getElementById('transformSetupHelp');
        const runBtn = document.getElementById('btnRunTransformSetup');
        const quickPrompt = document.getElementById('customPrompt')?.value?.trim() || '';
        const sourceCount = document.querySelectorAll('.source-card').length;
        const config = this.getTransformSetupConfig(type);
        const draft = this.transformSetupDrafts[type] || {};
        const activePreset = draft.presetId || config.defaultPreset || config.presetOptions[0]?.id;
        const activeTemplate = draft.templateId || config.defaultTemplate || config.templateOptions?.[0]?.id || '';
        const activeLength = draft.length || config.defaultLength || 'medium';
        const activeGuide = typeof draft.guide === 'string' ? draft.guide : quickPrompt;

        this.hideInfographStyleDropdown();
        this.transformSetupState = { type, element };

        titleEl.textContent = config.title;
        subtitleEl.textContent = sourceCount > 0
            ? `${config.subtitle} 현재 ${sourceCount}개 자료를 기준으로 생성합니다.`
            : config.subtitle;
        presetLabel.textContent = config.presetLabel || '형식';
        presetHidden.value = activePreset;
        templateHidden.value = activeTemplate;
        lengthHidden.value = activeLength;
        typeHidden.value = type;
        guideEl.value = activeGuide;
        guideEl.placeholder = config.guidePlaceholder || '';
        helpEl.textContent = config.guideHelp || '';
        runBtn.textContent = config.generateLabel || '생성';

        presetGrid.innerHTML = config.presetOptions.map(option => `
            <button
                type="button"
                class="transform-preset-card ${option.id === activePreset ? 'active' : ''}"
                data-preset-id="${option.id}"
            >
                <span class="transform-preset-title">${this.escapeHtml(option.title)}</span>
                <span class="transform-preset-desc">${this.escapeHtml(option.description)}</span>
            </button>
        `).join('');

        presetGrid.querySelectorAll('.transform-preset-card').forEach(card => {
            card.addEventListener('click', () => {
                const presetId = card.dataset.presetId;
                presetHidden.value = presetId;
                presetGrid.querySelectorAll('.transform-preset-card').forEach(item => {
                    item.classList.toggle('active', item === card);
                });
                this.setTransformSetupDraft(type, { presetId });
                if (type === 'hwp_document') {
                    this.updateHwpDocumentPreview(presetId);
                    this.updateTransformSetupContext(type);
                }
            });
        });

        if (type === 'hwp_document') {
            templateSection.hidden = false;
            templateLabel.textContent = '문서 미리보기';
            if (templateHelper) {
                templateHelper.textContent = '선택 문서 유형 샘플';
            }
            this.updateHwpDocumentPreview(activePreset);
        } else if (config.templateOptions?.length) {
            templateSection.hidden = false;
            templateLabel.textContent = config.templateLabel || 'Basic';
            if (templateHelper) {
                templateHelper.textContent = '자료 성격별 시각 규칙';
            }
            const noteEl = templateSection.querySelector('.transform-template-list-note');
            if (noteEl) {
                noteEl.textContent = '템플릿은 장식 스킨이 아니라 생성 프롬프트에 들어가는 레이아웃 규칙입니다. 자료 성격과 맞는 기준을 고르세요.';
            }
            let selectedTemplate = config.templateOptions.find(option => option.id === activeTemplate) || config.templateOptions[0];
            templateHidden.value = selectedTemplate?.id || '';

            const previewPane = document.getElementById('transformSetupTemplatePreview');
            const renderTemplatePreviewFrame = (option, size = 'hero') => `
                <div
                    class="transform-template-preview transform-template-preview-${size}"
                    data-template-preview="${this.escapeHtml(option.id)}"
                    style="--template-surface:${option.preview?.surface || '#F3F0E8'};--template-inverse:${option.preview?.surfaceInverse || '#1C2228'};--template-ink:${option.preview?.ink || '#1F2328'};--template-primary:${option.preview?.primary || '#245C7A'};--template-accent:${option.preview?.accent || '#C48A2A'};"
                >
                    <span class="transform-template-preview-bar"></span>
                    <span class="transform-template-preview-title"></span>
                    <span class="transform-template-preview-line is-1"></span>
                    <span class="transform-template-preview-line is-2"></span>
                    <span class="transform-template-preview-panel is-main"></span>
                    <span class="transform-template-preview-panel is-side"></span>
                    <span class="transform-template-preview-rail"></span>
                    <span class="transform-template-preview-dot"></span>
                </div>
            `;
            const renderTemplateTags = (option, className = 'transform-template-tag') => (option.tags || [])
                .map(tag => `<span class="${className}">${this.escapeHtml(tag)}</span>`)
                .join('');
            const renderTemplateHero = (option) => `
                <div class="transform-template-carousel-stage" data-template-id="${this.escapeHtml(option.id)}">
                    <div class="transform-template-carousel-canvas">
                        ${renderTemplatePreviewFrame(option, 'hero')}
                    </div>
                    <div class="transform-template-carousel-copy">
                        <span class="transform-template-carousel-kicker">${this.escapeHtml(option.benchmark || 'Template rule')}</span>
                        <h4>${this.escapeHtml(option.name)}</h4>
                        <p>${this.escapeHtml(option.description || '')}</p>
                        <p class="transform-template-carousel-usecase">${this.escapeHtml(option.useCase || '자료 성격에 맞춰 레이아웃과 강조 방식을 조정합니다.')}</p>
                        <div class="transform-template-tags">
                            ${renderTemplateTags(option)}
                        </div>
                    </div>
                </div>
            `;
            const renderTemplateThumb = (option, selectedId) => `
                <button
                    type="button"
                    class="transform-template-thumb ${option.id === selectedId ? 'active' : ''}"
                    data-template-id="${this.escapeHtml(option.id)}"
                    role="option"
                    aria-selected="${option.id === selectedId ? 'true' : 'false'}"
                    title="${this.escapeHtml(option.name)}"
                >
                    <span class="transform-template-thumb-frame">
                        ${renderTemplatePreviewFrame(option, 'thumb')}
                    </span>
                    <span class="transform-template-thumb-title">${this.escapeHtml(option.name)}</span>
                </button>
            `;

            const renderTemplatePreview = (option) => {
                if (!previewPane || !option) return;

                const previewNote = this.buildPptTemplatePreviewNote(option);
                previewPane.innerHTML = this.renderPptTemplateSnapshot(previewNote, option);
                requestAnimationFrame(() => {
                    this.bindPptTemplatePreviewInteractions(previewPane);
                    this.observePptStageScales(previewPane);
                });
            };

            templateGrid.innerHTML = `
                <div class="transform-template-carousel" data-active-template="${this.escapeHtml(selectedTemplate?.id || '')}">
                    <div class="transform-template-carousel-main">
                        <button type="button" class="transform-template-nav is-prev" aria-label="이전 템플릿" title="이전 템플릿">
                            <span aria-hidden="true">‹</span>
                        </button>
                        <div class="transform-template-carousel-hero" aria-live="polite">
                            ${renderTemplateHero(selectedTemplate)}
                        </div>
                        <button type="button" class="transform-template-nav is-next" aria-label="다음 템플릿" title="다음 템플릿">
                            <span aria-hidden="true">›</span>
                        </button>
                    </div>
                    <div class="transform-template-thumb-strip" role="listbox" aria-label="PPT 템플릿">
                        ${config.templateOptions.map(option => renderTemplateThumb(option, selectedTemplate?.id || '')).join('')}
                    </div>
                </div>
            `;

            const carousel = templateGrid.querySelector('.transform-template-carousel');
            const hero = templateGrid.querySelector('.transform-template-carousel-hero');
            const thumbStrip = templateGrid.querySelector('.transform-template-thumb-strip');
            const updateTemplateCarousel = (templateOption, shouldScroll = true) => {
                selectedTemplate = templateOption;
                templateHidden.value = templateOption.id;
                if (carousel) {
                    carousel.dataset.activeTemplate = templateOption.id;
                }
                if (hero) {
                    hero.innerHTML = renderTemplateHero(templateOption);
                }
                templateGrid.querySelectorAll('.transform-template-thumb').forEach(item => {
                    const isActive = item.dataset.templateId === templateOption.id;
                    item.classList.toggle('active', isActive);
                    item.setAttribute('aria-selected', isActive ? 'true' : 'false');
                    if (isActive && shouldScroll) {
                        item.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
                    }
                });
            };
            const selectTemplate = (templateOption, shouldScroll = true) => {
                if (!templateOption) return;
                updateTemplateCarousel(templateOption, shouldScroll);
                this.setTransformSetupDraft(type, { templateId: templateOption.id });
                renderTemplatePreview(templateOption);
                this.updateTransformSetupContext(type);
            };
            const shiftTemplate = (direction) => {
                const currentIndex = config.templateOptions.findIndex(option => option.id === selectedTemplate?.id);
                const safeIndex = currentIndex >= 0 ? currentIndex : 0;
                const nextIndex = (safeIndex + direction + config.templateOptions.length) % config.templateOptions.length;
                selectTemplate(config.templateOptions[nextIndex]);
            };

            templateGrid.querySelectorAll('.transform-template-thumb').forEach(thumb => {
                thumb.addEventListener('click', () => {
                    const templateOption = config.templateOptions.find(option => option.id === thumb.dataset.templateId);
                    selectTemplate(templateOption);
                });
            });
            templateGrid.querySelector('.transform-template-nav.is-prev')?.addEventListener('click', () => shiftTemplate(-1));
            templateGrid.querySelector('.transform-template-nav.is-next')?.addEventListener('click', () => shiftTemplate(1));
            thumbStrip?.addEventListener('keydown', (event) => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    shiftTemplate(event.key === 'ArrowRight' ? 1 : -1);
                }
            });

            renderTemplatePreview(selectedTemplate);
        } else {
            templateSection.hidden = true;
            templateGrid.innerHTML = '';
            const previewPane = document.getElementById('transformSetupTemplatePreview');
            if (previewPane) {
                previewPane.innerHTML = '';
            }
            templateHidden.value = '';
            if (templateHelper) {
                templateHelper.textContent = '자료 성격별 시각 규칙';
            }
        }

        const lengthOptions = [
            { value: 'short', label: '짧게', description: '빠르게 훑는 요약형' },
            { value: 'medium', label: '기본', description: '가장 균형 잡힌 길이' },
            { value: 'long', label: '길게', description: '근거와 맥락을 더 포함' },
        ];

        lengthGroup.innerHTML = lengthOptions.map(option => `
            <button
                type="button"
                class="transform-length-chip ${option.value === activeLength ? 'active' : ''}"
                data-length-value="${option.value}"
                title="${option.description}"
            >
                ${this.escapeHtml(option.label)}
            </button>
        `).join('');

        lengthGroup.querySelectorAll('.transform-length-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const lengthValue = chip.dataset.lengthValue;
                lengthHidden.value = lengthValue;
                lengthGroup.querySelectorAll('.transform-length-chip').forEach(item => {
                    item.classList.toggle('active', item === chip);
                });
                this.setTransformSetupDraft(type, { length: lengthValue });
            });
        });

        guideEl.oninput = () => {
            this.setTransformSetupDraft(type, { guide: guideEl.value });
        };

        this.updateTransformSetupContext(type);
        modal.classList.add('active');
        overlay.classList.add('active');

        requestAnimationFrame(() => guideEl.focus());
    }

    async submitTransformSetup() {
        if (!this.transformSetupState) return;

        const type = document.getElementById('transformSetupType').value;
        const presetId = document.getElementById('transformSetupPreset').value;
        const templateId = document.getElementById('transformSetupTemplate')?.value || '';
        const length = document.getElementById('transformSetupLength').value || 'medium';
        const guide = document.getElementById('transformSetupGuide').value.trim();
        const config = this.getTransformSetupConfig(type);
        const preset = config.presetOptions.find(option => option.id === presetId) || config.presetOptions[0];
        const template = config.templateOptions?.find(option => option.id === templateId) || null;
        const prompt = this.buildTransformPrompt(type, preset, guide, { template });
        const triggerElement = this.transformSetupState.element;

        this.setTransformSetupDraft(type, { presetId, templateId, length, guide });
        this.closeModals();

        await this.handleTransform(type, triggerElement, {
            forceRun: true,
            prompt,
            length,
            style: type === 'infograph'
                ? this.selectedInfographStyle
                : (type === 'ppt' ? template?.id || config.defaultTemplate : undefined),
        });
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

        const openLandingNotebookAction = () => {
            if (this.currentUser) {
                this.showNewNotebookModal();
            } else {
                this.handleLogin();
            }
        };

        safeAddEventListener('btnNewNotebook', 'click', () => this.showNewNotebookModal());
        safeAddEventListener('btnNewNotebookLanding', 'click', openLandingNotebookAction);
        safeAddEventListener('btnNewNotebookQuick', 'click', openLandingNotebookAction);
        safeAddEventListener('landingNotebookSearch', 'input', (event) => {
            this.notebookSearchQuery = event.target.value.trim().toLowerCase();
            this.renderNotebookCards();
        });
        safeAddEventListener('btnShareNotebook', 'click', () => {
            if (this.currentNotebook) {
                this.showShareDialog(this.currentNotebook);
            }
        });
        safeAddEventListener('btnDeleteNotebook', 'click', () => this.handleDeleteCurrentNotebook());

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
        safeAddEventListener('btnCloseTransformModal', 'click', () => this.closeModals());
        safeAddEventListener('btnCancelTransformSetup', 'click', () => this.closeModals());
        safeAddEventListener('transformSetupForm', 'submit', (e) => {
            e.preventDefault();
            this.submitTransformSetup();
        });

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

        safeAddEventListener('btnToggleSecondaryTransforms', 'click', () => {
            this.toggleSecondaryTransforms();
        });

        safeAddEventListener('btnStudioFocusAction', 'click', (e) => {
            const actionType = e.currentTarget?.dataset?.type;
            if (!actionType) return;

            const targetCard = document.querySelector(`.transform-card[data-type="${actionType}"]`);
            if (targetCard) {
                this.handleTransform(actionType, targetCard);
            }
        });

        this.syncSecondaryTransformLane();
        this.updateStudioFocus();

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
            credentials: 'same-origin',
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

    async downloadFile(url, options = {}) {
        const timeout = options.timeout || 120000;
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeout);
        const headers = { ...(options.headers || {}) };

        if (this.token) {
            headers.Authorization = `Bearer ${this.token}`;
        }

        const finalURL = `${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;

        try {
            const response = await fetch(finalURL, {
                method: options.method || 'GET',
                cache: 'no-store',
                credentials: 'same-origin',
                signal: controller.signal,
                headers,
            });
            clearTimeout(id);

            if (!response.ok) {
                const error = await response.json().catch(async () => {
                    const text = await response.text().catch(() => '');
                    return { error: text || '다운로드 실패' };
                });
                throw new Error(error.error || '다운로드 실패');
            }

            const blob = await response.blob();
            const fileName = this.extractFilenameFromDisposition(response.headers.get('Content-Disposition'))
                || options.fallbackFilename
                || 'download';

            this.triggerBrowserDownload(blob, fileName);
            return fileName;
        } catch (error) {
            clearTimeout(id);
            if (error.name === 'AbortError') {
                throw new Error('다운로드 시간이 초과되었습니다. 잠시 후 다시 시도하세요');
            }
            throw error;
        }
    }

    extractFilenameFromDisposition(disposition = '') {
        if (!disposition) {
            return '';
        }

        const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
        if (utf8Match?.[1]) {
            try {
                return decodeURIComponent(utf8Match[1]);
            } catch (e) {
                return utf8Match[1];
            }
        }

        const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
        return plainMatch?.[1] || '';
    }

    triggerBrowserDownload(blob, fileName) {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }

    buildClientExportFilename(note, ext = '') {
        const rawBase = (note?.title || this.noteTypeNameMap[note?.type] || note?.type || 'note').trim();
        const safeBase = rawBase
            .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
            .replace(/\s+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^[_\-. ]+|[_\-. ]+$/g, '') || 'note';

        return `${safeBase}${ext}`;
    }

    buildNoteExportUrl(note) {
        if (this.currentPublicToken) {
            return `/public/notebooks/${encodeURIComponent(this.currentPublicToken)}/notes/${encodeURIComponent(note.id)}/export`;
        }

        if (!this.currentNotebook) {
            throw new Error('먼저 노트북을 선택하세요');
        }

        return `${this.apiBase}/notebooks/${encodeURIComponent(this.currentNotebook.id)}/notes/${encodeURIComponent(note.id)}/export`;
    }

    extractMermaidSource(content = '') {
        const fencedMatch = String(content || '').match(/```mermaid\s*([\s\S]*?)```/i);
        if (fencedMatch?.[1]) {
            return fencedMatch[1].trim();
        }
        return String(content || '').trim();
    }

    serializeSvgElement(svgElement) {
        const clone = svgElement.cloneNode(true);
        if (!clone.getAttribute('xmlns')) {
            clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        }
        if (!clone.getAttribute('xmlns:xlink')) {
            clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        }

        if (!clone.getAttribute('viewBox')) {
            const viewBox = svgElement.viewBox?.baseVal;
            if (viewBox && viewBox.width && viewBox.height) {
                clone.setAttribute('viewBox', `${viewBox.x || 0} ${viewBox.y || 0} ${viewBox.width} ${viewBox.height}`);
            }
        }

        if (!clone.getAttribute('width')) {
            clone.setAttribute('width', svgElement.getAttribute('width') || `${svgElement.viewBox?.baseVal?.width || 1200}`);
        }
        if (!clone.getAttribute('height')) {
            clone.setAttribute('height', svgElement.getAttribute('height') || `${svgElement.viewBox?.baseVal?.height || 800}`);
        }

        return new XMLSerializer().serializeToString(clone);
    }

    ensurePdfExportLibraries() {
        const jsPDF = window.jspdf?.jsPDF;
        const html2canvas = window.html2canvas;

        if (!jsPDF || !html2canvas) {
            throw new Error('PDF 내보내기 라이브러리를 불러오지 못했습니다');
        }

        return { jsPDF, html2canvas };
    }

    createPdfCaptureSurface(widthPx = 1120) {
        const surface = document.createElement('div');
        surface.style.cssText = `
            position: fixed;
            left: -20000px;
            top: 0;
            width: ${widthPx}px;
            margin: 0;
            padding: 0;
            background: #ffffff;
            pointer-events: none;
            z-index: -1;
        `;
        document.body.appendChild(surface);
        return surface;
    }

    async waitForImages(container) {
        const images = Array.from(container.querySelectorAll('img'));
        await Promise.all(images.map((img) => {
            if (img.complete && img.naturalWidth !== 0) {
                return Promise.resolve();
            }

            return new Promise((resolve) => {
                const done = () => {
                    img.removeEventListener('load', done);
                    img.removeEventListener('error', done);
                    resolve();
                };
                img.addEventListener('load', done);
                img.addEventListener('error', done);
            });
        }));
    }

    copyCanvasContent(sourceRoot, cloneRoot) {
        const sourceCanvases = Array.from(sourceRoot.querySelectorAll('canvas'));
        const cloneCanvases = Array.from(cloneRoot.querySelectorAll('canvas'));

        sourceCanvases.forEach((sourceCanvas, index) => {
            const cloneCanvas = cloneCanvases[index];
            if (!cloneCanvas) {
                return;
            }

            cloneCanvas.width = sourceCanvas.width;
            cloneCanvas.height = sourceCanvas.height;

            const ctx = cloneCanvas.getContext('2d');
            if (!ctx) {
                return;
            }

            try {
                ctx.drawImage(sourceCanvas, 0, 0);
            } catch (e) {
                console.warn('캔버스 복제 실패:', e);
            }
        });
    }

    waitForNextPaint() {
        return new Promise((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
    }

    async captureElementCanvas(element, options = {}) {
        const { html2canvas } = this.ensurePdfExportLibraries();
        await this.waitForImages(element);
        await this.waitForNextPaint();

        const width = Math.ceil(options.width || element.scrollWidth || element.offsetWidth || 1024);
        const height = Math.ceil(options.height || element.scrollHeight || element.offsetHeight || 768);

        return html2canvas(element, {
            backgroundColor: '#ffffff',
            useCORS: true,
            logging: false,
            scale: Math.min(window.devicePixelRatio || 1, 2),
            width,
            height,
            windowWidth: width,
            windowHeight: height,
            scrollX: 0,
            scrollY: 0,
        });
    }

    buildPdfHeader(note, label = 'PDF') {
        const typeName = this.escapeHtml(this.noteTypeNameMap[note.type] || note.type || '노트');
        const title = this.escapeHtml(note.title || typeName);
        const meta = this.escapeHtml(this.formatDate(note.updated_at || note.created_at));
        const labelText = label ? ` · ${this.escapeHtml(label)}` : '';

        const header = document.createElement('div');
        header.style.cssText = `
            padding: 0 0 20px;
            margin: 0 0 28px;
            border-bottom: 1px solid #e5e7eb;
            color: #111827;
            font-family: var(--font-sans);
        `;
        header.innerHTML = `
            <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;">
                ${typeName}${labelText}
            </div>
            <h1 style="margin:10px 0 8px;font-size:30px;line-height:1.2;font-weight:700;color:#111827;">
                ${title}
            </h1>
            <div style="font-size:12px;color:#6b7280;">${meta}</div>
        `;
        return header;
    }

    getPreferredPdfOrientation(note) {
        if (note.type === 'ppt' || note.type === 'mindmap') {
            return 'landscape';
        }

        if (note.type === 'infograph') {
            const image = document.querySelector('.infographic-image');
            if (image?.naturalWidth > image?.naturalHeight) {
                return 'landscape';
            }
        }

        return 'portrait';
    }

    addCanvasToPdfDocument(pdf, canvas, options = {}) {
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = options.margin ?? 10;
        const availableWidth = pageWidth - margin * 2;
        const availableHeight = pageHeight - margin * 2;
        const imageData = canvas.toDataURL('image/png');
        const paginate = options.paginate !== false;

        if (!paginate) {
            const scale = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
            const renderWidth = canvas.width * scale;
            const renderHeight = canvas.height * scale;
            const offsetX = (pageWidth - renderWidth) / 2;
            const offsetY = (pageHeight - renderHeight) / 2;
            pdf.addImage(imageData, 'PNG', offsetX, offsetY, renderWidth, renderHeight);
            return;
        }

        const renderWidth = availableWidth;
        const renderHeight = canvas.height * renderWidth / canvas.width;

        if (renderHeight <= availableHeight) {
            const offsetY = margin + Math.max(0, (availableHeight - renderHeight) / 2);
            pdf.addImage(imageData, 'PNG', margin, offsetY, renderWidth, renderHeight);
            return;
        }

        let remainingHeight = renderHeight;
        let offsetY = margin;
        let isFirstPage = true;

        while (remainingHeight > 0) {
            if (!isFirstPage) {
                pdf.addPage();
            }

            pdf.addImage(imageData, 'PNG', margin, offsetY, renderWidth, renderHeight);
            remainingHeight -= availableHeight;
            offsetY -= availableHeight;
            isFirstPage = false;
        }
    }

    preparePdfCloneFromElement(sourceElement, note, options = {}) {
        if (!sourceElement) {
            throw new Error('PDF로 내보낼 화면을 찾지 못했습니다');
        }

        const widthPx = options.widthPx || 1120;
        const paddingPx = options.paddingPx ?? 40;
        const surface = this.createPdfCaptureSurface(widthPx);
        const shell = document.createElement('section');
        shell.style.cssText = `
            width: ${widthPx}px;
            box-sizing: border-box;
            background: #ffffff;
            color: #111827;
            padding: ${paddingPx}px;
        `;

        if (options.includeHeader !== false) {
            shell.appendChild(this.buildPdfHeader(note, options.headerLabel || 'PDF'));
        }

        const clone = sourceElement.cloneNode(true);
        this.copyCanvasContent(sourceElement, clone);
        clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
        clone.querySelectorAll('.note-edit-form, .infographic-actions, .ppt-slide-nav, .ppt-stage-open').forEach((node) => node.remove());
        clone.style.overflow = 'visible';
        clone.style.height = 'auto';
        clone.style.maxHeight = 'none';
        clone.style.padding = '0';

        shell.appendChild(clone);
        surface.appendChild(shell);
        this.syncPptStageScales(shell);

        return {
            surface,
            shell,
            cleanup: () => surface.remove(),
        };
    }

    preparePptFrameForPdf(frame, note) {
        if (!frame) {
            throw new Error('슬라이드 프레임을 찾지 못했습니다');
        }

        const deck = document.getElementById('pptDeck');
        const surface = this.createPdfCaptureSurface(1400);
        const shell = document.createElement('section');
        shell.style.cssText = `
            width: 1400px;
            box-sizing: border-box;
            background: #ffffff;
            padding: 24px;
        `;

        const deckShell = document.createElement('div');
        deckShell.className = 'ppt-deck-shell';
        deckShell.style.cssText = `${deck?.getAttribute('style') || ''}; margin:0; padding:0; border:none; box-shadow:none; background:#ffffff;`;

        const clone = frame.cloneNode(true);
        clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
        deckShell.appendChild(clone);
        shell.appendChild(deckShell);
        surface.appendChild(shell);
        this.syncPptStageScales(shell);

        return {
            surface,
            shell,
            cleanup: () => surface.remove(),
        };
    }

    async exportRenderedNoteAsPdf(note) {
        const { jsPDF } = this.ensurePdfExportLibraries();
        const sourceElement = document.querySelector('.note-view-content');
        const orientation = this.getPreferredPdfOrientation(note);
        const widthPx = orientation === 'landscape' ? 1400 : 1120;
        const paginate = !['mindmap', 'infograph'].includes(note.type);
        const { shell, cleanup } = this.preparePdfCloneFromElement(sourceElement, note, {
            widthPx,
            paddingPx: orientation === 'landscape' ? 36 : 44,
        });

        try {
            const canvas = await this.captureElementCanvas(shell, {
                width: shell.scrollWidth,
                height: shell.scrollHeight,
            });
            const pdf = new jsPDF({
                orientation,
                unit: 'mm',
                format: 'a4',
                compress: true,
            });
            this.addCanvasToPdfDocument(pdf, canvas, {
                margin: 10,
                paginate,
            });
            pdf.save(this.buildClientExportFilename(note, '.pdf'));
        } finally {
            cleanup();
        }
    }

    async exportPptNoteAsPdf(note) {
        const { jsPDF } = this.ensurePdfExportLibraries();
        const frames = Array.from(document.querySelectorAll('#pptDeck .ppt-stage-frame'));

        if (!frames.length) {
            return this.exportRenderedNoteAsPdf(note);
        }

        const pdf = new jsPDF({
            orientation: 'landscape',
            unit: 'mm',
            format: 'a4',
            compress: true,
        });

        for (let index = 0; index < frames.length; index += 1) {
            const { shell, cleanup } = this.preparePptFrameForPdf(frames[index], note);

            try {
                const canvas = await this.captureElementCanvas(shell, {
                    width: shell.scrollWidth,
                    height: shell.scrollHeight,
                });

                if (index > 0) {
                    pdf.addPage();
                }

                this.addCanvasToPdfDocument(pdf, canvas, {
                    margin: 8,
                    paginate: false,
                });
            } finally {
                cleanup();
            }
        }

        pdf.save(this.buildClientExportFilename(note, '.pdf'));
    }

    getTransformRequestTimeout(type) {
        if (type === 'ppt') {
            return 900000;
        }
        if (type === 'infograph') {
            return 600000;
        }
        return 300000;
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
                credentials: 'same-origin',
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
                credentials: 'same-origin',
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
        const quickCreate = document.getElementById('btnNewNotebookQuick');

        container.innerHTML = '';
        const query = this.notebookSearchQuery || '';
        const visibleNotebooks = query
            ? this.notebooks.filter(nb => {
                const haystack = `${nb.name || ''} ${nb.description || ''}`.toLowerCase();
                return haystack.includes(query);
            })
            : this.notebooks;

        container.classList.toggle('notebook-grid-compact', visibleNotebooks.length <= 2);
        if (meta) {
            meta.textContent = query ? `${visibleNotebooks.length}/${this.notebooks.length}` : `${this.notebooks.length}개`;
        }
        if (quickCreate) {
            quickCreate.classList.toggle('is-login-action', !this.currentUser);
            const text = quickCreate.querySelector('.landing-new-button-text');
            if (text) {
                text.textContent = this.currentUser ? '새 노트북' : '로그인';
            }
        }

        const appendCreateTile = () => {
            const createTile = document.createElement('button');
            createTile.type = 'button';
            createTile.className = 'notebook-grid-action';
            createTile.innerHTML = `
                <span class="notebook-grid-action-mark" aria-hidden="true">+</span>
                <strong>새 노트북</strong>
            `;
            createTile.addEventListener('click', () => this.showNewNotebookModal());
            container.appendChild(createTile);
        };

        if (this.currentUser) {
            appendCreateTile();
        }

        if (this.notebooks.length === 0 && !this.currentUser) {
            container.innerHTML = `
                <div class="empty-state landing-empty-state">
                    <svg width="38" height="38" viewBox="0 0 38 38" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M19 4.5l11 4v8.4c0 7.1-4.5 13.4-11 15.6C12.5 30.3 8 24 8 16.9V8.5l11-4z"/>
                        <path d="M14 19l3.2 3.2L24.5 15"/>
                    </svg>
                    <p>로그인 필요</p>
                    <button class="btn-primary" onclick="app.handleLogin()">로그인</button>
                </div>
            `;
            return;
        }

        if (this.notebooks.length === 0) {
            return;
        }

        if (visibleNotebooks.length === 0) {
            const emptySearch = document.createElement('div');
            emptySearch.className = 'empty-state landing-empty-state';
            emptySearch.innerHTML = `
                <p>검색 결과 없음</p>
            `;
            container.appendChild(emptySearch);
            return;
        }

        visibleNotebooks.forEach((nb, index) => {
            const clone = template.content.cloneNode(true);
            const card = clone.querySelector('.notebook-card');

            card.dataset.id = nb.id;
            card.dataset.tone = this.getVisualTone(index);
            card.classList.toggle('is-public', Boolean(nb.is_public));
            card.querySelector('.notebook-card-kicker').textContent = nb.is_public ? '공개' : '';
            card.querySelector('.notebook-card-name').textContent = nb.name;
            const descEl = card.querySelector('.notebook-card-desc');
            const description = (nb.description || '').trim();
            descEl.textContent = description;
            descEl.hidden = !description;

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
            this.clearAllNotePolling();
            this.currentNotebook = null;
            this.currentNote = null;
            this.notes = [];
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

    async selectNotebook(id, options = {}) {
        this.clearAllNotePolling();
        this.currentNotebook = this.notebooks.find(nb => nb.id === id);
        if (!this.currentNotebook) {
            this.showWarn('선택한 노트북을 찾지 못했습니다');
            return;
        }
        this.currentPublicToken = null;  // Clear public token when selecting regular notebook
        this.currentNote = null;
        this.currentSources = [];
        this.notes = [];
        this.secondaryTransformsExpanded = false;
        this.noteFilters = {
            query: '',
            type: 'all',
            sort: 'updated_desc'
        };

        const nameDisplay = document.getElementById('currentNotebookName');
        nameDisplay.textContent = this.currentNotebook.name;
        nameDisplay.classList.add('editable');

        // Update URL to /notes/:id for shareable links
        if (options.updateHistory !== false) {
            this.updateURL(id);
        }

        // 공유 버튼 상태 업데이트
        this.updateShareButtonState();
        this.updateHwpEditorLink();

        // Exit readonly mode when switching to private notebook
        this.setReadOnlyMode(false);

        this.switchView('workspace');
        this.syncSecondaryTransformLane();
        this.updateStudioFocus();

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

    updateHwpEditorLink() {
        const link = document.querySelector('.btn-hwp-primary');
        if (!link) return;

        if (this.currentNotebook?.id && !this.currentPublicToken) {
            link.href = this.getLinkedHwpEditorURL();
            link.title = `${this.currentNotebook.name}에 한글 문서를 저장합니다`;
        } else {
            link.href = '/hwp';
            link.title = '한글 문서 제작 및 편집';
        }
    }

    getLinkedHwpEditorURL() {
        if (!this.currentNotebook?.id || this.currentPublicToken) {
            return '/hwp';
        }

        const params = new URLSearchParams({
            notebook_id: this.currentNotebook.id,
            notebook_name: this.currentNotebook.name || ''
        });
        return `/hwp?${params.toString()}`;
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

    async handleDeleteCurrentNotebook() {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        const sourceCount = Number(this.currentNotebook.source_count || 0);
        const noteCount = Number(this.notes.length || this.currentNotebook.note_count || 0);
        const message = [
            `'${this.currentNotebook.name}' 노트북을 삭제하시겠습니까?`,
            '',
            `${sourceCount}개 자료, ${noteCount}개 노트, 관련 대화 기록이 함께 삭제됩니다.`
        ].join('\n');

        if (!confirm(message)) {
            return;
        }

        await this.deleteNotebook(this.currentNotebook.id);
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
                this.clearAllNotePolling();
                this.currentNotebook = null;
                this.currentNote = null;
                this.notes = [];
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
            this.currentSources = sources;

            // 캐시 업데이트
            this.cache.set(cacheKey, sources);

            if (sources.length === 0) {
                this.clearContentAreas();
                this.updateStudioFocus();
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

            this.updateStudioFocus();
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

    ensureNotePollingState() {
        if (!(this.notePollingIntervals instanceof Map)) {
            this.notePollingIntervals = new Map();
        }

        if (!(this.notePollingInFlight instanceof Set)) {
            this.notePollingInFlight = new Set();
        }
    }

    clearNotePollingInterval(noteId) {
        this.ensureNotePollingState();

        const interval = this.notePollingIntervals.get(noteId);
        if (interval) {
            clearInterval(interval);
            this.notePollingIntervals.delete(noteId);
        }

        this.notePollingInFlight.delete(noteId);
    }

    clearAllNotePolling() {
        this.ensureNotePollingState();

        for (const interval of this.notePollingIntervals.values()) {
            clearInterval(interval);
        }

        this.notePollingIntervals.clear();
        this.notePollingInFlight.clear();
        this.pptCompletionNotified.clear();
    }

    requestPptNotificationPermission() {
        if (this.pptNotificationPermissionRequested) {
            return;
        }

        if (typeof window === 'undefined' || !('Notification' in window)) {
            return;
        }

        if (Notification.permission !== 'default') {
            return;
        }

        this.pptNotificationPermissionRequested = true;
        Notification.requestPermission().catch((error) => {
            console.warn('notification permission request failed:', error);
        });
    }

    isPptRenderInProgressStatus(status) {
        return status === 'pending' || status === 'running';
    }

    isPptRenderFinalStatus(status) {
        return status === 'completed' || status === 'partial' || status === 'error' || status === 'skipped';
    }

    isPptImagePreviewUnavailableMessage(message = '') {
        const text = String(message || '').trim();
        if (!text) {
            return false;
        }

        const lower = text.toLowerCase();
        return text.includes('슬라이드 이미지 생성기가 설정되지 않았습니다')
            || text.includes('IMAGE_PROVIDER')
            || text.includes('관련 API 키')
            || text.includes('이미지 생성이 비활성화')
            || lower.includes('gemini_api_key is not set')
            || lower.includes('image provider')
            || lower.includes('api key');
    }

    hasDisplayablePptDeckContent(note) {
        if (note?.type !== 'ppt') {
            return false;
        }

        const content = String(note?.content || '');
        if (this.isPptHtmlDeck(note)) {
            return this.getPptHtmlSlideSnippets(note).length > 0 || this.countPptHtmlSlides(content) > 0;
        }

        if (this.countReadyPptSlides(this.normalizePptSlides(note?.metadata?.slides)) > 0) {
            return true;
        }

        return this.parsePptOutline(content).length > 0;
    }

    shouldSuppressPptImagePreviewWarning(note) {
        if (note?.type !== 'ppt') {
            return false;
        }

        const message = String(note?.metadata?.image_error || '');
        const disabled = note?.metadata?.image_generation_disabled === true
            || String(note?.metadata?.image_generation_disabled || '').toLowerCase() === 'true';
        return (disabled || this.isPptImagePreviewUnavailableMessage(message)) && this.hasDisplayablePptDeckContent(note);
    }

    buildPptRenderCompletionNotice(note) {
        if (this.shouldSuppressPptImagePreviewWarning(note)) {
            return null;
        }

        const metrics = this.getPptRenderMetrics(note);
        const status = this.getPptRenderStatus(note);
        const total = metrics.totalSlides || metrics.slideSlots.length || metrics.processedSlides || 0;
        const ready = Math.max(metrics.readySlides, metrics.generatedSlides);
        const failed = metrics.failedSlides;
        const isHtmlDeck = this.isPptHtmlDeck(note);

        if (status === 'completed') {
            return {
                title: isHtmlDeck ? 'HTML 슬라이드 생성 완료' : '슬라이드 생성 완료',
                body: `${note.title} · ${ready}/${total || ready}장 준비 완료`,
                toast: isHtmlDeck
                    ? `HTML 슬라이드 생성이 완료되었습니다 (${ready}/${total || ready}장)`
                    : `슬라이드 이미지 생성이 완료되었습니다 (${ready}/${total || ready}장)`,
                tone: 'success',
            };
        }

        if (status === 'partial') {
            return {
                title: '슬라이드 생성 부분 완료',
                body: `${note.title} · ${ready}/${total || ready}장 준비, ${failed}장 실패`,
                toast: `슬라이드 생성이 부분 완료되었습니다 (${ready}/${total || ready}장, 실패 ${failed}장)`,
                tone: 'warn',
            };
        }

        return {
            title: '슬라이드 생성 실패',
            body: `${note.title} · ${metrics.message || '이미지 생성을 완료하지 못했습니다'}`,
            toast: `슬라이드 생성을 완료하지 못했습니다${metrics.message ? `: ${metrics.message}` : ''}`,
            tone: 'warn',
        };
    }

    maybeNotifyPptRenderCompletion(note, previousStatus, nextStatus) {
        if (!note?.id) {
            return;
        }

        if (!this.isPptRenderInProgressStatus(previousStatus) || !this.isPptRenderFinalStatus(nextStatus)) {
            return;
        }

        if (this.pptCompletionNotified.get(note.id) === nextStatus) {
            return;
        }

        const notice = this.buildPptRenderCompletionNotice(note);
        if (!notice) {
            this.pptCompletionNotified.set(note.id, nextStatus);
            return;
        }

        this.showToast(notice.toast, notice.tone === 'success' ? 'success' : 'warn');
        this.setStatus(notice.toast);

        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            try {
                const browserNotice = new Notification(notice.title, {
                    body: notice.body,
                    tag: `ppt-render-${note.id}`,
                    renotify: true,
                });

                browserNotice.onclick = () => {
                    window.focus();
                    browserNotice.close();
                };
            } catch (error) {
                console.warn('failed to show browser notification:', error);
            }
        }

        this.pptCompletionNotified.set(note.id, nextStatus);
    }

    async fetchNoteById(noteId) {
        if (!noteId || !this.currentNotebook || this.currentPublicToken) {
            return null;
        }

        const note = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${noteId}`);
        return this.normalizeNote(note);
    }

    async pollNoteStatus(noteId) {
        if (!noteId || !this.currentNotebook) {
            return;
        }

        this.ensureNotePollingState();
        if (this.notePollingIntervals.has(noteId)) {
            return;
        }

        const pollStartedAt = Date.now();
        let lastSnapshot = this.getPptRenderSnapshot(this.currentNote?.id === noteId ? this.currentNote : null);
        let lastStatus = this.getPptRenderStatus(this.currentNote?.id === noteId ? this.currentNote : null);
        this.requestPptNotificationPermission();

        const runPoll = async () => {
            if (this.notePollingInFlight.has(noteId)) {
                return;
            }

            if (!this.currentNotebook) {
                this.clearNotePollingInterval(noteId);
                return;
            }

            this.notePollingInFlight.add(noteId);

            try {
                const refreshedNote = await this.fetchNoteById(noteId);
                if (!refreshedNote) {
                    this.clearNotePollingInterval(noteId);
                    return;
                }

                const nextSnapshot = this.getPptRenderSnapshot(refreshedNote);
                const nextStatus = this.getPptRenderStatus(refreshedNote);
                const noteViewVisible = Boolean(document.querySelector('.note-view-container'));
                const editForm = document.getElementById('noteEditForm');
                const isEditing = Boolean(editForm && !editForm.classList.contains('hidden'));
                const snapshotChanged = nextSnapshot !== lastSnapshot;

                const normalized = this.upsertNoteState(refreshedNote, {
                    renderLists: false,
                    setCurrent: this.currentNote?.id === noteId
                });

                if (this.currentNote?.id === noteId) {
                    this.currentNote = normalized;

                    if (noteViewVisible && !isEditing && snapshotChanged) {
                        await this.viewNote(normalized);
                    }
                }

                this.maybeNotifyPptRenderCompletion(refreshedNote, lastStatus, nextStatus);
                lastSnapshot = nextSnapshot;
                lastStatus = nextStatus;

                const pollExpired = (Date.now() - pollStartedAt) > 15 * 60 * 1000;
                if (!this.isPptRenderPending(refreshedNote) || pollExpired) {
                    this.clearNotePollingInterval(noteId);

                    if (pollExpired && this.isPptRenderPending(refreshedNote) && this.currentNote?.id === noteId) {
                        this.showWarn('슬라이드 생성이 오래 걸리고 있습니다. 잠시 후 다시 열면 최신 상태를 확인할 수 있습니다.');
                    }
                }
            } catch (error) {
                if (error.status === 404) {
                    this.clearNotePollingInterval(noteId);
                    return;
                }
                console.warn('PPT note polling error:', error);
            } finally {
                this.notePollingInFlight.delete(noteId);
            }
        };

        const pollInterval = setInterval(() => {
            void runPoll();
        }, 3000);

        this.notePollingIntervals.set(noteId, pollInterval);
        void runPoll();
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

        if (looksLikeMediaError) {
            return '오디오 또는 비디오 자료를 처리하지 못했습니다.';
        }

        if (looksLikeDocumentError) {
            return '문서 내용을 추출하지 못했습니다.';
        }

        if (looksLikeNetworkError) {
            return '웹 자료를 가져오지 못했습니다.';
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

        if (looksLikeMediaError) {
            return 'ffmpeg 또는 vosk-transcriber 구성이 준비되어 있는지 확인한 뒤 다시 업로드하세요.';
        }

        if (looksLikeDocumentError) {
            return '문서 추출 도구(markitdown) 구성이 준비되어 있는지 확인한 뒤 다시 업로드하세요.';
        }

        if (looksLikeNetworkError) {
            return 'URL 접근 여부와 서버 네트워크 설정을 확인한 뒤 다시 시도하세요. 영상 URL이면 yt-dlp 구성도 확인하세요.';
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

        this.currentSources = Array.isArray(sources) ? sources : [];
        container.innerHTML = '';

        if (sources.length === 0) {
            this.clearContentAreas();
            this.updateStudioFocus();
            return;
        }

        sources.forEach(source => {
            const clone = template.content.cloneNode(true);
            const card = clone.querySelector('.source-card');
            this.populateSourceCard(card, source, { publicView: true });
            container.appendChild(clone);
        });

        this.updateStudioFocus();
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

        const pollStartedAt = Date.now();
        let consecutiveErrors = 0;

        const runPoll = async () => {
            if (this.pollingInFlight.has(sourceId)) {
                return;
            }

            this.pollingInFlight.add(sourceId);

            try {
                const response = await this.api(`/sources/${sourceId}`);
                const source = response;
                consecutiveErrors = 0;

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
                consecutiveErrors += 1;

                const sourceStillStarting = error?.status === 404 && (Date.now() - pollStartedAt) < 15000;
                const transientFailure = !error?.status || error.status >= 500 || error.name === 'AbortError';

                if ((sourceStillStarting || transientFailure) && consecutiveErrors < 10) {
                    debugLog(`[Poll] Source ${sourceId} retrying after transient error: ${error?.message || error}`);
                    return;
                }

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
        return escapeHtmlValue(text);
    }

    truncateText(text, maxLength = 140) {
        if (!text) return '';
        if (text.length <= maxLength) return text;
        return `${text.slice(0, maxLength - 1).trim()}...`;
    }

    normalizePptSlides(slidesMetadata) {
        const normalizeEntry = (value) => {
            if (typeof value === 'string') {
                return value.trim();
            }
            if (value == null) {
                return '';
            }
            return String(value).trim();
        };

        if (Array.isArray(slidesMetadata)) {
            return slidesMetadata.map(normalizeEntry);
        }

        if (typeof slidesMetadata === 'string' && slidesMetadata.trim()) {
            const value = slidesMetadata.trim();

            if (value.startsWith('[')) {
                try {
                    const parsed = JSON.parse(value);
                    if (Array.isArray(parsed)) {
                        return parsed.map(normalizeEntry);
                    }
                } catch (error) {
                    console.warn('슬라이드 메타데이터를 파싱하지 못했습니다:', error);
                }
            }

            return [normalizeEntry(value)];
        }

        return [];
    }

    countReadyPptSlides(slides = []) {
        return slides.reduce((count, slide) => count + (slide ? 1 : 0), 0);
    }

    getPptRenderMetrics(note) {
        const toNumber = (value, fallback = 0) => {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : fallback;
        };

        const slideSlots = this.normalizePptSlides(note?.metadata?.slides);
        const metadataCount = toNumber(note?.metadata?.slide_count, 0);
        const readySlides = this.countReadyPptSlides(slideSlots);
        const totalSlides = Math.max(metadataCount, slideSlots.length, readySlides);
        const failedSlides = toNumber(note?.metadata?.failed_slide_count, 0);
        const processedSlides = toNumber(note?.metadata?.processed_slide_count, readySlides + failedSlides);
        const generatedSlides = toNumber(note?.metadata?.generated_slide_count, readySlides);
        const progress = toNumber(
            note?.metadata?.slide_generation_progress,
            totalSlides > 0 ? Math.round((processedSlides / totalSlides) * 100) : 100
        );

        return {
            slideSlots,
            totalSlides,
            readySlides,
            generatedSlides,
            processedSlides,
            failedSlides,
            progress: Math.max(0, Math.min(100, progress)),
            message: String(note?.metadata?.slide_generation_message || '').trim(),
        };
    }

    getPptRenderStatus(note) {
        return String(note?.metadata?.slide_generation_status || '').trim().toLowerCase();
    }

    getPptRenderMode(note) {
        return String(note?.metadata?.ppt_render_mode || '').trim().toLowerCase();
    }

    isPptMasterDeck(note) {
        return this.getPptRenderMode(note) === 'master';
    }

    isPptRenderPending(note) {
        if (note?.type !== 'ppt') {
            return false;
        }

        const status = this.getPptRenderStatus(note);
        return status === 'pending' || status === 'running';
    }

    getPptRenderSnapshot(note) {
        if (!note) {
            return '';
        }

        const status = this.getPptRenderStatus(note);
        const metrics = this.getPptRenderMetrics(note);
        return JSON.stringify({
            status: status === 'running' ? 'pending' : status,
            slides: metrics.slideSlots,
            progress: metrics.progress,
            processed: metrics.processedSlides,
            generated: metrics.generatedSlides,
            failed: metrics.failedSlides,
            message: metrics.message,
            error: note.metadata?.image_error || '',
        });
    }

    countPptPlaceholderTokens(content = '') {
        const matches = String(content || '').match(/\[[^\]\n]{1,40}\]/g) || [];
        return matches.filter(token => {
            const inner = token.slice(1, -1).trim();
            if (!inner) {
                return false;
            }
            if (!/[A-Za-z가-힣]/.test(inner)) {
                return false;
            }
            if (/\d/.test(inner)) {
                return false;
            }
            return true;
        }).length;
    }

    getPptContentIssue(note) {
        if (note?.type !== 'ppt') {
            return '';
        }

        const raw = String(note?.content || '');
        if (!raw.trim()) {
            return '';
        }

        if (raw.includes('(cid:')) {
            return '슬라이드 원본에 읽을 수 없는 PDF 추출 덤프가 포함돼 있습니다. OCR된 PDF나 텍스트 자료로 다시 생성하세요.';
        }

        const placeholderCount = this.countPptPlaceholderTokens(raw);
        if (placeholderCount >= 5) {
            return `생성 결과에 플레이스홀더가 ${placeholderCount}개 남아 있습니다. 원본 PDF 추출이 깨졌거나 생성이 불완전해서 슬라이드를 표시하지 않았습니다.`;
        }

        return '';
    }

    isPptGuidanceText(value = '') {
        const text = this.normalizePptDisplayText(value);
        if (!text) {
            return false;
        }

        const lower = text.toLowerCase();
        const leadingHints = [
            '이 슬라이드',
            '이 덱',
            '이 페이지',
            '전체 구조',
            '다음 카드',
            '세부는',
            '확장은',
            '표지에서',
            '첫 장에서',
            '마지막에',
        ];
        if (leadingHints.some(hint => lower.startsWith(hint))) {
            return true;
        }

        if (/[()]/.test(text) && /(timeline|layout|panel|card|grid|hero|section|cover|end)/i.test(text)) {
            return true;
        }

        return /(?:먼저|이후|동시에|위에|아래에|왼쪽|오른쪽|세부는|확장은|정리한다|제시한다|제시해|보여준다|만든다|놓는다|배치한다|구성한다|설명한다|유도한다|고정한다)/.test(text)
            && text.length >= 14;
    }

    getPptVisibleSubtitle(slide) {
        const subtitle = this.normalizePptDisplayText(slide?.subtitle || '');
        if (!subtitle || this.isPptGuidanceText(subtitle)) {
            return '';
        }
        return subtitle;
    }

    getPptVisibleFreeform(slide) {
        return (slide?.freeform || [])
            .map(item => this.normalizePptDisplayText(item))
            .filter(Boolean)
            .filter(item => !this.isPptGuidanceText(item));
    }

    getPptVisibleFacts(slide) {
        return (slide?.facts || [])
            .map(item => ({
                label: this.cleanPptFactLabel(item?.label || ''),
                value: this.normalizePptDisplayText(item?.value || ''),
                plain: Boolean(item?.plain),
            }))
            .filter(item => item.value)
            .filter(item => !this.isPptGuidanceText(item.value));
    }

    getPptPrimaryBodyCopy(slide) {
        const subtitle = this.getPptVisibleSubtitle(slide);
        const bodyLine = this.getPptVisibleFreeform(slide).find(item => item !== subtitle);
        return bodyLine || '';
    }

    renderPptStatusBanner(note) {
        if (note?.type !== 'ppt') {
            return '';
        }

        const status = this.getPptRenderStatus(note);
        const metrics = this.getPptRenderMetrics(note);
        const suppressImagePreviewWarning = this.shouldSuppressPptImagePreviewWarning(note);
        const errorMessage = suppressImagePreviewWarning ? '' : String(note.metadata?.image_error || '').trim();
        const contentIssue = this.getPptContentIssue(note);
        const isMasterDeck = this.isPptMasterDeck(note);
        const isHtmlDeck = this.isPptHtmlDeck(note);

        if (suppressImagePreviewWarning && !contentIssue && (status === 'error' || status === 'partial' || status === 'skipped')) {
            return '';
        }

        if (!status && !errorMessage && !contentIssue) {
            return '';
        }

        let tone = 'info';
        let title = '';
        let description = '';

        if (status === 'pending' || status === 'running') {
            title = isHtmlDeck ? 'HTML 슬라이드를 한 장씩 생성 중입니다' : '슬라이드 이미지를 실시간으로 생성 중입니다';
            description = metrics.message || (isHtmlDeck
                ? '완성된 슬라이드 코드가 생성되는 즉시 덱에 추가됩니다.'
                : '문서형 프리뷰를 먼저 보여주고, 완성된 슬라이드는 자동으로 이미지로 교체합니다.');
        } else if (status === 'partial') {
            tone = 'warn';
            title = '일부 슬라이드 이미지를 만들지 못했습니다';
            description = errorMessage || '생성된 이미지는 유지하고, 누락된 슬라이드는 텍스트 개요로 표시합니다.';
        } else if (contentIssue) {
            tone = 'warn';
            title = '슬라이드 원본이 불완전합니다';
            description = contentIssue;
        } else if (status === 'error' || status === 'skipped') {
            tone = 'warn';
            title = isMasterDeck ? '슬라이드 마스터 덱을 준비하지 못했습니다' : '슬라이드 이미지를 만들지 못했습니다';
            description = errorMessage || (isMasterDeck ? '원본 텍스트만 표시합니다.' : '텍스트 개요만 표시합니다.');
        } else if (errorMessage) {
            tone = 'warn';
            title = isMasterDeck ? '슬라이드 덱 상태 알림' : '슬라이드 이미지 상태 알림';
            description = errorMessage;
        } else {
            return '';
        }

        const pills = [];
        if (metrics.totalSlides > 0) {
            pills.push(`총 ${metrics.totalSlides}장`);
        }
        if (status === 'pending' || status === 'running' || metrics.readySlides > 0) {
            pills.push(`완성 ${metrics.readySlides}/${Math.max(metrics.totalSlides, metrics.slideSlots.length || 0) || metrics.readySlides}`);
        }
        if (metrics.failedSlides > 0) {
            pills.push(`실패 ${metrics.failedSlides}`);
        }
        if ((status === 'pending' || status === 'running') && metrics.processedSlides > 0 && metrics.totalSlides > 0) {
            pills.push(`처리 ${metrics.processedSlides}/${metrics.totalSlides}`);
        }

        return `
            <div class="ppt-status-banner is-${tone}">
                <div class="ppt-status-head">
                    <div>
                        <strong>${this.escapeHtml(title)}</strong>
                        <p>${this.escapeHtml(description)}</p>
                    </div>
                    ${pills.length ? `
                        <div class="ppt-status-pills">
                            ${pills.map(pill => `<span class="ppt-status-pill">${this.escapeHtml(pill)}</span>`).join('')}
                        </div>
                    ` : ''}
                </div>
                ${(status === 'pending' || status === 'running') && metrics.totalSlides > 0 ? `
                    <div class="ppt-status-progress" aria-hidden="true">
                        <span style="width:${metrics.progress}%"></span>
                    </div>
                ` : ''}
            </div>
        `;
    }

    getPptTemplatePreviewSample(template = {}) {
        const fallback = {
            title: '대한민국 육군참모총장',
            subtitle: '국군 최상급 지휘관의 권한과 책임을 한 장의 브리핑 구조로 정리합니다.',
            narrative: '선택한 템플릿이 실제 PPT 생성 단계에서 제목, 근거, 수치, 보조 설명을 어떻게 배치하는지 확인하는 샘플입니다.',
            facts: [
                ['핵심 권한', '육군 지휘 및 감독'],
                ['보고 체계', '국방부장관 지휘를 받아 임무 수행'],
                ['주요 맥락', '조직, 인사, 교육, 군수, 예산을 통합 관리'],
                ['적용 자료', template.useCase || '보고서, 브리핑, 정책 자료'],
            ],
            visuals: ['대형 제목, 근거 카드, 얇은 레일, 출처 캡션'],
            layout: ['cover', 'editorial grid', 'safe margins', 'large readable title'],
            footnotes: ['템플릿 미리보기용 샘플 데이터'],
        };
        const samples = {
            'basic-light': {
                title: '대한민국 육군참모총장',
                subtitle: '검정 본문과 깊은 붉은 포인트로 군 지휘체계의 핵심을 출판 지면처럼 정리합니다.',
                facts: [
                    ['법적 근거', '군조직법 제10조'],
                    ['지휘 체계', '국방부장관의 명을 받아 육군을 지휘·감독'],
                    ['의전 서열', '군 의전서열 2위'],
                    ['편집 원칙', '큰 제목, 얇은 레일, 붉은 증거선'],
                ],
                visuals: ['붉은 세로 레일, 큰 슬라이드 번호, 문서형 근거 박스'],
                layout: ['cover', 'red editorial wall', 'publication grid'],
            },
            'basic-dark': {
                title: '야간 상황 브리핑',
                subtitle: '어두운 화면에서도 현재 상태, 위험 신호, 다음 조치를 빠르게 구분합니다.',
                facts: [
                    ['현재 상태', '운영 지표 3개 정상 범위'],
                    ['주의 구간', '대기 항목 2건 추적 필요'],
                    ['결정 필요', '다음 회의 전 승인 항목 1건'],
                    ['시각 규칙', '네이비 배경, 블루/앰버 포인트'],
                ],
                visuals: ['고대비 상태 패널, 야간 모니터링 레일, 짧은 액션 카드'],
                layout: ['status board', 'dark mode', 'high contrast'],
            },
            'forensic-board': {
                title: '감사 증빙 보드',
                subtitle: '계약, 청구, 정산 자료를 증거 흐름이 보이도록 문서 보드 형태로 정리합니다.',
                facts: [
                    ['증빙 묶음', '계약서 4건, 청구서 8건'],
                    ['검토 기준', '금액, 일자, 승인권자 대조'],
                    ['위험 표시', '누락 증빙 2건 별도 추적'],
                    ['출력 형태', '문서 탭, 연결선, 확인 칩'],
                ],
                visuals: ['문서 썸네일, 연결선, 증빙 칩, 검토 표'],
                layout: ['evidence board', 'dossier', 'document grid'],
            },
            'pentagram-grid': {
                title: '전략 원칙 03',
                subtitle: '문장 자체의 힘이 살아나도록 흑백 대비와 한 가지 포인트 색으로 설득합니다.',
                facts: [
                    ['원칙 1', '불필요한 장식 제거'],
                    ['원칙 2', '정렬과 간격을 메시지의 일부로 사용'],
                    ['원칙 3', '핵심 문장을 화면 중심에 배치'],
                    ['형식', 'typographic grid'],
                ],
                visuals: ['거대한 제목, 단일 포인트 선, 엄격한 칼럼'],
                layout: ['swiss', 'typographic', 'large title'],
            },
            'fathom-data': {
                title: '데이터 분석 요약',
                subtitle: '수치, 기준, 해석을 과학 저널처럼 차분한 구조로 함께 읽게 합니다.',
                facts: [
                    ['표본', '128건'],
                    ['변화율', '전월 대비 14.2% 증가'],
                    ['신뢰 기준', '동일 조건 비교'],
                    ['해석', '단기 변동보다 추세 확인 필요'],
                ],
                visuals: ['축이 분명한 차트, 각주, 데이터 표, 주석선'],
                layout: ['data narrative', 'scientific report', 'chart panel'],
            },
            'muller-swiss': {
                title: '조직 체계 정렬',
                subtitle: '반복, 비례, 축을 활용해 조직도와 비교표를 단단하게 읽히도록 만듭니다.',
                facts: [
                    ['열 구조', '12열 그리드'],
                    ['강조 방식', '번호와 선으로 위계 구분'],
                    ['적합 자료', '조직도, 원칙 선언, 비교표'],
                    ['금지 요소', '비정렬 플로팅 요소'],
                ],
                visuals: ['스위스 그리드, 강한 숫자, 빨간 기준선'],
                layout: ['swiss grid', 'modernist', 'strict alignment'],
            },
            'takram-system': {
                title: '업무 시스템 맵',
                subtitle: '복잡한 프로세스와 이해관계자 흐름을 모듈과 연결선으로 정리합니다.',
                facts: [
                    ['입력', '문서, 회의록, 운영 지표'],
                    ['처리', '분류, 요약, 검토, 승인'],
                    ['출력', '브리핑, 액션 리스트, 추적 표'],
                    ['핵심', 'system diagram'],
                ],
                visuals: ['모듈 카드, 흐름선, 리서치 보드, 제품 스크린'],
                layout: ['system map', 'process', 'diagram'],
            },
            'quiet-minimal': {
                title: '핵심 결론만 남기기',
                subtitle: '넓은 여백과 낮은 대비로 임원 보고에 필요한 한 문장과 근거만 남깁니다.',
                facts: [
                    ['결론', '현재 방향 유지, 위험 항목만 보완'],
                    ['근거', '반복 확인된 지표 3개'],
                    ['다음 단계', '승인 후 실행 계획 갱신'],
                    ['톤', 'quiet minimal'],
                ],
                visuals: ['넓은 여백, 작은 캡션, 얇은 선, 절제된 근거 카드'],
                layout: ['quiet', 'minimal', 'single message'],
            },
            'slidev-editorial': {
                title: '강연형 스토리 덱',
                subtitle: '표지, 섹션, 본문 장면의 리듬을 분명히 나누어 읽는 흐름을 만듭니다.',
                facts: [
                    ['장면 1', '문제 정의'],
                    ['장면 2', '핵심 전환'],
                    ['장면 3', '실행 제안'],
                    ['형식', 'cover / section / two-cols'],
                ],
                visuals: ['큰 세리프 제목, 섹션 포스터, 두 열 본문'],
                layout: ['editorial', 'story deck', 'section rhythm'],
            },
            'marp-gaia': {
                title: '교육용 발표 화면',
                subtitle: '큰 제목과 단순한 색면으로 발표장에서 바로 읽히는 화면을 구성합니다.',
                facts: [
                    ['읽기 거리', '후열에서도 핵심 문장 식별'],
                    ['구성', '제목, 요점, 예시, 정리'],
                    ['강조', '플랫 색면과 명확한 구분선'],
                    ['용도', '교육, 내부 공유, 세미나'],
                ],
                visuals: ['플랫 섹션 바, 단순 카드, 명확한 요약 블록'],
                layout: ['flat presentation', 'education', 'large title'],
            },
            'reveal-swiss': {
                title: '기술 발표 구조',
                subtitle: '선명한 대비와 축을 사용해 비교, 원리, 결론을 빠르게 이동하며 설명합니다.',
                facts: [
                    ['주제', '아키텍처 비교'],
                    ['핵심 축', '성능, 안정성, 운영 부담'],
                    ['결론', '선택 기준을 먼저 제시'],
                    ['스타일', 'reveal swiss grid'],
                ],
                visuals: ['고대비 타이포그래피, 비교 축, 단일 포인트 색'],
                layout: ['swiss', 'conference', 'comparison'],
            },
            'master-slate': {
                title: '정기 보고 마스터',
                subtitle: '반복 헤더, 하단 참고 영역, 안정적인 표 구조로 매월 같은 규칙을 유지합니다.',
                facts: [
                    ['보고 주기', '월간'],
                    ['구성', '요약, 현황, 이슈, 다음 조치'],
                    ['유지 요소', '상단 레일과 하단 출처'],
                    ['강점', '일관된 플레이스홀더 구조'],
                ],
                visuals: ['반복 레일, 표 패널, 상태 칩, 참고 영역'],
                layout: ['master deck', 'corporate report', 'structured'],
            },
        };
        const specSample = template.promptSpec?.sample || null;
        const sample = specSample || samples[template.id] || fallback;
        return {
            ...fallback,
            ...sample,
            facts: sample.facts?.length ? sample.facts : fallback.facts,
            visuals: sample.visuals?.length ? sample.visuals : fallback.visuals,
            layout: sample.layout?.length ? sample.layout : fallback.layout,
            footnotes: sample.footnotes?.length ? sample.footnotes : fallback.footnotes,
        };
    }

    buildPptTemplatePreviewNote(template = {}) {
        const sample = this.getPptTemplatePreviewSample(template);
        const preview = template.preview || {};
        const facts = sample.facts || [];
        const visuals = sample.visuals || [];
        const layout = sample.layout || [];
        const footnotes = (sample.footnotes || [])
            .map(note => `출처: ${note}`)
            .join('\n');
        const factLine = (index, fallbackLabel, fallbackValue) => {
            const [label, value] = facts[index] || [fallbackLabel, fallbackValue];
            return `${label}: ${value}`;
        };
        const slideSections = [
            {
                title: sample.title,
                narrative: sample.narrative,
                key: [
                    `대제목: ${sample.title}`,
                    `부제목: ${sample.subtitle}`,
                    factLine(0, '핵심 메시지', template.description || '선택한 템플릿의 대표 화면'),
                    factLine(1, '적용 기준', template.useCase || '보고서, 브리핑, 정책 자료'),
                    footnotes,
                ],
                visual: [
                    visuals[0] || '큰 제목과 명확한 강조 레일',
                    visuals[1] || '근거 카드와 요약 캡션',
                ],
                layout: [
                    layout[0] || 'cover',
                    layout[1] || 'safe margins',
                ],
            },
            {
                title: '핵심 근거 한눈에 보기',
                narrative: '주요 근거를 같은 규칙의 카드와 짧은 문장으로 재배치해 첫 장의 메시지를 검증합니다.',
                key: [
                    '대제목: 핵심 근거 한눈에 보기',
                    `부제목: ${facts[0]?.[1] || sample.subtitle}`,
                    factLine(0, '근거 1', '핵심 판단 기준'),
                    factLine(1, '근거 2', '보고 체계와 맥락'),
                    factLine(2, '근거 3', '실행에 필요한 배경'),
                ],
                visual: [
                    visuals[1] || '근거 카드',
                    visuals[2] || '얇은 구분선',
                ],
                layout: [
                    layout[1] || 'editorial grid',
                    'fact cards',
                ],
            },
            {
                title: '구조와 흐름',
                narrative: '자료의 순서를 독자가 따라갈 수 있도록 섹션 번호, 연결선, 보조 설명을 분리합니다.',
                key: [
                    '대제목: 구조와 흐름',
                    `부제목: ${template.useCase || sample.subtitle}`,
                    factLine(2, '흐름', '입력, 판단, 실행 단계로 정리'),
                    factLine(3, '적용 자료', template.useCase || '보고서와 브리핑'),
                    `템플릿 규칙: ${template.name || '선택 템플릿'}`,
                ],
                visual: [
                    visuals[2] || '연결선과 섹션 레일',
                    visuals[3] || '보조 캡션',
                ],
                layout: [
                    'timeline',
                    layout[2] || 'large readable title',
                ],
            },
            {
                title: '비교와 판단 기준',
                narrative: '선택지, 위험, 결정 포인트를 한 장 안에서 비교할 수 있게 요약합니다.',
                key: [
                    '대제목: 비교와 판단 기준',
                    `부제목: ${facts[1]?.[1] || sample.subtitle}`,
                    factLine(0, '기준 A', '핵심 판단 축'),
                    factLine(2, '기준 B', '보완해야 할 맥락'),
                    factLine(3, '기준 C', '실행 가능성'),
                ],
                visual: [
                    visuals[0] || '비교 축',
                    visuals[2] || '강조 칩',
                ],
                layout: [
                    'comparison board',
                    layout[1] || 'structured grid',
                ],
            },
            {
                title: '실행 체크포인트',
                narrative: '슬라이드 후반부에서는 실행 단계와 확인 항목을 촘촘하지만 읽기 쉬운 목록으로 전환합니다.',
                key: [
                    '대제목: 실행 체크포인트',
                    `부제목: ${template.description || sample.subtitle}`,
                    '1단계: 핵심 메시지 확정',
                    '2단계: 근거와 출처 대조',
                    '3단계: 보고 흐름과 시각 강조 검수',
                ],
                visual: [
                    visuals[3] || '체크리스트 패널',
                    '하단 출처 캡션',
                ],
                layout: [
                    'ledger',
                    'checklist',
                ],
            },
            {
                title: '마무리 요약',
                narrative: '마지막 장은 결론, 다음 조치, 템플릿의 시각 규칙을 짧게 고정합니다.',
                key: [
                    '대제목: 마무리 요약',
                    `부제목: ${sample.subtitle}`,
                    `결론: ${sample.title} 내용을 ${template.name || '선택 템플릿'} 규칙으로 전달`,
                    `다음 조치: ${template.useCase || '자료 성격'}에 맞춰 세부 근거 보강`,
                    '검수 기준: 제목, 근거, 출처, 여백, 강조 색상 일관성',
                ],
                visual: [
                    visuals[0] || '대형 결론 문장',
                    '요약 근거 카드',
                ],
                layout: [
                    'end',
                    layout[0] || 'poster',
                ],
            },
        ];
        const contentSlides = slideSections.map((slide, index) => [
            `슬라이드 ${index + 1}. ${slide.title}`,
            '// 서사 목표',
            slide.narrative,
            '// 핵심 내용',
            slide.key.filter(Boolean).join('\n'),
            '// 시각 요소',
            slide.visual.filter(Boolean).join('\n'),
            '// 레이아웃',
            slide.layout.filter(Boolean).join('\n'),
        ].join('\n')).join('\n\n');
        const content = [
            '```xml',
            '<STYLE_INSTRUCTIONS>',
            `배경색: ${preview.surface || '#F3F0E8'} / ${preview.surfaceInverse || '#1C2228'}`,
            `주요 텍스트: ${preview.ink || '#1F2328'}`,
            `주요 강조 색상: ${preview.primary || '#245C7A'}`,
            `accent: ${preview.accent || '#C48A2A'}`,
            `warning: ${preview.danger || '#A63D40'}`,
            `메타데이터 gray: ${preview.muted || '#6B7280'}`,
            template.instruction || '',
            this.buildPptTemplatePromptPack(template),
            '</STYLE_INSTRUCTIONS>',
            '```',
            '',
            contentSlides,
        ].filter(Boolean).join('\n');

        return {
            id: `template-preview-${template.id || 'default'}`,
            type: 'ppt',
            title: `${template.name || '템플릿'} 샘플 슬라이드`,
            content,
            created_at: '2026-04-27T00:00:00+09:00',
            updated_at: '2026-04-27T00:00:00+09:00',
            metadata: {
                style: template.id || 'basic-light',
                ppt_render_mode: 'master',
                template_preview: true,
                slide_count: 6,
                generated_slide_count: 6,
                processed_slide_count: 6,
                failed_slide_count: 0,
                slide_generation_progress: 100,
                slide_generation_status: 'completed',
                slides: [],
            },
        };
    }

    hasPptSnapshotPreview(note) {
        if (!note || note.type !== 'ppt') {
            return false;
        }

        const renderMetrics = this.getPptRenderMetrics(note);
        if (renderMetrics.slideSlots.some(Boolean)) {
            return true;
        }

        return this.parsePptOutline(note.content).length > 0;
    }

    getLatestPptSnapshotNote(templateId = '') {
        const notes = Array.isArray(this.notes)
            ? this.notes.filter(note => note && note.type === 'ppt')
            : [];

        if (!notes.length) {
            return null;
        }

        const targetTemplateId = String(templateId || '').trim();
        const getTime = (note) => {
            const raw = note?.updated_at || note?.updatedAt || note?.created_at || note?.createdAt || 0;
            const time = new Date(raw).getTime();
            return Number.isFinite(time) ? time : 0;
        };
        const getNoteTemplateId = (note) => {
            const directTemplateId = String(note?.metadata?.style || '').trim();
            if (directTemplateId) {
                return directTemplateId;
            }
            return this.inferPptTemplateId(note?.content || '');
        };

        const orderedNotes = [...notes].sort((a, b) => getTime(b) - getTime(a));
        if (!targetTemplateId) {
            const previewableNotes = orderedNotes.filter(note => this.hasPptSnapshotPreview(note));
            const completedNotes = previewableNotes.filter(note => !this.isPptRenderPending(note));
            return completedNotes[0] || previewableNotes[0] || null;
        }

        const matchedNotes = orderedNotes
            .filter(note => getNoteTemplateId(note) === targetTemplateId)
            .filter(note => this.hasPptSnapshotPreview(note));
        if (matchedNotes.length > 0) {
            const completedNotes = matchedNotes.filter(note => !this.isPptRenderPending(note));
            return completedNotes[0] || matchedNotes[0];
        }

        return null;
    }

    getPptTemplateSampleKind(index = 0) {
        return ['cover', 'evidence', 'flow', 'compare', 'checklist', 'close'][index % 6];
    }

    getPptTemplateSampleCards(template = {}, slide = {}) {
        const facts = this.getPptVisibleFacts(slide)
            .filter(item => item.label || item.value)
            .slice(0, 4);
        const freeform = this.getPptVisibleFreeform(slide)
            .filter(Boolean)
            .slice(0, 4);
        const cards = facts.length
            ? facts
            : freeform.map((value, index) => ({
                label: `Point ${String(index + 1).padStart(2, '0')}`,
                value,
            }));

        const tags = template.tags || [];
        while (cards.length < 4) {
            const index = cards.length;
            cards.push({
                label: tags[index] || `Rule ${String(index + 1).padStart(2, '0')}`,
                value: [
                    template.name || 'Template',
                    tags[index] || template.description || '시각 규칙',
                ].filter(Boolean).join(' / '),
            });
        }

        return cards.slice(0, 4);
    }

    renderPptTemplateSampleSlide(template = {}, slide = {}, index = 0, totalSlides = 1) {
        const preview = template.preview || {};
        const spec = template.promptSpec || {};
        const templateId = String(template.id || 'basic-light').replace(/[^a-z0-9_-]/gi, '') || 'basic-light';
        const kind = this.getPptTemplateSampleKind(index);
        const cards = this.getPptTemplateSampleCards(template, slide);
        const subtitle = this.getPptVisibleSubtitle(slide) || slide.narrative || template.description || '';
        const title = slide.displayTitle || slide.title || template.name || `Slide ${index + 1}`;
        const number = String(index + 1).padStart(2, '0');
        const total = String(totalSlides || 1).padStart(2, '0');
        const benchmark = template.benchmark || 'Template prompt sample';
        const tags = (template.tags || []).slice(0, 3);
        const cssVars = [
            `--sample-surface:${preview.surface || '#F3F0E8'}`,
            `--sample-inverse:${preview.surfaceInverse || '#1C2228'}`,
            `--sample-ink:${preview.ink || '#1F2328'}`,
            `--sample-primary:${preview.primary || '#245C7A'}`,
            `--sample-accent:${preview.accent || '#C48A2A'}`,
            `--sample-danger:${preview.danger || '#A63D40'}`,
            `--sample-muted:${preview.muted || '#6B7280'}`,
        ].join(';');

        const cardHTML = cards.map((card, cardIndex) => `
            <article class="ppt-template-sample-card is-${cardIndex + 1}">
                <span>${this.escapeHtml(card.label || `Point ${cardIndex + 1}`)}</span>
                <strong>${this.escapeHtml(card.value || '')}</strong>
            </article>
        `).join('');
        const visualLabels = [
            template.name,
            ...tags,
            ...(spec.required || []),
            ...cards.map(card => card.label),
        ].filter(Boolean).slice(0, 6);

        return `
            <div
                class="ppt-template-sample-frame is-${this.escapeHtmlAttribute(templateId)} is-${this.escapeHtmlAttribute(kind)}"
                data-template-sample="${this.escapeHtmlAttribute(templateId)}"
                style="${cssVars}"
            >
                <section class="ppt-template-sample-slide">
                    <header class="ppt-template-sample-header">
                        <span>${this.escapeHtml(benchmark)}</span>
                        <span>${this.escapeHtml(number)} / ${this.escapeHtml(total)}</span>
                    </header>
                    <main class="ppt-template-sample-body">
                        <section class="ppt-template-sample-copy">
                            <span class="ppt-template-sample-number">${this.escapeHtml(number)}</span>
                            <h3>${this.escapeHtml(title)}</h3>
                            <p>${this.escapeHtml(subtitle)}</p>
                            <div class="ppt-template-sample-chip-row">
                                ${tags.map(tag => `<span>${this.escapeHtml(tag)}</span>`).join('')}
                            </div>
                        </section>
                        <section class="ppt-template-sample-evidence">
                            ${cardHTML}
                        </section>
                        <section class="ppt-template-sample-visual" aria-hidden="true">
                            <span class="sample-block is-a"></span>
                            <span class="sample-block is-b"></span>
                            <span class="sample-block is-c"></span>
                            <span class="sample-line is-1"></span>
                            <span class="sample-line is-2"></span>
                            <span class="sample-line is-3"></span>
                            <div class="sample-chart">
                                <i style="height:48%"></i>
                                <i style="height:74%"></i>
                                <i style="height:36%"></i>
                                <i style="height:88%"></i>
                            </div>
                            <div class="sample-node-map">
                                ${visualLabels.map((label, labelIndex) => `<b class="is-${labelIndex + 1}">${this.escapeHtml(label)}</b>`).join('')}
                            </div>
                        </section>
                    </main>
                    <footer class="ppt-template-sample-footer">
                        <span>${this.escapeHtml(spec.layoutSystem || template.instruction || template.description || '')}</span>
                    </footer>
                </section>
            </div>
        `;
    }

    renderPptTemplatePromptSpecPanel(template = {}) {
        const spec = template.promptSpec || {};
        if (!spec.dna && !spec.layoutSystem && !spec.required?.length && !spec.avoid?.length) {
            return '';
        }

        const rows = [
            ['생성 DNA', spec.dna || template.description || '선택 템플릿의 시각 규칙'],
            ['레이아웃 시스템', spec.layoutSystem || template.instruction || '템플릿별 구조 규칙'],
            ['필수 요소', (spec.required || template.tags || []).slice(0, 5).join(' · ')],
            ['금지 요소', (spec.avoid || []).slice(0, 5).join(' · ')],
        ].filter(([, value]) => String(value || '').trim());

        return `
            <div class="transform-template-prompt-spec" aria-label="템플릿 생성 프롬프트 규칙">
                ${rows.map(([label, value]) => `
                    <article>
                        <span>${this.escapeHtml(label)}</span>
                        <p>${this.escapeHtml(value)}</p>
                    </article>
                `).join('')}
            </div>
        `;
    }

    renderPptTemplateSnapshot(note, requestedTemplate = null) {
        if (!note) {
            return '';
        }

        const noteTemplateId = String(note?.metadata?.style || '').trim();
        const inferredTemplateId = noteTemplateId || this.inferPptTemplateId(note?.content || '');
        const noteTemplate = this.pptTemplates.find(item => item.id === inferredTemplateId) || null;
        const template = noteTemplate || requestedTemplate;
        const isTemplatePreview = Boolean(note?.metadata?.template_preview);
        const renderMetrics = this.getPptRenderMetrics(note);
        const outlineSlides = this.parsePptOutline(note.content);
        const totalSlides = Math.max(renderMetrics.totalSlides, outlineSlides.length, 1);
        const pendingRender = this.isPptRenderPending(note);
        const isMatchedTemplate = Boolean(requestedTemplate?.id)
            && inferredTemplateId === String(requestedTemplate.id || '').trim();
        const templateMismatch = Boolean(requestedTemplate?.id) && inferredTemplateId && inferredTemplateId !== String(requestedTemplate.id || '').trim();
        const statusLabel = pendingRender
            ? '생성 중'
            : (isTemplatePreview ? '선택 템플릿 렌더링 미리보기' : (isMatchedTemplate ? '선택 템플릿 실제 결과' : '최근 생성 결과'));
        const slideImages = renderMetrics.slideSlots
            .map(src => src ? this.rewriteImageUrlsForPublic(src) : '')
            .filter(Boolean);
        const theme = this.extractPptTheme(note.content || '', template);
        const cssVars = [
            `--ppt-surface:${theme.surface}`,
            `--ppt-surface-strong:${theme.surfaceInverse}`,
            `--ppt-ink:${theme.ink}`,
            `--ppt-primary:${theme.primary}`,
            `--ppt-accent:${theme.accent}`,
            `--ppt-danger:${theme.danger}`,
            `--ppt-muted:${theme.muted}`,
        ].join(';');

        const normalizeSnapshotSlide = (rawSlide = {}, index = 0) => ({
            number: rawSlide.number || index + 1,
            displayTitle: rawSlide.displayTitle || rawSlide.title || `슬라이드 ${rawSlide.number || index + 1}`,
            subtitle: rawSlide.subtitle || '',
            narrative: rawSlide.narrative || '',
            facts: rawSlide.facts || [],
            freeform: rawSlide.freeform || [],
            visuals: rawSlide.visuals || [],
            layout: rawSlide.layout || [],
            metrics: rawSlide.metrics || [],
            eyebrow: rawSlide.eyebrow || '',
        });
        const snapshotSlides = outlineSlides.map((rawSlide, index) => normalizeSnapshotSlide(rawSlide, index));
        const deckLength = Math.max(snapshotSlides.length, slideImages.length);
        const deckSlides = Array.from({ length: deckLength }, (_, index) => (
            snapshotSlides[index] || normalizeSnapshotSlide({}, index)
        ));
        const deckTotal = Math.max(totalSlides, deckSlides.length, 1);
        const slideLabel = (index) => `Slide ${String(index + 1).padStart(2, '0')}`;
        const renderSlidePanel = (slide, index) => {
            const slideImage = slideImages[index] || '';
            if (slideImage) {
                return `
                    <div class="transform-template-live-image-frame">
                        <img class="transform-template-live-image" src="${this.escapeHtml(slideImage)}" alt="${this.escapeHtml(`${note.title || '슬라이드 미리보기'} ${index + 1}`)}">
                    </div>
                `;
            }

            if (isTemplatePreview && template && slide) {
                return this.renderPptTemplateSampleSlide(template, slide, index, deckTotal);
            }

            if (slide) {
                return `
                    <section class="ppt-deck-shell ppt-deck-shell--snapshot" data-ppt-template="${this.escapeHtml(template?.id || 'basic-light')}" style="${cssVars}">
                        ${this.renderPptOutlineStage(slide, index, deckTotal, pendingRender)}
                    </section>
                `;
            }

            return `
                <div class="transform-template-live-empty">
                    <strong>미리볼 슬라이드가 없습니다</strong>
                    <p>이 노트는 아직 구조화된 PPT 결과를 포함하지 않습니다.</p>
                </div>
            `;
        };
        const stageHTML = deckSlides.length
            ? `
                <div class="transform-template-slide-viewer" data-preview-slide-viewer>
                    <div class="transform-template-slide-controls">
                        <span class="transform-template-slide-counter" data-preview-slide-counter>${this.escapeHtml(`${slideLabel(0)} / ${String(deckTotal).padStart(2, '0')}`)}</span>
                        <div class="transform-template-slide-actions">
                            <button type="button" class="transform-template-slide-nav" data-preview-slide-shift="-1" aria-label="이전 미리보기 슬라이드" title="이전 슬라이드">
                                <span aria-hidden="true">‹</span>
                            </button>
                            <button type="button" class="transform-template-slide-nav" data-preview-slide-shift="1" aria-label="다음 미리보기 슬라이드" title="다음 슬라이드">
                                <span aria-hidden="true">›</span>
                            </button>
                        </div>
                    </div>
                    <div class="transform-template-slide-viewport">
                        ${deckSlides.map((item, index) => `
                            <div
                                class="transform-template-preview-slide-item ${index === 0 ? 'active' : ''}"
                                data-preview-slide-panel="${index}"
                                data-preview-slide-label="${this.escapeHtmlAttribute(slideLabel(index))}"
                                ${index === 0 ? '' : 'hidden'}
                            >
                                ${renderSlidePanel(item, index)}
                            </div>
                        `).join('')}
                    </div>
                    ${deckSlides.length > 1 ? `
                        <div class="transform-template-slide-strip" role="listbox" aria-label="미리보기 슬라이드">
                            ${deckSlides.map((item, index) => `
                                <button
                                    type="button"
                                    class="transform-template-slide-thumb ${index === 0 ? 'active' : ''}"
                                    data-preview-slide-index="${index}"
                                    role="option"
                                    aria-selected="${index === 0 ? 'true' : 'false'}"
                                    title="${this.escapeHtml(item.displayTitle || slideLabel(index))}"
                                >
                                    <span class="transform-template-slide-thumb-number">${this.escapeHtml(String(index + 1).padStart(2, '0'))}</span>
                                    <span class="transform-template-slide-thumb-copy">
                                        <strong>${this.escapeHtml(item.displayTitle || slideLabel(index))}</strong>
                                        <small>${this.escapeHtml(this.getPptSlideTeaser(item) || item.narrative || template?.name || '')}</small>
                                    </span>
                                </button>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            `
            : `
                <div class="transform-template-live-empty">
                    <strong>미리볼 슬라이드가 없습니다</strong>
                    <p>이 노트는 아직 구조화된 PPT 결과를 포함하지 않습니다.</p>
                </div>
            `;
        const statusBanner = this.renderPptStatusBanner(note);

        return `
            <div class="transform-template-preview-card is-real" data-note-id="${this.escapeHtml(note.id || '')}">
                <div class="transform-template-preview-header">
                    <span class="transform-template-preview-kicker">Live snapshot</span>
                    <span class="transform-template-preview-status">${this.escapeHtml(statusLabel)}</span>
                </div>
                ${statusBanner ? `<div class="transform-template-preview-status-block">${statusBanner}</div>` : ''}
                <div class="transform-template-live-deck">
                    <div class="transform-template-live-deck-meta">
                        <div class="transform-template-live-note-copy">
                            <span class="transform-template-live-note-kicker">${isTemplatePreview ? '템플릿 샘플 렌더링' : '실제 생성 결과'}</span>
                            <h4 class="transform-template-live-note-title">${this.escapeHtml(note.title || template?.name || 'PPT snapshot')}</h4>
                            <p class="transform-template-live-note-desc">${this.escapeHtml(isTemplatePreview ? (template?.useCase || template?.description || '선택한 템플릿 규칙으로 샘플 슬라이드를 렌더링합니다.') : (template?.description || '노트북에 저장된 실제 생성 결과를 미리 봅니다.'))}</p>
                        </div>
                        <div class="transform-template-live-note-badges">
                            ${template ? `<span class="transform-template-preview-tag">${this.escapeHtml(template.name)}</span>` : ''}
                            ${templateMismatch ? `<span class="transform-template-preview-tag">실제: ${this.escapeHtml(noteTemplate?.name || noteTemplateId)}</span>` : ''}
                            <span class="transform-template-preview-tag">${this.escapeHtml(`${deckTotal} slides`)}</span>
                            <span class="transform-template-preview-tag">${this.escapeHtml(isTemplatePreview ? 'rendered preview' : (renderMetrics.readySlides > 0 ? `${renderMetrics.readySlides} ready` : 'draft'))}</span>
                        </div>
                    </div>
                    <div class="transform-template-live-stage">
                        ${stageHTML}
                    </div>
                </div>
                <div class="transform-template-preview-copy">
                    <span class="transform-template-preview-benchmark">${this.escapeHtml(template?.benchmark || '실제 덱')}</span>
                    <h4 class="transform-template-preview-name">${this.escapeHtml(template?.name || 'PPT snapshot')}</h4>
                    <p class="transform-template-preview-desc">${this.escapeHtml(template?.instruction || '선택한 템플릿과 현재 노트북의 실제 생성 결과를 연결합니다.')}</p>
                    <div class="transform-template-preview-tags">
                        ${(template?.tags || []).slice(0, 3).map(tag => `<span class="transform-template-preview-tag">${this.escapeHtml(tag)}</span>`).join('')}
                    </div>
                    ${isTemplatePreview && template ? this.renderPptTemplatePromptSpecPanel(template) : ''}
                    <div class="transform-template-preview-instruction">
                        <span>LLM direction</span>
                        <p>${this.escapeHtml(template?.instruction || '실제 생성 결과 스냅샷')}</p>
                    </div>
                </div>
            </div>
        `;
    }

    bindPptTemplatePreviewInteractions(root = document) {
        const scope = root?.querySelectorAll ? root : document;
        scope.querySelectorAll('[data-preview-slide-viewer]').forEach(viewer => {
            if (viewer.dataset.previewSlideBound === 'true') {
                return;
            }

            viewer.dataset.previewSlideBound = 'true';
            const panels = Array.from(viewer.querySelectorAll('[data-preview-slide-panel]'));
            const thumbs = Array.from(viewer.querySelectorAll('[data-preview-slide-index]'));
            const counter = viewer.querySelector('[data-preview-slide-counter]');
            const total = panels.length;
            if (!total) {
                return;
            }

            const showSlide = (rawIndex) => {
                const nextIndex = ((Number(rawIndex) || 0) + total) % total;
                panels.forEach((panel, index) => {
                    const isActive = index === nextIndex;
                    panel.hidden = !isActive;
                    panel.classList.toggle('active', isActive);
                });
                thumbs.forEach((thumb) => {
                    const isActive = Number(thumb.dataset.previewSlideIndex) === nextIndex;
                    thumb.classList.toggle('active', isActive);
                    thumb.setAttribute('aria-selected', isActive ? 'true' : 'false');
                    if (isActive) {
                        thumb.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
                    }
                });
                viewer.dataset.activePreviewSlide = String(nextIndex);
                if (counter) {
                    const label = panels[nextIndex]?.dataset.previewSlideLabel || `Slide ${String(nextIndex + 1).padStart(2, '0')}`;
                    counter.textContent = `${label} / ${String(total).padStart(2, '0')}`;
                }
                requestAnimationFrame(() => this.syncPptStageScales(viewer));
            };

            thumbs.forEach((thumb) => {
                thumb.addEventListener('click', () => showSlide(Number(thumb.dataset.previewSlideIndex)));
            });
            viewer.querySelectorAll('[data-preview-slide-shift]').forEach((button) => {
                button.addEventListener('click', () => {
                    const current = Number(viewer.dataset.activePreviewSlide || '0');
                    showSlide(current + Number(button.dataset.previewSlideShift || 0));
                });
            });
            viewer.addEventListener('keydown', (event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
                    return;
                }

                event.preventDefault();
                const current = Number(viewer.dataset.activePreviewSlide || '0');
                showSlide(current + (event.key === 'ArrowRight' ? 1 : -1));
            });
            showSlide(0);
        });
    }

    getPptSectionKey(label) {
        const normalized = (label || '')
            .replace(/^\/+/, '')
            .replace(/[:：]/g, '')
            .trim()
            .toLowerCase();

        if (!normalized) return null;
        if (normalized.includes('서사 목표') || normalized.includes('narrative')) return 'narrative';
        if (normalized.includes('핵심 내용') || normalized.includes('key content')) return 'key';
        if (normalized.includes('시각 요소') || normalized.includes('visual')) return 'visual';
        if (normalized.includes('레이아웃') || normalized.includes('layout')) return 'layout';
        return null;
    }

    extractPptStyleInstructions(content) {
        if (!content) return '';

        const fencedMatch = content.match(/```(?:xml)?\s*<STYLE_INSTRUCTIONS>([\s\S]*?)<\/STYLE_INSTRUCTIONS>\s*```/i);
        if (fencedMatch?.[1]) {
            return fencedMatch[1].trim();
        }

        const rawMatch = content.match(/<STYLE_INSTRUCTIONS>([\s\S]*?)<\/STYLE_INSTRUCTIONS>/i);
        return rawMatch?.[1]?.trim() || '';
    }

    extractPptTheme(content, template = null) {
        const styleText = this.extractPptStyleInstructions(content);
        const fallback = template?.preview || {};

        const pickHex = (regex, fallback) => {
            const match = styleText.match(regex);
            return match?.[1] || fallback;
        };

        const backgroundMatch = styleText.match(/배경색:[^\n]*(#[0-9A-Fa-f]{6})(?:[^\n]*(#[0-9A-Fa-f]{6}))?/i);

        return {
            surface: backgroundMatch?.[1] || fallback.surface || '#F3F0E8',
            surfaceInverse: backgroundMatch?.[2]
                || pickHex(/(?:차콜|charcoal)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.surfaceInverse || '#1C2228'),
            ink: pickHex(/(?:주요 텍스트|text)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.ink || '#1F2328'),
            primary: pickHex(/(?:깊은 붉은 포인트|구조 강조 블루|주요 강조 색상|카테고리 A|primary)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.primary || '#245C7A'),
            accent: pickHex(/(?:옅은 베이지 패널|증빙 강조 앰버|카테고리 C|accent)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.accent || '#C48A2A'),
            danger: pickHex(/(?:경고 레드|카테고리 D|warning)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.danger || '#A63D40'),
            muted: pickHex(/(?:보조 메타데이터 그레이|연결선|메타데이터|gray|grey)[^\n]*(#[0-9A-Fa-f]{6})/i, fallback.muted || '#6B7280'),
        };
    }

    normalizePptDisplayText(value = '') {
        return String(value || '')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\*\*(.*?)\*\*/g, '$1')
            .replace(/__(.*?)__/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/^[>"'“”‘’`]+/, '')
            .replace(/[>"'“”‘’`]+$/g, '')
            .replace(/^[-*•]\s*/, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    normalizePptFieldLabel(label = '') {
        return this.normalizePptDisplayText(label)
            .replace(/\([^)]*\)/g, '')
            .replace(/\s+/g, '')
            .toLowerCase();
    }

    classifyPptFieldRole(label = '') {
        const normalized = this.normalizePptFieldLabel(label);
        if (!normalized) return 'fact';

        const titleAliases = ['대제목', '제목', 'title', '히어로타이틀', '메인타이틀', '표지타이틀', '헤드라인', '핵심제목'];
        const subtitleAliases = ['부제목', 'subtitle', '보조문구', '서브카피', '리드', '한문장결론', '핵심문장', '한줄요약', '메시지', '요약문장', '설명'];
        const footnoteAliases = ['각주', '하단각주', '하단캡션', '자료', '자료기준', '기준문서', '출처', '참고', '참고자료', '주석'];
        const metaAliases = ['히어로카피', '본문카피', '주요문장', '강조문장'];

        if (titleAliases.includes(normalized)) return 'title';
        if (subtitleAliases.includes(normalized)) return 'subtitle';
        if (footnoteAliases.includes(normalized)) return 'footnote';
        if (metaAliases.includes(normalized)) return 'subtitle';
        return 'fact';
    }

    cleanPptFactLabel(label = '') {
        return this.normalizePptDisplayText(label)
            .replace(/\([^)]*\)/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }

    parsePptKeyContent(lines) {
        let heroTitle = '';
        let subtitle = '';
        const facts = [];
        const footnotes = [];
        const freeform = [];

        lines.forEach(line => {
            const cleaned = this.normalizePptDisplayText(line);
            if (!cleaned) return;

            const separatorIndex = cleaned.search(/[:：]/);
            if (separatorIndex > 0) {
                const label = cleaned.slice(0, separatorIndex).trim();
                const value = this.normalizePptDisplayText(cleaned.slice(separatorIndex + 1));
                const role = this.classifyPptFieldRole(label);

                if (!value) {
                    return;
                }

                if (role === 'title') {
                    heroTitle = heroTitle || value;
                } else if (role === 'subtitle') {
                    subtitle = subtitle || value;
                } else if (role === 'footnote') {
                    footnotes.push(value);
                } else {
                    facts.push({
                        label: this.cleanPptFactLabel(label),
                        value,
                    });
                }
                return;
            }

            freeform.push(cleaned);
        });

        return { heroTitle, subtitle, facts, footnotes, freeform };
    }

    extractPptMetrics(values = []) {
        const joined = values.filter(Boolean).join(' ');
        const matches = joined.match(/\b\d+(?:[.,]\d+)?(?:\s*(?:쪽|건|개|열|행|장|페이지|%))?/g) || [];
        return [...new Set(matches.map(value => value.trim()).filter(Boolean))].slice(0, 4);
    }

    parsePptSlideSegment(segment, fallbackNumber) {
        if (!segment) return null;

        const lines = segment.split(/\r?\n/);
        const headerLine = (lines.shift() || '').trim();
        const headerMatch = headerLine.match(/(?:Slide|슬라이드)\s*(\d+)\s*[:.]?\s*(.*)$/i);
        const number = Number(headerMatch?.[1]) || fallbackNumber;
        const headerTail = (headerMatch?.[2] || headerLine).trim();

        let title = headerTail;
        let currentSection = null;

        const inlineSectionMatch = headerTail.match(/^(.*?)(?:\s*\/\/\s*(.+))$/);
        if (inlineSectionMatch) {
            title = inlineSectionMatch[1].trim();
            currentSection = this.getPptSectionKey(inlineSectionMatch[2]);
        }

        const sections = {
            narrative: [],
            key: [],
            visual: [],
            layout: [],
        };

        lines.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed) return;

            const sectionMatch = trimmed.match(/^(?:#{1,6}\s*)?\/\/\s*(.+)$/);
            if (sectionMatch) {
                currentSection = this.getPptSectionKey(sectionMatch[1]);
                return;
            }

            const targetSection = currentSection || 'narrative';
            sections[targetSection].push(trimmed);
        });

        const keyContent = this.parsePptKeyContent(sections.key);
        const narrative = sections.narrative.map(item => this.normalizePptDisplayText(item)).filter(Boolean).join(' ').trim();
        const visuals = sections.visual.map(item => this.normalizePptDisplayText(item)).filter(Boolean);
        const layout = sections.layout.map(item => this.normalizePptDisplayText(item)).filter(Boolean);
        const normalizedTitle = this.normalizePptDisplayText(title);
        const displayTitle = keyContent.heroTitle || normalizedTitle || `슬라이드 ${number}`;
        const eyebrow = keyContent.heroTitle && normalizedTitle && normalizedTitle !== keyContent.heroTitle
            ? normalizedTitle
            : '';

        return {
            number,
            title: normalizedTitle || displayTitle,
            displayTitle,
            eyebrow,
            subtitle: keyContent.subtitle,
            narrative,
            facts: keyContent.facts,
            footnotes: keyContent.footnotes,
            freeform: keyContent.freeform,
            visuals,
            layout,
            metrics: this.extractPptMetrics([
                normalizedTitle,
                keyContent.heroTitle,
                keyContent.subtitle,
                ...keyContent.facts.map(item => `${item.label} ${item.value}`),
                ...keyContent.footnotes,
                ...keyContent.freeform,
            ]),
        };
    }

    parsePptOutline(content) {
        if (!content) return [];

        const body = content
            .replace(/```(?:xml)?\s*<STYLE_INSTRUCTIONS>[\s\S]*?<\/STYLE_INSTRUCTIONS>\s*```/ig, '')
            .replace(/<STYLE_INSTRUCTIONS>[\s\S]*?<\/STYLE_INSTRUCTIONS>/ig, '')
            .trim();

        if (!body) return [];

        const slideHeaderRegex = /^(?:\s*#{1,6}\s*)?(?:Slide|슬라이드)\s*(\d+)\s*[:.]?\s*(.*)$/gim;
        const matches = Array.from(body.matchAll(slideHeaderRegex));

        if (!matches.length) {
            return body.includes('//')
                ? [this.parsePptSlideSegment(`슬라이드 1. 슬라이드 개요\n${body}`, 1)].filter(Boolean)
                : [];
        }

        return matches.map((match, index) => {
            const start = match.index;
            const end = index + 1 < matches.length ? matches[index + 1].index : body.length;
            return this.parsePptSlideSegment(body.slice(start, end).trim(), index + 1);
        }).filter(Boolean);
    }

    getPptSlideTeaser(slide) {
        const visibleFacts = this.getPptVisibleFacts(slide);
        const firstFact = visibleFacts[0]
            ? [visibleFacts[0].label, visibleFacts[0].value].filter(Boolean).join(': ')
            : '';
        const subtitle = this.getPptVisibleSubtitle(slide);
        const visibleFreeform = this.getPptVisibleFreeform(slide);

        return this.truncateText(
            subtitle
            || firstFact
            || visibleFreeform[0]
            || slide.footnotes?.[0]
            || '',
            72
        );
    }

    isPptTimelineCue(value = '') {
        return /(?:19|20)\d{2}(?:[./-]\d{1,2}){0,2}(?:\s*[~-]\s*(?:19|20)\d{2}(?:[./-]\d{1,2}){0,2})?|타임라인|연표|timeline|chronology|변천|흐름|이후|부터|까지/i.test(String(value || ''));
    }

    extractPptTimelineEntries(slide) {
        const datePattern = /(?:19|20)\d{2}(?:[./-]\d{1,2}){0,2}(?:\s*[~-]\s*(?:19|20)\d{2}(?:[./-]\d{1,2}){0,2})?/;
        const entries = [];
        const seen = new Set();
        const visibleFacts = this.getPptVisibleFacts(slide);
        const visibleFreeform = this.getPptVisibleFreeform(slide);

        const pushEntry = (label = '', value = '') => {
            const combined = [label, value].filter(Boolean).join(' ').trim();
            if (!combined || !this.isPptTimelineCue(combined)) {
                return;
            }

            const markerMatch = combined.match(datePattern);
            const marker = (markerMatch?.[0] || label || value || '').trim();
            let heading = (label || value || slide.displayTitle || '').trim();
            let detail = value && label ? value.trim() : combined;

            if (!label && value && markerMatch?.[0]) {
                const stripped = value.replace(markerMatch[0], '').replace(/\s{2,}/g, ' ').trim();
                if (stripped) {
                    heading = stripped;
                }
            }

            const key = `${marker}|${heading}|${detail}`;
            if (!marker || seen.has(key)) {
                return;
            }

            seen.add(key);
            entries.push({ marker, heading, detail });
        };

        visibleFacts.forEach(item => pushEntry(item.label, item.value));
        visibleFreeform.forEach(item => pushEntry('', item));
        return entries.slice(0, 5);
    }

    getPptSlideCards(slide, limit = 6) {
        const cards = [];
        const visibleFacts = this.getPptVisibleFacts(slide);
        const visibleFreeform = this.getPptVisibleFreeform(slide);

        visibleFacts.forEach(item => {
            if (cards.length >= limit) {
                return;
            }

            const value = (item.value || item.label || '').trim();
            if (!value) {
                return;
            }

            cards.push({
                label: (item.label || '').trim(),
                value,
                plain: !item.label,
            });
        });

        visibleFreeform.forEach(item => {
            if (cards.length >= limit || !item) {
                return;
            }

            cards.push({
                label: '',
                value: item.trim(),
                plain: true,
            });
        });

        if (!cards.length) {
            [this.getPptVisibleSubtitle(slide)].filter(Boolean).slice(0, 1).forEach(value => {
                cards.push({
                    label: '',
                    value: value.trim(),
                    plain: true,
                });
            });
        }

        return cards.slice(0, limit);
    }

    getPptSlideVariant(slide, index, totalSlides) {
        if (index === 0) {
            return 'cover';
        }

        if (index === totalSlides - 1) {
            return 'end';
        }

        const joined = [
            slide.title,
            slide.displayTitle,
            slide.subtitle,
            slide.narrative,
            ...(slide.facts || []).map(item => `${item.label} ${item.value}`),
            ...(slide.footnotes || []),
            ...(slide.freeform || []),
            ...(slide.visuals || []),
            ...(slide.layout || []),
        ].join(' ');
        const normalizedLayout = (slide.layout || []).join(' ').toLowerCase();

        if (/(?:fact|key fact|big number|큰\s*수치|핵심\s*수치|숫자\s*중심)/i.test(normalizedLayout)) {
            return 'fact';
        }

        if (/(?:image-right|image right|오른쪽\s*시각|우측\s*비주얼|split hero)/i.test(normalizedLayout)) {
            return 'image-right';
        }

        if (/(?:two-cols|two columns|two column|좌우|2열|두\s*열|비교형)/i.test(normalizedLayout)) {
            return 'two-cols';
        }

        if (this.extractPptTimelineEntries(slide).length >= 2 || /(타임라인|연표|timeline|chronology|변천|흐름)/i.test(joined)) {
            return 'timeline';
        }

        if (((slide.facts?.length || 0) + (slide.freeform?.length || 0)) >= 4 || /(스냅샷|구조|패키지|표|문서|board|grid|비교)/i.test(joined)) {
            return 'board';
        }

        return 'section';
    }

    getPptDesignSeed(slide, index = 0, totalSlides = 1) {
        const source = [
            slide?.displayTitle,
            slide?.subtitle,
            slide?.narrative,
            ...(slide?.facts || []).map(item => `${item.label || ''} ${item.value || ''}`),
            ...(slide?.visuals || []),
            ...(slide?.layout || []),
            index,
            totalSlides,
        ].join('|');

        let hash = 0;
        for (let i = 0; i < source.length; i += 1) {
            hash = ((hash << 5) - hash) + source.charCodeAt(i);
            hash |= 0;
        }
        return Math.abs(hash);
    }

    getPptVisualFamily(slide, index, totalSlides, variant = '') {
        const joined = [
            slide?.title,
            slide?.displayTitle,
            slide?.subtitle,
            slide?.narrative,
            ...(slide?.facts || []).map(item => `${item.label || ''} ${item.value || ''}`),
            ...(slide?.visuals || []),
            ...(slide?.layout || []),
        ].join(' ').toLowerCase();

        if (/(육군|국군|참모|군수|병참|전장|작전|지휘|권한|군사|국방|army|military|command|logistics)/i.test(joined)) {
            return 'command';
        }
        if (/(문서|증빙|근거|청구|계약|감사|보고서|정산|자료|출처|dossier|evidence|audit|claim|document)/i.test(joined)) {
            return 'dossier';
        }
        if (/(데이터|수치|통계|비율|%|차트|그래프|표|분석|data|chart|scientific|metric)/i.test(joined)) {
            return 'data';
        }
        if (/(swiss|typographic|grid|pentagram|모더니스트|타이포그래피)/i.test(joined)) {
            return 'swiss';
        }
        if (/(quiet|minimal|여백|미니멀|절제|정숙)/i.test(joined)) {
            return 'quiet';
        }

        const families = variant === 'cover' || variant === 'end'
            ? ['editorial', 'swiss', 'command', 'quiet']
            : ['editorial', 'dossier', 'data', 'swiss', 'quiet'];
        return families[this.getPptDesignSeed(slide, index, totalSlides) % families.length];
    }

    getPptCompositionVariant(slide, index, totalSlides, variant = '', family = '') {
        const seed = this.getPptDesignSeed(slide, index, totalSlides);
        const layoutText = (slide?.layout || []).join(' ').toLowerCase();

        if (variant === 'cover' || variant === 'end') {
            return seed % 2 === 0 ? 'poster' : 'manifesto';
        }
        if (variant === 'timeline') {
            return 'timeline';
        }
        if (variant === 'fact') {
            return 'fact';
        }
        if (variant === 'image-right' || variant === 'two-cols') {
            return 'split';
        }
        if (/(gallery|wall|작품|콜라주|showcase)/i.test(layoutText)) {
            return 'gallery';
        }
        if (/(ledger|table|matrix|표|행렬|목록)/i.test(layoutText) || family === 'dossier') {
            return seed % 2 === 0 ? 'ledger' : 'split';
        }

        const variants = ['split', 'ledger', 'gallery', 'manifesto'];
        return variants[seed % variants.length];
    }

    renderPptMasterChipRow(items = [], className = '') {
        const chips = items.filter(Boolean).slice(0, 4);
        if (!chips.length) {
            return '';
        }

        return `
            <div class="ppt-master-chip-row ${className}">
                ${chips.map(item => `<span class="ppt-master-chip">${this.escapeHtml(item)}</span>`).join('')}
            </div>
        `;
    }

    renderPptMasterFootnote(footnotes = [], className = '') {
        const values = footnotes.filter(Boolean).slice(0, 2);
        if (!values.length) {
            return '';
        }

        return `
            <div class="ppt-master-footnote ${className}">
                ${values.map(item => `<p>${this.escapeHtml(item)}</p>`).join('')}
            </div>
        `;
    }

    renderPptMasterCards(cards = [], className = '') {
        const items = cards.slice(0, 6);
        if (!items.length) {
            return '';
        }

        return `
            <div class="ppt-master-card-grid ${className}">
                ${items.map(card => `
                    <article class="ppt-master-card ${card.plain ? 'is-plain' : ''}">
                        ${card.label ? `<span class="ppt-master-card-label">${this.escapeHtml(card.label)}</span>` : ''}
                        <strong class="ppt-master-card-value">${this.escapeHtml(card.value)}</strong>
                    </article>
                `).join('')}
            </div>
        `;
    }

    renderPptMasterDocPanel(lines = [], title = '') {
        const rows = lines.filter(Boolean).slice(0, 4);
        if (!rows.length) {
            return '';
        }

        return `
            <div class="ppt-master-doc">
                <div class="ppt-master-doc-head">
                    <span>${this.escapeHtml(title || '문서 레이어')}</span>
                    <div class="ppt-master-doc-dots" aria-hidden="true"><span></span><span></span><span></span></div>
                </div>
                <div class="ppt-master-doc-body">
                    ${rows.map((row, index) => `
                        <div class="ppt-master-doc-row ${index === 0 ? 'is-strong' : ''}">
                            <p>${this.escapeHtml(row)}</p>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    renderPptMasterTimeline(entries = []) {
        const items = entries.slice(0, 5);
        if (!items.length) {
            return '';
        }

        return `
            <div class="ppt-master-timeline">
                ${items.map(item => `
                    <article class="ppt-master-timeline-item">
                        <span class="ppt-master-timeline-marker">${this.escapeHtml(item.marker)}</span>
                        <strong class="ppt-master-timeline-heading">${this.escapeHtml(item.heading)}</strong>
                        <p>${this.escapeHtml(item.detail)}</p>
                    </article>
                `).join('')}
            </div>
        `;
    }

    getPptStageBaseSize() {
        return {
            width: 1600,
            height: 900,
        };
    }

    syncSinglePptStageScale(frame) {
        if (!frame) {
            return;
        }

        const canvas = frame.querySelector('.ppt-stage-canvas');
        if (!canvas) {
            return;
        }

        const { width: baseWidth } = this.getPptStageBaseSize();
        const rect = frame.getBoundingClientRect();
        const width = rect.width || frame.clientWidth || 0;
        if (!width || !baseWidth) {
            return;
        }

        frame.style.setProperty('--ppt-stage-scale', `${width / baseWidth}`);
    }

    syncPptStageScales(root = document) {
        const scope = root?.querySelectorAll ? root : document;
        scope.querySelectorAll('.ppt-stage-frame').forEach((frame) => {
            this.syncSinglePptStageScale(frame);
        });
    }

    observePptStageScales(root = document) {
        const scope = root?.querySelectorAll ? root : document;
        const frames = Array.from(scope.querySelectorAll('.ppt-stage-frame'))
            .filter(frame => frame.querySelector('.ppt-stage-canvas'));

        if (!frames.length) {
            return;
        }

        if ('ResizeObserver' in window) {
            if (!this.pptStageScaleObserver) {
                this.pptStageScaleObserver = new ResizeObserver((entries) => {
                    entries.forEach((entry) => this.syncSinglePptStageScale(entry.target));
                });
            }

            frames.forEach((frame) => {
                if (frame.dataset.pptScaleObserved !== 'true') {
                    this.pptStageScaleObserver.observe(frame);
                    frame.dataset.pptScaleObserved = 'true';
                }
                this.syncSinglePptStageScale(frame);
            });
            return;
        }

        this.syncPptStageScales(scope);
    }

    renderPptPendingStage(slide, index, totalSlides) {
        const variant = this.getPptSlideVariant(slide, index, totalSlides);
        const isPoster = variant === 'cover' || variant === 'end';
        const metrics = (slide.metrics || []).slice(0, 3);

        return `
            <div class="ppt-stage-frame ppt-stage-frame--rendering ${isPoster ? 'is-poster' : ''}">
                <div class="ppt-stage-canvas">
                    <div class="ppt-render-slide is-${variant}">
                        <div class="ppt-render-grid" aria-hidden="true"></div>
                        <div class="ppt-render-glow" aria-hidden="true"></div>
                        <div class="ppt-render-topbar">
                            <span class="ppt-render-kicker">Slide ${slide.number}</span>
                            <span class="ppt-render-state">최종 이미지 렌더링 중</span>
                        </div>
                        <div class="ppt-render-body">
                            <div class="ppt-render-copy">
                                <h3 class="ppt-render-title">${this.escapeHtml(slide.displayTitle || `슬라이드 ${slide.number}`)}</h3>
                                <p class="ppt-render-caption">전략 브리핑 장면을 생성하고 있습니다</p>
                                ${metrics.length ? `
                                    <div class="ppt-render-chip-row">
                                        ${metrics.map(item => `<span class="ppt-render-chip">${this.escapeHtml(item)}</span>`).join('')}
                                    </div>
                                ` : ''}
                            </div>
                            <div class="ppt-render-panels is-${variant}" aria-hidden="true">
                                <span class="ppt-render-panel is-hero"></span>
                                <span class="ppt-render-panel is-side"></span>
                                <span class="ppt-render-panel is-footer"></span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    renderPptOutlineStage(slide, index, totalSlides, isPending = false) {
        const variant = this.getPptSlideVariant(slide, index, totalSlides);
        const metrics = slide.metrics?.slice(0, 4) || [];
        const cards = this.getPptSlideCards(slide, variant === 'cover' || variant === 'end' ? 3 : 4);
        const isPoster = variant === 'cover' || variant === 'end';
        const family = this.getPptVisualFamily(slide, index, totalSlides, variant);
        const composition = this.getPptCompositionVariant(slide, index, totalSlides, variant, family);
        const timelineEntries = this.extractPptTimelineEntries(slide);
        const subtitle = this.getPptVisibleSubtitle(slide);
        const bodyCopy = this.getPptPrimaryBodyCopy(slide);
        const footnotes = slide.footnotes?.filter(Boolean).slice(0, 2) || [];
        const summary = subtitle || bodyCopy || cards[0]?.value || '';
        const eyebrow = slide.eyebrow || '';
        const slideNumberLabel = String(slide.number || index + 1).padStart(2, '0');
        const deckTotalLabel = String(totalSlides || 1).padStart(2, '0');
        const uniquePoints = [...new Set([
            ...cards.map(card => card.value),
            bodyCopy,
        ].filter(Boolean))]
            .filter(point => !footnotes.includes(point))
            .slice(0, isPoster ? 3 : 5);
        const metricValue = metric => {
            if (typeof metric === 'string') return metric;
            return metric?.value || metric?.label || '';
        };
        const metricLabel = metric => {
            if (!metric || typeof metric === 'string') return '';
            return metric.label && metric.value ? metric.label : '';
        };
        const metricsHTML = metrics.length ? `
            <div class="ppt-publication-metrics">
                ${metrics.map(metric => `
                    <span>
                        <b>${this.escapeHtml(metricValue(metric))}</b>
                        ${metricLabel(metric) ? `<small>${this.escapeHtml(metricLabel(metric))}</small>` : ''}
                    </span>
                `).join('')}
            </div>
        ` : '';
        const evidenceHTML = (points = uniquePoints, className = '') => points.length ? `
            <div class="ppt-publication-evidence ${className}">
                ${points.map((point, pointIndex) => `
                    <article class="ppt-publication-note">
                        <span class="ppt-publication-note-index">${String(pointIndex + 1).padStart(2, '0')}</span>
                        <p>${this.escapeHtml(point)}</p>
                    </article>
                `).join('')}
            </div>
        ` : '';
        const titleHTML = `
            <section class="ppt-publication-copy">
                <h3>${this.escapeHtml(slide.displayTitle || `슬라이드 ${slide.number}`)}</h3>
                ${summary ? `<p class="ppt-publication-lead">${this.escapeHtml(summary)}</p>` : ''}
            </section>
        `;
        const indexHTML = `
            <aside class="ppt-publication-index">
                <strong>${this.escapeHtml(slideNumberLabel)}</strong>
                ${metricsHTML}
            </aside>
        `;
        const timelineHTML = timelineEntries.length ? timelineEntries : uniquePoints.map((point, pointIndex) => ({
            marker: String(pointIndex + 1).padStart(2, '0'),
            heading: point,
            detail: point,
        }));
        const timelineBlockHTML = timelineHTML.length ? `
            <div class="ppt-publication-timeline">
                ${timelineHTML.slice(0, 5).map(item => `
                    <article>
                        <span>${this.escapeHtml(item.marker || '')}</span>
                        <p>${this.escapeHtml(item.heading || item.detail || '')}</p>
                    </article>
                `).join('')}
            </div>
        ` : evidenceHTML(uniquePoints.slice(0, 4));
        const footnoteHTML = footnotes.length ? `
            <footer class="ppt-publication-footer">
                ${footnotes.map(note => `<span>${this.escapeHtml(note)}</span>`).join('')}
            </footer>
        ` : '';
        const primaryFact = metricValue(metrics[0]) || uniquePoints[0] || summary || slide.displayTitle || slideNumberLabel;

        let bodyHTML = '';
        switch (composition) {
        case 'poster':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--poster">
                    <section class="ppt-publication-poster-copy">
                        <span class="ppt-publication-super">${this.escapeHtml(slideNumberLabel)}</span>
                        <h3>${this.escapeHtml(slide.displayTitle || `슬라이드 ${slide.number}`)}</h3>
                        ${summary ? `<p>${this.escapeHtml(summary)}</p>` : ''}
                    </section>
                    <aside class="ppt-publication-poster-rail">
                        ${evidenceHTML(uniquePoints.slice(0, 3), 'is-rail')}
                        ${metricsHTML}
                    </aside>
                </main>
            `;
            break;
        case 'manifesto':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--manifesto">
                    <section class="ppt-publication-manifesto-copy">
                        <span>${this.escapeHtml(slideNumberLabel)} / ${this.escapeHtml(deckTotalLabel)}</span>
                        <h3>${this.escapeHtml(slide.displayTitle || `슬라이드 ${slide.number}`)}</h3>
                        ${summary ? `<p>${this.escapeHtml(summary)}</p>` : ''}
                    </section>
                    ${evidenceHTML(uniquePoints.slice(0, 4), 'is-manifesto')}
                </main>
            `;
            break;
        case 'timeline':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--timeline">
                    ${titleHTML}
                    ${timelineBlockHTML}
                </main>
            `;
            break;
        case 'fact':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--fact">
                    <aside class="ppt-publication-fact-number">${this.escapeHtml(primaryFact)}</aside>
                    ${titleHTML}
                    ${evidenceHTML(uniquePoints.slice(1, 4), 'is-fact')}
                </main>
            `;
            break;
        case 'ledger':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--ledger">
                    ${titleHTML}
                    ${evidenceHTML(uniquePoints.slice(0, 5), 'is-ledger')}
                </main>
            `;
            break;
        case 'gallery':
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--gallery">
                    ${titleHTML}
                    ${evidenceHTML(uniquePoints.slice(0, 5), 'is-gallery')}
                </main>
            `;
            break;
        case 'split':
        default:
            bodyHTML = `
                <main class="ppt-publication-body ppt-publication-body--split">
                    ${indexHTML}
                    ${titleHTML}
                    ${evidenceHTML(uniquePoints)}
                </main>
            `;
            break;
        }

        return `
            <div class="ppt-stage-frame ppt-stage-frame--outline ${isPoster ? 'is-poster' : ''}">
                <div class="ppt-stage-canvas">
                    <section class="ppt-publication-slide is-${variant} is-family-${family} is-composition-${composition}">
                        <header class="ppt-publication-header">
                            <span>SLIDE ${this.escapeHtml(slideNumberLabel)} / ${this.escapeHtml(deckTotalLabel)}</span>
                            ${eyebrow ? `<span>${this.escapeHtml(eyebrow)}</span>` : ''}
                            ${isPending ? `<span class="ppt-publication-state">생성 중</span>` : ''}
                        </header>
                        <div class="ppt-publication-rule"></div>
                        ${bodyHTML}
                        ${footnoteHTML}
                    </section>
                </div>
            </div>
        `;
    }

    extractPptHtmlDocument(content = '') {
        const raw = String(content || '').trim();
        if (!raw) {
            return '';
        }

        const fencedMatch = raw.match(/```(?:html)?\s*([\s\S]*?<html[\s\S]*?<\/html>)\s*```/i);
        if (fencedMatch?.[1]) {
            return fencedMatch[1].trim();
        }

        const htmlMatch = raw.match(/<!doctype html>[\s\S]*?<\/html>|<html[\s\S]*?<\/html>/i);
        return htmlMatch?.[0]?.trim() || '';
    }

    countPptHtmlSlides(content = '') {
        const html = this.extractPptHtmlDocument(content) || String(content || '');
        const matches = html.match(/<section\b[^>]*class\s*=\s*["'][^"']*\bslide\b[^"']*["'][^>]*>/gi) || [];
        return matches.length;
    }

    isPptHtmlDeck(note) {
        if (note?.type !== 'ppt') {
            return false;
        }
        if (String(note?.metadata?.ppt_render_mode || '').trim().toLowerCase() === 'html') {
            return true;
        }
        return Boolean(this.extractPptHtmlDocument(note?.content || ''));
    }

    buildPptHtmlDocumentFromSnippets(slideSnippets = [], total = 0) {
        const snippets = slideSnippets.map((item, index) => this.sanitizePptHtmlSnippet(item, index + 1)).map(item => String(item || '').trim()).filter(Boolean);
        if (!snippets.length) {
            return '';
        }

        return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{--deck-bg:#f5f3ee;--paper:#f6f1e7;--ink:#18130f;}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--deck-bg);color:var(--ink);font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.deck{display:grid;gap:28px;padding:28px;place-items:center;background:#f5f3ee}
.slide{position:relative;width:1600px;height:900px;max-width:100%;aspect-ratio:16/9;overflow:hidden;background:var(--paper);border-radius:14px}
${this.getPptHtmlQualityGuardCss()}
</style>
</head>
<body>
<main class="deck" data-total-slides="${this.escapeHtmlAttribute(total || snippets.length)}">
${snippets.join('\n')}
</main>
</body>
</html>`;
    }

    getPptHtmlContent(note) {
        const content = String(note?.content || '');
        if (this.extractPptHtmlDocument(content)) {
            return content;
        }

        const snippets = this.normalizePptSlides(note?.metadata?.html_slides);
        return this.buildPptHtmlDocumentFromSnippets(snippets, Number(note?.metadata?.slide_count) || snippets.length);
    }

    getPptHtmlSlideSnippets(note) {
        const metadataSnippets = this.normalizePptSlides(note?.metadata?.html_slides).filter(Boolean);
        if (metadataSnippets.length > 0) {
            return metadataSnippets;
        }

        const html = this.extractPptHtmlDocument(note?.content || '');
        if (!html) {
            return [];
        }

        const snippets = [];
        const globalStyles = (html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
        const pattern = /(?:<style\b[^>]*>[\s\S]*?<\/style>\s*)*<section\b[^>]*class\s*=\s*["'][^"']*\bslide\b[^"']*["'][^>]*>[\s\S]*?<\/section>/gi;
        let match;
        while ((match = pattern.exec(html)) !== null) {
            const snippet = String(match[0] || '').trim();
            if (/<section\b/i.test(snippet)) {
                snippets.push(/<style\b/i.test(snippet) ? snippet : `${globalStyles}\n${snippet}`.trim());
            }
        }
        return snippets;
    }

    normalizePptHtmlHeadingBreaks(html = '') {
        return String(html || '').replace(/<h([1-3])\b([^>]*)>([\s\S]*?)<\/h[1-3]>/gi, (match, level, attrs, body) => {
            let normalizedBody = String(body || '');
            while (true) {
                const updated = normalizedBody.replace(/([가-힣])\s*<br\s*\/?>\s*([가-힣])/gi, '$1$2');
                if (updated === normalizedBody) break;
                normalizedBody = updated;
            }
            normalizedBody = normalizedBody.replace(/<br\s*\/?>/gi, ' ');
            return `<h${level}${attrs}>${normalizedBody}</h${level}>`;
        });
    }

    repairPptHtmlStyleAttributeQuotes(html = '') {
        return String(html || '').replace(/style="([^"]*?font-family\s*:\s*)"([^";<>]+)"([^"]*?)"/gi, (match, before, family, after) => {
            const safeFamily = String(family || '').replace(/'/g, "\\'");
            return `style="${before}'${safeFamily}'${after}"`;
        });
    }

    sanitizePptHtmlSnippet(snippet = '', slideNumber = 0) {
        const slideLabel = slideNumber > 0 ? String(slideNumber).padStart(2, '0') : '';
        let sanitized = this.repairPptHtmlStyleAttributeQuotes(snippet)
            .replace(/<script\b[\s\S]*?<\/script>/gi, '')
            .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
            .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
            .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
            .replace(/%!\w\([^)]+\)/g, match => (/^%![dv]/i.test(match) ? slideLabel : ''))
            .replace(/BADINDEX/g, '')
            .replace(/\s*!important/gi, '');
        sanitized = this.capPptHtmlFontSizes(sanitized);
        return this.normalizePptHtmlHeadingBreaks(sanitized);
    }

    capPptHtmlFontSizes(html = '') {
        const maxPx = 132;
        const maxVw = 8.5;
        const capNumber = (max) => (match, prefix, rawSize, suffix) => {
            const size = Number(rawSize);
            if (!Number.isFinite(size) || size <= max) {
                return match;
            }
            return `${prefix}${max}${suffix}`;
        };

        return String(html || '')
            .replace(/(font-size\s*:\s*)([0-9]+(?:\.[0-9]+)?)(px\b)/gi, capNumber(maxPx))
            .replace(/(font-size\s*:\s*)([0-9]+(?:\.[0-9]+)?)(vw\b)/gi, capNumber(maxVw))
            .replace(/(font-size\s*:\s*clamp\([^;]*?,[^;]*?,\s*)([0-9]+(?:\.[0-9]+)?)(px\s*\))/gi, capNumber(maxPx))
            .replace(/(font\s*:\s*[^;{}]*?)([0-9]+(?:\.[0-9]+)?)(px(?:\s*\/|\b))/gi, capNumber(maxPx));
    }

    getPptHtmlQualityGuardCss() {
        return `
.slide{isolation:isolate;contain:layout paint;container-type:size;overflow:hidden!important;}
.slide :where(*){box-sizing:border-box;min-width:0;min-height:0;max-width:100%;}
.slide :is(h1,h2,h3,p,li,blockquote,figcaption,dt,dd,th,td,span,strong,small,em,b){overflow-wrap:break-word;word-break:keep-all;text-wrap:balance;letter-spacing:0!important;word-spacing:normal!important;white-space:normal;}
.slide :is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type){max-width:min(1200px,calc(100cqw - 144px));line-height:1.02!important;overflow-wrap:break-word;word-break:keep-all;letter-spacing:0!important;word-spacing:normal!important;}
.slide:not(.cover):not(.end) :is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type){max-height:none;overflow:visible;}
.slide.cover :is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type),.slide.end :is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type){max-width:min(1360px,calc(100cqw - 144px));max-height:none;line-height:1!important;overflow:visible;}
.slide :is(h3,.section-title,.card-title){line-height:1.15!important;}
.slide:not(.cover):not(.end) :is(h3,.section-title,.card-title){max-height:none;overflow:visible;}
.slide :is(p,li,blockquote,figcaption,dt,dd,th,td,.lead,.subtitle,.body,.copy,.description,.summary,.caption){line-height:1.45!important;text-align:left!important;word-spacing:normal!important;}
.slide:not(.cover):not(.end) :is(p,li,blockquote,figcaption,dt,dd,th,td,.lead,.subtitle,.body,.copy,.description,.summary,.caption){max-height:none;overflow:visible;}
.slide :is(small,.meta,.kicker,.eyebrow,.label,.badge,footer){line-height:1.35!important;word-spacing:normal!important;}
.slide :is([class*="card"],[class*="panel"],[class*="box"],[class*="note"],[class*="dossier"],[class*="timeline"],[class*="matrix"]){overflow:visible;}
.slide :is(svg,img){max-width:100%;height:auto;}
.slide :is([aria-hidden="true"]){pointer-events:none;}`;
    }

    isPptHtmlSnippetLayoutRisky(html = '') {
        const source = String(html || '');
        return /(?:top|left|right|bottom|margin-top|margin-left)\s*:\s*-\d/i.test(source)
            || /transform\s*:\s*[^;{}]*translate[XY]?\([^)]*-\d/i.test(source);
    }

    extractPptHtmlReadableTexts(html = '', slideNumber = 1) {
        const fallbackTitle = `슬라이드 ${String(slideNumber).padStart(2, '0')}`;
        const normalize = (value = '') => String(value || '')
            .replace(/\s+/g, ' ')
            .replace(/[·•]\s*/g, ' · ')
            .trim();
        const isUseful = (value = '') => /[A-Za-z가-힣0-9]/.test(value) && normalize(value).length >= 2;
        const uniquePush = (list, value) => {
            const text = normalize(value);
            if (!isUseful(text)) return;
            if (!list.some(item => item === text || item.includes(text) || text.includes(item))) {
                list.push(text);
            }
        };

        let doc = null;
        try {
            doc = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html');
        } catch (error) {
            doc = null;
        }
        if (!doc) {
            const text = normalize(String(html || '').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
            return { title: text || fallbackTitle, points: [] };
        }

        doc.querySelectorAll('style,script,svg,[aria-hidden="true"]').forEach(node => node.remove());
        const titleCandidates = [];
        doc.querySelectorAll('h1,h2,h3,[class*="title"],[class*="headline"],[class*="heading"]').forEach(node => {
            uniquePush(titleCandidates, node.textContent);
        });

        const points = [];
        doc.querySelectorAll('p,li,blockquote,dt,dd,th,td,strong,[class*="lead"],[class*="copy"],[class*="body"],[class*="summary"],[class*="caption"]').forEach(node => {
            uniquePush(points, node.textContent);
        });

        if (!points.length) {
            const wholeText = normalize(doc.body?.textContent || '');
            wholeText
                .split(/(?<=[.!?。！？])\s+|[\r\n]+/)
                .map(normalize)
                .forEach(value => uniquePush(points, value));
        }

        const title = titleCandidates[0] || points.shift() || fallbackTitle;
        const cleanPoints = points
            .filter(point => point !== title && !title.includes(point))
            .slice(0, 5);

        return { title, points: cleanPoints };
    }

    buildReadablePptHtmlSlideSnippet(html = '', slideNumber = 1) {
        const { title, points } = this.extractPptHtmlReadableTexts(html, slideNumber);
        const slideClass = `slide-${String(slideNumber).padStart(2, '0')}-readable`;
        const variant = slideNumber % 4 === 0
            ? 'is-ledger'
            : (slideNumber % 4 === 1 ? 'is-poster' : (slideNumber % 4 === 2 ? 'is-map' : 'is-dossier'));
        const lead = points[0] || '자료에서 확인되는 핵심 판단을 한 장면으로 요약합니다.';
        const evidence = (points.length > 1 ? points.slice(1) : points)
            .filter(point => point && point !== lead)
            .slice(0, 3);
        if (!evidence.length) {
            evidence.push('원문 자료의 근거를 중심으로 판단 구조를 재배치했습니다.');
        }
        const labels = ['자료', '구조', '판단'];
        const evidenceCards = evidence
            .slice(0, 3)
            .map((point, index) => `
                <article class="evidence-card" data-role="evidence-card">
                    <span>${labels[index % labels.length]}</span>
                    <p>${this.escapeHtml(point)}</p>
                </article>
            `).join('');

        return `
<style data-notex-readable-fallback>
.${slideClass}{width:1600px;height:900px;overflow:hidden;position:relative;background:#f6f1e7;color:#18130f;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:64px 72px 52px;display:grid;grid-template-rows:54px 1fr 34px;gap:30px}
.${slideClass}::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(169,4,11,.07) 1px,transparent 1px),linear-gradient(0deg,rgba(24,19,15,.05) 1px,transparent 1px);background-size:44px 44px;pointer-events:none}
.${slideClass} .accent-rail{position:absolute;left:72px;right:72px;top:52px;height:5px;background:#a9040b}
.${slideClass} .deck-frame{position:relative;z-index:1;display:flex;align-items:flex-end;justify-content:space-between;border-bottom:1px solid rgba(24,19,15,.16);padding-bottom:14px;color:#766d60;font-size:18px;font-weight:800;letter-spacing:.02em}
.${slideClass} .page{font-size:28px;color:#a9040b;font-weight:900}
.${slideClass} .composition{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,900px) 1fr;gap:58px;align-items:stretch}
.${slideClass}.is-map .composition,.${slideClass}.is-ledger .composition{grid-template-columns:510px minmax(0,1fr)}
.${slideClass}.is-map .copy,.${slideClass}.is-ledger .copy{order:2}
.${slideClass}.is-map .visual,.${slideClass}.is-ledger .visual{order:1}
.${slideClass} .copy{display:grid;align-content:center;gap:30px;min-width:0}
.${slideClass} h1{margin:0;max-width:900px;font-size:88px;line-height:.98;font-weight:900;letter-spacing:0;word-break:keep-all;overflow-wrap:break-word}
.${slideClass}.is-poster h1{font-size:108px;max-width:1000px}
.${slideClass} .lead{margin:0;max-width:860px;color:#3e352b;font-size:31px;line-height:1.45;font-weight:700;word-break:keep-all;overflow-wrap:break-word}
.${slideClass} .evidence-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:4px}
.${slideClass} .evidence-card{min-height:132px;border-top:4px solid #a9040b;background:rgba(238,229,212,.72);padding:20px 20px 22px;display:grid;align-content:start;gap:12px}
.${slideClass} .evidence-card span{color:#a9040b;font-size:17px;font-weight:900}
.${slideClass} .evidence-card p{margin:0;color:#18130f;font-size:24px;line-height:1.38;font-weight:700;word-break:keep-all;overflow-wrap:break-word}
.${slideClass} .visual{position:relative;min-height:610px;border:1px solid rgba(169,4,11,.24);background:linear-gradient(145deg,rgba(255,255,255,.34),rgba(238,229,212,.72));overflow:hidden}
.${slideClass} .visual::before{content:"";position:absolute;inset:64px;border:3px solid rgba(169,4,11,.5)}
.${slideClass} .visual::after{content:"";position:absolute;left:88px;right:88px;top:50%;height:3px;background:#a9040b;box-shadow:0 -120px 0 rgba(169,4,11,.18),0 120px 0 rgba(169,4,11,.18)}
.${slideClass} .visual-mark{position:absolute;left:92px;top:96px;color:#a9040b;font-size:126px;font-weight:900;line-height:.86}
.${slideClass} .visual-caption{position:absolute;left:92px;right:92px;bottom:86px;color:#5e5448;font-size:24px;line-height:1.45;font-weight:800;word-break:keep-all}
.${slideClass}.is-ledger .visual{background:#18130f;color:#f6f1e7}
.${slideClass}.is-ledger .visual::before{border-color:rgba(246,241,231,.35)}
.${slideClass}.is-ledger .visual::after{background:#f6f1e7;box-shadow:0 -120px 0 rgba(246,241,231,.18),0 120px 0 rgba(246,241,231,.18)}
.${slideClass} footer{position:relative;z-index:1;display:flex;justify-content:space-between;border-top:1px solid rgba(24,19,15,.18);padding-top:12px;color:#867c6e;font-size:17px;font-weight:700}
</style>
<section class="slide ${slideClass} ${variant}">
    <div class="accent-rail" aria-hidden="true"></div>
    <header class="deck-frame" data-role="deck-frame">
        <span>전략 브리핑</span>
        <span class="page">${String(slideNumber).padStart(2, '0')}</span>
    </header>
    <main class="composition" data-role="slide-composition">
        <section class="copy" data-role="hero-type">
            <h1>${this.escapeHtml(title)}</h1>
            <p class="lead">${this.escapeHtml(lead)}</p>
            <div class="evidence-strip" data-role="evidence-rail">${evidenceCards}</div>
        </section>
        <aside class="visual" data-role="command-map" aria-hidden="true">
            <div class="visual-mark">${String(slideNumber).padStart(2, '0')}</div>
            <div class="visual-caption">자료의 판단 축을 한 화면에서 읽히도록 재구성한 브리핑 장면</div>
        </aside>
    </main>
    <footer>
        <span>자료 기반 브리핑</span>
        <span>HTML 슬라이드</span>
    </footer>
</section>`;
    }

    buildPptHtmlSlideDocument(snippet = '', slideNumber = 1) {
        const cleaned = this.sanitizePptHtmlSnippet(snippet, slideNumber);
        if (this.isPptHtmlSnippetLayoutRisky(cleaned)) {
            return this.buildPptHtmlSlideDocument(this.buildReadablePptHtmlSlideSnippet(cleaned, slideNumber), slideNumber);
        }

        const styleBlocks = (cleaned.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
        const section = cleaned.match(/<section\b[^>]*class\s*=\s*["'][^"']*\bslide\b[^"']*["'][^>]*>[\s\S]*?<\/section>/i)?.[0] || '';
        if (!section) {
            return '';
        }

        return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1600, height=900, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src 'self' data:;">
${styleBlocks}
<style id="notex-single-slide-frame">
*{box-sizing:border-box}
html,body{width:1600px!important;height:900px!important;margin:0!important;overflow:hidden!important;background:#f5f3ee;color:#111827;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.deck{width:1600px!important;height:900px!important;margin:0!important;padding:0!important;overflow:hidden!important;background:#f5f3ee}
.slide{width:1600px!important;height:900px!important;min-width:1600px!important;max-width:1600px!important;min-height:900px!important;max-height:900px!important;aspect-ratio:16/9!important;margin:0!important;border:0!important;border-radius:0!important;box-shadow:none!important;position:relative!important;overflow:hidden!important}
</style>
<style id="notex-html-slide-quality-guard">
${this.getPptHtmlQualityGuardCss()}
</style>
<title>Slide ${slideNumber}</title>
</head>
<body>
<main class="deck">
${section}
</main>
</body>
</html>`;
    }

    preparePptHtmlForIframe(content = '') {
        let html = this.extractPptHtmlDocument(content);
        if (!html) {
            return '';
        }

        html = html
            .replace(/<script\b[\s\S]*?<\/script>/gi, '')
            .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
            .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
            .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
            .replace(/%!\w\([^)]+\)/g, '')
            .replace(/BADINDEX/g, '')
            .replace(/\s*!important/gi, '');
        html = this.normalizePptHtmlHeadingBreaks(this.capPptHtmlFontSizes(html));

        const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src 'self' data:;">`;
        if (!/Content-Security-Policy/i.test(html)) {
            if (/<head[^>]*>/i.test(html)) {
                html = html.replace(/<head[^>]*>/i, match => `${match}\n${csp}`);
            } else {
                html = html.replace(/<html[^>]*>/i, match => `${match}\n<head>${csp}</head>`);
            }
        }

        const previewStyle = `<style id="notex-html-deck-preview-fix">
html,body{min-height:100%;background:#f5f3ee!important;}
body{overflow:auto!important;}
.deck{width:100%!important;max-width:100%!important;display:grid!important;gap:28px!important;padding:28px!important;place-items:center!important;background:#f5f3ee!important;}
.slide{width:1600px!important;height:900px!important;max-width:100%!important;aspect-ratio:16/9!important;min-height:auto!important;}
.slide-loading{display:grid!important;place-items:center!important;}
${this.getPptHtmlQualityGuardCss()}
@media (max-width:720px){.deck{gap:18px!important;padding:16px!important;}.slide{border-radius:10px!important;}}
</style>`;
        if (!/notex-html-deck-preview-fix/i.test(html)) {
            if (/<\/head>/i.test(html)) {
                html = html.replace(/<\/head>/i, `${previewStyle}\n</head>`);
            } else if (/<head[^>]*>/i.test(html)) {
                html = html.replace(/<head[^>]*>/i, match => `${match}\n${previewStyle}`);
            } else {
                html = html.replace(/<html[^>]*>/i, match => `${match}\n<head>${previewStyle}</head>`);
            }
        }

        return html;
    }

    escapeHtmlAttribute(text) {
        return String(text ?? '')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    renderPptHtmlDeck(note) {
        const htmlContent = this.getPptHtmlContent(note);
        const html = this.preparePptHtmlForIframe(htmlContent);
        const slideSnippets = this.getPptHtmlSlideSnippets(note);
        const metrics = this.getPptRenderMetrics(note);
        const pendingRender = this.isPptRenderPending(note);
        const slideCount = Number(note?.metadata?.slide_count) || slideSnippets.length || this.countPptHtmlSlides(htmlContent);
        const totalSlides = Math.max(metrics.totalSlides, slideCount);
        const renderedSlides = slideSnippets.length;
        const generatedSlides = Math.max(renderedSlides, Math.max(0, Math.min(metrics.generatedSlides, totalSlides || metrics.generatedSlides)));
        const progress = Math.max(0, Math.min(100, metrics.progress));
        const status = this.getPptRenderStatus(note) || 'completed';
        const liveMessage = metrics.message || (pendingRender
            ? '완성된 슬라이드가 생성되는 즉시 이 화면에 추가됩니다.'
            : 'HTML 슬라이드 렌더링 완료');

        if (!html && slideSnippets.length === 0) {
            return '';
        }

        const slotCount = Math.max(totalSlides || 0, slideSnippets.length, pendingRender ? 1 : 0);
        const slideCards = Array.from({ length: slotCount }, (_, index) => {
            const hasSlide = Boolean(slideSnippets[index]);
            const slideNo = String(index + 1).padStart(2, '0');
            const canRegenerate = hasSlide && !this.currentPublicToken;
            return `
                <article class="ppt-html-slide-card ${hasSlide ? 'is-ready' : 'is-pending'}">
                    <div class="ppt-html-slide-card-meta">
                        <div class="ppt-html-slide-card-label">
                            <span>Slide ${slideNo}</span>
                            <strong>${hasSlide ? '렌더링 준비 완료' : '생성 대기'}</strong>
                        </div>
                        ${canRegenerate ? `
                            <button
                                type="button"
                                class="ppt-html-slide-regenerate"
                                data-slide-index="${index}"
                                title="현재 보이는 슬라이드를 캡처해 VLM 피드백으로 다시 생성">
                                캡처 재생성
                            </button>
                        ` : ''}
                    </div>
                    <div
                        class="ppt-html-slide-frame-host"
                        id="ppt-html-slide-frame-${index}"
                        data-slide-index="${index}">
                        ${hasSlide ? `
                            <div class="ppt-html-slide-frame-fallback">
                                <span class="ppt-html-spinner" aria-hidden="true"></span>
                                <span>슬라이드 ${slideNo} 렌더링 중</span>
                            </div>
                        ` : `
                            <div class="ppt-html-slide-placeholder">
                                <span class="ppt-html-spinner" aria-hidden="true"></span>
                                <strong>슬라이드 ${slideNo} 생성 중</strong>
                                <p>LLM이 이 장의 HTML/CSS를 작성하면 자동으로 추가됩니다.</p>
                            </div>
                        `}
                    </div>
                </article>
            `;
        }).join('');

        return `
            <section class="ppt-deck-shell ppt-deck-shell--html" id="pptDeck" data-ppt-template="html-first">
                <div class="ppt-deck-header">
                    <div class="ppt-deck-heading">
                        <span class="ppt-deck-kicker">HTML 슬라이드 덱</span>
                        <h3 class="ppt-deck-title">${this.escapeHtml(note.title || '슬라이드')}</h3>
                    </div>
                    <div class="ppt-deck-meta">
                        <span class="ppt-deck-badge">HTML-first</span>
                        ${totalSlides ? `<span class="ppt-deck-badge">${totalSlides}장</span>` : ''}
                        <span class="ppt-deck-badge">${this.escapeHtml(status)}</span>
                    </div>
                </div>
                <div class="ppt-html-deck-wrap ppt-html-deck-wrap--stack ${pendingRender ? 'is-loading' : ''}">
                    ${pendingRender ? `
                        <div class="ppt-html-live-pill" aria-live="polite">
                            <span class="ppt-html-spinner" aria-hidden="true"></span>
                            <span class="ppt-html-live-copy">
                                <strong>${this.escapeHtml(generatedSlides ? `${generatedSlides}/${totalSlides || generatedSlides}장 표시 중` : '슬라이드 생성 중')}</strong>
                                <span>${this.escapeHtml(liveMessage)}</span>
                            </span>
                            <span class="ppt-html-live-percent">${progress}%</span>
                        </div>
                    ` : ''}
                    <div class="ppt-html-slide-stack">
                        ${slideCards}
                    </div>
                </div>
            </section>
        `;
    }

    waitForIframeReady(frame) {
        if (!frame) {
            return Promise.reject(new Error('슬라이드 프레임을 찾지 못했습니다'));
        }

        try {
            if (frame.contentDocument?.readyState === 'complete') {
                return Promise.resolve();
            }
        } catch (error) {
            return Promise.reject(error);
        }

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                frame.removeEventListener('load', onLoad);
                reject(new Error('슬라이드 프레임 로딩 시간이 초과되었습니다'));
            }, 8000);
            const onLoad = () => {
                clearTimeout(timeout);
                resolve();
            };
            frame.addEventListener('load', onLoad, { once: true });
        });
    }

    async capturePptHtmlSlideDataURL(slideIndex = 0) {
        const host = document.getElementById(`ppt-html-slide-frame-${slideIndex}`);
        const frame = host?.querySelector?.('.ppt-html-slide-frame');
        if (!host || !frame) {
            throw new Error('캡처할 슬라이드 화면을 찾지 못했습니다');
        }

        await this.waitForIframeReady(frame);
        const doc = frame.contentDocument;
        if (!doc) {
            throw new Error('슬라이드 프레임에 접근하지 못했습니다');
        }
        if (doc.fonts?.ready) {
            await doc.fonts.ready.catch(() => {});
        }
        await this.waitForNextPaint();

        const slide = doc.querySelector('.slide');
        if (!slide) {
            throw new Error('슬라이드 DOM을 찾지 못했습니다');
        }

        try {
            return await this.capturePptHtmlSlideWithForeignObject(doc, slide);
        } catch (error) {
            console.warn('foreignObject 슬라이드 캡처 실패, html2canvas fallback 사용:', error);
            const canvas = await this.captureElementCanvas(slide, {
                width: 1600,
                height: 900,
            });
            return canvas.toDataURL('image/png');
        }
    }

    async capturePptHtmlSlideWithForeignObject(frameDocument, slideElement) {
        const width = 1600;
        const height = 900;
        const wrapper = document.createElement('div');
        wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
        wrapper.style.cssText = `
            width:${width}px;
            height:${height}px;
            margin:0;
            overflow:hidden;
            background:#f5f3ee;
        `;

        frameDocument.querySelectorAll('style').forEach(styleNode => {
            wrapper.appendChild(document.importNode(styleNode, true));
        });
        wrapper.appendChild(document.importNode(slideElement, true));

        const serialized = new XMLSerializer().serializeToString(wrapper);
        const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <foreignObject width="${width}" height="${height}" x="0" y="0">${serialized}</foreignObject>
</svg>`;
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        try {
            const image = await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error('슬라이드 SVG 캡처 이미지를 로드하지 못했습니다'));
                img.src = url;
            });
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                throw new Error('캡처 canvas를 만들지 못했습니다');
            }
            ctx.drawImage(image, 0, 0, width, height);
            return canvas.toDataURL('image/png');
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    async regeneratePptHtmlSlideFromCapture(note, slideIndex = 0, button = null) {
        if (!this.currentNotebook || !note?.id) {
            this.showError('재생성할 노트가 없습니다');
            return;
        }
        const snippets = this.getPptHtmlSlideSnippets(note);
        const currentSnippet = snippets[slideIndex] || '';
        if (!currentSnippet) {
            this.showError('재생성할 슬라이드 HTML을 찾지 못했습니다');
            return;
        }

        const originalText = button?.textContent;
        if (button) {
            button.disabled = true;
            button.textContent = '캡처 중';
        }

        let screenshotDataURL = '';
        try {
            screenshotDataURL = await this.capturePptHtmlSlideDataURL(slideIndex);
        } catch (error) {
            console.warn('슬라이드 캡처 실패, HTML 기반 재생성으로 진행:', error);
            this.showWarn('캡처에 실패해 HTML 구조 기반으로 재생성합니다');
        }

        if (button) {
            button.textContent = '재생성 중';
        }

        try {
            const updated = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${note.id}/ppt-html/slides/regenerate`, {
                method: 'POST',
                timeout: 600000,
                body: JSON.stringify({
                    slide_index: slideIndex,
                    slide_html: currentSnippet,
                    screenshot_data_url: screenshotDataURL,
                }),
            });
            const normalized = this.upsertNoteState(updated);
            await this.viewNote(normalized);
            this.setStatus(`슬라이드 ${String(slideIndex + 1).padStart(2, '0')}를 재생성했습니다`);
            this.showToast('슬라이드를 재생성했습니다', 'success');
        } catch (error) {
            this.showError(`슬라이드 재생성 실패: ${error.message}`);
        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = originalText || '캡처 재생성';
            }
        }
    }

    buildPptHtmlShadowMarkup(content = '') {
        const html = this.preparePptHtmlForIframe(content);
        if (!html) {
            return '';
        }

        const styleBlocks = (html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
        const mainMatch = html.match(/<main\b[^>]*class\s*=\s*["'][^"']*\bdeck\b[^"']*["'][^>]*>[\s\S]*?<\/main>/i);
        const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
        const deckMarkup = mainMatch?.[0] || bodyMatch?.[1] || html;

        return `
            <style>
                :host{display:block;width:100%;height:100%;overflow:auto;background:#f5f3ee;color:#111827;}
                *{box-sizing:border-box;}
            </style>
            ${styleBlocks}
            ${deckMarkup}
        `;
    }

    getPptHtmlFrameBaseSize() {
        return { width: 1600, height: 900 };
    }

    syncPptHtmlFrameScale(host) {
        if (!host) {
            return;
        }

        const frame = host.querySelector('.ppt-html-slide-frame');
        if (!frame) {
            return;
        }

        const { width, height } = this.getPptHtmlFrameBaseSize();
        const hostWidth = Math.max(1, host.clientWidth || host.getBoundingClientRect().width || width);
        const scale = Math.max(0.1, hostWidth / width);
        host.style.setProperty('--ppt-html-frame-scale', String(scale));
        host.style.minHeight = `${Math.round(height * scale)}px`;
        frame.style.width = `${width}px`;
        frame.style.height = `${height}px`;
        frame.style.transform = `scale(${scale})`;
    }

    getPptHtmlFrameLayoutIssues(frame) {
        const doc = frame?.contentDocument;
        const win = frame?.contentWindow;
        const slide = doc?.querySelector?.('.slide');
        if (!doc || !win || !slide) {
            return ['슬라이드 DOM을 확인할 수 없습니다'];
        }
        if (doc.querySelector('[data-notex-readable-fallback]')) {
            return [];
        }

        const slideRect = slide.getBoundingClientRect();
        const issues = [];
        const textSelector = 'h1,h2,h3,h4,p,li,blockquote,figcaption,dt,dd,th,td,span,strong,small,em,b,[data-notex-text],.notex-pptx-text';
        const nodes = Array.from(slide.querySelectorAll(textSelector)).filter(node => {
            if (node.closest('style,script,svg,[aria-hidden="true"],.notex-pptx-notes')) return false;
            const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
            if (text.length < 2 || !/[A-Za-z가-힣0-9]/.test(text)) return false;
            const style = win.getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) return false;
            const rect = node.getBoundingClientRect();
            return rect.width > 4 && rect.height > 4;
        });

        const rectItems = [];
        for (const node of nodes) {
            const rect = node.getBoundingClientRect();
            const style = win.getComputedStyle(node);
            const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
            const tag = String(node.tagName || '').toLowerCase();
            const isTitle = /h[1-2]/.test(tag) || /title|headline|heading|hero/i.test(String(node.className || ''));
            const clientHeight = Math.round(node.clientHeight || rect.height || 0);
            const clientWidth = Math.round(node.clientWidth || rect.width || 0);
            const scrollHeight = Math.round(node.scrollHeight || clientHeight);
            const scrollWidth = Math.round(node.scrollWidth || clientWidth);
            const fontSize = Number.parseFloat(style.fontSize) || 0;

            if (rect.left < slideRect.left - 4 || rect.top < slideRect.top - 4 || rect.right > slideRect.right + 4 || rect.bottom > slideRect.bottom + 4) {
                issues.push(`텍스트가 슬라이드 밖으로 벗어남: ${text.slice(0, 36)}`);
            }
            if (clientHeight > 0 && scrollHeight > clientHeight + 5) {
                issues.push(`텍스트 세로 잘림: ${text.slice(0, 36)}`);
            }
            if (clientWidth > 0 && scrollWidth > clientWidth + 5) {
                issues.push(`텍스트 가로 잘림: ${text.slice(0, 36)}`);
            }
            if (isTitle && rect.width < 520 && fontSize >= 74 && text.length >= 8) {
                issues.push(`좁은 영역에 과대 제목 배치: ${text.slice(0, 36)}`);
            }
            if (isTitle && rect.bottom > slideRect.bottom - 72) {
                issues.push(`제목이 하단 안전영역 침범: ${text.slice(0, 36)}`);
            }

            rectItems.push({ node, rect, text, area: rect.width * rect.height });
            if (issues.length >= 3) break;
        }

        if (issues.length < 3) {
            for (let i = 0; i < rectItems.length; i += 1) {
                for (let j = i + 1; j < rectItems.length; j += 1) {
                    const a = rectItems[i];
                    const b = rectItems[j];
                    if (a.node.contains(b.node) || b.node.contains(a.node)) continue;
                    const left = Math.max(a.rect.left, b.rect.left);
                    const right = Math.min(a.rect.right, b.rect.right);
                    const top = Math.max(a.rect.top, b.rect.top);
                    const bottom = Math.min(a.rect.bottom, b.rect.bottom);
                    const width = right - left;
                    const height = bottom - top;
                    if (width <= 8 || height <= 8) continue;
                    const overlapArea = width * height;
                    const smaller = Math.max(1, Math.min(a.area, b.area));
                    if (overlapArea / smaller > 0.28) {
                        issues.push(`텍스트 겹침: ${a.text.slice(0, 18)} / ${b.text.slice(0, 18)}`);
                        break;
                    }
                }
                if (issues.length >= 3) break;
            }
        }

        return issues;
    }

    repairPptHtmlFrameIfBroken(host, frame, originalSnippet = '', slideNumber = 1) {
        if (!host || !frame || String(originalSnippet || '').includes('data-notex-readable-fallback')) {
            return false;
        }
        let issues = [];
        try {
            issues = this.getPptHtmlFrameLayoutIssues(frame);
        } catch (error) {
            console.warn('ppt html layout inspection failed:', error);
            return false;
        }
        if (!issues.length) {
            return false;
        }

        const fallbackSnippet = this.buildReadablePptHtmlSlideSnippet(originalSnippet, slideNumber);
        const fallbackHtml = this.buildPptHtmlSlideDocument(fallbackSnippet, slideNumber);
        host.classList.add('is-repaired');
        host.dataset.layoutIssue = issues.slice(0, 2).join(' / ');
        frame.addEventListener('load', () => {
            host.classList.add('is-loaded');
            this.syncPptHtmlFrameScale(host);
        }, { once: true });
        frame.srcdoc = fallbackHtml;
        console.warn(`PPT slide ${slideNumber} layout repaired with fallback:`, issues);
        return true;
    }

    observePptHtmlFrameScales(wrap) {
        if (this.pptHtmlFrameResizeObserver) {
            this.pptHtmlFrameResizeObserver.disconnect();
            this.pptHtmlFrameResizeObserver = null;
        }
        if (this.pptHtmlFrameResizeHandler) {
            window.removeEventListener('resize', this.pptHtmlFrameResizeHandler);
            this.pptHtmlFrameResizeHandler = null;
        }

        const hosts = Array.from(wrap?.querySelectorAll('.ppt-html-slide-frame-host') || []);
        if (!hosts.length) {
            return;
        }

        const syncAll = () => {
            hosts.forEach(host => this.syncPptHtmlFrameScale(host));
        };

        if (typeof ResizeObserver !== 'undefined') {
            this.pptHtmlFrameResizeObserver = new ResizeObserver(entries => {
                entries.forEach(entry => this.syncPptHtmlFrameScale(entry.target));
            });
            hosts.forEach(host => this.pptHtmlFrameResizeObserver.observe(host));
        }

        this.pptHtmlFrameResizeHandler = syncAll;
        window.addEventListener('resize', syncAll, { passive: true });
        requestAnimationFrame(syncAll);
    }

    hydratePptHtmlDeck(note) {
        if (!this.isPptHtmlDeck(note)) {
            return;
        }

        const wrap = document.querySelector('.ppt-html-deck-wrap');
        if (!wrap) {
            return;
        }

        const slideSnippets = this.getPptHtmlSlideSnippets(note);
        const hosts = Array.from(wrap.querySelectorAll('.ppt-html-slide-frame-host'));
        hosts.forEach((host, fallbackIndex) => {
            const parsedIndex = Number(host.dataset.slideIndex);
            const index = Number.isFinite(parsedIndex) ? parsedIndex : fallbackIndex;
            const snippet = slideSnippets[index];
            if (!snippet) {
                return;
            }

            const html = this.buildPptHtmlSlideDocument(snippet, index + 1);
            if (!html) {
                return;
            }

            host.innerHTML = '';
            const frame = document.createElement('iframe');
            frame.className = 'ppt-html-slide-frame';
            frame.setAttribute('title', `${note?.title || 'HTML 슬라이드'} ${index + 1}`);
            frame.setAttribute('sandbox', 'allow-same-origin');
            frame.setAttribute('loading', index === 0 ? 'eager' : 'lazy');
            frame.setAttribute('width', '1600');
            frame.setAttribute('height', '900');
            frame.srcdoc = html;
            frame.addEventListener('load', () => {
                if (this.repairPptHtmlFrameIfBroken(host, frame, snippet, index + 1)) {
                    return;
                }
                host.classList.add('is-loaded');
                this.syncPptHtmlFrameScale(host);
            }, { once: true });
            host.appendChild(frame);
            this.syncPptHtmlFrameScale(host);
        });

        wrap.querySelectorAll('.ppt-html-slide-regenerate').forEach(button => {
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                const slideIndex = Number(button.dataset.slideIndex);
                void this.regeneratePptHtmlSlideFromCapture(note, Number.isFinite(slideIndex) ? slideIndex : 0, button);
            });
        });

        this.observePptHtmlFrameScales(wrap);
        wrap.dataset.renderedSlides = String(slideSnippets.length);
    }

    renderPptDeck(note) {
        const renderMetrics = this.getPptRenderMetrics(note);
        const slideURLs = renderMetrics.slideSlots.map(src => {
            const rewritten = this.rewriteImageUrlsForPublic(src);
            debugLog('viewNote - slide original:', src, 'rewritten:', rewritten);
            return rewritten;
        });

        if (this.isPptHtmlDeck(note)) {
            return this.renderPptHtmlDeck(note);
        }

        const outlineSlides = this.parsePptOutline(note.content);
        const totalSlides = Math.max(renderMetrics.totalSlides, slideURLs.length, outlineSlides.length);
        const readySlideCount = this.countReadyPptSlides(slideURLs);
        const contentIssue = readySlideCount > 0 ? '' : this.getPptContentIssue(note);

        if (!totalSlides && !contentIssue) {
            return '';
        }

        const template = this.getPptTemplateOption(note?.metadata?.style, note?.content);
        const theme = this.extractPptTheme(note.content, template);
        const slides = Array.from({ length: totalSlides }, (_, index) => {
            const outline = outlineSlides[index] || {};
            return {
                number: outline.number || index + 1,
                title: outline.title || `슬라이드 ${index + 1}`,
                displayTitle: outline.displayTitle || outline.title || `슬라이드 ${index + 1}`,
                subtitle: outline.subtitle || '',
                narrative: outline.narrative || '',
                facts: outline.facts || [],
                freeform: outline.freeform || [],
                visuals: outline.visuals || [],
                layout: outline.layout || [],
                metrics: outline.metrics || [],
                imageSrc: slideURLs[index] || '',
            };
        });

        const renderStatus = this.getPptRenderStatus(note);
        const masterDeckMode = this.isPptMasterDeck(note);
        const pendingRender = renderStatus === 'pending' || renderStatus === 'running';
        const renderMode = (renderStatus === 'pending' || renderStatus === 'running')
            ? '실시간 렌더링'
            : (readySlideCount > 0
                ? (readySlideCount === totalSlides ? '이미지 덱' : '혼합 덱')
                : (masterDeckMode ? '마스터 덱' : '문서형 프리뷰'));
        const imageCoverageBadge = pendingRender || readySlideCount > 0
            ? `${readySlideCount}/${slides.length}장 이미지`
            : '';

        const cssVars = [
            `--ppt-surface:${theme.surface}`,
            `--ppt-surface-strong:${theme.surfaceInverse}`,
            `--ppt-ink:${theme.ink}`,
            `--ppt-primary:${theme.primary}`,
            `--ppt-accent:${theme.accent}`,
            `--ppt-danger:${theme.danger}`,
            `--ppt-muted:${theme.muted}`,
        ].join(';');

        if (contentIssue) {
            return `
                <section class="ppt-deck-shell" id="pptDeck" data-ppt-template="${this.escapeHtml(template?.id || 'basic-light')}" style="${cssVars}">
                    <div class="ppt-deck-header">
                        <div class="ppt-deck-heading">
                            <span class="ppt-deck-kicker">슬라이드 덱</span>
                            <h3 class="ppt-deck-title">${this.escapeHtml(note.title)}</h3>
                        </div>
                        <div class="ppt-deck-meta">
                            ${template ? `<span class="ppt-deck-badge">${this.escapeHtml(template.name)}</span>` : ''}
                            ${totalSlides ? `<span class="ppt-deck-badge">${totalSlides}장</span>` : ''}
                            <span class="ppt-deck-badge">생성 실패</span>
                        </div>
                    </div>
                    <div class="ppt-stage-list">
                        <article class="ppt-stage-card">
                            <div class="ppt-status-banner is-warn">
                                <div class="ppt-status-head">
                                    <div>
                                        <strong>불완전한 PPT 결과를 숨겼습니다</strong>
                                        <p>${this.escapeHtml(contentIssue)}</p>
                                    </div>
                                    <div class="ppt-status-pills">
                                        ${totalSlides ? `<span class="ppt-status-pill">슬라이드 ${totalSlides}장</span>` : ''}
                                        <span class="ppt-status-pill">다시 생성 필요</span>
                                    </div>
                                </div>
                            </div>
                        </article>
                    </div>
                </section>
            `;
        }

        return `
            <section class="ppt-deck-shell" id="pptDeck" data-ppt-template="${this.escapeHtml(template?.id || 'basic-light')}" style="${cssVars}">
                <div class="ppt-deck-header">
                    <div class="ppt-deck-heading">
                        <span class="ppt-deck-kicker">슬라이드 덱</span>
                        <h3 class="ppt-deck-title">${this.escapeHtml(note.title)}</h3>
                    </div>
                    <div class="ppt-deck-meta">
                        ${template ? `<span class="ppt-deck-badge">${this.escapeHtml(template.name)}</span>` : ''}
                        <span class="ppt-deck-badge">${slides.length}장</span>
                        ${imageCoverageBadge ? `<span class="ppt-deck-badge">${this.escapeHtml(imageCoverageBadge)}</span>` : ''}
                        <span class="ppt-deck-badge">${renderMode}</span>
                    </div>
                </div>
                <div class="ppt-deck-layout">
                    <nav class="ppt-slide-nav" aria-label="슬라이드 탐색">
                        ${slides.map((slide, index) => {
                            const teaser = this.getPptSlideTeaser(slide);
                            const navDetail = slide.imageSrc
                                ? (teaser || `${slide.number} / ${slides.length}`)
                                : (pendingRender
                                    ? '최종 슬라이드 이미지 생성 중'
                                    : (masterDeckMode ? '' : (teaser || `${slide.number} / ${slides.length}`)));
                            return `
                                <button class="ppt-nav-item ${index === 0 ? 'active' : ''}" data-slide-target="ppt-slide-${index}">
                                    <span class="ppt-nav-index">${String(slide.number).padStart(2, '0')}</span>
                                    <span class="ppt-nav-copy">
                                        <strong>${this.escapeHtml(slide.displayTitle)}</strong>
                                        ${navDetail ? `<span>${this.escapeHtml(navDetail)}</span>` : ''}
                                    </span>
                                    <span class="ppt-nav-state ${slide.imageSrc ? 'is-ready' : (this.isPptRenderPending(note) ? 'is-live' : 'is-outline')}">
                                        ${slide.imageSrc ? '이미지' : (this.isPptRenderPending(note) ? '생성 중' : (masterDeckMode ? '덱' : '프리뷰'))}
                                    </span>
                                </button>
                            `;
                        }).join('')}
                    </nav>
                    <div class="ppt-stage-list">
                        ${slides.map((slide, index) => {
                            const teaser = this.getPptSlideTeaser(slide);
                            const showStageMeta = slide.imageSrc || pendingRender || !masterDeckMode;
                            return `
                                <article class="ppt-stage-card" id="ppt-slide-${index}" data-slide-index="${index}">
                                    ${showStageMeta ? `
                                        <div class="ppt-stage-meta">
                                            <div class="ppt-stage-caption">
                                                <span class="ppt-stage-index">Slide ${slide.number}</span>
                                                <strong class="ppt-stage-title">${this.escapeHtml(slide.displayTitle)}</strong>
                                                ${(slide.imageSrc || !pendingRender) && teaser ? `<p class="ppt-stage-summary">${this.escapeHtml(teaser)}</p>` : ''}
                                            </div>
                                            <span class="ppt-stage-state ${slide.imageSrc ? 'is-ready' : (this.isPptRenderPending(note) ? 'is-live' : 'is-outline')}">
                                                ${slide.imageSrc ? '이미지 완료' : (this.isPptRenderPending(note) ? '실시간 생성 중' : (masterDeckMode ? '마스터 슬라이드' : '문서형 프리뷰'))}
                                            </span>
                                            ${slide.imageSrc ? `<a class="ppt-stage-open" href="${slide.imageSrc}" target="_blank" rel="noopener noreferrer">원본 보기</a>` : ''}
                                        </div>
                                    ` : ''}
                                    ${slide.imageSrc ? `
                                        <div class="ppt-stage-frame ppt-stage-frame--image">
                                            <img src="${slide.imageSrc}" alt="Slide ${slide.number}" onerror="console.error('슬라이드를 불러오지 못했습니다:', this.src)">
                                        </div>
                                    ` : (pendingRender
                                        ? this.renderPptPendingStage(slide, index, slides.length)
                                        : this.renderPptOutlineStage(slide, index, slides.length, false))}
                                </article>
                            `;
                        }).join('')}
                    </div>
                </div>
            </section>
        `;
    }

    initializePptDeck() {
        const deck = document.getElementById('pptDeck');
        if (!deck) return;

        this.observePptStageScales(deck);

        if (this.pptDeckObserver) {
            this.pptDeckObserver.disconnect();
            this.pptDeckObserver = null;
        }

        const navItems = Array.from(deck.querySelectorAll('.ppt-nav-item'));
        const slideCards = Array.from(deck.querySelectorAll('.ppt-stage-card'));
        const scrollRoot = document.querySelector('.note-view-content');

        if (!navItems.length || !slideCards.length) return;

        const setActive = (index) => {
            navItems.forEach((item, itemIndex) => {
                item.classList.toggle('active', itemIndex === index);
            });
        };

        navItems.forEach((item, index) => {
            item.addEventListener('click', () => {
                setActive(index);
                const targetId = item.dataset.slideTarget;
                const target = targetId ? document.getElementById(targetId) : null;
                target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });

        setActive(0);

        if ('IntersectionObserver' in window) {
            this.pptDeckObserver = new IntersectionObserver((entries) => {
                const visibleEntry = entries
                    .filter(entry => entry.isIntersecting)
                    .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];

                if (visibleEntry) {
                    setActive(Number(visibleEntry.target.dataset.slideIndex) || 0);
                }
            }, {
                root: scrollRoot,
                threshold: [0.35, 0.6, 0.85],
                rootMargin: '-10% 0px -30% 0px',
            });

            slideCards.forEach(card => this.pptDeckObserver.observe(card));
        }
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

    async handleTransform(type, element, options = {}) {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        if (options.forceRun) {
            return this.executeTransform(type, element, options);
        }

        // 인사이트 버튼: 새 창에서 열기 insight.rpcx.io
        if (type === 'insight') {
            window.open('https://insight.rpcx.io', '_blank');
            return;
        }

        if (type === 'custom') {
            const quickPrompt = document.getElementById('customPrompt').value.trim();
            if (!quickPrompt) {
                this.showError('맞춤 생성 가이드를 입력하세요');
                return;
            }

            return this.executeTransform(type, element, {
                ...options,
                prompt: quickPrompt,
                length: 'medium',
            });
        }

        this.openTransformSetup(type, element);
    }

    async executeTransform(type, element, options = {}) {
        const sources = await this.api(`/notebooks/${this.currentNotebook.id}/sources`);
        if (sources.length === 0) {
            this.showError('먼저 자료를 추가하세요');
            return;
        }

        const customPrompt = options.prompt ?? document.getElementById('customPrompt').value;
        const requestedLength = options.length || 'medium';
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
                length: requestedLength,
                format: 'markdown',
            };

            if (options.style) {
                requestBody.style = options.style;
            } else if (type === 'infograph' && this.selectedInfographStyle) {
                requestBody.style = this.selectedInfographStyle;
            }

            const note = await this.api(`/notebooks/${this.currentNotebook.id}/transform`, {
                method: 'POST',
                body: JSON.stringify(requestBody),
                timeout: this.getTransformRequestTimeout(type),
            });

            // 3. 애니메이션 중지 및 노트 목록 새로고침
            if (element) element.classList.remove('loading');
            await this.loadNotes();
            const createdNote = this.notes.find(item => item.id === note.id) || this.normalizeNote(note);

            await this.updateCurrentNotebookCounts();
            this.updateFooter();
            document.getElementById('customPrompt').value = '';

            // 인포그래픽 생성 실패 여부 확인
            if (type === 'hwp_document') {
                this.openGeneratedHwpDocument(createdNote);
                this.setStatus('한글 문서 초안을 편집기로 열었습니다');
            } else if (type === 'infograph' && note.metadata?.image_error) {
                this.showWarn(`인포그래픽 이미지 생성 실패: ${note.metadata.image_error}\n\n생성된 프롬프트는 노트에서 확인할 수 있습니다`);
            } else if (type === 'ppt' && this.isPptRenderPending(createdNote)) {
                this.setStatus('HTML 슬라이드를 한 장씩 생성 중');
            } else if (type === 'ppt' && this.isPptMasterDeck(createdNote)) {
                this.setStatus('슬라이드 마스터 덱 생성 완료');
            } else {
                this.setStatus(`${typeName} 생성 완료`);
            }

            if (type === 'ppt') {
                await this.viewNote(createdNote);
                if (this.isPptRenderPending(createdNote)) {
                    await this.pollNoteStatus(createdNote.id);
                }
            }

            // If type is insight, refresh sources list to show the injected insight report
            if (type === 'insight') {
                await this.loadSources();
            }
        } catch (error) {
            if (element) element.classList.remove('loading');
            placeholder.remove(); // 실패하면 플레이스홀더 제거
            this.showError(error.message);
        }
    }

    cleanHwpDocumentLine(value) {
        return String(value || '')
            .replace(/^\s{0,3}#{1,6}\s+/, '')
            .replace(/\*\*([^*\n]+)\*\*/g, '$1')
            .replace(/__([^_\n]+)__/g, '$1')
            .replace(/`([^`\n]+)`/g, '$1')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    parseHwpMarkdownTable(lines, startIndex) {
        const rows = [];
        let index = startIndex;
        while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index] || '')) {
            const cells = lines[index]
                .trim()
                .replace(/^\|/, '')
                .replace(/\|$/, '')
                .split('|')
                .map(cell => this.cleanHwpDocumentLine(cell));
            const isSeparator = cells.every(cell => /^:?-{2,}:?$/.test(cell) || cell === '');
            if (!isSeparator && cells.some(Boolean)) {
                rows.push(cells);
            }
            index += 1;
        }
        return { rows, nextIndex: index };
    }

    parseHwpOfficialDocument(content, titleFallback = '') {
        const source = String(content || '')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/```[\s\S]*?```/g, match => match.replace(/```[a-zA-Z0-9_-]*|```/g, ''));
        const lines = source.split('\n');
        const blocks = [];
        let title = '';
        let skippedFirstTitle = false;

        for (let i = 0; i < lines.length; i += 1) {
            const raw = lines[i] || '';
            const trimmed = raw.trim();
            if (!trimmed || /^-{3,}$/.test(trimmed)) {
                continue;
            }

            if (/^\s*\|.*\|\s*$/.test(trimmed)) {
                const parsed = this.parseHwpMarkdownTable(lines, i);
                if (parsed.rows.length) {
                    blocks.push({ type: 'table', rows: parsed.rows });
                }
                i = parsed.nextIndex - 1;
                continue;
            }

            let line = this.cleanHwpDocumentLine(trimmed)
                .replace(/^(\d{1,2}\.)\s*□\s*/, '$1 ')
                .replace(/^(\d{1,2}\.)\s*○\s*/, '$1 ');
            if (!line) continue;

            if (!title) {
                title = line;
                skippedFirstTitle = true;
                continue;
            }

            const headingMatch = line.match(/^(?:[0-9]{1,2}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)\.\s+\S+/);
            if (headingMatch) {
                blocks.push({ type: 'section', text: line });
                continue;
            }

            const splitBullets = line
                .split(/(?=(?:□|○|※)\s+)/g)
                .map(part => part.trim())
                .filter(Boolean);
            if (splitBullets.length > 1) {
                splitBullets.forEach(part => blocks.push({ type: 'bullet', text: part }));
                continue;
            }

            if (/^(?:□|○|※|[-ㆍ·*]|[가-힣]\.)\s*\S+/.test(line)) {
                blocks.push({ type: 'bullet', text: line.replace(/^[-ㆍ·*]\s*/, '○ ') });
                continue;
            }

            if (!skippedFirstTitle && !blocks.length && line.length <= 80) {
                title = line;
                skippedFirstTitle = true;
                continue;
            }

            blocks.push({ type: 'paragraph', text: line });
        }

        if (!title) {
            title = this.cleanHwpDocumentLine(titleFallback || '한글 문서');
        }

        return {
            title,
            blocks,
            meta: this.extractHwpDocumentMeta(blocks),
        };
    }

    extractHwpDocumentMeta(blocks = []) {
        const meta = [];
        const firstInfoTable = blocks.find(block => block.type === 'table' && (block.rows || []).some(row => row.length >= 2));
        if (firstInfoTable) {
            for (const row of firstInfoTable.rows || []) {
                if (row.length < 2) continue;
                const key = this.cleanHwpDocumentLine(row[0]);
                const value = this.cleanHwpDocumentLine(row.slice(1).join(' '));
                if (/^(작성일|작성자|작성부서|작성부대|보고일|일시|장소)$/.test(key) && value) {
                    meta.push(`${key}: ${value}`);
                }
            }
        }
        return meta.slice(0, 3);
    }

    renderHwpOfficialTable(rows = [], inline = false) {
        if (!rows.length) return '';
        const firstRow = rows[0] || [];
        const hasHeader = rows.length > 1 && firstRow.some(cell => /^(구분|내용|일시|시간|항목|담당|비고|문서번호|보존기간|공개구분)$/.test(cell));
        const bodyRows = hasHeader ? rows.slice(1) : rows;
        const cellStyle = inline
            ? 'border:0.5pt solid #8b96a8;padding:4pt 5pt;font-family:한컴돋움,Malgun Gothic,sans-serif;font-size:10pt;line-height:130%;vertical-align:middle;'
            : '';
        const headStyle = inline
            ? `${cellStyle}background:#eaf2ff;color:#003478;font-weight:bold;text-align:center;`
            : '';
        const tableStyle = inline
            ? 'width:100%;border-collapse:collapse;margin:5pt 0 8pt 0;table-layout:fixed;'
            : '';

        const head = hasHeader ? `
            <thead>
                <tr>${firstRow.map(cell => `<th${inline ? ` style="${headStyle}"` : ''}>${this.escapeHtml(cell)}</th>`).join('')}</tr>
            </thead>
        ` : '';
        const body = `
            <tbody>
                ${bodyRows.map((row, rowIndex) => `
                    <tr>
                        ${row.map(cell => {
                            const tag = !hasHeader && rowIndex === 0 ? 'th' : 'td';
                            const style = tag === 'th' ? headStyle : cellStyle;
                            return `<${tag}${inline ? ` style="${style}"` : ''}>${this.escapeHtml(cell)}</${tag}>`;
                        }).join('')}
                    </tr>
                `).join('')}
            </tbody>
        `;
        return `<table class="hwp-official-table"${inline ? ` style="${tableStyle}"` : ''}>${head}${body}</table>`;
    }

    renderHwpFormattedDocument(note) {
        const doc = this.parseHwpOfficialDocument(note?.content || '', note?.title || '한글 문서');
        const meta = doc.meta.length ? doc.meta : ['작성일: 확인 필요', '작성부서: 확인 필요'];
        const blocks = doc.blocks.map(block => {
            if (block.type === 'section') {
                return `<h2>${this.escapeHtml(block.text)}</h2>`;
            }
            if (block.type === 'bullet') {
                return `<p class="hwp-official-bullet">${this.escapeHtml(block.text)}</p>`;
            }
            if (block.type === 'table') {
                return this.renderHwpOfficialTable(block.rows);
            }
            return `<p>${this.escapeHtml(block.text)}</p>`;
        }).join('');

        return `
            <div class="hwp-official-note-shell">
                <article class="hwp-official-page">
                    <div class="hwp-official-title-band">
                        <h1>${this.escapeHtml(doc.title)}</h1>
                        <p>${meta.map(item => this.escapeHtml(item)).join(' · ')}</p>
                    </div>
                    <div class="hwp-official-body">
                        ${blocks}
                    </div>
                    <div class="hwp-official-page-number">- 1 -</div>
                </article>
            </div>
        `;
    }

    buildHwpEditorHtml(note) {
        const doc = this.parseHwpOfficialDocument(note?.content || '', note?.title || '한글 문서');
        const meta = doc.meta.length ? doc.meta : ['작성일: 확인 필요', '작성부서: 확인 필요', '작성자: 확인 필요'];
        const paragraphStyle = 'margin:0 0 4pt 0;font-family:휴먼명조,serif;font-size:14pt;line-height:160%;text-align:justify;';
        const bulletStyle = 'margin:0 0 3pt 12pt;text-indent:-12pt;font-family:휴먼명조,serif;font-size:14pt;line-height:160%;text-align:justify;';
        const sectionStyle = 'margin:13pt 0 6pt 0;font-family:HY견고딕,Malgun Gothic,sans-serif;font-size:16pt;font-weight:bold;line-height:140%;color:#000000;';
        const blocks = doc.blocks.map(block => {
            if (block.type === 'section') {
                return `<p style="${sectionStyle}">${this.escapeHtml(block.text)}</p>`;
            }
            if (block.type === 'bullet') {
                const isFootnote = block.text.startsWith('※');
                const style = isFootnote
                    ? 'margin:0 0 2pt 14pt;text-indent:-14pt;font-family:휴먼명조,serif;font-size:10pt;line-height:130%;color:#008033;'
                    : bulletStyle;
                return `<p style="${style}">${this.escapeHtml(block.text)}</p>`;
            }
            if (block.type === 'table') {
                return this.renderHwpOfficialTable(block.rows, true);
            }
            return `<p style="${paragraphStyle}">${this.escapeHtml(block.text)}</p>`;
        }).join('');

        return `
            <div style="font-family:휴먼명조,serif;color:#000000;">
                <table style="width:100%;border-collapse:collapse;margin:0 0 8pt 0;table-layout:fixed;">
                    <tr>
                        <td style="border-top:3pt solid #222a63;border-bottom:3pt solid #222a63;padding:7pt 4pt 5pt 4pt;text-align:center;font-family:HY견고딕,Malgun Gothic,sans-serif;font-size:20pt;font-weight:bold;line-height:125%;">
                            ${this.escapeHtml(doc.title)}
                        </td>
                    </tr>
                    <tr>
                        <td style="border-bottom:0.5pt solid #7b8190;padding:2pt 4pt 3pt 4pt;text-align:right;font-family:휴먼명조,serif;font-size:10pt;line-height:130%;color:#333333;">
                            ${meta.map(item => this.escapeHtml(item)).join('   ')}
                        </td>
                    </tr>
                </table>
                ${blocks}
                <p style="margin:12pt 0 0 0;text-align:center;font-family:휴먼명조,serif;font-size:10pt;line-height:130%;">- 1 -</p>
            </div>
        `;
    }

    buildHwpEditorPlainText(note) {
        const doc = this.parseHwpOfficialDocument(note?.content || '', note?.title || '한글 문서');
        const metaLine = doc.meta.length ? doc.meta.join('    ') : '작성부대: 확인 필요    작성일: 확인 필요';
        const headerRule = '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━';
        const lines = [headerRule, doc.title, metaLine, headerRule, ''];
        for (const block of doc.blocks) {
            if (block.type === 'table') {
                for (const row of block.rows || []) {
                    lines.push(row.join('\t'));
                }
                lines.push('');
            } else {
                lines.push(block.text);
            }
        }
        return lines.join('\n').trim();
    }

    openGeneratedHwpDocument(note) {
        this.openNoteInHwpEditor(note);
    }

    openNoteInHwpEditor(note) {
        if (!note) {
            this.showError('한글 편집기로 보낼 노트를 찾지 못했습니다');
            return;
        }
        if (!this.currentNotebook || this.currentPublicToken) {
            this.showError('현재 노트북에서만 한글 편집기로 보낼 수 있습니다');
            return;
        }

        const key = `notex_hwp_draft_${note.id}_${Date.now()}`;
        const titleBase = (note.title || 'AI 한글 문서').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'AI 한글 문서';
        const draft = {
            title: titleBase.endsWith('.hwp') ? titleBase : `${titleBase}.hwp`,
            content: this.buildHwpEditorPlainText(note),
            content_html: this.buildHwpEditorHtml(note),
            notebook_id: this.currentNotebook?.id || '',
            notebook_name: this.currentNotebook?.name || '',
            note_id: note.id,
        };
        localStorage.setItem(key, JSON.stringify(draft));

        const url = new URL(this.getLinkedHwpEditorURL(), window.location.origin);
        url.searchParams.set('draft_key', key);
        window.open(`${url.pathname}${url.search}`, '_blank');
        this.setStatus('노트 내용을 한글 문서 편집기로 보냈습니다');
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
                <span class="chat-welcome-kicker">대화 시작</span>
                <div class="chat-welcome-emblem" aria-hidden="true">
                    <img src="/static/army-notebook-badge.svg" alt="" class="chat-welcome-emblem-mark">
                </div>
                <h3>자료에 대해 질문하세요</h3>
                <p>업로드한 자료를 기준으로 요약, 비교, 질문 추출을 바로 시작할 수 있습니다.</p>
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
            const renderedOverviewSummary = renderMarkdownSafe(overview.summary);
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
                <div class="overview-content">${renderedOverviewSummary}</div>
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

        if (this.chatRequestInFlight) {
            return;
        }

        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        const input = document.getElementById('chatInput');
        const sendButton = document.getElementById('btnSend');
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
        this.chatRequestInFlight = true;
        if (sendButton) sendButton.disabled = true;

        const loadingSteps = ['자료 추출 중', '내용 정리 중', '답변 생성 중'];
        let loadingStepIndex = 0;
        const loadingMessage = this.addChatLoadingMessage(loadingSteps[loadingStepIndex]);
        const loadingInterval = window.setInterval(() => {
            loadingStepIndex = (loadingStepIndex + 1) % loadingSteps.length;
            this.updateChatLoadingMessage(loadingMessage, loadingSteps[loadingStepIndex]);
        }, 1800);

        try {
            const response = await this.api(`/notebooks/${this.currentNotebook.id}/chat`, {
                method: 'POST',
                body: JSON.stringify({
                    message: message,
                    session_id: this.currentChatSession || undefined,
                }),
            });

            this.removeChatLoadingMessage(loadingMessage);
            this.addMessage('assistant', response.message, response.sources, response.metadata);
            this.currentChatSession = response.session_id;
            this.setStatus('준비 완료');
        } catch (error) {
            this.removeChatLoadingMessage(loadingMessage);
            this.addMessage('assistant', `오류: ${error.message}`);
            this.setStatus('오류');
        } finally {
            window.clearInterval(loadingInterval);
            this.chatRequestInFlight = false;
            if (sendButton) sendButton.disabled = false;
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
            messageText.innerHTML = renderMarkdownSafe(content);
        } else {
            messageText.textContent = content;
        }

        // Display conversation summary if available
        if (metadata && metadata.conversation_summary && metadata.conversation_summary.trim()) {
            const renderedConversationSummary = renderMarkdownSafe(metadata.conversation_summary);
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
                <div class="summary-content">${renderedConversationSummary}</div>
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

    addChatLoadingMessage(label = '답변 생성 중') {
        const container = document.getElementById('chatMessages');
        const template = document.getElementById('messageTemplate');
        if (!container || !template) return null;

        const welcome = container.querySelector('.chat-welcome');
        if (welcome) welcome.remove();

        const clone = template.content.cloneNode(true);
        const message = clone.querySelector('.chat-message');
        message.dataset.role = 'assistant';
        message.classList.add('is-loading');

        const avatar = message.querySelector('.message-avatar');
        avatar.innerHTML = this.getRoleAvatar('assistant');

        const messageRole = message.querySelector('.message-role');
        if (messageRole) {
            messageRole.textContent = 'ARMYNOTEBOOK AI';
        }

        const messageText = message.querySelector('.message-text');
        messageText.innerHTML = `
            <span class="loading-book-icon" aria-hidden="true"></span>
            <span class="typing-status">${this.escapeHtml(label)}</span>
        `;

        const sourcesContainer = message.querySelector('.message-sources');
        if (sourcesContainer) {
            sourcesContainer.classList.add('hidden');
        }

        container.appendChild(clone);
        container.scrollTop = container.scrollHeight;
        return message;
    }

    updateChatLoadingMessage(message, label) {
        if (!message || !message.isConnected) return;
        const status = message.querySelector('.typing-status');
        if (status) {
            status.textContent = label;
        }
    }

    removeChatLoadingMessage(message) {
        if (message && message.isConnected) {
            message.remove();
        }
    }

    // UI 메서드
    closeModals() {
        document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
        document.getElementById('modalOverlay').classList.remove('active');
        this.transformSetupState = null;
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

        this.currentNotebook.source_count = sources.length;
        this.currentNotebook.note_count = notes.length;

        const notebook = this.notebooks.find(item => item.id === this.currentNotebook.id);
        if (notebook) {
            notebook.source_count = sources.length;
            notebook.note_count = notes.length;
        }

        const notebookCard = document.querySelector(`.notebook-card[data-id="${this.currentNotebook.id}"]`);
        if (notebookCard) {
            notebookCard.querySelector('.stat-sources').textContent = `${sources.length} 자료`;
            notebookCard.querySelector('.stat-notes').textContent = `${notes.length} 노트`;
        }
    }
}
// 초기화
document.addEventListener('DOMContentLoaded', () => {
    window.app = new OpenNotebook();
});

