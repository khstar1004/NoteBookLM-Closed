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
        if (this.pptSlideEditorState) {
            this.cleanupPptSlideEditor();
        }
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
        const isHwpDocument = note.type === 'hwp_document';
        const renderedContent = isHwpDocument
            ? this.renderHwpFormattedDocument(note)
            : renderMarkdownSafe(content);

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
        const canEditPptSlides = !isReadOnly && this.canEditPptSlides(note);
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
                                <strong>이 노트 본문을 공무원 한글 문서 서식으로 편집기에 보냅니다.</strong>
                                <p>제목선, 메타행, 대분류, 글머리표, 표 서식을 적용해 열고 저장하면 현재 노트북 자료로 자동 추가됩니다.</p>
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
                            <button class="btn-icon" id="btnEditNote" title="${canEditPptSlides ? '슬라이드 편집' : '노트 수정'}">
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

        if (note.type === 'glossary') {
            this.enhanceGlossaryCardView(note);
        } else if (note.type === 'quiz') {
            this.enhanceQuizLearningView(note);
        } else if (note.type === 'data_table') {
            this.enhanceDataTableView(note);
        }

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
            this.renderDataChartNote(note);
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

    canEditPptSlides(note = this.currentNote) {
        return Boolean(note?.type === 'ppt' && this.isPptHtmlDeck(note) && !this.isPptRenderPending(note));
    },

    getPptSlideEditorTitleFromSnippet(snippet = '', fallback = '') {
        try {
            const doc = new DOMParser().parseFromString(`<main>${snippet}</main>`, 'text/html');
            const titleNode = doc.querySelector('h1,h2,h3,.title,.headline,.heading,.display-title');
            const title = String(titleNode?.textContent || '').replace(/\s+/g, ' ').trim();
            if (title) return title;
        } catch (error) {
            // Fall through to fallback.
        }
        return fallback;
    },

    createBlankPptSlideSnippet(slideNumber = 1) {
        const slideNo = String(slideNumber).padStart(2, '0');
        return `
<style>
.slide-${slideNo}{width:1600px;height:900px;overflow:hidden;background:#f6f1e7;color:#18130f;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:86px 96px;display:grid;grid-template-rows:auto 1fr auto;gap:48px}
.slide-${slideNo} h1{margin:0;font-size:82px;line-height:1.02;letter-spacing:0;word-break:keep-all}
.slide-${slideNo} p{max-width:920px;margin:0;font-size:30px;line-height:1.45;word-break:keep-all}
.slide-${slideNo} footer{display:flex;justify-content:space-between;border-top:2px solid rgba(169,4,11,.28);padding-top:20px;color:#867c6e;font-size:18px;font-weight:700}
</style>
<section class="slide slide-${slideNo}">
    <header><h1>새 슬라이드</h1></header>
    <main><p>핵심 메시지를 입력하세요.</p></main>
    <footer><span>Notex PPT</span><span>${slideNo}</span></footer>
</section>`.trim();
    },

    getPptSlideEditorTextNodesFromWrapper(wrapper) {
        if (!wrapper) return [];
        const candidates = Array.from(wrapper.querySelectorAll('h1,h2,h3,h4,p,li,strong,em,b,small,span,blockquote,dt,dd,th,td'))
            .filter(node => {
                if (node.closest('svg,script,style,[aria-hidden="true"]')) return false;
                if (node.children.length > 4) return false;
                const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
                return /[A-Za-z가-힣0-9]/.test(text) && text.length >= 2;
            });
        const seen = new Set();
        return candidates.filter(node => {
            const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
            const key = `${node.tagName}:${text}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }).slice(0, 24);
    },

    getPptSlideEditorTextFields(snippet = '') {
        try {
            const doc = new DOMParser().parseFromString(`<main>${this.sanitizePptHtmlSnippet(snippet)}</main>`, 'text/html');
            return this.getPptSlideEditorTextNodesFromWrapper(doc.body).map((node, index) => ({
                index,
                tag: node.tagName.toLowerCase(),
                value: String(node.textContent || '').replace(/\s+/g, ' ').trim()
            }));
        } catch (error) {
            return [];
        }
    },

    renumberPptSlideEditorSnippets(slides = []) {
        return slides.map((snippet, index) => {
            const slideNo = String(index + 1).padStart(2, '0');
            let next = String(snippet || '').trim();
            next = next.replace(/\bslide-\d{2}\b/g, `slide-${slideNo}`);
            return next;
        });
    },

    openPptSlideEditor(note = this.currentNote) {
        if (typeof window.NotexPptxEditorOpen === 'function') {
            window.NotexPptxEditorOpen(this, note);
            return;
        }
        if (!note || !this.currentNotebook || this.currentPublicToken) {
            this.showError('현재 노트북에서만 슬라이드를 편집할 수 있습니다');
            return;
        }
        if (!this.canEditPptSlides(note)) {
            this.showWarn(this.isPptRenderPending(note)
                ? '슬라이드 생성이 끝난 뒤 편집할 수 있습니다'
                : 'HTML 슬라이드 덱만 슬라이드 편집기로 열 수 있습니다');
            return;
        }

        const snippets = this.getPptHtmlSlideSnippets(note);
        const slides = snippets.length ? snippets : [this.createBlankPptSlideSnippet(1)];
        if (this.pptSlideEditorState) {
            this.cleanupPptSlideEditor();
        }
        this.pptSlideEditorState = {
            note: this.normalizeNote(note),
            slides: this.renumberPptSlideEditorSnippets(slides),
            activeIndex: 0,
            dirty: false,
            saveInFlight: false,
            previewTimer: null,
            resizeHandler: null,
        };

        const existingNoteView = document.querySelector('.note-view-container');
        if (existingNoteView) {
            existingNoteView.remove();
        }
        if (this.pptDeckObserver) {
            this.pptDeckObserver.disconnect();
            this.pptDeckObserver = null;
        }

        const editorHTML = `
            <div class="note-view-container slide-editor-container">
                <div class="note-view-header slide-editor-header">
                    <div class="note-view-info">
                        <span class="note-view-type">OpenPencil</span>
                        <span class="note-view-title-text">슬라이드 편집</span>
                        <span class="note-view-meta-text">${this.escapeHtml(note.title || '슬라이드')}</span>
                    </div>
                    <div class="note-view-actions">
                        <button type="button" class="btn-secondary btn-sm" id="btnPptSlideEditorBack">돌아가기</button>
                        <button type="button" class="btn-primary btn-sm" id="btnPptSlideEditorSave">저장</button>
                    </div>
                </div>
                <div class="note-view-content slide-editor-content">
                    <section class="open-pencil-slide-editor" data-open-pencil-local-editor>
                        <aside class="op-slide-rail">
                            <div class="op-panel-head">
                                <span>Slides</span>
                                <strong id="opSlideCount">${this.pptSlideEditorState.slides.length}</strong>
                            </div>
                            <div class="op-slide-list" id="opSlideList"></div>
                            <div class="op-slide-actions">
                                <button type="button" class="btn-secondary btn-sm" id="btnPptSlideAdd">추가</button>
                                <button type="button" class="btn-secondary btn-sm" id="btnPptSlideDuplicate">복제</button>
                            </div>
                        </aside>
                        <main class="op-canvas-panel">
                            <div class="op-canvas-toolbar">
                                <div>
                                    <span class="op-kicker">Canvas</span>
                                    <input type="text" id="opDeckTitle" class="op-title-input" maxlength="120" value="${this.escapeHtmlAttribute(note.title || '')}">
                                </div>
                                <div class="op-tool-group">
                                    <button type="button" class="btn-secondary btn-sm" id="btnPptSlideMoveUp">위로</button>
                                    <button type="button" class="btn-secondary btn-sm" id="btnPptSlideMoveDown">아래로</button>
                                    <button type="button" class="btn-secondary btn-sm btn-danger-outline" id="btnPptSlideDelete">삭제</button>
                                </div>
                            </div>
                            <div class="op-stage">
                                <div class="op-stage-frame" id="opSlidePreviewHost"></div>
                            </div>
                        </main>
                        <aside class="op-inspector">
                            <div class="op-panel-head">
                                <span>Inspector</span>
                                <strong id="opActiveSlideLabel">Slide 01</strong>
                            </div>
                            <div class="op-inspector-section">
                                <label class="op-field-label" for="opSlideRawEditor">HTML/CSS</label>
                                <textarea id="opSlideRawEditor" class="op-code-editor" spellcheck="false"></textarea>
                            </div>
                            <div class="op-inspector-section">
                                <div class="op-field-label">텍스트 레이어</div>
                                <div class="op-text-fields" id="opSlideTextFields"></div>
                            </div>
                        </aside>
                    </section>
                </div>
            </div>
        `;

        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        chatWrapper.insertAdjacentHTML('afterend', sanitizeHtml(editorHTML));
        this.bindPptSlideEditor();
        this.renderPptSlideEditor();
        this.switchPanelTab('note');
    },

    bindPptSlideEditor() {
        const state = this.pptSlideEditorState;
        if (!state) return;

        const markDirty = () => {
            state.dirty = true;
        };
        const schedulePreview = () => {
            if (state.previewTimer) {
                clearTimeout(state.previewTimer);
            }
            state.previewTimer = setTimeout(() => {
                this.refreshPptSlideEditorFrames();
            }, 180);
        };

        state.resizeHandler = () => {
            this.refreshPptSlideEditorFrames();
        };
        window.addEventListener('resize', state.resizeHandler, { passive: true });

        document.getElementById('btnPptSlideEditorBack')?.addEventListener('click', () => {
            if (state.dirty && !confirm('저장하지 않은 슬라이드 편집을 취소하고 돌아가시겠습니까?')) {
                return;
            }
            this.cleanupPptSlideEditor();
            this.viewNote(this.currentNote);
        });

        document.getElementById('btnPptSlideEditorSave')?.addEventListener('click', () => this.savePptSlideEditor());
        document.getElementById('opDeckTitle')?.addEventListener('input', markDirty);

        document.getElementById('btnPptSlideAdd')?.addEventListener('click', () => {
            const insertAt = state.activeIndex + 1;
            state.slides.splice(insertAt, 0, this.createBlankPptSlideSnippet(insertAt + 1));
            state.slides = this.renumberPptSlideEditorSnippets(state.slides);
            state.activeIndex = insertAt;
            markDirty();
            this.renderPptSlideEditor();
        });

        document.getElementById('btnPptSlideDuplicate')?.addEventListener('click', () => {
            const copy = state.slides[state.activeIndex] || this.createBlankPptSlideSnippet(state.activeIndex + 1);
            state.slides.splice(state.activeIndex + 1, 0, copy);
            state.slides = this.renumberPptSlideEditorSnippets(state.slides);
            state.activeIndex += 1;
            markDirty();
            this.renderPptSlideEditor();
        });

        document.getElementById('btnPptSlideDelete')?.addEventListener('click', () => {
            if (state.slides.length <= 1) {
                this.showWarn('슬라이드는 최소 1장 필요합니다');
                return;
            }
            state.slides.splice(state.activeIndex, 1);
            state.slides = this.renumberPptSlideEditorSnippets(state.slides);
            state.activeIndex = Math.min(state.activeIndex, state.slides.length - 1);
            markDirty();
            this.renderPptSlideEditor();
        });

        document.getElementById('btnPptSlideMoveUp')?.addEventListener('click', () => {
            if (state.activeIndex <= 0) return;
            const current = state.slides.splice(state.activeIndex, 1)[0];
            state.activeIndex -= 1;
            state.slides.splice(state.activeIndex, 0, current);
            state.slides = this.renumberPptSlideEditorSnippets(state.slides);
            markDirty();
            this.renderPptSlideEditor();
        });

        document.getElementById('btnPptSlideMoveDown')?.addEventListener('click', () => {
            if (state.activeIndex >= state.slides.length - 1) return;
            const current = state.slides.splice(state.activeIndex, 1)[0];
            state.activeIndex += 1;
            state.slides.splice(state.activeIndex, 0, current);
            state.slides = this.renumberPptSlideEditorSnippets(state.slides);
            markDirty();
            this.renderPptSlideEditor();
        });

        const rawEditor = document.getElementById('opSlideRawEditor');
        rawEditor?.addEventListener('input', (event) => {
            state.slides[state.activeIndex] = event.target.value;
            markDirty();
            schedulePreview();
        });
        rawEditor?.addEventListener('blur', () => this.renderPptSlideEditorInspector());
    },

    cleanupPptSlideEditor() {
        const state = this.pptSlideEditorState;
        if (state?.previewTimer) {
            clearTimeout(state.previewTimer);
        }
        if (state?.resizeHandler) {
            window.removeEventListener('resize', state.resizeHandler);
        }
        this.pptSlideEditorState = null;
    },

    renderPptSlideEditor() {
        this.renderPptSlideEditorSlideList();
        this.renderPptSlideEditorInspector();
        this.refreshPptSlideEditorFrames();
    },

    renderPptSlideEditorSlideList() {
        const state = this.pptSlideEditorState;
        const list = document.getElementById('opSlideList');
        const count = document.getElementById('opSlideCount');
        if (!state || !list) return;

        if (count) {
            count.textContent = String(state.slides.length);
        }

        list.innerHTML = state.slides.map((snippet, index) => {
            const title = this.getPptSlideEditorTitleFromSnippet(snippet, `Slide ${String(index + 1).padStart(2, '0')}`);
            return `
                <button type="button" class="op-slide-thumb ${index === state.activeIndex ? 'active' : ''}" data-op-slide-index="${index}">
                    <span class="op-slide-thumb-no">${String(index + 1).padStart(2, '0')}</span>
                    <span class="op-slide-thumb-frame" data-op-slide-thumb-frame="${index}"></span>
                    <strong>${this.escapeHtml(title)}</strong>
                </button>
            `;
        }).join('');

        list.querySelectorAll('[data-op-slide-index]').forEach(button => {
            button.addEventListener('click', () => {
                const nextIndex = Number(button.dataset.opSlideIndex);
                if (!Number.isFinite(nextIndex)) return;
                state.activeIndex = nextIndex;
                this.renderPptSlideEditor();
            });
        });
    },

    renderPptSlideEditorInspector() {
        const state = this.pptSlideEditorState;
        if (!state) return;

        const index = state.activeIndex;
        const snippet = state.slides[index] || '';
        const label = document.getElementById('opActiveSlideLabel');
        const rawEditor = document.getElementById('opSlideRawEditor');
        const fieldsHost = document.getElementById('opSlideTextFields');

        if (label) {
            label.textContent = `Slide ${String(index + 1).padStart(2, '0')}`;
        }
        if (rawEditor && rawEditor.value !== snippet) {
            rawEditor.value = snippet;
        }
        if (!fieldsHost) return;

        const fields = this.getPptSlideEditorTextFields(snippet);
        fieldsHost.innerHTML = fields.length ? fields.map(field => `
            <label class="op-text-field">
                <span>${this.escapeHtml(field.tag.toUpperCase())}</span>
                <textarea data-op-text-field="${field.index}" rows="${field.value.length > 80 ? 3 : 2}">${this.escapeHtml(field.value)}</textarea>
            </label>
        `).join('') : `
            <div class="op-empty-text-fields">편집 가능한 텍스트 레이어가 없습니다</div>
        `;

        fieldsHost.querySelectorAll('[data-op-text-field]').forEach(input => {
            input.addEventListener('input', (event) => {
                const fieldIndex = Number(event.target.dataset.opTextField);
                this.updatePptSlideEditorTextField(fieldIndex, event.target.value);
            });
        });
    },

    updatePptSlideEditorTextField(fieldIndex, value) {
        const state = this.pptSlideEditorState;
        if (!state || !Number.isFinite(fieldIndex)) return;

        try {
            const doc = new DOMParser().parseFromString(`<main>${state.slides[state.activeIndex] || ''}</main>`, 'text/html');
            const wrapper = doc.body;
            const nodes = this.getPptSlideEditorTextNodesFromWrapper(wrapper);
            const target = nodes[fieldIndex];
            if (!target) return;
            target.textContent = value;
            state.slides[state.activeIndex] = wrapper.querySelector('main')?.innerHTML?.trim() || wrapper.innerHTML.trim();
            state.dirty = true;

            const rawEditor = document.getElementById('opSlideRawEditor');
            if (rawEditor) {
                rawEditor.value = state.slides[state.activeIndex];
            }
            this.refreshPptSlideEditorFrames();
        } catch (error) {
            console.warn('failed to update slide text field:', error);
        }
    },

    mountPptSlideEditorFrame(host, snippet = '', title = '', slideNumber = 1) {
        if (!host) return;
        host.innerHTML = '';
        const frame = document.createElement('iframe');
        frame.className = 'op-slide-frame';
        frame.setAttribute('sandbox', '');
        frame.setAttribute('title', title || 'slide preview');
        frame.setAttribute('width', '1600');
        frame.setAttribute('height', '900');
        frame.srcdoc = this.buildPptHtmlSlideDocument(snippet, slideNumber);
        host.appendChild(frame);
        const syncScale = () => this.syncPptSlideEditorFrameScale(host, frame);
        frame.addEventListener('load', syncScale, { once: true });
        requestAnimationFrame(syncScale);
    },

    syncPptSlideEditorFrameScale(host, frame = host?.querySelector?.('.op-slide-frame')) {
        if (!host || !frame) return;
        const width = Math.max(1, host.clientWidth || host.getBoundingClientRect().width || 1600);
        const scale = width / 1600;
        frame.style.transform = `scale(${scale})`;
    },

    refreshPptSlideEditorFrames() {
        const state = this.pptSlideEditorState;
        if (!state) return;

        const previewHost = document.getElementById('opSlidePreviewHost');
        this.mountPptSlideEditorFrame(previewHost, state.slides[state.activeIndex], `Slide ${state.activeIndex + 1}`, state.activeIndex + 1);

        document.querySelectorAll('[data-op-slide-thumb-frame]').forEach(host => {
            const index = Number(host.dataset.opSlideThumbFrame);
            if (!Number.isFinite(index)) return;
            this.mountPptSlideEditorFrame(host, state.slides[index], `Slide ${index + 1} thumbnail`, index + 1);
        });
    },

    async savePptSlideEditor() {
        const state = this.pptSlideEditorState;
        if (!state || !this.currentNotebook) return;
        if (state.saveInFlight) return;

        const title = document.getElementById('opDeckTitle')?.value.trim() || state.note.title || '슬라이드';
        const slides = this.renumberPptSlideEditorSnippets(state.slides).filter(item => String(item || '').trim());
        if (!slides.length) {
            this.showError('저장할 슬라이드가 없습니다');
            return;
        }

        const saveBtn = document.getElementById('btnPptSlideEditorSave');
        const originalText = saveBtn?.textContent;
        state.saveInFlight = true;
        if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.textContent = '저장 중...';
        }

        try {
            const content = this.buildPptHtmlDocumentFromSnippets(slides, slides.length);
            const metadata = {
                ...(state.note.metadata || {}),
                ppt_render_mode: 'html',
                html_deck: true,
                slide_count: slides.length,
                generated_slide_count: slides.length,
                processed_slide_count: slides.length,
                failed_slide_count: 0,
                slide_generation_progress: 100,
                slide_generation_status: 'completed',
                slide_generation_message: `${slides.length}개 HTML 슬라이드 덱을 편집했습니다`,
                slide_generation_renderer: 'html-first',
                slide_generation_artifact: 'self-contained-html',
                slide_generation_edit_mode: 'open-pencil-local',
                slide_generation_editor: 'open-pencil-local',
                slide_generation_edited_at: new Date().toISOString(),
                slides: Array.from({ length: slides.length }, () => ''),
            };
            delete metadata.image_error;
            delete metadata.html_slides;

            const updated = await this.api(`/notebooks/${this.currentNotebook.id}/notes/${state.note.id}`, {
                method: 'PUT',
                body: JSON.stringify({
                    title,
                    content,
                    metadata
                })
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

    enhanceGlossaryCardView(note) {
        const renderShell = document.getElementById('noteRenderShell');
        const content = renderShell?.querySelector('.markdown-content');
        if (!renderShell || !content || content.classList.contains('glossary-source-hidden')) return;

        const sections = this.extractGlossarySections(content);
        if (!sections.length) return;

        const glossaryView = document.createElement('section');
        glossaryView.className = 'glossary-card-view';
        glossaryView.innerHTML = `
            <header class="glossary-card-header">
                <div>
                    <span class="glossary-card-kicker">AI 용어집</span>
                    <h2>${this.escapeHtml(note.title || '용어집')}</h2>
                    <p>핵심 개념을 카드로 훑어보고 필요한 용어를 빠르게 확인합니다.</p>
                </div>
                <span class="glossary-card-count">${sections.reduce((sum, section) => sum + section.terms.length, 0)}개 용어</span>
            </header>
            <div class="glossary-section-tabs"></div>
            <div class="glossary-card-grid"></div>
        `;

        const tabs = glossaryView.querySelector('.glossary-section-tabs');
        const grid = glossaryView.querySelector('.glossary-card-grid');
        const renderCards = (activeIndex = -1) => {
            tabs.querySelectorAll('button').forEach((button, index) => {
                button.classList.toggle('active', index - 1 === activeIndex);
            });

            const visibleSections = activeIndex >= 0 ? [sections[activeIndex]] : sections;
            grid.innerHTML = visibleSections.map(section => section.terms.map(term => `
                <article class="glossary-term-card">
                    <span class="glossary-term-section">${this.escapeHtml(section.title)}</span>
                    <h3>${this.escapeHtml(term.term)}</h3>
                    <ul>
                        ${term.points.map(point => `<li>${this.escapeHtml(point)}</li>`).join('')}
                    </ul>
                </article>
            `).join('')).join('');
        };

        tabs.innerHTML = `
            <button type="button" class="active">전체</button>
            ${sections.map(section => `<button type="button">${this.escapeHtml(section.title)}</button>`).join('')}
        `;
        tabs.querySelectorAll('button').forEach((button, index) => {
            button.addEventListener('click', () => renderCards(index - 1));
        });

        renderCards(-1);
        content.classList.add('glossary-source-hidden');
        content.style.display = 'none';
        renderShell.insertBefore(glossaryView, content);
    },

    extractGlossarySections(content) {
        const sections = [];
        let currentSection = null;
        let currentTerm = null;

        Array.from(content.children).forEach(node => {
            const tag = node.tagName;
            const text = (node.textContent || '').trim();
            if (!text) return;

            if (/^H[12]$/.test(tag)) {
                currentSection = {
                    title: text.replace(/^\d+\.\s*/, ''),
                    terms: []
                };
                sections.push(currentSection);
                currentTerm = null;
                return;
            }

            if (!currentSection) {
                currentSection = { title: '핵심 용어', terms: [] };
                sections.push(currentSection);
            }

            const strongText = node.querySelector?.('strong')?.textContent?.trim() || '';
            const termMatch = (strongText || text).match(/^\[?([^\]\n:：]{2,60})\]?$/);
            if ((tag === 'P' || /^H[3456]$/.test(tag)) && termMatch) {
                currentTerm = {
                    term: termMatch[1].trim(),
                    points: []
                };
                currentSection.terms.push(currentTerm);
                return;
            }

            if (tag === 'UL' || tag === 'OL') {
                const points = Array.from(node.querySelectorAll(':scope > li'))
                    .map(item => (item.textContent || '').trim())
                    .filter(Boolean);
                if (points.length) {
                    if (!currentTerm) {
                        currentTerm = { term: currentSection.title, points: [] };
                        currentSection.terms.push(currentTerm);
                    }
                    currentTerm.points.push(...points);
                }
            }
        });

        return sections
            .map(section => ({
                ...section,
                terms: section.terms.filter(term => term.term && term.points.length)
            }))
            .filter(section => section.terms.length);
    },

    enhanceQuizLearningView(note) {
        const renderShell = document.getElementById('noteRenderShell');
        const content = document.querySelector('.note-view-content .markdown-content');
        if (!renderShell || !content || content.classList.contains('quiz-source-hidden')) return;

        const questions = this.parseQuizQuestions(note.content || content.textContent || '');
        if (!questions.length) {
            this.enhanceQuizPaperView();
            return;
        }

        const quizView = document.createElement('section');
        quizView.className = 'quiz-learning-view';
        const sourceCount = Array.isArray(note.source_ids) ? note.source_ids.length : 0;
        quizView.innerHTML = `
            <div class="quiz-app-crumb">스튜디오 <span>›</span> 앱</div>
            <header class="quiz-learning-header">
                <div>
                    <h2 class="quiz-app-title">AI 플래시카드</h2>
                    <p>소스 ${sourceCount || questions.length}개 기반</p>
                </div>
                <div class="quiz-learning-tabs">
                    <button type="button" class="active" data-mode="card">플래시카드</button>
                    <button type="button" data-mode="quiz">퀴즈</button>
                </div>
            </header>
            <p class="quiz-app-hint">'스페이스바'를 눌러 뒤집기, ← / →를 눌러 이동</p>
            <div class="quiz-learning-stage" data-mode="card">
                <button type="button" class="quiz-nav quiz-prev" title="이전 문항" aria-label="이전 문항">←</button>
                <div class="quiz-card-panel"></div>
                <button type="button" class="quiz-nav quiz-next" title="다음 문항" aria-label="다음 문항">→</button>
            </div>
            <footer class="quiz-learning-footer">
                <button type="button" class="quiz-reset" title="처음부터 다시 보기">↻</button>
                <div class="quiz-progress"><span></span></div>
                <strong class="quiz-counter"></strong>
            </footer>
            <div class="quiz-check-row">
                <button type="button" class="quiz-check-correct">정답</button>
                <button type="button" class="quiz-check-wrong">오답</button>
            </div>
        `;

        let index = 0;
        let mode = 'card';
        let revealed = false;
        const panel = quizView.querySelector('.quiz-card-panel');
        const progress = quizView.querySelector('.quiz-progress span');
        const counter = quizView.querySelector('.quiz-counter');
        const correctBtn = quizView.querySelector('.quiz-check-correct');
        const wrongBtn = quizView.querySelector('.quiz-check-wrong');
        const results = new Array(questions.length).fill(null);

        const render = () => {
            const item = questions[index];
            const answerText = item.answer || '정답 정보가 원문에 포함되어 있습니다.';
            const explanation = item.explanation || '해설은 원문 정답 영역을 확인하세요.';
            const optionsHTML = item.options.length ? `
                <div class="quiz-option-list">
                    ${item.options.map(option => `
                        <button type="button" class="quiz-option" data-label="${this.escapeHtml(option.label)}">
                            <span>${this.escapeHtml(option.label)}</span>
                            <strong>${this.escapeHtml(option.text)}</strong>
                        </button>
                    `).join('')}
                </div>
            ` : '';

            panel.innerHTML = mode === 'card' ? `
                <article class="quiz-flashcard ${revealed ? 'is-revealed' : ''}">
                    <span class="quiz-index">${index + 1} / ${questions.length}</span>
                    <h3>${this.escapeHtml(item.question)}</h3>
                    <button type="button" class="quiz-reveal">${revealed ? '문제 보기' : '정답 보기'}</button>
                    <div class="quiz-answer-panel">
                        <strong>${this.escapeHtml(answerText)}</strong>
                        <p>${this.escapeHtml(explanation)}</p>
                    </div>
                </article>
            ` : `
                <article class="quiz-solve-card">
                    <span class="quiz-index">${index + 1} / ${questions.length}</span>
                    <h3>${this.escapeHtml(item.question)}</h3>
                    ${optionsHTML || `<button type="button" class="quiz-reveal">정답 보기</button>`}
                    <div class="quiz-answer-panel ${revealed ? 'show' : ''}">
                        <strong>${this.escapeHtml(answerText)}</strong>
                        <p>${this.escapeHtml(explanation)}</p>
                    </div>
                </article>
            `;

            progress.style.width = `${((index + 1) / questions.length) * 100}%`;
            const correctCount = results.filter(Boolean).length;
            counter.textContent = `${index + 1} / ${questions.length} 카드 · 정답 ${correctCount}`;
            correctBtn.classList.toggle('active', results[index] === true);
            wrongBtn.classList.toggle('active', results[index] === false);

            panel.querySelector('.quiz-reveal')?.addEventListener('click', () => {
                revealed = !revealed;
                render();
            });

            panel.querySelectorAll('.quiz-option').forEach(button => {
                button.addEventListener('click', () => {
                    const selected = button.dataset.label || '';
                    const correct = this.isQuizOptionCorrect(item.answer, selected, button.textContent || '');
                    panel.querySelectorAll('.quiz-option').forEach(optionButton => {
                        optionButton.disabled = true;
                        if (this.isQuizOptionCorrect(item.answer, optionButton.dataset.label || '', optionButton.textContent || '')) {
                            optionButton.classList.add('correct');
                        }
                    });
                    button.classList.add(correct ? 'selected-correct' : 'selected-wrong');
                    panel.querySelector('.quiz-answer-panel')?.classList.add('show');
                    revealed = true;
                });
            });
        };

        const goPrev = () => {
            index = (index - 1 + questions.length) % questions.length;
            revealed = false;
            render();
        };
        const goNext = () => {
            index = (index + 1) % questions.length;
            revealed = false;
            render();
        };

        quizView.querySelector('.quiz-prev').addEventListener('click', goPrev);
        quizView.querySelector('.quiz-next').addEventListener('click', goNext);
        quizView.querySelector('.quiz-reset').addEventListener('click', () => {
            index = 0;
            revealed = false;
            results.fill(null);
            render();
        });
        correctBtn.addEventListener('click', () => {
            results[index] = true;
            render();
        });
        wrongBtn.addEventListener('click', () => {
            results[index] = false;
            render();
        });
        quizView.querySelectorAll('.quiz-learning-tabs button').forEach(button => {
            button.addEventListener('click', () => {
                mode = button.dataset.mode || 'card';
                revealed = false;
                quizView.querySelector('.quiz-learning-stage').dataset.mode = mode;
                quizView.querySelectorAll('.quiz-learning-tabs button').forEach(tab => tab.classList.toggle('active', tab === button));
                render();
            });
        });
        quizView.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                goPrev();
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                goNext();
            } else if (event.key === ' ') {
                event.preventDefault();
                revealed = !revealed;
                render();
            }
        });
        quizView.tabIndex = 0;

        render();
        content.classList.add('quiz-source-hidden');
        content.style.display = 'none';
        renderShell.insertBefore(quizView, content);
    },

    enhanceDataTableView(note) {
        const renderShell = document.getElementById('noteRenderShell');
        const content = renderShell?.querySelector('.markdown-content');
        if (!renderShell || !content || content.classList.contains('data-table-source-hidden')) return;

        const tables = Array.from(content.querySelectorAll('table'));
        if (!tables.length) return;

        const tableView = document.createElement('section');
        tableView.className = 'notebooklm-table-view';
        tableView.innerHTML = `
            <header class="notebooklm-table-header">
                <div>
                    <h2>${this.escapeHtml(note.title || '데이터 표')}</h2>
                    <p>Based on ${Array.isArray(note.source_ids) ? note.source_ids.length : 0} sources</p>
                </div>
            </header>
            <div class="notebooklm-table-stack"></div>
        `;

        const stack = tableView.querySelector('.notebooklm-table-stack');
        tables.forEach((table, index) => {
            const previousHeading = this.findPreviousTableHeading(table);
            const panel = document.createElement('article');
            panel.className = 'notebooklm-table-panel';
            panel.innerHTML = previousHeading ? `<h3>${this.escapeHtml(previousHeading)}</h3>` : (tables.length > 1 ? `<h3>Table ${index + 1}</h3>` : '');
            const tableScroll = document.createElement('div');
            tableScroll.className = 'notebooklm-table-scroll';
            tableScroll.appendChild(table.cloneNode(true));
            panel.appendChild(tableScroll);
            stack.appendChild(panel);
        });

        content.classList.add('data-table-source-hidden');
        content.style.display = 'none';
        renderShell.classList.add('notebooklm-table-shell');
        renderShell.insertBefore(tableView, content);
    },

    findPreviousTableHeading(table) {
        let node = table.previousElementSibling;
        while (node) {
            if (/^H[1-4]$/.test(node.tagName)) {
                return (node.textContent || '').trim();
            }
            node = node.previousElementSibling;
        }
        return '';
    },

    parseQuizQuestions(markdown = '') {
        const source = String(markdown || '').replace(/\r\n/g, '\n');
        const matches = [...source.matchAll(/(?:^|\n)(?:#{1,6}\s*)?(문항|문제)\s*(\d+)[\.\s]+([\s\S]*?)(?=\n(?:#{1,6}\s*)?(?:문항|문제)\s*\d+[\.\s]+|$)/g)];

        return matches.map(match => {
            const block = match[3].trim();
            const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
            const detailsText = lines
                .filter(line => !/^<summary/i.test(line))
                .join(' ')
                .replace(/<\/?(details|summary)>/g, ' ')
                .replace(/\[보기\]|\[해설\]/g, ' ');
            const firstLine = lines[0] || block;
            const cleanFirstLine = firstLine.replace(/<\/?[^>]+>/g, '').replace(/\*\*/g, '').trim();
            const answerMatch = detailsText.match(/정답\s*[:：]\s*([\s\S]*?)(?=\s*해설\s*[:：]|$)/);
            const explanationMatch = detailsText.match(/해설\s*[:：]\s*([\s\S]+)$/);
            const optionLines = lines
                .map(line => line.replace(/^[-*]\s*/, '').replace(/\*\*/g, '').trim())
                .filter(line => /^[가-라A-D][\)\.]\s+/.test(line));
            const optionRegex = /([가-라A-D])[\)\.]\s*([\s\S]*?)(?=\s+[가-라A-D][\)\.]|$)/g;
            const options = [];
            if (optionLines.length) {
                optionLines.forEach(line => {
                    const optionMatch = line.match(/^([가-라A-D])[\)\.]\s+([\s\S]+)$/);
                    if (optionMatch) {
                        options.push({
                            label: optionMatch[1],
                            text: optionMatch[2].trim()
                        });
                    }
                });
            } else {
                let optionMatch;
                while ((optionMatch = optionRegex.exec(cleanFirstLine)) !== null) {
                    options.push({
                        label: optionMatch[1],
                        text: optionMatch[2].trim()
                    });
                }
            }

            const firstOptionIndex = cleanFirstLine.search(/\s[가-라A-D][\)\.]\s*/);
            const question = options.length
                ? cleanFirstLine.slice(0, firstOptionIndex >= 0 ? firstOptionIndex : cleanFirstLine.length).trim()
                : cleanFirstLine.replace(/\s*정답\s*[:：].*$/g, '').trim();

            return {
                question: question || cleanFirstLine,
                options,
                answer: answerMatch?.[1]?.trim() || '',
                explanation: explanationMatch?.[1]?.trim() || ''
            };
        }).filter(item => item.question);
    },

    isQuizOptionCorrect(answer = '', label = '', optionText = '') {
        const normalizedAnswer = String(answer || '').toLowerCase();
        const normalizedLabel = String(label || '').toLowerCase();
        const normalizedOption = String(optionText || '').toLowerCase();
        return Boolean(normalizedLabel && normalizedAnswer.includes(normalizedLabel))
            || Boolean(normalizedOption && normalizedAnswer && normalizedOption.includes(normalizedAnswer));
    },

    enhanceQuizPaperView() {
        const content = document.querySelector('.note-view-content .markdown-content');
        if (!content || content.classList.contains('quiz-paper')) return;

        content.classList.add('quiz-paper');
        this.groupQuizPaperSections(content);

        content.querySelectorAll('details summary').forEach(summary => {
            const label = summary.textContent.trim().replace(/^\[|\]$/g, '');
            summary.innerHTML = `<span>${this.escapeHtml(label || '정답 및 해설')}</span>`;
        });
    },

    parseDataCharts(content = '') {
        const source = String(content || '').trim();
        if (!source) return [];

        const candidates = [
            source,
            source.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
        ];

        const jsonMatch = source.match(/(\[[\s\S]*\])|(\{[\s\S]*\})/);
        if (jsonMatch) {
            candidates.push(jsonMatch[0]);
        }

        for (const candidate of candidates) {
            try {
                const parsed = JSON.parse(candidate);
                const rawCharts = Array.isArray(parsed)
                    ? parsed
                    : (Array.isArray(parsed?.charts) ? parsed.charts : [parsed]);

                return rawCharts
                    .filter(item => item && typeof item === 'object')
                    .map(item => ({
                        title: item.title || item.option?.title?.text || '',
                        option: item.option || item
                    }))
                    .filter(item => item.option && typeof item.option === 'object');
            } catch (e) {
                // Try the next candidate.
            }
        }

        return this.extractLooseDataCharts(source);
    },

    extractLooseDataCharts(source = '') {
        const text = String(source || '');
        const titleMatches = [...text.matchAll(/"title"\s*:\s*"([^"]{2,120})"/g)]
            .map(match => match[1])
            .filter(title => !['saveAsImage'].includes(title));
        const numericDataMatches = [...text.matchAll(/"data"\s*:\s*\[([^\[\]]*?\d[^\[\]]*?)\]/g)]
            .map(match => match[1])
            .map(raw => raw.split(',').map(item => Number(String(item).replace(/["\s]/g, ''))).filter(Number.isFinite))
            .filter(values => values.length >= 2);
        const labelDataMatches = [...text.matchAll(/"data"\s*:\s*\[((?:"[^"]+"\s*,?\s*){2,})\]/g)]
            .map(match => match[1].match(/"([^"]+)"/g)?.map(item => item.replace(/"/g, '')) || [])
            .filter(labels => labels.length >= 2);

        if (!numericDataMatches.length) return [];

        return numericDataMatches.slice(0, 6).map((values, index) => {
            const labels = labelDataMatches.find(items => items.length >= values.length)?.slice(0, values.length)
                || values.map((_, itemIndex) => `항목 ${itemIndex + 1}`);
            const title = titleMatches[index] || `차트 ${index + 1}`;
            return {
                title,
                option: {
                    title: { text: title },
                    xAxis: { type: 'category', data: labels },
                    yAxis: { type: 'value' },
                    series: [{
                        name: title,
                        type: index === 0 ? 'bar' : 'line',
                        data: values
                    }]
                }
            };
        });
    },

    renderDataChartNote(note) {
        const renderShell = document.getElementById('noteRenderShell');
        const markdownContent = renderShell?.querySelector('.markdown-content');

        if (!renderShell || !markdownContent) return;

        let charts = this.parseDataCharts(note.content);
        if (!charts.length) {
            charts = this.parseDataCharts(markdownContent.textContent);
        }
        if (!charts.length) {
            renderShell.classList.add('data-chart-render-shell');
            markdownContent.style.display = 'none';
            const emptyBoard = document.createElement('section');
            emptyBoard.className = 'data-chart-board';
            emptyBoard.innerHTML = `
                <header class="data-chart-board-header">
                    <div>
                        <span class="data-chart-kicker">Data Visualization</span>
                        <h2>${this.escapeHtml(note.title || '데이터 차트')}</h2>
                    </div>
                </header>
                <div class="fallback-chart-empty">
                    <strong>차트로 표시할 수 있는 수치 배열을 찾지 못했습니다</strong>
                    <p>데이터 표 생성 기능을 사용하면 표 형태로 확인할 수 있습니다.</p>
                </div>
            `;
            renderShell.insertBefore(emptyBoard, markdownContent);
            return;
        }

        renderShell.classList.add('data-chart-render-shell');

        const chartContainer = document.createElement('section');
        chartContainer.className = 'data-chart-board';
        chartContainer.innerHTML = `
            <header class="data-chart-board-header">
                <div>
                    <span class="data-chart-kicker">Data Visualization</span>
                    <h2>${this.escapeHtml(note.title || '데이터 차트')}</h2>
                </div>
                <span class="data-chart-count">${charts.length}개 차트</span>
            </header>
            <div class="data-chart-grid"></div>
        `;

        const grid = chartContainer.querySelector('.data-chart-grid');
        const instances = [];

        charts.forEach((chart, index) => {
            const chartTitle = chart.title || `차트 ${index + 1}`;
            const option = this.normalizeDataChartOption(chart.option, chartTitle);
            const chartWrapper = document.createElement('article');
            chartWrapper.className = 'data-chart-card';
            chartWrapper.innerHTML = `
                <div class="data-chart-card-head">
                    <span class="data-chart-number">${String(index + 1).padStart(2, '0')}</span>
                    <h3>${this.escapeHtml(chartTitle)}</h3>
                </div>
                <div class="chart-div" id="chart-${this.escapeHtml(note.id)}-${index}"></div>
            `;
            grid.appendChild(chartWrapper);

            const chartDiv = chartWrapper.querySelector('.chart-div');
            if (window.echarts) {
                try {
                    const echartsInstance = echarts.init(chartDiv, null, {
                        renderer: 'canvas',
                        useDirtyRect: true
                    });
                    echartsInstance.setOption(option, true);
                    instances.push(echartsInstance);
                } catch (error) {
                    console.warn('ECharts 렌더링 실패, 내장 차트로 대체합니다:', error);
                    chartDiv.replaceChildren(this.buildFallbackDataChart(option, chartTitle));
                }
            } else {
                chartDiv.replaceChildren(this.buildFallbackDataChart(option, chartTitle));
            }
        });

        markdownContent.style.display = 'none';
        renderShell.insertBefore(chartContainer, markdownContent);

        requestAnimationFrame(() => {
            instances.forEach(instance => instance.resize());
        });

        setTimeout(() => {
            instances.forEach(instance => instance.resize());
        }, 300);

        const resizeCharts = () => instances.forEach(instance => instance.resize());
        if (instances.length) {
            window.addEventListener('resize', resizeCharts, { passive: true });
        }
    },

    buildFallbackDataChart(option = {}, title = '') {
        const wrap = document.createElement('div');
        wrap.className = 'fallback-chart';

        const seriesList = Array.isArray(option.series) ? option.series : [];
        const firstSeries = seriesList[0] || {};
        const type = firstSeries.type || 'bar';
        const labels = this.getFallbackChartLabels(option, firstSeries);
        const values = this.getFallbackChartValues(firstSeries);

        if (!values.length) {
            wrap.innerHTML = `
                <div class="fallback-chart-empty">
                    <strong>${this.escapeHtml(title || option.title?.text || '차트')}</strong>
                    <p>표시할 수 있는 수치 데이터가 없습니다.</p>
                </div>
            `;
            return wrap;
        }

        if (type === 'line') {
            wrap.appendChild(this.buildFallbackLineChart(labels, values));
            return wrap;
        }

        wrap.appendChild(this.buildFallbackBarChart(labels, values, type === 'pie'));
        return wrap;
    },

    getFallbackChartLabels(option = {}, series = {}) {
        const xAxis = Array.isArray(option.xAxis) ? option.xAxis[0] : option.xAxis;
        const yAxis = Array.isArray(option.yAxis) ? option.yAxis[0] : option.yAxis;
        const axisData = Array.isArray(xAxis?.data) ? xAxis.data : (Array.isArray(yAxis?.data) ? yAxis.data : []);
        const seriesData = Array.isArray(series.data) ? series.data : [];

        if (axisData.length) {
            return axisData.map(item => String(item));
        }

        return seriesData.map((item, index) => {
            if (item && typeof item === 'object' && item.name !== undefined) return String(item.name);
            return `항목 ${index + 1}`;
        });
    },

    getFallbackChartValues(series = {}) {
        const data = Array.isArray(series.data) ? series.data : [];
        return data
            .map(item => {
                if (typeof item === 'number') return item;
                if (Array.isArray(item)) return Number(item[item.length - 1]);
                if (item && typeof item === 'object') return Number(item.value);
                return Number(item);
            })
            .filter(value => Number.isFinite(value));
    },

    buildFallbackBarChart(labels = [], values = [], compact = false) {
        const max = Math.max(...values.map(value => Math.abs(value)), 1);
        const list = document.createElement('div');
        list.className = `fallback-bar-chart ${compact ? 'fallback-bar-chart--compact' : ''}`;

        values.forEach((value, index) => {
            const row = document.createElement('div');
            row.className = 'fallback-bar-row';
            row.innerHTML = `
                <span class="fallback-bar-label">${this.escapeHtml(labels[index] || `항목 ${index + 1}`)}</span>
                <span class="fallback-bar-track"><span style="width:${Math.max(2, Math.abs(value) / max * 100).toFixed(2)}%"></span></span>
                <strong>${this.escapeHtml(this.formatFallbackChartNumber(value))}</strong>
            `;
            list.appendChild(row);
        });

        return list;
    },

    buildFallbackLineChart(labels = [], values = []) {
        const width = 720;
        const height = 280;
        const padding = 34;
        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const points = values.map((value, index) => {
            const x = padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
            const y = height - padding - ((value - min) / range) * (height - padding * 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(' ');

        const chart = document.createElement('div');
        chart.className = 'fallback-line-chart';
        chart.innerHTML = `
            <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="선형 차트">
                <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" />
                <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" />
                <polyline points="${points}" />
                ${values.map((value, index) => {
                    const [x, y] = points.split(' ')[index].split(',');
                    return `<circle cx="${x}" cy="${y}" r="4"><title>${this.escapeHtml(labels[index] || `항목 ${index + 1}`)}: ${this.escapeHtml(this.formatFallbackChartNumber(value))}</title></circle>`;
                }).join('')}
            </svg>
            <div class="fallback-line-meta">
                <span>${this.escapeHtml(labels[0] || '')}</span>
                <strong>${this.escapeHtml(this.formatFallbackChartNumber(max))}</strong>
                <span>${this.escapeHtml(labels[labels.length - 1] || '')}</span>
            </div>
        `;
        return chart;
    },

    formatFallbackChartNumber(value) {
        return Number(value).toLocaleString('ko-KR', {
            maximumFractionDigits: 2
        });
    },

    normalizeDataChartOption(option = {}, fallbackTitle = '') {
        const normalized = {
            backgroundColor: '#ffffff',
            ...option,
            grid: {
                top: 76,
                right: 32,
                bottom: 64,
                left: 64,
                containLabel: true,
                ...(option.grid || {})
            },
            tooltip: {
                trigger: 'axis',
                confine: true,
                ...(option.tooltip || {})
            }
        };

        normalized.title = {
            left: 'center',
            top: 16,
            textStyle: {
                color: '#111827',
                fontSize: 16,
                fontWeight: 700
            },
            ...(typeof option.title === 'object' ? option.title : {}),
            text: option.title?.text || fallbackTitle
        };

        if (normalized.legend) {
            normalized.legend = {
                top: 44,
                itemGap: 12,
                textStyle: { color: '#475569' },
                ...normalized.legend
            };
        }

        const color = ['#1f5eff', '#0f766e', '#d97706', '#be123c', '#6d28d9', '#334155'];
        normalized.color = Array.isArray(option.color) && option.color.length ? option.color : color;

        return normalized;
    },

    groupQuizPaperSections(content) {
        const sectionHeadings = Array.from(content.children).filter(node => {
            return /^H[12]$/.test(node.tagName) && /^\s*\d+\./.test(node.textContent || '');
        });

        if (!sectionHeadings.length) {
            this.groupQuizQuestionCards(content);
            return;
        }

        sectionHeadings.forEach(heading => {
            if (heading.closest('.quiz-paper-section')) return;

            const section = document.createElement('section');
            section.className = 'quiz-paper-section';
            content.insertBefore(section, heading);

            let node = heading;
            while (node) {
                const next = node.nextElementSibling;
                section.appendChild(node);
                if (next && /^H[12]$/.test(next.tagName) && /^\s*\d+\./.test(next.textContent || '')) break;
                node = next;
            }

            this.groupQuizQuestionCards(section);
        });
    },

    groupQuizQuestionCards(root) {
        const isQuestionNode = (node) => {
            const text = (node.textContent || '').trim();
            return node.tagName === 'P' && /^(문항|문제)\s*\d+[\.\s]/.test(text);
        };

        Array.from(root.children).forEach(node => {
            if (!isQuestionNode(node) || node.closest('.quiz-question-card')) return;

            const card = document.createElement('article');
            card.className = 'quiz-question-card';
            root.insertBefore(card, node);

            let current = node;
            while (current) {
                const next = current.nextElementSibling;
                card.appendChild(current);
                if (next && (isQuestionNode(next) || /^H[12]$/.test(next.tagName))) break;
                current = next;
            }
        });
    },

    startEditingCurrentNote() {
        if (!this.currentNote) return;
        if (this.canEditPptSlides(this.currentNote)) {
            this.openPptSlideEditor(this.currentNote);
            return;
        }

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
