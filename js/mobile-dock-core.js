/**
 * Pure state and routing helpers for the ZDC Mobile Bottom Dock & Action Sheets.
 * Decoupled from the DOM for direct unit testing via node:test.
 */

export const DOCK_TABS = ['home', 'roadmap', 'about', 'menu'];

/**
 * Detect which mobile dock configuration applies to the current pathname.
 *
 * @param {string} pathname
 * @returns {'site' | 'student' | 'leader'}
 */
export function detectDockMode(pathname = '/') {
    const cleanPath = String(pathname || '').toLowerCase();
    if (cleanPath.includes('leader-dash')) return 'leader';
    if (cleanPath.includes('student-dash')) return 'student';
    return 'site';
}

/**
 * Map the active dashboard tab id to the corresponding highlighted slot on the mobile bottom dock.
 * Tabs that live inside Quick Actions or Menu sheets highlight the 'menu' slot.
 *
 * @param {'student' | 'leader'} mode
 * @param {string} activeTab
 * @returns {string}
 */
export function resolveDashboardDockTab(mode, activeTab = 'overview') {
    const cleanTab = String(activeTab || 'overview').toLowerCase().trim() || 'overview';
    if (mode === 'leader') {
        if (cleanTab === 'overview' || cleanTab === 'assignments' || cleanTab === 'grading') {
            return cleanTab;
        }
        return 'menu';
    }
    if (cleanTab === 'overview' || cleanTab === 'roadmap' || cleanTab === 'squad') {
        return cleanTab;
    }
    return 'menu';
}

/**
 * Determine which bottom dock tab should be highlighted for a given URL pathname and hash.
 *
 * @param {string} pathname
 * @param {string} hash
 * @returns {'home' | 'roadmap' | 'about' | 'menu'}
 */
export function resolveDockActiveTab(pathname = '/', hash = '') {
    const cleanPath = String(pathname || '').toLowerCase();
    const cleanHash = String(hash || '').toLowerCase().trim();

    if (cleanPath.includes('/about')) {
        return 'about';
    }

    if (cleanHash === '#roadmap') {
        return 'roadmap';
    }

    if (
        cleanHash === '#courses' ||
        cleanHash === '#tools' ||
        cleanHash === '#references' ||
        cleanHash === '#experts'
    ) {
        return 'menu';
    }

    return 'home';
}

/**
 * Compute next open sheet state ('none' | 'quick' | 'menu') when a trigger is toggled.
 *
 * @param {'none' | 'quick' | 'menu'} currentSheet
 * @param {'quick' | 'menu' | 'close'} action
 * @returns {'none' | 'quick' | 'menu'}
 */
export function transitionDockSheet(currentSheet, action) {
    if (action === 'close') return 'none';
    if (action !== 'quick' && action !== 'menu') return 'none';
    return currentSheet === action ? 'none' : action;
}

/**
 * Build base-relative hrefs so the dock works identically from both /index.html and /pages/*.html.
 *
 * @param {string} pathname
 * @returns {{ home: string, roadmap: string, courses: string, tools: string, library: string, experts: string, about: string, login: string, signup: string, apply: string, logo: string }}
 */
export function buildDockUrls(pathname = '/') {
    const cleanPath = String(pathname || '').toLowerCase();
    const inPages = cleanPath.includes('/pages/');
    const inLegal = cleanPath.includes('/pages/legal/');
    const prefix = inLegal ? '../../' : inPages ? '../' : '';

    return {
        home: inPages ? `${prefix}index.html` : '#hero',
        roadmap: inPages ? `${prefix}index.html#roadmap` : '#roadmap',
        courses: inPages ? `${prefix}index.html#courses` : '#courses',
        tools: inPages ? `${prefix}index.html#tools` : '#tools',
        library: inPages ? `${prefix}index.html#references` : '#references',
        experts: inPages ? `${prefix}index.html#experts` : '#experts',
        about: inPages ? `${prefix}pages/about.html` : 'pages/about.html',
        login: `${prefix}pages/auth.html?mode=login`,
        signup: `${prefix}pages/auth.html?mode=signup`,
        apply: `${prefix}admin/html/apply.html`,
        logo: `${prefix}assets/icons/zdc-icon-192.png`
    };
}

/**
 * Compute drag-down offset, synced backdrop opacity, and whether release should dismiss a bottom sheet.
 *
 * @param {{ deltaY?: number, velocityY?: number, sheetHeight?: number }} params
 * @returns {{ offsetY: number, backdropOpacity: number, shouldClose: boolean }}
 */
export function evaluateSheetDrag({ deltaY = 0, velocityY = 0, sheetHeight = 360 } = {}) {
    const safeHeight = Math.max(Number(sheetHeight) || 360, 180);
    const rawDelta = Number(deltaY) || 0;
    const offsetY = rawDelta > 0 ? Math.round(rawDelta) : 0;
    const velocity = Number(velocityY) || 0;

    const distanceThreshold = Math.min(110, Math.max(72, Math.round(safeHeight * 0.28)));
    const shouldClose = offsetY >= distanceThreshold || (velocity >= 0.45 && offsetY >= 24);
    const backdropOpacity = Number(
        Math.max(0.12, Math.min(1, 1 - offsetY / Math.max(safeHeight, 240))).toFixed(3)
    );

    return { offsetY, backdropOpacity, shouldClose };
}

