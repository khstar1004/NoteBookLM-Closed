class RhwpDocumentPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.iframe = null;
        this.fileName = tabData.sourceName || 'document.hwp';
    }

    load() {
        this.container.innerHTML = `
            <div class="rhwp-studio-frame-shell">
                <iframe class="rhwp-studio-frame" title="한글 문서 편집기" src="/static/rhwp-studio/index.html"></iframe>
            </div>
        `;

        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
        this.contentEl = this.container.querySelector('.rhwp-studio-frame-shell');
        this.iframe = this.container.querySelector('.rhwp-studio-frame');
        this.iframe.addEventListener('load', () => this.loadSourceIntoStudio(), { once: true });
        this.showContent();
    }

    async loadSourceIntoStudio() {
        try {
            const source = await this.fetchSource();
            const fileUrl = source.file_url || (source.file_name ? `/api/files/${source.file_name}` : null);
            if (!fileUrl) {
                throw new Error('한글 문서 파일 경로가 없습니다');
            }

            const headers = {};
            if (this.app.token && !this.app.currentPublicToken) {
                headers.Authorization = `Bearer ${this.app.token}`;
            }
            const response = await fetch(fileUrl, { headers });
            if (!response.ok) {
                throw new Error(`파일을 불러오지 못했습니다: ${response.status}`);
            }

            const bytes = Array.from(new Uint8Array(await response.arrayBuffer()));
            this.fileName = source.name || source.file_name || this.fileName;
            this.iframe.contentWindow?.postMessage({
                type: 'hwpctl-load',
                id: Date.now(),
                data: bytes,
                fileName: this.fileName
            }, '*');
        } catch (error) {
            console.error('HWP studio loading error:', error);
            this.showError('한글 문서를 편집기로 여는 중 오류가 발생했습니다: ' + error.message);
        }
    }

    destroy() {
        this.iframe = null;
    }
}
