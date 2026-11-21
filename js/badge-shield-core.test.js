import test from 'node:test';
import assert from 'node:assert/strict';
import { RANKS_DATA } from './badges-data.js';
import { TEAM_RANKS_DATA } from './team-badges-data.js';
import { buildShieldSvg, getRankVisualSpec, getStagePalette, STAGE_PALETTES } from './badge-shield-core.js';

test('all 30 user ranks render valid ZDC monochrome SVG shields without legacy BUSLA branding', () => {
    assert.equal(RANKS_DATA.length, 30);
    const seenSvgs = new Set();

    for (const rank of RANKS_DATA) {
        const svg = buildShieldSvg(rank, 'user');
        assert.ok(svg.startsWith('<svg '), `Lv ${rank.level} should start with <svg`);
        assert.ok(svg.includes('viewBox="0 0 512 512"'), `Lv ${rank.level} must have 512x512 viewBox`);
        assert.ok(svg.includes('>ZDC</text>'), `Lv ${rank.level} must carry ZDC branding`);
        assert.ok(!svg.toLowerCase().includes('busla'), `Lv ${rank.level} must never mention BUSLA`);
        assert.ok(svg.includes(`LV.${String(rank.level).padStart(2, '0')}`), `Lv ${rank.level} must include level marker`);
        seenSvgs.add(svg);
    }

    assert.equal(seenSvgs.size, 30, 'Every single user rank shield must be visually unique');
});

test('all 15 team/squad ranks render valid unique ZDC monochrome SVG shields', () => {
    assert.equal(TEAM_RANKS_DATA.length, 15);
    const seenSvgs = new Set();

    for (const rank of TEAM_RANKS_DATA) {
        const svg = buildShieldSvg(rank, 'team');
        assert.ok(svg.startsWith('<svg '), `Squad Lv ${rank.level} should start with <svg`);
        assert.ok(svg.includes('>ZDC</text>'), `Squad Lv ${rank.level} must carry ZDC branding`);
        assert.ok(!svg.toLowerCase().includes('busla'), `Squad Lv ${rank.level} must never mention BUSLA`);
        assert.ok(svg.includes(`SQ.${String(rank.level).padStart(2, '0')}`), `Squad Lv ${rank.level} must include SQ marker`);
        seenSvgs.add(svg);
    }

    assert.equal(seenSvgs.size, 15, 'Every single team rank shield must be visually unique');
});

test('stage palettes follow strictly ascending monochrome & warm-ivory luminance progression', () => {
    assert.equal(STAGE_PALETTES[1].accent, '#8E8E8E');
    assert.equal(STAGE_PALETTES[4].accent, '#EFECE6');
    assert.equal(STAGE_PALETTES[5].accent, '#FFFFFF');
    assert.equal(getStagePalette(99).stage, 5);
    assert.equal(getStagePalette(0).stage, 1);

    const specUser = getRankVisualSpec(RANKS_DATA[12], 'user');
    assert.equal(specUser.levelTag, 'LV.13');
    assert.equal(specUser.subTier, 1);

    const specTeam = getRankVisualSpec(TEAM_RANKS_DATA[14], 'team');
    assert.equal(specTeam.levelTag, 'SQ.15');
    assert.equal(specTeam.subTier, 3);
});
