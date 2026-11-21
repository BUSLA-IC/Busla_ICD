import test from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveActiveTabId,
    getTabTransitionDirection,
    getNextTabIdForKey,
    computeIndicatorGeometry,
    getPanelAnimationClass
} from './section-tabs-core.js';

const HOME_TABS = ['home-about', 'home-vision', 'home-board', 'home-committees'];

test('resolveActiveTabId normalizes hashes and falls back to first tab', () => {
    assert.equal(resolveActiveTabId(HOME_TABS, '#home-board'), 'home-board');
    assert.equal(resolveActiveTabId(HOME_TABS, 'home-vision'), 'home-vision');
    assert.equal(resolveActiveTabId(HOME_TABS, '#unknown-section'), 'home-about');
    assert.equal(resolveActiveTabId(HOME_TABS, ''), 'home-about');
    assert.equal(resolveActiveTabId([], '#home-about'), null);
});

test('getTabTransitionDirection detects forward, backward, and neutral transitions', () => {
    assert.equal(getTabTransitionDirection(HOME_TABS, 'home-about', 'home-board'), 1);
    assert.equal(getTabTransitionDirection(HOME_TABS, 'home-committees', 'home-vision'), -1);
    assert.equal(getTabTransitionDirection(HOME_TABS, 'home-board', 'home-board'), 0);
    assert.equal(getTabTransitionDirection(HOME_TABS, null, 'home-about'), 0);
});

test('getNextTabIdForKey supports cyclic ArrowLeft/ArrowRight plus Home and End', () => {
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-about', 'ArrowRight'), 'home-vision');
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-committees', 'ArrowRight'), 'home-about');
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-about', 'ArrowLeft'), 'home-committees');
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-board', 'Home'), 'home-about');
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-about', 'End'), 'home-committees');
    assert.equal(getNextTabIdForKey(HOME_TABS, 'home-about', 'Enter'), null);
});

test('computeIndicatorGeometry calculates rail-relative coordinates including scroll offsets', () => {
    const geom = computeIndicatorGeometry(
        { left: 260, top: 106, width: 132.5, height: 40 },
        { left: 100, top: 100, scrollLeft: 24, scrollTop: 0 }
    );
    assert.deepEqual(geom, { x: 184, y: 6, width: 132.5, height: 40 });
});

test('getPanelAnimationClass maps transition direction to directional animation classes', () => {
    assert.equal(getPanelAnimationClass(1), 'zdc-panel-enter-forward');
    assert.equal(getPanelAnimationClass(-1), 'zdc-panel-enter-backward');
    assert.equal(getPanelAnimationClass(0), 'zdc-panel-enter-fade');
});
