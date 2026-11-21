import {
    resolveDockActiveTab,
    transitionDockSheet,
    buildDockUrls
} from './mobile-dock-core.js';

/**
 * Mounts the ZDC Mobile Bottom Dock (Home, Roadmap, Elevated '+' Quick Actions, About, Menu)
 * plus animated slide-up Bottom Sheets for Quick Actions and Navigation Menu on mobile/tablet viewports.
 */
export function initMobileDock() {
    if (typeof document === 'undefined' || document.getElementById('zdc-mobile-dock')) {
        return;
    }

    const urls = buildDockUrls(window.location.pathname);
    const isHomePage = !window.location.pathname.toLowerCase().includes('/pages/');
    let openSheet = 'none';

    const wrapper = document.createElement('div');
    wrapper.id = 'zdc-mobile-dock-root';
    wrapper.className = 'lg:hidden';

    wrapper.innerHTML = `
        <!-- Backdrop Scrim for Slide-Up Sheets -->
        <div
            id="zdc-dock-backdrop"
            class="zdc-dock-backdrop"
            aria-hidden="true"
        ></div>

        <!-- Quick Actions Bottom Sheet (Triggered by Center '+' Squircle Button) -->
        <section
            id="zdc-dock-sheet-quick"
            role="dialog"
            aria-modal="true"
            aria-label="Quick Actions"
            aria-hidden="true"
            class="zdc-bottom-sheet"
        >
            <div class="zdc-sheet-handle" aria-hidden="true"></div>
            <div class="px-5 pt-1 pb-4 flex items-center justify-between border-b border-b-border">
                <div>
                    <h2 class="text-base font-bold font-display text-white tracking-tight">Quick Explore</h2>
                    <p class="text-xs text-b-muted mt-0.5">Jump straight into ZDC tracks &amp; tools</p>
                </div>
                <button
                    type="button"
                    data-dock-close
                    aria-label="Close quick actions"
                    class="w-9 h-9 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center transition-colors"
                >
                    <i class="fas fa-times text-xs" aria-hidden="true"></i>
                </button>
            </div>

            <div class="p-4 space-y-2.5">
                ${isHomePage ? `
                <button
                    type="button"
                    id="zdc-dock-omni-trigger"
                    class="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-b-surface-card hover:bg-b-border border border-b-border text-left transition-colors"
                >
                    <span class="w-10 h-10 rounded-xl bg-b-primary text-b-bg flex items-center justify-center shrink-0">
                        <i class="fas fa-search text-sm" aria-hidden="true"></i>
                    </span>
                    <span class="min-w-0 flex-1">
                        <span class="block text-sm font-semibold text-white">Search ZDC</span>
                        <span class="block text-xs text-b-muted truncate">Roadmaps, courses, EDA tools &amp; library</span>
                    </span>
                    <i class="fas fa-arrow-right text-xs text-b-muted" aria-hidden="true"></i>
                </button>
                ` : ''}

                <div class="grid grid-cols-2 gap-2.5">
                    <a href="${urls.courses}" data-dock-link class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors">
                        <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                            <i class="fas fa-graduation-cap text-xs" aria-hidden="true"></i>
                        </span>
                        <span class="text-xs font-semibold text-white truncate">Courses</span>
                    </a>
                    <a href="${urls.tools}" data-dock-link class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors">
                        <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                            <i class="fas fa-tools text-xs" aria-hidden="true"></i>
                        </span>
                        <span class="text-xs font-semibold text-white truncate">EDA Tools</span>
                    </a>
                    <a href="${urls.library}" data-dock-link class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors">
                        <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                            <i class="fas fa-book-open text-xs" aria-hidden="true"></i>
                        </span>
                        <span class="text-xs font-semibold text-white truncate">Library</span>
                    </a>
                    <a href="${urls.experts}" data-dock-link class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors">
                        <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                            <i class="fas fa-user-tie text-xs" aria-hidden="true"></i>
                        </span>
                        <span class="text-xs font-semibold text-white truncate">Experts</span>
                    </a>
                </div>

                <div class="pt-1 flex items-center gap-2.5">
                    <a href="${urls.signup}" class="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold flex items-center justify-center gap-2 transition-colors">
                        <span>Get Started</span>
                        <i class="fas fa-arrow-right text-[11px]" aria-hidden="true"></i>
                    </a>
                    <a href="https://github.com/ZDC-org" target="_blank" rel="noopener noreferrer" class="min-h-[44px] px-4 py-2.5 rounded-xl bg-b-surface-card border border-b-border text-b-text text-xs font-semibold flex items-center justify-center gap-2 transition-colors">
                        <i class="fab fa-github text-sm" aria-hidden="true"></i>
                        <span>ZDC-org</span>
                    </a>
                </div>
            </div>
        </section>

        <!-- Full Menu Bottom Sheet (Triggered by 'Menu' Tab) -->
        <section
            id="zdc-dock-sheet-menu"
            role="dialog"
            aria-modal="true"
            aria-label="ZDC Navigation Menu"
            aria-hidden="true"
            class="zdc-bottom-sheet"
        >
            <div class="zdc-sheet-handle" aria-hidden="true"></div>
            <div class="px-5 pt-1 pb-4 flex items-center justify-between border-b border-b-border">
                <div>
                    <h2 class="text-base font-bold font-display text-white tracking-tight">ZDC Navigation</h2>
                    <p class="text-xs text-b-muted mt-0.5">Zagazig Digital Community · Non-profit · Electronics</p>
                </div>
                <button
                    type="button"
                    data-dock-close
                    aria-label="Close navigation menu"
                    class="w-9 h-9 rounded-xl bg-b-surface-card border border-b-border text-b-muted hover:text-white flex items-center justify-center transition-colors"
                >
                    <i class="fas fa-times text-xs" aria-hidden="true"></i>
                </button>
            </div>

            <div class="p-4 space-y-1.5 max-h-[60vh] overflow-y-auto">
                <a href="${urls.home}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-th-large" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">Home</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.roadmap}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-diagram-project" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">Learning Roadmap</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.courses}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-graduation-cap" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">Courses</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.tools}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-tools" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">EDA Tools</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.library}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-book-open" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">Scientific Library</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.experts}" data-dock-link class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-user-tie" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">Experts &amp; Mentors</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>
                <a href="${urls.about}" class="zdc-sheet-row">
                    <span class="zdc-sheet-row-icon"><i class="fas fa-compass" aria-hidden="true"></i></span>
                    <span class="flex-1 text-sm font-semibold text-white">About ZDC</span>
                    <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
                </a>

                <div class="pt-3 mt-2 border-t border-b-border grid grid-cols-2 gap-2.5">
                    <a href="${urls.login}" class="min-h-[44px] px-4 py-2.5 rounded-xl bg-b-surface-card border border-b-border text-b-text text-xs font-semibold flex items-center justify-center gap-2">
                        <i class="fas fa-sign-in-alt text-[11px]" aria-hidden="true"></i>
                        <span>Sign In</span>
                    </a>
                    <a href="${urls.signup}" class="min-h-[44px] px-4 py-2.5 rounded-xl bg-b-primary text-b-bg text-xs font-bold flex items-center justify-center gap-2">
                        <i class="fas fa-user-plus text-[11px]" aria-hidden="true"></i>
                        <span>Create Account</span>
                    </a>
                </div>

                <div class="pt-2 flex items-center justify-center gap-5 text-xs text-b-muted">
                    <a href="https://github.com/ZDC-org" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 hover:text-white transition-colors">
                        <i class="fab fa-github" aria-hidden="true"></i>
                        <span>GitHub</span>
                    </a>
                    <a href="https://www.linkedin.com/company/zdc-zagazig-digital-community/" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 hover:text-white transition-colors">
                        <i class="fab fa-linkedin-in" aria-hidden="true"></i>
                        <span>LinkedIn</span>
                    </a>
                    <a href="mailto:zagazigdigitalcommunity@gmail.com" class="inline-flex items-center gap-1.5 hover:text-white transition-colors">
                        <i class="fas fa-envelope" aria-hidden="true"></i>
                        <span>Email</span>
                    </a>
                </div>
            </div>
        </section>

        <!-- Fixed 5-Slot Architectural Bottom Dock -->
        <nav id="zdc-mobile-dock" aria-label="Mobile quick navigation" class="zdc-mobile-dock">
            <a href="${urls.home}" data-dock-tab="home" data-dock-link class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas fa-th-large"></i>
                </span>
                <span class="zdc-dock-label">Home</span>
            </a>

            <a href="${urls.roadmap}" data-dock-tab="roadmap" data-dock-link class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas fa-diagram-project"></i>
                </span>
                <span class="zdc-dock-label">Roadmap</span>
            </a>

            <!-- Signature Elevated Center Squircle ZDC Logo Action Button -->
            <div class="zdc-dock-fab-slot">
                <button
                    type="button"
                    id="zdc-dock-fab"
                    aria-label="Open ZDC quick explore"
                    aria-expanded="false"
                    aria-controls="zdc-dock-sheet-quick"
                    class="zdc-dock-fab"
                >
                    <img
                        src="${urls.logo}"
                        alt=""
                        aria-hidden="true"
                        class="zdc-dock-fab-logo"
                    />
                    <i class="fas fa-times zdc-dock-fab-close" aria-hidden="true"></i>
                </button>
            </div>

            <a href="${urls.about}" data-dock-tab="about" class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas fa-compass"></i>
                </span>
                <span class="zdc-dock-label">About</span>
            </a>

            <button
                type="button"
                id="zdc-dock-menu-btn"
                data-dock-tab="menu"
                aria-label="Open navigation menu"
                aria-expanded="false"
                aria-controls="zdc-dock-sheet-menu"
                class="zdc-dock-item"
            >
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas fa-bars"></i>
                </span>
                <span class="zdc-dock-label">Menu</span>
            </button>
        </nav>
    `;

    document.body.appendChild(wrapper);
    document.body.classList.add('has-zdc-mobile-dock');

    const backdrop = document.getElementById('zdc-dock-backdrop');
    const quickSheet = document.getElementById('zdc-dock-sheet-quick');
    const menuSheet = document.getElementById('zdc-dock-sheet-menu');
    const fabBtn = document.getElementById('zdc-dock-fab');
    const menuBtn = document.getElementById('zdc-dock-menu-btn');
    const omniTrigger = document.getElementById('zdc-dock-omni-trigger');

    function syncActiveTab() {
        const activeKey = openSheet === 'menu'
            ? 'menu'
            : resolveDockActiveTab(window.location.pathname, window.location.hash);

        wrapper.querySelectorAll('[data-dock-tab]').forEach((el) => {
            const isActive = el.getAttribute('data-dock-tab') === activeKey;
            el.classList.toggle('is-active', isActive);
            if (el.tagName === 'A') {
                if (isActive) {
                    el.setAttribute('aria-current', 'page');
                } else {
                    el.removeAttribute('aria-current');
                }
            }
        });
    }

    function applySheetState(nextState) {
        openSheet = nextState;
        const anyOpen = openSheet !== 'none';

        backdrop?.classList.toggle('is-open', anyOpen);
        backdrop?.setAttribute('aria-hidden', String(!anyOpen));

        const quickOpen = openSheet === 'quick';
        quickSheet?.classList.toggle('is-open', quickOpen);
        quickSheet?.setAttribute('aria-hidden', String(!quickOpen));
        fabBtn?.classList.toggle('is-open', quickOpen);
        fabBtn?.setAttribute('aria-expanded', String(quickOpen));

        const menuOpen = openSheet === 'menu';
        menuSheet?.classList.toggle('is-open', menuOpen);
        menuSheet?.setAttribute('aria-hidden', String(!menuOpen));
        menuBtn?.setAttribute('aria-expanded', String(menuOpen));

        syncActiveTab();
    }

    fabBtn?.addEventListener('click', () => {
        applySheetState(transitionDockSheet(openSheet, 'quick'));
    });

    menuBtn?.addEventListener('click', () => {
        applySheetState(transitionDockSheet(openSheet, 'menu'));
    });

    backdrop?.addEventListener('click', () => {
        applySheetState(transitionDockSheet(openSheet, 'close'));
    });

    wrapper.querySelectorAll('[data-dock-close]').forEach((btn) => {
        btn.addEventListener('click', () => {
            applySheetState(transitionDockSheet(openSheet, 'close'));
        });
    });

    omniTrigger?.addEventListener('click', () => {
        applySheetState('none');
        if (typeof window.openOmniSearch === 'function') {
            window.openOmniSearch();
        }
    });

    // Wire in-page hash links cleanly so they trigger index.html's module router
    wrapper.querySelectorAll('[data-dock-link]').forEach((link) => {
        link.addEventListener('click', (e) => {
            const href = link.getAttribute('href') || '';
            applySheetState('none');
            if (href.startsWith('#')) {
                e.preventDefault();
                if (window.location.hash !== href) {
                    window.location.hash = href;
                } else {
                    window.dispatchEvent(new HashChangeEvent('hashchange'));
                }
                syncActiveTab();
            }
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && openSheet !== 'none') {
            applySheetState('none');
        }
    });

    window.addEventListener('hashchange', syncActiveTab);
    window.addEventListener('popstate', syncActiveTab);
    syncActiveTab();
}
