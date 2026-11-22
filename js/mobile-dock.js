import {
    detectDockMode,
    resolveDashboardDockTab,
    resolveDockActiveTab,
    transitionDockSheet,
    buildDockUrls,
    evaluateSheetDrag
} from './mobile-dock-core.js';

function getCurrentDashboardTabId() {
    if (typeof document !== 'undefined') {
        const activePanel = document.querySelector('.tab-content.active');
        if (activePanel?.id) return activePanel.id;
    }
    const cleanHash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '').trim() : '';
    return cleanHash || 'overview';
}

function buildDashboardMarkup(mode, urls) {
    const isLeader = mode === 'leader';

    const quickItems = isLeader
        ? `
            <button type="button" data-dash-tab-btn="projects" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-folder-open text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Projects</span>
            </button>
            <button type="button" data-dash-tab-btn="roadmap" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-sitemap text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Roadmap</span>
            </button>
            <button type="button" data-dash-tab-btn="squad" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-users-cog text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Squad</span>
            </button>
            <button type="button" data-dash-tab-btn="announcements" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-bullhorn text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Notices</span>
            </button>
        `
        : `
            <button type="button" data-dash-tab-btn="projects" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-folder-open text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">My Projects</span>
            </button>
            <button type="button" data-dash-tab-btn="announcements" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-bullhorn text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Notifications</span>
            </button>
            <button type="button" data-dash-tab-btn="leaderboard" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-trophy text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Leaderboard</span>
            </button>
            <button type="button" data-dash-tab-btn="calendar" class="flex items-center gap-3 p-3.5 rounded-2xl bg-b-surface-card/80 hover:bg-b-surface-card border border-b-border transition-colors text-left">
                <span class="w-9 h-9 rounded-xl bg-b-bg border border-b-border text-b-primary flex items-center justify-center shrink-0">
                    <i class="fas fa-calendar-alt text-xs" aria-hidden="true"></i>
                </span>
                <span class="text-xs font-semibold text-white truncate">Calendar</span>
            </button>
        `;

    const menuRows = isLeader
        ? [
            { id: 'overview', icon: 'fa-chart-pie', label: 'Overview' },
            { id: 'roadmap', icon: 'fa-sitemap', label: 'Learning Roadmap' },
            { id: 'assignments', icon: 'fa-tasks', label: 'Task Assignments' },
            { id: 'projects', icon: 'fa-folder-open', label: 'Squad Projects' },
            { id: 'squad', icon: 'fa-users-cog', label: 'Squad Management' },
            { id: 'announcements', icon: 'fa-bullhorn', label: 'Announcements' },
            { id: 'grading', icon: 'fa-check-double', label: 'Grading' },
            { id: 'calendar', icon: 'fa-calendar-alt', label: 'Calendar' },
            { id: 'rank', icon: 'fa-medal', label: 'Rank Journey' },
            { id: 'team-rank', icon: 'fa-chess-rook', label: 'Squad Rank' },
            { id: 'leaderboard', icon: 'fa-trophy', label: 'Leaderboard' }
        ]
        : [
            { id: 'overview', icon: 'fa-chart-pie', label: 'Overview' },
            { id: 'roadmap', icon: 'fa-sitemap', label: 'Learning Roadmap' },
            { id: 'projects', icon: 'fa-folder-open', label: 'My Projects' },
            { id: 'squad', icon: 'fa-users-cog', label: 'My Squad' },
            { id: 'announcements', icon: 'fa-bullhorn', label: 'Notifications' },
            { id: 'calendar', icon: 'fa-calendar-alt', label: 'Calendar' },
            { id: 'rank', icon: 'fa-medal', label: 'Rank Journey' },
            { id: 'team-rank', icon: 'fa-chess-rook', label: 'Team Journey' },
            { id: 'leaderboard', icon: 'fa-trophy', label: 'Leaderboard' }
        ];

    const menuRowsHtml = menuRows
        .map(
            (row) => `
            <button type="button" data-dash-tab-btn="${row.id}" data-dash-menu-row="${row.id}" class="zdc-sheet-row w-full text-left">
                <span class="zdc-sheet-row-icon"><i class="fas ${row.icon}" aria-hidden="true"></i></span>
                <span class="flex-1 text-sm font-semibold text-white">${row.label}</span>
                <i class="fas fa-chevron-right text-[10px] text-b-dim" aria-hidden="true"></i>
            </button>`
        )
        .join('');

    const dockSlots = isLeader
        ? {
            slot1: { id: 'overview', icon: 'fa-chart-pie', label: 'Overview' },
            slot2: { id: 'assignments', icon: 'fa-tasks', label: 'Tasks' },
            slot4: { id: 'grading', icon: 'fa-check-double', label: 'Grading' }
        }
        : {
            slot1: { id: 'overview', icon: 'fa-chart-pie', label: 'Overview' },
            slot2: { id: 'roadmap', icon: 'fa-diagram-project', label: 'Roadmap' },
            slot4: { id: 'squad', icon: 'fa-users-cog', label: 'Squad' }
        };

    return `
        <!-- Backdrop Scrim for Slide-Up Sheets -->
        <div
            id="zdc-dock-backdrop"
            class="zdc-dock-backdrop"
            aria-hidden="true"
        ></div>

        <!-- Quick Actions Bottom Sheet (Triggered by Center ZDC Logo Button) -->
        <section
            id="zdc-dock-sheet-quick"
            role="dialog"
            aria-modal="true"
            aria-label="Quick Actions"
            aria-hidden="true"
            class="zdc-bottom-sheet"
        >
            <div data-sheet-drag-handle class="zdc-sheet-drag-zone">
                <div class="zdc-sheet-handle" aria-hidden="true"></div>
                <div class="px-5 pt-1 pb-4 flex items-center justify-between border-b border-b-border">
                    <div>
                        <h2 class="text-base font-bold font-display text-white tracking-tight">Quick Explore</h2>
                        <p class="text-xs text-b-muted mt-0.5">${isLeader ? 'Squad Leader workspace shortcuts' : 'Student workspace shortcuts'}</p>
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
            </div>

            <div class="p-4 space-y-2.5">
                <button
                    type="button"
                    id="zdc-dock-omni-trigger"
                    class="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-b-surface-card hover:bg-b-border border border-b-border text-left transition-colors"
                >
                    <span class="w-10 h-10 rounded-xl bg-b-primary text-b-bg flex items-center justify-center shrink-0">
                        <i class="fas fa-search text-sm" aria-hidden="true"></i>
                    </span>
                    <span class="min-w-0 flex-1">
                        <span class="block text-sm font-semibold text-white">Omni-Search</span>
                        <span class="block text-xs text-b-muted truncate">Find tasks, courses, tools &amp; members</span>
                    </span>
                    <i class="fas fa-arrow-right text-xs text-b-muted" aria-hidden="true"></i>
                </button>

                <div class="grid grid-cols-2 gap-2.5">
                    ${quickItems}
                </div>

                <div class="pt-1 flex items-center gap-2.5">
                    <a href="${urls.home}" class="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-b-primary hover:bg-white text-b-bg text-xs font-bold flex items-center justify-center gap-2 transition-colors">
                        <i class="fas fa-compass text-xs" aria-hidden="true"></i>
                        <span>ZDC Portal</span>
                    </a>
                    <button type="button" data-dash-action="settings" class="min-h-[44px] px-4 py-2.5 rounded-xl bg-b-surface-card border border-b-border text-b-text text-xs font-semibold flex items-center justify-center gap-2 transition-colors">
                        <i class="fas fa-cog text-xs" aria-hidden="true"></i>
                        <span>Settings</span>
                    </button>
                </div>
            </div>
        </section>

        <!-- Full Workspace Navigation Sheet (Triggered by 'Menu' Tab) -->
        <section
            id="zdc-dock-sheet-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace Navigation Menu"
            aria-hidden="true"
            class="zdc-bottom-sheet"
        >
            <div data-sheet-drag-handle class="zdc-sheet-drag-zone">
                <div class="zdc-sheet-handle" aria-hidden="true"></div>
                <div class="px-5 pt-1 pb-4 flex items-center justify-between border-b border-b-border">
                    <div>
                        <h2 class="text-base font-bold font-display text-white tracking-tight">${isLeader ? 'Leader Workspace' : 'Student Workspace'}</h2>
                        <p class="text-xs text-b-muted mt-0.5">Zagazig Digital Community · LMS</p>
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
            </div>

            <div data-sheet-scroll class="zdc-sheet-scroll p-4 space-y-1.5 max-h-[60vh] overflow-y-auto">
                ${menuRowsHtml}

                <div class="pt-3 mt-2 border-t border-b-border grid ${isLeader ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
                    ${isLeader ? `
                    <button type="button" data-dash-action="team-settings" class="min-h-[44px] px-3 py-2.5 rounded-xl bg-b-surface-card border border-b-border text-b-text text-xs font-semibold flex items-center justify-center gap-2">
                        <i class="fas fa-sliders-h text-[11px]" aria-hidden="true"></i>
                        <span>Team Settings</span>
                    </button>` : ''}
                    <button type="button" data-dash-action="settings" class="min-h-[44px] px-3 py-2.5 rounded-xl bg-b-surface-card border border-b-border text-b-text text-xs font-semibold flex items-center justify-center gap-2">
                        <i class="fas fa-cog text-[11px]" aria-hidden="true"></i>
                        <span>Account Settings</span>
                    </button>
                </div>

                <div class="pt-1.5 grid grid-cols-2 gap-2">
                    <a href="${urls.home}" class="min-h-[44px] px-3 py-2.5 rounded-xl bg-white/5 border border-b-border text-teal-400 text-xs font-bold flex items-center justify-center gap-2">
                        <i class="fas fa-compass text-[11px]" aria-hidden="true"></i>
                        <span>ZDC Portal</span>
                    </a>
                    <button type="button" data-dash-action="logout" class="min-h-[44px] px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-bold flex items-center justify-center gap-2">
                        <i class="fas fa-sign-out-alt text-[11px]" aria-hidden="true"></i>
                        <span>Sign Out</span>
                    </button>
                </div>
            </div>
        </section>

        <!-- Fixed 5-Slot Architectural Bottom Dock -->
        <nav id="zdc-mobile-dock" aria-label="Dashboard mobile navigation" class="zdc-mobile-dock">
            <button type="button" data-dock-tab="${dockSlots.slot1.id}" data-dash-tab-btn="${dockSlots.slot1.id}" class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas ${dockSlots.slot1.icon}"></i>
                </span>
                <span class="zdc-dock-label">${dockSlots.slot1.label}</span>
            </button>

            <button type="button" data-dock-tab="${dockSlots.slot2.id}" data-dash-tab-btn="${dockSlots.slot2.id}" class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas ${dockSlots.slot2.icon}"></i>
                </span>
                <span class="zdc-dock-label">${dockSlots.slot2.label}</span>
            </button>

            <!-- Signature Elevated Center Squircle Official ZDC Logo Button -->
            <div class="zdc-dock-fab-slot">
                <button
                    type="button"
                    id="zdc-dock-fab"
                    aria-label="Open quick workspace shortcuts"
                    aria-expanded="false"
                    aria-controls="zdc-dock-sheet-quick"
                    class="zdc-dock-fab"
                >
                    <img
                        src="${urls.logo}"
                        alt=""
                        aria-hidden="true"
                        class="zdc-dock-fab-logo"
                    >
                    <i class="fas fa-times zdc-dock-fab-close" aria-hidden="true"></i>
                </button>
            </div>

            <button type="button" data-dock-tab="${dockSlots.slot4.id}" data-dash-tab-btn="${dockSlots.slot4.id}" class="zdc-dock-item">
                <span class="zdc-dock-topline" aria-hidden="true"></span>
                <span class="zdc-dock-icon-wrap" aria-hidden="true">
                    <i class="fas ${dockSlots.slot4.icon}"></i>
                </span>
                <span class="zdc-dock-label">${dockSlots.slot4.label}</span>
            </button>

            <button
                type="button"
                id="zdc-dock-menu-btn"
                data-dock-tab="menu"
                aria-label="Open workspace menu"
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
}

function buildPublicSiteMarkup(urls, isHomePage) {
    return `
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
            <div data-sheet-drag-handle class="zdc-sheet-drag-zone">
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
            <div data-sheet-drag-handle class="zdc-sheet-drag-zone">
                <div class="zdc-sheet-handle" aria-hidden="true"></div>
                <div class="px-5 pt-1 pb-4 flex items-center justify-between border-b border-b-border">
                    <div>
                        <h2 class="text-base font-bold font-display text-white tracking-tight">ZDC Navigation</h2>
                        <p class="text-xs text-b-muted mt-0.5">Zagazig Digital Community · Non-profit</p>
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
            </div>

            <div data-sheet-scroll class="zdc-sheet-scroll p-4 space-y-1.5 max-h-[60vh] overflow-y-auto">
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

            <!-- Signature Elevated Center Squircle Official ZDC Logo Button -->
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
                    >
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
}

/**
 * Mounts the ZDC Mobile Bottom Dock & animated slide-up Bottom Sheets
 * on public site pages (lg:hidden) and Student / Leader Dashboards (md:hidden).
 */
export function initMobileDock(explicitMode) {
    if (typeof document === 'undefined' || document.getElementById('zdc-mobile-dock')) {
        return;
    }

    const mode = explicitMode || detectDockMode(window.location.pathname);
    const isDash = mode === 'student' || mode === 'leader';
    const urls = buildDockUrls(window.location.pathname);
    const isHomePage = mode === 'site' && !window.location.pathname.toLowerCase().includes('/pages/');
    let openSheet = 'none';

    const wrapper = document.createElement('div');
    wrapper.id = 'zdc-mobile-dock-root';
    wrapper.className = isDash ? 'md:hidden' : 'lg:hidden';

    wrapper.innerHTML = isDash
        ? buildDashboardMarkup(mode, urls)
        : buildPublicSiteMarkup(urls, isHomePage);

    document.body.appendChild(wrapper);
    document.body.classList.add(isDash ? 'has-zdc-dash-dock' : 'has-zdc-mobile-dock');

    const backdrop = document.getElementById('zdc-dock-backdrop');
    const quickSheet = document.getElementById('zdc-dock-sheet-quick');
    const menuSheet = document.getElementById('zdc-dock-sheet-menu');
    const fabBtn = document.getElementById('zdc-dock-fab');
    const menuBtn = document.getElementById('zdc-dock-menu-btn');
    const omniTrigger = document.getElementById('zdc-dock-omni-trigger');

    function syncActiveTab(overrideTabId) {
        if (isDash) {
            const currentTab = overrideTabId || getCurrentDashboardTabId();
            const activeSlot = openSheet === 'menu'
                ? 'menu'
                : resolveDashboardDockTab(mode, currentTab);

            wrapper.querySelectorAll('[data-dock-tab]').forEach((el) => {
                const isActive = el.getAttribute('data-dock-tab') === activeSlot;
                el.classList.toggle('is-active', isActive);
            });

            wrapper.querySelectorAll('[data-dash-menu-row]').forEach((el) => {
                const isCurrent = el.getAttribute('data-dash-menu-row') === currentTab;
                el.classList.toggle('is-current-tab', isCurrent);
            });
            return;
        }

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

    function resetSheetDragStyles(sheetEl) {
        if (!sheetEl) return;
        sheetEl.classList.remove('is-dragging');
        sheetEl.style.transform = '';
        if (backdrop) {
            backdrop.classList.remove('is-dragging');
            backdrop.style.opacity = '';
        }
    }

    function bindSheetDragToClose(sheetEl, sheetKey) {
        if (!sheetEl) return;
        const dragZone = sheetEl.querySelector('[data-sheet-drag-handle]');
        const scrollBody = sheetEl.querySelector('[data-sheet-scroll]');

        let pointerActive = false;
        let activePointerId = null;
        let startY = 0;
        let lastY = 0;
        let lastTime = 0;
        let velocityY = 0;
        let currentDeltaY = 0;

        function startDrag(clientY) {
            startY = clientY;
            lastY = clientY;
            lastTime = performance.now();
            velocityY = 0;
            currentDeltaY = 0;
            sheetEl.classList.add('is-dragging');
            backdrop?.classList.add('is-dragging');
        }

        function moveDrag(clientY) {
            const now = performance.now();
            const dt = Math.max(now - lastTime, 1);
            velocityY = (clientY - lastY) / dt;
            lastY = clientY;
            lastTime = now;
            currentDeltaY = clientY - startY;

            const { offsetY, backdropOpacity } = evaluateSheetDrag({
                deltaY: currentDeltaY,
                velocityY,
                sheetHeight: sheetEl.offsetHeight
            });

            sheetEl.style.transform = `translate3d(0, ${offsetY}px, 0)`;
            if (backdrop) {
                backdrop.style.opacity = String(backdropOpacity);
            }
        }

        function finishDrag(cancelled = false) {
            const { shouldClose } = evaluateSheetDrag({
                deltaY: currentDeltaY,
                velocityY,
                sheetHeight: sheetEl.offsetHeight
            });

            resetSheetDragStyles(sheetEl);
            if (!cancelled && shouldClose && openSheet === sheetKey) {
                applySheetState('none');
            }
        }

        if (dragZone) {
            dragZone.addEventListener('pointerdown', (e) => {
                if (openSheet !== sheetKey) return;
                if (e.button !== undefined && e.button !== 0) return;
                if (e.target.closest('button, a, input')) return;

                pointerActive = true;
                activePointerId = e.pointerId;
                try {
                    dragZone.setPointerCapture(e.pointerId);
                } catch {
                    // Ignore capture errors on synthetic events
                }
                startDrag(e.clientY);
            });

            dragZone.addEventListener('pointermove', (e) => {
                if (!pointerActive || e.pointerId !== activePointerId) return;
                moveDrag(e.clientY);
            });

            const onPointerEnd = (cancelled) => (e) => {
                if (!pointerActive || e.pointerId !== activePointerId) return;
                pointerActive = false;
                try {
                    dragZone.releasePointerCapture(e.pointerId);
                } catch {
                    // Ignore release errors
                }
                activePointerId = null;
                finishDrag(cancelled);
            };

            dragZone.addEventListener('pointerup', onPointerEnd(false));
            dragZone.addEventListener('pointercancel', onPointerEnd(true));
        }

        // Also allow pulling down from the top of the scrollable menu body on touch devices
        if (scrollBody) {
            let touchTracking = false;
            let touchDragging = false;
            let touchStartY = 0;

            scrollBody.addEventListener('touchstart', (e) => {
                if (openSheet !== sheetKey || e.touches.length !== 1) return;
                if (scrollBody.scrollTop <= 0) {
                    touchTracking = true;
                    touchDragging = false;
                    touchStartY = e.touches[0].clientY;
                }
            }, { passive: true });

            scrollBody.addEventListener('touchmove', (e) => {
                if (!touchTracking || e.touches.length !== 1) return;
                const y = e.touches[0].clientY;
                const delta = y - touchStartY;

                if (!touchDragging) {
                    if (delta > 8 && scrollBody.scrollTop <= 0) {
                        touchDragging = true;
                        startDrag(touchStartY);
                    } else if (delta < -6) {
                        touchTracking = false;
                        return;
                    }
                }

                if (touchDragging) {
                    e.preventDefault();
                    moveDrag(y);
                }
            }, { passive: false });

            const onTouchEnd = (cancelled) => () => {
                if (touchDragging) {
                    finishDrag(cancelled);
                }
                touchTracking = false;
                touchDragging = false;
            };

            scrollBody.addEventListener('touchend', onTouchEnd(false));
            scrollBody.addEventListener('touchcancel', onTouchEnd(true));
        }
    }

    function applySheetState(nextState) {
        openSheet = nextState;
        const anyOpen = openSheet !== 'none';

        resetSheetDragStyles(quickSheet);
        resetSheetDragStyles(menuSheet);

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

    bindSheetDragToClose(quickSheet, 'quick');
    bindSheetDragToClose(menuSheet, 'menu');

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

    if (isDash) {
        wrapper.querySelectorAll('[data-dash-tab-btn]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tabId = btn.getAttribute('data-dash-tab-btn');
                applySheetState('none');
                if (typeof window.switchTab === 'function') {
                    window.switchTab(tabId);
                } else {
                    document.getElementById(`btn-${tabId}`)?.click();
                }
                const mainEl = document.querySelector('main');
                if (mainEl) {
                    mainEl.scrollTo({ top: 0, behavior: 'smooth' });
                }
                syncActiveTab(tabId);
            });
        });

        wrapper.querySelectorAll('[data-dash-action]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-dash-action');
                applySheetState('none');
                if (action === 'settings') {
                    document.getElementById('open-settings-btn')?.click();
                } else if (action === 'team-settings') {
                    document.getElementById('open-team-settings-btn')?.click();
                } else if (action === 'logout') {
                    document.getElementById('logout-btn')?.click();
                }
            });
        });

        window.addEventListener('zdc:tabchange', (e) => {
            syncActiveTab(e?.detail?.tabId);
        });
    } else {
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
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && openSheet !== 'none') {
            applySheetState('none');
        }
    });

    window.addEventListener('hashchange', () => syncActiveTab());
    window.addEventListener('popstate', () => syncActiveTab());
    syncActiveTab();
}
