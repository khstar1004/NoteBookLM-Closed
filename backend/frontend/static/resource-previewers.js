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
        this.container.style.display = '';
    }

    hideLoading() {
        this.loadingEl?.classList.add('hidden');
    }

    showError(message) {
        this.loadingEl?.classList.add('hidden');
        this.contentEl?.classList.add('hidden');
        this.errorEl?.classList.remove('hidden');
        this.container.style.display = '';
        const errorMsgEl = this.errorEl?.querySelector('.error-message');
        if (errorMsgEl) {
            errorMsgEl.textContent = message;
        } else if (this.errorEl) {
            this.errorEl.textContent = message;
        }
    }

    showContent() {
        this.loadingEl?.classList.add('hidden');
        this.errorEl?.classList.add('hidden');
        this.contentEl?.classList.remove('hidden');
        this.container.style.display = '';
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

class TextPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.searchQuery = '';
        this.matches = [];
        this.currentMatchIndex = -1;
        this.rawText = '';
    }

    load() {
        const template = document.getElementById('textPreviewTemplate');
        if (!template) return;

        const clone = template.content.cloneNode(true);
        this.container.appendChild(clone);
        this.setupElements();
        this.bindEvents();
        this.loadContent();
    }

    setupElements() {
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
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
                this.rawText = text;
                this.contentEl.innerHTML = renderMarkdownSafe(text);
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
        this.contentEl.innerHTML = renderMarkdownSafe(this.rawText);

        if (!query) {
            this.matches = [];
            this.currentMatchIndex = -1;
            this.updateSearchUI();
            return;
        }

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
        const text = this.rawText;
        let html = '';
        let lastIndex = 0;

        this.matches.forEach((match, index) => {
            html += this.escapeHtml(text.substring(lastIndex, match.start));
            const isActive = index === this.currentMatchIndex;
            html += `<span class="search-highlight ${isActive ? 'active' : ''}">${this.escapeHtml(match.text)}</span>`;
            lastIndex = match.end;
        });

        html += this.escapeHtml(text.substring(lastIndex));
        this.contentEl.innerHTML = renderMarkdownSafe(html);
    }

    scrollToMatch(index) {
        if (index < 0 || index >= this.matches.length) return;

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
        return escapeHtmlValue(text);
    }
}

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
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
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

        this.viewport.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? -0.1 : 0.1;
            this.zoom(delta);
        });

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
            const fileUrl = source.file_url || (source.file_name ? `/api/files/${source.file_name}` : null);

            if (fileUrl) {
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
        if (this.mouseMoveHandler) {
            document.removeEventListener('mousemove', this.mouseMoveHandler);
        }
        if (this.mouseUpHandler) {
            document.removeEventListener('mouseup', this.mouseUpHandler);
        }
    }
}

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
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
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
            const fileUrl = source.file_url || (source.file_name ? `/api/files/${source.file_name}` : null);

            if (fileUrl) {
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

            if (source.content) {
                if (this.transcriptText) {
                    this.transcriptText.textContent = source.content;
                }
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
        if (this.keydownHandler) {
            this.container.removeEventListener('keydown', this.keydownHandler);
        }
    }
}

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
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
        this.contentEl = this.container.querySelector('.pdf-viewport');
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
            const fileUrl = source.file_url || (source.file_name ? `/api/files/${source.file_name}` : null);

            if (!fileUrl) {
                this.showError('이 자료에는 표시할 PDF가 없습니다');
                return;
            }

            const headers = {};
            if (this.app.token && !this.app.currentPublicToken) {
                headers['Authorization'] = `Bearer ${this.app.token}`;
            }

            const response = await fetch(fileUrl, { headers });
            if (!response.ok) {
                throw new Error(`PDF를 불러오지 못했습니다: ${response.status} ${response.statusText}`);
            }

            const pdfData = await response.arrayBuffer();
            if (typeof pdfjsLib === 'undefined') {
                throw new Error('PDF.js 라이브러리가 로드되지 않았습니다');
            }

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
        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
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
                this.iframe.src = this.url;

                setTimeout(() => {
                    this.showContent();
                }, 500);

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
