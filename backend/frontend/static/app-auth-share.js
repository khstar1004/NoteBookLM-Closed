// Authentication and notebook sharing methods.
Object.assign(OpenNotebook.prototype, {
    async initAuth() {
        try {
            const user = await this.api('/auth/me');
            this.currentUser = user;

            if (this.token) {
                clearLegacyTokenStorage();
                clearLegacyTokenCookie();
                this.token = null;
            }
        } catch (error) {
            if (error.status === 401) {
                this.clearClientAuthState();
            } else {
                console.warn('Auth check failed:', error);
            }
        }

        this.updateAuthUI();
    },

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
    },

    getLoginProviderName(provider) {
        const providerNames = {
            local: 'ID/PW',
            test: '테스트 계정',
            github: 'GitHub',
            google: 'Google'
        };
        return providerNames[provider] || provider;
    },

    setLoginModalError(message = '') {
        const errorEl = document.getElementById('loginError');
        if (!errorEl) return;

        errorEl.textContent = message;
        errorEl.classList.toggle('hidden', !message);
    },

    async applyLoginState(data, statusMessage) {
        this.token = data.token || null;
        this.currentUser = data.user;
        clearLegacyTokenStorage();
        clearLegacyTokenCookie();

        await this.initAuth();

        if (!this.currentPublicToken) {
            await this.loadNotebooks();
        }

        this.closeLoginModal();

        if (statusMessage) {
            this.setStatus(statusMessage);
        }
    },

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
            const accountLabel = this.currentUser.provider === 'local' ? 'ID' : '계정';
            const accountValue = this.currentUser.email || this.currentUser.name || '-';
            const tooltipText = `로그인 방식: ${providerName}\n${accountLabel}: ${accountValue}`;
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
    },

    handleLogin() {
        // Show login modal
        this.showLoginModal();
    },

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
    },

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
    },

    clearClientAuthState() {
        this.token = null;
        this.currentUser = null;
        clearLegacyTokenStorage();
        clearLegacyTokenCookie();
    },

    async handleLogout() {
        try {
            await fetch('/auth/logout', {
                method: 'POST',
                credentials: 'same-origin'
            });
        } catch (error) {
            console.warn('로그아웃 요청 실패:', error);
        }

        this.clearClientAuthState();

        // Clear cache
        this.cache.delete('notebooks');

        this.updateAuthUI();

        // Clear data
        this.notebooks = [];
        this.renderNotebooks();
        this.switchView('landing');
    },

    // 노트북 메서드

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
    },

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
    },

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
    },

    // 공유 다이얼로그 닫기

    closeShareModal() {
        const modal = document.getElementById('shareModal');
        const overlay = document.getElementById('modalOverlay');
        modal.classList.remove('active');
        overlay.classList.remove('active');
        this.currentShareNotebook = null;
    },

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
    },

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
});
