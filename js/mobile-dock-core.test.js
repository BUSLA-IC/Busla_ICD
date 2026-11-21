import test from 'node:test';
import assert from 'node:assert/strict';
import {
    resolveDockActiveTab,
    transitionDockSheet,
    buildDockUrls
} from './mobile-dock-core.js';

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
