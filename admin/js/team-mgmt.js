import { supabase } from '../../js/supabase-config.js';
import {
    DEFAULT_TEAM_MAX_MEMBERS,
    normalizeTeamMaxMembers,
    isTeamFull,
    buildTeamMemberStatsMap,
    enrichTeamWithAverageMetrics,
    compareTeamsByAverage,
    computeTeamAverageMetrics
} from '../../js/team-scoring-core.js';

// ==========================================
// 🚀 UNIFIED TEAM MANAGEMENT CONTROLLER
// ==========================================

let allTeams = [];
let lastFilteredTeams = [];
let teamRequestsData = [];
let teamInvitationsData = [];
let teamActivitiesData = [];
let tracksMap = {};
let tracksList = [];
let coursesList = [];
let profilesList = [];
let projectsList = [];
let quizzesList = [];
let selectedTeam = null;

// Initialize when tab is opened
window.initTeamMgmt = async () => {
    setupSubtabs();
    setupDetailTabs();
    
    // Load initial lookup lists
    await loadInitialLookups();
    
    // Fetch and render teams first (default view)
    await window.fetchTeams();
};

// 1. Setup Navigation Event Listeners
function setupSubtabs() {
    const btns = document.querySelectorAll('.teams-nav-btn');
    const panes = document.querySelectorAll('.teams-subtab-content');
    
    btns.forEach(btn => {
        // Remove existing listeners to avoid duplicates
        const newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);
        
        newBtn.addEventListener('click', () => {
            const target = newBtn.getAttribute('data-subtab');
            
            // Toggle active classes
            document.querySelectorAll('.teams-nav-btn').forEach(b => {
                b.classList.remove('bg-white/10', 'text-white', 'active');
                b.classList.add('text-gray-400', 'hover:bg-white/5', 'hover:text-white');
            });
            document.querySelectorAll('.teams-subtab-content').forEach(p => p.classList.add('hidden'));
            
            newBtn.classList.add('bg-white/10', 'text-white', 'active');
            newBtn.classList.remove('text-gray-400', 'hover:bg-white/5', 'hover:text-white');
            
            const pane = document.getElementById(`subtab-${target}`);
            if (pane) pane.classList.remove('hidden');
            
            // Load specific data
            if (target === 'teams') {
                window.fetchTeams();
            } else if (target === 'team-requests') {
                window.fetchTeamRequests();
            } else if (target === 'team-invitations') {
                window.fetchTeamInvitations();
            } else if (target === 'team-activity') {
                window.fetchTeamActivities();
            }
        });
    });
}

function setupDetailTabs() {
    const btns = document.querySelectorAll('.td-nav-btn');
    btns.forEach(btn => {
        const newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);
        
        newBtn.addEventListener('click', () => {
            const targetTab = newBtn.getAttribute('data-tab');
            
            document.querySelectorAll('.td-nav-btn').forEach(b => {
                b.classList.remove('bg-white/5', 'text-teal-400', 'border-l-2', 'border-teal-500', 'active');
                b.classList.add('text-gray-400', 'hover:bg-white/5', 'hover:text-white');
            });
            document.querySelectorAll('.td-pane').forEach(p => p.classList.add('hidden'));
            
            newBtn.classList.add('bg-white/5', 'text-teal-400', 'border-l-2', 'border-teal-500', 'active');
            newBtn.classList.remove('text-gray-400', 'hover:bg-white/5', 'hover:text-white');
            
            const pane = document.getElementById(`td-pane-${targetTab}`);
            if (pane) pane.classList.remove('hidden');
            
            // Load detail subtab data
            loadTeamDetailTabContent(targetTab);
        });
    });
}

// 2. Load Lookups & System Data
async function loadInitialLookups() {
    try {
        const [tracksRes, coursesRes, profilesRes, projectsRes, quizzesRes] = await Promise.all([
            supabase.from('tracks').select('*').order('name'),
            supabase.from('courses').select('*').order('title'),
            supabase.from('profiles').select('*'),
            supabase.from('projects').select('*'),
            supabase.from('quizzes').select('*')
        ]);
        
        tracksList = tracksRes.data || [];
        coursesList = coursesRes.data || [];
        profilesList = profilesRes.data || [];
        projectsList = projectsRes.data || [];
        quizzesList = quizzesRes.data || [];
        
        tracksMap = {};
        tracksList.forEach(t => tracksMap[t.id] = t.name);
        
        // Populate track dropdown filters and modals
        populateTrackDropdowns();
    } catch (err) {
        console.error("Error loading lookups:", err);
    }
}

function populateTrackDropdowns() {
    const editTrackSelect = document.getElementById('edit-team-track');
    const filterTrackSelect = document.getElementById('teams-track-filter');
    
    if (editTrackSelect) {
        editTrackSelect.innerHTML = tracksList.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
    }
    if (filterTrackSelect) {
        filterTrackSelect.innerHTML = '<option value="all">All Tracks</option>' + 
            tracksList.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
    }
}

// 3. Imgur Helper
function resolveImageUrl(url) {
    if (!url) return `https://ui-avatars.com/api/?name=Team&background=222222&color=EFECE6&size=100`;
    return url;
}

// ==========================================
// 🚀 TAB 1: TEAMS MANAGER
// ==========================================

function refreshEnrichedTeams() {
    const memberStatsMap = buildTeamMemberStatsMap(profilesList);
    allTeams = (allTeams || []).map(t => enrichTeamWithAverageMetrics(t, memberStatsMap));
}

window.fetchTeams = async () => {
    const tbody = document.getElementById('teams-table-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-2xl"></i></td></tr>`;
    
    try {
        const [{ data, error }, { data: profs }] = await Promise.all([
            supabase
                .from('teams')
                .select('*, leader:profiles!teams_leader_id_fkey(id, full_name, email)')
                .order('created_at', { ascending: false }),
            supabase.from('profiles').select('*')
        ]);
            
        if (error) throw error;
        
        if (profs) profilesList = profs;
        const memberStatsMap = buildTeamMemberStatsMap(profilesList);
        allTeams = (data || []).map(t => enrichTeamWithAverageMetrics(t, memberStatsMap));
        
        updateTeamOverviewStats();
        populateUniDropdownFilter();
        window.filterTeams();
    } catch (err) {
        console.error("Fetch Teams Error:", err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="p-10 text-center text-red-500">An error occurred while fetching teams data.</td></tr>`;
    }
};

function updateTeamOverviewStats() {
    const totalTeams = allTeams.length;
    const activeTeams = allTeams.filter(t => t.status !== 'frozen').length;
    const frozenTeams = allTeams.filter(t => t.status === 'frozen').length;
    const totalMembers = profilesList.filter(p => p.team_id !== null).length;
    
    setText('stat-total-teams-count', totalTeams);
    setText('stat-active-teams-count', activeTeams);
    setText('stat-frozen-teams-count', frozenTeams);
    setText('stat-team-members-count', totalMembers);
}

function populateUniDropdownFilter() {
    const select = document.getElementById('teams-uni-filter');
    if (!select) return;
    
    const unis = [...new Set(allTeams.map(t => t.university).filter(Boolean))];
    select.innerHTML = '<option value="all">All Universities</option>' + 
        unis.map(u => `<option value="${u}">${u}</option>`).join('');
}

window.filterTeams = () => {
    const search = (document.getElementById('teams-search')?.value || '').toLowerCase().trim();
    const uni = document.getElementById('teams-uni-filter')?.value || 'all';
    const track = document.getElementById('teams-track-filter')?.value || 'all';
    const status = document.getElementById('teams-status-filter')?.value || 'all';
    
    const filtered = allTeams
        .filter(t => {
            const leaderName = t.leader?.full_name || '';
            const matchSearch = t.name.toLowerCase().includes(search) || 
                                leaderName.toLowerCase().includes(search) || 
                                t.id.toLowerCase().includes(search);
                                
            const matchUni = uni === 'all' || t.university === uni;
            const matchTrack = track === 'all' || t.specialization === track;
            
            const isFrozen = t.status === 'frozen';
            const matchStatus = status === 'all' || 
                                (status === 'frozen' && isFrozen) || 
                                (status === 'active' && !isFrozen);
                                
            return matchSearch && matchUni && matchTrack && matchStatus;
        })
        .sort(compareTeamsByAverage);
    
    lastFilteredTeams = filtered;
    renderTeamsTable(filtered);
};

function renderTeamsTable(data) {
    const tbody = document.getElementById('teams-table-body');
    const mobileCards = document.getElementById('teams-mobile-cards');
    if (!tbody && !mobileCards) return;
    
    if (data.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="p-10 text-center text-gray-500">No teams match the search criteria.</td></tr>`;
        if (mobileCards) mobileCards.innerHTML = `<div class="p-8 text-center text-gray-500 bg-b-surface border border-white/5 rounded-2xl text-xs">No teams match the search criteria.</div>`;
        return;
    }
    
    const rows = data.map((t, idx) => {
        const logo = resolveImageUrl(t.logo_url);
        const leaderName = t.leader?.full_name || 'No Leader';
        const teamMembers = profilesList.filter(p => p.team_id === t.id);
        const metrics = computeTeamAverageMetrics({
            totalScore: t.total_score || 0,
            memberCount: teamMembers.length,
            memberXps: teamMembers.map(m => m.total_xp || 0),
            maxMembers: t.max_members
        });
        const membersCount = metrics.memberCount;
        const maxMembers = metrics.maxMembers;
        const avgScore = metrics.averageScore;
        const totalScore = metrics.totalScore;
        const contributorCount = metrics.contributorCount;
        const fullCap = isTeamFull(membersCount, maxMembers);
        const capClass = fullCap ? 'text-amber-400' : 'text-teal-400';
        const createdDate = new Date(t.created_at).toLocaleDateString('en-US');
        
        // Count active courses and tasks
        const coursesCount = Array.isArray(t.courses_plan) ? t.courses_plan.length : 0;
        const tasksCount = Array.isArray(t.weekly_tasks) ? t.weekly_tasks.length : 0;
        
        const isFrozen = t.status === 'frozen';
        const statusBadge = isFrozen ? 
            `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 border border-red-500/20 text-red-400">Frozen</span>` :
            `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 border border-green-500/20 text-green-400">Active</span>`;
            
        // Permission checks
        const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
        const isAdminOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
        const canEditTeam = can('teams:edit') || can('manage_requests') || isAdminOwner;
        const canFreezeTeam = can('teams:freeze') || can('manage_requests') || isAdminOwner;
        const canChangeLeader = can('leaders:change_team') || canEditTeam || isAdminOwner;
        const showDeleteBtn = can('teams:delete') || isAdminOwner;
        
        let actionButtons = `
            <button onclick="window.openTeamDetails('${t.id}')" class="text-teal-400 hover:text-teal-300 p-1" title="View Details"><i class="fas fa-eye"></i></button>
        `;
        if (canEditTeam) {
            actionButtons += `<button onclick="window.openEditTeamModalDirect('${t.id}')" class="text-blue-400 hover:text-blue-300 p-1" title="Edit Details &amp; Capacity"><i class="fas fa-edit"></i></button>`;
        }
        if (canChangeLeader || canEditTeam) {
            actionButtons += `<button onclick="window.openManageMembersModalDirect('${t.id}')" class="text-teal-400 hover:text-teal-300 p-1" title="Manage Members"><i class="fas fa-users-gear"></i></button>`;
        }
        
        if (canFreezeTeam) {
            if (isFrozen) {
                actionButtons += `<button onclick="window.toggleTeamFreezeStatusDirect('${t.id}', 'active')" class="text-green-500 hover:text-green-400 p-1" title="Activate Team"><i class="fas fa-play"></i></button>`;
            } else {
                actionButtons += `<button onclick="window.toggleTeamFreezeStatusDirect('${t.id}', 'frozen')" class="text-red-500 hover:text-red-400 p-1" title="Freeze Team"><i class="fas fa-pause"></i></button>`;
            }
        }
        
        if (showDeleteBtn) {
            actionButtons += `<button onclick="window.deleteTeamAccountDirect('${t.id}')" class="text-red-500 hover:text-red-400 p-1" title="Delete Team"><i class="fas fa-trash-can"></i></button>`;
        }
        
        return {
            tableRow: `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                <td class="px-2.5 py-3">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="text-[11px] font-mono text-gray-400 w-5 shrink-0">#${idx + 1}</span>
                        <img src="${logo}" class="w-7 h-7 rounded-lg object-cover border border-white/10 shrink-0" referrerPolicy="no-referrer">
                        <span class="font-bold text-white truncate max-w-[115px]" title="${t.name}">${t.name}</span>
                    </div>
                </td>
                <td class="px-2 py-3 text-center font-semibold text-gray-300 text-xs max-w-[100px] truncate" title="${leaderName}">${leaderName}</td>
                <td class="px-2 py-3 text-center text-gray-300 text-xs max-w-[95px] truncate" title="${t.university || '--'}">${t.university || '--'}</td>
                <td class="px-2 py-3 text-center font-mono font-bold text-xs whitespace-nowrap ${capClass}" title="Active members / Max capacity">${membersCount}/${maxMembers}</td>
                <td class="px-2 py-3 text-center text-teal-400 font-bold text-xs max-w-[88px] truncate" title="${tracksMap[t.specialization] || 'General Track'}">${tracksMap[t.specialization] || 'General'}</td>
                <td class="px-2 py-3 text-center whitespace-nowrap">
                    <div class="font-mono font-bold text-yellow-500 text-xs">${avgScore.toLocaleString()} Avg</div>
                    <div class="text-[10px] text-gray-400 font-mono">Tot: ${totalScore.toLocaleString()} · ${contributorCount}</div>
                </td>
                <td class="px-2 py-3 text-center font-semibold text-gray-300 text-xs whitespace-nowrap">${coursesCount} ${coursesCount === 1 ? 'course' : 'courses'}</td>
                <td class="px-2 py-3 text-center font-semibold text-gray-300 text-xs whitespace-nowrap">${tasksCount} ${tasksCount === 1 ? 'task' : 'tasks'}</td>
                <td class="px-2 py-3 text-center font-mono text-gray-400 text-[11px] whitespace-nowrap">${createdDate}</td>
                <td class="px-2 py-3 text-center whitespace-nowrap">${statusBadge}</td>
                <td class="px-2.5 py-3 text-right whitespace-nowrap"><div class="flex items-center justify-end gap-1">${actionButtons}</div></td>
            </tr>
            `,
            mobileCard: `
            <div class="bg-b-surface border border-white/10 rounded-2xl p-3.5 space-y-3 shadow-lg">
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <img src="${logo}" class="w-10 h-10 rounded-xl object-cover bg-black/50 border border-white/10 shrink-0" onerror="this.src='../../assets/icons/zdc-icon-192.png'">
                        <div class="min-w-0">
                            <h4 class="text-sm font-bold text-white truncate">#${idx + 1} · ${t.name}</h4>
                            <div class="text-[10px] text-gray-400 truncate flex items-center gap-2 mt-0.5">
                                <span><i class="fas fa-university text-teal-400/80 mr-1"></i>${t.university || 'Unspecified'}</span>
                                <span class="text-teal-400 font-semibold">• ${tracksMap[t.specialization] || 'General Track'}</span>
                            </div>
                        </div>
                    </div>
                    <div class="flex flex-col items-end gap-1 shrink-0">
                        ${statusBadge}
                        <span class="text-[11px] font-black text-yellow-500 font-mono">${avgScore.toLocaleString()} Avg XP</span>
                        <span class="text-[9px] text-gray-500 font-mono">Total: ${totalScore.toLocaleString()}</span>
                    </div>
                </div>

                <div class="grid grid-cols-3 gap-1.5 py-2 px-2.5 bg-black/40 border border-white/5 rounded-xl text-center">
                    <div>
                        <span class="text-[9px] text-gray-500 block">Leader</span>
                        <span class="text-xs font-bold text-gray-200 truncate block mt-0.5">${leaderName}</span>
                    </div>
                    <div>
                        <span class="text-[9px] text-gray-500 block">Members / Cap</span>
                        <span class="text-xs font-black font-mono ${capClass} block mt-0.5">${membersCount} / ${maxMembers}</span>
                    </div>
                    <div>
                        <span class="text-[9px] text-gray-500 block">Courses/Tasks</span>
                        <span class="text-xs font-bold text-purple-400 block mt-0.5">${coursesCount}/${tasksCount}</span>
                    </div>
                </div>

                <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-white/5">
                    <div class="flex items-center gap-1.5">
                        <button onclick="window.openTeamDetails('${t.id}')" class="px-2.5 py-1.5 bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/20 text-teal-300 rounded-lg text-xs font-bold transition-all flex items-center gap-1">
                            <i class="fas fa-eye text-[10px]"></i> Details
                        </button>
                        ${(canChangeLeader || canEditTeam) ? `<button onclick="window.openManageMembersModalDirect('${t.id}')" class="px-2.5 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 rounded-lg text-xs font-bold transition-all flex items-center gap-1">
                            <i class="fas fa-users-gear text-[10px]"></i> Members
                        </button>` : ''}
                    </div>
                    <div class="flex items-center gap-1">
                        ${canEditTeam ? `<button onclick="window.openEditTeamModalDirect('${t.id}')" class="p-1.5 text-blue-400 hover:bg-blue-500/10 rounded-lg text-xs" title="Edit"><i class="fas fa-edit"></i></button>` : ''}
                        ${canFreezeTeam ? (isFrozen ? 
                            `<button onclick="window.toggleTeamFreezeStatusDirect('${t.id}', 'active')" class="p-1.5 text-green-400 hover:bg-green-500/10 rounded-lg text-xs" title="Activate"><i class="fas fa-play"></i></button>` :
                            `<button onclick="window.toggleTeamFreezeStatusDirect('${t.id}', 'frozen')" class="p-1.5 text-red-400 hover:bg-red-500/10 rounded-lg text-xs" title="Freeze"><i class="fas fa-pause"></i></button>`
                        ) : ''}
                        ${showDeleteBtn ? `<button onclick="window.deleteTeamAccountDirect('${t.id}')" class="p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg text-xs" title="Delete"><i class="fas fa-trash-can"></i></button>` : ''}
                    </div>
                </div>
            </div>
            `
        };
    });

    if (tbody) tbody.innerHTML = rows.map(r => r.tableRow).join('');
    if (mobileCards) mobileCards.innerHTML = rows.map(r => r.mobileCard).join('');
}

// ==========================================
// 🚀 TAB 2: TEAM REQUESTS ENGINE
// ==========================================

window.fetchTeamRequests = async () => {
    const tbody = document.getElementById('team-requests-table-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-2xl"></i></td></tr>`;
    
    try {
        const { data, error } = await supabase
            .from('team_requests')
            .select('*, requester:profiles!team_requests_requester_id_fkey(id, full_name, email)')
            .order('submitted_at', { ascending: false });
            
        if (error) throw error;
        
        teamRequestsData = data || [];
        updateTeamRequestsStats();
        window.filterTeamRequests();
    } catch (err) {
        console.error("Fetch Team Requests Error:", err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-red-500">An error occurred while fetching team requests.</td></tr>`;
    }
};

function updateTeamRequestsStats() {
    setText('stat-total-teams', teamRequestsData.length);
    setText('stat-pending-teams', teamRequestsData.filter(t => t.status === 'pending').length);
    setText('stat-accepted-teams', teamRequestsData.filter(t => t.status === 'approved').length);
    setText('stat-rejected-teams', teamRequestsData.filter(t => t.status === 'rejected').length);
    setText('stat-archived-teams', teamRequestsData.filter(t => t.status === 'archived').length);
}

window.filterTeamRequests = () => {
    const search = (document.getElementById('team-filter-search')?.value || '').toLowerCase().trim();
    const status = document.getElementById('team-filter-status')?.value || 'all';
    
    const filtered = teamRequestsData.filter(req => {
        const leaderName = req.requester?.full_name || '';
        const uni = req.university || '';
        const matchSearch = req.team_name.toLowerCase().includes(search) || 
                            leaderName.toLowerCase().includes(search) || 
                            uni.toLowerCase().includes(search);
                            
        const matchStatus = status === 'all' || req.status === status;
        return matchSearch && matchStatus;
    });
    
    renderTeamRequestsTable(filtered);
};

function renderTeamRequestsTable(data) {
    const tbody = document.getElementById('team-requests-table-body');
    const mobileCards = document.getElementById('team-requests-mobile-cards');
    if (!tbody && !mobileCards) return;
    
    if (data.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-gray-500">No requests match your search.</td></tr>`;
        if (mobileCards) mobileCards.innerHTML = `<div class="p-8 text-center text-gray-500 bg-b-surface border border-white/5 rounded-2xl text-xs">No requests match your search.</div>`;
        return;
    }
    
    tbody.innerHTML = data.map(req => {
        const submittedDate = new Date(req.submitted_at).toLocaleDateString('en-US');
        const leaderName = req.requester?.full_name || 'Unknown';
        
        let statusBadge = '';
        if (req.status === 'approved') {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 border border-green-500/20 text-green-400">Approved</span>`;
        } else if (req.status === 'rejected') {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 border border-red-500/20 text-red-400">Rejected</span>`;
        } else if (req.status === 'archived') {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-500/10 border border-gray-500/20 text-gray-400">Archived</span>`;
        } else {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-500/10 border border-yellow-500/20 text-yellow-500">Pending Review</span>`;
        }
        
        return {
            tableRow: `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                <td class="p-4">
                    <div class="font-bold text-white text-xs">${leaderName}</div>
                    <div class="text-[10px] text-gray-500 font-mono mt-1">${req.requester?.email || ''}</div>
                </td>
                <td class="p-4 text-center font-bold text-gray-200 text-xs">${req.team_name}</td>
                <td class="p-4 text-center text-xs text-gray-300">${req.university || ''}</td>
                <td class="p-4 text-center text-xs font-mono text-gray-500">${submittedDate}</td>
                <td class="p-4 text-center">${statusBadge}</td>
                <td class="p-4 text-center">
                    <button onclick="window.openTeamRequestDetails('${req.id}')" class="px-3 py-1.5 rounded-lg bg-teal-500/10 text-teal-400 hover:bg-teal-500 hover:text-white transition-all text-xs font-bold border border-teal-500/20">
                        View Details
                    </button>
                </td>
            </tr>
            `,
            mobileCard: `
            <div class="bg-b-surface border border-white/10 rounded-2xl p-3.5 space-y-3 shadow-lg">
                <div class="flex items-center justify-between gap-2">
                    <div class="min-w-0">
                        <h4 class="text-sm font-bold text-white truncate">${req.team_name}</h4>
                        <div class="text-[10px] text-gray-400 truncate flex items-center gap-1.5 mt-0.5">
                            <span><i class="fas fa-university text-teal-400/80 mr-1"></i>${req.university || 'Unspecified'}</span>
                        </div>
                    </div>
                    <div class="shrink-0">${statusBadge}</div>
                </div>

                <div class="py-2 px-2.5 bg-black/40 border border-white/5 rounded-xl space-y-1">
                    <div class="flex items-center justify-between text-xs">
                        <span class="text-[10px] text-gray-500">Leader:</span>
                        <span class="font-bold text-gray-200">${leaderName}</span>
                    </div>
                    <div class="flex items-center justify-between text-[10px] text-gray-500 font-mono">
                        <span>Email:</span>
                        <span class="text-gray-400 truncate max-w-[200px]">${req.requester?.email || ''}</span>
                    </div>
                    <div class="flex items-center justify-between text-[10px] text-gray-500">
                        <span>Submitted:</span>
                        <span class="font-mono text-gray-400">${submittedDate}</span>
                    </div>
                </div>

                <div class="pt-1 border-t border-white/5 flex justify-end">
                    <button onclick="window.openTeamRequestDetails('${req.id}')" class="w-full py-2 rounded-xl bg-teal-500/10 text-teal-300 hover:bg-teal-500 hover:text-white transition-all text-xs font-bold border border-teal-500/20 flex items-center justify-center gap-1.5">
                        <i class="fas fa-eye text-xs"></i> View Request Details
                    </button>
                </div>
            </div>
            `
        };
    });

    if (tbody) tbody.innerHTML = data.map(r => r.tableRow).join('');
    if (mobileCards) mobileCards.innerHTML = data.map(r => r.mobileCard).join('');
}

window.openTeamRequestDetails = (id) => {
    const req = teamRequestsData.find(r => r.id === id);
    if (!req) return;
    
    document.getElementById('modal-current-team-req-id').value = id;
    document.getElementById('modal-team-req-name').innerText = req.team_name;
    document.getElementById('modal-team-req-leader-email').innerText = req.requester?.email || 'No Email';
    
    const badge = document.getElementById('modal-team-req-status-badge');
    badge.className = `px-3 py-1 rounded-lg text-xs font-bold ${
        req.status === 'approved' ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 
        req.status === 'rejected' ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 
        req.status === 'archived' ? 'bg-gray-500/10 text-gray-400 border border-gray-500/20' :
        'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
    }`;
    badge.innerText = req.status === 'approved' ? 'Approved' : 
                      req.status === 'rejected' ? 'Rejected' : 
                      req.status === 'archived' ? 'Archived' : 'Pending Review';
                      
    const previewImg = document.getElementById('modal-team-req-logo-preview');
    previewImg.src = resolveImageUrl(req.logo_url);
    
    const logoLink = document.getElementById('modal-team-req-logo-link');
    if (req.logo_url) {
        logoLink.href = req.logo_url;
        logoLink.classList.remove('hidden');
    } else {
        logoLink.classList.add('hidden');
    }
    
    document.getElementById('modal-team-req-leader-name').innerText = req.requester?.full_name || 'Unknown';
    document.getElementById('modal-team-req-date').innerText = new Date(req.submitted_at).toLocaleString('en-US');
    document.getElementById('modal-team-req-uni').innerText = req.university || '--';
    document.getElementById('modal-team-req-gov').innerText = req.governorate || '--';
    document.getElementById('modal-team-req-spec').innerText = tracksMap[req.specialization] || req.specialization || '--';
    document.getElementById('modal-team-req-size').innerText = req.expected_size ? `${req.expected_size} members` : '--';
    document.getElementById('modal-team-req-gpa').innerText = req.leader_gpa || '--';
    document.getElementById('modal-team-req-reason').innerText = req.reason || '--';
    document.getElementById('modal-team-req-notes').value = req.rejection_reason || '';
    const maxCapInput = document.getElementById('modal-team-req-max-members');
    if (maxCapInput) {
        maxCapInput.value = normalizeTeamMaxMembers(req.expected_size, DEFAULT_TEAM_MAX_MEMBERS);
    }
    
    document.getElementById('team-request-details-modal').classList.remove('hidden');
};

window.updateTeamRequestStatus = async (newStatus) => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    
    if (newStatus === 'approved' && !can('teams:approve') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to approve and establish teams.', 'error');
        return;
    }
    if (newStatus === 'rejected' && !can('teams:reject') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to reject team requests.', 'error');
        return;
    }
    
    const reqId = document.getElementById('modal-current-team-req-id').value;
    const notes = document.getElementById('modal-team-req-notes').value.trim();
    const maxMembersInputVal = document.getElementById('modal-team-req-max-members')?.value;
    if (!reqId) return;
    
    const req = teamRequestsData.find(r => r.id === reqId);
    if (!req) return;
    
    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No active administrator session found");
        
        if (newStatus === 'approved') {
            // Check if specialization exists as a valid track UUID
            let specUuid = null;
            const validTrack = tracksList.find(t => t.id === req.specialization || t.name === req.specialization);
            if (validTrack) specUuid = validTrack.id;

            const chosenMaxMembers = normalizeTeamMaxMembers(maxMembersInputVal ?? req.expected_size, DEFAULT_TEAM_MAX_MEMBERS);
            const baseTeamPayload = {
                name: req.team_name,
                logo_url: req.logo_url,
                university: req.university,
                governorate: req.governorate,
                leader_id: req.requester_id,
                specialization: specUuid,
                total_score: 0,
                courses_plan: [],
                weekly_tasks: [],
                requests: []
            };
            
            // 1. Create team (with max_members, falling back cleanly if migration hasn't run yet)
            let { data: teamData, error: teamErr } = await supabase
                .from('teams')
                .insert([{ ...baseTeamPayload, max_members: chosenMaxMembers }])
                .select()
                .single();

            if (teamErr && teamErr.message?.includes('column') && teamErr.message?.includes('max_members')) {
                const retryRes = await supabase
                    .from('teams')
                    .insert([baseTeamPayload])
                    .select()
                    .single();
                teamData = retryRes.data;
                teamErr = retryRes.error;
                if (!teamErr) {
                    window.showToast?.('Team created (run docs/update_teams_max_members.sql to persist custom max_members).', 'info');
                }
            }
                
            if (teamErr) throw teamErr;
            
            // 2. Update leader profile
            const { error: profErr } = await supabase
                .from('profiles')
                .update({
                    team_id: teamData.id,
                    role: 'leader'
                })
                .eq('id', req.requester_id);
                
            if (profErr) throw profErr;
            
            // 3. Welcome announcements post
            const welcomePost = {
                team_id: teamData.id,
                type: 'announcement',
                title: 'Welcome to the Team! 🚀',
                content: `This study team has been officially approved under the leadership of ${req.requester?.full_name || 'your Team Leader'}. We wish you an outstanding engineering journey filled with achievements and continuous growth!`,
                creator_name: 'ZDC Administration',
                is_pinned: true,
                target_members: ['all']
            };
            await supabase.from('team_posts').insert([welcomePost]);
            
            // 4. Send leader notification
            await supabase.from('system_notifications').insert([{
                user_id: req.requester_id,
                title: '✅ Your Team Request Has Been Approved!',
                message: `Congratulations! Your request to establish "${req.team_name}" has been approved and you have been appointed as Team Leader. You can now invite students, assign courses, and manage your team from your dashboard.`,
                type: 'success'
            }]);
        } else if (newStatus === 'rejected' && !notes) {
            alert("Please enter the rejection reason in the notes field.");
            return;
        }
        
        // Update request record
        const { error: reqErr } = await supabase
            .from('team_requests')
            .update({
                status: newStatus,
                rejection_reason: notes,
                reviewed_by: user.id,
                reviewed_at: new Date().toISOString()
            })
            .eq('id', reqId);
            
        if (reqErr) throw reqErr;
        
        // Notify requester in case of rejection
        if (newStatus === 'rejected') {
            await supabase.from('system_notifications').insert([{
                user_id: req.requester_id,
                title: '❌ Team Request Rejected',
                message: `We regret to inform you that your team request has been declined for the following reason: ${notes}`,
                type: 'error'
            }]);
        }
        
        // Log action in audit logs
        await window.logAdminAction(
            newStatus === 'approved' ? 'teams:approve' : (newStatus === 'rejected' ? 'teams:reject' : 'teams:archive'),
            req.team_name,
            `Requester: ${req.requester?.full_name || ''}. Notes: ${notes}`
        );
        
        alert("Request status updated successfully.");
        document.getElementById('team-request-details-modal').classList.add('hidden');
        window.fetchTeamRequests();
    } catch (err) {
        console.error("Update Request Error:", err);
        alert("Failed to update request: " + err.message);
    }
};

// ==========================================
// 🚀 TAB 3: TEAM INVITATIONS ENGINE
// ==========================================

window.fetchTeamInvitations = async () => {
    const tbody = document.getElementById('team-invitations-table-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-2xl"></i></td></tr>`;
    
    try {
        const { data, error } = await supabase
            .from('team_invitations')
            .select('*, teams!team_invitations_from_team_id_fkey(name), leader:profiles!team_invitations_from_leader_id_fkey(full_name, email), invitee:profiles!team_invitations_to_uid_fkey(full_name, email)')
            .order('created_at', { ascending: false });
            
        if (error) throw error;
        
        teamInvitationsData = data || [];
        window.filterTeamInvitations();
    } catch (err) {
        console.error("Fetch Invitations Error:", err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center text-red-500">An error occurred while fetching team invitations.</td></tr>`;
    }
};

window.filterTeamInvitations = () => {
    const search = (document.getElementById('team-invitations-search')?.value || '').toLowerCase().trim();
    const status = document.getElementById('team-invitations-status')?.value || 'all';
    
    const filtered = teamInvitationsData.filter(inv => {
        const teamName = inv.teams?.name || '';
        const leaderName = inv.leader?.full_name || '';
        const inviteeName = inv.invitee?.full_name || inv.to_name || '';
        const inviteeEmail = inv.invitee?.email || inv.to_email || '';
        
        const matchSearch = teamName.toLowerCase().includes(search) || 
                            leaderName.toLowerCase().includes(search) || 
                            inviteeName.toLowerCase().includes(search) || 
                            inviteeEmail.toLowerCase().includes(search);
                            
        const matchStatus = status === 'all' || inv.status === status;
        return matchSearch && matchStatus;
    });
    
    renderInvitationsTable(filtered);
};

function renderInvitationsTable(data) {
    const tbody = document.getElementById('team-invitations-table-body');
    const mobileCards = document.getElementById('team-invitations-mobile-cards');
    if (!tbody && !mobileCards) return;
    
    if (data.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center text-gray-500">No invitations match your search.</td></tr>`;
        if (mobileCards) mobileCards.innerHTML = `<div class="p-8 text-center text-gray-500 bg-b-surface border border-white/5 rounded-2xl text-xs">No invitations match your search.</div>`;
        return;
    }
    
    tbody.innerHTML = data.map(inv => {
        const sentDate = new Date(inv.created_at).toLocaleDateString('en-US');
        const teamName = inv.teams?.name || 'Deleted Team';
        const sender = inv.leader?.full_name || 'Unknown Leader';
        
        const recipientName = inv.invitee?.full_name || inv.to_name || 'Newly Registered Student';
        const recipientEmail = inv.invitee?.email || inv.to_email || '';
        
        let statusBadge = '';
        let responseDateText = '--';
        
        if (inv.status === 'accepted') {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 border border-green-500/20 text-green-400">Accepted</span>`;
            responseDateText = 'Accepted';
        } else if (inv.status === 'rejected') {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 border border-red-500/20 text-red-400">Rejected</span>`;
            responseDateText = 'Rejected';
        } else {
            statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-500/10 border border-yellow-500/20 text-yellow-500">Pending</span>`;
        }
        
        const actions = `
            <button onclick="window.resendInvitation('${inv.id}')" class="text-teal-400 hover:text-teal-300 p-1" title="Resend Invitation"><i class="fas fa-sync-alt"></i></button>
            <button onclick="window.cancelInvitation('${inv.id}')" class="text-red-500 hover:text-red-400 p-1" title="Cancel Invitation"><i class="fas fa-times-circle"></i></button>
        `;
        
        return {
            tableRow: `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                <td class="p-4 font-bold text-white text-xs">${teamName}</td>
                <td class="p-4 text-center text-xs text-gray-300">${sender}</td>
                <td class="p-4 text-center">
                    <div class="text-xs text-white font-semibold">${recipientName}</div>
                    <div class="text-[10px] text-gray-500 font-mono mt-0.5">${recipientEmail}</div>
                </td>
                <td class="p-4 text-center text-xs font-mono text-gray-500">${sentDate}</td>
                <td class="p-4 text-center">${statusBadge}</td>
                <td class="p-4 text-center text-xs text-gray-400 font-semibold">${responseDateText}</td>
                <td class="p-4 text-right"><div class="flex items-center justify-end gap-2.5">${actions}</div></td>
            </tr>
            `,
            mobileCard: `
            <div class="bg-b-surface border border-white/10 rounded-2xl p-3.5 space-y-3 shadow-lg">
                <div class="flex items-center justify-between gap-2">
                    <div class="min-w-0">
                        <h4 class="text-sm font-bold text-white truncate">${teamName}</h4>
                        <div class="text-[10px] text-gray-400 truncate mt-0.5">Sender: ${sender}</div>
                    </div>
                    <div class="shrink-0">${statusBadge}</div>
                </div>

                <div class="py-2 px-2.5 bg-black/40 border border-white/5 rounded-xl space-y-1">
                    <div class="flex items-center justify-between text-xs">
                        <span class="text-[10px] text-gray-500">Recipient:</span>
                        <span class="font-bold text-gray-200">${recipientName}</span>
                    </div>
                    <div class="flex items-center justify-between text-[10px] text-gray-500 font-mono">
                        <span>Email:</span>
                        <span class="text-gray-400 truncate max-w-[200px]">${recipientEmail}</span>
                    </div>
                    <div class="flex items-center justify-between text-[10px] text-gray-500">
                        <span>Sent Date:</span>
                        <span class="font-mono text-gray-400">${sentDate}</span>
                    </div>
                </div>

                <div class="pt-1 border-t border-white/5 flex items-center justify-end gap-2">
                    ${actions}
                </div>
            </div>
            `
        };
    });

    if (tbody) tbody.innerHTML = data.map(r => r.tableRow).join('');
    if (mobileCards) mobileCards.innerHTML = data.map(r => r.mobileCard).join('');
}

window.resendInvitation = async (id) => {
    try {
        const { error } = await supabase
            .from('team_invitations')
            .update({ created_at: new Date().toISOString() })
            .eq('id', id);
            
        if (error) throw error;
        
        alert("Invitation resent and timestamp updated successfully.");
        window.fetchTeamInvitations();
    } catch (err) {
        console.error("Resend Invitation Error:", err);
        alert("Failed to resend invitation: " + err.message);
    }
};

window.cancelInvitation = async (id) => {
    const confirmed = await window.showCustomConfirm(
        "Cancel & Delete Invitation",
        "Are you sure you want to cancel and delete this invitation?",
        null,
        null,
        'danger'
    );
    if (!confirmed) return;
    try {
        const { error } = await supabase
            .from('team_invitations')
            .delete()
            .eq('id', id);
            
        if (error) throw error;
        
        alert("Invitation cancelled and deleted successfully.");
        window.fetchTeamInvitations();
    } catch (err) {
        console.error("Cancel Invitation Error:", err);
        alert("Failed to cancel invitation: " + err.message);
    }
};

// ==========================================
// 🚀 TAB 4: TEAM ACTIVITY TIMELINE ENGINE
// ==========================================

window.fetchTeamActivities = async () => {
    const list = document.getElementById('team-activity-list');
    if (list) list.innerHTML = `<div class="text-center p-8 text-gray-500"><i class="fas fa-spinner fa-spin text-teal-500 text-2xl mr-2"></i> Loading activity log...</div>`;
    
    try {
        // Fetch audit logs that relate to teams
        const { data: auditLogs, error } = await supabase
            .from('audit_logs')
            .select('*')
            .or('action.ilike.teams:%,action.ilike.team:%')
            .order('created_at', { ascending: false })
            .limit(50);
            
        if (error) throw error;
        
        teamActivitiesData = auditLogs || [];
        window.filterTeamActivities();
    } catch (err) {
        console.error("Fetch Activities Error:", err);
        if (list) list.innerHTML = `<div class="text-center p-8 text-red-500">An error occurred while loading the activity log.</div>`;
    }
};

window.filterTeamActivities = () => {
    const search = (document.getElementById('team-activity-search')?.value || '').toLowerCase().trim();
    
    const filtered = teamActivitiesData.filter(log => {
        const action = log.action || '';
        const target = log.target || '';
        const details = log.details || '';
        const adminName = log.admin_name || '';
        
        return action.toLowerCase().includes(search) || 
               target.toLowerCase().includes(search) || 
               details.toLowerCase().includes(search) || 
               adminName.toLowerCase().includes(search);
    });
    
    renderTeamActivitiesTimeline(filtered);
};

function renderTeamActivitiesTimeline(data) {
    const container = document.getElementById('team-activity-list');
    if (!container) return;
    
    if (data.length === 0) {
        container.innerHTML = `<div class="text-center p-8 text-gray-500">No activities match your search right now.</div>`;
        return;
    }
    
    container.innerHTML = data.map(log => {
        const time = new Date(log.created_at).toLocaleString('en-US');
        const admin = log.admin_name || 'System Admin';
        
        let actionIcon = '<i class="fas fa-circle-dot text-teal-500"></i>';
        let actionColor = 'text-teal-400';
        
        if (log.action.includes('delete')) {
            actionIcon = '<i class="fas fa-trash-can text-red-500"></i>';
            actionColor = 'text-red-400';
        } else if (log.action.includes('approve') || log.action.includes('create')) {
            actionIcon = '<i class="fas fa-circle-check text-green-500"></i>';
            actionColor = 'text-green-400';
        } else if (log.action.includes('freeze')) {
            actionIcon = '<i class="fas fa-pause-circle text-orange-500"></i>';
            actionColor = 'text-orange-400';
        } else if (log.action.includes('edit')) {
            actionIcon = '<i class="fas fa-edit text-blue-500"></i>';
            actionColor = 'text-blue-400';
        }
        
        return `
            <div class="relative pl-6 pb-6 border-l border-white/10 last:pb-0">
                <!-- Marker -->
                <div class="absolute -left-[11px] top-1.5 w-5 h-5 rounded-full bg-black border-2 border-white/20 flex items-center justify-center text-[10px]">
                    ${actionIcon}
                </div>
                <!-- Content -->
                <div class="bg-white/5 border border-white/5 rounded-xl p-4 ml-2">
                    <div class="flex justify-between items-start gap-4">
                        <span class="text-xs font-bold ${actionColor}">${log.action}</span>
                        <span class="text-[10px] text-gray-500 font-mono">${time}</span>
                    </div>
                    <div class="text-xs text-white font-bold mt-2">Target: ${log.target}</div>
                    <p class="text-xs text-gray-400 mt-1 leading-relaxed">${log.details || 'No additional details.'}</p>
                    <div class="text-[9px] text-gray-500 mt-2 font-semibold">By: ${admin}</div>
                </div>
            </div>
        `;
    }).join('');
}

// ==========================================
// 🚀 DETAILED TEAM VIEW MODAL (7 TABS)
// ==========================================

window.openTeamDetails = async (teamId) => {
    selectedTeam = allTeams.find(t => t.id === teamId);
    if (!selectedTeam) return;
    
    document.getElementById('td-current-team-id').value = teamId;
    
    // Header
    const logo = resolveImageUrl(selectedTeam.logo_url);
    document.getElementById('td-logo').src = logo;
    document.getElementById('td-name').innerText = selectedTeam.name;
    document.getElementById('td-track').innerText = tracksMap[selectedTeam.specialization] || 'General Track / Unspecified';
    
    // Clear details first
    document.querySelectorAll('.td-pane').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.td-nav-btn').forEach(b => {
        b.classList.remove('bg-white/5', 'text-teal-400', 'border-l-2', 'border-teal-500', 'active');
        b.classList.add('text-gray-400', 'hover:bg-white/5', 'hover:text-white');
    });
    
    // Trigger Info tab by default
    const infoBtn = document.querySelector('.td-nav-btn[data-tab="info"]');
    if (infoBtn) {
        infoBtn.classList.add('bg-white/5', 'text-teal-400', 'border-l-2', 'border-teal-500', 'active');
        infoBtn.classList.remove('text-gray-400');
    }
    document.getElementById('td-pane-info').classList.remove('hidden');
    
    // Show modal
    document.getElementById('team-details-modal').classList.remove('hidden');
    
    // Load tab 1
    await loadTeamDetailTabContent('info');
};

async function loadTeamDetailTabContent(tab) {
    const teamId = document.getElementById('td-current-team-id').value;
    if (!teamId || !selectedTeam) return;
    
    if (tab === 'info') {
        const leaderName = selectedTeam.leader?.full_name || 'No Leader';
        const teamMembers = profilesList.filter(p => p.team_id === teamId);
        const metrics = computeTeamAverageMetrics({
            totalScore: selectedTeam.total_score || 0,
            memberCount: teamMembers.length,
            memberXps: teamMembers.map(m => m.total_xp || 0),
            maxMembers: selectedTeam.max_members
        });
        const createdDate = new Date(selectedTeam.created_at).toLocaleDateString('en-US');
        
        const isFrozen = selectedTeam.status === 'frozen';
        const statusText = isFrozen ? '🔴 Frozen & Inactive' : '🟢 Active';
        const statusColor = isFrozen ? 'text-red-400' : 'text-green-400';
        
        // Find team leaderboard rank by Average XP
        refreshEnrichedTeams();
        const sortedTeams = [...allTeams].sort(compareTeamsByAverage);
        const rankIndex = sortedTeams.findIndex(t => t.id === teamId) + 1;
        
        setText('td-info-uni', selectedTeam.university || '--');
        setText('td-info-gov', selectedTeam.governorate || '--');
        setText('td-info-created', createdDate);
        
        const statusEl = document.getElementById('td-info-status');
        if (statusEl) {
            statusEl.innerText = statusText;
            statusEl.className = `font-bold text-sm ${statusColor}`;
        }
        
        setText('td-info-leader', leaderName);
        setText('td-info-rank', rankIndex > 0 ? `# ${rankIndex} (by Avg XP)` : '--');
        setText('td-info-members', `${metrics.memberCount} / ${metrics.maxMembers} members`);
        setText('td-info-score', `${metrics.averageScore.toLocaleString()} Avg XP (Total: ${metrics.totalScore.toLocaleString()} · ${metrics.contributorCount} active)`);
        
        // Toggle action freeze button layout
        const freezeBtn = document.getElementById('td-btn-toggle-freeze');
        if (freezeBtn) {
            if (isFrozen) {
                freezeBtn.className = "px-4 py-2 bg-green-500/10 text-green-400 hover:bg-green-500 hover:text-white border border-green-500/20 rounded-xl text-xs font-bold transition-all";
                freezeBtn.innerHTML = '<i class="fas fa-play mr-1"></i> Reactivate Team';
            } else {
                freezeBtn.className = "px-4 py-2 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white border border-red-500/20 rounded-xl text-xs font-bold transition-all";
                freezeBtn.innerHTML = '<i class="fas fa-pause mr-1"></i> Freeze Team Activity';
            }
        }
        
        // Delete button visibility
        const deleteBtn = document.getElementById('td-btn-delete');
        if (deleteBtn) {
            const isAdminOwner = window.getAdminProfile()?.role?.toLowerCase() === 'owner';
            const hasDeletePerm = window.hasPermission('teams:delete');
            if (isAdminOwner || hasDeletePerm) {
                deleteBtn.classList.remove('hidden');
            } else {
                deleteBtn.classList.add('hidden');
            }
        }
        
    } else if (tab === 'members') {
        const tbody = document.getElementById('td-members-table-body');
        tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-xl mr-2"></i> Loading members...</td></tr>`;
        
        try {
            // Load enrollments progress to compute progress
            const teamMembers = profilesList.filter(p => p.team_id === teamId);
            const memberIds = teamMembers.map(m => m.id);
            
            let enrolls = [];
            if (memberIds.length > 0) {
                const { data: enrollData } = await supabase
                    .from('enrollments')
                    .select('*')
                    .in('user_id', memberIds);
                enrolls = enrollData || [];
            }
            
            if (teamMembers.length === 0) {
                tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center text-gray-500">No members added to this team yet.</td></tr>`;
                return;
            }
            
            tbody.innerHTML = teamMembers.map(m => {
                const avatar = m.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(m.full_name || 'S')}&background=222222&color=EFECE6&size=100`;
                
                // Get progress rate
                const userEnrolls = enrolls.filter(e => e.user_id === m.id);
                const avgProgress = userEnrolls.length > 0 ? 
                    Math.round(userEnrolls.reduce((sum, e) => sum + (e.progress || 0), 0) / userEnrolls.length) : 0;
                    
                const lastActivity = m.last_activity ? new Date(m.last_activity).toLocaleDateString('en-US') : 'No activity';
                
                let isLeaderBadge = m.id === selectedTeam.leader_id ? 
                    `<span class="bg-yellow-500/10 text-yellow-500 border border-yellow-500/20 text-[9px] px-1.5 py-0.5 rounded font-bold ml-2">Leader</span>` : '';
                    
                const isSuspended = (m.role || '').startsWith('suspended');
                const statusBadge = isSuspended ? 
                    `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 border border-red-500/20 text-red-400">Suspended</span>` :
                    `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 border border-green-500/20 text-green-400">Active</span>`;
                    
                const actions = `
                    <button onclick="window.removeTeamMemberDirect('${m.id}')" class="px-2.5 py-1 text-xs bg-red-500/10 hover:bg-red-500 hover:text-white text-red-500 rounded-lg border border-red-500/20 font-bold transition-all">Remove</button>
                    ${m.id !== selectedTeam.leader_id ? `<button onclick="window.makeLeaderDirect('${m.id}')" class="px-2.5 py-1 text-xs bg-yellow-500/10 hover:bg-yellow-500 hover:text-white text-yellow-500 rounded-lg border border-yellow-500/20 font-bold transition-all ml-1.5">Make Leader</button>` : ''}
                `;
                
                return `
                    <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                        <td class="p-4 flex items-center gap-3">
                            <img src="${avatar}" class="w-8 h-8 rounded-full object-cover border border-white/10" referrerPolicy="no-referrer">
                            <span class="font-bold text-white text-xs">${m.full_name || 'Unnamed'} ${isLeaderBadge}</span>
                        </td>
                        <td class="p-4 text-center text-xs text-gray-300 font-bold">${m.current_rank || 'Newbie'}</td>
                        <td class="p-4 text-center text-xs text-yellow-500 font-mono font-bold">${m.total_xp || 0}</td>
                        <td class="p-4 text-center">
                            <div class="flex items-center justify-center gap-2">
                                <div class="w-16 bg-white/10 rounded-full h-1.5 overflow-hidden">
                                    <div class="bg-teal-500 h-full" style="width: ${avgProgress}%"></div>
                                </div>
                                <span class="text-xs font-bold text-gray-300 font-mono">${avgProgress}%</span>
                            </div>
                        </td>
                        <td class="p-4 text-center text-xs text-gray-500 font-mono">${lastActivity}</td>
                        <td class="p-4 text-center">${statusBadge}</td>
                        <td class="p-4 text-right"><div class="flex items-center justify-end gap-1.5">${actions}</div></td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            console.error("Load Members Error:", err);
            tbody.innerHTML = `<tr><td colspan="7" class="p-10 text-center text-red-500">Failed to load members list.</td></tr>`;
        }
        
    } else if (tab === 'courses') {
        const tbody = document.getElementById('td-courses-table-body');
        tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-xl mr-2"></i> Loading courses...</td></tr>`;
        
        try {
            const courseIds = Array.isArray(selectedTeam.courses_plan) ? selectedTeam.courses_plan : [];
            const teamMembers = profilesList.filter(p => p.team_id === teamId);
            const memberIds = teamMembers.map(m => m.id);
            
            let enrolls = [];
            if (memberIds.length > 0 && courseIds.length > 0) {
                const { data } = await supabase
                    .from('enrollments')
                    .select('*')
                    .in('user_id', memberIds)
                    .in('course_id', courseIds);
                enrolls = data || [];
            }
            
            if (courseIds.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center text-gray-500">No courses have been assigned to this team's study plan yet.</td></tr>`;
                return;
            }
            
            tbody.innerHTML = courseIds.map(cId => {
                const course = coursesList.find(c => c.id === cId || c.course_id === cId);
                const cName = course ? (course.title || course.name) : 'Unknown Course';
                const cTrack = course ? (tracksMap[course.track_id] || 'General Track') : '--';
                
                // Stats
                const courseEnrolls = enrolls.filter(e => e.course_id === cId);
                const enrolledCount = courseEnrolls.length;
                const completionRate = enrolledCount > 0 ? 
                    Math.round(courseEnrolls.reduce((sum, e) => sum + (e.progress || 0), 0) / enrolledCount) : 0;
                    
                return `
                    <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                        <td class="p-4 font-bold text-white text-xs">${cName}</td>
                        <td class="p-4 text-center text-xs text-teal-400 font-bold">${cTrack}</td>
                        <td class="p-4 text-center text-xs text-gray-300 font-bold">${enrolledCount} students</td>
                        <td class="p-4 text-center">
                            <div class="flex items-center justify-center gap-2">
                                <div class="w-16 bg-white/10 rounded-full h-1.5 overflow-hidden">
                                    <div class="bg-purple-500 h-full" style="width: ${completionRate}%"></div>
                                </div>
                                <span class="text-xs font-bold text-gray-300 font-mono">${completionRate}%</span>
                            </div>
                        </td>
                        <td class="p-4 text-center text-xs text-gray-500 font-mono">--</td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            console.error("Load Courses Error:", err);
            tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center text-red-500">Failed to load courses list.</td></tr>`;
        }
        
    } else if (tab === 'tasks') {
        const tbody = document.getElementById('td-tasks-table-body');
        tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-xl mr-2"></i> Loading tasks...</td></tr>`;
        
        try {
            const { data, error } = await supabase
                .from('team_tasks')
                .select('*')
                .eq('team_id', teamId)
                .order('created_at', { ascending: false });
                
            if (error) throw error;
            
            if (!data || data.length === 0) {
                tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-gray-500">No tasks assigned to this team yet.</td></tr>`;
                return;
            }
            
            tbody.innerHTML = data.map(task => {
                const assignedDate = new Date(task.created_at).toLocaleDateString('en-US');
                const dueDate = task.due_date ? new Date(task.due_date).toLocaleDateString('en-US') : 'No deadline';
                
                // Calculate completion rate from stats JSON
                const stats = task.stats || {};
                const total = stats.total_students || 0;
                const completed = stats.completed_count || 0;
                const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
                
                let taskIcon = '<i class="fas fa-tasks text-gray-400"></i>';
                if (task.type === 'video') taskIcon = '<i class="fas fa-play text-red-400"></i>';
                else if (task.type === 'quiz') taskIcon = '<i class="fas fa-question-circle text-yellow-400"></i>';
                else if (task.type === 'course_project') taskIcon = '<i class="fas fa-diagram-project text-purple-400"></i>';
                
                return `
                    <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                        <td class="p-4">
                            <div class="font-bold text-white text-xs flex items-center gap-2">
                                ${taskIcon}
                                <span>${task.title}</span>
                            </div>
                        </td>
                        <td class="p-4 text-center text-xs text-teal-400 font-bold">${task.type}</td>
                        <td class="p-4 text-center text-xs font-mono text-gray-500">${assignedDate}</td>
                        <td class="p-4 text-center text-xs font-mono text-gray-400">${dueDate}</td>
                        <td class="p-4 text-center">
                            <div class="flex items-center justify-center gap-2">
                                <div class="w-16 bg-white/10 rounded-full h-1.5 overflow-hidden">
                                    <div class="bg-teal-500 h-full" style="width: ${rate}%"></div>
                                </div>
                                <span class="text-xs font-bold text-gray-300 font-mono">${rate}%</span>
                            </div>
                        </td>
                        <td class="p-4 text-right">
                            <button onclick="window.deleteTeamTaskDirect('${task.id}')" class="px-2 py-1 text-xs bg-red-500/10 hover:bg-red-500 hover:text-white text-red-500 border border-red-500/20 font-bold rounded-lg transition-all"><i class="fas fa-trash-can"></i></button>
                        </td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            console.error("Load Tasks Error:", err);
            tbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-red-500">Failed to load tasks.</td></tr>`;
        }
        
    } else if (tab === 'posts') {
        const tbody = document.getElementById('td-posts-table-body');
        tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-teal-500 text-xl mr-2"></i> Loading announcements...</td></tr>`;
        
        try {
            const { data, error } = await supabase
                .from('team_posts')
                .select('*')
                .eq('team_id', teamId)
                .order('created_at', { ascending: false });
                
            if (error) throw error;
            
            if (!data || data.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center text-gray-500">No announcements posted in this team yet.</td></tr>`;
                return;
            }
            
            tbody.innerHTML = data.map(post => {
                const date = new Date(post.created_at).toLocaleDateString('en-US');
                const seenCount = Array.isArray(post.seen_by) ? post.seen_by.length : 0;
                const author = post.creator_name || 'System Admin';
                
                return `
                    <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                        <td class="p-4">
                            <div class="font-bold text-white text-xs truncate max-w-[200px]" title="${post.title}">${post.title}</div>
                        </td>
                        <td class="p-4 text-center text-xs font-mono text-gray-500">${date}</td>
                        <td class="p-4 text-center text-xs text-teal-400 font-bold">${author}</td>
                        <td class="p-4 text-center text-xs text-gray-300 font-bold">${seenCount} views</td>
                        <td class="p-4 text-right">
                            <button onclick="window.deleteTeamPostDirect('${post.id}')" class="px-2 py-1 text-xs bg-red-500/10 hover:bg-red-500 hover:text-white text-red-500 border border-red-500/20 font-bold rounded-lg transition-all"><i class="fas fa-trash-can"></i></button>
                        </td>
                    </tr>
                `;
            }).join('');
        } catch (err) {
            console.error("Load Posts Error:", err);
            tbody.innerHTML = `<tr><td colspan="5" class="p-10 text-center text-red-500">Failed to load announcements.</td></tr>`;
        }
        
    } else if (tab === 'stats') {
        try {
            const teamMembers = profilesList.filter(p => p.team_id === teamId);
            const memberIds = teamMembers.map(m => m.id);
            
            let avgProgress = 0;
            let projectsCount = 0;
            let quizzesCount = 0;
            let completedTasks = 0;
            let completedVideos = 0;
            
            if (memberIds.length > 0) {
                // Fetch enrollments
                const { data: enrolls } = await supabase.from('enrollments').select('progress').in('user_id', memberIds);
                if (enrolls && enrolls.length > 0) {
                    avgProgress = Math.round(enrolls.reduce((sum, e) => sum + (e.progress || 0), 0) / enrolls.length);
                }
                
                // Fetch completed projects
                const { count: projCount } = await supabase
                    .from('project_submissions')
                    .select('*', { count: 'exact', head: true })
                    .in('user_id', memberIds)
                    .eq('status', 'graded');
                projectsCount = projCount || 0;
                
                // Fetch completed quizzes
                const { count: quizCount } = await supabase
                    .from('quiz_attempts')
                    .select('*', { count: 'exact', head: true })
                    .in('user_id', memberIds)
                    .eq('passed', true);
                quizzesCount = quizCount || 0;
                
                // Fetch completed materials
                const { count: vidCount } = await supabase
                    .from('completed_materials')
                    .select('*', { count: 'exact', head: true })
                    .in('user_id', memberIds);
                completedVideos = vidCount || 0;
            }
            
            // Find team rank index by Average XP
            refreshEnrichedTeams();
            const sortedTeams = [...allTeams].sort(compareTeamsByAverage);
            const rankIndex = sortedTeams.findIndex(t => t.id === teamId) + 1;
            const metrics = computeTeamAverageMetrics({
                totalScore: selectedTeam.total_score || 0,
                memberCount: teamMembers.length,
                memberXps: teamMembers.map(m => m.total_xp || 0),
                maxMembers: selectedTeam.max_members
            });
            
            setText('td-stat-rank', rankIndex > 0 ? `# ${rankIndex}` : '--');
            setText('td-stat-points', `${metrics.averageScore.toLocaleString()} Avg XP (Total: ${metrics.totalScore.toLocaleString()})`);
            setText('td-stat-avg-progress', `${avgProgress}%`);
            setText('td-stat-projects', `${projectsCount} projects`);
            setText('td-stat-quizzes', `${quizzesCount} quizzes`);
            setText('td-stat-videos', `${completedVideos} videos`);
            setText('td-stat-members', `${metrics.memberCount} / ${metrics.maxMembers} members`);
            
            // Count tasks
            const { data: tasks } = await supabase.from('team_tasks').select('id').eq('team_id', teamId);
            setText('td-stat-tasks', `${tasks ? tasks.length : 0} tasks`);
        } catch (err) {
            console.error("Load Stats Error:", err);
        }
        
    } else if (tab === 'timeline') {
        const timelineList = document.getElementById('td-timeline-list');
        timelineList.innerHTML = `<div class="text-center p-8 text-gray-500"><i class="fas fa-spinner fa-spin text-teal-500 text-xl mr-2"></i> Loading timeline...</div>`;
        
        try {
            const { data: logs, error } = await supabase
                .from('audit_logs')
                .select('*')
                .eq('target', selectedTeam.name)
                .order('created_at', { ascending: false })
                .limit(20);
                
            if (error) throw error;
            
            if (!logs || logs.length === 0) {
                timelineList.innerHTML = `<div class="text-center p-8 text-gray-500">No events recorded for this team.</div>`;
                return;
            }
            
            timelineList.innerHTML = logs.map(log => {
                const time = new Date(log.created_at).toLocaleString('en-US');
                const admin = log.admin_name || 'System Admin';
                
                return `
                    <div class="relative pl-6 pb-6 border-l border-white/10 last:pb-0">
                        <div class="absolute -left-[7px] top-1.5 w-3 h-3 rounded-full bg-teal-500 border-2 border-black"></div>
                        <div class="ml-2 text-xs">
                            <div class="flex justify-between items-center text-gray-500 font-mono text-[10px]">
                                <span>${time}</span>
                                <span>By: ${admin}</span>
                            </div>
                            <div class="font-bold text-white mt-1">${log.action}</div>
                            <p class="text-gray-400 mt-0.5 leading-relaxed">${log.details || ''}</p>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            console.error("Load Timeline Error:", err);
            timelineList.innerHTML = `<div class="text-center p-8 text-red-500">Failed to load timeline.</div>`;
        }
    }
}

// Helper: Sets text on an ID element
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
}

// ==========================================
// 🚀 ACTIONS ENGINE (CRUD & EVENTS)
// ==========================================

// --- Freeze Status ---
window.toggleTeamFreezeStatus = async () => {
    if (!selectedTeam) return;
    const isFrozen = selectedTeam.status === 'frozen';
    const nextStatus = isFrozen ? 'active' : 'frozen';
    
    await window.toggleTeamFreezeStatusDirect(selectedTeam.id, nextStatus);
};

window.toggleTeamFreezeStatusDirect = async (teamId, status) => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('teams:freeze') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to freeze or activate this team.', 'error');
        return;
    }
    const targetTeam = allTeams.find(t => t.id === teamId);
    const teamName = targetTeam ? targetTeam.name : 'Team';
    const promptMsg = status === 'frozen' ? 
        `Are you sure you want to freeze team "${teamName}"? Course assignment and task creation will be disabled.` :
        `Do you want to reactivate team "${teamName}" and unfreeze its activity?`;
        
    const confirmed = await window.showCustomConfirm(
        status === 'frozen' ? "Freeze Team" : "Activate Team",
        promptMsg,
        null,
        null,
        status === 'frozen' ? 'warning' : 'success'
    );
    if (!confirmed) return;
    
    try {
        const { error } = await supabase
            .from('teams')
            .update({ status: status })
            .eq('id', teamId);
            
        if (error) {
            // Check if column not found
            if (error.message.includes('column') && error.message.includes('status')) {
                alert("Please add the status column to the database first by running this query in Supabase SQL Editor:\n\nALTER TABLE public.teams ADD COLUMN status text DEFAULT 'active';");
            } else {
                throw error;
            }
            return;
        }
        
        await window.logAdminAction(
            status === 'frozen' ? 'teams:freeze' : 'teams:activate',
            teamName,
            status === 'frozen' ? 'Frozen all team activity' : 'Reactivated team activity'
        );
        
        alert("Team status updated successfully.");
        
        // Refresh details modal if it is open
        if (selectedTeam && selectedTeam.id === teamId) {
            selectedTeam.status = status;
            await loadTeamDetailTabContent('info');
        }
        
        // Refresh tables
        window.fetchTeams();
    } catch (err) {
        console.error("Freeze Status Error:", err);
        alert("Failed to update team freeze status: " + err.message);
    }
};

// --- Edit Team Data ---
window.openEditTeamModal = () => {
    if (!selectedTeam) return;
    window.openEditTeamModalDirect(selectedTeam.id);
};

window.openEditTeamModalDirect = (teamId) => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('teams:edit') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to edit team details.', 'error');
        return;
    }
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    document.getElementById('edit-team-id').value = teamId;
    document.getElementById('edit-team-name').value = team.name || '';
    document.getElementById('edit-team-logo').value = team.logo_url || '';
    document.getElementById('edit-team-uni').value = team.university || '';
    document.getElementById('edit-team-gov').value = team.governorate || '';
    
    const trackSelect = document.getElementById('edit-team-track');
    if (trackSelect) trackSelect.value = team.specialization || '';

    const capInput = document.getElementById('edit-team-max-members');
    if (capInput) capInput.value = normalizeTeamMaxMembers(team.max_members, DEFAULT_TEAM_MAX_MEMBERS);
    
    document.getElementById('edit-team-modal').classList.remove('hidden');
};

window.saveTeamData = async (e) => {
    e.preventDefault();
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('teams:edit') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to edit team details.', 'error');
        return;
    }
    const teamId = document.getElementById('edit-team-id').value;
    if (!teamId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    const name = document.getElementById('edit-team-name').value.trim();
    const logoUrl = document.getElementById('edit-team-logo').value.trim();
    const university = document.getElementById('edit-team-uni').value.trim();
    const governorate = document.getElementById('edit-team-gov').value.trim();
    const specialization = document.getElementById('edit-team-track').value;
    const rawCap = Number(document.getElementById('edit-team-max-members')?.value);
    if (!Number.isFinite(rawCap) || rawCap < 1) {
        window.showToast?.('Team capacity must be at least 1 member.', 'error');
        return;
    }
    const maxMembers = Math.floor(rawCap);
    
    try {
        const { error } = await supabase
            .from('teams')
            .update({
                name,
                logo_url: logoUrl,
                university,
                governorate,
                specialization: specialization || null,
                max_members: maxMembers
            })
            .eq('id', teamId);
            
        if (error) {
            if (error.message?.includes('column') && error.message?.includes('max_members')) {
                window.showToast?.('Please run docs/update_teams_max_members.sql in Supabase SQL Editor to enable custom max_members.', 'error');
                return;
            }
            throw error;
        }
        
        await window.logAdminAction(
            'teams:edit',
            name,
            `Updated core team details. University: ${university}. Max Capacity: ${maxMembers}.`
        );
        
        window.showToast?.(`Team details saved (Capacity: ${maxMembers}).`, 'success');
        document.getElementById('edit-team-modal').classList.add('hidden');
        
        // Refresh details modal if it is open
        if (selectedTeam && selectedTeam.id === teamId) {
            selectedTeam.name = name;
            selectedTeam.logo_url = logoUrl;
            selectedTeam.university = university;
            selectedTeam.governorate = governorate;
            selectedTeam.specialization = specialization;
            selectedTeam.max_members = maxMembers;
            
            document.getElementById('td-logo').src = resolveImageUrl(logoUrl);
            document.getElementById('td-name').innerText = name;
            document.getElementById('td-track').innerText = tracksMap[specialization] || 'General';
            await loadTeamDetailTabContent('info');
        }
        
        await window.fetchTeams();
    } catch (err) {
        console.error("Save Team Error:", err);
        window.showToast?.("Failed to save changes: " + err.message, 'error');
    }
};

// --- Bulk Capacity Management ---
window.openBulkCapacityModal = () => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('teams:edit') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to update team capacities.', 'error');
        return;
    }
    const valInput = document.getElementById('bulk-capacity-value');
    if (valInput) valInput.value = DEFAULT_TEAM_MAX_MEMBERS;
    document.getElementById('bulk-capacity-modal')?.classList.remove('hidden');
};

window.submitBulkTeamsCapacity = async (e) => {
    e.preventDefault();
    const scope = document.getElementById('bulk-capacity-scope')?.value || 'all';
    const rawVal = Number(document.getElementById('bulk-capacity-value')?.value);
    if (!Number.isFinite(rawVal) || rawVal < 1) {
        window.showToast?.('Capacity must be at least 1 member.', 'error');
        return;
    }
    const newCap = Math.floor(rawVal);

    let targetTeams = allTeams;
    if (scope === 'filtered') {
        targetTeams = lastFilteredTeams.length > 0 ? lastFilteredTeams : allTeams;
    } else if (scope === 'default_only') {
        targetTeams = allTeams.filter(t => normalizeTeamMaxMembers(t.max_members) === DEFAULT_TEAM_MAX_MEMBERS);
    }

    const targetIds = targetTeams.map(t => t.id);
    if (targetIds.length === 0) {
        window.showToast?.('No matching teams found for the selected scope.', 'info');
        return;
    }

    try {
        const { error } = await supabase
            .from('teams')
            .update({ max_members: newCap })
            .in('id', targetIds);

        if (error) {
            if (error.message?.includes('column') && error.message?.includes('max_members')) {
                window.showToast?.('Please run docs/update_teams_max_members.sql in Supabase SQL Editor first.', 'error');
                return;
            }
            throw error;
        }

        await window.logAdminAction(
            'teams:bulk_capacity',
            `${targetIds.length} Teams (${scope})`,
            `Updated max_members capacity to ${newCap}`
        );

        document.getElementById('bulk-capacity-modal')?.classList.add('hidden');
        window.showToast?.(`Updated capacity to ${newCap} for ${targetIds.length} team(s).`, 'success');
        await window.fetchTeams();
    } catch (err) {
        console.error('Bulk Capacity Error:', err);
        window.showToast?.('Failed to update capacity: ' + err.message, 'error');
    }
};

// --- Members Management ---
window.openManageMembersModal = () => {
    if (!selectedTeam) return;
    window.openManageMembersModalDirect(selectedTeam.id);
};

window.openManageMembersModalDirect = async (teamId) => {
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    document.getElementById('mm-team-id').value = teamId;
    
    const teamMembers = profilesList.filter(p => p.team_id === teamId);
    const maxCap = normalizeTeamMaxMembers(team.max_members, DEFAULT_TEAM_MAX_MEMBERS);

    const capBadge = document.getElementById('mm-capacity-badge');
    if (capBadge) {
        const full = isTeamFull(teamMembers.length, maxCap);
        capBadge.innerText = `${teamMembers.length} / ${maxCap} seats`;
        capBadge.className = `text-xs font-mono font-bold ${full ? 'text-amber-400' : 'text-teal-400'}`;
    }
    const capInput = document.getElementById('mm-max-members-input');
    if (capInput) capInput.value = maxCap;
    
    // Leader Select
    const leaderSelect = document.getElementById('mm-leader-select');
    leaderSelect.innerHTML = teamMembers.map(m => 
        `<option value="${m.id}" ${m.id === team.leader_id ? 'selected' : ''}>${m.full_name || 'Student'}</option>`
    ).join('');
    
    // Current Members list UI
    const listContainer = document.getElementById('mm-members-list');
    if (teamMembers.length === 0) {
        listContainer.innerHTML = '<div class="text-xs text-gray-500 text-center py-4">No members in this team yet.</div>';
    } else {
        listContainer.innerHTML = teamMembers.map(m => `
            <div class="flex items-center justify-between bg-white/5 px-3 py-2 rounded-lg text-xs">
                <span class="font-bold text-white">${m.full_name || 'Unnamed'}</span>
                <div class="flex items-center gap-2">
                    <span class="text-gray-500">${m.email}</span>
                    <button onclick="window.removeTeamMemberDirect('${m.id}')" class="text-red-500 hover:text-red-400 p-1 font-bold">Remove</button>
                </div>
            </div>
        `).join('');
    }
    
    // Add Member Select (students without team_id)
    const addSelect = document.getElementById('mm-add-member-select');
    const availableStudents = profilesList.filter(p => p.team_id === null && p.role === 'student');
    addSelect.innerHTML = '<option value="">Select a student to add...</option>' + 
        availableStudents.map(s => `<option value="${s.id}">${s.full_name || 'Student'} (${s.email})</option>`).join('');
        
    document.getElementById('manage-members-modal').classList.remove('hidden');
};

window.updateTeamCapacityFromModal = async () => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('teams:edit') && !can('manage_requests') && !isOwner) {
        window.showToast?.('You do not have permission to edit team capacity.', 'error');
        return;
    }
    const teamId = document.getElementById('mm-team-id')?.value;
    const rawCap = Number(document.getElementById('mm-max-members-input')?.value);
    if (!teamId || !Number.isFinite(rawCap) || rawCap < 1) {
        window.showToast?.('Capacity must be at least 1 member.', 'error');
        return;
    }
    const maxMembers = Math.floor(rawCap);
    const team = allTeams.find(t => t.id === teamId);

    try {
        const { error } = await supabase
            .from('teams')
            .update({ max_members: maxMembers })
            .eq('id', teamId);

        if (error) {
            if (error.message?.includes('column') && error.message?.includes('max_members')) {
                window.showToast?.('Please run docs/update_teams_max_members.sql in Supabase SQL Editor first.', 'error');
                return;
            }
            throw error;
        }

        if (team) team.max_members = maxMembers;
        if (selectedTeam && selectedTeam.id === teamId) selectedTeam.max_members = maxMembers;

        await window.logAdminAction(
            'teams:edit_capacity',
            team?.name || teamId,
            `Updated max_members capacity to ${maxMembers}`
        );

        window.showToast?.(`Squad capacity updated to ${maxMembers} seats.`, 'success');
        window.openManageMembersModalDirect(teamId);
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('info');
            loadTeamDetailTabContent('stats');
        }
        await window.fetchTeams();
    } catch (err) {
        console.error('Update Capacity Error:', err);
        window.showToast?.('Failed to update capacity: ' + err.message, 'error');
    }
};

window.submitChangeLeader = async () => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('leaders:change_team') && !can('teams:edit') && !isOwner) {
        window.showToast?.('You do not have permission to change the team leader.', 'error');
        return;
    }
    const teamId = document.getElementById('mm-team-id').value;
    const newLeaderId = document.getElementById('mm-leader-select').value;
    if (!teamId || !newLeaderId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    if (team.leader_id === newLeaderId) {
        alert("This student is already the current leader of the team.");
        return;
    }
    
    const oldLeaderId = team.leader_id;
    
    try {
        // 1. Update team table leader_id
        const { error: teamErr } = await supabase
            .from('teams')
            .update({ leader_id: newLeaderId })
            .eq('id', teamId);
            
        if (teamErr) throw teamErr;
        
        // 2. Change roles in profiles
        // Update new leader role to leader
        await supabase.from('profiles').update({ role: 'leader' }).eq('id', newLeaderId);
        
        // Demote old leader to student
        if (oldLeaderId) {
            await supabase.from('profiles').update({ role: 'student' }).eq('id', oldLeaderId);
        }
        
        await window.logAdminAction(
            'teams:change_leader',
            team.name,
            `Changed team leader to new leader.`
        );
        
        alert("Team leader updated successfully.");
        
        // Reload modal data
        selectedTeam = allTeams.find(t => t.id === teamId);
        if (selectedTeam) selectedTeam.leader_id = newLeaderId;
        
        window.openManageMembersModalDirect(teamId);
        window.fetchTeams();
        
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('info');
            loadTeamDetailTabContent('members');
        }
    } catch (err) {
        console.error("Change Leader Error:", err);
        alert("Failed to change team leader: " + err.message);
    }
};

window.makeLeaderDirect = async (memberId) => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('leaders:change_team') && !can('teams:edit') && !isOwner) {
        window.showToast?.('You do not have permission to change the team leader.', 'error');
        return;
    }
    const teamId = document.getElementById('td-current-team-id').value;
    if (!teamId || !memberId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    const confirmed = await window.showCustomConfirm(
        "Assign Team Leader",
        `Are you sure you want to appoint this member as the Team Leader?`,
        null,
        null,
        'warning'
    );
    if (!confirmed) return;
    
    const oldLeaderId = team.leader_id;
    
    try {
        await supabase.from('teams').update({ leader_id: memberId }).eq('id', teamId);
        await supabase.from('profiles').update({ role: 'leader' }).eq('id', memberId);
        if (oldLeaderId) {
            await supabase.from('profiles').update({ role: 'student' }).eq('id', oldLeaderId);
        }
        
        await window.logAdminAction('teams:change_leader', team.name, 'Changed team leader');
        alert("Team leader updated successfully.");
        
        // Refresh local memory and views
        const { data: updatedTeams } = await supabase.from('teams').select('*, leader:profiles!teams_leader_id_fkey(id, full_name, email)');
        if (updatedTeams) allTeams = updatedTeams;
        selectedTeam = allTeams.find(t => t.id === teamId);
        
        loadTeamDetailTabContent('info');
        loadTeamDetailTabContent('members');
        window.fetchTeams();
    } catch (err) {
        console.error(err);
        alert("Failed to assign team leader.");
    }
};

window.submitAddTeamMember = async () => {
    const teamId = document.getElementById('mm-team-id').value;
    const memberId = document.getElementById('mm-add-member-select').value;
    if (!teamId || !memberId) {
        window.showToast?.("Please select a student first to add to the team.", "error");
        return;
    }
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;

    const currentMembers = profilesList.filter(p => p.team_id === teamId);
    const currentCap = normalizeTeamMaxMembers(team.max_members, DEFAULT_TEAM_MAX_MEMBERS);
    
    try {
        if (isTeamFull(currentMembers.length, currentCap)) {
            const nextCap = currentMembers.length + 1;
            const confirmed = await window.showCustomConfirm(
                "Squad Capacity Reached",
                `This team is currently at capacity (${currentMembers.length}/${currentCap}). Expand team capacity to ${nextCap} members and add this student?`,
                null,
                null,
                'warning'
            );
            if (!confirmed) return;

            const { error: capErr } = await supabase
                .from('teams')
                .update({ max_members: nextCap })
                .eq('id', teamId);
            if (capErr && !(capErr.message?.includes('column') && capErr.message?.includes('max_members'))) {
                throw capErr;
            }
            team.max_members = nextCap;
            if (selectedTeam && selectedTeam.id === teamId) selectedTeam.max_members = nextCap;
        }

        const { error } = await supabase
            .from('profiles')
            .update({ team_id: teamId })
            .eq('id', memberId);
            
        if (error) throw error;
        
        await window.logAdminAction(
            'teams:add_member',
            team.name,
            `Added new member to team`
        );
        
        window.showToast?.("Member added to the team successfully.", "success");
        
        // Refresh data
        const { data: profs } = await supabase.from('profiles').select('*');
        if (profs) profilesList = profs;
        
        window.openManageMembersModalDirect(teamId);
        await window.fetchTeams();
        
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('info');
            loadTeamDetailTabContent('members');
        }
    } catch (err) {
        console.error("Add Member Error:", err);
        window.showToast?.("Failed to add member: " + err.message, "error");
    }
};

window.removeTeamMemberDirect = async (memberId) => {
    const teamId = document.getElementById('mm-team-id').value || document.getElementById('td-current-team-id').value;
    if (!teamId || !memberId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    const member = profilesList.find(p => p.id === memberId);
    const mName = member ? member.full_name : 'Member';
    
    const confirmed = await window.showCustomConfirm(
        "Remove Team Member",
        `Are you sure you want to permanently remove "${mName}" from the team?`,
        null,
        null,
        'danger'
    );
    if (!confirmed) return;
    
    const isLeader = team && team.leader_id === memberId;
    
    try {
        // 1. Reset team_id and demote to student
        const { error } = await supabase
            .from('profiles')
            .update({
                team_id: null,
                role: 'student'
            })
            .eq('id', memberId);
            
        if (error) throw error;
        
        // 2. If it was leader, reset leader_id on teams
        if (isLeader) {
            await supabase.from('teams').update({ leader_id: null }).eq('id', teamId);
            if (selectedTeam) selectedTeam.leader_id = null;
        }
        
        await window.logAdminAction(
            'teams:remove_member',
            team ? team.name : 'Team',
            `Removed member ${mName} from team`
        );
        
        alert("Member removed from the team successfully.");
        
        // Refresh
        const { data: profs } = await supabase.from('profiles').select('*');
        if (profs) profilesList = profs;
        
        const { data: teamsData } = await supabase.from('teams').select('*, leader:profiles!teams_leader_id_fkey(id, full_name, email)');
        if (teamsData) allTeams = teamsData;
        if (selectedTeam) selectedTeam = allTeams.find(t => t.id === teamId);
        
        // Refresh active views
        const modal = document.getElementById('manage-members-modal');
        if (modal && !modal.classList.contains('hidden')) {
            window.openManageMembersModalDirect(teamId);
        }
        
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('info');
            loadTeamDetailTabContent('members');
        }
        
        window.fetchTeams();
    } catch (err) {
        console.error("Remove Member Error:", err);
        alert("Failed to remove member: " + err.message);
    }
};

// --- Courses Management ---
window.openManageCoursesModal = () => {
    if (!selectedTeam) return;
    const teamId = selectedTeam.id;
    
    document.getElementById('mc-team-id').value = teamId;
    
    const assignedCourses = Array.isArray(selectedTeam.courses_plan) ? selectedTeam.courses_plan : [];
    
    // List checkboxes
    const list = document.getElementById('mc-courses-list');
    list.innerHTML = coursesList.map(c => {
        const isChecked = assignedCourses.includes(c.id) || assignedCourses.includes(c.course_id);
        const name = c.title || c.name || 'Course';
        const track = tracksMap[c.track_id] || 'General';
        
        return `
            <label class="flex items-center gap-3 bg-white/5 px-4 py-2.5 rounded-xl border border-white/5 hover:bg-white/10 transition-all text-xs cursor-pointer select-none text-left">
                <input type="checkbox" name="mc-course" value="${c.id}" ${isChecked ? 'checked' : ''} class="w-4 h-4 rounded text-teal-600 focus:ring-teal-500 accent-teal-500 cursor-pointer">
                <div>
                    <div class="font-bold text-white">${name}</div>
                    <div class="text-[10px] text-gray-500 mt-0.5">Track: ${track}</div>
                </div>
            </label>
        `;
    }).join('');
    
    document.getElementById('manage-courses-modal').classList.remove('hidden');
};

window.submitSaveTeamCourses = async () => {
    const teamId = document.getElementById('mc-team-id').value;
    if (!teamId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    const checkboxes = document.querySelectorAll('input[name="mc-course"]:checked');
    const newCoursesPlan = Array.from(checkboxes).map(c => c.value);
    
    try {
        const { error } = await supabase
            .from('teams')
            .update({ courses_plan: newCoursesPlan })
            .eq('id', teamId);
            
        if (error) throw error;
        
        await window.logAdminAction(
            'teams:assign_courses',
            team.name,
            `Updated team study plan and assigned courses.`
        );
        
        alert("Study plan saved and courses updated successfully.");
        document.getElementById('manage-courses-modal').classList.add('hidden');
        
        // Refresh details modal if it is open
        if (selectedTeam && selectedTeam.id === teamId) {
            selectedTeam.courses_plan = newCoursesPlan;
            loadTeamDetailTabContent('info');
            loadTeamDetailTabContent('courses');
        }
        
        window.fetchTeams();
    } catch (err) {
        console.error("Save Courses Plan Error:", err);
        alert("Failed to save courses plan: " + err.message);
    }
};

// --- Tasks Management ---
window.openManageTasksModal = () => {
    if (!selectedTeam) return;
    const teamId = selectedTeam.id;
    
    document.getElementById('mt-team-id').value = teamId;
    
    // Clear Form inputs
    document.getElementById('mt-task-title').value = '';
    document.getElementById('mt-task-type').value = 'custom';
    document.getElementById('mt-task-desc').value = '';
    document.getElementById('mt-task-due').value = '';
    document.getElementById('mt-content-selector-wrapper').classList.add('hidden');
    
    loadTeamTasksList(teamId);
    
    document.getElementById('manage-tasks-modal').classList.remove('hidden');
};

async function loadTeamTasksList(teamId) {
    const container = document.getElementById('mt-tasks-list');
    container.innerHTML = '<div class="text-xs text-gray-500 text-center py-4">Loading assigned tasks...</div>';
    
    try {
        const { data, error } = await supabase
            .from('team_tasks')
            .select('*')
            .eq('team_id', teamId)
            .order('created_at', { ascending: false });
            
        if (error) throw error;
        
        if (!data || data.length === 0) {
            container.innerHTML = '<div class="text-xs text-gray-500 text-center py-4">No tasks assigned to this team yet.</div>';
            return;
        }
        
        container.innerHTML = data.map(task => {
            const due = task.due_date ? new Date(task.due_date).toLocaleDateString('en-US') : 'No deadline';
            
            return `
                <div class="flex items-center justify-between bg-white/5 p-3 rounded-xl border border-white/5 text-xs">
                    <div>
                        <div class="font-bold text-white">${task.title}</div>
                        <div class="text-[10px] text-gray-500 mt-1">Type: ${task.type} | Due: ${due}</div>
                    </div>
                    <button onclick="window.deleteTeamTaskDirect('${task.id}')" class="text-red-500 hover:text-red-400 p-1 font-bold" title="Delete Task"><i class="fas fa-trash-can"></i></button>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.error("Load Tasks List Error:", err);
        container.innerHTML = '<div class="text-xs text-red-500 text-center py-4">Failed to load tasks list.</div>';
    }
}

window.onTaskTypeChange = () => {
    const type = document.getElementById('mt-task-type').value;
    const wrapper = document.getElementById('mt-content-selector-wrapper');
    const select = document.getElementById('mt-task-content');
    
    if (type === 'custom') {
        wrapper.classList.add('hidden');
        select.removeAttribute('required');
        return;
    }
    
    wrapper.classList.remove('hidden');
    select.setAttribute('required', 'required');
    
    if (type === 'course_project') {
        select.innerHTML = projectsList.map(p => `<option value="${p.id}">${p.title || 'Project'}</option>`).join('');
    } else if (type === 'quiz') {
        select.innerHTML = quizzesList.map(q => `<option value="${q.quiz_id}">${q.title || 'Quiz'}</option>`).join('');
    } else if (type === 'video') {
        // Find course materials that are videos
        const videos = coursesList.flatMap(c => Array.isArray(c.materials) ? c.materials : [])
            .filter(m => m.type === 'video' || m.format === 'video');
            
        if (videos.length === 0) {
            select.innerHTML = '<option value="">No videos registered in the system</option>';
        } else {
            select.innerHTML = videos.map(v => `<option value="${v.id}">${v.title || 'Educational Video'}</option>`).join('');
        }
    }
};

window.submitAssignTask = async (e) => {
    e.preventDefault();
    const teamId = document.getElementById('mt-team-id').value;
    if (!teamId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    const title = document.getElementById('mt-task-title').value.trim();
    const type = document.getElementById('mt-task-type').value;
    const description = document.getElementById('mt-task-desc').value.trim();
    const week_id = document.getElementById('mt-task-week').value;
    const due_date = document.getElementById('mt-task-due').value;
    
    let content_id = null;
    if (type !== 'custom') {
        content_id = document.getElementById('mt-task-content').value;
    }
    
    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No active administrator session found");
        
        // 1. Create task row in team_tasks
        const teamMembers = profilesList.filter(p => p.team_id === teamId);
        const taskData = {
            team_id: teamId,
            content_id: content_id,
            title,
            description,
            type,
            week_id,
            due_date: due_date ? new Date(due_date).toISOString() : null,
            assigned_by: user.id,
            stats: {
                started_count: 0,
                total_students: teamMembers.length,
                completed_count: 0
            }
        };
        
        const { data: newTask, error } = await supabase
            .from('team_tasks')
            .insert([taskData])
            .select()
            .single();
            
        if (error) throw error;
        
        // 2. Append to team weekly_tasks JSON array in teams table
        const currentTasks = Array.isArray(team.weekly_tasks) ? team.weekly_tasks : [];
        const updatedTasks = [...currentTasks, newTask.id];
        await supabase.from('teams').update({ weekly_tasks: updatedTasks }).eq('id', teamId);
        team.weekly_tasks = updatedTasks;
        
        // 3. Send system notifications to all members of the team
        if (teamMembers.length > 0) {
            const notifs = teamMembers.map(m => ({
                user_id: m.id,
                title: `📋 New Team Task: ${title}`,
                message: `A new task has been assigned to your team by ZDC Administration. Please review and complete it before the deadline.`,
                type: 'info'
            }));
            await supabase.from('system_notifications').insert(notifs);
        }
        
        await window.logAdminAction(
            'teams:assign_task',
            team.name,
            `Assigned new task to team: ${title}`
        );
        
        alert("Task assigned to the team successfully.");
        
        // Refresh list
        loadTeamTasksList(teamId);
        
        // Refresh details modal view if open
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('tasks');
        }
        
        window.fetchTeams();
    } catch (err) {
        console.error("Assign Task Error:", err);
        alert("Failed to assign task: " + err.message);
    }
};

window.deleteTeamTaskDirect = async (taskId) => {
    const confirmed = await window.showCustomConfirm(
        "Delete Task",
        "Are you sure you want to delete and cancel this team task?",
        null,
        null,
        'danger'
    );
    if (!confirmed) return;
    
    const teamId = document.getElementById('mt-team-id').value || document.getElementById('td-current-team-id').value;
    const team = allTeams.find(t => t.id === teamId);
    
    try {
        // 1. Delete task row
        const { error } = await supabase
            .from('team_tasks')
            .delete()
            .eq('id', taskId);
            
        if (error) throw error;
        
        // 2. Remove task from team weekly_tasks JSON array
        if (team && Array.isArray(team.weekly_tasks)) {
            const updated = team.weekly_tasks.filter(id => id !== taskId);
            await supabase.from('teams').update({ weekly_tasks: updated }).eq('id', teamId);
            team.weekly_tasks = updated;
        }
        
        await window.logAdminAction(
            'teams:delete_task',
            team ? team.name : 'Team',
            `Deleted team task`
        );
        
        alert("Task deleted successfully.");
        
        const modal = document.getElementById('manage-tasks-modal');
        if (modal && !modal.classList.contains('hidden')) {
            loadTeamTasksList(teamId);
        }
        
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('tasks');
        }
        
        window.fetchTeams();
    } catch (err) {
        console.error("Delete Task Error:", err);
        alert("Failed to delete task: " + err.message);
    }
};

// --- Delete Announcement ---
window.deleteTeamPostDirect = async (postId) => {
    const confirmed = await window.showCustomConfirm(
        "Delete Announcement",
        "Do you want to permanently delete this announcement from the team?",
        null,
        null,
        'danger'
    );
    if (!confirmed) return;
    const teamId = document.getElementById('td-current-team-id').value;
    
    try {
        const { error } = await supabase
            .from('team_posts')
            .delete()
            .eq('id', postId);
            
        if (error) throw error;
        
        alert("Announcement deleted successfully.");
        if (selectedTeam && selectedTeam.id === teamId) {
            loadTeamDetailTabContent('posts');
        }
    } catch (err) {
        console.error(err);
        alert("Failed to delete announcement.");
    }
};

// --- Send Team Notifications ---
window.openSendNotificationModal = () => {
    if (!selectedTeam) return;
    const teamId = selectedTeam.id;
    
    document.getElementById('sn-team-id').value = teamId;
    document.getElementById('sn-notif-title').value = '';
    document.getElementById('sn-notif-message').value = '';
    document.getElementById('sn-notif-type').value = 'info';
    
    document.getElementById('send-team-notification-modal').classList.remove('hidden');
};

window.submitSendTeamNotification = async (e) => {
    e.preventDefault();
    const teamId = document.getElementById('sn-team-id').value;
    if (!teamId) return;
    
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    const title = document.getElementById('sn-notif-title').value.trim();
    const message = document.getElementById('sn-notif-message').value.trim();
    const type = document.getElementById('sn-notif-type').value;
    
    try {
        const teamMembers = profilesList.filter(p => p.team_id === teamId);
        if (teamMembers.length === 0) {
            alert("There are no members in this team to send a notification to.");
            return;
        }
        
        // 1. Insert notification records
        const notifs = teamMembers.map(m => ({
            user_id: m.id,
            title,
            message,
            type,
            read: false
        }));
        
        const { error } = await supabase.from('system_notifications').insert(notifs);
        if (error) throw error;
        
        // 2. Also insert announcement in team_posts if type is announcement
        if (type === 'announcement') {
            await supabase.from('team_posts').insert([{
                team_id: teamId,
                type: 'announcement',
                title,
                content: message,
                creator_name: 'ZDC Administration',
                is_pinned: false,
                target_members: ['all']
            }]);
        }
        
        await window.logAdminAction(
            'teams:send_notification',
            team.name,
            `Sent broadcast notification to members: "${title}"`
        );
        
        alert("Team notification sent successfully.");
        document.getElementById('send-team-notification-modal').classList.add('hidden');
        
        if (selectedTeam && selectedTeam.id === teamId && type === 'announcement') {
            loadTeamDetailTabContent('posts');
        }
    } catch (err) {
        console.error("Send Notification Error:", err);
        alert("Failed to send notification: " + err.message);
    }
};

// --- Delete Team Account ---
window.deleteTeamAccount = async () => {
    if (!selectedTeam) return;
    await window.deleteTeamAccountDirect(selectedTeam.id);
};

window.deleteTeamAccountDirect = async (teamId) => {
    const team = allTeams.find(t => t.id === teamId);
    if (!team) return;
    
    // Check permission
    const isAdminOwner = window.getAdminProfile()?.role?.toLowerCase() === 'owner';
    const hasDeletePerm = window.hasPermission('teams:delete');
    
    if (!isAdminOwner && !hasDeletePerm) {
        alert("Sorry, you do not have sufficient permissions to delete a team.");
        return;
    }
    
    const promptMsg = `⚠️ Critical Warning:\nAre you sure you want to permanently delete team "${team.name}" from the platform?\n\nThis action will:\n1. Remove all students from this team and reset their team membership.\n2. Delete all tasks, announcements, and invitations for this team.\n3. This action cannot be undone.`;
    const confirmed = await window.showCustomConfirm(
        "Permanently Delete Team",
        promptMsg,
        null,
        null,
        'danger'
    );
    if (!confirmed) return;
    
    try {
        console.log("Delete team transaction start for ID:", teamId);
        
        // 1. Reset team_id and role on members
        const resMem = await supabase
            .from('profiles')
            .update({
                team_id: null,
                role: 'student'
            })
            .eq('team_id', teamId);
        console.log("Profiles reset result:", resMem);
        if (resMem.error) throw resMem.error;
        
        // 2. Delete tasks, announcements, invites, and logs
        const resTasks = await supabase.from('team_tasks').delete().eq('team_id', teamId);
        console.log("team_tasks delete result:", resTasks);
        const resPosts = await supabase.from('team_posts').delete().eq('team_id', teamId);
        console.log("team_posts delete result:", resPosts);
        const resInv = await supabase.from('team_invitations').delete().eq('from_team_id', teamId);
        console.log("team_invitations delete result:", resInv);
        const resLogs = await supabase.from('team_score_logs').delete().eq('team_id', teamId);
        console.log("team_score_logs delete result:", resLogs);
        
        // 3. Delete team row
        const resTeam = await supabase
            .from('teams')
            .delete({ count: 'exact' })
            .eq('id', teamId);
        console.log("Teams delete result:", resTeam);
        if (resTeam.error) throw resTeam.error;
        
        await window.logAdminAction(
            'teams:delete',
            team.name,
            `Permanently deleted team and cleared member affiliations`
        );
        
        alert("Team deleted completely.");
        
        // Close modals if open
        document.getElementById('team-details-modal').classList.add('hidden');
        document.getElementById('manage-members-modal').classList.add('hidden');
        
        selectedTeam = null;
        window.fetchTeams();
    } catch (err) {
        console.error("Delete Team Error:", err);
        alert("Failed to delete team: " + err.message);
    }
};

// ==========================================
// 📊 EXPORT TEAMS TO CSV
// ==========================================
window.exportTeamsToCSV = () => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('reports:export:excel') && !can('dashboard:export') && !can('manage_reports') && !isOwner) {
        window.showToast?.('You do not have permission to export team reports and data.', 'error');
        return;
    }

    if (!allTeams || allTeams.length === 0) {
        window.showToast?.('No team data available to export.', 'info');
        return;
    }

    const headers = ['Team Name', 'Leader', 'University', 'Governorate', 'Track', 'Members', 'Max Members', 'Average XP', 'Total XP', 'Status', 'Created At'];
    refreshEnrichedTeams();
    const sorted = [...allTeams].sort(compareTeamsByAverage);
    const rows = sorted.map(t => [
        t.name || '',
        t.leader_name || t.leader?.full_name || '',
        t.university || '',
        t.governorate || '',
        typeof tracksMap !== 'undefined' ? (tracksMap[t.specialization] || t.specialization || '') : (t.specialization || ''),
        t.member_count ?? 0,
        t.max_members ?? DEFAULT_TEAM_MAX_MEMBERS,
        t.average_score ?? 0,
        t.total_score || 0,
        t.status === 'frozen' ? 'Frozen' : 'Active',
        t.created_at ? new Date(t.created_at).toLocaleDateString('en-US') : ''
    ]);

    if (window.exportToCSV) {
        window.exportToCSV('zdc_teams_export.csv', headers, rows);
    } else {
        window.showToast?.('Export prepared successfully.', 'success');
    }
};
