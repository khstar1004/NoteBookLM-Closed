class RhwpDocumentPreviewer extends BasePreviewer {
    constructor(app, tabData, container) {
        super(app, tabData, container);
        this.iframe = null;
        this.fileName = tabData.sourceName || 'document.hwp';
        this.messageHandler = null;
    }

    load() {
        this.container.innerHTML = `
            <div class="rhwp-studio-frame-shell">
                <iframe class="rhwp-studio-frame" title="한글 문서 편집기" src="/hwp/editor" allow="clipboard-read; clipboard-write; file-system-access"></iframe>
            </div>
        `;

        const previewContent = this.container.parentElement;
        this.loadingEl = previewContent?.querySelector('.resource-loading');
        this.errorEl = previewContent?.querySelector('.resource-error');
        this.contentEl = this.container.querySelector('.rhwp-studio-frame-shell');
        this.iframe = this.container.querySelector('.rhwp-studio-frame');
        this.iframe.addEventListener('load', () => this.loadSourceIntoStudio(), { once: true });
        this.bindSaveBridge();
        this.showContent();
    }

    bindSaveBridge() {
        this.messageHandler = async (event) => {
            const msg = event.data;
            if (!msg || msg.type !== 'rhwp-document-saved' || !this.app.currentNotebook?.id) return;
            try {
                const bytes = new Uint8Array(msg.data || []);
                const blob = new Blob([bytes], { type: msg.mimeType || 'application/x-hwp' });
                const formData = new FormData();
                formData.append('notebook_id', this.app.currentNotebook.id);
                formData.append('file', blob, msg.fileName || `document.${msg.format || 'hwp'}`);
                const response = await fetch('/api/upload', {
                    method: 'POST',
                    headers: this.app.token ? { Authorization: `Bearer ${this.app.token}` } : {},
                    body: formData
                });
                if (!response.ok) {
                    const err = await response.json().catch(() => ({}));
                    throw new Error(err.error || `HTTP ${response.status}`);
                }
                await this.app.loadSources?.();
            } catch (error) {
                console.error('HWP notebook save bridge error:', error);
                this.app.showError?.(`한글 문서 노트북 저장 실패: ${error.message || error}`);
            }
        };
        window.addEventListener('message', this.messageHandler);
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
        if (this.messageHandler) {
            window.removeEventListener('message', this.messageHandler);
            this.messageHandler = null;
        }
        this.iframe = null;
    }
}
