(function () {
    const SLIDE_W = 1600;
    const SLIDE_H = 900;
    const HISTORY_LIMIT = 60;
    const EDITOR_NAME = 'fabricjs-5.3.0';
    const BUILTIN_FONT_FAMILY = 'Pretendard';
    const BUILTIN_FONT_FACES = [
        { family: BUILTIN_FONT_FAMILY, weight: '400', style: 'normal', source: '/static/vendor/fonts/Pretendard-Regular.woff2', format: 'woff2' },
        { family: BUILTIN_FONT_FAMILY, weight: '600', style: 'normal', source: '/static/vendor/fonts/Pretendard-SemiBold.woff2', format: 'woff2' },
        { family: BUILTIN_FONT_FAMILY, weight: '700', style: 'normal', source: '/static/vendor/fonts/Pretendard-Bold.woff2', format: 'woff2' },
        { family: BUILTIN_FONT_FAMILY, weight: '800', style: 'normal', source: '/static/vendor/fonts/Pretendard-ExtraBold.woff2', format: 'woff2' },
    ];
    const SYSTEM_FONT_OPTIONS = [
        'Pretendard',
        'Malgun Gothic',
        'Noto Sans KR',
        'Apple SD Gothic Neo',
        'Segoe UI',
        'Arial',
        'Georgia',
        'Times New Roman',
        'Courier New',
    ];
    const FABRIC_EXTRA_PROPS = [
        'id',
        'notexKind',
        'notexName',
        'notexMaster',
        'notexFitMode',
        'notexNaturalWidth',
        'notexNaturalHeight',
        'rx',
        'ry',
        'src',
        'cropX',
        'cropY',
        'selectable',
        'evented',
        'lockMovementX',
        'lockMovementY',
        'lockScalingX',
        'lockScalingY',
        'lockRotation',
    ];

    const px = (value, fallback = 0) => {
        const n = parseFloat(String(value || '').replace('px', ''));
        return Number.isFinite(n) ? n : fallback;
    };

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    const isTransparent = (value = '') => {
        const color = String(value || '').trim().toLowerCase();
        return !color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)' || color === 'rgba(0,0,0,0)';
    };

    const cssEscape = (value = '') => String(value ?? '').replace(/["\\]/g, '\\$&');

    const htmlEscape = (value = '') => String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const styleAttr = (value = '') => htmlEscape(value);

    const toHexColor = (value, fallback = '#111827') => {
        const source = String(value || '').trim();
        if (/^#[0-9a-f]{3,8}$/i.test(source)) {
            if (source.length === 4) {
                return `#${source[1]}${source[1]}${source[2]}${source[2]}${source[3]}${source[3]}`.toLowerCase();
            }
            return source.slice(0, 7).toLowerCase();
        }
        const match = source.match(/rgba?\(([^)]+)\)/i);
        if (!match) return fallback;
        const parts = match[1].split(',').map(item => Number.parseFloat(item.trim()));
        if (parts.length < 3 || parts.some((item, index) => index < 3 && !Number.isFinite(item))) return fallback;
        const hex = parts.slice(0, 3).map(item => clamp(Math.round(item), 0, 255).toString(16).padStart(2, '0')).join('');
        return `#${hex}`;
    };

    const colorAlpha = (value, fallback = 1) => {
        const match = String(value || '').match(/rgba?\(([^)]+)\)/i);
        if (!match) return fallback;
        const parts = match[1].split(',').map(item => Number.parseFloat(item.trim()));
        if (parts.length < 4 || !Number.isFinite(parts[3])) return fallback;
        return clamp(parts[3], 0, 1);
    };

    const objectScaled = (obj) => ({
        left: Math.round(obj.left || 0),
        top: Math.round(obj.top || 0),
        width: Math.max(1, Math.round((obj.width || 1) * (obj.scaleX || 1))),
        height: Math.max(1, Math.round((obj.height || 1) * (obj.scaleY || 1))),
    });

    const objectTitle = (obj) => {
        if (!obj) return '선택 없음';
        if (obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text') return '텍스트';
        if (obj.type === 'rect') return '사각형';
        if (obj.type === 'triangle') return '삼각형';
        if (obj.type === 'ellipse' || obj.type === 'circle') return '원형';
        if (obj.type === 'line') return '선';
        if (obj.type === 'image') return '이미지';
        if (obj.type === 'group') return '그룹';
        if (obj.type === 'activeSelection') return '다중 선택';
        return obj.type || '개체';
    };

    const safeText = (value = '') => String(value || '').replace(/\s+/g, ' ').trim();

    const domLayerName = (node) => safeText(
        node?.getAttribute?.('data-layer')
        || node?.getAttribute?.('data-role')
        || node?.getAttribute?.('aria-label')
        || (typeof node?.className === 'string' ? node.className : '')
        || node?.tagName?.toLowerCase?.()
        || ''
    ).slice(0, 48);

    const rectsOverlap = (a, b) => {
        if (!a || !b) return false;
        return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2;
    };

    const waitForFrame = (frame) => new Promise(resolve => {
        const done = () => window.setTimeout(resolve, 40);
        frame.addEventListener('load', done, { once: true });
        window.setTimeout(resolve, 400);
    });

    const fontFamily = (value = '') => {
        const first = String(value || '').split(',')[0]?.trim().replace(/^["']|["']$/g, '');
        return first || 'Pretendard';
    };

    const fontFormatFromName = (name = '') => {
        const ext = String(name || '').toLowerCase().split('.').pop();
        if (ext === 'ttf') return 'truetype';
        if (ext === 'otf') return 'opentype';
        if (ext === 'woff') return 'woff';
        return 'woff2';
    };

    const fontNameFromFile = (name = '') => {
        const clean = String(name || 'Custom Font')
            .replace(/\.(woff2?|ttf|otf)$/i, '')
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return clean || 'Custom Font';
    };

    const pptxIcon = (name) => {
        const icons = {
            cursor: '<path d="M5 3l7 7-4.1.7L6 15 5 3z"/>',
            text: '<path d="M4 4h8"/><path d="M8 4v9"/><path d="M6 13h4"/>',
            title: '<path d="M3 5h10"/><path d="M5 11h6"/><path d="M8 5v6"/>',
            layout: '<rect x="3" y="3" width="10" height="10" rx="1.5"/><path d="M5 6h6"/><path d="M5 9h4"/>',
            columns: '<rect x="3" y="3" width="10" height="10" rx="1.5"/><path d="M8 3v10"/>',
            rect: '<rect x="3" y="4" width="10" height="8" rx="1"/>',
            rounded: '<rect x="3" y="4" width="10" height="8" rx="2.5"/>',
            circle: '<circle cx="8" cy="8" r="5"/>',
            triangle: '<path d="M8 3l5 10H3L8 3z"/>',
            line: '<path d="M3 12L13 4"/>',
            arrow: '<path d="M3 11h9"/><path d="M9 7l4 4-4 4"/>',
            image: '<rect x="3" y="4" width="10" height="8" rx="1.5"/><path d="M5 10l2-2 2 2 1-1 2 2"/><circle cx="6" cy="7" r=".8"/>',
            imageReplace: '<rect x="3" y="4" width="8" height="7" rx="1.2"/><path d="M5 9l1.5-1.5L8 9l1-1 2 2"/><path d="M11 3h2v2"/><path d="M13 3l-3 3"/>',
            cropFill: '<rect x="3" y="3" width="10" height="10" rx="1.2"/><path d="M5 10l2-2 2 2 1-1 2 2"/><path d="M3 6h10"/><path d="M6 3v10"/>',
            cropFit: '<rect x="3" y="3" width="10" height="10" rx="1.2"/><rect x="5" y="5" width="6" height="6" rx=".8"/><path d="M5 8l1.3-1.3L8 8.5 9 7.5 11 10"/>',
            chart: '<path d="M3 13h10"/><path d="M4 13V8"/><path d="M8 13V5"/><path d="M12 13V3"/>',
            table: '<rect x="3" y="4" width="10" height="8" rx="1"/><path d="M3 7h10"/><path d="M3 10h10"/><path d="M7 4v8"/><path d="M11 4v8"/>',
            formula: '<path d="M11 4H5l3 4-3 4h6"/><path d="M12 6h1"/><path d="M12 10h1"/>',
            symbol: '<path d="M8 3l1.4 3 3.2.3-2.4 2.1.7 3.1L8 9.9l-2.9 1.6.7-3.1-2.4-2.1 3.2-.3L8 3z"/>',
            font: '<path d="M4 12l4-8 4 8"/><path d="M5.5 9h5"/>',
            alignLeft: '<path d="M4 4h8"/><path d="M4 7h5"/><path d="M4 10h8"/><path d="M4 13h5"/>',
            alignCenter: '<path d="M3 4h10"/><path d="M5 7h6"/><path d="M3 10h10"/><path d="M5 13h6"/>',
            alignRight: '<path d="M4 4h8"/><path d="M7 7h5"/><path d="M4 10h8"/><path d="M7 13h5"/>',
            bringFront: '<rect x="6" y="3" width="7" height="7" rx="1"/><rect x="3" y="6" width="7" height="7" rx="1"/><path d="M10 3l3 0 0 3"/>',
            bringForward: '<rect x="6" y="3" width="7" height="7" rx="1"/><rect x="3" y="6" width="7" height="7" rx="1"/>',
            sendBackward: '<rect x="3" y="6" width="7" height="7" rx="1"/><rect x="6" y="3" width="7" height="7" rx="1"/>',
            sendBack: '<rect x="3" y="6" width="7" height="7" rx="1"/><rect x="6" y="3" width="7" height="7" rx="1"/><path d="M3 10l0 3 3 0"/>',
            group: '<rect x="3" y="3" width="4" height="4" rx="1"/><rect x="9" y="3" width="4" height="4" rx="1"/><rect x="3" y="9" width="4" height="4" rx="1"/><rect x="9" y="9" width="4" height="4" rx="1"/>',
            ungroup: '<rect x="3" y="3" width="4" height="4" rx="1"/><rect x="9" y="9" width="4" height="4" rx="1"/><path d="M9 3h2v2"/><path d="M7 13H5v-2"/>',
            duplicate: '<rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3h8"/>',
            trash: '<path d="M3 5h10"/><path d="M6 5V3h4v2"/><path d="M5 5l.5 8h5L11 5"/>',
            alignObjLeft: '<path d="M3 3v10"/><rect x="5" y="4" width="7" height="3" rx=".8"/><rect x="5" y="9" width="5" height="3" rx=".8"/>',
            alignObjCenter: '<path d="M8 3v10"/><rect x="4" y="4" width="8" height="3" rx=".8"/><rect x="5" y="9" width="6" height="3" rx=".8"/>',
            alignObjRight: '<path d="M13 3v10"/><rect x="4" y="4" width="7" height="3" rx=".8"/><rect x="6" y="9" width="5" height="3" rx=".8"/>',
            alignObjTop: '<path d="M3 3h10"/><rect x="4" y="5" width="3" height="7" rx=".8"/><rect x="9" y="5" width="3" height="5" rx=".8"/>',
            alignObjMiddle: '<path d="M3 8h10"/><rect x="4" y="4" width="3" height="8" rx=".8"/><rect x="9" y="5" width="3" height="6" rx=".8"/>',
            alignObjBottom: '<path d="M3 13h10"/><rect x="4" y="4" width="3" height="7" rx=".8"/><rect x="9" y="6" width="3" height="5" rx=".8"/>',
            distributeH: '<rect x="3" y="6" width="2" height="4"/><rect x="7" y="6" width="2" height="4"/><rect x="11" y="6" width="2" height="4"/><path d="M3 13h10"/>',
            distributeV: '<rect x="6" y="3" width="4" height="2"/><rect x="6" y="7" width="4" height="2"/><rect x="6" y="11" width="4" height="2"/><path d="M13 3v10"/>',
            sameSize: '<rect x="3" y="3" width="4" height="4" rx=".8"/><rect x="9" y="9" width="4" height="4" rx=".8"/><path d="M9 3h4v4"/><path d="M3 9h4v4"/>',
            slide: '<rect x="3" y="4" width="10" height="8" rx="1.2"/><path d="M5 7h6"/><path d="M5 10h4"/>',
            copy: '<rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3h8"/>',
            paste: '<path d="M6 4h4l1 2H5l1-2z"/><rect x="4" y="6" width="8" height="7" rx="1"/>',
            undo: '<path d="M6 5H3v-3"/><path d="M3 5c2-2 6-2 8 .5 1 1.5 1 3.5-.5 5"/>',
            redo: '<path d="M10 5h3v-3"/><path d="M13 5c-2-2-6-2-8 .5-1 1.5-1 3.5.5 5"/>',
            grid: '<path d="M3 3h10v10H3z"/><path d="M6.3 3v10"/><path d="M9.7 3v10"/><path d="M3 6.3h10"/><path d="M3 9.7h10"/>',
            guides: '<path d="M8 2v12"/><path d="M2 8h12"/><path d="M4 4h2"/><path d="M10 4h2"/><path d="M4 12h2"/><path d="M10 12h2"/>',
            tidy: '<rect x="3" y="3" width="3" height="3" rx=".7"/><rect x="8" y="3" width="3" height="3" rx=".7"/><rect x="3" y="8" width="3" height="3" rx=".7"/><rect x="8" y="8" width="3" height="3" rx=".7"/><path d="M13 4v8"/><path d="M12 11l1 1 1-1"/>',
            styleCopy: '<path d="M4 3h6l2 2v3H4z"/><path d="M6 8v5"/><path d="M10 8v5"/><path d="M5 13h6"/>',
            stylePaste: '<path d="M5 4h6l1 2H4l1-2z"/><rect x="4" y="6" width="8" height="7" rx="1"/><path d="M7 9h2"/>',
            brand: '<path d="M4 12l4-8 4 8"/><path d="M5.6 9h4.8"/><circle cx="4" cy="4" r="1"/><circle cx="12" cy="12" r="1"/>',
            master: '<rect x="3" y="3" width="10" height="10" rx="1.2"/><path d="M5 5h6"/><path d="M5 11h6"/><path d="M8 3v10"/>',
            fit: '<path d="M5 3H3v2"/><path d="M11 3h2v2"/><path d="M5 13H3v-2"/><path d="M11 13h2v-2"/><rect x="5" y="5" width="6" height="6" rx="1"/>',
        };
        return `<svg class="pptx-tool-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.cursor}</svg>`;
    };

    const pptxButton = (command, title, icon, classes = '', extraAttrs = '') =>
        `<button type="button" class="pptx-icon-tool ${classes}" title="${title}" aria-label="${title}" data-pptx-command="${command}" ${extraAttrs}>${pptxIcon(icon)}</button>`;

    const pptxTextAlignButton = (align, title, icon) =>
        `<button type="button" class="pptx-icon-tool" title="${title}" aria-label="${title}" data-pptx-align="${align}">${pptxIcon(icon)}</button>`;

    const pptxObjectAlignButton = (align, title, icon) =>
        `<button type="button" class="pptx-icon-tool" title="${title}" aria-label="${title}" data-pptx-align-objects="${align}">${pptxIcon(icon)}</button>`;

    const lineHeightValue = (style, fontSize) => {
        const raw = String(style.lineHeight || '').trim();
        if (raw.endsWith('px')) return Math.max(0.8, px(raw, fontSize * 1.2) / Math.max(1, fontSize));
        const n = Number.parseFloat(raw);
        return Number.isFinite(n) ? clamp(n, 0.8, 2.4) : 1.18;
    };

    const makeId = () => `pptx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const getOpenNotebookClass = () => {
        if (typeof OpenNotebook !== 'undefined' && OpenNotebook?.prototype) {
            return OpenNotebook;
        }
        if (window.OpenNotebook?.prototype) {
            return window.OpenNotebook;
        }
        return null;
    };

    const ensureOpenNotebook = () => Boolean(getOpenNotebookClass());

    if (!ensureOpenNotebook()) {
        return;
    }

    const openNotebookPrototype = getOpenNotebookClass().prototype;

    Object.assign(openNotebookPrototype, {
        openPptSlideEditor(note = this.currentNote) {
            if (!window.fabric || !window.fabric.Canvas) {
                this.showError('슬라이드 편집 엔진을 불러오지 못했습니다');
                return;
            }
            if (!note || !this.currentNotebook || this.currentPublicToken) {
                this.showError('현재 노트북에서만 슬라이드를 편집할 수 있습니다');
                return;
            }
            if (!this.canEditPptSlides(note)) {
                this.showWarn(this.isPptRenderPending(note)
                    ? '슬라이드 생성이 끝난 뒤 편집할 수 있습니다'
                    : 'HTML 슬라이드 덱만 편집기로 열 수 있습니다');
                return;
            }

            if (this.pptSlideEditorState) {
                this.cleanupPptSlideEditor();
            }

            const snippets = this.getPptHtmlSlideSnippets(note);
            const initialSnippets = snippets.length ? snippets : [this.createBlankPptSlideSnippet(1)];
            const embeddedFonts = this.pptxExtractEmbeddedFonts(initialSnippets);
            this.pptSlideEditorState = {
                note: this.normalizeNote(note),
                slides: initialSnippets.map((snippet, index) => ({
                    id: makeId(),
                    title: this.getPptSlideEditorTitleFromSnippet(snippet, `Slide ${String(index + 1).padStart(2, '0')}`),
                    sourceSnippet: snippet,
                    htmlSnippet: snippet,
                    speakerNotes: this.pptxSpeakerNotesFromNote(note, index) || this.pptxExtractSpeakerNotesFromSnippet(snippet),
                    background: '#f6f1e7',
                    canvasJSON: null,
                })),
                activeIndex: -1,
                dirty: false,
                saveInFlight: false,
                loading: true,
                canvas: null,
                suppressCanvasEvents: false,
                suppressInspectorEvents: false,
                history: [],
                redo: [],
                renderTimer: null,
                resizeHandler: null,
                keyHandler: null,
                pasteHandler: null,
                contextHandler: null,
                dismissContextHandler: null,
                zoom: 0.62,
                fonts: embeddedFonts,
                loadedFontKeys: new Set(),
                clipboard: null,
                formatClipboard: null,
                imageInputMode: 'insert',
                brandKit: this.pptxDefaultBrandKit(),
                snapToGrid: true,
                smartGuides: true,
                guideLines: [],
                gridSize: 20,
                alignToSlide: false,
            };

            document.querySelector('.note-view-container')?.remove();
            if (this.pptDeckObserver) {
                this.pptDeckObserver.disconnect();
                this.pptDeckObserver = null;
            }

            const editorHTML = `
                <div class="note-view-container pptx-editor-container">
                    <div class="note-view-header pptx-editor-header">
                        <div class="note-view-info pptx-editor-titleline">
                            <span class="pptx-editor-mark" title="슬라이드 편집기" aria-label="슬라이드 편집기">${pptxIcon('slide')}</span>
                            <span class="note-view-title-text">슬라이드 편집기</span>
                            <span class="note-view-meta-text">${this.escapeHtml(note.title || '슬라이드')}</span>
                        </div>
                        <div class="note-view-actions">
                            <button type="button" class="btn-secondary btn-sm" id="pptxEditorBack">돌아가기</button>
                            <button type="button" class="btn-primary btn-sm" id="pptxEditorSave">저장</button>
                        </div>
                    </div>
                    <section class="pptx-editor">
                        <aside class="pptx-slide-strip">
                            <div class="pptx-panel-head">
                                <span>슬라이드</span>
                                <strong id="pptxSlideCount">${initialSnippets.length}</strong>
                            </div>
                            <div class="pptx-slide-list" id="pptxSlideList"></div>
                            <div class="pptx-slide-actions">
                                <button type="button" class="btn-secondary btn-sm" id="pptxAddSlide">추가</button>
                                <button type="button" class="btn-secondary btn-sm" id="pptxDuplicateSlide">복제</button>
                            </div>
                        </aside>
                        <main class="pptx-workbench">
                            <div class="pptx-ribbon">
                                <div class="pptx-tool-group">
                                    ${pptxButton('select', '선택', 'cursor', 'active')}
                                    ${pptxButton('add-text', '텍스트 상자', 'text')}
                                    ${pptxButton('add-title', '제목 추가', 'title')}
                                    ${pptxButton('layout-title-body', '제목/본문 레이아웃', 'layout')}
                                    ${pptxButton('layout-two-column', '2열 레이아웃', 'columns')}
                                </div>
                                <div class="pptx-tool-group pptx-element-group">
                                    <select class="pptx-ribbon-select pptx-element-select" id="pptxElementPreset" title="공무원/군 PPT 요소">
                                        ${this.pptxElementPresets().map(item => `<option value="${this.escapeHtmlAttribute(item.id)}">${this.escapeHtml(item.category)} · ${this.escapeHtml(item.label)}</option>`).join('')}
                                    </select>
                                    ${pptxButton('insert-preset-element', '선택 요소 삽입', 'layout')}
                                </div>
                                <div class="pptx-tool-group">
                                    <select class="pptx-ribbon-select" id="pptxFontFamily" title="글꼴"></select>
                                    <input type="number" class="pptx-ribbon-input" id="pptxFontSize" min="6" max="180" step="1" title="글자 크기" value="34">
                                    <button type="button" class="pptx-tool is-toggle" id="pptxBold" title="굵게">B</button>
                                    <button type="button" class="pptx-tool is-toggle" id="pptxItalic" title="기울임">I</button>
                                    <button type="button" class="pptx-tool is-toggle" id="pptxUnderline" title="밑줄">U</button>
                                    <button type="button" class="pptx-tool is-toggle" id="pptxStrike" title="취소선">S</button>
                                    <input type="number" class="pptx-ribbon-input" id="pptxLineHeight" min="0.8" max="2.6" step="0.05" title="줄 간격" value="1.2">
                                    <input type="number" class="pptx-ribbon-input" id="pptxCharSpacing" min="-200" max="800" step="10" title="자간" value="0">
                                    ${pptxTextAlignButton('left', '왼쪽 정렬', 'alignLeft')}
                                    ${pptxTextAlignButton('center', '가운데 정렬', 'alignCenter')}
                                    ${pptxTextAlignButton('right', '오른쪽 정렬', 'alignRight')}
                                    <input type="color" class="pptx-ribbon-color" id="pptxTextColor" title="글자색" value="#111827">
                                    ${pptxButton('import-font', '폰트 가져오기', 'font')}
                                </div>
                                <div class="pptx-tool-group">
                                    ${pptxButton('add-rect', '사각형', 'rect')}
                                    ${pptxButton('add-rounded-rect', '둥근 사각형', 'rounded')}
                                    ${pptxButton('add-ellipse', '원형', 'circle')}
                                    ${pptxButton('add-triangle', '삼각형', 'triangle')}
                                    ${pptxButton('add-line', '선', 'line')}
                                    ${pptxButton('add-arrow', '화살표', 'arrow')}
                                    ${pptxButton('add-image', '이미지 추가', 'image')}
                                    ${pptxButton('replace-image', '그림 바꾸기', 'imageReplace')}
                                    ${pptxButton('image-fill', '이미지 채우기', 'cropFill')}
                                    ${pptxButton('image-fit', '이미지 맞춤', 'cropFit')}
                                    ${pptxButton('add-table', '표 삽입', 'table')}
                                    ${pptxButton('add-chart', '차트 삽입', 'chart')}
                                    ${pptxButton('add-formula', '수식 삽입', 'formula')}
                                    ${pptxButton('add-symbol', '기호 삽입', 'symbol')}
                                    <input type="color" class="pptx-ribbon-color" id="pptxFillColor" title="도형 채우기" value="#ffffff">
                                    <input type="color" class="pptx-ribbon-color" id="pptxStrokeColor" title="도형 선 색" value="#111827">
                                </div>
                                <div class="pptx-tool-group">
                                    ${pptxButton('bring-front', '맨 앞으로', 'bringFront')}
                                    ${pptxButton('bring-forward', '앞으로', 'bringForward')}
                                    ${pptxButton('send-backward', '뒤로', 'sendBackward')}
                                    ${pptxButton('send-back', '맨 뒤로', 'sendBack')}
                                    ${pptxButton('group', '그룹', 'group')}
                                    ${pptxButton('ungroup', '그룹 해제', 'ungroup')}
                                    ${pptxButton('duplicate', '복제', 'duplicate')}
                                    ${pptxButton('delete', '삭제', 'trash', 'pptx-danger')}
                                </div>
                                <div class="pptx-tool-group">
                                    ${pptxObjectAlignButton('left', '왼쪽 맞춤', 'alignObjLeft')}
                                    ${pptxObjectAlignButton('center', '가운데 맞춤', 'alignObjCenter')}
                                    ${pptxObjectAlignButton('right', '오른쪽 맞춤', 'alignObjRight')}
                                    ${pptxObjectAlignButton('top', '위쪽 맞춤', 'alignObjTop')}
                                    ${pptxObjectAlignButton('middle', '중간 맞춤', 'alignObjMiddle')}
                                    ${pptxObjectAlignButton('bottom', '아래쪽 맞춤', 'alignObjBottom')}
                                    ${pptxButton('distribute-horizontal', '가로 분배', 'distributeH')}
                                    ${pptxButton('distribute-vertical', '세로 분배', 'distributeV')}
                                    ${pptxButton('tidy-up', '정리/간격 맞춤', 'tidy')}
                                    ${pptxButton('match-size', '같은 크기', 'sameSize')}
                                    ${pptxButton('toggle-align-slide', '슬라이드 기준 정렬', 'slide', '', 'id="pptxAlignToSlide"')}
                                </div>
                                <div class="pptx-tool-group">
                                    ${pptxButton('copy-style', '서식 복사', 'styleCopy')}
                                    ${pptxButton('paste-style', '서식 붙여넣기', 'stylePaste')}
                                    ${pptxButton('apply-master', '마스터 적용', 'master')}
                                    ${pptxButton('apply-brand', '브랜드 키트 적용', 'brand')}
                                    ${pptxButton('copy', '복사', 'copy')}
                                    ${pptxButton('paste', '붙여넣기', 'paste')}
                                    ${pptxButton('undo', '실행 취소', 'undo')}
                                    ${pptxButton('redo', '다시 실행', 'redo')}
                                    ${pptxButton('toggle-smart-guides', '스마트 가이드', 'guides', 'active', 'id="pptxSmartGuides"')}
                                    ${pptxButton('toggle-grid', '그리드 스냅', 'grid', 'active', 'id="pptxSnapGrid"')}
                                    <input type="number" class="pptx-ribbon-input" id="pptxGridSize" min="4" max="100" step="2" title="그리드 간격" value="20">
                                    ${pptxButton('fit', '화면에 맞춤', 'fit')}
                                </div>
                            </div>
                            <div class="pptx-canvas-shell" id="pptxCanvasShell">
                                <div class="pptx-canvas-wrap" id="pptxCanvasWrap">
                                    <div class="pptx-ruler pptx-ruler-h" aria-hidden="true"></div>
                                    <div class="pptx-ruler pptx-ruler-v" aria-hidden="true"></div>
                                    <canvas id="pptxFabricCanvas" width="${SLIDE_W}" height="${SLIDE_H}"></canvas>
                                </div>
                            </div>
                            <div class="pptx-speaker-notes">
                                <span>발표자 노트</span>
                                <textarea id="pptxSpeakerNotes" rows="2" placeholder="발표 중 참고할 메모를 입력하세요"></textarea>
                            </div>
                            <div class="pptx-statusbar">
                                <span id="pptxStatus">HTML 슬라이드를 개체로 변환 중...</span>
                                <span>1600 x 900</span>
                            </div>
                        </main>
                        <aside class="pptx-inspector">
                            <div class="pptx-panel-head">
                                <span>속성</span>
                                <strong id="pptxSelectionLabel">선택 없음</strong>
                            </div>
                            <div class="pptx-inspector-body">
                                <section class="pptx-inspector-section">
                                    <h4>덱</h4>
                                    <label class="pptx-field">
                                        제목
                                        <input type="text" id="pptxDeckTitle" maxlength="120" value="${this.escapeHtmlAttribute(note.title || '')}">
                                    </label>
                                    <div class="pptx-button-row">
                                        <button type="button" class="btn-secondary btn-sm" id="pptxMoveSlideUp">위로</button>
                                        <button type="button" class="btn-secondary btn-sm" id="pptxMoveSlideDown">아래로</button>
                                        <button type="button" class="btn-secondary btn-sm btn-danger-outline" id="pptxDeleteSlide">삭제</button>
                                    </div>
                                </section>
                                <section class="pptx-inspector-section" id="pptxObjectInspector"></section>
                                <section class="pptx-inspector-section">
                                    <h4>선택 창</h4>
                                    <div class="pptx-layer-list" id="pptxLayerList"></div>
                                </section>
                                <section class="pptx-inspector-section">
                                    <h4>HTML 코드</h4>
                                    <label class="pptx-field">
                                        현재 슬라이드
                                        <textarea id="pptxHtmlCode" class="pptx-code-editor" spellcheck="false"></textarea>
                                    </label>
                                    <div class="pptx-button-row">
                                        <button type="button" class="btn-secondary btn-sm" id="pptxApplyHtml">HTML 적용</button>
                                        <button type="button" class="btn-secondary btn-sm" id="pptxRefreshHtml">코드 재생성</button>
                                    </div>
                                    <div class="pptx-code-meta">
                                        <span>캔버스 개체와 HTML을 양방향 동기화합니다</span>
                                        <span id="pptxCodeState">sync</span>
                                    </div>
                                </section>
                            </div>
                        </aside>
                    </section>
                    <input type="file" id="pptxImageInput" class="pptx-file-input" accept="image/*">
                    <input type="file" id="pptxFontInput" class="pptx-file-input" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2">
                    <div class="pptx-context-menu" id="pptxContextMenu" hidden></div>
                    <div class="pptx-loading" id="pptxLoading">슬라이드를 PowerPoint식 편집 개체로 변환 중...</div>
                </div>
            `;

            document.querySelector('.chat-messages-wrapper')?.insertAdjacentHTML('afterend', editorHTML);
            this.pptxInitCanvas();
            this.pptxBindEditor();
            this.switchPanelTab('note');
            this.pptxHydrateSlides(initialSnippets);
        },

        async pptxHydrateSlides(snippets = []) {
            const state = this.pptSlideEditorState;
            if (!state) return;
            try {
                await this.pptxLoadEditorFonts();
                const models = [];
                for (let index = 0; index < snippets.length; index += 1) {
                    const model = await this.pptxBuildSlideModelFromSnippet(snippets[index], index);
                    if (!model.speakerNotes) model.speakerNotes = this.pptxSpeakerNotesFromNote(state.note, index);
                    models.push(model);
                }
                state.slides = models;
                state.loading = false;
                document.getElementById('pptxLoading')?.remove();
                this.pptxLoadSlide(0);
                this.pptxRenderSlideList();
                this.pptxSetStatus('더블클릭으로 텍스트를 직접 수정하고, 개체를 드래그해 배치할 수 있습니다');
            } catch (error) {
                console.error('failed to hydrate pptx editor:', error);
                this.showError(`슬라이드 편집기 초기화 실패: ${error.message}`);
                document.getElementById('pptxLoading')?.remove();
            }
        },

        cleanupPptSlideEditor() {
            const state = this.pptSlideEditorState;
            if (state?.renderTimer) {
                clearTimeout(state.renderTimer);
            }
            if (state?.resizeHandler) {
                window.removeEventListener('resize', state.resizeHandler);
            }
            if (state?.keyHandler) {
                window.removeEventListener('keydown', state.keyHandler);
            }
            if (state?.pasteHandler) {
                window.removeEventListener('paste', state.pasteHandler);
            }
            if (state?.contextHandler) {
                document.getElementById('pptxCanvasShell')?.removeEventListener('contextmenu', state.contextHandler);
            }
            if (state?.dismissContextHandler) {
                document.removeEventListener('pointerdown', state.dismissContextHandler);
            }
            if (state?.canvas) {
                this.pptxClearSmartGuides();
                state.canvas.dispose();
            }
            document.getElementById('pptxContextMenu')?.remove();
            this.pptSlideEditorState = null;
        },

        pptxInitCanvas() {
            const state = this.pptSlideEditorState;
            const canvasEl = document.getElementById('pptxFabricCanvas');
            if (!state || !canvasEl) return;

            const canvas = new fabric.Canvas(canvasEl, {
                preserveObjectStacking: true,
                selection: true,
                backgroundColor: '#f6f1e7',
                controlsAboveOverlay: true,
            });
            canvas.setWidth(SLIDE_W);
            canvas.setHeight(SLIDE_H);
            fabric.Object.prototype.cornerColor = '#2563eb';
            fabric.Object.prototype.cornerStrokeColor = '#ffffff';
            fabric.Object.prototype.cornerSize = 11;
            fabric.Object.prototype.transparentCorners = false;
            fabric.Object.prototype.borderColor = '#2563eb';
            state.canvas = canvas;

            const onChange = () => {
                if (state.suppressCanvasEvents) return;
                this.pptxMarkDirty();
                this.pptxScheduleSync();
            };
            canvas.on('object:modified', () => {
                this.pptxClearSmartGuides();
                this.pptxPushHistory();
                onChange();
            });
            canvas.on('object:moving', event => this.pptxHandleObjectMoving(event.target));
            canvas.on('object:scaling', event => this.pptxSnapObject(event.target));
            canvas.on('mouse:up', () => this.pptxClearSmartGuides());
            canvas.on('object:added', onChange);
            canvas.on('object:removed', onChange);
            canvas.on('text:changed', onChange);
            canvas.on('selection:created', () => this.pptxRenderInspector());
            canvas.on('selection:updated', () => this.pptxRenderInspector());
            canvas.on('selection:cleared', () => this.pptxRenderInspector());

            state.resizeHandler = () => this.pptxFitCanvas();
            window.addEventListener('resize', state.resizeHandler);
            this.pptxFitCanvas();
        },

        pptxBindEditor() {
            const state = this.pptSlideEditorState;
            if (!state) return;

            document.getElementById('pptxEditorBack')?.addEventListener('click', () => {
                if (state.saveInFlight) return;
                if (state.dirty) {
                    void this.savePptSlideEditor();
                    return;
                }
                this.cleanupPptSlideEditor();
                this.viewNote(this.currentNote || state.note);
            });
            document.getElementById('pptxEditorSave')?.addEventListener('click', () => this.savePptSlideEditor());
            document.getElementById('pptxAddSlide')?.addEventListener('click', () => this.pptxAddSlide());
            document.getElementById('pptxDuplicateSlide')?.addEventListener('click', () => this.pptxDuplicateSlide());
            document.getElementById('pptxMoveSlideUp')?.addEventListener('click', () => this.pptxMoveSlide(-1));
            document.getElementById('pptxMoveSlideDown')?.addEventListener('click', () => this.pptxMoveSlide(1));
            document.getElementById('pptxDeleteSlide')?.addEventListener('click', () => this.pptxDeleteSlide());
            document.getElementById('pptxApplyHtml')?.addEventListener('click', () => this.pptxApplyHtmlCode());
            document.getElementById('pptxRefreshHtml')?.addEventListener('click', () => this.pptxUpdateHtmlCode(true));
            document.getElementById('pptxDeckTitle')?.addEventListener('input', () => this.pptxMarkDirty());
            document.getElementById('pptxImageInput')?.addEventListener('change', event => this.pptxAddImageFromInput(event));
            document.getElementById('pptxFontInput')?.addEventListener('change', event => this.pptxImportFontFile(event));
            document.getElementById('pptxSpeakerNotes')?.addEventListener('input', event => {
                const slide = state.slides[state.activeIndex];
                if (!slide) return;
                slide.speakerNotes = event.target.value;
                this.pptxMarkDirty();
            });
            const canvasShell = document.getElementById('pptxCanvasShell');
            state.contextHandler = event => {
                if (!state.canvas) return;
                event.preventDefault();
                const target = state.canvas.findTarget?.(event, true);
                if (target && target.selectable !== false) {
                    state.canvas.setActiveObject(target);
                    state.canvas.requestRenderAll();
                    this.pptxRenderInspector();
                }
                this.pptxShowContextMenu(event.clientX, event.clientY);
            };
            canvasShell?.addEventListener('contextmenu', state.contextHandler);
            state.dismissContextHandler = event => {
                if (!event.target?.closest?.('#pptxContextMenu')) this.pptxHideContextMenu();
            };
            document.addEventListener('pointerdown', state.dismissContextHandler);
            canvasShell?.addEventListener('dragover', event => {
                if (!Array.from(event.dataTransfer?.items || []).some(item => item.type?.startsWith('image/'))) return;
                event.preventDefault();
                canvasShell.classList.add('is-dragging-image');
            });
            canvasShell?.addEventListener('dragleave', event => {
                if (event.currentTarget === event.target) canvasShell.classList.remove('is-dragging-image');
            });
            canvasShell?.addEventListener('drop', event => {
                const file = Array.from(event.dataTransfer?.files || []).find(item => item.type?.startsWith('image/'));
                if (!file) return;
                event.preventDefault();
                canvasShell.classList.remove('is-dragging-image');
                this.pptxInsertImageFile(file);
            });
            document.getElementById('pptxFontFamily')?.addEventListener('change', event => this.pptxApplyTextProp('fontFamily', event.target.value));
            document.getElementById('pptxFontSize')?.addEventListener('input', event => this.pptxApplyTextProp('fontSize', Number(event.target.value)));
            document.getElementById('pptxTextColor')?.addEventListener('input', event => this.pptxApplyTextProp('fill', event.target.value));
            document.getElementById('pptxLineHeight')?.addEventListener('input', event => this.pptxApplyTextProp('lineHeight', Number(event.target.value)));
            document.getElementById('pptxCharSpacing')?.addEventListener('input', event => this.pptxApplyTextProp('charSpacing', Number(event.target.value)));
            document.getElementById('pptxFillColor')?.addEventListener('input', event => this.pptxApplyObjectProp('fill', event.target.value, { shapesOnly: true }));
            document.getElementById('pptxStrokeColor')?.addEventListener('input', event => this.pptxApplyObjectProp('stroke', event.target.value, { shapesOnly: true }));
            document.getElementById('pptxBold')?.addEventListener('click', () => this.pptxToggleTextStyle('fontWeight', ['700', '800', 'bold'].includes(String(this.pptxGetPrimarySelection()?.fontWeight)) ? '400' : '800'));
            document.getElementById('pptxItalic')?.addEventListener('click', () => this.pptxToggleTextStyle('fontStyle', this.pptxGetPrimarySelection()?.fontStyle === 'italic' ? 'normal' : 'italic'));
            document.getElementById('pptxUnderline')?.addEventListener('click', () => this.pptxToggleTextStyle('underline', !Boolean(this.pptxGetPrimarySelection()?.underline)));
            document.getElementById('pptxStrike')?.addEventListener('click', () => this.pptxToggleTextStyle('linethrough', !Boolean(this.pptxGetPrimarySelection()?.linethrough)));
            document.getElementById('pptxGridSize')?.addEventListener('input', event => {
                state.gridSize = clamp(Number(event.target.value) || 20, 4, 100);
            });
            document.querySelectorAll('[data-pptx-align]').forEach(button => {
                button.addEventListener('click', () => this.pptxApplyTextProp('textAlign', button.dataset.pptxAlign));
            });
            document.querySelectorAll('[data-pptx-align-objects]').forEach(button => {
                button.addEventListener('click', () => this.pptxAlignObjects(button.dataset.pptxAlignObjects));
            });

            document.querySelectorAll('[data-pptx-command]').forEach(button => {
                button.addEventListener('click', () => this.pptxRunCommand(button.dataset.pptxCommand));
            });

            this.pptxRenderFontOptions();

            state.keyHandler = (event) => {
                if (!this.pptSlideEditorState || event.target?.closest?.('input,textarea,select')) return;
                if ((event.key === 'Delete' || event.key === 'Backspace')) {
                    event.preventDefault();
                    this.pptxDeleteSelection();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                    event.preventDefault();
                    this.pptxSelectAllObjects();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
                    event.preventDefault();
                    this.pptxCopySelection();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
                    event.preventDefault();
                    this.pptxPasteSelection();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g' && !event.shiftKey) {
                    event.preventDefault();
                    this.pptxGroupSelection();
                } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'g') {
                    event.preventDefault();
                    this.pptxUngroupSelection();
                } else if (event.key.startsWith('Arrow')) {
                    event.preventDefault();
                    this.pptxNudgeSelection(event.key, event.shiftKey ? 10 : 1);
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
                    event.preventDefault();
                    this.pptxDuplicateSelection();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                    event.preventDefault();
                    this.savePptSlideEditor();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
                    event.preventDefault();
                    event.shiftKey ? this.pptxRedo() : this.pptxUndo();
                } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
                    event.preventDefault();
                    this.pptxRedo();
                }
            };
            window.addEventListener('keydown', state.keyHandler);

            state.pasteHandler = (event) => {
                if (!this.pptSlideEditorState || event.target?.closest?.('input,textarea,select')) return;
                const file = Array.from(event.clipboardData?.files || []).find(item => item.type?.startsWith('image/'));
                if (!file) return;
                event.preventDefault();
                this.pptxInsertImageFile(file);
            };
            window.addEventListener('paste', state.pasteHandler);
        },

        pptxFontList() {
            const state = this.pptSlideEditorState;
            const names = new Set(SYSTEM_FONT_OPTIONS);
            (state?.fonts || []).forEach(font => {
                if (font?.family) names.add(font.family);
            });
            return Array.from(names);
        },

        pptxDefaultBrandKit() {
            return {
                background: '#f6f1e7',
                ink: '#18130f',
                accent: '#a9040b',
                surface: '#ffffff',
                font: BUILTIN_FONT_FAMILY,
            };
        },

        pptxSpeakerNotesFromNote(note, index = 0) {
            const raw = note?.metadata?.speaker_notes || note?.metadata?.ppt_speaker_notes || [];
            if (Array.isArray(raw)) return String(raw[index] || '');
            if (typeof raw === 'string') {
                try {
                    const parsed = JSON.parse(raw);
                    return Array.isArray(parsed) ? String(parsed[index] || '') : '';
                } catch {
                    return index === 0 ? raw : '';
                }
            }
            return '';
        },

        pptxExtractSpeakerNotesFromSnippet(snippet = '') {
            const doc = new DOMParser().parseFromString(`<main>${this.sanitizePptHtmlSnippet(snippet)}</main>`, 'text/html');
            const note = doc.querySelector('.notex-pptx-notes,[data-role="speaker-notes"],[data-notex-speaker-notes]');
            return safeText(note?.textContent || '');
        },

        pptxBrandPresets() {
            return {
                defense: {
                    label: '국방 브리핑',
                    background: '#f6f1e7',
                    ink: '#18130f',
                    accent: '#a9040b',
                    surface: '#fffaf0',
                    font: BUILTIN_FONT_FAMILY,
                },
                command: {
                    label: '상황판',
                    background: '#0f172a',
                    ink: '#f8fafc',
                    accent: '#38bdf8',
                    surface: '#1e293b',
                    font: BUILTIN_FONT_FAMILY,
                },
                report: {
                    label: '모던 리포트',
                    background: '#f8fafc',
                    ink: '#111827',
                    accent: '#2563eb',
                    surface: '#ffffff',
                    font: BUILTIN_FONT_FAMILY,
                },
            };
        },

        pptxReadBrandKitControls() {
            const current = this.pptSlideEditorState?.brandKit || this.pptxDefaultBrandKit();
            return {
                background: document.getElementById('pptxBrandBackground')?.value || current.background,
                ink: document.getElementById('pptxBrandInk')?.value || current.ink,
                accent: document.getElementById('pptxBrandAccent')?.value || current.accent,
                surface: document.getElementById('pptxBrandSurface')?.value || current.surface,
                font: document.getElementById('pptxBrandFont')?.value || current.font || BUILTIN_FONT_FAMILY,
            };
        },

        pptxRenderFontOptions(selected = '') {
            const select = document.getElementById('pptxFontFamily');
            if (!select) return;
            const current = selected || select.value || BUILTIN_FONT_FAMILY;
            select.innerHTML = this.pptxFontList()
                .map(font => `<option value="${this.escapeHtmlAttribute(font)}" ${font === current ? 'selected' : ''}>${this.escapeHtml(font)}</option>`)
                .join('');
            if (this.pptxFontList().includes(current)) {
                select.value = current;
            }
        },

        pptxExtractEmbeddedFonts(snippets = []) {
            const fonts = [];
            const seen = new Set();
            const source = snippets.join('\n');
            const pattern = /@font-face\s*\{[\s\S]*?font-family\s*:\s*["']?([^;"'}]+)["']?\s*;[\s\S]*?src\s*:\s*url\((["']?)(data:[^)'" ]+)\2\)[\s\S]*?(?:format\((["']?)([^)"']+)\4\))?[\s\S]*?\}/gi;
            let match;
            while ((match = pattern.exec(source)) !== null) {
                const family = String(match[1] || '').trim();
                const dataUrl = String(match[3] || '').trim();
                if (!family || !dataUrl || seen.has(`${family}:${dataUrl.slice(0, 80)}`)) continue;
                seen.add(`${family}:${dataUrl.slice(0, 80)}`);
                fonts.push({
                    family,
                    source: dataUrl,
                    format: match[5] || fontFormatFromName(dataUrl),
                    weight: '400',
                    style: 'normal',
                    embedded: true,
                });
            }
            return fonts;
        },

        async pptxLoadEditorFonts() {
            const state = this.pptSlideEditorState;
            if (!state || !document.fonts || typeof FontFace === 'undefined') return;
            const faces = [...BUILTIN_FONT_FACES, ...(state.fonts || [])];
            await Promise.all(faces.map(font => this.pptxLoadFontFace(font)));
            try {
                await document.fonts.ready;
            } catch (error) {
                console.warn('font readiness check failed:', error);
            }
        },

        async pptxLoadFontFace(font) {
            const state = this.pptSlideEditorState;
            if (!font?.family || !font?.source || !document.fonts || typeof FontFace === 'undefined') return;
            const key = `${font.family}:${font.weight || '400'}:${font.style || 'normal'}:${font.source.slice(0, 80)}`;
            if (state?.loadedFontKeys?.has(key)) return;
            try {
                const face = new FontFace(font.family, `url("${font.source}") format("${font.format || 'woff2'}")`, {
                    weight: String(font.weight || '400'),
                    style: font.style || 'normal',
                    display: 'swap',
                });
                await face.load();
                document.fonts.add(face);
                state?.loadedFontKeys?.add(key);
            } catch (error) {
                console.warn(`failed to load font ${font.family}:`, error);
            }
        },

        pptxDeckFontFaceCss() {
            const state = this.pptSlideEditorState;
            const faceToCss = (font) => {
                if (!font?.family || !font?.source) return '';
                return `@font-face{font-family:"${cssEscape(font.family)}";src:url("${font.source}") format("${font.format || 'woff2'}");font-weight:${font.weight || '400'};font-style:${font.style || 'normal'};font-display:swap}`;
            };
            return [...BUILTIN_FONT_FACES, ...(state?.fonts || [])].map(faceToCss).filter(Boolean).join('\n');
        },

        pptxImportFontFile(event) {
            const state = this.pptSlideEditorState;
            const file = event.target.files?.[0];
            if (!state || !file) return;
            const allowed = /\.(woff2?|ttf|otf)$/i.test(file.name);
            if (!allowed) {
                this.showError('ttf, otf, woff, woff2 글꼴 파일만 가져올 수 있습니다');
                event.target.value = '';
                return;
            }
            const reader = new FileReader();
            reader.onload = async () => {
                const family = fontNameFromFile(file.name);
                const font = {
                    family,
                    source: String(reader.result || ''),
                    format: fontFormatFromName(file.name),
                    weight: '400',
                    style: 'normal',
                    embedded: true,
                };
                state.fonts = (state.fonts || []).filter(item => item.family !== family);
                state.fonts.push(font);
                await this.pptxLoadFontFace(font);
                this.pptxRenderFontOptions(family);
                this.pptxApplyTextProp('fontFamily', family);
                this.pptxMarkDirty();
                this.pptxScheduleSync();
                this.showToast(`${family} 글꼴을 편집기에 추가했습니다`, 'success');
            };
            reader.readAsDataURL(file);
            event.target.value = '';
        },

        async pptxBuildSlideModelFromSnippet(snippet = '', index = 0) {
            const fallbackTitle = `Slide ${String(index + 1).padStart(2, '0')}`;
            const model = {
                id: makeId(),
                title: this.getPptSlideEditorTitleFromSnippet(snippet, fallbackTitle),
                sourceSnippet: snippet,
                htmlSnippet: snippet,
                speakerNotes: this.pptxExtractSpeakerNotesFromSnippet(snippet),
                background: '#f6f1e7',
                canvasJSON: { version: fabric.version, objects: [] },
            };

            const frame = document.createElement('iframe');
            frame.style.cssText = 'position:absolute;left:-20000px;top:0;width:1600px;height:900px;opacity:0;pointer-events:none;';
            frame.setAttribute('aria-hidden', 'true');
            frame.srcdoc = this.buildPptHtmlSlideDocument(snippet, index + 1);
            document.body.appendChild(frame);
            await waitForFrame(frame);

            try {
                const doc = frame.contentDocument;
                const section = doc?.querySelector?.('.slide');
                if (!section) {
                    return this.pptxBuildFallbackSlideModel(snippet, index);
                }
                const sectionRect = section.getBoundingClientRect();
                const sectionStyle = frame.contentWindow.getComputedStyle(section);
                model.background = isTransparent(sectionStyle.backgroundColor) ? '#f6f1e7' : toHexColor(sectionStyle.backgroundColor, '#f6f1e7');

                const objects = [];
                this.pptxExtractShapeObjects(frame, section, sectionRect, objects);
                await this.pptxExtractImageObjects(frame, section, sectionRect, objects);
                this.pptxExtractTextObjects(frame, section, sectionRect, objects);

                if (!objects.length) {
                    return this.pptxBuildFallbackSlideModel(snippet, index, model.background);
                }

                model.canvasJSON = { version: fabric.version, objects: objects.map(obj => obj.toObject(FABRIC_EXTRA_PROPS)) };
                model.htmlSnippet = this.pptxBuildSnippetFromJSON(model, index);
                return model;
            } finally {
                frame.remove();
            }
        },

        pptxBuildFallbackSlideModel(snippet = '', index = 0, background = '#f6f1e7') {
            const text = safeText(new DOMParser().parseFromString(`<main>${this.sanitizePptHtmlSnippet(snippet)}</main>`, 'text/html').body.textContent || '');
            const title = this.getPptSlideEditorTitleFromSnippet(snippet, `Slide ${String(index + 1).padStart(2, '0')}`);
            const heading = new fabric.Textbox(title || '새 슬라이드', {
                left: 96,
                top: 92,
                width: 1200,
                fontSize: 76,
                fontWeight: '800',
                fontFamily: 'Pretendard',
                fill: '#111827',
                lineHeight: 1.05,
                id: makeId(),
                notexKind: 'text',
            });
            const body = new fabric.Textbox(text || '내용을 입력하세요.', {
                left: 100,
                top: 250,
                width: 980,
                fontSize: 30,
                fontFamily: 'Pretendard',
                fill: '#334155',
                lineHeight: 1.35,
                id: makeId(),
                notexKind: 'text',
            });
            const model = {
                id: makeId(),
                title,
                sourceSnippet: snippet,
                htmlSnippet: snippet,
                speakerNotes: this.pptxExtractSpeakerNotesFromSnippet(snippet),
                background,
                canvasJSON: { version: fabric.version, objects: [heading.toObject(FABRIC_EXTRA_PROPS), body.toObject(FABRIC_EXTRA_PROPS)] },
            };
            model.htmlSnippet = this.pptxBuildSnippetFromJSON(model, index);
            return model;
        },

        pptxExtractShapeObjects(frame, section, sectionRect, objects) {
            const win = frame.contentWindow;
            const nodes = Array.from(section.querySelectorAll('div,aside,article,section,header,footer,main,figure,ul,ol,li'));
            nodes.forEach(node => {
                if (node === section || node.closest('svg,script,style')) return;
                const rect = node.getBoundingClientRect();
                const style = win.getComputedStyle(node);
                const width = Math.round(rect.width);
                const height = Math.round(rect.height);
                if (width < 18 || height < 14) return;
                if (rect.left < sectionRect.left - 8 || rect.top < sectionRect.top - 8 || rect.left > sectionRect.right || rect.top > sectionRect.bottom) return;
                const fill = isTransparent(style.backgroundColor) ? '' : toHexColor(style.backgroundColor, '');
                const stroke = isTransparent(style.borderTopColor) || px(style.borderTopWidth) <= 0 ? '' : toHexColor(style.borderTopColor, '');
                const hasSurface = Boolean(fill || stroke || !isTransparent(style.boxShadow));
                if (!hasSurface) return;
                const shape = new fabric.Rect({
                    left: Math.round(rect.left - sectionRect.left),
                    top: Math.round(rect.top - sectionRect.top),
                    width,
                    height,
                    fill: fill || 'rgba(255,255,255,0)',
                    stroke: stroke || undefined,
                    strokeWidth: stroke ? Math.max(1, px(style.borderTopWidth, 1)) : 0,
                    rx: px(style.borderTopLeftRadius, 0),
                    ry: px(style.borderTopLeftRadius, 0),
                    opacity: colorAlpha(style.backgroundColor, 1),
                    id: makeId(),
                    notexKind: 'shape',
                    notexName: domLayerName(node) || 'shape',
                });
                if (!objects.some(obj => obj.type === 'rect' && rectsOverlap(objectScaled(obj), objectScaled(shape)))) {
                    objects.push(shape);
                }
            });
        },

        async pptxExtractImageObjects(frame, section, sectionRect, objects) {
            const images = Array.from(section.querySelectorAll('img')).filter(img => img.currentSrc || img.src);
            for (const img of images) {
                const rect = img.getBoundingClientRect();
                if (rect.width < 8 || rect.height < 8) continue;
                const src = img.currentSrc || img.src;
                try {
                    const imageObj = await new Promise((resolve, reject) => {
                        fabric.Image.fromURL(src, resolve, { crossOrigin: 'anonymous' });
                        window.setTimeout(() => reject(new Error('image load timeout')), 1200);
                    });
                    if (!imageObj) continue;
                    imageObj.set({
                        left: Math.round(rect.left - sectionRect.left),
                        top: Math.round(rect.top - sectionRect.top),
                        scaleX: rect.width / Math.max(1, imageObj.width),
                        scaleY: rect.height / Math.max(1, imageObj.height),
                        id: makeId(),
                        src,
                        notexKind: 'image',
                        notexName: domLayerName(img) || img.getAttribute('alt') || 'image',
                        notexFitMode: frame.contentWindow.getComputedStyle(img).objectFit === 'contain' ? 'fit' : 'fill',
                        notexNaturalWidth: imageObj.width || 1,
                        notexNaturalHeight: imageObj.height || 1,
                    });
                    objects.push(imageObj);
                } catch (error) {
                    console.warn('failed to import slide image:', error);
                }
            }
        },

        pptxExtractTextObjects(frame, section, sectionRect, objects) {
            const win = frame.contentWindow;
            const textSelector = 'h1,h2,h3,h4,p,li,span,strong,em,b,small,blockquote,figcaption,dt,dd,th,td,.notex-pptx-text,[data-notex-text]';
            const nodes = Array.from(section.querySelectorAll(textSelector))
                .filter(node => {
                    if (node.closest('svg,script,style,[aria-hidden="true"]')) return false;
                    const text = safeText(node.textContent || '');
                    if (!text || text.length < 2 || !/[A-Za-z가-힣0-9]/.test(text)) return false;
                    const nested = Array.from(node.querySelectorAll(textSelector))
                        .some(child => safeText(child.textContent || '').length >= Math.max(2, text.length * 0.65));
                    return !nested;
                });
            const seen = new Set();
            nodes.forEach(node => {
                const rect = node.getBoundingClientRect();
                const text = safeText(node.textContent || '');
                if (rect.width < 12 || rect.height < 8) return;
                const key = `${Math.round(rect.left)}:${Math.round(rect.top)}:${text}`;
                if (seen.has(key)) return;
                seen.add(key);
                const style = win.getComputedStyle(node);
                const fontSize = clamp(px(style.fontSize, 28), 8, 160);
                const obj = new fabric.Textbox(text, {
                    left: Math.round(rect.left - sectionRect.left),
                    top: Math.round(rect.top - sectionRect.top),
                    width: Math.max(40, Math.round(rect.width + 8)),
                    height: Math.max(20, Math.round(rect.height)),
                    fontFamily: fontFamily(style.fontFamily),
                    fontSize,
                    fontWeight: style.fontWeight || '400',
                    fontStyle: style.fontStyle === 'italic' ? 'italic' : 'normal',
                    underline: String(style.textDecorationLine || '').includes('underline'),
                    fill: toHexColor(style.color, '#111827'),
                    textAlign: style.textAlign === 'start' ? 'left' : (style.textAlign || 'left'),
                    lineHeight: lineHeightValue(style, fontSize),
                    id: makeId(),
                    notexKind: 'text',
                    notexName: domLayerName(node) || node.tagName.toLowerCase(),
                });
                objects.push(obj);
            });
        },

        pptxLoadSlide(index) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !state.slides[index]) return;
            if (Number.isFinite(state.activeIndex) && state.slides[state.activeIndex]) {
                this.pptxPersistActiveSlide();
            }
            state.activeIndex = index;
            const slide = state.slides[index];
            state.suppressCanvasEvents = true;
            state.canvas.clear();
            state.canvas.backgroundColor = slide.background || '#f6f1e7';
            state.canvas.loadFromJSON(slide.canvasJSON || { version: fabric.version, objects: [] }, () => {
                state.canvas.getObjects().forEach(obj => {
                    obj.set({
                        lockScalingFlip: true,
                        borderScaleFactor: 1.2,
                    });
                    if (!obj.id) obj.id = makeId();
                    if (obj.notexMaster) {
                        obj.set({
                            selectable: false,
                            evented: false,
                            lockMovementX: true,
                            lockMovementY: true,
                            lockScalingX: true,
                            lockScalingY: true,
                            lockRotation: true,
                        });
                    }
                });
                state.canvas.renderAll();
                state.suppressCanvasEvents = false;
                state.history = [];
                state.redo = [];
                this.pptxPushHistory();
                this.pptxFitCanvas();
                this.pptxRenderSlideList();
                this.pptxRenderInspector();
                this.pptxUpdateHtmlCode(true);
                this.pptxSyncSpeakerNotesInput();
            });
        },

        pptxPersistActiveSlide() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !state.slides[state.activeIndex]) return;
            this.pptxClearSmartGuides();
            const slide = state.slides[state.activeIndex];
            const notesInput = document.getElementById('pptxSpeakerNotes');
            if (notesInput) slide.speakerNotes = notesInput.value || '';
            slide.background = state.canvas.backgroundColor || '#f6f1e7';
            slide.canvasJSON = state.canvas.toJSON(FABRIC_EXTRA_PROPS);
            slide.htmlSnippet = this.pptxBuildSnippetFromJSON(slide, state.activeIndex);
            slide.title = this.pptxInferSlideTitle(slide, state.activeIndex);
        },

        pptxSyncSpeakerNotesInput() {
            const state = this.pptSlideEditorState;
            const notesInput = document.getElementById('pptxSpeakerNotes');
            if (!state || !notesInput) return;
            notesInput.value = state.slides[state.activeIndex]?.speakerNotes || '';
        },

        pptxInferSlideTitle(slide, index) {
            const objects = slide?.canvasJSON?.objects || [];
            const text = objects.find(obj => String(obj.type || '').includes('text') && safeText(obj.text || ''));
            return safeText(text?.text || '') || `Slide ${String(index + 1).padStart(2, '0')}`;
        },

        pptxBuildSnippetFromJSON(slide, index = 0) {
            const slideNo = String(index + 1).padStart(2, '0');
            const objects = Array.isArray(slide?.canvasJSON?.objects) ? slide.canvasJSON.objects : [];
            const background = slide?.background || '#f6f1e7';
            const body = objects.map((obj, objectIndex) => this.pptxObjectToHtml(obj, objectIndex)).join('\n');
            const notes = safeText(slide?.speakerNotes || '');
            return `<style>
${this.pptxDeckFontFaceCss()}
.slide-${slideNo}{width:1600px;height:900px;position:relative;overflow:hidden;background:${background};color:#111827;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.slide-${slideNo} .notex-pptx-object{position:absolute;box-sizing:border-box;white-space:pre-wrap;overflow:hidden;max-width:none!important;max-height:none!important}
.slide-${slideNo} .notex-pptx-text{word-break:keep-all;overflow-wrap:break-word;white-space:pre-wrap!important}
.slide-${slideNo} .notex-pptx-image{display:block}
</style>
<section class="slide slide-${slideNo}" data-notex-editor="${EDITOR_NAME}" data-notex-slide="${slideNo}">
${body}
${notes ? `<aside class="notex-pptx-notes" data-role="speaker-notes" hidden>${htmlEscape(notes)}</aside>` : ''}
</section>`;
        },

        pptxObjectToHtml(obj, index = 0) {
            if (obj?.visible === false) return '';
            const left = Math.round(obj.left || 0);
            const top = Math.round(obj.top || 0);
            const width = Math.max(1, Math.round((obj.width || 1) * (obj.scaleX || 1)));
            const height = Math.max(1, Math.round((obj.height || 1) * (obj.scaleY || 1)));
            const opacity = Number.isFinite(obj.opacity) ? clamp(obj.opacity, 0, 1) : 1;
            const angle = Number.isFinite(obj.angle) ? obj.angle : 0;
            const transform = angle ? `transform:rotate(${angle}deg);transform-origin:center center;` : '';
            const base = `left:${left}px;top:${top}px;width:${width}px;height:${height}px;opacity:${opacity};${transform}`;
            const type = String(obj.type || '').toLowerCase();
            const layerName = safeText(obj.notexName || objectTitle({ type })) || `object-${index}`;
            const roleName = safeText(obj.notexKind || type) || 'object';
            const attrs = `data-object="${index}" data-layer="${this.escapeHtmlAttribute(layerName)}" data-role="${this.escapeHtmlAttribute(roleName)}"${obj.notexMaster ? ' data-master="true"' : ''}`;

            if (type === 'textbox' || type === 'i-text' || type === 'text') {
                const fontSize = Math.round(obj.fontSize || 28);
                const lineHeight = Number.isFinite(obj.lineHeight) ? obj.lineHeight : 1.2;
                const weight = cssEscape(obj.fontWeight || '400');
                const decorations = [obj.underline ? 'underline' : '', obj.linethrough ? 'line-through' : ''].filter(Boolean).join(' ');
                const decoration = decorations ? `text-decoration:${decorations};` : '';
                const charSpacing = Number(obj.charSpacing || 0) / 1000;
                const spacing = charSpacing ? `letter-spacing:${charSpacing}em;` : '';
                const style = `${base}font-family:"${cssEscape(obj.fontFamily || BUILTIN_FONT_FAMILY)}";font-size:${fontSize}px;line-height:${lineHeight};font-weight:${weight};font-style:${cssEscape(obj.fontStyle || 'normal')};text-align:${cssEscape(obj.textAlign || 'left')};color:${obj.fill || '#111827'};${decoration}${spacing}`;
                return `<div class="notex-pptx-object notex-pptx-text" ${attrs} style="${styleAttr(style)}">${htmlEscape(obj.text || '')}</div>`;
            }
            if (type === 'rect') {
                const strokeWidth = Math.round(obj.strokeWidth || 0);
                const stroke = strokeWidth ? `border:${strokeWidth}px solid ${obj.stroke || '#111827'};` : '';
                const radius = Math.round(obj.rx || obj.ry || 0);
                return `<div class="notex-pptx-object notex-pptx-shape" ${attrs} style="${styleAttr(`${base}background:${obj.fill || 'transparent'};${stroke}border-radius:${radius}px;`)}"></div>`;
            }
            if (type === 'ellipse' || type === 'circle') {
                const strokeWidth = Math.round(obj.strokeWidth || 0);
                const stroke = strokeWidth ? `border:${strokeWidth}px solid ${obj.stroke || '#111827'};` : '';
                return `<div class="notex-pptx-object notex-pptx-shape" ${attrs} style="${styleAttr(`${base}background:${obj.fill || 'transparent'};${stroke}border-radius:999px;`)}"></div>`;
            }
            if (type === 'triangle') {
                const strokeWidth = Math.round(obj.strokeWidth || 0);
                const stroke = strokeWidth ? `filter:drop-shadow(0 0 0 ${obj.stroke || '#111827'});` : '';
                return `<div class="notex-pptx-object notex-pptx-shape" ${attrs} style="${styleAttr(`${base}background:${obj.fill || 'transparent'};clip-path:polygon(50% 0,100% 100%,0 100%);${stroke}`)}"></div>`;
            }
            if (type === 'line') {
                const strokeWidth = Math.max(1, Math.round(obj.strokeWidth || 2));
                const lineBase = `left:${left}px;top:${top}px;opacity:${opacity};${transform}`;
                const stroke = obj.stroke || '#111827';
                if (height > width) {
                    return `<div class="notex-pptx-object notex-pptx-line" ${attrs} style="${styleAttr(`${lineBase}width:0;height:${height}px;border-left:${strokeWidth}px solid ${stroke};`)}"></div>`;
                }
                return `<div class="notex-pptx-object notex-pptx-line" ${attrs} style="${styleAttr(`${lineBase}width:${width}px;height:0;border-top:${strokeWidth}px solid ${stroke};`)}"></div>`;
            }
            if (type === 'image' && obj.src) {
                const fitMode = obj.notexFitMode === 'fit' ? 'contain' : 'cover';
                return `<img class="notex-pptx-object notex-pptx-image" ${attrs} src="${htmlEscape(obj.src)}" alt="" style="${styleAttr(`${base}object-fit:${fitMode};`)}">`;
            }
            if (type === 'group' && Array.isArray(obj.objects)) {
                const children = obj.objects.map((child, childIndex) => {
                    const nested = { ...child, left: (child.left || 0) + width / 2, top: (child.top || 0) + height / 2 };
                    return this.pptxObjectToHtml(nested, `${index}-${childIndex}`);
                }).join('\n');
                return `<div class="notex-pptx-object notex-pptx-group" ${attrs} style="${styleAttr(`${base}overflow:visible;`)}">${children}</div>`;
            }
            return '';
        },

        pptxRenderSlideList() {
            const state = this.pptSlideEditorState;
            const list = document.getElementById('pptxSlideList');
            const count = document.getElementById('pptxSlideCount');
            if (!state || !list) return;
            if (count) count.textContent = String(state.slides.length);

            list.innerHTML = state.slides.map((slide, index) => `
                <button type="button" class="pptx-slide-thumb ${index === state.activeIndex ? 'active' : ''}" data-pptx-slide-index="${index}">
                    <span class="pptx-slide-thumb-no">${String(index + 1).padStart(2, '0')}</span>
                    <span class="pptx-slide-thumb-preview" data-pptx-thumb="${index}"></span>
                    <strong>${this.escapeHtml(slide.title || `Slide ${index + 1}`)}</strong>
                </button>
            `).join('');

            list.querySelectorAll('[data-pptx-slide-index]').forEach(button => {
                button.addEventListener('click', () => {
                    const next = Number(button.dataset.pptxSlideIndex);
                    if (Number.isFinite(next) && next !== state.activeIndex) this.pptxLoadSlide(next);
                });
            });

            list.querySelectorAll('[data-pptx-thumb]').forEach(host => {
                const index = Number(host.dataset.pptxThumb);
                const snippet = this.pptxBuildSnippetFromJSON(state.slides[index], index);
                const frame = document.createElement('iframe');
                frame.setAttribute('sandbox', '');
                frame.srcdoc = this.buildPptHtmlSlideDocument(snippet, index + 1);
                host.innerHTML = '';
                host.appendChild(frame);
            });
        },

        pptxGetSelectedObjects() {
            const canvas = this.pptSlideEditorState?.canvas;
            if (!canvas) return [];
            const objects = canvas.getActiveObjects();
            return objects.length ? objects : (canvas.getActiveObject() ? [canvas.getActiveObject()] : []);
        },

        pptxGetPrimarySelection() {
            return this.pptxGetSelectedObjects()[0] || null;
        },

        pptxIsTextObject(obj) {
            return Boolean(obj && (obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text'));
        },

        pptxIsImageObject(obj) {
            return Boolean(obj && obj.type === 'image');
        },

        pptxApplyTextProp(prop, value) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const objects = this.pptxGetSelectedObjects().filter(obj => this.pptxIsTextObject(obj));
            if (!objects.length) return;
            objects.forEach(obj => {
                if (prop === 'fontSize') {
                    const size = Number(value);
                    if (!Number.isFinite(size)) return;
                    obj.set({ fontSize: clamp(size, 6, 180) });
                } else if (prop === 'lineHeight') {
                    const next = Number(value);
                    if (!Number.isFinite(next)) return;
                    obj.set({ lineHeight: clamp(next, 0.8, 2.6) });
                } else if (prop === 'charSpacing') {
                    const next = Number(value);
                    if (!Number.isFinite(next)) return;
                    obj.set({ charSpacing: clamp(next, -200, 800) });
                } else {
                    obj.set(prop, value);
                }
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxSyncRibbonControls();
        },

        pptxApplyObjectProp(prop, value, options = {}) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const objects = this.pptxGetSelectedObjects().filter(obj => {
                if (!options.shapesOnly) return true;
                return obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'circle' || obj.type === 'triangle' || obj.type === 'line';
            });
            if (!objects.length) return;
            objects.forEach(obj => {
                obj.set(prop, value);
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxSyncRibbonControls();
        },

        pptxSnapObject(obj, options = {}) {
            const state = this.pptSlideEditorState;
            if (!state?.snapToGrid || !obj) return;
            const grid = clamp(Number(state.gridSize) || 20, 4, 100);
            const snap = value => Math.round((value || 0) / grid) * grid;
            const next = {};
            if (!options.skipX) next.left = snap(obj.left);
            if (!options.skipY) next.top = snap(obj.top);
            obj.set(next);
        },

        pptxHandleObjectMoving(obj) {
            const snapped = this.pptxApplySmartGuides(obj);
            this.pptxSnapObject(obj, { skipX: snapped.x, skipY: snapped.y });
        },

        pptxActiveSelectionSet() {
            const active = this.pptSlideEditorState?.canvas?.getActiveObject();
            if (active?.type !== 'activeSelection' || typeof active.forEachObject !== 'function') {
                return new Set(active ? [active] : []);
            }
            const selected = new Set([active]);
            active.forEachObject(obj => selected.add(obj));
            return selected;
        },

        pptxObjectRect(obj) {
            const rect = obj?.getBoundingRect?.(true, true);
            if (!rect) return null;
            return {
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                right: rect.left + rect.width,
                bottom: rect.top + rect.height,
                centerX: rect.left + rect.width / 2,
                centerY: rect.top + rect.height / 2,
            };
        },

        pptxApplySmartGuides(obj) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !state.smartGuides || !obj) {
                this.pptxClearSmartGuides();
                return { x: false, y: false };
            }

            const rect = this.pptxObjectRect(obj);
            if (!rect) return { x: false, y: false };
            const threshold = 7;
            const selected = this.pptxActiveSelectionSet();
            const verticalCandidates = [
                { value: 0, label: '슬라이드 왼쪽' },
                { value: SLIDE_W / 2, label: '슬라이드 중앙' },
                { value: SLIDE_W, label: '슬라이드 오른쪽' },
            ];
            const horizontalCandidates = [
                { value: 0, label: '슬라이드 위쪽' },
                { value: SLIDE_H / 2, label: '슬라이드 중간' },
                { value: SLIDE_H, label: '슬라이드 아래쪽' },
            ];

            state.canvas.getObjects().forEach(candidate => {
                if (!candidate || candidate.notexKind === 'guide' || selected.has(candidate)) return;
                const candidateRect = this.pptxObjectRect(candidate);
                if (!candidateRect) return;
                verticalCandidates.push({ value: candidateRect.left, label: objectTitle(candidate) });
                verticalCandidates.push({ value: candidateRect.centerX, label: objectTitle(candidate) });
                verticalCandidates.push({ value: candidateRect.right, label: objectTitle(candidate) });
                horizontalCandidates.push({ value: candidateRect.top, label: objectTitle(candidate) });
                horizontalCandidates.push({ value: candidateRect.centerY, label: objectTitle(candidate) });
                horizontalCandidates.push({ value: candidateRect.bottom, label: objectTitle(candidate) });
            });

            const verticalPoints = [
                { value: rect.left, adjust: delta => ({ left: (obj.left || 0) + delta }) },
                { value: rect.centerX, adjust: delta => ({ left: (obj.left || 0) + delta }) },
                { value: rect.right, adjust: delta => ({ left: (obj.left || 0) + delta }) },
            ];
            const horizontalPoints = [
                { value: rect.top, adjust: delta => ({ top: (obj.top || 0) + delta }) },
                { value: rect.centerY, adjust: delta => ({ top: (obj.top || 0) + delta }) },
                { value: rect.bottom, adjust: delta => ({ top: (obj.top || 0) + delta }) },
            ];

            const findMatch = (points, candidates) => {
                let best = null;
                points.forEach(point => {
                    candidates.forEach(candidate => {
                        const delta = candidate.value - point.value;
                        const distance = Math.abs(delta);
                        if (distance <= threshold && (!best || distance < best.distance)) {
                            best = { point, candidate, delta, distance };
                        }
                    });
                });
                return best;
            };

            const vMatch = findMatch(verticalPoints, verticalCandidates);
            const hMatch = findMatch(horizontalPoints, horizontalCandidates);
            const guideLines = [];
            if (vMatch) {
                obj.set(vMatch.point.adjust(vMatch.delta));
                guideLines.push({ axis: 'x', value: vMatch.candidate.value });
            }
            if (hMatch) {
                obj.set(hMatch.point.adjust(hMatch.delta));
                guideLines.push({ axis: 'y', value: hMatch.candidate.value });
            }
            obj.setCoords();
            this.pptxShowSmartGuides(guideLines);
            return { x: Boolean(vMatch), y: Boolean(hMatch) };
        },

        pptxShowSmartGuides(guides = []) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            this.pptxClearSmartGuides();
            if (!guides.length) return;

            state.suppressCanvasEvents = true;
            state.guideLines = guides.map(guide => {
                const coords = guide.axis === 'x'
                    ? [guide.value, 0, guide.value, SLIDE_H]
                    : [0, guide.value, SLIDE_W, guide.value];
                const line = new fabric.Line(coords, {
                    stroke: '#2563eb',
                    strokeWidth: 1.5,
                    strokeDashArray: [8, 6],
                    selectable: false,
                    evented: false,
                    excludeFromExport: true,
                    objectCaching: false,
                    notexKind: 'guide',
                    notexName: 'smart guide',
                });
                state.canvas.add(line);
                line.bringToFront();
                return line;
            });
            state.suppressCanvasEvents = false;
            state.canvas.requestRenderAll();
        },

        pptxClearSmartGuides() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !state.guideLines?.length) return;
            state.suppressCanvasEvents = true;
            state.guideLines.forEach(line => state.canvas.remove(line));
            state.guideLines = [];
            state.suppressCanvasEvents = false;
            state.canvas.requestRenderAll();
        },

        pptxNudgeSelection(key, amount = 1) {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects();
            if (!state?.canvas || !objects.length) return;
            const delta = {
                ArrowLeft: [-amount, 0],
                ArrowRight: [amount, 0],
                ArrowUp: [0, -amount],
                ArrowDown: [0, amount],
            }[key];
            if (!delta) return;
            objects.forEach(obj => {
                obj.set({ left: (obj.left || 0) + delta[0], top: (obj.top || 0) + delta[1] });
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxToggleTextStyle(prop, value) {
            this.pptxApplyTextProp(prop, value);
        },

        pptxSyncRibbonControls() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const obj = this.pptxGetPrimarySelection();
            const textObj = this.pptxIsTextObject(obj) ? obj : null;
            const shapeObj = obj && (obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'circle' || obj.type === 'triangle' || obj.type === 'line') ? obj : null;

            this.pptxRenderFontOptions(textObj?.fontFamily || document.getElementById('pptxFontFamily')?.value || BUILTIN_FONT_FAMILY);
            const fontSize = document.getElementById('pptxFontSize');
            const lineHeight = document.getElementById('pptxLineHeight');
            const charSpacing = document.getElementById('pptxCharSpacing');
            const textColor = document.getElementById('pptxTextColor');
            const fillColor = document.getElementById('pptxFillColor');
            const strokeColor = document.getElementById('pptxStrokeColor');
            if (fontSize && textObj) fontSize.value = String(Math.round(textObj.fontSize || 34));
            if (lineHeight && textObj) lineHeight.value = String(Number(textObj.lineHeight || 1.2).toFixed(2));
            if (charSpacing && textObj) charSpacing.value = String(Math.round(textObj.charSpacing || 0));
            if (textColor && textObj) textColor.value = toHexColor(textObj.fill, '#111827');
            if (fillColor && shapeObj && shapeObj.type !== 'line') fillColor.value = toHexColor(shapeObj.fill, '#ffffff');
            if (strokeColor && shapeObj) strokeColor.value = toHexColor(shapeObj.stroke, '#111827');

            const bold = document.getElementById('pptxBold');
            const italic = document.getElementById('pptxItalic');
            const underline = document.getElementById('pptxUnderline');
            const strike = document.getElementById('pptxStrike');
            bold?.classList.toggle('active', Boolean(textObj && ['700', '800', '900', 'bold'].includes(String(textObj.fontWeight))));
            italic?.classList.toggle('active', Boolean(textObj && textObj.fontStyle === 'italic'));
            underline?.classList.toggle('active', Boolean(textObj && textObj.underline));
            strike?.classList.toggle('active', Boolean(textObj && textObj.linethrough));
            document.querySelectorAll('[data-pptx-align]').forEach(button => {
                button.classList.toggle('active', Boolean(textObj && textObj.textAlign === button.dataset.pptxAlign));
            });
        },

        pptxRenderInspector() {
            const state = this.pptSlideEditorState;
            const host = document.getElementById('pptxObjectInspector');
            const label = document.getElementById('pptxSelectionLabel');
            if (!state?.canvas || !host) return;
            const obj = state.canvas.getActiveObject();
            if (label) label.textContent = objectTitle(obj);
            this.pptxSyncRibbonControls();

            if (!obj) {
                const brand = state.brandKit || this.pptxDefaultBrandKit();
                const presets = this.pptxBrandPresets();
                host.innerHTML = `
                    <h4>슬라이드</h4>
                    <div class="pptx-field-grid">
                        <label class="pptx-field pptx-field-full">
                            배경색
                            <input type="color" data-pptx-prop="background" value="${toHexColor(state.canvas.backgroundColor, '#f6f1e7')}">
                        </label>
                    </div>
                    <div class="pptx-inspector-divider"></div>
                    <h4>브랜드 키트</h4>
                    <div class="pptx-brand-presets">
                        ${Object.entries(presets).map(([key, preset]) => `<button type="button" class="pptx-brand-preset" data-pptx-brand-preset="${key}"><span style="background:${preset.background}"></span><span style="background:${preset.accent}"></span>${this.escapeHtml(preset.label)}</button>`).join('')}
                    </div>
                    <div class="pptx-field-grid">
                        <label class="pptx-field">배경<input type="color" id="pptxBrandBackground" value="${toHexColor(brand.background, '#f6f1e7')}"></label>
                        <label class="pptx-field">본문<input type="color" id="pptxBrandInk" value="${toHexColor(brand.ink, '#18130f')}"></label>
                        <label class="pptx-field">강조<input type="color" id="pptxBrandAccent" value="${toHexColor(brand.accent, '#a9040b')}"></label>
                        <label class="pptx-field">표면<input type="color" id="pptxBrandSurface" value="${toHexColor(brand.surface, '#ffffff')}"></label>
                        <label class="pptx-field pptx-field-full">글꼴<select id="pptxBrandFont">
                            ${this.pptxFontList().map(font => `<option value="${this.escapeHtmlAttribute(font)}" ${font === brand.font ? 'selected' : ''}>${this.escapeHtml(font)}</option>`).join('')}
                        </select></label>
                    </div>
                    <div class="pptx-button-row">
                        <button type="button" class="btn-secondary btn-sm" data-pptx-brand-apply="slide">현재 슬라이드</button>
                        <button type="button" class="btn-secondary btn-sm" data-pptx-brand-apply="deck">전체 덱</button>
                    </div>
                `;
                host.querySelector('[data-pptx-prop="background"]')?.addEventListener('input', event => {
                    state.canvas.backgroundColor = event.target.value;
                    state.canvas.renderAll();
                    this.pptxMarkDirty();
                    this.pptxScheduleSync();
                });
                host.querySelectorAll('[data-pptx-brand-preset]').forEach(button => {
                    button.addEventListener('click', () => this.pptxApplyBrandPreset(button.dataset.pptxBrandPreset));
                });
                host.querySelectorAll('[data-pptx-brand-apply]').forEach(button => {
                    button.addEventListener('click', () => this.pptxApplyBrandKit(button.dataset.pptxBrandApply));
                });
                this.pptxRenderLayerPanel();
                return;
            }

            const scaled = objectScaled(obj);
            const isText = obj.type === 'textbox' || obj.type === 'i-text' || obj.type === 'text';
            const isShape = obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'circle' || obj.type === 'triangle';
            const isImage = this.pptxIsImageObject(obj);
            host.innerHTML = `
                <h4>${this.escapeHtml(objectTitle(obj))}</h4>
                <div class="pptx-field-grid">
                    <label class="pptx-field pptx-field-full">레이어 이름<input type="text" data-pptx-prop="notexName" value="${this.escapeHtmlAttribute(obj.notexName || '')}"></label>
                    <label class="pptx-field">X<input type="number" data-pptx-prop="left" value="${scaled.left}"></label>
                    <label class="pptx-field">Y<input type="number" data-pptx-prop="top" value="${scaled.top}"></label>
                    <label class="pptx-field">W<input type="number" data-pptx-prop="width" value="${scaled.width}"></label>
                    <label class="pptx-field">H<input type="number" data-pptx-prop="height" value="${scaled.height}"></label>
                    <label class="pptx-field">회전<input type="number" data-pptx-prop="angle" value="${Math.round(obj.angle || 0)}"></label>
                    <label class="pptx-field">투명도<input type="number" min="0" max="100" data-pptx-prop="opacity" value="${Math.round((obj.opacity ?? 1) * 100)}"></label>
                    ${isText ? `
                        <label class="pptx-field pptx-field-full">텍스트<textarea data-pptx-prop="text">${this.escapeHtml(obj.text || '')}</textarea></label>
                        <label class="pptx-field pptx-field-full">글꼴<select data-pptx-prop="fontFamily">
                            ${this.pptxFontList().map(font => `<option value="${this.escapeHtmlAttribute(font)}" ${obj.fontFamily === font ? 'selected' : ''}>${this.escapeHtml(font)}</option>`).join('')}
                        </select></label>
                        <label class="pptx-field">글자 크기<input type="number" data-pptx-prop="fontSize" value="${Math.round(obj.fontSize || 28)}"></label>
                        <label class="pptx-field">색상<input type="color" data-pptx-prop="fill" value="${toHexColor(obj.fill, '#111827')}"></label>
                        <label class="pptx-field">굵기<select data-pptx-prop="fontWeight">
                            <option value="400" ${String(obj.fontWeight) === '400' ? 'selected' : ''}>Regular</option>
                            <option value="600" ${String(obj.fontWeight) === '600' ? 'selected' : ''}>SemiBold</option>
                            <option value="700" ${String(obj.fontWeight) === '700' ? 'selected' : ''}>Bold</option>
                            <option value="800" ${String(obj.fontWeight) === '800' || String(obj.fontWeight) === 'bold' ? 'selected' : ''}>ExtraBold</option>
                        </select></label>
                        <label class="pptx-field">스타일<select data-pptx-prop="fontStyle">
                            <option value="normal" ${obj.fontStyle !== 'italic' ? 'selected' : ''}>Normal</option>
                            <option value="italic" ${obj.fontStyle === 'italic' ? 'selected' : ''}>Italic</option>
                        </select></label>
                        <label class="pptx-field">정렬<select data-pptx-prop="textAlign">
                            ${['left', 'center', 'right', 'justify'].map(value => `<option value="${value}" ${obj.textAlign === value ? 'selected' : ''}>${value}</option>`).join('')}
                        </select></label>
                        <label class="pptx-field">밑줄<select data-pptx-prop="underline">
                            <option value="false" ${!obj.underline ? 'selected' : ''}>없음</option>
                            <option value="true" ${obj.underline ? 'selected' : ''}>적용</option>
                        </select></label>
                        <label class="pptx-field">취소선<select data-pptx-prop="linethrough">
                            <option value="false" ${!obj.linethrough ? 'selected' : ''}>없음</option>
                            <option value="true" ${obj.linethrough ? 'selected' : ''}>적용</option>
                        </select></label>
                        <label class="pptx-field">줄 간격<input type="number" min="0.8" max="2.6" step="0.05" data-pptx-prop="lineHeight" value="${Number(obj.lineHeight || 1.2).toFixed(2)}"></label>
                        <label class="pptx-field">자간<input type="number" min="-200" max="800" step="10" data-pptx-prop="charSpacing" value="${Math.round(obj.charSpacing || 0)}"></label>
                    ` : ''}
                    ${isShape ? `
                        <label class="pptx-field">채우기<input type="color" data-pptx-prop="fill" value="${toHexColor(obj.fill, '#ffffff')}"></label>
                        <label class="pptx-field">선 색<input type="color" data-pptx-prop="stroke" value="${toHexColor(obj.stroke, '#111827')}"></label>
                        <label class="pptx-field">선 굵기<input type="number" min="0" data-pptx-prop="strokeWidth" value="${Math.round(obj.strokeWidth || 0)}"></label>
                        ${obj.type === 'rect' ? `<label class="pptx-field">모서리<input type="number" min="0" data-pptx-prop="rx" value="${Math.round(obj.rx || 0)}"></label>` : ''}
                    ` : ''}
                    ${isImage ? `
                        <div class="pptx-button-row pptx-field-full">
                            <button type="button" class="btn-secondary btn-sm" id="pptxReplaceImageSelection">그림 바꾸기</button>
                            <button type="button" class="btn-secondary btn-sm" id="pptxImageFillSelection">채우기</button>
                            <button type="button" class="btn-secondary btn-sm" id="pptxImageFitSelection">맞춤</button>
                        </div>
                    ` : ''}
                </div>
            `;

            host.querySelectorAll('[data-pptx-prop]').forEach(input => {
                input.addEventListener('input', () => this.pptxApplyInspectorProp(input.dataset.pptxProp, input.value));
                input.addEventListener('change', () => this.pptxPushHistory());
            });
            host.querySelector('#pptxReplaceImageSelection')?.addEventListener('click', () => this.pptxRequestImageFile('replace'));
            host.querySelector('#pptxImageFillSelection')?.addEventListener('click', () => this.pptxSetSelectedImageFitMode('fill'));
            host.querySelector('#pptxImageFitSelection')?.addEventListener('click', () => this.pptxSetSelectedImageFitMode('fit'));
            this.pptxRenderLayerPanel();
        },

        pptxLayerLabel(obj, index) {
            const text = this.pptxIsTextObject(obj) ? safeText(obj.text || '') : '';
            const name = safeText(obj?.notexName || '');
            const prefix = obj?.notexMaster ? 'M ' : '';
            if (text) return `${prefix}${index + 1}. ${text.slice(0, 28)}`;
            return `${prefix}${index + 1}. ${name || objectTitle(obj)}`;
        },

        pptxRenderLayerPanel() {
            const state = this.pptSlideEditorState;
            const host = document.getElementById('pptxLayerList');
            if (!state?.canvas || !host) return;
            const active = state.canvas.getActiveObject();
            const objects = state.canvas.getObjects()
                .map((obj, index) => ({ obj, index }))
                .filter(item => item.obj?.notexKind !== 'guide');
            host.innerHTML = objects.length ? objects.map(({ obj, index }) => {
                const activeClass = obj === active || (active?.type === 'activeSelection' && active.contains?.(obj)) ? 'active' : '';
                return `
                    <div class="pptx-layer-row ${activeClass}" data-pptx-layer-row="${index}">
                        <button type="button" class="pptx-layer-select" data-pptx-layer-select="${index}" title="${this.escapeHtmlAttribute(this.pptxLayerLabel(obj, index))}">${this.escapeHtml(this.pptxLayerLabel(obj, index))}</button>
                        <button type="button" class="pptx-layer-mini" data-pptx-layer-visible="${index}" title="표시">${obj.visible === false ? '숨' : '봄'}</button>
                        <button type="button" class="pptx-layer-mini" data-pptx-layer-lock="${index}" title="잠금">${obj.selectable === false ? '잠' : '열'}</button>
                    </div>
                `;
            }).reverse().join('') : '<div class="op-empty-text-fields">개체가 없습니다</div>';

            host.querySelectorAll('[data-pptx-layer-select]').forEach(button => {
                button.addEventListener('click', () => this.pptxSelectLayer(Number(button.dataset.pptxLayerSelect)));
            });
            host.querySelectorAll('[data-pptx-layer-visible]').forEach(button => {
                button.addEventListener('click', () => this.pptxToggleLayerVisible(Number(button.dataset.pptxLayerVisible)));
            });
            host.querySelectorAll('[data-pptx-layer-lock]').forEach(button => {
                button.addEventListener('click', () => this.pptxToggleLayerLock(Number(button.dataset.pptxLayerLock)));
            });
        },

        pptxSelectLayer(index) {
            const state = this.pptSlideEditorState;
            const obj = state?.canvas?.item(index);
            if (!state?.canvas || !obj) return;
            if (obj.notexMaster) {
                this.showWarn('마스터 개체는 잠겨 있습니다. 새 마스터를 적용하려면 개체를 선택해 마스터 적용을 다시 누르세요');
                return;
            }
            obj.set({ selectable: true, evented: true, visible: obj.visible !== false });
            state.canvas.setActiveObject(obj);
            state.canvas.requestRenderAll();
            this.pptxRenderInspector();
        },

        pptxToggleLayerVisible(index) {
            const state = this.pptSlideEditorState;
            const obj = state?.canvas?.item(index);
            if (!state?.canvas || !obj) return;
            obj.set({ visible: obj.visible === false });
            state.canvas.discardActiveObject();
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxToggleLayerLock(index) {
            const state = this.pptSlideEditorState;
            const obj = state?.canvas?.item(index);
            if (!state?.canvas || !obj) return;
            const locked = obj.selectable !== false;
            obj.set({ selectable: !locked, evented: !locked, lockMovementX: locked, lockMovementY: locked, lockScalingX: locked, lockScalingY: locked, lockRotation: locked });
            state.canvas.discardActiveObject();
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxApplyInspectorProp(prop, value) {
            const state = this.pptSlideEditorState;
            const obj = state?.canvas?.getActiveObject();
            if (!obj) return;
            const numeric = ['left', 'top', 'width', 'height', 'angle', 'opacity', 'fontSize', 'strokeWidth', 'rx', 'lineHeight', 'charSpacing'].includes(prop);
            const n = Number(value);
            if (numeric && !Number.isFinite(n)) return;
            if (prop === 'width') {
                obj.set({ scaleX: n / Math.max(1, obj.width || 1) });
            } else if (prop === 'height') {
                obj.set({ scaleY: n / Math.max(1, obj.height || 1) });
            } else if (prop === 'opacity') {
                obj.set({ opacity: clamp(n / 100, 0, 1) });
            } else if (prop === 'rx') {
                obj.set({ rx: Math.max(0, n), ry: Math.max(0, n) });
            } else if (prop === 'underline') {
                obj.set({ underline: value === true || value === 'true' });
            } else if (prop === 'linethrough') {
                obj.set({ linethrough: value === true || value === 'true' });
            } else if (prop === 'lineHeight') {
                obj.set({ lineHeight: clamp(n, 0.8, 2.6) });
            } else if (prop === 'charSpacing') {
                obj.set({ charSpacing: clamp(n, -200, 800) });
            } else if (numeric) {
                obj.set(prop, n);
            } else {
                obj.set(prop, value);
            }
            obj.setCoords();
            state.canvas.requestRenderAll();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxElementPresets() {
            return [
                { id: 'briefing-masthead', category: '공통', label: '브리핑 머리글' },
                { id: 'classification-chip', category: '공통', label: '보안/분류 배지' },
                { id: 'decision-badge', category: '판단', label: '지휘관 판단 배지' },
                { id: 'source-footer', category: '공통', label: '출처 꼬리' },
                { id: 'approval-strip', category: '공문', label: '결재/검토 띠' },
                { id: 'agenda-rail', category: '보고', label: '현황-판단-조치 레일' },
                { id: 'metric-callout', category: '수치', label: '대형 수치 강조' },
                { id: 'issue-action-table', category: '보고', label: '이슈/조치 표' },
                { id: 'comparison-ledger', category: '분석', label: '비교 장부' },
                { id: 'timeline-rail', category: '일정', label: '추진 일정 레일' },
                { id: 'schedule-block', category: '계획', label: '행사/훈련 일정표' },
                { id: 'command-chain', category: '군', label: '지휘·보고 체계' },
                { id: 'org-node-cluster', category: '조직', label: '편제/TF 노드' },
                { id: 'risk-matrix', category: '위험', label: '위험도 매트릭스' },
                { id: 'operation-map-frame', category: '작전', label: '작전/현장 위치 프레임' },
                { id: 'status-chip-row', category: '상태', label: '상태 칩 행' },
                { id: 'evidence-stack', category: '근거', label: '증빙 문서 묶음' },
                { id: 'conclusion-panel', category: '결론', label: '결론/요청사항 패널' },
            ];
        },

        pptxElementFactories(brand = this.pptxDefaultBrandKit()) {
            const font = brand.font || BUILTIN_FONT_FAMILY;
            const ink = brand.ink || '#18130f';
            const accent = brand.accent || '#a9040b';
            const surface = brand.surface || '#fffaf0';
            const muted = '#64748b';
            const pale = '#f8fafc';
            const lineColor = '#cbd5e1';
            const text = (value, left, top, width, options = {}) => new fabric.Textbox(value, {
                left, top, width,
                fontFamily: font,
                fontSize: 28,
                fill: ink,
                lineHeight: 1.18,
                id: makeId(),
                notexKind: 'text',
                notexName: options.notexName || 'text',
                ...options,
            });
            const rect = (left, top, width, height, options = {}) => new fabric.Rect({
                left, top, width, height,
                rx: 8,
                ry: 8,
                fill: surface,
                stroke: lineColor,
                strokeWidth: 2,
                id: makeId(),
                notexKind: 'shape',
                notexName: options.notexName || 'shape',
                ...options,
            });
            const line = (x1, y1, x2, y2, options = {}) => new fabric.Line([x1, y1, x2, y2], {
                stroke: options.stroke || accent,
                strokeWidth: options.strokeWidth || 3,
                id: makeId(),
                notexKind: 'line',
                notexName: options.notexName || 'line',
                ...options,
            });
            const dot = (left, top, radius, options = {}) => new fabric.Ellipse({
                left,
                top,
                rx: radius,
                ry: radius,
                fill: options.fill || accent,
                stroke: options.stroke || accent,
                strokeWidth: options.strokeWidth ?? 0,
                id: makeId(),
                notexKind: 'shape',
                notexName: options.notexName || 'dot',
                ...options,
            });
            const arrowRight = (x1, y, x2, options = {}) => [
                line(x1, y, x2 - 24, y, { stroke: options.stroke || accent, strokeWidth: options.strokeWidth || 4, notexName: options.notexName || 'arrow-line' }),
                new fabric.Triangle({
                    left: x2 - 26,
                    top: y - 15,
                    width: 30,
                    height: 30,
                    angle: 90,
                    fill: options.stroke || accent,
                    stroke: options.stroke || accent,
                    strokeWidth: 0,
                    id: makeId(),
                    notexKind: 'shape',
                    notexName: options.notexName || 'arrow-head',
                }),
            ];
            const tableGrid = (left, top, colWidths, rowHeights, options = {}) => {
                const objects = [];
                let y = top;
                rowHeights.forEach((height, rowIndex) => {
                    let x = left;
                    colWidths.forEach((width, colIndex) => {
                        objects.push(rect(x, y, width, height, {
                            rx: rowIndex === 0 ? 5 : 0,
                            ry: rowIndex === 0 ? 5 : 0,
                            fill: rowIndex === 0 ? (options.headerFill || accent) : (options.fill || surface),
                            stroke: options.stroke || lineColor,
                            strokeWidth: 1.5,
                            notexName: `table-cell-${rowIndex}-${colIndex}`,
                        }));
                        x += width;
                    });
                    y += height;
                });
                return objects;
            };

            return {
                'briefing-masthead': () => [
                    line(72, 58, 1528, 58, { stroke: accent, strokeWidth: 5, notexName: 'briefing-top-rail' }),
                    text('전략 브리핑', 72, 28, 360, { fontSize: 21, fontWeight: '800', fill: ink, notexName: 'briefing-label' }),
                    rect(1180, 24, 168, 42, { fill: '#f1f5f9', stroke: lineColor, strokeWidth: 1.5, notexName: 'classification-chip' }),
                    text('대외주의', 1205, 33, 116, { fontSize: 19, fontWeight: '800', textAlign: 'center', fill: ink, notexName: 'classification-text' }),
                    text('01 / 10', 1370, 28, 158, { fontSize: 24, fontWeight: '900', textAlign: 'right', fill: accent, notexName: 'page-number' }),
                ],
                'classification-chip': () => [
                    rect(1130, 104, 260, 58, { fill: '#f1f5f9', stroke: accent, strokeWidth: 2, notexName: 'classification-chip' }),
                    text('대외주의', 1154, 119, 212, { fontSize: 24, fontWeight: '900', textAlign: 'center', fill: ink, notexName: 'classification-label' }),
                ],
                'decision-badge': () => [
                    rect(1050, 118, 340, 108, { fill: '#fff7ed', stroke: accent, strokeWidth: 2.5, rx: 6, ry: 6, notexName: 'decision-badge' }),
                    text('전술 판단', 1080, 138, 150, { fontSize: 20, fontWeight: '800', fill: muted, notexName: 'decision-kicker' }),
                    text('확정', 1080, 168, 240, { fontSize: 42, fontWeight: '900', fill: accent, notexName: 'decision-status' }),
                ],
                'source-footer': () => [
                    line(76, 792, 1524, 792, { stroke: lineColor, strokeWidth: 2, notexName: 'source-footer-line' }),
                    text('자료 출처: 원문 자료 기준', 76, 814, 640, { fontSize: 18, fill: muted, notexName: 'source-footer-left' }),
                    text('작성부서 / 기준일: 확인 필요', 1050, 814, 474, { fontSize: 18, textAlign: 'right', fill: muted, notexName: 'source-footer-right' }),
                ],
                'approval-strip': () => {
                    const widths = [120, 120, 120, 120];
                    const objects = tableGrid(1030, 82, widths, [38, 58], { headerFill: '#e2e8f0', fill: '#ffffff' });
                    ['작성', '검토', '승인', '결재'].forEach((label, index) => {
                        objects.push(text(label, 1030 + index * 120, 92, 120, { fontSize: 17, fontWeight: '800', textAlign: 'center', fill: ink, notexName: `approval-head-${index}` }));
                        objects.push(text('확인', 1030 + index * 120, 134, 120, { fontSize: 18, textAlign: 'center', fill: muted, notexName: `approval-body-${index}` }));
                    });
                    return objects;
                },
                'agenda-rail': () => {
                    const objects = [line(118, 180, 118, 650, { stroke: accent, strokeWidth: 4, notexName: 'agenda-rail' })];
                    ['현황', '판단', '조치', '향후 계획'].forEach((label, index) => {
                        const y = 188 + index * 112;
                        objects.push(dot(101, y + 6, 17, { fill: index === 1 ? accent : '#ffffff', stroke: accent, strokeWidth: 4, notexName: `agenda-dot-${index}` }));
                        objects.push(text(String(index + 1).padStart(2, '0'), 146, y, 58, { fontSize: 20, fontWeight: '900', fill: accent, notexName: `agenda-number-${index}` }));
                        objects.push(text(label, 206, y - 4, 260, { fontSize: 31, fontWeight: '800', fill: ink, notexName: `agenda-label-${index}` }));
                    });
                    return objects;
                },
                'metric-callout': () => [
                    text('35만', 150, 186, 430, { fontSize: 118, fontWeight: '900', fill: accent, notexName: 'metric-value' }),
                    text('현역 병력 기준', 168, 318, 360, { fontSize: 31, fontWeight: '800', fill: ink, notexName: 'metric-label' }),
                    line(170, 384, 560, 384, { stroke: accent, strokeWidth: 6, notexName: 'metric-rule' }),
                    text('자료 기준일과 산정 범위를 함께 표기합니다.', 170, 414, 540, { fontSize: 22, fill: muted, lineHeight: 1.35, notexName: 'metric-note' }),
                ],
                'issue-action-table': () => {
                    const left = 150;
                    const top = 220;
                    const widths = [260, 330, 330, 260];
                    const heights = [58, 84, 84, 84];
                    const objects = tableGrid(left, top, widths, heights, { headerFill: accent, fill: '#ffffff' });
                    const headers = ['이슈', '판단', '조치', '담당/기한'];
                    const rows = [
                        ['현황', '핵심 제한사항', '우선 조치', '담당 / D+1'],
                        ['위험', '영향도 검토', '보완 대책', '담당 / D+3'],
                        ['후속', '보고 필요', '추가 확인', '담당 / 확인'],
                    ];
                    headers.forEach((label, col) => objects.push(text(label, left + widths.slice(0, col).reduce((a, b) => a + b, 0) + 16, top + 15, widths[col] - 32, { fontSize: 22, fontWeight: '900', fill: '#ffffff', notexName: `issue-header-${col}` })));
                    rows.forEach((row, rowIndex) => row.forEach((value, col) => {
                        objects.push(text(value, left + widths.slice(0, col).reduce((a, b) => a + b, 0) + 16, top + heights[0] + rowIndex * 84 + 24, widths[col] - 32, { fontSize: 23, fontWeight: col === 0 ? '800' : '500', fill: col === 0 ? accent : ink, notexName: `issue-cell-${rowIndex}-${col}` }));
                    }));
                    return objects;
                },
                'comparison-ledger': () => {
                    const objects = [
                        rect(140, 190, 610, 460, { fill: '#ffffff', stroke: lineColor, notexName: 'comparison-left-panel' }),
                        rect(850, 190, 610, 460, { fill: '#ffffff', stroke: lineColor, notexName: 'comparison-right-panel' }),
                        rect(140, 190, 610, 72, { fill: accent, stroke: accent, rx: 8, ry: 8, notexName: 'comparison-left-head' }),
                        rect(850, 190, 610, 72, { fill: '#334155', stroke: '#334155', rx: 8, ry: 8, notexName: 'comparison-right-head' }),
                        text('현황 / 대안 A', 172, 208, 540, { fontSize: 28, fontWeight: '900', fill: '#ffffff', notexName: 'comparison-left-title' }),
                        text('대안 B / 상대', 882, 208, 540, { fontSize: 28, fontWeight: '900', fill: '#ffffff', notexName: 'comparison-right-title' }),
                    ];
                    ['강점', '제한', '조치'].forEach((label, i) => {
                        objects.push(text(label, 174, 304 + i * 92, 110, { fontSize: 22, fontWeight: '900', fill: accent, notexName: `comparison-left-label-${i}` }));
                        objects.push(text('내용 입력', 300, 304 + i * 92, 380, { fontSize: 24, fill: ink, notexName: `comparison-left-copy-${i}` }));
                        objects.push(text(label, 884, 304 + i * 92, 110, { fontSize: 22, fontWeight: '900', fill: '#334155', notexName: `comparison-right-label-${i}` }));
                        objects.push(text('내용 입력', 1010, 304 + i * 92, 380, { fontSize: 24, fill: ink, notexName: `comparison-right-copy-${i}` }));
                    });
                    return objects;
                },
                'timeline-rail': () => {
                    const objects = [line(190, 430, 1390, 430, { stroke: lineColor, strokeWidth: 5, notexName: 'timeline-line' })];
                    ['준비', '검토', '시행', '점검', '보고'].forEach((label, index) => {
                        const x = 190 + index * 300;
                        objects.push(dot(x - 18, 412, 18, { fill: index === 2 ? accent : '#ffffff', stroke: accent, strokeWidth: 4, notexName: `timeline-dot-${index}` }));
                        objects.push(text(`D+${index}`, x - 44, 350, 88, { fontSize: 21, fontWeight: '900', textAlign: 'center', fill: accent, notexName: `timeline-date-${index}` }));
                        objects.push(text(label, x - 72, 468, 144, { fontSize: 27, fontWeight: '800', textAlign: 'center', fill: ink, notexName: `timeline-label-${index}` }));
                    });
                    return objects;
                },
                'schedule-block': () => {
                    const left = 120;
                    const top = 210;
                    const widths = [160, 170, 520, 220, 210];
                    const heights = [58, 76, 76, 76, 76];
                    const objects = tableGrid(left, top, widths, heights, { headerFill: '#334155', fill: '#ffffff' });
                    ['일자', '시간', '내용', '담당', '비고'].forEach((label, col) => objects.push(text(label, left + widths.slice(0, col).reduce((a, b) => a + b, 0) + 14, top + 15, widths[col] - 28, { fontSize: 21, fontWeight: '900', fill: '#ffffff', textAlign: 'center', notexName: `schedule-head-${col}` })));
                    [['1일차', '08:00', '집결 및 인원점검', '행정반', '확인'], ['1일차', '09:00', '이동 및 안전교육', '통제관', '보고'], ['2일차', '14:00', '주요 일정 수행', '담당자', '기록'], ['3일차', '17:00', '복귀 및 결과보고', '담당자', '제출']].forEach((row, rowIndex) => row.forEach((value, col) => {
                        objects.push(text(value, left + widths.slice(0, col).reduce((a, b) => a + b, 0) + 14, top + heights[0] + rowIndex * 76 + 22, widths[col] - 28, { fontSize: 21, fill: col <= 1 ? accent : ink, fontWeight: col <= 1 ? '800' : '500', notexName: `schedule-cell-${rowIndex}-${col}` }));
                    }));
                    return objects;
                },
                'command-chain': () => {
                    const nodes = [
                        { x: 130, y: 320, label: '상급부대' },
                        { x: 470, y: 320, label: '지휘부' },
                        { x: 810, y: 320, label: '실행부대' },
                        { x: 1150, y: 320, label: '현장조치' },
                    ];
                    const objects = [];
                    nodes.forEach((node, index) => {
                        objects.push(rect(node.x, node.y, 220, 110, { fill: index === 1 ? '#fff7ed' : '#ffffff', stroke: index === 1 ? accent : lineColor, strokeWidth: index === 1 ? 3 : 2, notexName: `command-node-${index}` }));
                        objects.push(text(node.label, node.x + 24, node.y + 32, 172, { fontSize: 28, fontWeight: '900', textAlign: 'center', fill: index === 1 ? accent : ink, notexName: `command-label-${index}` }));
                    });
                    objects.push(...arrowRight(360, 375, 455, { stroke: accent, notexName: 'command-arrow-1' }));
                    objects.push(...arrowRight(700, 375, 795, { stroke: accent, notexName: 'command-arrow-2' }));
                    objects.push(...arrowRight(1040, 375, 1135, { stroke: accent, notexName: 'command-arrow-3' }));
                    objects.push(text('보고/명령 흐름', 606, 465, 390, { fontSize: 23, textAlign: 'center', fill: muted, notexName: 'command-caption' }));
                    return objects;
                },
                'org-node-cluster': () => {
                    const objects = [
                        rect(650, 160, 300, 92, { fill: '#334155', stroke: '#334155', notexName: 'org-root-node' }),
                        text('총괄 / 지휘', 690, 188, 220, { fontSize: 31, fontWeight: '900', fill: '#ffffff', textAlign: 'center', notexName: 'org-root-label' }),
                        line(800, 252, 800, 318, { stroke: lineColor, strokeWidth: 4, notexName: 'org-downline' }),
                        line(360, 318, 1240, 318, { stroke: lineColor, strokeWidth: 4, notexName: 'org-branch-line' }),
                    ];
                    ['작전', '정보', '군수', '행정'].forEach((label, index) => {
                        const x = 250 + index * 300;
                        objects.push(line(x + 110, 318, x + 110, 360, { stroke: lineColor, strokeWidth: 4, notexName: `org-node-line-${index}` }));
                        objects.push(rect(x, 360, 220, 108, { fill: surface, stroke: accent, strokeWidth: 2, notexName: `org-node-${index}` }));
                        objects.push(text(label, x + 36, 394, 148, { fontSize: 30, fontWeight: '900', textAlign: 'center', fill: ink, notexName: `org-label-${index}` }));
                    });
                    return objects;
                },
                'risk-matrix': () => {
                    const left = 420;
                    const top = 185;
                    const size = 120;
                    const objects = [
                        text('영향도', left - 118, top + 148, 100, { fontSize: 22, fontWeight: '800', fill: muted, angle: -90, notexName: 'risk-y-label' }),
                        text('가능성', left + 126, top + 392, 160, { fontSize: 22, fontWeight: '800', textAlign: 'center', fill: muted, notexName: 'risk-x-label' }),
                    ];
                    for (let row = 0; row < 3; row += 1) {
                        for (let col = 0; col < 3; col += 1) {
                            const high = row <= 0 && col >= 2;
                            const mid = (row === 1 && col >= 1) || (row === 0 && col === 1);
                            objects.push(rect(left + col * size, top + row * size, size, size, {
                                rx: 0, ry: 0,
                                fill: high ? '#fee2e2' : (mid ? '#fef3c7' : '#dcfce7'),
                                stroke: '#ffffff',
                                strokeWidth: 3,
                                notexName: `risk-cell-${row}-${col}`,
                            }));
                        }
                    }
                    objects.push(dot(left + 2 * size + 45, top + 25, 15, { fill: accent, stroke: '#ffffff', strokeWidth: 3, notexName: 'risk-point' }));
                    objects.push(text('주요 위험', left + 2 * size + 72, top + 20, 220, { fontSize: 24, fontWeight: '900', fill: accent, notexName: 'risk-point-label' }));
                    return objects;
                },
                'operation-map-frame': () => {
                    const objects = [
                        rect(860, 160, 520, 470, { fill: '#eef2f7', stroke: '#334155', strokeWidth: 2.5, notexName: 'operation-map-frame' }),
                        text('작전 / 현장 위치', 900, 190, 360, { fontSize: 29, fontWeight: '900', fill: ink, notexName: 'map-title' }),
                        text('좌표·구역·접근로를 입력', 900, 232, 360, { fontSize: 20, fill: muted, notexName: 'map-caption' }),
                    ];
                    [980, 1100, 1220].forEach(x => objects.push(line(x, 280, x, 590, { stroke: '#cbd5e1', strokeWidth: 2, strokeDashArray: [7, 8], notexName: 'map-grid-v' })));
                    [340, 420, 500].forEach(y => objects.push(line(900, y, 1340, y, { stroke: '#cbd5e1', strokeWidth: 2, strokeDashArray: [7, 8], notexName: 'map-grid-h' })));
                    objects.push(dot(1100, 390, 18, { fill: accent, stroke: '#ffffff', strokeWidth: 4, notexName: 'map-pin' }));
                    objects.push(text('중점', 1132, 388, 110, { fontSize: 24, fontWeight: '900', fill: accent, notexName: 'map-pin-label' }));
                    return objects;
                },
                'status-chip-row': () => {
                    const labels = [['완료', '#dcfce7', '#166534'], ['진행', '#dbeafe', '#1d4ed8'], ['지연', '#fef3c7', '#92400e'], ['위험', '#fee2e2', '#b91c1c']];
                    const objects = [];
                    labels.forEach(([label, fill, color], index) => {
                        const x = 170 + index * 230;
                        objects.push(rect(x, 220, 170, 58, { fill, stroke: color, strokeWidth: 2, rx: 28, ry: 28, notexName: `status-chip-${index}` }));
                        objects.push(text(label, x + 28, 236, 114, { fontSize: 23, fontWeight: '900', fill: color, textAlign: 'center', notexName: `status-label-${index}` }));
                    });
                    return objects;
                },
                'evidence-stack': () => [
                    rect(220, 205, 390, 250, { fill: '#f8fafc', stroke: lineColor, angle: -3, notexName: 'evidence-doc-back' }),
                    rect(270, 245, 390, 250, { fill: '#ffffff', stroke: lineColor, angle: 2, notexName: 'evidence-doc-mid' }),
                    rect(320, 285, 390, 250, { fill: '#ffffff', stroke: accent, strokeWidth: 3, notexName: 'evidence-doc-front' }),
                    rect(350, 320, 140, 34, { fill: accent, stroke: accent, rx: 3, ry: 3, notexName: 'evidence-tab' }),
                    text('근거 01', 370, 327, 100, { fontSize: 18, fontWeight: '900', fill: '#ffffff', notexName: 'evidence-tab-text' }),
                    text('핵심 근거 문장', 360, 382, 300, { fontSize: 30, fontWeight: '900', fill: ink, notexName: 'evidence-title' }),
                    text('출처, 쪽수, 기준일을 입력합니다.', 360, 438, 300, { fontSize: 21, fill: muted, lineHeight: 1.35, notexName: 'evidence-note' }),
                ],
                'conclusion-panel': () => [
                    rect(130, 165, 1240, 430, { fill: surface, stroke: accent, strokeWidth: 4, rx: 8, ry: 8, notexName: 'conclusion-panel' }),
                    text('결론', 180, 205, 160, { fontSize: 34, fontWeight: '900', fill: accent, notexName: 'conclusion-kicker' }),
                    text('핵심 판단을 한 문장으로 정리합니다', 180, 260, 980, { fontSize: 58, fontWeight: '900', lineHeight: 1.05, fill: ink, notexName: 'conclusion-title' }),
                    line(184, 392, 1180, 392, { stroke: lineColor, strokeWidth: 2.5, notexName: 'conclusion-divider' }),
                    text('요청사항 1', 198, 430, 320, { fontSize: 27, fontWeight: '800', fill: ink, notexName: 'conclusion-action-1' }),
                    text('요청사항 2', 558, 430, 320, { fontSize: 27, fontWeight: '800', fill: ink, notexName: 'conclusion-action-2' }),
                    text('다음 조치', 918, 430, 320, { fontSize: 27, fontWeight: '800', fill: ink, notexName: 'conclusion-action-3' }),
                ],
            };
        },

        pptxInsertPresetElement(id = '') {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const presetId = id || document.getElementById('pptxElementPreset')?.value || 'decision-badge';
            const preset = this.pptxElementPresets().find(item => item.id === presetId);
            const factory = this.pptxElementFactories(state.brandKit || this.pptxDefaultBrandKit())[presetId];
            if (!factory) {
                this.showWarn('삽입할 요소를 찾지 못했습니다');
                return;
            }
            const objects = factory().filter(Boolean);
            if (!objects.length) return;
            state.canvas.discardActiveObject();
            objects.forEach(obj => {
                if (!obj.id) obj.id = makeId();
                obj.setCoords?.();
                state.canvas.add(obj);
            });
            if (objects.length === 1) {
                state.canvas.setActiveObject(objects[0]);
            } else {
                state.canvas.setActiveObject(new fabric.ActiveSelection(objects, { canvas: state.canvas }));
            }
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxSetStatus(`${preset?.label || '요소'} 요소를 삽입했습니다`);
        },

        pptxRunCommand(command) {
            switch (command) {
                case 'add-text': return this.pptxAddText('새 텍스트', { fontSize: 34, top: 360 });
                case 'add-title': return this.pptxAddText('제목을 입력하세요', { fontSize: 72, fontWeight: '800', top: 110, width: 1060 });
                case 'layout-title-body': return this.pptxApplyLayout('title-body');
                case 'layout-two-column': return this.pptxApplyLayout('two-column');
                case 'insert-preset-element': return this.pptxInsertPresetElement();
                case 'add-rect': return this.pptxAddRect();
                case 'add-rounded-rect': return this.pptxAddRect({ rx: 34, ry: 34, width: 500, height: 260 });
                case 'add-ellipse': return this.pptxAddEllipse();
                case 'add-triangle': return this.pptxAddTriangle();
                case 'add-line': return this.pptxAddLine();
                case 'add-arrow': return this.pptxAddArrow();
                case 'add-image': return this.pptxRequestImageFile('insert');
                case 'replace-image': return this.pptxRequestImageFile('replace');
                case 'image-fill': return this.pptxSetSelectedImageFitMode('fill');
                case 'image-fit': return this.pptxSetSelectedImageFitMode('fit');
                case 'add-table': return this.pptxAddTable();
                case 'add-chart': return this.pptxAddChart();
                case 'add-formula': return this.pptxAddFormula();
                case 'add-symbol': return this.pptxAddSymbol();
                case 'import-font': return document.getElementById('pptxFontInput')?.click();
                case 'bring-front': return this.pptxLayerSelection('front');
                case 'bring-forward': return this.pptxLayerSelection('forward');
                case 'send-backward': return this.pptxLayerSelection('backward');
                case 'send-back': return this.pptxLayerSelection('back');
                case 'group': return this.pptxGroupSelection();
                case 'ungroup': return this.pptxUngroupSelection();
                case 'lock': return this.pptxSetSelectionLocked(true);
                case 'unlock': return this.pptxSetSelectionLocked(false);
                case 'duplicate': return this.pptxDuplicateSelection();
                case 'delete': return this.pptxDeleteSelection();
                case 'copy': return this.pptxCopySelection();
                case 'paste': return this.pptxPasteSelection();
                case 'undo': return this.pptxUndo();
                case 'redo': return this.pptxRedo();
                case 'distribute-horizontal': return this.pptxDistributeObjects('horizontal');
                case 'distribute-vertical': return this.pptxDistributeObjects('vertical');
                case 'tidy-up': return this.pptxTidySelection();
                case 'match-size': return this.pptxMatchSelectionSize();
                case 'toggle-align-slide': return this.pptxToggleAlignToSlide();
                case 'toggle-smart-guides': return this.pptxToggleSmartGuides();
                case 'toggle-grid': return this.pptxToggleGridSnap();
                case 'fit': return this.pptxFitCanvas();
                case 'copy-style': return this.pptxCopyStyle();
                case 'paste-style': return this.pptxPasteStyle();
                case 'apply-master': return this.pptxApplyMasterFromSelection();
                case 'apply-brand': return this.pptxApplyBrandKit('deck');
                default: return null;
            }
        },

        pptxAddText(text, overrides = {}) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const selectedFont = document.getElementById('pptxFontFamily')?.value || BUILTIN_FONT_FAMILY;
            const selectedSize = Number(document.getElementById('pptxFontSize')?.value) || 36;
            const selectedColor = document.getElementById('pptxTextColor')?.value || '#111827';
            const obj = new fabric.Textbox(text, {
                left: 120,
                top: 220,
                width: 680,
                fontSize: selectedSize,
                fontFamily: selectedFont,
                fill: selectedColor,
                lineHeight: 1.2,
                id: makeId(),
                notexKind: 'text',
                ...overrides,
            });
            state.canvas.add(obj);
            state.canvas.setActiveObject(obj);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddRect(overrides = {}) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const fill = document.getElementById('pptxFillColor')?.value || '#ffffff';
            const stroke = document.getElementById('pptxStrokeColor')?.value || '#cbd5e1';
            const obj = new fabric.Rect({
                left: 170,
                top: 220,
                width: 420,
                height: 220,
                rx: 18,
                ry: 18,
                fill,
                stroke,
                strokeWidth: 2,
                id: makeId(),
                notexKind: 'shape',
                ...overrides,
            });
            state.canvas.add(obj);
            state.canvas.setActiveObject(obj);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddEllipse() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const fill = document.getElementById('pptxFillColor')?.value || '#dbeafe';
            const stroke = document.getElementById('pptxStrokeColor')?.value || '#2563eb';
            const obj = new fabric.Ellipse({
                left: 240,
                top: 230,
                rx: 140,
                ry: 140,
                fill,
                stroke,
                strokeWidth: 2,
                id: makeId(),
                notexKind: 'shape',
            });
            state.canvas.add(obj);
            state.canvas.setActiveObject(obj);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddLine() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const stroke = document.getElementById('pptxStrokeColor')?.value || '#111827';
            const obj = new fabric.Line([160, 300, 620, 300], {
                stroke,
                strokeWidth: 5,
                id: makeId(),
                notexKind: 'line',
            });
            state.canvas.add(obj);
            state.canvas.setActiveObject(obj);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddTriangle() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const fill = document.getElementById('pptxFillColor')?.value || '#dbeafe';
            const stroke = document.getElementById('pptxStrokeColor')?.value || '#2563eb';
            const obj = new fabric.Triangle({
                left: 260,
                top: 220,
                width: 260,
                height: 240,
                fill,
                stroke,
                strokeWidth: 2,
                id: makeId(),
                notexKind: 'shape',
            });
            state.canvas.add(obj);
            state.canvas.setActiveObject(obj);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddArrow() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const stroke = document.getElementById('pptxStrokeColor')?.value || '#111827';
            const line = new fabric.Line([0, 0, 360, 0], {
                left: 220,
                top: 310,
                stroke,
                strokeWidth: 7,
                strokeLineCap: 'round',
                id: makeId(),
                notexKind: 'line',
            });
            const head = new fabric.Triangle({
                left: 570,
                top: 292,
                width: 42,
                height: 42,
                angle: 90,
                fill: stroke,
                stroke,
                strokeWidth: 0,
                id: makeId(),
                notexKind: 'shape',
            });
            const group = new fabric.Group([line, head], {
                left: 220,
                top: 292,
                id: makeId(),
                notexKind: 'group',
                notexName: 'arrow',
            });
            state.canvas.add(group);
            state.canvas.setActiveObject(group);
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxAddCanvasObjects(objects = [], status = '개체를 삽입했습니다') {
            const state = this.pptSlideEditorState;
            const insertions = objects.filter(Boolean);
            if (!state?.canvas || !insertions.length) return;

            state.canvas.discardActiveObject();
            insertions.forEach(obj => {
                if (!obj.id) obj.id = makeId();
                if (!obj.notexKind) obj.notexKind = this.pptxIsTextObject(obj) ? 'text' : 'shape';
                state.canvas.add(obj);
                obj.setCoords?.();
            });
            if (insertions.length === 1) {
                state.canvas.setActiveObject(insertions[0]);
            } else {
                state.canvas.setActiveObject(new fabric.ActiveSelection(insertions, { canvas: state.canvas }));
            }
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxRenderInspector();
            this.pptxSetStatus(status);
        },

        pptxAddTable() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const brand = state.brandKit || this.pptxDefaultBrandKit();
            const left = 170;
            const top = 190;
            const widths = [270, 310, 310, 260];
            const heights = [58, 74, 74, 74];
            const headers = ['구분', '핵심 판단', '근거', '조치'];
            const rows = [
                ['현황', '우위 유지', '자료 기준 명시', '계속 추적'],
                ['위험', '제한 발생', '영향도 확인', '보완 계획'],
                ['결론', '보고 필요', '출처 재검토', 'D+1 제출'],
            ];
            const objects = [];
            const xAt = col => left + widths.slice(0, col).reduce((sum, width) => sum + width, 0);
            const yAt = row => top + heights.slice(0, row).reduce((sum, height) => sum + height, 0);

            heights.forEach((height, row) => {
                widths.forEach((width, col) => {
                    const header = row === 0;
                    objects.push(new fabric.Rect({
                        left: xAt(col),
                        top: yAt(row),
                        width,
                        height,
                        fill: header ? (brand.accent || '#2563eb') : '#ffffff',
                        stroke: '#cbd5e1',
                        strokeWidth: 2,
                        id: makeId(),
                        notexKind: 'shape',
                        notexName: `table-cell-${row}-${col}`,
                    }));
                });
            });

            headers.forEach((label, col) => {
                objects.push(new fabric.Textbox(label, {
                    left: xAt(col) + 16,
                    top: top + 15,
                    width: widths[col] - 32,
                    fontSize: 22,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '900',
                    fill: '#ffffff',
                    textAlign: 'center',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: `table-header-${col}`,
                }));
            });
            rows.forEach((row, rowIndex) => row.forEach((value, col) => {
                objects.push(new fabric.Textbox(value, {
                    left: xAt(col) + 16,
                    top: yAt(rowIndex + 1) + 23,
                    width: widths[col] - 32,
                    fontSize: 22,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: col === 0 ? '800' : '500',
                    fill: col === 0 ? (brand.accent || '#2563eb') : (brand.ink || '#111827'),
                    textAlign: col === 0 ? 'center' : 'left',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: `table-text-${rowIndex}-${col}`,
                }));
            }));

            this.pptxAddCanvasObjects(objects, '편집 가능한 표를 삽입했습니다');
        },

        pptxAddChart() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const brand = state.brandKit || this.pptxDefaultBrandKit();
            const left = 220;
            const top = 190;
            const bottom = top + 390;
            const values = [
                { label: 'A', value: 72, color: brand.accent || '#2563eb' },
                { label: 'B', value: 46, color: '#0f766e' },
                { label: 'C', value: 88, color: '#b45309' },
                { label: 'D', value: 61, color: '#7c3aed' },
            ];
            const objects = [
                new fabric.Textbox('핵심 지표 비교', {
                    left,
                    top: top - 68,
                    width: 560,
                    fontSize: 36,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '900',
                    fill: brand.ink || '#111827',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: 'chart-title',
                }),
                new fabric.Line([left, bottom, left + 690, bottom], {
                    stroke: '#475569',
                    strokeWidth: 3,
                    id: makeId(),
                    notexKind: 'line',
                    notexName: 'chart-axis-x',
                }),
                new fabric.Line([left, top, left, bottom], {
                    stroke: '#475569',
                    strokeWidth: 3,
                    id: makeId(),
                    notexKind: 'line',
                    notexName: 'chart-axis-y',
                }),
            ];
            values.forEach((item, index) => {
                const barHeight = Math.round(item.value * 3.2);
                const x = left + 82 + index * 145;
                objects.push(new fabric.Rect({
                    left: x,
                    top: bottom - barHeight,
                    width: 82,
                    height: barHeight,
                    rx: 8,
                    ry: 8,
                    fill: item.color,
                    stroke: item.color,
                    strokeWidth: 0,
                    id: makeId(),
                    notexKind: 'shape',
                    notexName: `chart-bar-${item.label}`,
                }));
                objects.push(new fabric.Textbox(String(item.value), {
                    left: x - 9,
                    top: bottom - barHeight - 36,
                    width: 100,
                    fontSize: 24,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '900',
                    fill: item.color,
                    textAlign: 'center',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: `chart-value-${item.label}`,
                }));
                objects.push(new fabric.Textbox(item.label, {
                    left: x - 9,
                    top: bottom + 18,
                    width: 100,
                    fontSize: 24,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '800',
                    fill: '#334155',
                    textAlign: 'center',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: `chart-label-${item.label}`,
                }));
            });
            this.pptxAddCanvasObjects(objects, '편집 가능한 막대 차트를 삽입했습니다');
        },

        pptxAddFormula() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const brand = state.brandKit || this.pptxDefaultBrandKit();
            const objects = [
                new fabric.Rect({
                    left: 190,
                    top: 275,
                    width: 760,
                    height: 112,
                    rx: 18,
                    ry: 18,
                    fill: '#ffffff',
                    stroke: brand.accent || '#2563eb',
                    strokeWidth: 3,
                    id: makeId(),
                    notexKind: 'shape',
                    notexName: 'formula-box',
                }),
                new fabric.Textbox('Σ 위험도 = 가능성 × 영향도', {
                    left: 230,
                    top: 305,
                    width: 680,
                    fontSize: 42,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '800',
                    fill: brand.ink || '#111827',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: 'formula-text',
                }),
            ];
            this.pptxAddCanvasObjects(objects, '수식 상자를 삽입했습니다');
        },

        pptxAddSymbol() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const brand = state.brandKit || this.pptxDefaultBrandKit();
            const objects = [
                new fabric.Ellipse({
                    left: 235,
                    top: 220,
                    rx: 56,
                    ry: 56,
                    fill: brand.accent || '#2563eb',
                    stroke: '#ffffff',
                    strokeWidth: 5,
                    id: makeId(),
                    notexKind: 'shape',
                    notexName: 'symbol-badge',
                }),
                new fabric.Textbox('※', {
                    left: 250,
                    top: 242,
                    width: 84,
                    fontSize: 50,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '900',
                    fill: '#ffffff',
                    textAlign: 'center',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: 'symbol-text',
                }),
                new fabric.Textbox('강조 메모', {
                    left: 365,
                    top: 252,
                    width: 420,
                    fontSize: 34,
                    fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                    fontWeight: '900',
                    fill: brand.ink || '#111827',
                    id: makeId(),
                    notexKind: 'text',
                    notexName: 'symbol-caption',
                }),
            ];
            this.pptxAddCanvasObjects(objects, '강조 기호를 삽입했습니다');
        },

        pptxRequestImageFile(mode = 'insert') {
            const state = this.pptSlideEditorState;
            if (!state) return;
            if (mode === 'replace' && !this.pptxIsImageObject(this.pptxGetPrimarySelection())) {
                this.showWarn('바꿀 이미지를 먼저 선택하세요');
                return;
            }
            state.imageInputMode = mode === 'replace' ? 'replace' : 'insert';
            document.getElementById('pptxImageInput')?.click();
        },

        pptxAddImageFromInput(event) {
            const state = this.pptSlideEditorState;
            const file = event.target.files?.[0];
            if (state?.imageInputMode === 'replace') {
                this.pptxReplaceImageFile(file);
            } else {
                this.pptxInsertImageFile(file);
            }
            if (state) state.imageInputMode = 'insert';
            event.target.value = '';
        },

        pptxInsertImageFile(file) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !file) return;
            if (!String(file.type || '').startsWith('image/')) {
                this.showError('이미지 파일만 삽입할 수 있습니다');
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                fabric.Image.fromURL(reader.result, image => {
                    const scale = Math.min(480 / Math.max(1, image.width), 320 / Math.max(1, image.height), 1);
                    image.set({
                        left: 180,
                        top: 180,
                        scaleX: scale,
                        scaleY: scale,
                        id: makeId(),
                        src: reader.result,
                        notexKind: 'image',
                        notexFitMode: 'fit',
                        notexNaturalWidth: image.width || 1,
                        notexNaturalHeight: image.height || 1,
                    });
                    state.canvas.add(image);
                    state.canvas.setActiveObject(image);
                    this.pptxPushHistory();
                    this.pptxScheduleSync();
                    this.pptxSetStatus(`${file.name} 이미지를 삽입했습니다`);
                });
            };
            reader.onerror = () => this.showError('이미지 파일을 읽지 못했습니다');
            reader.readAsDataURL(file);
        },

        pptxReplaceImageFile(file) {
            const state = this.pptSlideEditorState;
            const canvas = state?.canvas;
            const target = this.pptxGetPrimarySelection();
            if (!canvas || !file) return;
            if (!this.pptxIsImageObject(target)) {
                this.showWarn('바꿀 이미지를 먼저 선택하세요');
                return;
            }
            if (!String(file.type || '').startsWith('image/')) {
                this.showError('이미지 파일만 사용할 수 있습니다');
                return;
            }
            const previousSize = objectScaled(target);
            const previousIndex = Math.max(0, canvas.getObjects().indexOf(target));
            const reader = new FileReader();
            reader.onload = () => {
                fabric.Image.fromURL(reader.result, image => {
                    image.set({
                        left: target.left,
                        top: target.top,
                        angle: target.angle || 0,
                        opacity: target.opacity ?? 1,
                        scaleX: previousSize.width / Math.max(1, image.width || 1),
                        scaleY: previousSize.height / Math.max(1, image.height || 1),
                        id: target.id || makeId(),
                        src: reader.result,
                        notexKind: 'image',
                        notexName: target.notexName || file.name,
                        notexFitMode: target.notexFitMode || 'fill',
                        notexNaturalWidth: image.width || 1,
                        notexNaturalHeight: image.height || 1,
                        flipX: target.flipX || false,
                        flipY: target.flipY || false,
                    });
                    canvas.remove(target);
                    canvas.insertAt(image, previousIndex, false);
                    canvas.setActiveObject(image);
                    if (image.notexFitMode === 'fill') {
                        this.pptxSetImageFitMode(image, 'fill', previousSize, { commit: false });
                    }
                    image.setCoords();
                    canvas.requestRenderAll();
                    this.pptxPushHistory();
                    this.pptxMarkDirty();
                    this.pptxScheduleSync();
                    this.pptxRenderInspector();
                    this.pptxSetStatus(`${file.name} 이미지로 교체했습니다`);
                });
            };
            reader.onerror = () => this.showError('이미지 파일을 읽지 못했습니다');
            reader.readAsDataURL(file);
        },

        pptxImageNaturalSize(obj) {
            const element = obj?.getElement?.() || obj?._element || obj?._originalElement;
            return {
                width: Math.max(1, Math.round(obj?.notexNaturalWidth || element?.naturalWidth || element?.width || obj?.width || 1)),
                height: Math.max(1, Math.round(obj?.notexNaturalHeight || element?.naturalHeight || element?.height || obj?.height || 1)),
            };
        },

        pptxSetImageFitMode(obj, mode = 'fill', frame = null, options = {}) {
            if (!this.pptxIsImageObject(obj)) return;
            const natural = this.pptxImageNaturalSize(obj);
            const current = frame || objectScaled(obj);
            const centerX = current.left + current.width / 2;
            const centerY = current.top + current.height / 2;
            if (mode === 'fit') {
                const scale = Math.min(current.width / natural.width, current.height / natural.height);
                const width = natural.width * scale;
                const height = natural.height * scale;
                obj.set({
                    left: centerX - width / 2,
                    top: centerY - height / 2,
                    width: natural.width,
                    height: natural.height,
                    cropX: 0,
                    cropY: 0,
                    scaleX: scale,
                    scaleY: scale,
                    notexFitMode: 'fit',
                    notexNaturalWidth: natural.width,
                    notexNaturalHeight: natural.height,
                });
            } else {
                const frameRatio = current.width / Math.max(1, current.height);
                const naturalRatio = natural.width / Math.max(1, natural.height);
                let cropWidth = natural.width;
                let cropHeight = natural.height;
                let cropX = 0;
                let cropY = 0;
                if (naturalRatio > frameRatio) {
                    cropWidth = natural.height * frameRatio;
                    cropX = (natural.width - cropWidth) / 2;
                } else {
                    cropHeight = natural.width / frameRatio;
                    cropY = (natural.height - cropHeight) / 2;
                }
                obj.set({
                    left: current.left,
                    top: current.top,
                    width: cropWidth,
                    height: cropHeight,
                    cropX,
                    cropY,
                    scaleX: current.width / Math.max(1, cropWidth),
                    scaleY: current.height / Math.max(1, cropHeight),
                    notexFitMode: 'fill',
                    notexNaturalWidth: natural.width,
                    notexNaturalHeight: natural.height,
                });
            }
            obj.setCoords();
            if (options.commit === false) return;
            const state = this.pptSlideEditorState;
            state?.canvas?.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxRenderInspector();
            this.pptxSetStatus(mode === 'fit' ? '이미지를 프레임 안에 맞췄습니다' : '이미지를 프레임에 채웠습니다');
        },

        pptxSetSelectedImageFitMode(mode = 'fill') {
            const obj = this.pptxGetPrimarySelection();
            if (!this.pptxIsImageObject(obj)) {
                this.showWarn('이미지를 먼저 선택하세요');
                return;
            }
            this.pptxSetImageFitMode(obj, mode);
        },

        pptxSetSelectionLocked(locked = true) {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects().filter(obj => obj?.notexKind !== 'guide');
            if (!state?.canvas || !objects.length) return;
            objects.forEach(obj => {
                obj.set({
                    selectable: !locked,
                    evented: !locked,
                    lockMovementX: locked,
                    lockMovementY: locked,
                    lockScalingX: locked,
                    lockScalingY: locked,
                    lockRotation: locked,
                });
                obj.setCoords();
            });
            if (locked) state.canvas.discardActiveObject();
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxSetStatus(locked ? '선택 개체를 잠갔습니다' : '선택 개체 잠금을 해제했습니다');
        },

        pptxShowContextMenu(clientX, clientY) {
            const menu = document.getElementById('pptxContextMenu');
            const state = this.pptSlideEditorState;
            if (!menu || !state?.canvas) return;
            const active = state.canvas.getActiveObject();
            const hasSelection = Boolean(active);
            const isImage = this.pptxIsImageObject(this.pptxGetPrimarySelection());
            const locked = hasSelection && this.pptxGetSelectedObjects().every(obj => obj.selectable === false || obj.evented === false);
            const items = [
                ['copy', '복사', hasSelection],
                ['paste', '붙여넣기', Boolean(state.clipboard)],
                ['duplicate', '복제', hasSelection],
                ['delete', '삭제', hasSelection],
                ['sep'],
                ['bring-front', '맨 앞으로', hasSelection],
                ['send-back', '맨 뒤로', hasSelection],
                ['group', '그룹', this.pptxGetSelectedObjects().length > 1],
                ['ungroup', '그룹 해제', active?.type === 'group'],
                ['sep'],
                [locked ? 'unlock' : 'lock', locked ? '잠금 해제' : '잠금', hasSelection],
                ['apply-master', '마스터로 적용', hasSelection],
                ['sep'],
                ['replace-image', '그림 바꾸기', isImage],
                ['image-fill', '이미지 채우기', isImage],
                ['image-fit', '이미지 맞춤', isImage],
            ];
            menu.innerHTML = items.map(item => {
                if (item[0] === 'sep') return '<div class="pptx-context-separator"></div>';
                const disabled = !item[2] ? 'disabled' : '';
                return `<button type="button" data-pptx-menu-command="${item[0]}" ${disabled}>${this.escapeHtml(item[1])}</button>`;
            }).join('');
            menu.querySelectorAll('[data-pptx-menu-command]').forEach(button => {
                button.addEventListener('click', () => {
                    if (button.disabled) return;
                    this.pptxHideContextMenu();
                    this.pptxRunCommand(button.dataset.pptxMenuCommand);
                });
            });
            menu.hidden = false;
            const rect = menu.getBoundingClientRect();
            const left = Math.min(clientX, window.innerWidth - rect.width - 8);
            const top = Math.min(clientY, window.innerHeight - rect.height - 8);
            menu.style.left = `${Math.max(8, left)}px`;
            menu.style.top = `${Math.max(8, top)}px`;
        },

        pptxHideContextMenu() {
            const menu = document.getElementById('pptxContextMenu');
            if (menu) menu.hidden = true;
        },

        pptxDeleteSelection() {
            const state = this.pptSlideEditorState;
            const canvas = state?.canvas;
            if (!canvas) return;
            const objects = canvas.getActiveObjects();
            if (!objects.length) return;
            objects.forEach(obj => canvas.remove(obj));
            canvas.discardActiveObject();
            canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxDuplicateSelection() {
            const state = this.pptSlideEditorState;
            const canvas = state?.canvas;
            const active = canvas?.getActiveObject();
            if (!active) return;
            active.clone(clone => {
                clone.set({ left: (active.left || 0) + 28, top: (active.top || 0) + 28, id: makeId() });
                canvas.add(clone);
                canvas.setActiveObject(clone);
                canvas.requestRenderAll();
                this.pptxPushHistory();
                this.pptxScheduleSync();
            }, FABRIC_EXTRA_PROPS);
        },

        pptxLayerSelection(direction) {
            const state = this.pptSlideEditorState;
            const obj = state?.canvas?.getActiveObject();
            if (!obj) return;
            if (direction === 'front') {
                state.canvas.bringToFront(obj);
            } else if (direction === 'back') {
                state.canvas.sendToBack(obj);
            } else if (direction === 'forward') {
                state.canvas.bringForward(obj);
            } else {
                state.canvas.sendBackwards(obj);
            }
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxScheduleSync();
        },

        pptxSelectAllObjects() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const objects = state.canvas.getObjects().filter(obj => obj.selectable !== false);
            if (!objects.length) return;
            const selection = new fabric.ActiveSelection(objects, { canvas: state.canvas });
            state.canvas.setActiveObject(selection);
            state.canvas.requestRenderAll();
            this.pptxRenderInspector();
        },

        pptxCopySelection() {
            const state = this.pptSlideEditorState;
            const active = state?.canvas?.getActiveObject();
            if (!state?.canvas || !active) return;
            active.clone(clone => {
                state.clipboard = clone;
                this.pptxSetStatus('선택한 개체를 복사했습니다');
            }, FABRIC_EXTRA_PROPS);
        },

        pptxExtractFormat(obj) {
            if (!obj) return null;
            const common = {
                opacity: obj.opacity ?? 1,
                shadow: obj.shadow || null,
            };
            const text = this.pptxIsTextObject(obj) ? {
                fontFamily: obj.fontFamily,
                fontSize: obj.fontSize,
                fontWeight: obj.fontWeight,
                fontStyle: obj.fontStyle,
                underline: obj.underline,
                fill: obj.fill,
                textAlign: obj.textAlign,
                lineHeight: obj.lineHeight,
            } : null;
            const shapeTypes = new Set(['rect', 'ellipse', 'circle', 'triangle']);
            const shape = shapeTypes.has(obj.type) ? {
                fill: obj.fill,
                stroke: obj.stroke,
                strokeWidth: obj.strokeWidth,
                rx: obj.rx,
                ry: obj.ry,
            } : null;
            const line = obj.type === 'line' ? {
                stroke: obj.stroke,
                strokeWidth: obj.strokeWidth,
                strokeDashArray: obj.strokeDashArray,
                strokeLineCap: obj.strokeLineCap,
            } : null;
            return { common, text, shape, line };
        },

        pptxCopyStyle() {
            const state = this.pptSlideEditorState;
            const obj = this.pptxGetPrimarySelection();
            if (!state || !obj) {
                this.showWarn('서식을 복사할 개체를 선택하세요');
                return;
            }
            state.formatClipboard = this.pptxExtractFormat(obj);
            this.pptxSetStatus(`${objectTitle(obj)} 서식을 복사했습니다`);
        },

        pptxPasteStyle() {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects();
            if (!state?.canvas || !state.formatClipboard) {
                this.showWarn('먼저 서식을 복사하세요');
                return;
            }
            if (!objects.length) {
                this.showWarn('서식을 붙여넣을 개체를 선택하세요');
                return;
            }

            const shapeTypes = new Set(['rect', 'ellipse', 'circle', 'triangle']);
            objects.forEach(obj => {
                obj.set(state.formatClipboard.common || {});
                if (this.pptxIsTextObject(obj) && state.formatClipboard.text) {
                    obj.set(state.formatClipboard.text);
                } else if (shapeTypes.has(obj.type) && state.formatClipboard.shape) {
                    obj.set(state.formatClipboard.shape);
                } else if (obj.type === 'line' && state.formatClipboard.line) {
                    obj.set(state.formatClipboard.line);
                } else if (state.formatClipboard.shape && obj.type === 'line') {
                    obj.set({
                        stroke: state.formatClipboard.shape.stroke || state.formatClipboard.shape.fill,
                        strokeWidth: state.formatClipboard.shape.strokeWidth || obj.strokeWidth,
                    });
                }
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxRenderInspector();
            this.pptxSetStatus(`서식을 ${objects.length}개 개체에 적용했습니다`);
        },

        pptxPasteSelection() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !state.clipboard) return;
            state.clipboard.clone(clone => {
                state.canvas.discardActiveObject();
                clone.set({
                    left: (clone.left || 0) + 28,
                    top: (clone.top || 0) + 28,
                    evented: true,
                });
                if (clone.type === 'activeSelection') {
                    clone.canvas = state.canvas;
                    clone.forEachObject(obj => {
                        obj.set({ id: makeId() });
                        state.canvas.add(obj);
                    });
                    clone.setCoords();
                    state.canvas.setActiveObject(clone);
                } else {
                    clone.set({ id: makeId() });
                    state.canvas.add(clone);
                    state.canvas.setActiveObject(clone);
                }
                state.clipboard.top = (state.clipboard.top || 0) + 28;
                state.clipboard.left = (state.clipboard.left || 0) + 28;
                state.canvas.requestRenderAll();
                this.pptxPushHistory();
                this.pptxMarkDirty();
                this.pptxScheduleSync();
            }, FABRIC_EXTRA_PROPS);
        },

        pptxGroupSelection() {
            const state = this.pptSlideEditorState;
            const active = state?.canvas?.getActiveObject();
            if (!state?.canvas || !active || active.type !== 'activeSelection') {
                this.showWarn('그룹화할 개체를 두 개 이상 선택하세요');
                return;
            }
            const group = active.toGroup();
            group.set({ id: makeId(), notexKind: 'group' });
            state.canvas.setActiveObject(group);
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxUngroupSelection() {
            const state = this.pptSlideEditorState;
            const active = state?.canvas?.getActiveObject();
            if (!state?.canvas || !active || active.type !== 'group') {
                this.showWarn('해제할 그룹을 선택하세요');
                return;
            }
            const selection = active.toActiveSelection();
            state.canvas.setActiveObject(selection);
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxSelectionBounds(objects = this.pptxGetSelectedObjects()) {
            if (!objects.length) return null;
            const rects = objects.map(obj => obj.getBoundingRect(true, true));
            const left = Math.min(...rects.map(rect => rect.left));
            const top = Math.min(...rects.map(rect => rect.top));
            const right = Math.max(...rects.map(rect => rect.left + rect.width));
            const bottom = Math.max(...rects.map(rect => rect.top + rect.height));
            return { left, top, right, bottom, width: right - left, height: bottom - top };
        },

        pptxAlignObjects(mode) {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects();
            if (!state?.canvas || !objects.length) return;
            const base = state.alignToSlide || objects.length === 1
                ? { left: 0, top: 0, width: SLIDE_W, height: SLIDE_H, right: SLIDE_W, bottom: SLIDE_H }
                : this.pptxSelectionBounds(objects);
            if (!base) return;
            objects.forEach(obj => {
                const rect = obj.getBoundingRect(true, true);
                let dx = 0;
                let dy = 0;
                if (mode === 'left') dx = base.left - rect.left;
                if (mode === 'center') dx = (base.left + base.width / 2) - (rect.left + rect.width / 2);
                if (mode === 'right') dx = base.right - (rect.left + rect.width);
                if (mode === 'top') dy = base.top - rect.top;
                if (mode === 'middle') dy = (base.top + base.height / 2) - (rect.top + rect.height / 2);
                if (mode === 'bottom') dy = base.bottom - (rect.top + rect.height);
                obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxDistributeObjects(axis) {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects();
            if (!state?.canvas || objects.length < 3) {
                this.showWarn('분배하려면 개체를 3개 이상 선택하세요');
                return;
            }
            const horizontal = axis === 'horizontal';
            const sorted = [...objects].sort((a, b) => {
                const ar = a.getBoundingRect(true, true);
                const br = b.getBoundingRect(true, true);
                return horizontal ? ar.left - br.left : ar.top - br.top;
            });
            const bounds = this.pptxSelectionBounds(sorted);
            const totalSize = sorted.reduce((sum, obj) => {
                const rect = obj.getBoundingRect(true, true);
                return sum + (horizontal ? rect.width : rect.height);
            }, 0);
            const available = (horizontal ? bounds.width : bounds.height) - totalSize;
            const gap = available / Math.max(1, sorted.length - 1);
            let cursor = horizontal ? bounds.left : bounds.top;
            sorted.forEach(obj => {
                const rect = obj.getBoundingRect(true, true);
                const current = horizontal ? rect.left : rect.top;
                const delta = cursor - current;
                if (horizontal) {
                    obj.set({ left: (obj.left || 0) + delta });
                    cursor += rect.width + gap;
                } else {
                    obj.set({ top: (obj.top || 0) + delta });
                    cursor += rect.height + gap;
                }
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxTidySelection() {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects().filter(obj => obj?.notexKind !== 'guide');
            if (!state?.canvas || objects.length < 2) {
                this.showWarn('정리할 개체를 2개 이상 선택하세요');
                return;
            }

            const items = objects
                .map(obj => ({ obj, rect: this.pptxObjectRect(obj) }))
                .filter(item => item.rect);
            if (items.length < 2) return;

            const bounds = this.pptxSelectionBounds(objects);
            const maxW = Math.max(...items.map(item => item.rect.width));
            const maxH = Math.max(...items.map(item => item.rect.height));
            const avgW = items.reduce((sum, item) => sum + item.rect.width, 0) / items.length;
            const avgH = items.reduce((sum, item) => sum + item.rect.height, 0) / items.length;
            const gap = clamp(Number(state.gridSize) || 24, 12, 80);
            const horizontalSpread = bounds.width / Math.max(1, avgW);
            const verticalSpread = bounds.height / Math.max(1, avgH);

            const moveRectTo = (item, left, top) => {
                const dx = left - item.rect.left;
                const dy = top - item.rect.top;
                item.obj.set({
                    left: (item.obj.left || 0) + dx,
                    top: (item.obj.top || 0) + dy,
                });
                item.obj.setCoords();
            };

            if (verticalSpread <= 1.8 && horizontalSpread > 1.8) {
                let x = bounds.left;
                const ordered = items.sort((a, b) => a.rect.left - b.rect.left);
                ordered.forEach(item => {
                    moveRectTo(item, x, bounds.top + (maxH - item.rect.height) / 2);
                    x += item.rect.width + gap;
                });
                this.pptxSetStatus('선택 개체를 가로 행으로 정리했습니다');
            } else if (horizontalSpread <= 1.8 && verticalSpread > 1.8) {
                let y = bounds.top;
                const ordered = items.sort((a, b) => a.rect.top - b.rect.top);
                ordered.forEach(item => {
                    moveRectTo(item, bounds.left + (maxW - item.rect.width) / 2, y);
                    y += item.rect.height + gap;
                });
                this.pptxSetStatus('선택 개체를 세로 열로 정리했습니다');
            } else {
                const columns = clamp(Math.ceil(Math.sqrt(items.length * Math.max(1, bounds.width / Math.max(1, bounds.height)))), 1, items.length);
                const ordered = items.sort((a, b) => (a.rect.top - b.rect.top) || (a.rect.left - b.rect.left));
                ordered.forEach((item, index) => {
                    const col = index % columns;
                    const row = Math.floor(index / columns);
                    moveRectTo(item, bounds.left + col * (maxW + gap), bounds.top + row * (maxH + gap));
                });
                this.pptxSetStatus('선택 개체를 그리드로 정리했습니다');
            }

            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxRenderInspector();
        },

        pptxMatchSelectionSize() {
            const state = this.pptSlideEditorState;
            const objects = this.pptxGetSelectedObjects().filter(obj => obj?.notexKind !== 'guide');
            if (!state?.canvas || objects.length < 2) {
                this.showWarn('크기를 맞출 개체를 2개 이상 선택하세요');
                return;
            }

            const reference = objects[0];
            const targetSize = objectScaled(reference);
            objects.slice(1).forEach(obj => {
                obj.set({
                    scaleX: targetSize.width / Math.max(1, obj.width || 1),
                    scaleY: targetSize.height / Math.max(1, obj.height || 1),
                });
                obj.setCoords();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxRenderInspector();
            this.pptxSetStatus('선택한 개체의 크기를 첫 번째 개체와 맞췄습니다');
        },

        pptxApplyBrandPreset(key) {
            const state = this.pptSlideEditorState;
            const preset = this.pptxBrandPresets()[key];
            if (!state || !preset) return;
            state.brandKit = { ...preset };
            this.pptxRenderInspector();
            this.pptxApplyBrandKit('slide', state.brandKit);
        },

        pptxApplyBrandToObject(obj, brand) {
            if (!obj || obj.notexKind === 'guide') return;
            const assign = props => {
                if (typeof obj.set === 'function') obj.set(props);
                else Object.assign(obj, props);
            };
            if (this.pptxIsTextObject(obj)) {
                assign({
                    fontFamily: brand.font || obj.fontFamily || BUILTIN_FONT_FAMILY,
                    fill: brand.ink || obj.fill || '#111827',
                });
                return;
            }
            if (obj.type === 'line') {
                assign({ stroke: brand.accent || obj.stroke || '#111827' });
                return;
            }
            if (obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'circle' || obj.type === 'triangle') {
                const fill = String(obj.fill || '').toLowerCase();
                const next = {};
                if (!fill || fill === 'transparent' || fill === 'rgba(255,255,255,0)') {
                    next.fill = 'rgba(255,255,255,0)';
                } else if (obj.notexMaster) {
                    next.fill = brand.accent || obj.fill;
                } else {
                    next.fill = brand.surface || obj.fill;
                }
                if (obj.strokeWidth) next.stroke = brand.accent || obj.stroke;
                assign(next);
            }
        },

        pptxApplyBrandToJSON(slide, brand) {
            if (!slide) return;
            slide.background = brand.background || slide.background || '#f6f1e7';
            const objects = slide.canvasJSON?.objects || [];
            objects.forEach(obj => this.pptxApplyBrandToObject(obj, brand));
            slide.htmlSnippet = this.pptxBuildSnippetFromJSON(slide, this.pptSlideEditorState?.slides?.indexOf(slide) || 0);
        },

        pptxApplyBrandKit(scope = 'slide', providedBrand = null) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const brand = providedBrand || this.pptxReadBrandKitControls();
            state.brandKit = { ...brand };
            if (scope === 'deck') {
                const activeIndex = state.activeIndex;
                this.pptxPersistActiveSlide();
                state.slides.forEach((slide, index) => {
                    slide.background = brand.background;
                    (slide.canvasJSON?.objects || []).forEach(obj => this.pptxApplyBrandToObject(obj, brand));
                    slide.htmlSnippet = this.pptxBuildSnippetFromJSON(slide, index);
                    slide.title = this.pptxInferSlideTitle(slide, index);
                });
                state.activeIndex = -1;
                this.pptxMarkDirty();
                this.pptxLoadSlide(activeIndex);
                this.pptxSetStatus('브랜드 키트를 전체 덱에 적용했습니다');
                return;
            }

            state.canvas.backgroundColor = brand.background;
            state.canvas.getObjects().forEach(obj => {
                this.pptxApplyBrandToObject(obj, brand);
                obj.setCoords?.();
            });
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
            this.pptxSetStatus('브랜드 키트를 현재 슬라이드에 적용했습니다');
        },

        pptxLockMasterObject(obj) {
            if (!obj) return obj;
            obj.notexMaster = true;
            obj.selectable = false;
            obj.evented = false;
            obj.lockMovementX = true;
            obj.lockMovementY = true;
            obj.lockScalingX = true;
            obj.lockScalingY = true;
            obj.lockRotation = true;
            return obj;
        },

        pptxDefaultMasterObjects(index, total, brand = this.pptxDefaultBrandKit()) {
            const line = new fabric.Line([72, 58, 1528, 58], {
                stroke: brand.accent,
                strokeWidth: 4,
                id: makeId(),
                notexKind: 'shape',
                notexName: 'master-top-rail',
            });
            const label = new fabric.Textbox('자료 기반 브리핑', {
                left: 72,
                top: 32,
                width: 420,
                fontSize: 20,
                fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                fontWeight: '800',
                fill: brand.ink,
                id: makeId(),
                notexKind: 'text',
                notexName: 'master-brand-label',
            });
            const page = new fabric.Textbox(`${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, {
                left: 1370,
                top: 30,
                width: 158,
                fontSize: 22,
                fontFamily: brand.font || BUILTIN_FONT_FAMILY,
                fontWeight: '900',
                textAlign: 'right',
                fill: brand.accent,
                id: makeId(),
                notexKind: 'text',
                notexName: 'master-page-number',
            });
            return [line, label, page].map(obj => this.pptxLockMasterObject(obj).toObject(FABRIC_EXTRA_PROPS));
        },

        pptxApplyMasterFromSelection() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const selected = this.pptxGetSelectedObjects().filter(obj => obj?.notexKind !== 'guide' && !obj.notexMaster);
            const activeIndex = state.activeIndex;
            this.pptxPersistActiveSlide();
            const brand = state.brandKit || this.pptxDefaultBrandKit();
            const masterObjects = selected.length
                ? selected.map(obj => this.pptxLockMasterObject({ ...obj.toObject(FABRIC_EXTRA_PROPS), id: makeId() }))
                : null;

            state.slides.forEach((slide, index) => {
                const objects = (slide.canvasJSON?.objects || []).filter(obj => !obj.notexMaster);
                const additions = masterObjects
                    ? masterObjects.map(obj => ({ ...JSON.parse(JSON.stringify(obj)), id: makeId() }))
                    : this.pptxDefaultMasterObjects(index, state.slides.length, brand);
                slide.canvasJSON = {
                    ...(slide.canvasJSON || { version: fabric.version }),
                    objects: [...additions, ...objects],
                };
                slide.htmlSnippet = this.pptxBuildSnippetFromJSON(slide, index);
                slide.title = this.pptxInferSlideTitle(slide, index);
            });

            state.activeIndex = -1;
            this.pptxMarkDirty();
            this.pptxLoadSlide(activeIndex);
            this.pptxSetStatus(selected.length ? '선택 개체를 슬라이드 마스터로 전체 덱에 적용했습니다' : '기본 슬라이드 마스터를 전체 덱에 적용했습니다');
        },

        pptxToggleAlignToSlide() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            state.alignToSlide = !state.alignToSlide;
            document.getElementById('pptxAlignToSlide')?.classList.toggle('active', state.alignToSlide);
            this.pptxSetStatus(state.alignToSlide ? '정렬 기준: 슬라이드' : '정렬 기준: 선택 영역');
        },

        pptxToggleGridSnap() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            state.snapToGrid = !state.snapToGrid;
            document.getElementById('pptxSnapGrid')?.classList.toggle('active', state.snapToGrid);
            this.pptxSetStatus(state.snapToGrid ? '그리드 스냅 켜짐' : '그리드 스냅 꺼짐');
        },

        pptxToggleSmartGuides() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            state.smartGuides = !state.smartGuides;
            if (!state.smartGuides) {
                this.pptxClearSmartGuides();
            }
            document.getElementById('pptxSmartGuides')?.classList.toggle('active', state.smartGuides);
            this.pptxSetStatus(state.smartGuides ? '스마트 가이드 켜짐' : '스마트 가이드 꺼짐');
        },

        pptxApplyLayout(kind) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas) return;
            const add = obj => {
                state.canvas.add(obj);
                return obj;
            };
            state.canvas.discardActiveObject();
            if (kind === 'title-body') {
                add(new fabric.Textbox('제목을 입력하세요', {
                    left: 110, top: 92, width: 1180, fontSize: 72, fontFamily: BUILTIN_FONT_FAMILY,
                    fontWeight: '800', fill: '#111827', lineHeight: 1.05, id: makeId(), notexKind: 'text',
                }));
                add(new fabric.Textbox('핵심 메시지를 입력하세요.\n두 번째 줄을 추가할 수 있습니다.', {
                    left: 116, top: 245, width: 980, fontSize: 34, fontFamily: BUILTIN_FONT_FAMILY,
                    fill: '#334155', lineHeight: 1.35, id: makeId(), notexKind: 'text',
                }));
            } else if (kind === 'two-column') {
                add(new fabric.Textbox('섹션 제목', {
                    left: 96, top: 76, width: 900, fontSize: 62, fontFamily: BUILTIN_FONT_FAMILY,
                    fontWeight: '800', fill: '#111827', id: makeId(), notexKind: 'text',
                }));
                [112, 840].forEach((left, index) => {
                    add(new fabric.Rect({
                        left, top: 210, width: 610, height: 460, rx: 22, ry: 22, fill: '#ffffff',
                        stroke: '#d8dee9', strokeWidth: 2, id: makeId(), notexKind: 'shape',
                    }));
                    add(new fabric.Textbox(index === 0 ? '왼쪽 핵심' : '오른쪽 핵심', {
                        left: left + 44, top: 255, width: 500, fontSize: 42, fontFamily: BUILTIN_FONT_FAMILY,
                        fontWeight: '700', fill: '#111827', id: makeId(), notexKind: 'text',
                    }));
                    add(new fabric.Textbox('세부 내용을 입력하세요.', {
                        left: left + 44, top: 335, width: 500, fontSize: 28, fontFamily: BUILTIN_FONT_FAMILY,
                        fill: '#475569', lineHeight: 1.35, id: makeId(), notexKind: 'text',
                    }));
                });
            }
            state.canvas.requestRenderAll();
            this.pptxPushHistory();
            this.pptxMarkDirty();
            this.pptxScheduleSync();
        },

        pptxAddSlide() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            this.pptxPersistActiveSlide();
            const index = state.slides.length;
            const model = this.pptxBuildFallbackSlideModel(this.createBlankPptSlideSnippet(index + 1), index);
            state.slides.push(model);
            this.pptxMarkDirty();
            this.pptxLoadSlide(index);
        },

        pptxDuplicateSlide() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            this.pptxPersistActiveSlide();
            const current = state.slides[state.activeIndex];
            const copy = JSON.parse(JSON.stringify(current));
            copy.id = makeId();
            copy.title = `${current.title || 'Slide'} 복사본`;
            state.slides.splice(state.activeIndex + 1, 0, copy);
            this.pptxMarkDirty();
            this.pptxLoadSlide(state.activeIndex + 1);
        },

        pptxDeleteSlide() {
            const state = this.pptSlideEditorState;
            if (!state || state.slides.length <= 1) {
                this.showWarn('마지막 슬라이드는 삭제할 수 없습니다');
                return;
            }
            state.slides.splice(state.activeIndex, 1);
            const next = Math.max(0, Math.min(state.activeIndex, state.slides.length - 1));
            this.pptxMarkDirty();
            this.pptxLoadSlide(next);
        },

        pptxMoveSlide(delta) {
            const state = this.pptSlideEditorState;
            if (!state) return;
            const next = state.activeIndex + delta;
            if (next < 0 || next >= state.slides.length) return;
            this.pptxPersistActiveSlide();
            const [slide] = state.slides.splice(state.activeIndex, 1);
            state.slides.splice(next, 0, slide);
            this.pptxMarkDirty();
            this.pptxLoadSlide(next);
        },

        pptxScheduleSync() {
            const state = this.pptSlideEditorState;
            if (!state) return;
            if (state.renderTimer) clearTimeout(state.renderTimer);
            document.getElementById('pptxCodeState')?.replaceChildren(document.createTextNode('pending'));
            state.renderTimer = window.setTimeout(() => {
                this.pptxPersistActiveSlide();
                this.pptxRenderSlideList();
                this.pptxRenderInspector();
                this.pptxUpdateHtmlCode(true);
            }, 220);
        },

        pptxUpdateHtmlCode(force = false) {
            const state = this.pptSlideEditorState;
            const textarea = document.getElementById('pptxHtmlCode');
            if (!state || !textarea) return;
            this.pptxPersistActiveSlide();
            const slide = state.slides[state.activeIndex];
            if (force || document.activeElement !== textarea) {
                textarea.value = slide.htmlSnippet || this.pptxBuildSnippetFromJSON(slide, state.activeIndex);
            }
            document.getElementById('pptxCodeState')?.replaceChildren(document.createTextNode('sync'));
            this.pptxSetStatus(`${state.slides.length}개 슬라이드 · ${state.canvas.getObjects().length}개 개체`);
        },

        async pptxApplyHtmlCode() {
            const state = this.pptSlideEditorState;
            const textarea = document.getElementById('pptxHtmlCode');
            if (!state || !textarea) return;
            const code = textarea.value.trim();
            if (!/<section\b/i.test(code) || !/\bslide\b/i.test(code)) {
                this.showError('HTML 코드에 .slide section이 필요합니다');
                return;
            }
            try {
                const model = await this.pptxBuildSlideModelFromSnippet(code, state.activeIndex);
                state.slides[state.activeIndex] = model;
                this.pptxMarkDirty();
                this.pptxLoadSlide(state.activeIndex);
                this.showToast('HTML 코드를 캔버스에 반영했습니다', 'success');
            } catch (error) {
                this.showError(`HTML 적용 실패: ${error.message}`);
            }
        },

        pptxPushHistory() {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || state.suppressCanvasEvents) return;
            const snapshot = JSON.stringify({
                background: state.canvas.backgroundColor,
                json: state.canvas.toJSON(FABRIC_EXTRA_PROPS),
            });
            if (state.history[state.history.length - 1] === snapshot) return;
            state.history.push(snapshot);
            if (state.history.length > HISTORY_LIMIT) state.history.shift();
            state.redo = [];
        },

        pptxRestoreHistory(snapshot) {
            const state = this.pptSlideEditorState;
            if (!state?.canvas || !snapshot) return;
            const parsed = JSON.parse(snapshot);
            state.suppressCanvasEvents = true;
            state.canvas.clear();
            state.canvas.backgroundColor = parsed.background || '#f6f1e7';
            state.canvas.loadFromJSON(parsed.json, () => {
                state.canvas.renderAll();
                state.suppressCanvasEvents = false;
                this.pptxMarkDirty();
                this.pptxScheduleSync();
            });
        },

        pptxUndo() {
            const state = this.pptSlideEditorState;
            if (!state || state.history.length <= 1) return;
            const current = state.history.pop();
            state.redo.push(current);
            this.pptxRestoreHistory(state.history[state.history.length - 1]);
        },

        pptxRedo() {
            const state = this.pptSlideEditorState;
            if (!state || !state.redo.length) return;
            const next = state.redo.pop();
            state.history.push(next);
            this.pptxRestoreHistory(next);
        },

        pptxFitCanvas() {
            const state = this.pptSlideEditorState;
            const shell = document.getElementById('pptxCanvasShell');
            const wrap = document.getElementById('pptxCanvasWrap');
            if (!state?.canvas || !shell || !wrap) return;
            const availableW = Math.max(320, shell.clientWidth - 52);
            const availableH = Math.max(220, shell.clientHeight - 52);
            const zoom = clamp(Math.min(availableW / SLIDE_W, availableH / SLIDE_H), 0.25, 1);
            state.zoom = zoom;
            state.canvas.setZoom(zoom);
            state.canvas.setDimensions({ width: SLIDE_W * zoom, height: SLIDE_H * zoom }, { cssOnly: true });
            wrap.style.width = `${SLIDE_W * zoom}px`;
            wrap.style.height = `${SLIDE_H * zoom}px`;
            state.canvas.requestRenderAll();
        },

        pptxMarkDirty() {
            const state = this.pptSlideEditorState;
            if (state) state.dirty = true;
        },

        pptxSetStatus(message) {
            const target = document.getElementById('pptxStatus');
            if (target) target.textContent = message;
        },

        async savePptSlideEditor() {
            const state = this.pptSlideEditorState;
            if (!state || !this.currentNotebook || state.saveInFlight) return;
            this.pptxPersistActiveSlide();
            const title = document.getElementById('pptxDeckTitle')?.value.trim() || state.note.title || '슬라이드';
            const snippets = state.slides.map((slide, index) => this.pptxBuildSnippetFromJSON(slide, index)).filter(Boolean);
            if (!snippets.length) {
                this.showError('저장할 슬라이드가 없습니다');
                return;
            }

            const saveBtn = document.getElementById('pptxEditorSave');
            const originalText = saveBtn?.textContent;
            state.saveInFlight = true;
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = '저장 중...';
            }

            try {
                const content = this.buildPptHtmlDocumentFromSnippets(snippets, snippets.length);
                const metadata = {
                    ...(state.note.metadata || {}),
                    ppt_render_mode: 'html',
                    html_deck: true,
                    slide_count: snippets.length,
                    generated_slide_count: snippets.length,
                    processed_slide_count: snippets.length,
                    failed_slide_count: 0,
                    slide_generation_progress: 100,
                    slide_generation_status: 'completed',
                    slide_generation_message: `${snippets.length}개 HTML 슬라이드 덱을 캔버스 편집기로 수정했습니다`,
                    slide_generation_renderer: 'html-first',
                    slide_generation_artifact: 'self-contained-html',
                    slide_generation_edit_mode: 'canvas',
                    slide_generation_editor: EDITOR_NAME,
                    slide_generation_edited_at: new Date().toISOString(),
                    speaker_notes: state.slides.map(slide => slide.speakerNotes || ''),
                    slides: Array.from({ length: snippets.length }, () => ''),
                };
                delete metadata.image_error;
                delete metadata.image_generation_disabled;
                delete metadata.html_slides;

                const updated = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${state.note.id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ title, content, metadata })
                });

                const normalized = this.upsertNoteState(updated);
                this.cleanupPptSlideEditor();
                await this.viewNote(normalized);
                this.setStatus('슬라이드 편집 내용을 저장했습니다');
                this.showToast('슬라이드가 업데이트되었습니다', 'success');
            } catch (error) {
                this.showError(`슬라이드 저장 실패: ${error.message}`);
            } finally {
                state.saveInFlight = false;
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = originalText || '저장';
                }
            }
        },
    });

    openNotebookPrototype.openPptxFabricEditor = openNotebookPrototype.openPptSlideEditor;
    window.NotexPptxEditorOpen = (app, note) => openNotebookPrototype.openPptxFabricEditor.call(app, note);
})();
