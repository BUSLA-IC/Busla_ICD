import test from 'node:test';
import assert from 'node:assert/strict';
import {
    detectDockMode,
    resolveDashboardDockTab,
    resolveDockActiveTab,
    transitionDockSheet,
    buildDockUrls,
    evaluateSheetDrag
} from './mobile-dock-core.js';

test('detectDockMode and resolveDashboardDockTab route student and leader dashboard tabs properly', () => {
    assert.equal(detectDockMode('/'), 'site');
    assert.equal(detectDockMode('/pages/about.html'), 'site');
    assert.equal(detectDockMode('/pages/student-dash.html'), 'student');
    assert.equal(detectDockMode('/pages/leader-dash.html'), 'leader');

    assert.equal(resolveDashboardDockTab('student', 'overview'), 'overview');
    assert.equal(resolveDashboardDockTab('student', 'roadmap'), 'roadmap');
    assert.equal(resolveDashboardDockTab('student', 'squad'), 'squad');
    assert.equal(resolveDashboardDockTab('student', 'leaderboard'), 'menu');
    assert.equal(resolveDashboardDockTab('student', 'calendar'), 'menu');

    assert.equal(resolveDashboardDockTab('leader', 'overview'), 'overview');
    assert.equal(resolveDashboardDockTab('leader', 'assignments'), 'assignments');
    assert.equal(resolveDashboardDockTab('leader', 'grading'), 'grading');
    assert.equal(resolveDashboardDockTab('leader', 'roadmap'), 'menu');
    assert.equal(resolveDashboardDockTab('leader', 'squad'), 'menu');
    assert.equal(resolveDashboardDockTab('leader', 'leaderboard'), 'menu');
});

test('resolveDockActiveTab maps root, roadmap, secondary modules, and about pages accurately', () => {
    assert.equal(resolveDockActiveTab('/', ''), 'home');
    assert.equal(resolveDockActiveTab('/index.html', '#hero'), 'home');
    assert.equal(resolveDockActiveTab('/index.html', '#home-board'), 'home');
    assert.equal(resolveDockActiveTab('/index.html', '#roadmap'), 'roadmap');
    assert.equal(resolveDockActiveTab('/index.html', '#courses'), 'menu');
    assert.equal(resolveDockActiveTab('/index.html', '#tools'), 'menu');
    assert.equal(resolveDockActiveTab('/pages/about.html', ''), 'about');
    assert.equal(resolveDockActiveTab('/pages/about.html', '#committees'), 'about');
});

test('transitionDockSheet toggles quick/menu sheets cleanly and closes on repeat or close action', () => {
    assert.equal(transitionDockSheet('none', 'quick'), 'quick');
    assert.equal(transitionDockSheet('quick', 'quick'), 'none');
    assert.equal(transitionDockSheet('quick', 'menu'), 'menu');
    assert.equal(transitionDockSheet('menu', 'quick'), 'quick');
    assert.equal(transitionDockSheet('menu', 'close'), 'none');
    assert.equal(transitionDockSheet('quick', 'close'), 'none');
});

test('buildDockUrls resolves correct relative links from root and /pages/ subdirectories', () => {
    const rootUrls = buildDockUrls('/');
    assert.equal(rootUrls.home, '#hero');
    assert.equal(rootUrls.roadmap, '#roadmap');
    assert.equal(rootUrls.about, 'pages/about.html');
    assert.equal(rootUrls.signup, 'pages/auth.html?mode=signup');
    assert.equal(rootUrls.logo, 'assets/icons/zdc-icon-192.png');

    const aboutUrls = buildDockUrls('/pages/about.html');
    assert.equal(aboutUrls.home, '../index.html');
    assert.equal(aboutUrls.roadmap, '../index.html#roadmap');
    assert.equal(aboutUrls.about, '../pages/about.html');
    assert.equal(aboutUrls.signup, '../pages/auth.html?mode=signup');
    assert.equal(aboutUrls.logo, '../assets/icons/zdc-icon-192.png');
});

test('evaluateSheetDrag clamps upward drags, fades backdrop, and dismisses on threshold or fast flick', () => {
    const upward = evaluateSheetDrag({ deltaY: -45, velocityY: -0.5, sheetHeight: 400 });
    assert.equal(upward.offsetY, 0);
    assert.equal(upward.backdropOpacity, 1);
    assert.equal(upward.shouldClose, false);

    const shortDrag = evaluateSheetDrag({ deltaY: 36, velocityY: 0.1, sheetHeight: 400 });
    assert.equal(shortDrag.offsetY, 36);
    assert.equal(shortDrag.shouldClose, false);
    assert.ok(shortDrag.backdropOpacity < 1 && shortDrag.backdropOpacity > 0.5);

    const deepDrag = evaluateSheetDrag({ deltaY: 130, velocityY: 0.1, sheetHeight: 400 });
    assert.equal(deepDrag.shouldClose, true);

    const fastFlick = evaluateSheetDrag({ deltaY: 32, velocityY: 0.65, sheetHeight: 400 });
    assert.equal(fastFlick.shouldClose, true);
});
