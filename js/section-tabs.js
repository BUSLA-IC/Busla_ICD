import {
    resolveActiveTabId,
    getTabTransitionDirection,
    getNextTabIdForKey,
    computeIndicatorGeometry,
    getPanelAnimationClass
} from './section-tabs-core.js';

const ANIMATION_CLASSES = [
    'zdc-panel-enter-forward',
    'zdc-panel-enter-backward',
    'zdc-panel-enter-fade'
];

/**
 * Initialize one or more synchronized animated tab rails controlling a set of panels.
 *
 * @param {object} options
 * @param {string[]} options.tabIds Ordered list of panel IDs
 * @param {string[]} options.railSelectors CSS selectors for tab rail containers
 * @param {string} [options.defaultTabId] Initial fallback tab ID
 * @param {string} [options.scrollTargetSelector] Element to scroll into view when a scroll-triggering rail is clicked
 * @param {boolean} [options.syncHash=true] Keep URL hash in sync when tabs change
 * @param {(tabId: string) => void} [options.onChange] Optional callback after activation
 */
export function initSectionTabs({
    tabIds,
    railSelectors,
    defaultTabId,
    scrollTargetSelector,
    syncHash = true,
    onChange
}) {
    if (!Array.isArray(tabIds) || tabIds.length === 0) return null;

    const rails = (railSelectors || [])
        .map((selector) => document.querySelector(selector))
        .filter(Boolean);

    const panels = new Map();
    tabIds.forEach((id) => {
        const panel = document.getElementById(id);
        if (panel) panels.set(id, panel);
    });

    if (rails.length === 0 || panels.size === 0) return null;

    let activeId = null;

    function updateRailIndicator(rail, targetTabId, instant = false) {
        const indicator = rail.querySelector('[data-tab-indicator]');
        const activeBtn = rail.querySelector(`[data-tab-target="${targetTabId}"]`);
        if (!indicator || !activeBtn) return;

        // Skip layout read if rail is currently hidden (display: none)
        const railRect = rail.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        if (railRect.width === 0 || btnRect.width === 0) return;

        const geom = computeIndicatorGeometry(btnRect, {
            left: railRect.left,
            top: railRect.top,
            scrollLeft: rail.scrollLeft,
            scrollTop: rail.scrollTop
        });

        if (instant) {
            indicator.style.transition = 'none';
        }
        indicator.style.width = `${geom.width}px`;
        indicator.style.height = `${geom.height}px`;
        indicator.style.transform = `translate3d(${geom.x}px, ${geom.y}px, 0)`;
        indicator.style.opacity = '1';

        if (instant) {
            // Force style flush then restore smooth transition
            void indicator.offsetWidth;
            indicator.style.transition = '';
        }
    }

    function updateAllIndicators(instant = false) {
        if (!activeId) return;
        rails.forEach((rail) => updateRailIndicator(rail, activeId, instant));
    }

    function activate(requestedId, options = {}) {
        const {
            animate = true,
            scroll = false,
            updateHash = false,
            focusTab = false,
            sourceRail = null
        } = options;

        const nextId = resolveActiveTabId(tabIds, requestedId || defaultTabId);
        if (!nextId) return;

        const previousId = activeId;
        const isChanged = previousId !== nextId;
        const direction = animate ? getTabTransitionDirection(tabIds, previousId, nextId) : 0;
        activeId = nextId;

        // Update all synchronized rails
        rails.forEach((rail) => {
            const buttons = rail.querySelectorAll('[data-tab-target]');
            buttons.forEach((btn) => {
                const isSelected = btn.getAttribute('data-tab-target') === nextId;
                btn.setAttribute('aria-selected', String(isSelected));
                btn.setAttribute('tabindex', isSelected ? '0' : '-1');
                btn.classList.toggle('is-active', isSelected);

                if (isSelected && focusTab && (!sourceRail || rail === sourceRail)) {
                    btn.focus({ preventScroll: true });
                }

                // Keep active tab comfortably visible inside horizontally scrollable mobile rails
                if (isSelected && rail.scrollWidth > rail.clientWidth) {
                    btn.scrollIntoView({ behavior: animate ? 'smooth' : 'auto', inline: 'center', block: 'nearest' });
                }
            });

            updateRailIndicator(rail, nextId, !animate || !previousId);
        });

        // Toggle & animate panels
        const animClass = getPanelAnimationClass(direction);
        panels.forEach((panel, id) => {
            const isTarget = id === nextId;
            panel.classList.remove(...ANIMATION_CLASSES);

            if (isTarget) {
                panel.hidden = false;
                panel.classList.remove('hidden');
                panel.setAttribute('aria-hidden', 'false');

                if (animate && isChanged) {
                    // Restart keyframe cleanly on compositor
                    void panel.offsetWidth;
                    panel.classList.add(animClass);
                }
            } else {
                panel.hidden = true;
                panel.classList.add('hidden');
                panel.setAttribute('aria-hidden', 'true');
            }
        });

        if (syncHash && updateHash && typeof window !== 'undefined') {
            const newHash = `#${nextId}`;
            if (window.location.hash !== newHash) {
                history.replaceState(null, '', newHash);
            }
        }

        if (scroll && scrollTargetSelector) {
            const scrollTarget = document.querySelector(scrollTargetSelector);
            if (scrollTarget) {
                requestAnimationFrame(() => {
                    scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
            }
        }

        if (typeof onChange === 'function' && isChanged) {
            onChange(nextId);
        }
    }

    // Bind click and roving keyboard events on all synchronized rails
    rails.forEach((rail) => {
        const shouldScrollOnClick = rail.getAttribute('data-scroll-on-click') === 'true';
        const buttons = rail.querySelectorAll('[data-tab-target]');

        buttons.forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const targetId = btn.getAttribute('data-tab-target');
                activate(targetId, {
                    animate: true,
                    scroll: shouldScrollOnClick,
                    updateHash: true,
                    sourceRail: rail
                });
            });

            btn.addEventListener('keydown', (e) => {
                const currentTarget = btn.getAttribute('data-tab-target');
                const nextTabId = getNextTabIdForKey(tabIds, currentTarget, e.key);
                if (!nextTabId) return;

                e.preventDefault();
                activate(nextTabId, {
                    animate: true,
                    scroll: false,
                    updateHash: true,
                    focusTab: true,
                    sourceRail: rail
                });
            });
        });
    });

    // Keep indicator pixel-aligned on resize and font load
    let resizeRaf = null;
    const scheduleReposition = () => {
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => updateAllIndicators(true));
    };

    window.addEventListener('resize', scheduleReposition);
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => updateAllIndicators(true));
    }

    // Support ResizeObserver if available for dynamic layout shifts
    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(scheduleReposition);
        rails.forEach((rail) => observer.observe(rail));
    }

    // Resolve initial tab from current URL hash (if it matches one of our tabs)
    const initialHash = window.location.hash.replace(/^#/, '');
    const initialTab = tabIds.includes(initialHash) ? initialHash : (defaultTabId || tabIds[0]);
    activate(initialTab, { animate: false, scroll: false, updateHash: false });

    // One extra frame check after initial paint to guarantee exact button widths
    requestAnimationFrame(() => updateAllIndicators(true));

    return {
        activate,
        getActiveId: () => activeId,
        reposition: () => updateAllIndicators(true)
    };
}
