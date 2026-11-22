import { supabase, shouldSuppressFetchError, formatErrorMessage } from './supabase-config.js';
import { TEAM_RANKS_DATA } from './team-badges-data.js';
import { buildTeamMemberStatsMap, enrichTeamWithAverageMetrics, getTeamRankObject } from './team-scoring-core.js';

const getTeamBadgeUrl = (level) => new URL(`../assets/team-badge/lv${level}.png?v=zdc3`, import.meta.url).href;
const FALLBACK_ICON_URL = new URL('../assets/icons/zdc-icon-192.png', import.meta.url).href;

// ==========================================
// 1. INJECT STYLES (إذا لم تكن محقونة مسبقاً)
// ==========================================
const style = document.createElement('style');
style.innerHTML = `
    @keyframes float-slow {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-10px); }
    }
    .card-spotlight {
        background: radial-gradient(
            600px circle at var(--mouse-x) var(--mouse-y),
            rgba(255, 255, 255, 0.06),
            transparent 40%
        );
    }
`;
document.head.appendChild(style);

// ==========================================
// 2. MAIN TEAM BADGES UI RENDERER
// ==========================================
export async function initTeamBadgesSystem() {
    const container = document.getElementById('team-rank-container');
    if (!container) return; 

    // شاشة التحميل
    container.innerHTML = `
        <div class="flex flex-col items-center justify-center py-32 space-y-4">
            <div class="relative w-16 h-16">
                <div class="absolute inset-0 border-t-4 border-b-primary rounded-full animate-spin"></div>
                <div class="absolute inset-0 border-b-4 border-b-primary/30 rounded-full animate-pulse"></div>
            </div>
            <p class="text-gray-500 text-sm tracking-[0.2em]">LOADING SQUAD DATA...</p>
        </div>
    `;

    try {
        // 1. جلب بيانات المستخدم لمعرفة الـ Team ID
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) {
            container.innerHTML = `<div class="text-gray-400 text-center py-20 border border-white/10 rounded-xl bg-white/5">Sign in to view squad rank progression</div>`;
            return;
        }

        const { data: profile, error: dbError } = await supabase.from('profiles').select('team_id').eq('id', user.id).single();
        if (dbError) throw dbError;

        // 2. التحقق مما إذا كان الطالب في فريق أم لا
        if (!profile || !profile.team_id) {
            renderNoTeamState(container);
            return;
        }

        // 3. Fetch team score & team member XPs to compute Average Squad Score
        const [{ data: teamData, error: teamError }, { data: memberProfiles }] = await Promise.all([
            supabase.from('teams').select('*').eq('id', profile.team_id).single(),
            supabase.from('profiles').select('id, team_id, total_xp').eq('team_id', profile.team_id)
        ]);
        if (teamError) throw teamError;

        const statsMap = buildTeamMemberStatsMap(memberProfiles || []);
        const enrichedTeam = enrichTeamWithAverageMetrics(teamData, statsMap);

        const currentPoints = enrichedTeam?.average_score || 0;
        const teamName = enrichedTeam?.name || "Your Squad";

        const currentRank = getTeamRankObject(currentPoints, TEAM_RANKS_DATA);
        const currentRankIndex = Math.max(0, TEAM_RANKS_DATA.findIndex(r => r.key === currentRank.key));
        const nextRank = TEAM_RANKS_DATA[currentRankIndex + 1] || null;

        renderTeamCinematicPage(container, currentRank, nextRank, currentPoints, teamName, enrichedTeam);
        initTeamVisualEffects();

    } catch (error) {
        if (!shouldSuppressFetchError(error)) {
            console.error("Team Badges Error:", formatErrorMessage(error));
            container.innerHTML = `<div class="text-red-500 text-center py-20 border border-red-500/20 rounded-xl bg-red-900/10">Failed to load squad rank data</div>`;
        }
    }
}

window.loadTeamRankSystem = initTeamBadgesSystem;

// ==========================================
// 3. RENDER NO TEAM STATE
// ==========================================
function renderNoTeamState(container) {
    container.innerHTML = `
        <div class="flex flex-col items-center justify-center py-20 px-4 text-center min-h-[60vh] animate-fade-in">
            <div class="w-28 h-28 bg-b-surface border border-b-border rounded-2xl flex items-center justify-center mb-8 shadow-2xl relative">
                <i class="fas fa-users-slash text-4xl text-b-muted" aria-hidden="true"></i>
            </div>
            <h2 class="font-display text-3xl md:text-4xl font-black text-b-primary mb-4">You Are Not in a Squad Yet</h2>
            <p class="text-b-muted mb-10 max-w-lg leading-relaxed text-base md:text-lg">
                Squad progression is powered by teamwork and shared XP.<br>Join an existing squad or form your own to unlock collective ZDC shields.
            </p>
            <button type="button" onclick="window.switchTab('squad')" class="bg-b-primary hover:bg-white text-b-bg px-8 py-3.5 rounded-xl font-display font-bold text-base transition-all transform hover:-translate-y-0.5 flex items-center gap-3">
                <i class="fas fa-compass" aria-hidden="true"></i> Go to Squad Hub
            </button>
        </div>
    `;
}

// ==========================================
// 4. RENDER TEAM PAGE (HERO + GRID)
// ==========================================
export function renderTeamCinematicPage(container, currentRank, nextRank, points, teamName, teamMeta = null) {
    let progressPercent = 100;
    let pointsNeeded = 0;
    
    if (nextRank) {
        const range = nextRank.points_required - currentRank.points_required;
        const gained = points - currentRank.points_required;
        progressPercent = Math.min(100, Math.max(0, (gained / range) * 100));
        pointsNeeded = nextRank.points_required - points;
    }

    const totalScore = teamMeta?.total_score ?? points;
    const contributorCount = teamMeta?.contributor_count ?? 0;
    const memberCount = teamMeta?.member_count ?? 0;
    const maxMembers = teamMeta?.max_members ?? 5;

    const currentImgUrl = getTeamBadgeUrl(currentRank.level);
    const unlockedCount = TEAM_RANKS_DATA.filter((r) => points >= r.points_required).length;

    const badgesGridHtml = TEAM_RANKS_DATA.map((rank) => {
        const isUnlocked = points >= rank.points_required;
        const hexColor = rank.stage_color || '#EFECE6';
        const badgeUrl = getTeamBadgeUrl(rank.level);

        const stateStyle = isUnlocked 
            ? `border-color: ${hexColor}66; box-shadow: 0 12px 32px -12px rgba(0,0,0,0.85), inset 0 1px 0 ${hexColor}26; background-color: #161616;` 
            : `border-color: #262626; background-color: #111111;`;

        const imgStyle = isUnlocked 
            ? `filter: drop-shadow(0 8px 18px rgba(0,0,0,0.65));` 
            : `filter: brightness(0.72) contrast(0.95); opacity: 0.62;`;

        return `
            <button type="button" onclick="window.openTeamBadgeModal('${rank.key}', ${points})"
                 aria-label="${rank.title} — Squad Tier ${rank.level} (${isUnlocked ? 'Unlocked' : 'Locked'}, ${rank.points_required.toLocaleString()} Avg XP)"
                 class="relative w-full text-center p-5 rounded-2xl border cursor-pointer transition-all duration-300 transform hover:-translate-y-1.5 hover:border-b-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary group overflow-hidden"
                 style="${stateStyle}">
                 
                ${isUnlocked ? `<div class="absolute inset-0 opacity-[0.07] pointer-events-none" style="background: radial-gradient(circle at 50% 25%, ${hexColor}, transparent 72%);"></div>` : ''}

                <div class="w-24 h-24 mx-auto mb-4 rounded-2xl flex items-center justify-center transition-transform duration-500 group-hover:scale-105 relative bg-[#0A0A0A] overflow-hidden"
                     style="border: 1.5px solid ${isUnlocked ? hexColor + '99' : '#2E2E2E'};">
                    <img src="${badgeUrl}" loading="lazy" decoding="async" alt="${rank.title} ZDC Squad Shield" class="w-full h-full object-cover relative z-10 transition-all duration-300 group-hover:opacity-100 group-hover:brightness-100" style="${imgStyle}" onerror="this.onerror=null; this.src='${FALLBACK_ICON_URL}'">
                </div>

                <div class="text-[10px] font-mono tracking-[0.2em] uppercase mb-1 ${isUnlocked ? 'text-b-muted' : 'text-b-dim'}">
                    SQ.${String(rank.level).padStart(2, '0')} · ${rank.stage_name}
                </div>
                <h3 class="font-display font-bold text-center text-sm mb-2.5 truncate ${isUnlocked ? 'text-b-primary' : 'text-b-muted group-hover:text-b-primary'} transition-colors">${rank.title}</h3>
                <div class="text-center">
                    <span class="inline-block text-xs font-mono tabular-nums px-3 py-1 rounded-lg border" 
                          style="background: ${isUnlocked ? hexColor + '16' : '#1A1A1A'}; color: ${isUnlocked ? hexColor : '#8E8E8E'}; border-color: ${isUnlocked ? hexColor + '40' : '#2E2E2E'}">
                        ${rank.points_required.toLocaleString()} Avg XP
                    </span>
                </div>

                <div class="absolute top-3 right-3 w-7 h-7 rounded-lg flex items-center justify-center text-[11px]"
                     style="background: ${isUnlocked ? hexColor + '1A' : '#161616'}; border: 1px solid ${isUnlocked ? hexColor + '50' : '#2E2E2E'}; color: ${isUnlocked ? hexColor : '#7A7A7A'};">
                    <i class="fas ${isUnlocked ? 'fa-check' : 'fa-lock'}" aria-hidden="true"></i>
                </div>
            </button>
        `;
    }).join('');

    container.innerHTML = `
        <header class="flex justify-between items-center mb-8">
            <div>
                <h2 class="font-display text-3xl font-black text-b-primary mb-2">Squad Journey <span class="text-b-muted font-semibold">(${teamName})</span></h2>
                <p class="text-b-muted">Ranked fairly by average XP per contributing member across your squad (${memberCount}/${maxMembers} seats).</p>
            </div>
        </header>

        <div class="relative w-full mb-16 perspective-1000 group overflow-hidden rounded-3xl">
            <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full blur-[120px] opacity-[0.07] pointer-events-none transition-opacity duration-700 group-hover:opacity-[0.12]" style="background-color: ${currentRank.stage_color}"></div>
            
            <div id="team-hero-card" class="relative bg-b-surface/90 border border-b-border backdrop-blur-xl rounded-3xl p-8 md:p-10 overflow-hidden shadow-2xl transition-transform duration-100 ease-out">
                <div class="card-spotlight absolute inset-0 pointer-events-none z-20"></div>

                <div class="relative z-30 flex flex-col items-center">
                    <button type="button" id="team-hero-badge" aria-label="Inspect ${currentRank.title} Squad Shield" class="relative w-52 h-52 md:w-60 md:h-60 mb-8 transition-transform duration-200 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-b-primary rounded-3xl" onclick="window.openTeamBadgeModal('${currentRank.key}', ${points})" style="animation: float-slow 6s ease-in-out infinite;">
                        <div class="absolute inset-0 rounded-3xl blur-2xl opacity-25" style="background-color: ${currentRank.stage_color}"></div>
                        <div class="relative w-full h-full rounded-3xl overflow-hidden border-2 shadow-2xl bg-[#0A0A0A]" style="border-color: ${currentRank.stage_color}B3">
                            <img src="${currentImgUrl}" class="w-full h-full object-cover" alt="${currentRank.title} ZDC Squad Shield" onerror="this.onerror=null; this.src='${FALLBACK_ICON_URL}'">
                        </div>
                    </button>

                    <div class="text-center space-y-3 mb-8">
                        <div class="inline-flex items-center gap-2 px-3.5 py-1 rounded-md bg-b-bg/80 border border-b-border text-[11px] font-mono tracking-[0.2em] uppercase text-b-muted">
                            SQ.${String(currentRank.level).padStart(2, '0')} · ${currentRank.stage_name} · ${currentRank.rarity}
                        </div>
                        <h1 class="font-display text-4xl md:text-6xl font-black text-b-primary tracking-tight uppercase">
                            ${currentRank.title}
                        </h1>
                        <p class="text-base md:text-lg text-b-muted max-w-xl mx-auto leading-relaxed">
                            "${currentRank.lore}"
                        </p>
                    </div>

                    <div class="w-full max-w-2xl bg-b-bg/80 border border-b-border rounded-2xl p-6 relative overflow-hidden group/stats hover:border-b-primary/30 transition-all">
                        <div class="flex flex-wrap justify-between items-end gap-3 mb-3">
                            <div>
                                <span class="block text-[11px] font-mono text-b-muted uppercase tracking-[0.16em] mb-1">Average Squad Score</span>
                                <span class="text-3xl font-black text-b-primary font-mono tabular-nums">${points.toLocaleString()} Avg XP</span>
                                <span class="block text-[11px] font-mono text-b-muted mt-1">Total: ${totalScore.toLocaleString()} XP ÷ ${contributorCount || 1} active contributor${contributorCount === 1 ? '' : 's'}</span>
                            </div>
                            <div class="text-right">
                                <span class="block text-[11px] font-mono text-b-muted uppercase tracking-[0.16em] mb-1">Next Squad Target</span>
                                <span class="text-base font-display font-bold" style="color: ${currentRank.stage_color}">
                                    ${nextRank ? nextRank.title : 'MAX RANK'}
                                </span>
                            </div>
                        </div>

                        <div class="h-2.5 bg-b-surface rounded-full overflow-hidden border border-b-border relative">
                            <div class="h-full transition-all duration-1000 ease-out relative" style="width: ${progressPercent}%; background: linear-gradient(to right, ${currentRank.stage_color}, #FFFFFF)"></div>
                        </div>
                        
                        <p class="text-xs text-b-muted mt-3 text-left font-mono tabular-nums">
                            ${nextRank ? `<span class="text-b-primary font-bold">${pointsNeeded.toLocaleString()}</span> Avg XP remaining for ${nextRank.title}` : 'Your squad stands at the summit of ZDC.'}
                        </p>
                    </div>
                </div>
            </div>
        </div>

        <div class="mt-10 pb-20">
            <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 border-b border-b-border pb-5">
                <div>
                    <span class="block text-[11px] font-mono uppercase tracking-[0.2em] text-b-muted mb-1">Collective Engineering Honor · 15 Tiers</span>
                    <h2 class="font-display text-2xl md:text-3xl font-black text-b-primary tracking-tight">Squad Rank Tiers</h2>
                    <p class="text-sm text-b-muted mt-1">Your squad's unlocked ZDC fortresses and upcoming engineering milestones.</p>
                </div>
                <div class="text-xs font-mono tabular-nums text-b-muted bg-b-surface border border-b-border px-3.5 py-2 rounded-lg self-start sm:self-auto">
                    Unlocked: <span class="text-b-primary font-bold">${unlockedCount}</span> / ${TEAM_RANKS_DATA.length}
                </div>
            </div>
            <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                ${badgesGridHtml}
            </div>
        </div>
    `;
}

// ==========================================
// 5. TEAM BADGE DETAIL MODAL
// ==========================================
window.openTeamBadgeModal = (badgeKey, teamScore) => {
    const badge = TEAM_RANKS_DATA.find(b => b.key === badgeKey);
    if(!badge) return;

    let modal = document.getElementById('team-cinematic-badge-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'team-cinematic-badge-modal';
        modal.className = 'fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md hidden transition-opacity duration-300 p-4';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.add('hidden');
        });
        document.body.appendChild(modal);
    }

    const isUnlocked = teamScore >= badge.points_required;
    const pointsLeft = badge.points_required - teamScore;
    const progressPercent = isUnlocked ? 100 : Math.min(100, Math.max(0, (teamScore / (badge.points_required || 1)) * 100));
    
    const hexColor = badge.stage_color || '#EFECE6';
    const badgeImgUrl = getTeamBadgeUrl(badge.level);
    
    modal.innerHTML = `
        <div role="dialog" aria-modal="true" aria-label="${badge.title} Squad Shield Details" class="relative w-full max-w-sm md:max-w-md mx-auto rounded-3xl overflow-hidden shadow-2xl transform transition-all animate-slideUp" 
             style="background: #141414; border: 1px solid ${isUnlocked ? hexColor + '55' : '#2E2E2E'};">
            
            <div class="absolute top-0 left-0 w-full h-36 opacity-15 pointer-events-none" 
                 style="background: radial-gradient(ellipse at top, ${hexColor}, transparent 70%);"></div>

            <button type="button" aria-label="Close squad badge modal" onclick="document.getElementById('team-cinematic-badge-modal').classList.add('hidden')" 
                    class="absolute top-4 right-4 text-b-muted hover:text-b-primary bg-b-bg/80 hover:bg-b-surface w-9 h-9 rounded-lg flex items-center justify-center transition-colors z-10 border border-b-border">
                <i class="fas fa-times text-base" aria-hidden="true"></i>
            </button>

            <div class="p-7 md:p-8 text-center relative z-0 mt-2">
                <div class="w-44 h-44 mx-auto mb-5 rounded-2xl flex items-center justify-center shadow-2xl transition-all duration-500 relative overflow-hidden bg-[#0A0A0A]"
                     style="border: 1.5px solid ${isUnlocked ? hexColor : '#2E2E2E'};">
                    <img src="${badgeImgUrl}" alt="${badge.title} ZDC Squad Shield" class="w-full h-full object-cover relative z-10" style="${!isUnlocked ? 'filter: brightness(0.76); opacity: 0.78;' : ''}" onerror="this.onerror=null; this.src='${FALLBACK_ICON_URL}'">
                </div>

                <div class="text-[11px] font-mono tracking-[0.2em] uppercase text-b-muted mb-1">
                    SQ.${String(badge.level).padStart(2, '0')} · ${badge.stage_name} · ${badge.rarity}
                </div>
                <h2 class="font-display text-3xl font-black text-b-primary mb-5 tracking-tight">${badge.title}</h2>

                <div class="bg-b-bg/80 rounded-xl p-4 border border-b-border mb-5 text-left space-y-2">
                    <p class="text-b-muted text-xs italic leading-relaxed">"${badge.lore}"</p>
                    <p class="text-b-primary/90 text-sm leading-relaxed">${badge.description}</p>
                </div>

                <div class="bg-b-bg/80 rounded-2xl p-5 border border-b-border">
                    <div class="flex justify-between text-xs font-mono tabular-nums mb-3">
                        <span class="text-b-muted">SQUAD XP <strong class="text-b-primary text-sm ml-1">${teamScore.toLocaleString()}</strong></span>
                        <span class="text-b-muted">REQUIRED <strong class="text-b-primary text-sm ml-1">${badge.points_required.toLocaleString()}</strong></span>
                    </div>
                    
                    <div class="w-full h-2.5 bg-b-surface rounded-full overflow-hidden border border-b-border mb-3.5 relative">
                        <div class="absolute top-0 left-0 h-full rounded-full transition-all duration-1000 ease-out" 
                             style="width: ${progressPercent}%; background: ${hexColor};"></div>
                    </div>

                    ${isUnlocked 
                        ? `<div class="text-sm font-mono font-bold tracking-wide uppercase flex items-center justify-center gap-2" style="color: ${hexColor};"><i class="fas fa-crown" aria-hidden="true"></i> Squad Shield Unlocked</div>`
                        : `<div class="text-b-muted text-xs font-mono tabular-nums flex items-center justify-center gap-2"><i class="fas fa-lock text-[11px]" aria-hidden="true"></i> <span class="text-b-primary font-bold">${pointsLeft.toLocaleString()}</span> XP remaining to unlock</div>`
                    }
                </div>
            </div>
        </div>
    `;
    
    modal.classList.remove('hidden');
};

// ==========================================
// 6. VISUAL EFFECTS (Tilt Effect)
// ==========================================
function initTeamVisualEffects() {
    const card = document.getElementById('team-hero-card');
    const badge = document.getElementById('team-hero-badge');

    if (card) {
        card.addEventListener('mousemove', (e) => {
            const rect = card.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;

            card.style.setProperty('--mouse-x', `${x}px`);
            card.style.setProperty('--mouse-y', `${y}px`);

            if(badge) {
                const centerX = rect.width / 2;
                const centerY = rect.height / 2;
                const rotateX = ((y - centerY) / centerY) * -10;
                const rotateY = ((x - centerX) / centerX) * 10;
                badge.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(1.05)`;
            }
        });

        card.addEventListener('mouseleave', () => {
            if(badge) badge.style.transform = 'perspective(1000px) rotateX(0) rotateY(0) scale(1)';
        });
    }
}