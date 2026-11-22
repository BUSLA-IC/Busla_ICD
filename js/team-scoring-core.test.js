import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAM_RANKS_DATA } from './team-badges-data.js';
import {
    DEFAULT_TEAM_MAX_MEMBERS,
    normalizeTeamMaxMembers,
    isTeamFull,
    countContributingMembers,
    computeTeamAverageMetrics,
    buildTeamMemberStatsMap,
    enrichTeamWithAverageMetrics,
    compareTeamsByAverage,
    getTeamRankObject
} from './team-scoring-core.js';

test('normalizeTeamMaxMembers defaults to 5 and accepts any positive integer >= 1', () => {
    assert.equal(DEFAULT_TEAM_MAX_MEMBERS, 5);
    assert.equal(normalizeTeamMaxMembers(undefined), 5);
    assert.equal(normalizeTeamMaxMembers(null), 5);
    assert.equal(normalizeTeamMaxMembers(''), 5);
    assert.equal(normalizeTeamMaxMembers(0), 5);
    assert.equal(normalizeTeamMaxMembers(-3), 5);
    assert.equal(normalizeTeamMaxMembers('abc'), 5);

    assert.equal(normalizeTeamMaxMembers(8), 8);
    assert.equal(normalizeTeamMaxMembers('12'), 12);
    assert.equal(normalizeTeamMaxMembers(25.9), 25);
    assert.equal(normalizeTeamMaxMembers(1), 1);
});

test('isTeamFull checks against team configured max_members rather than hardcoded 5', () => {
    assert.equal(isTeamFull(4, undefined), false);
    assert.equal(isTeamFull(5, undefined), true);
    assert.equal(isTeamFull(5, 8), false);
    assert.equal(isTeamFull(7, 8), false);
    assert.equal(isTeamFull(8, 8), true);
    assert.equal(isTeamFull(9, 8), true);
});

test('computeTeamAverageMetrics divides team points by contributing members who earned points', () => {
    // 3 contributing members out of 5 total members, total_score = 1200 -> 400 avg
    const m1 = computeTeamAverageMetrics({
        totalScore: 1200,
        memberCount: 5,
        memberXps: [500, 400, 300, 0, 0],
        maxMembers: 8
    });
    assert.equal(m1.contributorCount, 3);
    assert.equal(m1.averageScore, 400);
    assert.equal(m1.memberCount, 5);
    assert.equal(m1.maxMembers, 8);

    // Zero team score yields 0 average score
    const mZero = computeTeamAverageMetrics({
        totalScore: 0,
        memberCount: 4,
        memberXps: [0, 0, 0, 0]
    });
    assert.equal(mZero.averageScore, 0);

    // Fallback to memberCount when total_score > 0 but individual XPs aren't positive
    const mFallback = computeTeamAverageMetrics({
        totalScore: 1000,
        memberCount: 4,
        memberXps: [0, 0, 0, 0]
    });
    assert.equal(mFallback.contributorCount, 4);
    assert.equal(mFallback.averageScore, 250);
});

test('compareTeamsByAverage ranks small high-average teams ahead of large low-average teams', () => {
    const profiles = [
        // Team Small (2 active contributors, total_score = 1000 -> avg = 500)
        { id: 'u1', team_id: 'small', total_xp: 600 },
        { id: 'u2', team_id: 'small', total_xp: 400 },
        // Team Large (8 active contributors, total_score = 2400 -> avg = 300, max_members = 10)
        { id: 'l1', team_id: 'large', total_xp: 300 },
        { id: 'l2', team_id: 'large', total_xp: 300 },
        { id: 'l3', team_id: 'large', total_xp: 300 },
        { id: 'l4', team_id: 'large', total_xp: 300 },
        { id: 'l5', team_id: 'large', total_xp: 300 },
        { id: 'l6', team_id: 'large', total_xp: 300 },
        { id: 'l7', team_id: 'large', total_xp: 300 },
        { id: 'l8', team_id: 'large', total_xp: 300 }
    ];

    const statsMap = buildTeamMemberStatsMap(profiles);
    const teams = [
        enrichTeamWithAverageMetrics({ id: 'large', name: 'Large Squad', total_score: 2400, max_members: 10 }, statsMap),
        enrichTeamWithAverageMetrics({ id: 'small', name: 'Small Squad', total_score: 1000 }, statsMap)
    ];

    teams.sort(compareTeamsByAverage);

    assert.equal(teams[0].id, 'small');
    assert.equal(teams[0].average_score, 500);
    assert.equal(teams[0].max_members, 5);
    assert.equal(teams[1].id, 'large');
    assert.equal(teams[1].average_score, 300);
    assert.equal(teams[1].max_members, 10);
});

test('compareTeamsByAverage breaks equal-average ties by total_score then contributor count', () => {
    const a = { id: 'a', name: 'Alpha', average_score: 400, total_score: 2000, contributor_count: 5 };
    const b = { id: 'b', name: 'Beta', average_score: 400, total_score: 1200, contributor_count: 3 };
    const sorted = [b, a].sort(compareTeamsByAverage);
    assert.equal(sorted[0].id, 'a');
});

test('getTeamRankObject evaluates team rank tier from average score cleanly', () => {
    const r1 = getTeamRankObject(0, TEAM_RANKS_DATA);
    assert.equal(r1.level, 1);

    const r2 = getTeamRankObject(250, TEAM_RANKS_DATA);
    assert.equal(r2.level, 2);

    const rMax = getTeamRankObject(50000, TEAM_RANKS_DATA);
    assert.equal(rMax.level, 15);
});
