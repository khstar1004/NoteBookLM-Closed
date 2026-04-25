// Note list, viewer, editor, and export methods.
Object.assign(OpenNotebook.prototype, {
    async exportCurrentNote(note = this.currentNote) {
        if (!note) {
            this.showError('내보낼 노트가 없습니다');
            return;
        }

        const exportBtn = document.getElementById('btnExportNote');
        const originalHTML = exportBtn?.innerHTML;

        if (exportBtn) {
            exportBtn.disabled = true;
            exportBtn.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path d="M8 3v6"/>
                    <path d="m5.5 7.5 2.5 2.8 2.5-2.8"/>
                    <path d="M3.5 12.5h9"/>
                </svg>
            `;
        }

        try {
            if (note.type === 'mindmap') {
                const svgElement = document.querySelector('.note-view-content .mermaid-diagram svg');
                if (svgElement) {
                    const svgMarkup = this.serializeSvgElement(svgElement);
                    const fileName = this.buildClientExportFilename(note, '.svg');
                    this.triggerBrowserDownload(
                        new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }),
                        fileName
                    );
                    this.setStatus('마인드맵 SVG를 내보냈습니다');
                    this.showToast('마인드맵을 SVG로 내보냈습니다', 'success');
                    return;
                }

                const mermaidSource = this.extractMermaidSource(note.content);
                const fileName = this.buildClientExportFilename(note, '.mmd');
                this.triggerBrowserDownload(
                    new Blob([mermaidSource], { type: 'text/plain;charset=utf-8' }),
                    fileName
                );
                this.setStatus('마인드맵 원본을 내보냈습니다');
                this.showToast('마인드맵 원본을 내보냈습니다', 'success');
                return;
            }

            const fallbackExtension = note.type === 'ppt'
                ? '.zip'
                : (note.type === 'infograph' ? '.png' : '.md');

            await this.downloadFile(this.buildNoteExportUrl(note), {
                timeout: note.type === 'ppt' ? 180000 : 120000,
                fallbackFilename: this.buildClientExportFilename(note, fallbackExtension)
            });

            this.setStatus('노트를 내보냈습니다');
            this.showToast('내보내기가 완료되었습니다', 'success');
        } catch (error) {
            this.showError(`내보내기 실패: ${error.message}`);
        } finally {
            if (exportBtn) {
                exportBtn.disabled = false;
                exportBtn.innerHTML = originalHTML;
            }
        }
    },

    async exportCurrentNoteAsPdf(note = this.currentNote) {
        if (!note) {
            this.showError('PDF로 내보낼 노트가 없습니다');
            return;
        }

        const exportBtn = document.getElementById('btnExportNotePdf');
        const originalHTML = exportBtn?.innerHTML;

        if (exportBtn) {
            exportBtn.disabled = true;
            exportBtn.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
                    <path d="M4 2.5h5l3 3V13a1 1 0 0 1-1 1H4.8A1.3 1.3 0 0 1 3.5 12.7V3.8A1.3 1.3 0 0 1 4.8 2.5Z"/>
                    <path d="M9 2.5V6h3"/>
                    <path d="M5.2 11.2h5.6"/>
                </svg>
            `;
        }

        try {
            if (note.type === 'ppt') {
                await this.exportPptNoteAsPdf(note);
            } else {
                await this.exportRenderedNoteAsPdf(note);
            }

            this.setStatus('PDF 내보내기가 완료되었습니다');
            this.showToast('PDF 내보내기가 완료되었습니다', 'success');
        } catch (error) {
            this.showError(`PDF 내보내기 실패: ${error.message}`);
        } finally {
            if (exportBtn) {
                exportBtn.disabled = false;
                exportBtn.innerHTML = originalHTML;
            }
        }
    },

    async showNotesListTab() {
        const tabBtn = document.getElementById('tabBtnNotesList');
        tabBtn.classList.remove('hidden');
        this.ensureNotesDetailsView();

        this.switchPanelTab('notes_list');
    },

    closeNotesListTab() {
        const tabBtn = document.getElementById('tabBtnNotesList');
        tabBtn.classList.add('hidden');
        
        const notesDetailsView = document.querySelector('.notes-details-view');
        if (notesDetailsView) notesDetailsView.style.display = 'none';
        
        if (tabBtn.classList.contains('active')) {
            this.switchPanelTab('chat');
        }
    },

    closeNoteTab() {
        const noteViewContainer = document.querySelector('.note-view-container');
        if (noteViewContainer) noteViewContainer.remove();

        if (this.pptDeckObserver) {
            this.pptDeckObserver.disconnect();
            this.pptDeckObserver = null;
        }

        this.currentNote = null;
        
        const tabBtnNote = document.getElementById('tabBtnNote');
        if (tabBtnNote) tabBtnNote.style.display = 'none';

        this.switchPanelTab('chat');
    },

    ensureNotesDetailsView() {
        let notesDetailsView = document.querySelector('.notes-details-view');
        if (!notesDetailsView) {
            const chatWrapper = document.querySelector('.chat-messages-wrapper');
            notesDetailsView = document.createElement('div');
            notesDetailsView.className = 'notes-details-view';
            notesDetailsView.innerHTML = `
                <div class="notes-toolbar"></div>
                <div class="notes-compact-grid"></div>
            `;
            chatWrapper.insertAdjacentElement('afterend', notesDetailsView);
        }

        if (!notesDetailsView.querySelector('.notes-toolbar') || !notesDetailsView.querySelector('.notes-compact-grid')) {
            notesDetailsView.innerHTML = `
                <div class="notes-toolbar"></div>
                <div class="notes-compact-grid"></div>
            `;
        }

        return {
            container: notesDetailsView,
            toolbar: notesDetailsView.querySelector('.notes-toolbar'),
            grid: notesDetailsView.querySelector('.notes-compact-grid')
        };
    },

    normalizeNote(note) {
        return {
            ...note,
            metadata: note?.metadata && typeof note.metadata === 'object' ? note.metadata : {}
        };
    },

    getNotePlainText(content = '') {
        return String(content || '')
            .replace(/^#+\s+/gm, '')
            .replace(/\*\*/g, '')
            .replace(/\*/g, '')
            .replace(/`/g, '')
            .replace(/\ \[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\n+/g, ' ')
            .trim();
    },

    isNotePinned(note) {
        return Boolean(note?.metadata?.pinned);
    },

    getFilteredNotes() {
        const query = this.noteFilters.query.trim().toLowerCase();
        const type = this.noteFilters.type;
        const sort = this.noteFilters.sort;

        const notes = this.notes.filter(note => {
            if (type !== 'all' && note.type !== type) {
                return false;
            }

            if (!query) {
                return true;
            }

            const haystack = [
                note.title,
                note.content,
                note.type,
                this.noteTypeNameMap[note.type] || ''
            ].join(' ').toLowerCase();

            return haystack.includes(query);
        });

        return notes.sort((a, b) => {
            const pinnedDiff = Number(this.isNotePinned(b)) - Number(this.isNotePinned(a));
            if (pinnedDiff !== 0) {
                return pinnedDiff;
            }

            switch (sort) {
            case 'updated_asc':
                return new Date(a.updated_at || a.created_at) - new Date(b.updated_at || b.created_at);
            case 'title_asc':
                return (a.title || '').localeCompare(b.title || '', 'ko');
            case 'type_asc': {
                const typeDiff = (this.noteTypeNameMap[a.type] || a.type).localeCompare(this.noteTypeNameMap[b.type] || b.type, 'ko');
                if (typeDiff !== 0) {
                    return typeDiff;
                }
                return new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at);
            }
            case 'updated_desc':
            default:
                return new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at);
            }
        });
    },

    renderNotesToolbar() {
        const { toolbar } = this.ensureNotesDetailsView();
        if (!toolbar) return;

        const typeOptions = [...new Set(this.notes.map(note => note.type))]
            .sort((a, b) => (this.noteTypeNameMap[a] || a).localeCompare(this.noteTypeNameMap[b] || b, 'ko'))
            .map(type => `
                <option value="${type}" ${this.noteFilters.type === type ? 'selected' : ''}>
                    ${this.escapeHtml(this.noteTypeNameMap[type] || type)}
                </option>
            `)
            .join('');

        const visibleCount = this.getFilteredNotes().length;
        const pinnedCount = this.notes.filter(note => this.isNotePinned(note)).length;

        toolbar.innerHTML = `
            <div class="notes-toolbar-main">
                <div class="notes-search">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="7"></circle>
                        <path d="m20 20-3.5-3.5"></path>
                    </svg>
                    <input type="search" id="noteSearchInput" class="notes-search-input" placeholder="노트 검색" value="${this.escapeHtml(this.noteFilters.query)}">
                </div>
                <select id="noteTypeFilter" class="notes-filter-select">
                    <option value="all">전체 유형</option>
                    ${typeOptions}
                </select>
                <select id="noteSortSelect" class="notes-filter-select">
                    <option value="updated_desc" ${this.noteFilters.sort === 'updated_desc' ? 'selected' : ''}>최근 수정순</option>
                    <option value="updated_asc" ${this.noteFilters.sort === 'updated_asc' ? 'selected' : ''}>오래된순</option>
                    <option value="title_asc" ${this.noteFilters.sort === 'title_asc' ? 'selected' : ''}>이름순</option>
                    <option value="type_asc" ${this.noteFilters.sort === 'type_asc' ? 'selected' : ''}>유형순</option>
                </select>
                <button type="button" class="btn-text notes-toolbar-reset" id="btnClearNoteFilters">초기화</button>
            </div>
            <div class="notes-toolbar-meta">
                <span>${visibleCount} / ${this.notes.length}개 표시</span>
                <span>고정 ${pinnedCount}개</span>
            </div>
        `;

        const searchInput = toolbar.querySelector('#noteSearchInput');
        const typeFilter = toolbar.querySelector('#noteTypeFilter');
        const sortSelect = toolbar.querySelector('#noteSortSelect');
        const resetBtn = toolbar.querySelector('#btnClearNoteFilters');

        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                const cursorPosition = e.target.selectionStart ?? e.target.value.length;
                this.noteFilters.query = e.target.value;
                this.renderNotesCompactGrid();
                const refreshedInput = document.getElementById('noteSearchInput');
                if (refreshedInput) {
                    refreshedInput.focus();
                    refreshedInput.setSelectionRange(cursorPosition, cursorPosition);
                }
            });
        }

        if (typeFilter) {
            typeFilter.addEventListener('change', (e) => {
                this.noteFilters.type = e.target.value;
                this.renderNotesCompactGrid();
            });
        }

        if (sortSelect) {
            sortSelect.addEventListener('change', (e) => {
                this.noteFilters.sort = e.target.value;
                this.renderNotesCompactGrid();
            });
        }

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                this.noteFilters = {
                    query: '',
                    type: 'all',
                    sort: 'updated_desc'
                };
                this.renderNotesCompactGrid();
            });
        }
    },

    async renderNotesCompactGrid() {
        if (!this.currentNotebook) return;

        const { grid: container } = this.ensureNotesDetailsView();
        if (!container) return;

        this.renderNotesToolbar();

        const notes = this.getFilteredNotes();
        if (!this.notes.length) {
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

        if (!notes.length) {
            container.innerHTML = `
                <div class="notes-empty-state">
                    <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="28" cy="28" r="18"></circle>
                        <path d="m40 40 8 8"></path>
                    </svg>
                    <h3>조건에 맞는 노트가 없습니다</h3>
                    <p>검색어나 필터를 조정해 다른 노트를 찾아보세요.</p>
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
            card.classList.toggle('is-pinned', this.isNotePinned(note));

            card.innerHTML = `
                <button class="btn-delete-compact-note" title="노트 삭제">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M4.5 4.5L9.5 9.5M9.5 4.5L4.5 9.5"/>
                    </svg>
                </button>
                ${this.isNotePinned(note) ? `
                    <div class="note-pinned-chip">
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M5 2.5h6l-1.2 3.2 2.2 2.2v1.1H8.8V13.5l-.8.8-.8-.8V9H4V7.9l2.2-2.2L5 2.5z"/>
                        </svg>
                        고정
                    </div>
                ` : ''}
                <div class="note-type">${this.escapeHtml(this.noteTypeNameMap[note.type] || note.type)}</div>
                <h4 class="note-title">${this.escapeHtml(note.title)}</h4>
                <p class="note-preview">${this.escapeHtml(this.getNotePlainText(note.content))}</p>
                <div class="note-footer">
                    <span>${this.formatDate(note.updated_at || note.created_at)}</span>
                    <span>${note.source_ids?.length || 0} 자료</span>
                </div>
            `;

            const deleteBtn = card.querySelector('.btn-delete-compact-note');
            deleteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (confirm(`'${note.title}' 노트를 삭제하시겠습니까?`)) {
                    this.deleteNote(note.id);
                }
            });

            card.addEventListener('click', () => this.viewNote(note));
            container.appendChild(card);
        });
    },

    // Render notes compact grid for public notebooks (without API call)

    async renderNotesCompactGridPublic(notes) {
        const { toolbar, grid: container } = this.ensureNotesDetailsView();
        if (!container) return;
        if (toolbar) {
            toolbar.innerHTML = '';
        }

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
    },

    // 노트 메서드

    renderPrivateNotesList() {
        const container = document.getElementById('notesList');
        const template = document.getElementById('noteTemplate');
        const countHeader = document.querySelector('.section-notes .panel-title');

        if (!container || !template) return;

        const notes = [...this.notes].sort((a, b) => {
            const pinnedDiff = Number(this.isNotePinned(b)) - Number(this.isNotePinned(a));
            if (pinnedDiff !== 0) {
                return pinnedDiff;
            }
            return new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at);
        });

        if (countHeader) {
            countHeader.textContent = `노트 (${notes.length})`;
        }

        if (!notes.length) {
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
            const pinBadge = item.querySelector('.note-type-badge');

            item.dataset.id = note.id;
            item.classList.toggle('is-pinned', this.isNotePinned(note));

            if (this.isNotePinned(note)) {
                pinBadge.textContent = '고정';
                pinBadge.style.display = 'inline-flex';
            } else {
                pinBadge.style.display = 'none';
            }

            item.querySelector('.note-title').textContent = note.title;
            item.querySelector('.note-preview').textContent = this.getNotePlainText(note.content);
            item.querySelector('.note-date').textContent = this.formatDate(note.updated_at || note.created_at);
            item.querySelector('.note-sources').textContent = `${note.source_ids?.length || 0} 자료`;

            if (this.currentNote?.id === note.id) {
                item.classList.add('selected');
            }

            const deleteBtn = item.querySelector('.btn-delete-note');
            deleteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (confirm(`'${note.title}' 노트를 삭제하시겠습니까?`)) {
                    this.deleteNote(note.id);
                }
            });

            item.addEventListener('click', (e) => {
                if (!e.target.closest('.btn-delete-note')) {
                    this.viewNote(note);
                }
            });

            container.appendChild(clone);
        });
    },

    async loadNotes() {
        if (!this.currentNotebook) return;

        try {
            const cacheKey = `notes_${this.currentNotebook.id}`;
            const notes = await this.api(`/notebooks/${this.currentNotebook.id}/notes`);
            this.cache.set(cacheKey, notes);
            this.notes = notes.map(note => this.normalizeNote(note));
            this.currentNotebook.note_count = this.notes.length;

            const notebook = this.notebooks.find(item => item.id === this.currentNotebook.id);
            if (notebook) {
                notebook.note_count = this.notes.length;
            }

            if (this.currentNote?.id) {
                const refreshedCurrentNote = this.notes.find(note => note.id === this.currentNote.id);
                if (refreshedCurrentNote) {
                    this.currentNote = refreshedCurrentNote;
                } else if (document.querySelector('.note-view-container')) {
                    this.closeNoteTab();
                }
            }

            this.renderPrivateNotesList();

            if (document.querySelector('.notes-details-view')) {
                this.renderNotesCompactGrid();
            }

            this.updateStudioFocus();
            this.updateFooter();
        } catch (error) {
            console.error('노트를 불러오는 중 오류가 발생했습니다:', error);
        }
    },

    async viewNote(note) {
        note = this.normalizeNote(note);
        this.currentNote = note;

        // Debug: log note metadata
        debugLog('viewNote - metadata:', note.metadata);
        debugLog('viewNote - image_url:', note.metadata?.image_url);
        debugLog('viewNote - currentPublicToken:', this.currentPublicToken);

        // Rewrite image URLs for public notebooks
        const content = this.rewriteImageUrlsForPublic(note.content);
        const renderedContent = renderMarkdownSafe(content);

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
        const safeInfographicImageUrl = infographicImageUrl ? this.escapeHtml(infographicImageUrl) : '';

        debugLog('viewNote - originalImageUrl:', originalImageUrl);
        debugLog('viewNote - infographicImageUrl:', infographicImageUrl);

        const infographicHTML = infographicImageUrl
            ? `<div class="infographic-container">
                 <img src="${safeInfographicImageUrl}" alt="Infographic" class="infographic-image">
                 <div class="infographic-actions">
                    <a href="${safeInfographicImageUrl}" target="_blank" class="btn-text" rel="noopener noreferrer">큰 이미지 보기</a>
                  </div>
               </div>`
            : '';

        const normalizedPptSlides = this.normalizePptSlides(note.metadata?.slides);
        const readyPptSlides = this.countReadyPptSlides(normalizedPptSlides);
        const pptStatusHTML = note.type === 'ppt' ? this.renderPptStatusBanner(note) : '';
        const pptDeckHTML = note.type === 'ppt' ? this.renderPptDeck(note) : '';

        // Determine if we should show the text content
        const showMarkdownContent = (note.type !== 'infograph' && note.type !== 'ppt')
            || (!note.metadata?.image_url && !readyPptSlides && !pptDeckHTML);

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

        if (this.pptDeckObserver) {
            this.pptDeckObserver.disconnect();
            this.pptDeckObserver = null;
        }

        const isReadOnly = Boolean(this.currentPublicToken);
        const isPinned = this.isNotePinned(note);
        const hwpEditorActionHTML = !isReadOnly && note.type === 'hwp_document' ? `
                            <button class="btn-hwp-note-open" id="btnOpenNoteInHwp" title="이 노트 내용을 한글 문서 편집기로 열기">
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
                                    <path d="M4 2.5h5l3 3V13a1 1 0 0 1-1 1H4.8A1.3 1.3 0 0 1 3.5 12.7V3.8A1.3 1.3 0 0 1 4.8 2.5Z"/>
                                    <path d="M9 2.5V6h3"/>
                                    <path d="M6 9h4"/>
                                    <path d="M6 11.3h3"/>
                                </svg>
                                <span>한글 편집기로 열기</span>
                            </button>
                        ` : '';
        const hwpInlineActionHTML = !isReadOnly && note.type === 'hwp_document' ? `
                        <div class="hwp-note-bridge">
                            <div>
                                <strong>이 노트 본문을 그대로 한글 문서 편집기로 보냅니다.</strong>
                                <p>편집기에서 저장하면 현재 노트북 자료로 자동 추가됩니다.</p>
                            </div>
                            <button class="btn-primary btn-sm" id="btnOpenNoteInHwpInline">한글 편집기 열기</button>
                        </div>
                    ` : '';

        // Create note view container and insert it after chat-messages-wrapper
        const noteViewHTML = `
            <div class="note-view-container">
                <div class="note-view-header">
                    <div class="note-view-info">
                        <span class="note-view-type">${this.escapeHtml(this.noteTypeNameMap[note.type] || note.type)}</span>
                        ${isPinned ? '<span class="note-view-pin">고정됨</span>' : ''}
                        <span class="note-view-title-text">${this.escapeHtml(note.title)}</span>
                        <span class="note-view-meta-text">${this.formatDate(note.updated_at || note.created_at)}</span>
                    </div>
                    <div class="note-view-actions">
                        ${hwpEditorActionHTML}
                        ${isReadOnly ? '' : `
                            <button class="btn-icon" id="btnToggleNotePin" title="${isPinned ? '고정 해제' : '상단 고정'}">
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
                                    <path d="M5 2.5h6l-1.2 3.2 2.2 2.2v1.1H8.8V13.5l-.8.8-.8-.8V9H4V7.9l2.2-2.2L5 2.5z"/>
                                </svg>
                            </button>
                            <button class="btn-icon" id="btnEditNote" title="노트 수정">
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
                                    <path d="M3 11.5V13h1.5l7-7-1.5-1.5-7 7z"/>
                                    <path d="M9.5 4.5 11 6"/>
                                    <path d="M10.2 3.8 11.7 2.3a1.06 1.06 0 1 1 1.5 1.5L11.7 5.3"/>
                                </svg>
                            </button>
                        `}
                        <button class="btn-icon" id="btnExportNote" title="노트 내보내기">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                                <path d="M8 3v6"/>
                                <path d="m5.5 7.5 2.5 2.8 2.5-2.8"/>
                                <path d="M3.5 12.5h9"/>
                            </svg>
                        </button>
                        <button class="btn-icon" id="btnExportNotePdf" title="PDF 내보내기">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
                                <path d="M4 2.5h5l3 3V13a1 1 0 0 1-1 1H4.8A1.3 1.3 0 0 1 3.5 12.7V3.8A1.3 1.3 0 0 1 4.8 2.5Z"/>
                                <path d="M9 2.5V6h3"/>
                                <path d="M5.2 11.2h5.6"/>
                            </svg>
                        </button>
                        <button class="btn-copy-note" id="btnCopyNote" title="Markdown 복사">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="3" y="3" width="10" height="10" rx="1"/>
                                <path d="M7 3 L7 1 C7 1 13 1 13 1 L13 13 L11 13"/>
                            </svg>
                        </button>
                        ${isReadOnly ? '' : `
                            <button class="btn-icon btn-danger-outline" id="btnDeleteNoteView" title="노트 삭제">
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
                                    <path d="M3.5 4.5h9"/>
                                    <path d="M6.5 4.5V3.6A1.1 1.1 0 0 1 7.6 2.5h.8a1.1 1.1 0 0 1 1.1 1.1v.9"/>
                                    <path d="M5.5 6.5v5"/>
                                    <path d="M8 6.5v5"/>
                                    <path d="M10.5 6.5v5"/>
                                    <path d="M4.5 4.5l.6 8.1A1.1 1.1 0 0 0 6.2 13.6h3.6a1.1 1.1 0 0 0 1.1-1l.6-8.1"/>
                                </svg>
                            </button>
                        `}
                    </div>
                </div>
                <div class="note-view-content">
                    ${hwpInlineActionHTML}
                    <div class="note-edit-form hidden" id="noteEditForm">
                        <input type="text" id="noteTitleEditor" class="note-edit-title" maxlength="120" value="${this.escapeHtml(note.title)}">
                        <textarea id="noteContentEditor" class="note-edit-textarea" spellcheck="false">${this.escapeHtml(note.content || '')}</textarea>
                        <div class="note-edit-actions">
                            <button type="button" class="btn-primary btn-sm" id="btnSaveNoteEdit">저장</button>
                            <button type="button" class="btn-secondary btn-sm" id="btnCancelNoteEdit">취소</button>
                        </div>
                    </div>
                    <div class="note-render-shell" id="noteRenderShell">
                        ${infographicErrorHTML}
                        ${infographicHTML}
                        ${pptStatusHTML}
                        ${pptDeckHTML}
                        <div class="markdown-content" style="${showMarkdownContent ? '' : 'display:none'}">${renderedContent}</div>
                    </div>
                </div>
            </div>
        `;

        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        chatWrapper.insertAdjacentHTML('afterend', sanitizeHtml(noteViewHTML));

        if (pptDeckHTML) {
            this.hydratePptHtmlDeck(note);
            this.initializePptDeck();
        }

        if (!this.currentPublicToken && note.type === 'ppt' && this.currentNotebook) {
            if (this.isPptRenderPending(note)) {
                void this.pollNoteStatus(note.id);
            } else {
                this.clearNotePollingInterval(note.id);
            }
        }

        // Render Mermaid diagrams if any
        if (window.mermaid) {
            try {
                mermaid.initialize({ 
                    startOnLoad: false, 
                    theme: 'base',
                    securityLevel: 'strict',
                    fontFamily: 'var(--font-sans)',
                    themeVariables: {
                        primaryColor: '#eef4ff',
                        primaryTextColor: '#172554',
                        primaryBorderColor: '#1f5eff',
                        lineColor: '#315fbe',
                        secondaryColor: '#f8fafc',
                        tertiaryColor: '#ffffff',
                        fontSize: '14px',
                        mainBkg: '#eef4ff',
                        nodeBorder: '#1f5eff',
                        clusterBkg: '#f8fafc',
                        nodeTextColor: '#172554',
                        edgeColor: '#6b7c93'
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

        const exportBtn = document.getElementById('btnExportNote');
        if (exportBtn) {
            exportBtn.addEventListener('click', () => this.exportCurrentNote(note));
        }

        const exportPdfBtn = document.getElementById('btnExportNotePdf');
        if (exportPdfBtn) {
            exportPdfBtn.addEventListener('click', () => this.exportCurrentNoteAsPdf(note));
        }

        const openHwpButtons = [
            document.getElementById('btnOpenNoteInHwp'),
            document.getElementById('btnOpenNoteInHwpInline'),
        ].filter(Boolean);
        openHwpButtons.forEach(button => {
            button.addEventListener('click', () => {
                this.openNoteInHwpEditor(note);
            });
        });

        const togglePinBtn = document.getElementById('btnToggleNotePin');
        if (togglePinBtn) {
            togglePinBtn.addEventListener('click', () => this.toggleCurrentNotePinned());
        }

        const editNoteBtn = document.getElementById('btnEditNote');
        if (editNoteBtn) {
            editNoteBtn.addEventListener('click', () => this.startEditingCurrentNote());
        }

        const deleteNoteBtn = document.getElementById('btnDeleteNoteView');
        if (deleteNoteBtn) {
            deleteNoteBtn.addEventListener('click', async () => {
                if (confirm(`'${note.title}' 노트를 삭제하시겠습니까?`)) {
                    await this.deleteNote(note.id);
                }
            });
        }

        const saveEditBtn = document.getElementById('btnSaveNoteEdit');
        if (saveEditBtn) {
            saveEditBtn.addEventListener('click', () => this.saveCurrentNoteEdits());
        }

        const cancelEditBtn = document.getElementById('btnCancelNoteEdit');
        if (cancelEditBtn) {
            cancelEditBtn.addEventListener('click', () => this.cancelEditingCurrentNote());
        }

        const contentEditor = document.getElementById('noteContentEditor');
        if (contentEditor) {
            contentEditor.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    this.saveCurrentNoteEdits();
                } else if (e.key === 'Escape') {
                    this.cancelEditingCurrentNote();
                }
            });
        }

        // Highlight the selected note in the sidebar
        document.querySelectorAll('.note-item').forEach(el => {
            el.classList.remove('selected');
        });
        const noteItem = document.querySelector(`.note-item[data-id="${note.id}"]`);
        if (noteItem) {
            noteItem.classList.add('selected');
        }
        document.querySelectorAll('.compact-note-card').forEach(el => {
            el.classList.remove('selected');
        });
        const compactCard = document.querySelector(`.compact-note-card[data-note-id="${note.id}"]`);
        if (compactCard) {
            compactCard.classList.add('selected');
        }
    },

    upsertNoteState(note, options = {}) {
        const {
            renderLists = true,
            setCurrent = true,
        } = options;
        const normalized = this.normalizeNote(note);
        const index = this.notes.findIndex(item => item.id === normalized.id);
        if (index >= 0) {
            this.notes.splice(index, 1, normalized);
        } else {
            this.notes.unshift(normalized);
        }

        if (setCurrent) {
            this.currentNote = normalized;
        }

        if (this.currentNotebook) {
            this.cache.delete(`notes_${this.currentNotebook.id}`);
        }

        if (renderLists) {
            this.renderPrivateNotesList();
            if (document.querySelector('.notes-details-view')) {
                this.renderNotesCompactGrid();
            }
        }

        return normalized;
    },

    startEditingCurrentNote() {
        if (!this.currentNote) return;

        const editForm = document.getElementById('noteEditForm');
        const renderShell = document.getElementById('noteRenderShell');
        const titleInput = document.getElementById('noteTitleEditor');
        const contentInput = document.getElementById('noteContentEditor');

        if (!editForm || !renderShell || !titleInput || !contentInput) return;

        titleInput.value = this.currentNote.title || '';
        contentInput.value = this.currentNote.content || '';
        editForm.classList.remove('hidden');
        renderShell.classList.add('hidden');
        titleInput.focus();
        titleInput.select();
    },

    cancelEditingCurrentNote() {
        const editForm = document.getElementById('noteEditForm');
        const renderShell = document.getElementById('noteRenderShell');
        const titleInput = document.getElementById('noteTitleEditor');
        const contentInput = document.getElementById('noteContentEditor');

        if (!editForm || !renderShell) return;

        if (titleInput && this.currentNote) {
            titleInput.value = this.currentNote.title || '';
        }
        if (contentInput && this.currentNote) {
            contentInput.value = this.currentNote.content || '';
        }

        editForm.classList.add('hidden');
        renderShell.classList.remove('hidden');
    },

    async saveCurrentNoteEdits() {
        if (!this.currentNotebook || !this.currentNote) {
            return;
        }

        const titleInput = document.getElementById('noteTitleEditor');
        const contentInput = document.getElementById('noteContentEditor');
        const nextTitle = titleInput?.value.trim() || '';
        const nextContent = contentInput?.value ?? '';

        if (!nextTitle) {
            this.showError('노트 제목은 비워둘 수 없습니다');
            return;
        }

        const hasVisualAsset = Boolean(this.currentNote.metadata?.image_url)
            || this.countReadyPptSlides(this.normalizePptSlides(this.currentNote.metadata?.slides)) > 0;

        if (!nextContent.trim() && !hasVisualAsset) {
            this.showError('노트 내용은 비워둘 수 없습니다');
            return;
        }

        try {
            const updated = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${this.currentNote.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    title: nextTitle,
                    content: nextContent,
                    metadata: this.currentNote.metadata || {}
                })
            });

            const normalized = this.upsertNoteState(updated);
            await this.viewNote(normalized);
            this.setStatus('노트를 저장했습니다');
        } catch (error) {
            this.showError(`노트 저장 실패: ${error.message}`);
        }
    },

    async toggleCurrentNotePinned() {
        if (!this.currentNotebook || !this.currentNote) {
            return;
        }

        const nextPinned = !this.isNotePinned(this.currentNote);

        try {
            const updated = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${this.currentNote.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    title: this.currentNote.title,
                    content: this.currentNote.content,
                    metadata: {
                        ...(this.currentNote.metadata || {}),
                        pinned: nextPinned
                    }
                })
            });

            const normalized = this.upsertNoteState(updated);
            await this.viewNote(normalized);
            this.setStatus(nextPinned ? '노트를 상단에 고정했습니다' : '노트 고정을 해제했습니다');
        } catch (error) {
            this.showError(`노트 고정 상태 변경 실패: ${error.message}`);
        }
    },

    async deleteNote(id) {
        if (!this.currentNotebook) {
            this.showError('먼저 노트북을 선택하세요');
            return;
        }

        try {
            this.clearNotePollingInterval(id);
            this.pptCompletionNotified.delete(id);
            await this.api(`/notebooks/${this.currentNotebook.id}/notes/${id}`, {
                method: 'DELETE',
            });
            this.notes = this.notes.filter(note => note.id !== id);
            this.cache.delete(`notes_${this.currentNotebook.id}`);

            if (this.currentNote?.id === id) {
                this.closeNoteTab();
            }

            this.renderPrivateNotesList();
            if (document.querySelector('.notes-details-view')) {
                this.renderNotesCompactGrid();
            }
            await this.updateCurrentNotebookCounts();
            this.setStatus('노트를 삭제했습니다');
        } catch (error) {
            this.showError('노트 삭제 실패');
            await this.loadNotes();
        }
    }

    // 변환 메서드
});
