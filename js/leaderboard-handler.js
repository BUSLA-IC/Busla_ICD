import { supabase, shouldSuppressFetchError, formatErrorMessage } from './supabase-config.js';
import { RANKS_DATA } from './badges-data.js';
import { TEAM_RANKS_DATA } from './team-badges-data.js';
import {
    buildTeamMemberStatsMap,
    enrichTeamWithAverageMetrics,
    compareTeamsByAverage,
    getTeamRankObject,
    normalizeTeamMaxMembers
} from './team-scoring-core.js';

// ==========================================
// 1. STATE & CONFIG
// ==========================================
let currentType = 'students'; 
let currentScope = 'global';
let currentUserData = null;
let currentTeamData = null;
let allFetchedItems = []; // لتخزين البيانات محلياً من أجل البحث

// ==========================================
// 2. MAIN INIT
// ==========================================
export async function initLeaderboard() {
    const container = document.getElementById('leaderboard-list');
    if (!container) return;

    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user && !currentUserData) {
            const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
            currentUserData = profile;
            
            if (currentUserData && currentUserData.team_id) {
                const { data: team } = await supabase.from('teams').select('*').eq('id', currentUserData.team_id).single();
                currentTeamData = team;
            }
        }
    } catch (e) {
        if (!shouldSuppressFetchError(e)) {
            console.error("Context Load Error:", formatErrorMessage(e));
        }
    }

    await loadGlobalHeroStats();
    await window.fetchAndRenderLeaderboard();
}

// ==========================================
// 3. GLOBAL HERO STATS
// ==========================================
async function loadGlobalHeroStats() {
    if (!currentUserData) return;

    try {
        const { data: students } = await supabase.from('profiles').select('id').in('role', ['student', 'leader']).order('total_xp', { ascending: false });
        let sRank = '--';
        if (students) {
            const idx = students.findIndex(s => s.id === currentUserData.id);
            if (idx !== -1) sRank = `#${idx + 1}`;
        }

        let tRank = '--';
        let tAvgPts = 0;
        let tTotalPts = currentTeamData?.total_score || 0;
        if (currentTeamData) {
            const [{ data: teams }, { data: teamProfiles }] = await Promise.all([
                supabase.from('teams').select('*'),
                supabase.from('profiles').select('id, team_id, total_xp').not('team_id', 'is', null)
            ]);
            const statsMap = buildTeamMemberStatsMap(teamProfiles || []);
            if (teams && teams.length > 0) {
                const rankedTeams = teams
                    .map(t => enrichTeamWithAverageMetrics(t, statsMap))
                    .sort(compareTeamsByAverage);
                const idx = rankedTeams.findIndex(t => t.id === currentTeamData.id);
                if (idx !== -1) {
                    tRank = `#${idx + 1}`;
                    tAvgPts = rankedTeams[idx].average_score || 0;
                    tTotalPts = rankedTeams[idx].total_score || 0;
                }
            } else {
                const enriched = enrichTeamWithAverageMetrics(currentTeamData, statsMap);
                tAvgPts = enriched?.average_score || 0;
            }
        }

        const sPts = currentUserData.total_xp || 0;

        const hSRank = document.getElementById('hero-student-rank');
        const hSBadge = document.getElementById('hero-student-badge');
        const hSPts = document.getElementById('hero-student-points');
        
        if (hSRank) hSRank.innerText = sRank;
        if (hSPts) hSPts.innerText = `${sPts} XP`;
        if (hSBadge) {
            const srData = getRankDataForMember(sPts);
            hSBadge.innerText = srData.title;
            hSBadge.className = `text-[11px] sm:text-sm font-bold uppercase tracking-wide truncate ${srData.color || ''}`;
        }

        const hTRank = document.getElementById('hero-team-rank');
        const hTBadge = document.getElementById('hero-team-badge');
        const hTPts = document.getElementById('hero-team-points');

        if (hTRank) hTRank.innerText = tRank;
        if (hTPts) {
            hTPts.innerText = `${tAvgPts} Avg XP`;
            hTPts.title = `Average: ${tAvgPts} XP · Total Squad: ${tTotalPts.toLocaleString()} XP`;
        }
        if (hTBadge) {
            const trData = getRankDataForTeam(tAvgPts);
            hTBadge.innerText = trData.title;
            hTBadge.className = `text-[11px] sm:text-sm font-bold uppercase tracking-wide truncate ${trData.color || 'text-teal-300'}`;
        }
    } catch (e) {}
}

// ==========================================
// 4. FETCH & FILTER TABLE DATA
// ==========================================
window.fetchAndRenderLeaderboard = async () => {
    const container = document.getElementById('leaderboard-list');
    const podiumContainer = document.getElementById('podium-container');
    const searchInput = document.getElementById('leaderboard-search');
    
    if (searchInput) searchInput.value = ''; // تصفير البحث عند تبديل التاب
    if (container) container.innerHTML = '<div class="text-center py-20"><i class="fas fa-spinner fa-spin text-b-primary text-3xl"></i></div>';
    if (podiumContainer) podiumContainer.innerHTML = '';

    try {
        let items = [];

        if (currentType === 'students') {
            // 🚀 جلب اسم الفريق مباشرة من قاعدة البيانات مع بيانات الطالب
            let query = supabase.from('profiles').select('*, teams!fk_team(name)').in('role', ['student', 'leader']);
            
            if (currentScope === 'university' && currentUserData?.university) {
                query = query.eq('university', currentUserData.university);
            }
            
            const { data } = await query.order('total_xp', { ascending: false }).limit(100);
            items = data || [];

        } else {
            // Fetch teams with leader info and rank fairly by Average XP per contributing member
            let query = supabase.from('teams').select('*, profiles!teams_leader_id_fkey(full_name)');
            
            if (currentScope === 'university' && currentTeamData?.university) {
                query = query.eq('university', currentTeamData.university);
            }

            const { data } = await query.limit(200);
            
            if (data && data.length > 0) {
                const teamIds = data.map(t => t.id);
                const { data: teamProfiles } = await supabase
                    .from('profiles')
                    .select('id, team_id, total_xp')
                    .in('team_id', teamIds);
                
                const statsMap = buildTeamMemberStatsMap(teamProfiles || []);
                items = data
                    .map(t => enrichTeamWithAverageMetrics(t, statsMap))
                    .sort(compareTeamsByAverage)
                    .slice(0, 100);
            } else {
                items = [];
            }
        }

        allFetchedItems = items; // حفظ البيانات للبحث المحلي
        renderLeaderboard(items);

    } catch (error) {
        if (!shouldSuppressFetchError(error)) {
            console.error("Leaderboard fetch error:", formatErrorMessage(error));
            if (container) container.innerHTML = '<div class="text-center text-red-500 py-10">Failed to load leaderboard data</div>';
        }
    }
}

// ==========================================
// 5. SEARCH LOGIC (NEW)
// ==========================================
window.filterLeaderboardSearch = () => {
    const input = document.getElementById('leaderboard-search');
    if (!input) return;
    
    const query = input.value.trim().toLowerCase();
    
    // إخفاء/إظهار المنصة حسب البحث
    const podiumContainer = document.getElementById('podium-container');
    if (podiumContainer) {
        podiumContainer.style.display = query.length > 0 ? 'none' : 'flex';
    }

    if (query.length === 0) {
        renderLeaderboard(allFetchedItems);
        return;
    }

    const filtered = allFetchedItems.filter(item => {
        const name = currentType === 'students' ? (item.full_name || '') : (item.name || '');
        const univ = item.university || '';
        let subName = '';
        
        if (currentType === 'students') {
            subName = item.teams?.name || '';
        } else {
            subName = item.profiles?.full_name || '';
        }

        return name.toLowerCase().includes(query) || 
               univ.toLowerCase().includes(query) || 
               subName.toLowerCase().includes(query);
    });

    renderLeaderboard(filtered, true); // true = وضع البحث (إخفاء التميز للأوائل)
};

// ==========================================
// 6. RENDER UI
// ==========================================
function renderLeaderboard(items, isSearchMode = false) {
    const container = document.getElementById('leaderboard-list');
    const contextHeader = document.getElementById('col-header-context');
    const podiumContainer = document.getElementById('podium-container');

    if (!container || !contextHeader) return;
    
    contextHeader.innerText = currentType === 'students' ? 'Squad / University' : 'Leader / University';

    if (items.length === 0) {
        container.innerHTML = `<div class="text-center py-20 text-gray-500">No matching results found.</div>`;
        if(!isSearchMode && podiumContainer) podiumContainer.innerHTML = '';
        return;
    }

    if (!isSearchMode) {
        const top3 = items.slice(0, 3);
        renderPodium(top3, podiumContainer);
    }

    let html = '';
    let userRankIndex = -1;

    items.forEach((item, index) => {
        const actualRank = isSearchMode ? (allFetchedItems.findIndex(i => i.id === item.id) + 1) : (index + 1);
        
        const isMe = currentType === 'students' ? (item.id === currentUserData?.id) : (item.id === currentTeamData?.id);
        if (isMe && !isSearchMode) userRankIndex = actualRank;

        const points = currentType === 'students' ? (item.total_xp || 0) : (item.average_score || 0);
        const totalTeamPoints = currentType === 'teams' ? (item.total_score || 0) : 0;
        const name = currentType === 'students' ? (item.full_name || 'Student') : (item.name || 'Squad');
        const avatar = currentType === 'students' ? resolveImageUrl(item.avatar_url, 'user') : resolveImageUrl(item.logo_url, 'team');
        const rankData = currentType === 'students' ? getRankDataForMember(points) : getRankDataForTeam(points);
        
        let contextHTML = '';
        let badgeHTML = '';
        let roleBadge = ''; 
        
        if (currentType === 'students') {
            const teamName = item.teams?.name || 'No Squad';
            const univ = item.university || 'University Unspecified';
            
            const isLeader = item.role === 'leader';
            roleBadge = isLeader 
                ? `<span class="bg-purple-500/20 text-purple-400 border border-purple-500/30 px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap"><i class="fas fa-crown mr-1 text-[8px]"></i>Leader</span>`
                : `<span class="bg-gray-500/20 text-gray-400 border border-gray-500/30 px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap"><i class="fas fa-user mr-1 text-[8px]"></i>Student</span>`;
            
            contextHTML = `
                <div class="flex flex-col">
                    <span class="text-sm font-bold text-gray-200 truncate" title="${teamName}"><i class="fas fa-shield-alt text-gray-500 mr-1"></i> ${teamName}</span>
                    <span class="text-[11px] text-gray-500 truncate" title="${univ}">${univ}</span>
                </div>
            `;

            badgeHTML = `
                <div class="flex items-center bg-black/40 px-4 py-1.5 rounded-xl border border-white/5 w-fit ml-auto">
                    <span class="text-xs font-bold uppercase tracking-wider ${rankData.color}">${rankData.title}</span>
                </div>
            `;
            
        } else {
            const leaderName = item.profiles?.full_name || 'No Leader';
            const univ = item.university || 'University Unspecified';
            
            contextHTML = `
                <div class="flex flex-col">
                    <span class="text-sm font-bold text-gray-200 truncate" title="${leaderName}"><i class="fas fa-user-tie text-gray-500 mr-1"></i> ${leaderName}</span>
                    <span class="text-[11px] text-gray-500 truncate" title="${univ}">${univ}</span>
                </div>
            `;

            const mCount = item.member_count || 0;
            const maxCap = normalizeTeamMaxMembers(item.max_members);
            
            badgeHTML = `
                <div class="flex flex-col gap-1.5 items-end">
                    <div class="flex items-center bg-black/40 px-4 py-1 rounded-lg border border-white/5 w-fit">
                        <span class="text-[11px] font-bold uppercase tracking-wider ${rankData.color}">${rankData.title}</span>
                    </div>
                    <div class="text-[10px] font-bold text-gray-400 bg-white/5 px-2 py-0.5 rounded w-fit border border-white/5">
                        <i class="fas fa-users mr-1"></i> Members: <span class="text-white">${mCount}</span> / ${maxCap}
                    </div>
                </div>
            `;
        }

        let rowStyles = "hover:bg-white/[0.04] transition-all duration-200 border-l-4 border-l-transparent";
        let rankDisplay = `<span class="text-gray-400 font-black text-base sm:text-lg font-mono">#${actualRank}</span>`;

        if (!isSearchMode) {
            if (actualRank === 1) {
                rowStyles = "bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent border-l-4 border-amber-400 shadow-[inset_0_0_25px_rgba(245,158,11,0.08)] hover:bg-amber-500/20";
                rankDisplay = `<div class="flex flex-col items-center justify-center"><i class="fas fa-crown text-amber-400 text-2xl drop-shadow-[0_0_12px_rgba(245,158,11,0.8)]"></i><span class="text-[10px] font-black text-amber-400 mt-0.5 font-mono">#1</span></div>`;
            } else if (actualRank === 2) {
                rowStyles = "bg-gradient-to-r from-slate-400/10 via-slate-400/5 to-transparent border-l-4 border-slate-300 hover:bg-slate-400/15";
                rankDisplay = `<div class="flex flex-col items-center justify-center"><i class="fas fa-medal text-slate-300 text-2xl drop-shadow-[0_0_10px_rgba(203,213,225,0.6)]"></i><span class="text-[10px] font-black text-slate-300 mt-0.5 font-mono">#2</span></div>`;
            } else if (actualRank === 3) {
                rowStyles = "bg-gradient-to-r from-amber-700/15 via-amber-700/5 to-transparent border-l-4 border-amber-600 hover:bg-amber-700/20";
                rankDisplay = `<div class="flex flex-col items-center justify-center"><i class="fas fa-award text-amber-600 text-2xl drop-shadow-[0_0_10px_rgba(217,119,6,0.6)]"></i><span class="text-[10px] font-black text-amber-600 mt-0.5 font-mono">#3</span></div>`;
            } else if (isMe) {
                rowStyles = "bg-gradient-to-r from-teal-500/20 via-teal-500/10 to-transparent border-l-4 border-teal-400 shadow-[0_0_25px_rgba(20,184,166,0.15)] ring-1 ring-teal-500/30 hover:bg-teal-500/25";
            }
        } else if (isMe) {
            rowStyles = "bg-gradient-to-r from-teal-500/20 via-teal-500/10 to-transparent border-l-4 border-teal-400 shadow-[0_0_25px_rgba(20,184,166,0.15)] ring-1 ring-teal-500/30 hover:bg-teal-500/25";
        }

        const youBadge = isMe ? `<span class="bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-black px-2 py-0.5 rounded-full ml-1.5 shadow-sm">You</span>` : '';

        html += `
        <div class="flex items-center px-2.5 sm:px-6 py-3 sm:py-4 transition-all ${rowStyles}">
            <div class="w-11 sm:w-16 text-center shrink-0">${rankDisplay}</div>
            
            <div class="flex-1 flex items-center gap-2.5 sm:gap-4 pl-2.5 sm:pl-4 border-r border-white/5 pr-2 sm:pr-4 min-w-0">
                <img src="${avatar}" class="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl object-cover bg-black border border-white/10 shadow-md shrink-0">
                <div class="min-w-0 flex flex-col justify-center">
                    <div class="flex items-center gap-1.5 mb-0.5 sm:mb-1 flex-wrap">
                        <h4 class="font-bold text-white text-xs sm:text-base leading-tight truncate max-w-[140px] sm:max-w-none" title="${name}">${name}</h4>
                        ${youBadge}
                        ${roleBadge}
                    </div>
                    <div class="sm:hidden mt-0.5">${contextHTML}</div>
                </div>
            </div>
            
            <div class="hidden sm:block w-48 text-left px-2 border-r border-white/5 pr-4">
                ${contextHTML}
            </div>
            
            <div class="hidden md:flex w-44 flex-col justify-center text-right px-2 border-r border-white/5 pr-4">
                ${badgeHTML}
            </div>
            
            <div class="w-24 sm:w-32 text-right pr-0.5 sm:pr-2 shrink-0 flex flex-col items-end gap-0.5">
                <div class="flex items-center gap-1 sm:gap-1.5 bg-amber-400/10 border border-amber-400/25 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl w-fit ml-auto shadow-sm">
                    <i class="fas fa-bolt text-amber-400 text-[10px] sm:text-xs"></i>
                    <span class="text-amber-400 text-xs sm:text-base font-mono font-black whitespace-nowrap">${points} ${currentType === 'teams' ? 'Avg' : 'XP'}</span>
                </div>
                ${currentType === 'teams' ? `<span class="text-[10px] text-gray-400 font-mono whitespace-nowrap">Total: ${totalTeamPoints.toLocaleString()} (${item.contributor_count || 0})</span>` : ''}
            </div>
        </div>
        `;
    });

    container.innerHTML = html;
    if (!isSearchMode) updateStickyBar(userRankIndex, items);
}

function renderPodium(top3, container) {
    if (!container || top3.length === 0) return;
    
    // Ordered: 2nd place (left), 1st place (center), 3rd place (right)
    const orderedTop3 = [top3[1] || null, top3[0] || null, top3[2] || null];
    
    const positions = [
        { 
            rank: 2, 
            title: 'Runner-Up',
            placeholder: '2nd Place Open',
            height: 'h-36 sm:h-44', 
            ring: 'ring-4 ring-slate-300/80 shadow-[0_0_25px_rgba(203,213,225,0.4)]', 
            border: 'border-slate-300', 
            badgeBg: 'bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 text-slate-900',
            pedestalBg: 'bg-gradient-to-t from-slate-900/80 via-slate-700/30 to-slate-400/40 border-t-2 border-x border-slate-300/50 shadow-[0_0_30px_rgba(203,213,225,0.15)]',
            rim: 'bg-gradient-to-r from-transparent via-slate-200 to-transparent',
            numColor: 'text-slate-300/30',
            labelColor: 'text-slate-300',
            icon: '<i class="fas fa-medal text-slate-300 text-2xl absolute -top-8 drop-shadow-[0_0_12px_rgba(203,213,225,0.7)]"></i>'
        },
        { 
            rank: 1, 
            title: 'Champion',
            placeholder: '1st Place Open',
            height: 'h-48 sm:h-56', 
            ring: 'ring-4 ring-amber-400 shadow-[0_0_40px_rgba(245,158,11,0.6)]', 
            border: 'border-amber-400', 
            badgeBg: 'bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-600 text-black',
            pedestalBg: 'bg-gradient-to-t from-amber-950/80 via-amber-600/30 to-amber-400/50 border-t-2 border-x border-amber-400/70 shadow-[0_0_45px_rgba(245,158,11,0.3)]',
            rim: 'bg-gradient-to-r from-transparent via-amber-300 to-transparent',
            numColor: 'text-amber-400/30',
            labelColor: 'text-amber-300',
            icon: '<i class="fas fa-crown text-amber-400 text-3xl sm:text-4xl absolute -top-11 animate-bounce drop-shadow-[0_0_20px_rgba(245,158,11,0.9)]"></i>'
        },
        { 
            rank: 3, 
            title: '3rd Place',
            placeholder: '3rd Place Open',
            height: 'h-28 sm:h-36', 
            ring: 'ring-4 ring-amber-700/80 shadow-[0_0_25px_rgba(217,119,6,0.4)]', 
            border: 'border-amber-600', 
            badgeBg: 'bg-gradient-to-br from-amber-600 via-amber-700 to-amber-900 text-amber-100',
            pedestalBg: 'bg-gradient-to-t from-amber-950/80 via-amber-800/30 to-amber-700/40 border-t-2 border-x border-amber-600/50 shadow-[0_0_30px_rgba(217,119,6,0.15)]',
            rim: 'bg-gradient-to-r from-transparent via-amber-500 to-transparent',
            numColor: 'text-amber-700/30',
            labelColor: 'text-amber-500',
            icon: '<i class="fas fa-award text-amber-600 text-2xl absolute -top-8 drop-shadow-[0_0_12px_rgba(217,119,6,0.7)]"></i>'
        }
    ];

    let html = '';
    orderedTop3.forEach((item, idx) => {
        const pos = positions[idx];
        
        if (!item) {
            html += `
            <div class="w-1/3 flex flex-col items-center justify-end relative px-1 max-w-[220px]">
                <div class="relative mb-3 flex flex-col items-center">
                    <div class="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-dashed border-white/20 bg-white/[0.02] flex flex-col items-center justify-center text-gray-500 backdrop-blur-sm shadow-inner">
                        <i class="fas fa-lock text-gray-600 text-sm mb-1"></i>
                        <span class="text-[9px] text-gray-500 font-bold">Open</span>
                    </div>
                    <div class="absolute -bottom-2.5 w-7 h-7 rounded-full bg-black/80 border border-white/20 flex items-center justify-center text-xs font-black text-gray-500 font-mono shadow">
                        ${pos.rank}
                    </div>
                </div>
                
                <span class="text-xs text-gray-500 font-bold mb-1 truncate w-full text-center">${pos.placeholder}</span>
                <span class="text-[10px] text-gray-600 mb-3 bg-white/5 px-2.5 py-0.5 rounded-full border border-white/5 font-semibold">Up for Grabs</span>

                <div class="w-full ${pos.height} bg-gradient-to-t from-white/[0.01] to-white/[0.04] rounded-t-3xl relative flex flex-col items-center justify-start pt-4 border-t border-x border-white/10 border-dashed backdrop-blur-sm">
                    <span class="text-3xl sm:text-5xl font-black text-white/5 font-mono select-none">${pos.rank}</span>
                </div>
            </div>
            `;
            return;
        }

        const points = currentType === 'students' ? (item.total_xp || 0) : (item.average_score || 0);
        const totalTeamPoints = currentType === 'teams' ? (item.total_score || 0) : 0;
        const name = currentType === 'students' ? (item.full_name || 'Student') : (item.name || 'Squad');
        const avatar = currentType === 'students' ? resolveImageUrl(item.avatar_url, 'user') : resolveImageUrl(item.logo_url, 'team');

        let roleBadge = '';
        if (currentType === 'students') {
            const isLeader = item.role === 'leader';
            roleBadge = isLeader 
                ? `<div class="bg-purple-500/20 text-purple-300 border border-purple-500/40 px-2 py-0.5 rounded-full text-[9px] font-bold mb-2 w-fit shadow-sm flex items-center gap-1"><i class="fas fa-crown text-[8px]"></i><span>Leader</span></div>`
                : `<div class="bg-gray-500/20 text-gray-300 border border-gray-500/30 px-2 py-0.5 rounded-full text-[9px] font-bold mb-2 w-fit shadow-sm flex items-center gap-1"><i class="fas fa-user-graduate text-[8px]"></i><span>Student</span></div>`;
        } else {
            const mCount = item.member_count || 0;
            const maxCap = normalizeTeamMaxMembers(item.max_members);
            roleBadge = `<div class="bg-teal-500/15 text-teal-300 border border-teal-500/30 px-2 py-0.5 rounded-full text-[9px] font-bold mb-2 w-fit shadow-sm flex items-center gap-1"><i class="fas fa-users text-[8px]"></i><span>${mCount}/${maxCap} · Total ${totalTeamPoints.toLocaleString()}</span></div>`;
        }

        const avatarSize = pos.rank === 1 ? 'w-20 h-20 sm:w-28 sm:h-28' : 'w-16 h-16 sm:w-22 sm:h-22';
        const badgeSize = pos.rank === 1 ? 'w-9 h-9 sm:w-11 sm:h-11 text-sm sm:text-base' : 'w-8 h-8 sm:w-9 sm:h-9 text-xs sm:text-sm';

        html += `
        <div class="w-1/3 flex flex-col items-center justify-end relative group px-1 max-w-[240px]">
            <div class="relative mb-3 flex flex-col items-center">
                ${pos.icon}
                <div class="${avatarSize} rounded-full p-1 ${pos.ring} relative z-10 transform group-hover:scale-105 transition-all duration-300 bg-black">
                    <img src="${avatar}" class="w-full h-full rounded-full object-cover border-2 ${pos.border}">
                </div>
                <div class="absolute -bottom-3 ${badgeSize} rounded-full ${pos.badgeBg} border-2 border-black flex items-center justify-center z-20 shadow-xl font-black font-mono">
                    ${pos.rank}
                </div>
            </div>
            
            <h4 class="text-white font-bold text-xs sm:text-base text-center truncate w-full px-2 mb-1 drop-shadow-md group-hover:text-amber-400 transition-colors" title="${name}">${name}</h4>
            ${roleBadge}
            <div class="flex items-center gap-1 bg-black/70 px-3 py-1 rounded-full border border-amber-500/30 shadow-[0_0_15px_rgba(245,158,11,0.2)] mb-3">
                <i class="fas fa-bolt text-amber-400 text-[10px]"></i>
                <span class="text-xs sm:text-sm font-mono font-black text-amber-400">${points} ${currentType === 'teams' ? 'Avg XP' : 'XP'}</span>
            </div>

            <div class="w-full ${pos.height} ${pos.pedestalBg} rounded-t-3xl relative flex flex-col items-center justify-start pt-4 backdrop-blur-md overflow-hidden">
                <div class="w-full h-1.5 ${pos.rim} absolute top-0"></div>
                <span class="text-4xl sm:text-6xl font-black ${pos.numColor} font-mono select-none drop-shadow">${pos.rank}</span>
                <span class="text-[10px] sm:text-xs font-black tracking-widest ${pos.labelColor} uppercase mt-1 select-none">${pos.title}</span>
            </div>
        </div>
        `;
    });

    container.innerHTML = html;
}

// ==========================================
// 7. STICKY BAR UPDATE
// ==========================================
function updateStickyBar(rankIndex, items) {
    const stickyBar = document.getElementById('sticky-user-rank');
    if (!stickyBar) return;

    if (rankIndex !== -1 && rankIndex > 3) {
        const myItem = items[rankIndex - 1];
        const nextTarget = items[rankIndex - 2];
        const myPoints = currentType === 'students' ? (myItem.total_xp || 0) : (myItem.average_score || 0);
        const targetPoints = currentType === 'students' ? (nextTarget.total_xp || 0) : (nextTarget.average_score || 0);
        const diff = Math.max(1, targetPoints - myPoints + 1);

        document.getElementById('sticky-rank-num').innerText = `#${rankIndex}`;
        document.getElementById('sticky-points').innerText = `${myPoints} ${currentType === 'teams' ? 'Avg XP' : 'XP'}`;
        document.getElementById('sticky-diff-text').innerText = `You need ${diff} ${currentType === 'teams' ? 'Avg XP' : 'XP'} to climb 1 rank!`;
        
        stickyBar.classList.remove('translate-y-[200%]');
    } else {
        stickyBar.classList.add('translate-y-[200%]');
    }
}

// ==========================================
// 8. GLOBAL WINDOW FUNCTIONS (EVENTS)
// ==========================================
window.switchLeaderboardType = (type) => {
    currentType = type;
    const btnS = document.getElementById('tab-students');
    const btnT = document.getElementById('tab-teams');
    const searchInput = document.getElementById('leaderboard-search');
    if(searchInput) searchInput.value = '';
    
    if (type === 'students') {
        btnS.className = "flex-1 sm:flex-none px-4 sm:px-7 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all bg-b-primary text-[#0D0D0D] shadow-lg flex items-center justify-center gap-2";
        btnT.className = "flex-1 sm:flex-none px-4 sm:px-7 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold text-gray-400 hover:text-white transition-all flex items-center justify-center gap-2";
    } else {
        btnT.className = "flex-1 sm:flex-none px-4 sm:px-7 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-all bg-b-primary text-[#0D0D0D] shadow-lg flex items-center justify-center gap-2";
        btnS.className = "flex-1 sm:flex-none px-4 sm:px-7 py-2 sm:py-2.5 rounded-lg text-xs sm:text-sm font-bold text-gray-400 hover:text-white transition-all flex items-center justify-center gap-2";
    }
    window.fetchAndRenderLeaderboard();
};

window.switchLeaderboardScope = (scope) => {
    currentScope = scope === 'university' ? 'university' : 'global';
    const searchInput = document.getElementById('leaderboard-search');
    if(searchInput) searchInput.value = '';

    document.querySelectorAll('.scope-btn').forEach(btn => {
        btn.className = "scope-btn flex-1 sm:flex-none justify-center whitespace-nowrap px-4 py-2 rounded-lg text-xs font-bold text-gray-400 hover:text-white hover:bg-white/5 border border-transparent transition-all flex items-center gap-1.5";
    });
    
    const activeBtn = document.getElementById(`scope-${currentScope}`);
    if (activeBtn) activeBtn.className = "scope-btn flex-1 sm:flex-none justify-center whitespace-nowrap px-4 py-2 rounded-lg text-xs font-bold bg-white/15 text-white border border-white/20 shadow-sm transition-all flex items-center gap-1.5";
    
    window.fetchAndRenderLeaderboard();
};

// ==========================================
// 9. UTILS
// ==========================================
function resolveImageUrl(url, type = 'course') {
    try {
        if (!url || url.trim() === "" || url === "null" || url === "undefined") {
            return '../assets/icons/zdc-icon-192.png';
        }
        if (url.includes('drive.google.com') || url.includes('drive.usercontent.google.com')) {
            const idMatch = url.match(/\/d\/([-\w]{25,})/) || url.match(/id=([-\w]{25,})/);
            if (idMatch && idMatch[1]) {
                // 💡 استخدام السيرفر البديل والرسمي من جوجل المخصص لعرض الصور لتفادي 403
                return `https://lh3.googleusercontent.com/d/${idMatch[1]}`;
            }
        }
        if (url.includes('dropbox.com')) {
            return url.replace('?dl=0', '?raw=1');
        }
    } catch(e) {}
    return url;
}

function getRankDataForMember(points) {
    if (!RANKS_DATA || RANKS_DATA.length === 0) {
        return { title: 'Trainee', color: 'text-gray-400 bg-gray-400/10', icon: 'fa-star' };
    }
    
    let rank = RANKS_DATA[0];
    for (let i = 0; i < RANKS_DATA.length; i++) {
        if (points >= RANKS_DATA[i].points_required) rank = RANKS_DATA[i];
        else break;
    }
    return rank;
}

function getRankDataForTeam(points) {
    return getTeamRankObject(points, TEAM_RANKS_DATA);
}