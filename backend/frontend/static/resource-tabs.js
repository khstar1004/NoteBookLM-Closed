class ResourceTabManager {
    constructor(app) {
        this.app = app;
        this.openTabs = new Map();
        this.activeTabId = null;
        this.nextTabId = 1;
        this.previewers = new Map();
    }

    openTab(source) {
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

        this.createTabButton(tabData);
        this.createTabContent(tabData);
        this.switchTab(tabId);
    }

    closeTab(tabId) {
        const tab = this.openTabs.get(tabId);
        if (!tab) return;

        const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabId}"]`);
        if (tabBtn) tabBtn.remove();

        const tabContent = document.querySelector(`.resource-preview-container[data-tab-id="${tabId}"]`);
        if (tabContent) tabContent.remove();

        const previewer = this.previewers.get(tabId);
        if (previewer && previewer.destroy) {
            previewer.destroy();
        }
        this.previewers.delete(tabId);

        this.openTabs.delete(tabId);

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

        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });

        const chatWrapper = document.querySelector('.chat-messages-wrapper');
        const noteViewContainer = document.querySelector('.note-view-container');
        const notesDetailsView = document.querySelector('.notes-details-view');

        document.querySelectorAll('.resource-preview-container').forEach(el => {
            el.style.display = 'none';
        });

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

        tabBtn.addEventListener('click', () => {
            this.switchTab(tabData.tabId);
        });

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

        container.querySelector('.resource-title').textContent = tabData.sourceName;
        container.querySelector('[data-action="close"]').addEventListener('click', () => {
            this.closeTab(tabData.tabId);
        });

        const body = container.querySelector('.resource-body');
        const previewer = this.createPreviewer(tabData, body);
        this.previewers.set(tabData.tabId, previewer);

        chatWrapper.insertAdjacentElement('afterend', container);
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
            case 'hwp':
                return new RhwpDocumentPreviewer(this.app, tabData, body);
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
            const hwpExtensions = ['hwp', 'hwpx'];

            if (hwpExtensions.includes(ext)) return 'hwp';
            if (pdfExtensions.includes(ext)) return 'pdf';
            if (imageExtensions.includes(ext)) return 'image';
            if (audioExtensions.includes(ext)) return 'audio';
        }

        return 'text';
    }

    truncateText(text, maxLength) {
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength - 3) + '...';
    }
}
