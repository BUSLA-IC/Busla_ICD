/**
 * Pure logic helpers for ZDC animated section tabs.
 * Decoupled from DOM so transitions, keyboard nav, hash resolution,
 * and indicator geometry can be unit-tested cleanly with node:test.
 */

/**
 * Resolve which tab ID should be active given a requested ID or URL hash.
 * Strips leading '#' and falls back to the first valid tab ID.
 *
 * @param {string[]} tabIds
 * @param {string | null | undefined} requested
 * @returns {string | null}
 */
export function resolveActiveTabId(tabIds, requested) {
    if (!Array.isArray(tabIds) || tabIds.length === 0) return null;
    const normalized = String(requested || '').replace(/^#/, '').trim();
    if (normalized && tabIds.includes(normalized)) {
        return normalized;
    }
    return tabIds[0];
}

/**
 * Determine slide direction when transitioning from one tab to another.
 * Returns 1 (forward / slide from right), -1 (backward / slide from left), or 0 (same/initial).
 *
 * @param {string[]} tabIds
 * @param {string | null | undefined} previousId
 * @param {string | null | undefined} nextId
 * @returns {1 | -1 | 0}
 */
export function getTabTransitionDirection(tabIds, previousId, nextId) {
    if (!Array.isArray(tabIds) || !previousId || !nextId || previousId === nextId) {
        return 0;
    }
    const prevIdx = tabIds.indexOf(previousId);
    const nextIdx = tabIds.indexOf(nextId);
    if (prevIdx === -1 || nextIdx === -1) return 0;
    return nextIdx > prevIdx ? 1 : -1;
}

/**
 * Compute next tab ID for roving keyboard navigation (ArrowRight, ArrowLeft, Home, End).
 * Returns null if the key is not a tab navigation key.
 *
 * @param {string[]} tabIds
 * @param {string} currentId
 * @param {string} key
 * @returns {string | null}
 */
export function getNextTabIdForKey(tabIds, currentId, key) {
    if (!Array.isArray(tabIds) || tabIds.length === 0) return null;
    const currentIndex = Math.max(0, tabIds.indexOf(currentId));

    switch (key) {
        case 'ArrowRight':
            return tabIds[(currentIndex + 1) % tabIds.length];
        case 'ArrowLeft':
            return tabIds[(currentIndex - 1 + tabIds.length) % tabIds.length];
        case 'Home':
            return tabIds[0];
        case 'End':
            return tabIds[tabIds.length - 1];
        default:
            return null;
    }
}

/**
 * Compute compositor-friendly sliding indicator coordinates relative to a tab rail.
 * Accounts for horizontal scrolling inside overflow rails on narrow viewports.
 *
 * @param {{ left: number, top: number, width: number, height: number }} tabRect
 * @param {{ left: number, top: number, scrollLeft?: number, scrollTop?: number }} railRect
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function computeIndicatorGeometry(tabRect, railRect) {
    const scrollLeft = Number(railRect?.scrollLeft || 0);
    const scrollTop = Number(railRect?.scrollTop || 0);
    const x = Math.round((tabRect.left - railRect.left + scrollLeft) * 100) / 100;
    const y = Math.round((tabRect.top - railRect.top + scrollTop) * 100) / 100;
    const width = Math.max(0, Math.round(tabRect.width * 100) / 100);
    const height = Math.max(0, Math.round(tabRect.height * 100) / 100);
    return { x, y, width, height };
}

/**
 * Return the CSS animation class for a panel entering in a given direction.
 *
 * @param {1 | -1 | 0} direction
 * @returns {string}
 */
export function getPanelAnimationClass(direction) {
    if (direction > 0) return 'zdc-panel-enter-forward';
    if (direction < 0) return 'zdc-panel-enter-backward';
    return 'zdc-panel-enter-fade';
}
