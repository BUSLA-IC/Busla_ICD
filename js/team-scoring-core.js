// js/team-scoring-core.js
// Pure, framework-agnostic team capacity & average-based scoring helpers.

export const DEFAULT_TEAM_MAX_MEMBERS = 5;

/**
 * Normalizes a team's configured capacity (`max_members`).
 * Falls back to `DEFAULT_TEAM_MAX_MEMBERS` (5) when unset or invalid.
 * Accepts any positive integer >= 1 so Admins can expand teams to any size.
 */
export function normalizeTeamMaxMembers(maxMembers, fallback = DEFAULT_TEAM_MAX_MEMBERS) {
    const safeFallback =
        Number.isFinite(Number(fallback)) && Number(fallback) >= 1
            ? Math.floor(Number(fallback))
            : DEFAULT_TEAM_MAX_MEMBERS;

    if (maxMembers === null || maxMembers === undefined || maxMembers === '') {
        return safeFallback;
    }

    const parsed = Number(maxMembers);
    if (!Number.isFinite(parsed) || parsed < 1) {
        return safeFallback;
    }

    return Math.floor(parsed);
}

/**
 * Returns true if the team has reached or exceeded its configured member capacity.
 */
export function isTeamFull(memberCount, maxMembers) {
    const count = Math.max(0, Math.floor(Number(memberCount) || 0));
    const cap = normalizeTeamMaxMembers(maxMembers);
    return count >= cap;
}

/**
 * Counts how many members actually earned points (`total_xp > 0`), or falls back cleanly.
 * Matches: team points divided by the number of members who earned those points.
 */
export function countContributingMembers({ memberXps = [], contributorCount = null, memberCount = null } = {}) {
    if (contributorCount !== null && contributorCount !== undefined && Number.isFinite(Number(contributorCount))) {
        const explicit = Math.floor(Number(contributorCount));
        if (explicit > 0) return explicit;
    }

    if (Array.isArray(memberXps) && memberXps.length > 0) {
        const activeEarners = memberXps.filter((xp) => Number(xp) > 0).length;
        if (activeEarners > 0) return activeEarners;
    }

    const totalMembers = Math.floor(Number(memberCount) || (Array.isArray(memberXps) ? memberXps.length : 0));
    return totalMembers > 0 ? totalMembers : 0;
}

/**
 * Computes average-based scoring metrics for a team:
 * - `totalScore`: team's raw accumulated points (`teams.total_score`)
 * - `memberCount`: current roster size
 * - `contributorCount`: count of members who earned points (falls back to memberCount or 1 when totalScore > 0)
 * - `averageScore`: rounded average points per contributor (`totalScore / divisor`)
 */
export function computeTeamAverageMetrics({
    totalScore = 0,
    memberCount = 0,
    contributorCount = null,
    memberXps = [],
    maxMembers = DEFAULT_TEAM_MAX_MEMBERS
} = {}) {
    const safeTotal = Math.max(0, Number(totalScore) || 0);
    const resolvedMemberCount = Math.max(
        0,
        Math.floor(
            Number.isFinite(Number(memberCount)) && Number(memberCount) > 0
                ? Number(memberCount)
                : (Array.isArray(memberXps) ? memberXps.length : 0)
        )
    );
    const resolvedMaxMembers = normalizeTeamMaxMembers(maxMembers);
    const resolvedContributors = countContributingMembers({
        memberXps,
        contributorCount,
        memberCount: resolvedMemberCount
    });

    if (safeTotal <= 0) {
        return {
            totalScore: 0,
            averageScore: 0,
            memberCount: resolvedMemberCount,
            contributorCount: resolvedContributors,
            maxMembers: resolvedMaxMembers
        };
    }

    const divisor = resolvedContributors > 0
        ? resolvedContributors
        : (resolvedMemberCount > 0 ? resolvedMemberCount : 1);

    const averageScore = Math.round(safeTotal / divisor);

    return {
        totalScore: safeTotal,
        averageScore,
        memberCount: resolvedMemberCount,
        contributorCount: divisor,
        maxMembers: resolvedMaxMembers
    };
}

/**
 * Builds a map of `{ team_id -> { memberCount, contributorCount, memberXps } }`
 * from an array of profile records (`{ id, team_id, total_xp }`).
 */
export function buildTeamMemberStatsMap(profiles = []) {
    const map = {};
    if (!Array.isArray(profiles)) return map;

    for (const p of profiles) {
        if (!p || !p.team_id) continue;
        const tid = String(p.team_id);
        if (!map[tid]) {
            map[tid] = { memberCount: 0, contributorCount: 0, memberXps: [] };
        }
        const xp = Math.max(0, Number(p.total_xp) || 0);
        map[tid].memberCount += 1;
        map[tid].memberXps.push(xp);
        if (xp > 0) {
            map[tid].contributorCount += 1;
        }
    }

    return map;
}

/**
 * Enriches a team object with average score, total score, contributor count, member count, and normalized max_members.
 */
export function enrichTeamWithAverageMetrics(team, memberStatsMap = {}) {
    if (!team) return null;
    const stats = memberStatsMap[String(team.id)] || {};
    const memberCount =
        stats.memberCount !== undefined
            ? stats.memberCount
            : (Number(team.member_count ?? team.memberCount) || 0);
    const metrics = computeTeamAverageMetrics({
        totalScore: team.total_score || 0,
        memberCount,
        contributorCount: stats.contributorCount ?? team.contributor_count ?? null,
        memberXps: stats.memberXps || [],
        maxMembers: team.max_members
    });

    return {
        ...team,
        member_count: metrics.memberCount,
        memberCount: metrics.memberCount,
        contributor_count: metrics.contributorCount,
        max_members: metrics.maxMembers,
        average_score: metrics.averageScore
    };
}

/**
 * Comparator for ranking teams fairly regardless of squad size:
 * 1. Primary: `average_score` (DESC)
 * 2. Tie-breaker: `total_score` (DESC)
 * 3. Tie-breaker: `contributor_count` / `member_count` (DESC)
 * 4. Stable alphabetical fallback: `name` (ASC)
 */
export function compareTeamsByAverage(a, b) {
    const avgA = Number(a?.average_score ?? 0);
    const avgB = Number(b?.average_score ?? 0);
    if (avgB !== avgA) return avgB - avgA;

    const totalA = Number(a?.total_score ?? 0);
    const totalB = Number(b?.total_score ?? 0);
    if (totalB !== totalA) return totalB - totalA;

    const memA = Number(a?.contributor_count ?? a?.member_count ?? 0);
    const memB = Number(b?.contributor_count ?? b?.member_count ?? 0);
    if (memB !== memA) return memB - memA;

    return String(a?.name || '').localeCompare(String(b?.name || ''));
}

/**
 * Returns the unlocked team rank object based on the team's Average Score.
 */
export function getTeamRankObject(averageScore, ranksData) {
    if (!Array.isArray(ranksData) || ranksData.length === 0) {
        return { level: 1, key: 'group', title: 'Group', stage_color: '#8E8E8E', points_required: 0 };
    }
    const score = Math.max(0, Number(averageScore) || 0);
    let rankObj = ranksData[0];
    for (let i = 0; i < ranksData.length; i++) {
        if (score >= ranksData[i].points_required) {
            rankObj = ranksData[i];
        } else {
            break;
        }
    }
    return rankObj;
}
