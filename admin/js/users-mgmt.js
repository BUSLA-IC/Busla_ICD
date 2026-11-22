import { supabase } from '../../js/supabase-config.js';
import { RANKS_DATA } from '../../js/badges-data.js';
import { TEAM_RANKS_DATA } from '../../js/team-badges-data.js';
import {
    buildTeamMemberStatsMap,
    enrichTeamWithAverageMetrics,
    compareTeamsByAverage,
    computeTeamAverageMetrics,
    getTeamRankObject
} from '../../js/team-scoring-core.js';

// ==========================================
// 🚀 STATE MANAGEMENT
// ==========================================
let allUsers = [];
let filteredUsers = [];
let allEnrollments = [];
let selectedUser = null;
let selectedUserRole = 'student'; // 'student' or 'leader'
let currentCategory = 'student'; // 'student' or 'leader' (tab switcher)
let adminRoles = []; // Store list of administrative roles from database

// Global LMS Data cache for calculations
let globalCourses = [];
let globalPhases = [];
let globalMaterials = [];
let globalTracks = [];
let globalTeams = [];

// Charts instances to prevent duplicates
let xpChartInstance = null;
let activityChartInstance = null;

// Leader Performance Tab sub-state
let leaderTeamMembers = [];
let leaderComparisonSortCol = 'name';
let leaderComparisonSortAsc = true;

// ==========================================
// 💡 TRANSLATIONS & RESOLVERS
// ==========================================
function resolveImageUrl(url, type) {
    if (url && url.startsWith('http')) return url;
    if (type === 'user') return '../../assets/icons/zdc-icon-192.png';
    return '../../assets/icons/zdc-icon-192.png';
}

function translateUni(val) {
    if (window.translateUni) return window.translateUni(val);
    return val || 'Unspecified';
}

// Map user role to text & CSS color class
function getUserRoleLabel(role) {
    const r = String(role).trim().toLowerCase();
    if (r === 'student') return { text: 'Student', color: 'text-teal-400 bg-teal-500/10 border-teal-500/20' };
    if (r === 'leader') return { text: 'Team Leader', color: 'text-purple-400 bg-purple-500/10 border-purple-500/20' };
    if (r === 'admin') return { text: 'Admin', color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' };
    if (r === 'owner') return { text: 'Owner', color: 'text-red-400 bg-red-500/10 border-red-500/20' };
    if (r === 'pending') return { text: 'Pending Activation', color: 'text-yellow-500 bg-yellow-500/10 border-yellow-500/20' };
    if (r.startsWith('suspended')) return { text: 'Suspended', color: 'text-red-500 bg-red-500/10 border-red-500/20' };
    return { text: role || 'Unknown', color: 'text-gray-400 bg-gray-500/10 border-gray-500/20' };
}

// Get user status classification: 'active', 'suspended', 'pending'
function getUserStatus(role) {
    const r = String(role).trim().toLowerCase();
    if (r === 'pending') return 'pending';
    if (r.startsWith('suspended') || r === 'suspended') return 'suspended';
    return 'active';
}

// Calculate user rank from XP
function getRankData(points) {
    if (!RANKS_DATA || RANKS_DATA.length === 0) {
        return { title: 'Trainee', color: 'text-gray-400 bg-gray-400/10', level: 1, stage_color: '#888888' };
    }
    let rank = RANKS_DATA[0];
    for (let i = 0; i < RANKS_DATA.length; i++) {
        if (points >= RANKS_DATA[i].points_required) rank = RANKS_DATA[i];
        else break;
    }
    return rank;
}

// ==========================================
// ⚙️ INITIALIZATION
// ==========================================
window.initUsersMgmt = async () => {
    console.log("👤 [Users Mgmt] Initializing...");
    const tbody = document.getElementById('users-table-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-b-primary text-2xl"></i></td></tr>`;

    try {
        // Load global static/course data once if empty
        if (globalCourses.length === 0) {
            const [cRes, pRes, mRes, tRes, teamsRes, adminRolesRes] = await Promise.all([
                supabase.from('courses').select('*'),
                supabase.from('phases').select('*'),
                supabase.from('course_materials').select('*').order('order_index', { ascending: true }),
                supabase.from('tracks').select('*'),
                supabase.from('teams').select('*'),
                supabase.from('admin_roles').select('name')
            ]);
            
            globalCourses = cRes.data || [];
            globalPhases = pRes.data || [];
            globalMaterials = mRes.data || [];
            globalTracks = tRes.data || [];
            globalTeams = teamsRes.data || [];
            adminRoles = (adminRolesRes.data || []).map(r => String(r.name).toLowerCase().trim());
        }

        await window.fetchUsersData();
    } catch (err) {
        console.error("Initialization Error:", err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-red-500">An error occurred while loading curriculum data.</td></tr>`;
    }
};

// Fetch profiles and enrollments
window.fetchUsersData = async () => {
    const tbody = document.getElementById('users-table-body');
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-b-primary text-2xl"></i></td></tr>`;

    try {
        // Fetch profiles & active teams
        const [profilesRes, enrollmentsRes, teamsRes] = await Promise.all([
            supabase.from('profiles').select('*').order('created_at', { ascending: false }),
            supabase.from('enrollments').select('*'),
            supabase.from('teams').select('*')
        ]);

        if (profilesRes.error) throw profilesRes.error;
        if (enrollmentsRes.error) throw enrollmentsRes.error;

        const rawProfiles = profilesRes.data || [];
        allEnrollments = enrollmentsRes.data || [];
        globalTeams = teamsRes.data || [];

        // Exclude administrative users
        const knownAdminRoles = ['owner', 'master admin', 'admin', 'content admin', 'review admin', 'team admin', 'content manager', 'review manager', 'team manager', 'leader supervisor', 'team reviewer', 'project reviewer', 'support'];
        allUsers = rawProfiles.filter(p => {
            const role = String(p.role || '').toLowerCase().trim();
            if (adminRoles.includes(role)) return false;
            if (knownAdminRoles.includes(role)) return false;
            return true;
        });

        // Refresh stats cards
        updateStatsCards();

        // Build advanced filter options dynamically
        populateFilterDropdowns();

        // Apply filters & render
        window.filterUsers();
    } catch (err) {
        console.error("Fetch Users Error:", err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-red-500">An error occurred while loading user accounts.</td></tr>`;
    }
};

// Update top statistics cards
function updateStatsCards() {
    const totalStudents = allUsers.filter(u => {
        const r = String(u.role).toLowerCase();
        return r === 'student' || r === 'suspended_student';
    }).length;

    const totalLeaders = allUsers.filter(u => {
        const r = String(u.role).toLowerCase();
        return r === 'leader' || r === 'suspended_leader';
    }).length;

    const activeStudents = allUsers.filter(u => u.role === 'student').length;
    const activeLeaders = allUsers.filter(u => u.role === 'leader').length;

    const studentsNoTeam = allUsers.filter(u => {
        const r = String(u.role).toLowerCase();
        return (r === 'student' || r === 'suspended_student') && !u.team_id;
    }).length;

    const leadersWithTeam = allUsers.filter(u => {
        const r = String(u.role).toLowerCase();
        const isLeader = r === 'leader' || r === 'suspended_leader';
        return isLeader && globalTeams.some(t => t.leader_id === u.id);
    }).length;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const newUsers = allUsers.filter(u => u.created_at && new Date(u.created_at) >= sevenDaysAgo).length;

    const sStudents = document.getElementById('stat-mgmt-students');
    const sLeaders = document.getElementById('stat-mgmt-leaders');
    const sActiveStudents = document.getElementById('stat-mgmt-active-students');
    const sActiveLeaders = document.getElementById('stat-mgmt-active-leaders');
    const sStudentsNoTeam = document.getElementById('stat-mgmt-students-no-team');
    const sLeadersWithTeam = document.getElementById('stat-mgmt-leaders-with-team');
    const sNewUsers = document.getElementById('stat-mgmt-new-users');

    if (sStudents) sStudents.innerText = totalStudents;
    if (sLeaders) sLeaders.innerText = totalLeaders;
    if (sActiveStudents) sActiveStudents.innerText = activeStudents;
    if (sActiveLeaders) sActiveLeaders.innerText = activeLeaders;
    if (sStudentsNoTeam) sStudentsNoTeam.innerText = studentsNoTeam;
    if (sLeadersWithTeam) sLeadersWithTeam.innerText = leadersWithTeam;
    if (sNewUsers) sNewUsers.innerText = newUsers;
}

// Populate dropdown filters dynamically
function populateFilterDropdowns() {
    const unis = new Set();
    const faculties = new Set();
    const depts = new Set();
    const years = new Set();
    const govs = new Set();
    const ranks = new Set();

    allUsers.forEach(u => {
        if (u.university) unis.add(u.university);
        if (u.faculty) faculties.add(u.faculty);
        if (u.department) depts.add(u.department);
        if (u.academic_year) years.add(u.academic_year);
        if (u.governorate) govs.add(u.governorate);
        if (u.current_rank) ranks.add(u.current_rank);
    });

    const populate = (id, items) => {
        const select = document.getElementById(id);
        if (!select) return;
        select.innerHTML = '<option value="all">All</option>';
        [...items].sort().forEach(item => {
            const translated = id === 'filter-user-uni' ? translateUni(item) : item;
            select.innerHTML += `<option value="${item}">${translated}</option>`;
        });
    };

    populate('filter-user-uni', unis);
    populate('filter-user-faculty', faculties);
    populate('filter-user-dept', depts);
    populate('filter-user-year', years);
    populate('filter-user-gov', govs);
    populate('filter-user-rank', ranks);

    // Populate Teams filter
    const teamSelect = document.getElementById('filter-user-team');
    if (teamSelect) {
        teamSelect.innerHTML = '<option value="all">All</option>';
        globalTeams.forEach(t => {
            teamSelect.innerHTML += `<option value="${t.id}">${t.name}</option>`;
        });
    }
}

// ==========================================
// 🔍 SEARCH & FILTERING
// ==========================================
window.switchUsersTab = (category) => {
    currentCategory = category;
    
    // Toggle active button CSS
    const sBtn = document.getElementById('btn-users-tab-students');
    const lBtn = document.getElementById('btn-users-tab-leaders');
    
    if (category === 'student') {
        sBtn?.classList.add('bg-white/10', 'text-white');
        sBtn?.classList.remove('text-gray-400');
        lBtn?.classList.remove('bg-white/10', 'text-white');
        lBtn?.classList.add('text-gray-400');
    } else {
        lBtn?.classList.add('bg-white/10', 'text-white');
        lBtn?.classList.remove('text-gray-400');
        sBtn?.classList.remove('bg-white/10', 'text-white');
        sBtn?.classList.add('text-gray-400');
    }

    window.filterUsers();
};

window.filterUsers = () => {
    const search = document.getElementById('users-filter-search')?.value.trim().toLowerCase() || '';
    
    const uni = document.getElementById('filter-user-uni')?.value || 'all';
    const faculty = document.getElementById('filter-user-faculty')?.value || 'all';
    const dept = document.getElementById('filter-user-dept')?.value || 'all';
    const year = document.getElementById('filter-user-year')?.value || 'all';
    const gov = document.getElementById('filter-user-gov')?.value || 'all';
    const team = document.getElementById('filter-user-team')?.value || 'all';
    const rank = document.getElementById('filter-user-rank')?.value || 'all';
    const status = document.getElementById('filter-user-status')?.value || 'all';

    filteredUsers = allUsers.filter(u => {
        const role = String(u.role).toLowerCase();
        
        // 1. Separate tabs: Students vs Leaders
        if (currentCategory === 'student') {
            // Students are students, pending users, or suspended students
            const isStudentType = role === 'student' || role === 'suspended_student' || role === 'pending' || role === 'suspended';
            if (!isStudentType) return false;
        } else {
            // Leaders are leaders or suspended leaders (exclude admin and owner)
            const isLeaderType = role === 'leader' || role === 'suspended_leader';
            if (!isLeaderType) return false;
        }

        // 2. Search Box
        const name = (u.full_name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const id = (u.id || '').toLowerCase();
        const matchSearch = name.includes(search) || email.includes(search) || id.includes(search);
        if (!matchSearch) return false;

        // 3. Dropdowns
        if (uni !== 'all' && u.university !== uni) return false;
        if (faculty !== 'all' && u.faculty !== faculty) return false;
        if (dept !== 'all' && u.department !== dept) return false;
        if (year !== 'all' && u.academic_year !== year) return false;
        if (gov !== 'all' && u.governorate !== gov) return false;
        if (team !== 'all' && u.team_id !== team) return false;
        if (rank !== 'all' && u.current_rank !== rank) return false;
        
        if (status !== 'all') {
            const uStatus = getUserStatus(u.role);
            if (uStatus !== status) return false;
        }

        return true;
    });

    renderUsersTable(filteredUsers);
};

// ==========================================
// 📊 TABLE RENDERING
// ==========================================
async function renderUsersTable(data) {
    const tbody = document.getElementById('users-table-body');
    const mobileCards = document.getElementById('users-mobile-cards');
    if (!tbody && !mobileCards) return;

    if (data.length === 0) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-gray-500">No users match the current search filter.</td></tr>`;
        if (mobileCards) mobileCards.innerHTML = `<div class="p-8 text-center text-gray-500 bg-b-surface border border-white/5 rounded-2xl text-xs">No users match the current search filter.</div>`;
        return;
    }

    // Permission checks
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;

    const canViewStudents = can('users:view') || can('manage_users') || isOwner;
    const canViewLeaders = can('leaders:view') || can('manage_users') || isOwner;

    // Filter data according to view permissions
    const visibleData = data.filter(u => {
        const isLeader = u.role === 'leader' || u.role === 'suspended_leader';
        if (isLeader) return canViewLeaders;
        return canViewStudents;
    });

    const mapped = visibleData.map(user => {
        const photo = resolveImageUrl(user.avatar_url, 'user');
        const roleLabel = getUserRoleLabel(user.role);
        
        // 1. Calculate Course Enrollments Progress
        const userEnrollments = allEnrollments.filter(e => e.user_id === user.id);
        const regCount = userEnrollments.length;
        const compCount = userEnrollments.filter(e => e.is_completed).length;
        
        let avgProgress = 0;
        let lastActivity = '--';

        if (regCount > 0) {
            const totalProgress = userEnrollments.reduce((acc, curr) => acc + (curr.progress_percent || 0), 0);
            avgProgress = Math.round(totalProgress / regCount);

            // Find latest activity
            let maxDate = null;
            userEnrollments.forEach(e => {
                if (e.last_accessed_at) {
                    const d = new Date(e.last_accessed_at);
                    if (!maxDate || d > maxDate) maxDate = d;
                }
            });
            if (maxDate) {
                lastActivity = maxDate.toLocaleDateString('en-GB') + ' ' + maxDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
            }
        }

        // 2. Fetch Team Name
        const teamObj = globalTeams.find(t => t.id === user.team_id);
        const teamName = teamObj ? teamObj.name : 'No Team';

        // 3. Status Badge
        const uStatus = getUserStatus(user.role);
        let statusBadge = '';
        if (uStatus === 'active') {
            statusBadge = `<span class="px-2 py-1 rounded-md text-[10px] font-bold bg-green-500/10 border border-green-500/20 text-green-400">Active</span>`;
        } else if (uStatus === 'suspended') {
            statusBadge = `<span class="px-2 py-1 rounded-md text-[10px] font-bold bg-red-500/10 border border-red-500/20 text-red-400">Suspended</span>`;
        } else {
            statusBadge = `<span class="px-2 py-1 rounded-md text-[10px] font-bold bg-yellow-500/10 border border-yellow-500/20 text-yellow-500">Pending Activation</span>`;
        }

        const isLeader = user.role === 'leader' || user.role === 'suspended_leader';
        const canEdit = isLeader ? (can('leaders:edit') || can('manage_users') || isOwner) : (can('users:edit') || can('manage_users') || isOwner);
        const canSuspend = isLeader ? (can('leaders:suspend') || can('manage_users') || isOwner) : (can('users:suspend') || can('manage_users') || isOwner);
        const canNotify = isLeader ? (can('notifications:leader') || can('manage_notifications') || isOwner) : (can('users:notify') || can('notifications:student') || can('manage_notifications') || isOwner);
        const canResetPwd = !isLeader && (can('users:reset_pwd') || can('manage_users') || isOwner);
        const canDelete = isLeader ? (can('leaders:delete') || isOwner) : (can('users:delete') || isOwner);

        const editBtn = canEdit ? `<button onclick="window.openEditUserModal('${user.id}')" class="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 hover:bg-blue-600 hover:text-white transition-all flex items-center justify-center" title="Edit Details"><i class="fas fa-edit text-xs"></i></button>` : '';
        const suspendBtn = canSuspend ? `<button onclick="window.toggleUserSuspension('${user.id}')" class="w-8 h-8 rounded-lg ${uStatus === 'suspended' ? 'bg-green-500/10 text-green-400 hover:bg-green-500' : 'bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500'} hover:text-black transition-all flex items-center justify-center" title="${uStatus === 'suspended' ? 'Activate Account' : 'Suspend Account'}"><i class="fas ${uStatus === 'suspended' ? 'fa-user-check' : 'fa-user-slash'} text-xs"></i></button>` : '';
        const notifyBtn = canNotify ? `<button onclick="window.openSendNotificationModal('${user.id}')" class="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-400 hover:bg-purple-600 hover:text-white transition-all flex items-center justify-center" title="Send Notification"><i class="fas fa-paper-plane text-xs"></i></button>` : '';
        const resetPwdBtn = canResetPwd ? `<button onclick="window.resetUserPassword('${user.id}')" class="w-8 h-8 rounded-lg bg-gray-500/10 text-gray-400 hover:bg-white hover:text-black transition-all flex items-center justify-center" title="Reset Password"><i class="fas fa-key text-xs"></i></button>` : '';
        const deleteButton = canDelete ? `<button onclick="window.deleteUser('${user.id}')" class="w-8 h-8 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white transition-all flex items-center justify-center" title="Delete Account"><i class="fas fa-trash-alt text-xs"></i></button>` : '';

        const uRank = getRankData(user.total_xp || 0);
        const fallbackAvatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(user.full_name || 'User')}&background=222222&color=EFECE6&size=100`;

        return {
            tableRow: `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                <!-- User Profile info -->
                <td class="p-4">
                    <div class="flex items-center gap-3">
                        <img src="${photo}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='${fallbackAvatarUrl}'" class="w-10 h-10 rounded-full object-cover border border-white/10 bg-black shrink-0">
                        <div>
                            <div class="font-bold text-white text-sm flex items-center gap-2">
                                ${user.full_name || 'Unknown Member'}
                                <span class="px-1.5 py-0.5 rounded text-[8px] font-bold border ${roleLabel.color}">${roleLabel.text}</span>
                            </div>
                            <div class="text-[10px] text-gray-500 font-mono mt-0.5 select-all">${user.email || '--'}</div>
                        </div>
                    </div>
                </td>
                
                <!-- Academic details -->
                <td class="p-4 text-center">
                    <div class="text-xs text-gray-300 font-bold">${translateUni(user.university)}</div>
                    <div class="text-[10px] text-gray-500 mt-1">${user.faculty || '--'} - ${user.academic_year || '--'}</div>
                </td>

                <!-- Team -->
                <td class="p-4 text-center text-xs text-gray-300 font-bold">
                    <span class="bg-white/5 border border-white/10 rounded px-2.5 py-1">${teamName}</span>
                </td>

                <!-- Rank & XP -->
                <td class="p-4 text-center">
                    <div class="text-xs font-bold" style="color: ${uRank.stage_color || '#fff'}">${uRank.title}</div>
                    <div class="text-[10px] text-yellow-500 font-mono font-bold mt-1">${(user.total_xp || 0).toLocaleString()} XP</div>
                </td>

                <!-- Progress % -->
                <td class="p-4 text-center font-mono">
                    <div class="text-xs font-bold text-white">${avgProgress}%</div>
                    <div class="w-20 bg-white/10 h-1.5 rounded-full mt-1.5 overflow-hidden mx-auto">
                        <div class="bg-teal-500 h-full rounded-full" style="width: ${avgProgress}%"></div>
                    </div>
                </td>

                <!-- Registered / Completed Courses -->
                <td class="p-4 text-center text-xs font-mono text-gray-300">
                    <span class="font-bold">${compCount}</span> / <span class="text-gray-500">${regCount}</span>
                </td>

                <!-- Last Activity -->
                <td class="p-4 text-center text-[10px] font-mono text-gray-400">
                    ${lastActivity}
                </td>

                <!-- Status -->
                <td class="p-4 text-center">
                    ${statusBadge}
                </td>

                <!-- Actions -->
                <td class="p-4">
                    <div class="flex items-center justify-center gap-1.5">
                        <button onclick="window.openUserDetails('${user.id}')" class="px-2.5 py-1.5 rounded-lg bg-teal-500/10 text-teal-400 hover:bg-teal-500 hover:text-white transition-all text-xs font-bold border border-teal-500/20" title="View Details"><i class="fas fa-eye"></i></button>
                        ${editBtn}
                        ${suspendBtn}
                        ${notifyBtn}
                        ${resetPwdBtn}
                        <button onclick="window.copyUserProfileLink('${user.id}')" class="w-8 h-8 rounded-lg bg-white/5 text-gray-400 hover:bg-white hover:text-black transition-all flex items-center justify-center" title="Copy Profile Link"><i class="fas fa-copy text-xs"></i></button>
                        ${deleteButton}
                    </div>
                </td>
            </tr>
            `,
            mobileCard: `
            <div class="bg-b-surface border border-white/10 rounded-2xl p-3.5 space-y-3 shadow-lg">
                <!-- Top row: Avatar, Name, Role badge, Status badge -->
                <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <img src="${photo}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='${fallbackAvatarUrl}'" class="w-10 h-10 rounded-full object-cover border border-white/10 bg-black shrink-0">
                        <div class="min-w-0">
                            <div class="font-bold text-white text-sm truncate flex items-center gap-1.5">
                                <span class="truncate">${user.full_name || 'Unknown Member'}</span>
                                <span class="px-1.5 py-0.5 rounded text-[8px] font-bold border shrink-0 ${roleLabel.color}">${roleLabel.text}</span>
                            </div>
                            <div class="text-[10px] text-gray-500 font-mono truncate select-all mt-0.5">${user.email || '--'}</div>
                        </div>
                    </div>
                    <div class="shrink-0">
                        ${statusBadge}
                    </div>
                </div>

                <!-- Academic & Team Info -->
                <div class="grid grid-cols-2 gap-1.5 py-2 px-2.5 bg-black/40 border border-white/5 rounded-xl text-center">
                    <div>
                        <span class="text-[9px] text-gray-500 block">University & Faculty</span>
                        <span class="text-xs font-bold text-gray-200 truncate block mt-0.5">${translateUni(user.university)} - ${user.faculty || '--'}</span>
                    </div>
                    <div>
                        <span class="text-[9px] text-gray-500 block">Team</span>
                        <span class="text-xs font-bold text-teal-400 truncate block mt-0.5">${teamName}</span>
                    </div>
                </div>

                <!-- Progress & XP -->
                <div class="space-y-1.5 py-1 px-1">
                    <div class="flex items-center justify-between text-xs">
                        <span class="text-gray-400 font-bold" style="color: ${uRank.stage_color || '#fff'}"><i class="fas fa-medal text-[10px] mr-1"></i>${uRank.title}</span>
                        <span class="font-mono text-yellow-500 font-bold text-[11px]">${(user.total_xp || 0).toLocaleString()} XP</span>
                    </div>
                    <div class="flex items-center justify-between text-[10px] text-gray-400">
                        <span>Academic Progress (${avgProgress}%)</span>
                        <span>${compCount} of ${regCount} courses completed</span>
                    </div>
                    <div class="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
                        <div class="bg-teal-500 h-full rounded-full transition-all" style="width: ${avgProgress}%"></div>
                    </div>
                </div>

                <!-- Action Buttons -->
                <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-white/5">
                    <button onclick="window.openUserDetails('${user.id}')" class="px-3 py-1.5 rounded-lg bg-teal-500/10 text-teal-300 hover:bg-teal-500 hover:text-white transition-all text-xs font-bold border border-teal-500/20 flex items-center gap-1">
                        <i class="fas fa-eye text-[10px]"></i> Profile
                    </button>
                    <div class="flex items-center gap-1">
                        ${canEdit ? `<button onclick="window.openEditUserModal('${user.id}')" class="p-1.5 text-blue-400 hover:bg-blue-500/10 rounded-lg text-xs" title="Edit"><i class="fas fa-edit"></i></button>` : ''}
                        ${canSuspend ? `<button onclick="window.toggleUserSuspension('${user.id}')" class="p-1.5 ${uStatus === 'suspended' ? 'text-green-400 hover:bg-green-500/10' : 'text-yellow-400 hover:bg-yellow-500/10'} rounded-lg text-xs" title="${uStatus === 'suspended' ? 'Activate' : 'Suspend'}"><i class="fas ${uStatus === 'suspended' ? 'fa-user-check' : 'fa-user-slash'}"></i></button>` : ''}
                        ${canNotify ? `<button onclick="window.openSendNotificationModal('${user.id}')" class="p-1.5 text-purple-400 hover:bg-purple-500/10 rounded-lg text-xs" title="Notify"><i class="fas fa-paper-plane"></i></button>` : ''}
                        ${deleteButton}
                    </div>
                </div>
            </div>
            `
        };
    });

    if (tbody) tbody.innerHTML = mapped.map(r => r.tableRow).join('');
    if (mobileCards) mobileCards.innerHTML = mapped.map(r => r.mobileCard).join('');

}

// ==========================================
// 🖥️ DETAILS MODAL (TAB PANES LOGIC)
// ==========================================
let detailEnrollments = [];
let detailCompletedMaterials = [];
let detailQuizAttempts = [];
let detailProjectSubmissions = [];
let detailXpLogs = [];
let detailTeamTasks = [];
let detailTasksCategory = 'active'; // active, completed, overdue

window.openUserDetails = async (userId) => {
    selectedUser = allUsers.find(u => u.id === userId);
    if (!selectedUser) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const isLeader = selectedUser.role === 'leader' || selectedUser.role === 'suspended_leader';
    const allowed = isLeader ? (can('leaders:view') || can('manage_users') || isOwner) : (can('users:view') || can('manage_users') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to view this account.', 'error');
        return;
    }

    selectedUserRole = String(selectedUser.role).trim().toLowerCase();

    // Set Modal Header
    const avatar = resolveImageUrl(selectedUser.avatar_url, 'user');
    const udHeaderAv = document.getElementById('ud-header-avatar');
    if (udHeaderAv) {
        udHeaderAv.referrerPolicy = 'no-referrer';
        udHeaderAv.onerror = function() {
            this.onerror = null;
            this.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(selectedUser.full_name || 'User')}&background=222222&color=EFECE6&size=100`;
        };
        udHeaderAv.src = avatar;
    }
    document.getElementById('ud-header-name').innerText = selectedUser.full_name || 'Unknown Member';
    document.getElementById('ud-header-email').innerText = selectedUser.email || '--';

    const roleLabel = getUserRoleLabel(selectedUser.role);
    const uStatus = getUserStatus(selectedUser.role);
    const sBadge = document.getElementById('ud-header-status-badge');
    if (sBadge) {
        sBadge.className = `px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider ${
            uStatus === 'active' ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 
            uStatus === 'suspended' ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 
            'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20'
        }`;
        sBadge.innerText = uStatus === 'active' ? 'Active' : uStatus === 'suspended' ? 'Suspended' : 'Pending Activation';
    }

    // Toggle Leader tab visibility
    const leadTabBtn = document.getElementById('ud-tab-btn-leader-perf');
    if (selectedUserRole === 'leader' || selectedUserRole === 'suspended_leader') {
        leadTabBtn?.classList.remove('hidden');
    } else {
        leadTabBtn?.classList.add('hidden');
    }

    // Open Modal and display spinner while loading
    const modal = document.getElementById('user-details-modal');
    modal.classList.remove('hidden');

    // Switch default tab to Personal
    window.switchUserDetailsTab('personal');

    // Lazy load user database info
    try {
        const [enrolRes, compRes, quizRes, projRes, xpRes] = await Promise.all([
            supabase.from('enrollments').select('*').eq('user_id', userId),
            supabase.from('completed_materials').select('*').eq('user_id', userId),
            supabase.from('quiz_attempts').select('*').eq('user_id', userId).order('submitted_at', { ascending: false }),
            supabase.from('project_submissions').select('*').eq('user_id', userId).order('submitted_at', { ascending: false }),
            supabase.from('student_xp_logs').select('*').eq('user_id', userId).order('created_at', { ascending: true })
        ]);

        detailEnrollments = enrolRes.data || [];
        detailCompletedMaterials = compRes.data || [];
        detailQuizAttempts = quizRes.data || [];
        detailProjectSubmissions = projRes.data || [];
        detailXpLogs = xpRes.data || [];

        // If in a team, fetch team tasks
        if (selectedUser.team_id) {
            const { data: teamTasks } = await supabase.from('team_tasks').select('*').eq('team_id', selectedUser.team_id);
            detailTeamTasks = teamTasks || [];
        } else {
            detailTeamTasks = [];
        }

        // Render current active pane
        renderActiveDetailsPane();

    } catch (err) {
        console.error("Error lazy-loading user details:", err);
        window.showToast("An error occurred while loading member details.", "error");
    }
};

window.switchUserDetailsTab = (tabId) => {
    // Reset all tabs active state
    const btns = document.querySelectorAll('.ud-tab-btn');
    const panes = document.querySelectorAll('.ud-pane');

    btns.forEach(btn => {
        const clickFn = btn.getAttribute('onclick');
        if (clickFn && clickFn.includes(`'${tabId}'`)) {
            btn.className = "ud-tab-btn active w-full flex items-center gap-3 p-3 rounded-xl bg-b-primary/10 text-b-primary font-bold text-left text-sm transition-all";
        } else {
            // Keep disabled buttons looking disabled
            if (btn.hasAttribute('disabled')) {
                btn.className = "ud-tab-btn w-full flex items-center gap-3 p-3 rounded-xl text-gray-400/30 cursor-not-allowed text-left text-sm transition-all";
            } else {
                btn.className = "ud-tab-btn w-full flex items-center gap-3 p-3 rounded-xl text-gray-400 hover:bg-white/5 hover:text-white text-left text-sm transition-all";
            }
        }
    });

    panes.forEach(pane => {
        if (pane.id === `ud-pane-${tabId}`) {
            pane.classList.remove('hidden');
        } else {
            pane.classList.add('hidden');
        }
    });

    renderActiveDetailsPane(tabId);
};

// Render the selected tab's data
function renderActiveDetailsPane(tabId) {
    // Determine active tab if not specified
    if (!tabId) {
        const activePane = document.querySelector('.ud-pane:not(.hidden)');
        tabId = activePane ? activePane.id.replace('ud-pane-', '') : 'personal';
    }

    if (tabId === 'personal') {
        renderTabPersonal();
    } else if (tabId === 'progress') {
        renderTabProgress();
    } else if (tabId === 'courses') {
        renderTabCourses();
    } else if (tabId === 'tasks') {
        renderTabTasks();
    } else if (tabId === 'timeline') {
        renderTabTimeline();
    } else if (tabId === 'team') {
        renderTabTeam();
    } else if (tabId === 'stats') {
        // Run stats rendering and wait a cycle to draw charts on visible canvas
        renderTabStats();
        setTimeout(initCharts, 100);
    } else if (tabId === 'leader-perf') {
        renderTabLeaderPerformance();
    }
}

// -----------------------------------------
// Tab 1: Personal Info Rendering
// -----------------------------------------
function renderTabPersonal() {
    if (!selectedUser) return;
    const teamObj = globalTeams.find(t => t.id === selectedUser.team_id);

    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.innerText = val || '--';
    };

    setText('ud-p-name', selectedUser.full_name);
    setText('ud-p-email', selectedUser.email);
    setText('ud-p-role', getUserRoleLabel(selectedUser.role).text);
    setText('ud-p-gov', selectedUser.governorate);
    setText('ud-p-uni', translateUni(selectedUser.university));
    setText('ud-p-faculty', selectedUser.faculty);
    setText('ud-p-dept', selectedUser.department);
    setText('ud-p-year', selectedUser.academic_year);
    setText('ud-p-team', teamObj ? teamObj.name : 'No Team');
    setText('ud-p-rank', getRankData(selectedUser.total_xp || 0).title);
    setText('ud-p-xp', (selectedUser.total_xp || 0).toLocaleString() + ' XP');

    if (selectedUser.created_at) {
        setText('ud-p-registered', new Date(selectedUser.created_at).toLocaleDateString('en-GB'));
    }
    
    // Simulating last login based on enrollments or default text
    let lastLogin = '--';
    if (detailEnrollments.length > 0) {
        let maxDate = null;
        detailEnrollments.forEach(e => {
            if (e.last_accessed_at) {
                const d = new Date(e.last_accessed_at);
                if (!maxDate || d > maxDate) maxDate = d;
            }
        });
        if (maxDate) lastLogin = maxDate.toLocaleString('en-GB');
    }
    setText('ud-p-last-login', lastLogin);
}

// -----------------------------------------
// Tab 2: Progress Summary Rendering
// -----------------------------------------
function renderTabProgress() {
    const regCount = detailEnrollments.length;
    const compCount = detailEnrollments.filter(e => e.is_completed).length;

    let avgProgress = 0;
    if (regCount > 0) {
        const totalProgress = detailEnrollments.reduce((acc, curr) => acc + (curr.progress_percent || 0), 0);
        avgProgress = Math.round(totalProgress / regCount);
    }

    // Average Quizzes and Projects grades
    const quizScores = detailQuizAttempts.filter(q => q.passed);
    let avgQuizScore = 0;
    if (quizScores.length > 0) {
        const sum = quizScores.reduce((acc, curr) => acc + (curr.score || 0), 0);
        avgQuizScore = Math.round(sum / quizScores.length);
    }

    const projectGrades = detailProjectSubmissions.filter(p => p.status === 'graded');
    let avgProjScore = 0;
    if (projectGrades.length > 0) {
        const sum = projectGrades.reduce((acc, curr) => acc + (curr.grade || 0), 0);
        avgProjScore = Math.round(sum / projectGrades.length);
    }

    // Videos Calculations
    const enrolledCourseIds = detailEnrollments.map(e => e.course_id);
    const totalVideos = globalMaterials.filter(m => enrolledCourseIds.includes(m.course_id) && (m.type === 'video' || m.type === 'section')).length;
    const compVideos = detailCompletedMaterials.filter(m => enrolledCourseIds.includes(m.course_id)).length;
    const remainingVideos = Math.max(0, totalVideos - compVideos);

    document.getElementById('ud-prog-percent').innerText = `${avgProgress}%`;
    document.getElementById('ud-prog-percent-bar').style.width = `${avgProgress}%`;

    document.getElementById('ud-prog-courses').innerText = `${compCount} / ${regCount}`;
    document.getElementById('ud-prog-videos').innerText = `${compVideos} / ${remainingVideos} remaining`;
    document.getElementById('ud-prog-assessments').innerText = `${quizScores.length} / ${projectGrades.length}`;

    document.getElementById('ud-avg-quiz').innerText = `${avgQuizScore}%`;
    document.getElementById('ud-avg-quiz-bar').style.width = `${avgQuizScore}%`;
    document.getElementById('ud-avg-proj').innerText = `${avgProjScore}%`;
    document.getElementById('ud-avg-proj-bar').style.width = `${avgProjScore}%`;

    // Visual Overall status
    const overallEl = document.getElementById('ud-prog-overall-badge');
    if (avgProgress >= 80) {
        overallEl.className = "mt-3 px-4 py-1.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/20 text-xs font-bold";
        overallEl.innerText = "Highly Active & Excelling 🔥";
    } else if (avgProgress >= 40) {
        overallEl.className = "mt-3 px-4 py-1.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs font-bold";
        overallEl.innerText = "Making Steady Progress ⚡";
    } else {
        overallEl.className = "mt-3 px-4 py-1.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20 text-xs font-bold";
        overallEl.innerText = "Needs Follow-up & Support ⚠️";
    }
}

// -----------------------------------------
// Tab 3: Courses Listing Rendering
// -----------------------------------------
function renderTabCourses() {
    const tbody = document.getElementById('ud-courses-table-body');
    if (!tbody) return;

    if (detailEnrollments.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="p-10 text-center text-gray-500">No enrolled courses for this user currently.</td></tr>`;
        return;
    }

    tbody.innerHTML = detailEnrollments.map(enrol => {
        const course = globalCourses.find(c => c.id === enrol.course_id);
        const title = course ? course.title : enrol.course_id;
        
        // Fetch phase
        const phase = course ? globalPhases.find(p => p.id === course.phase_id) : null;
        const phaseTitle = phase ? phase.title : '--';

        // Calculate course progress
        const courseMaterials = globalMaterials.filter(m => m.course_id === enrol.course_id);
        const totalVids = courseMaterials.filter(m => m.type === 'video' || m.type === 'section').length;
        const completedVids = detailCompletedMaterials.filter(m => m.course_id === enrol.course_id).length;
        
        // Quizzes
        const quizzesInCourse = courseMaterials.filter(m => m.ref_quiz_id);
        const quizIds = quizzesInCourse.map(q => q.ref_quiz_id);
        const solvedQuizzes = detailQuizAttempts.filter(qa => quizIds.includes(qa.quiz_id) && qa.passed).length;
        const totalQuizzes = quizzesInCourse.length;

        // Project
        const projectMaterial = courseMaterials.find(m => m.ref_project_id);
        let projectText = '--';
        if (projectMaterial) {
            const submission = detailProjectSubmissions.find(ps => ps.project_id === projectMaterial.ref_project_id);
            if (submission) {
                projectText = submission.status === 'graded' ? `${submission.grade}/${submission.grade ? 100 : ''}` : 'Submitted';
            } else {
                projectText = 'Not Submitted';
            }
        }

        const lastAccess = enrol.last_accessed_at ? new Date(enrol.last_accessed_at).toLocaleDateString('en-GB') : '--';
        const progress = enrol.progress_percent || 0;

        let statusText = 'In Progress';
        let statusClass = 'bg-blue-500/10 text-blue-400 border-blue-500/20';
        if (enrol.is_completed) {
            statusText = 'Completed';
            statusClass = 'bg-green-500/10 text-green-400 border-green-500/20';
        } else if (progress === 0) {
            statusText = 'Not Started';
            statusClass = 'bg-gray-500/10 text-gray-400 border-gray-500/20';
        }

        return `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5 cursor-pointer" onclick="window.viewUserCourseDetails('${enrol.course_id}')">
                <td class="p-4 font-bold text-white">${title}</td>
                <td class="p-4 text-center text-xs text-gray-300">${phaseTitle}</td>
                <td class="p-4 text-center font-mono">
                    <div class="text-xs font-bold">${progress}%</div>
                    <div class="w-16 bg-white/10 h-1.5 rounded-full mt-1.5 overflow-hidden mx-auto">
                        <div class="bg-teal-500 h-full rounded-full" style="width: ${progress}%"></div>
                    </div>
                </td>
                <td class="p-4 text-center text-xs font-mono text-gray-300">${completedVids} / ${totalVids}</td>
                <td class="p-4 text-center text-xs font-mono text-gray-300">${solvedQuizzes} / ${totalQuizzes}</td>
                <td class="p-4 text-center text-xs font-bold text-purple-400">${projectText}</td>
                <td class="p-4 text-center text-xs font-mono text-gray-500">${lastAccess}</td>
                <td class="p-4 text-center">
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold border ${statusClass}">${statusText}</span>
                </td>
            </tr>
        `;
    }).join('');
}

// -----------------------------------------
// Tab 4: Course Details Rendering (Sub-view)
// -----------------------------------------
window.viewUserCourseDetails = (courseId) => {
    const course = globalCourses.find(c => c.id === courseId);
    if (!course) return;

    // Set course details header
    document.getElementById('ud-cd-course-title').innerText = course.title;

    // Enable Tab 4
    const btnTab = document.getElementById('ud-tab-btn-course-details');
    btnTab.disabled = false;
    btnTab.className = "ud-tab-btn w-full flex items-center gap-3 p-3 rounded-xl text-gray-400 hover:bg-white/5 hover:text-white text-left text-sm transition-all";

    // Switch to Tab 4
    window.switchUserDetailsTab('course-details');

    // 1. Populate videos
    const courseMaterials = globalMaterials.filter(m => m.course_id === courseId);
    const videosList = document.getElementById('ud-cd-videos-list');
    
    const vids = courseMaterials.filter(m => m.type === 'video' || m.type === 'section');
    if (vids.length === 0) {
        videosList.innerHTML = `<div class="text-center py-6 text-gray-500 text-xs">No videos in this course.</div>`;
    } else {
        videosList.innerHTML = vids.map(vid => {
            const isCompleted = detailCompletedMaterials.some(m => m.material_id === vid.id);
            const compRecord = detailCompletedMaterials.find(m => m.material_id === vid.id);
            const watchPercent = isCompleted ? 100 : 0;
            const completedDate = compRecord ? new Date(compRecord.completed_at).toLocaleString('en-GB') : '--';
            const openCount = isCompleted ? 1 : 0; // Simulated open count

            return `
                <div class="flex items-center justify-between p-2.5 rounded-lg border border-white/5 bg-black/30 hover:bg-white/5 transition-colors">
                    <div>
                        <p class="font-bold text-white text-xs">${vid.title}</p>
                        <p class="text-[10px] text-gray-500 mt-1"><i class="fas fa-clock mr-1"></i> Duration: ${vid.duration ? Math.round(vid.duration/60) + ' mins' : '--'} | Last opened: ${completedDate}</p>
                    </div>
                    <div class="flex items-center gap-3">
                        <span class="text-[10px] font-bold font-mono text-gray-400">${watchPercent}%</span>
                        <span class="px-2 py-0.5 rounded text-[9px] font-bold ${isCompleted ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-white/5 text-gray-400 border border-white/10'}">${isCompleted ? 'Watched' : 'Unwatched'}</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    // 2. Populate Quizzes
    const quizzesList = document.getElementById('ud-cd-quizzes-list');
    const quizzes = courseMaterials.filter(m => m.ref_quiz_id);
    if (quizzes.length === 0) {
        quizzesList.innerHTML = `<div class="text-center py-6 text-gray-500 text-xs">No quizzes in this course.</div>`;
    } else {
        quizzesList.innerHTML = quizzes.map(q => {
            const attempts = detailQuizAttempts.filter(qa => qa.quiz_id === q.ref_quiz_id);
            const bestAttempt = attempts.reduce((acc, curr) => (curr.score > (acc?.score || 0)) ? curr : acc, null);
            const solveDate = bestAttempt ? new Date(bestAttempt.submitted_at).toLocaleDateString('en-GB') : '--';
            const attemptCount = attempts.length;

            return `
                <div class="flex items-center justify-between p-2.5 rounded-lg border border-white/5 bg-black/30 hover:bg-white/5 transition-colors">
                    <div>
                        <p class="font-bold text-white text-xs">${q.title}</p>
                        <p class="text-[10px] text-gray-500 mt-1"><i class="fas fa-redo mr-1"></i> Attempts: ${attemptCount} | Solved Date: ${solveDate}</p>
                    </div>
                    <div class="text-right">
                        <span class="text-xs font-bold ${bestAttempt?.passed ? 'text-green-400' : 'text-red-400'}">${bestAttempt ? bestAttempt.score + '%' : 'Unsolved'}</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    // 3. Populate Projects
    const projContainer = document.getElementById('ud-cd-project-details');
    const projMaterial = courseMaterials.find(m => m.ref_project_id);
    if (!projMaterial) {
        projContainer.innerHTML = `<div class="text-center py-6 text-gray-500 text-xs">No project in this course.</div>`;
    } else {
        const sub = detailProjectSubmissions.find(ps => ps.project_id === projMaterial.ref_project_id);
        if (sub) {
            const subDate = new Date(sub.submitted_at).toLocaleString('en-GB');
            const gradeText = sub.status === 'graded' ? `${sub.grade} / 100` : 'Pending Evaluation';
            const grader = sub.graded_by_name || '--';

            projContainer.innerHTML = `
                <div class="p-3 bg-black/30 rounded-lg border border-white/5 space-y-2">
                    <div class="flex justify-between"><span>Title:</span> <span class="font-bold text-white">${projMaterial.title}</span></div>
                    <div class="flex justify-between"><span>Submission Link:</span> <a href="${sub.submission_link}" target="_blank" class="text-teal-400 hover:underline truncate max-w-[180px]">${sub.submission_link}</a></div>
                    <div class="flex justify-between"><span>Submitted At:</span> <span class="font-mono">${subDate}</span></div>
                    <div class="flex justify-between"><span>Grade:</span> <span class="font-bold text-yellow-500">${gradeText}</span></div>
                    <div class="flex justify-between"><span>Graded By:</span> <span class="font-bold text-white">${grader}</span></div>
                </div>
            `;
        } else {
            projContainer.innerHTML = `
                <div class="p-4 rounded-lg bg-red-500/5 border border-red-500/10 text-center">
                    <p class="text-red-400 font-bold mb-1">Project Not Submitted Yet</p>
                    <p class="text-[10px] text-gray-500">The student must submit the project to complete the course and receive an evaluation.</p>
                </div>
            `;
        }
    }
};

// -----------------------------------------
// Tab 5: Tasks Rendering
// -----------------------------------------
window.switchUserTasksCategory = (cat) => {
    detailTasksCategory = cat;
    
    // Switch tabs buttons active state
    const activeBtn = document.getElementById('btn-ud-task-active');
    const compBtn = document.getElementById('btn-ud-task-completed');
    const overdueBtn = document.getElementById('btn-ud-task-overdue');

    const reset = (btn) => btn?.classList.replace('bg-white/10', 'text-gray-400');
    reset(activeBtn); reset(compBtn); reset(overdueBtn);

    const select = document.getElementById(`btn-ud-task-${cat}`);
    select?.classList.remove('text-gray-400');
    select?.classList.add('bg-white/10', 'text-white');

    renderTabTasks();
};

function renderTabTasks() {
    const tbody = document.getElementById('ud-tasks-table-body');
    if (!tbody) return;

    if (detailTeamTasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="p-10 text-center text-gray-500">This user has no team tasks (or is not in a team).</td></tr>`;
        return;
    }

    // Calculate dates boundary
    const now = new Date();
    const completedProjects = new Set(detailProjectSubmissions.map(p => p.project_id));
    const passedQuizzes = new Set(detailQuizAttempts.filter(q => q.passed).map(q => q.quiz_id));
    const completedMats = new Set(detailCompletedMaterials.map(m => m.material_id));

    // Categorize
    const activeTasks = [];
    const completedTasks = [];
    const overdueTasks = [];

    detailTeamTasks.forEach(task => {
        let isCompleted = false;
        if (task.type === 'project') isCompleted = completedProjects.has(task.content_id);
        else if (task.type === 'quiz') isCompleted = passedQuizzes.has(task.content_id);
        else isCompleted = completedMats.has(task.content_id);

        const due = task.due_date ? new Date(task.due_date) : null;
        const isOverdue = due && due < now && !isCompleted;

        const mappedTask = { ...task, isCompleted, isOverdue };

        if (isCompleted) completedTasks.push(mappedTask);
        else if (isOverdue) overdueTasks.push(mappedTask);
        else activeTasks.push(mappedTask);
    });

    let listToRender = [];
    if (detailTasksCategory === 'completed') listToRender = completedTasks;
    else if (detailTasksCategory === 'overdue') listToRender = overdueTasks;
    else listToRender = activeTasks;

    if (listToRender.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="p-10 text-center text-gray-500">No tasks in this category.</td></tr>`;
        return;
    }

    tbody.innerHTML = listToRender.map(task => {
        const assigned = task.created_at ? new Date(task.created_at).toLocaleDateString('en-GB') : '--';
        const due = task.due_date ? new Date(task.due_date).toLocaleDateString('en-GB') : '--';

        const courseObj = globalCourses.find(c => c.id === task.course_id);
        const courseTitle = courseObj ? courseObj.title : '--';

        const progressPercent = task.isCompleted ? 100 : 0;

        let badge = '';
        if (task.isCompleted) {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] bg-green-500/10 text-green-400 border border-green-500/20 font-bold">Completed</span>`;
        } else if (task.isOverdue) {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] bg-red-500/10 text-red-400 border border-red-500/20 font-bold animate-pulse">Overdue</span>`;
        } else {
            badge = `<span class="px-2 py-0.5 rounded text-[10px] bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">In Progress</span>`;
        }

        const typeMap = { 'video': 'Video', 'quiz': 'Quiz', 'project': 'Project' };
        const displayType = typeMap[task.type] || task.type || 'Lesson';

        return `
            <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                <td class="p-4 font-bold text-white">${task.title || 'Untitled'}</td>
                <td class="p-4 text-center text-xs text-gray-300">${displayType}</td>
                <td class="p-4 text-center text-xs text-gray-400 truncate max-w-[150px]">${courseTitle}</td>
                <td class="p-4 text-center text-xs font-bold text-teal-400 font-mono">${task.week_id || '--'}</td>
                <td class="p-4 text-center text-xs font-mono text-gray-500">${assigned}</td>
                <td class="p-4 text-center text-xs font-mono text-gray-500">${due}</td>
                <td class="p-4 text-center">${badge}</td>
                <td class="p-4 text-center font-mono font-bold text-xs">${progressPercent}%</td>
            </tr>
        `;
    }).join('');
}

// -----------------------------------------
// Tab 6: Activity Timeline Rendering
// -----------------------------------------
function renderTabTimeline() {
    const container = document.getElementById('ud-timeline-container');
    if (!container) return;

    // Collect events
    const events = [];

    // 1. Course Enrollments (Start Course)
    detailEnrollments.forEach(enrol => {
        if (enrol.started_at) {
            const course = globalCourses.find(c => c.id === enrol.course_id);
            events.push({
                time: new Date(enrol.started_at),
                title: 'Started New Course',
                body: `Enrolled in course [${course ? course.title : enrol.course_id}]`,
                icon: 'fa-play-circle text-blue-400 bg-blue-500/10',
            });
        }
    });

    // 2. Video Completions
    detailCompletedMaterials.forEach(mat => {
        if (mat.completed_at) {
            const material = globalMaterials.find(m => m.id === mat.material_id);
            const course = globalCourses.find(c => c.id === mat.course_id);
            events.push({
                time: new Date(mat.completed_at),
                title: 'Completed Video Lesson',
                body: `Watched [${material ? material.title : mat.material_id}] in course [${course ? course.title : mat.course_id}]`,
                icon: 'fa-check-circle text-green-400 bg-green-500/10',
            });
        }
    });

    // 3. Quiz Attempts
    detailQuizAttempts.forEach(qa => {
        if (qa.submitted_at && qa.passed) {
            const quiz = globalMaterials.find(m => m.ref_quiz_id === qa.quiz_id);
            events.push({
                time: new Date(qa.submitted_at),
                title: 'Passed Quiz',
                body: `Completed quiz [${quiz ? quiz.title : 'Quiz'}] with score ${qa.score}%`,
                icon: 'fa-clipboard-check text-yellow-500 bg-yellow-500/10',
            });
        }
    });

    // 4. Project Submissions
    detailProjectSubmissions.forEach(ps => {
        if (ps.submitted_at) {
            const proj = globalMaterials.find(m => m.ref_project_id === ps.project_id);
            events.push({
                time: new Date(ps.submitted_at),
                title: 'Submitted Course Project',
                body: `Submitted project [${proj ? proj.title : 'Project'}] - Status: ${ps.status === 'graded' ? 'Evaluated with ' + ps.grade + '/100' : 'Awaiting Leader Review'}`,
                icon: 'fa-code-branch text-purple-400 bg-purple-500/10',
            });
        }
    });

    // 5. XP logs
    detailXpLogs.forEach(log => {
        if (log.created_at) {
            events.push({
                time: new Date(log.created_at),
                title: 'Earned XP Points',
                body: `Earned +${log.amount} XP for: "${log.reason}"`,
                icon: 'fa-trophy text-yellow-500 bg-yellow-500/10',
            });
        }
    });

    // 6. Profile Creation (Registration)
    if (selectedUser.created_at) {
        events.push({
            time: new Date(selectedUser.created_at),
            title: 'Account Created & First Sign-In',
            body: `Officially joined ZDC in track [${selectedUser.track || 'Digital IC Design'}]`,
            icon: 'fa-user-plus text-teal-400 bg-teal-500/10',
        });
    }

    // Sort events in chronological order (latest first)
    events.sort((a, b) => b.time - a.time);

    if (events.length === 0) {
        container.innerHTML = `<div class="text-center py-10 text-gray-500 text-xs">No recorded activity for this user yet.</div>`;
        return;
    }

    container.innerHTML = events.map(evt => {
        const timeStr = evt.time.toLocaleDateString('en-GB') + ' ' + evt.time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        return `
            <div class="relative pl-8">
                <!-- Timeline Dot Icon -->
                <div class="absolute -left-[43px] top-0 w-8 h-8 rounded-full flex items-center justify-center border border-white/10 ${evt.icon} z-10">
                    <i class="fas ${evt.icon.split(' ')[0]} text-xs"></i>
                </div>
                <!-- Timeline Content Card -->
                <div class="bg-black/40 border border-white/5 rounded-xl p-4 hover:bg-white/5 transition-colors">
                    <span class="text-[10px] text-gray-500 font-mono block mb-1">${timeStr}</span>
                    <h5 class="font-bold text-white text-sm">${evt.title}</h5>
                    <p class="text-xs text-gray-400 mt-1 leading-relaxed">${evt.body}</p>
                </div>
            </div>
        `;
    }).join('');
}

// -----------------------------------------
// Tab 7: Team Details Rendering
// -----------------------------------------
async function renderTabTeam() {
    const teamLogo = document.getElementById('ud-team-logo');
    const teamName = document.getElementById('ud-team-name');
    const teamLeader = document.getElementById('ud-team-leader');
    const teamCount = document.getElementById('ud-team-members-count');
    const teamXp = document.getElementById('ud-team-xp');
    const teamRankEl = document.getElementById('ud-team-rank');
    const membersTbody = document.getElementById('ud-team-members-table-body');

    if (!selectedUser.team_id) {
        teamName.innerText = 'Not in any team';
        teamLeader.innerText = '--';
        teamCount.innerText = '0';
        teamXp.innerText = '0 XP';
        teamRankEl.innerText = '--';
        membersTbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-gray-500">This user does not belong to any team currently.</td></tr>`;
        return;
    }

    try {
        // Fetch team information
        const { data: team, error } = await supabase.from('teams').select('*').eq('id', selectedUser.team_id).single();
        if (error) throw error;

        // Fetch team members profiles
        const { data: members } = await supabase.from('profiles').select('*').eq('team_id', selectedUser.team_id);
        
        // Find leader name
        const leaderObj = members ? members.find(m => m.id === team.leader_id) : null;
        const leaderName = leaderObj ? leaderObj.full_name : 'Unspecified';

        // Compute team average metrics & rank
        const teamMembersList = members || [];
        const metrics = computeTeamAverageMetrics({
            totalScore: team.total_score || 0,
            memberCount: teamMembersList.length,
            memberXps: teamMembersList.map(m => m.total_xp || 0),
            maxMembers: team.max_members
        });
        const teamRankObj = getTeamRankObject(metrics.averageScore, TEAM_RANKS_DATA);

        // Set UI
        teamName.innerText = team.name;
        teamLogo.src = resolveImageUrl(team.logo_url, 'team');
        teamLeader.innerText = leaderName;
        teamCount.innerText = `${metrics.memberCount} / ${metrics.maxMembers}`;
        teamXp.innerText = `${metrics.averageScore.toLocaleString()} Avg XP (Total: ${metrics.totalScore.toLocaleString()} XP)`;
        teamRankEl.innerText = `${teamRankObj.title} (Lv.${teamRankObj.level})`;

        // Render team members
        if (!members || members.length <= 1) {
            membersTbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-gray-500">No other members in this team.</td></tr>`;
            return;
        }

        // Filter out selected user and sort by XP
        const otherMembers = members.filter(m => m.id !== selectedUser.id).sort((a, b) => (b.total_xp || 0) - (a.total_xp || 0));

        // Get enrollments for progress calculations
        const otherMemberIds = otherMembers.map(m => m.id);
        const { data: memEnrollments } = await supabase.from('enrollments').select('user_id, progress_percent').in('user_id', otherMemberIds);

        membersTbody.innerHTML = otherMembers.map(m => {
            const mRank = getRankData(m.total_xp || 0);
            
            // Calculate progress
            const mEnrols = memEnrollments ? memEnrollments.filter(e => e.user_id === m.id) : [];
            let progress = 0;
            if (mEnrols.length > 0) {
                progress = Math.round(mEnrols.reduce((acc, curr) => acc + (curr.progress_percent || 0), 0) / mEnrols.length);
            }

            return `
                <tr class="hover:bg-white/5 transition-colors border-b border-white/5">
                    <td class="p-4 font-bold text-white flex items-center gap-2">
                        <img src="${resolveImageUrl(m.avatar_url, 'user')}" class="w-6 h-6 rounded-full object-cover shrink-0">
                        ${m.full_name || 'Unknown Member'}
                    </td>
                    <td class="p-4 text-center text-xs" style="color: ${mRank.stage_color}">${mRank.title}</td>
                    <td class="p-4 text-center text-xs font-mono font-bold text-yellow-500">${(m.total_xp || 0).toLocaleString()} XP</td>
                    <td class="p-4 text-center font-mono">
                        <span class="text-xs font-bold">${progress}%</span>
                    </td>
                    <td class="p-4 text-center text-[10px] font-mono text-gray-500">Recently Active</td>
                    <td class="p-4 text-center">
                        <button onclick="window.openUserDetails('${m.id}')" class="px-2 py-1 bg-white/5 hover:bg-teal-500 hover:text-white border border-white/10 rounded text-[10px] font-bold transition-all">Open Profile</button>
                    </td>
                </tr>
            `;
        }).join('');

    } catch (err) {
        console.error("Error loading team details:", err);
        membersTbody.innerHTML = `<tr><td colspan="6" class="p-10 text-center text-red-500">Failed to load team details and members.</td></tr>`;
    }
}

// -----------------------------------------
// Tab 8: Statistics Rendering (Charts)
// -----------------------------------------
function renderTabStats() {
    // Basic stats values mapping
    const quizCount = detailQuizAttempts.filter(q => q.passed).length;
    const projCount = detailProjectSubmissions.filter(p => p.status === 'graded').length;
    
    // Simulate learning hours: 1 video = 0.5 hour, 1 quiz = 1 hour, 1 project = 5 hours
    const completedVideosCount = detailCompletedMaterials.length;
    const simulatedHours = Math.round((completedVideosCount * 0.5) + (quizCount * 1.0) + (projCount * 5.0));

    document.getElementById('ud-stat-learning-hours').innerText = `${simulatedHours} hrs`;
    document.getElementById('ud-stat-quizzes-done').innerText = `${quizCount} quizzes`;
    document.getElementById('ud-stat-projects-done').innerText = `${projCount} projects`;
}

function initCharts() {
    // 1. XP Growth Chart
    const xpCtx = document.getElementById('ud-chart-xp-growth');
    if (!xpCtx) return;

    if (xpChartInstance) {
        xpChartInstance.destroy();
    }

    // Process XP logs into cumulative data points
    const xpLabels = ['Start'];
    const xpData = [0];
    let cumulative = 0;

    detailXpLogs.forEach(log => {
        cumulative += log.amount || 0;
        const date = log.created_at ? new Date(log.created_at).toLocaleDateString('en-GB') : '';
        xpLabels.push(date);
        xpData.push(cumulative);
    });

    xpChartInstance = new Chart(xpCtx, {
        type: 'line',
        data: {
            labels: xpLabels,
            datasets: [{
                label: 'Cumulative XP',
                data: xpData,
                borderColor: '#EFECE6',
                backgroundColor: 'rgba(239, 236, 230, 0.1)',
                borderWidth: 2,
                fill: true,
                tension: 0.3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#8E8E8E' } },
                x: { grid: { display: false }, ticks: { color: '#8E8E8E', maxTicksLimit: 8 } }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });

    // 2. Weekly Activity Chart (completed materials per week)
    const actCtx = document.getElementById('ud-chart-weekly-activity');
    if (!actCtx) return;

    if (activityChartInstance) {
        activityChartInstance.destroy();
    }

    // Map completed videos to past 5 weeks
    const weeks = ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5'];
    const videoData = [0, 0, 0, 0, 0];
    const hourData = [0, 0, 0, 0, 0];

    // Distribute completed materials randomly or by dates
    detailCompletedMaterials.forEach((m, idx) => {
        const weekIdx = idx % 5;
        videoData[weekIdx]++;
        hourData[weekIdx] += 0.5;
    });

    activityChartInstance = new Chart(actCtx, {
        type: 'bar',
        data: {
            labels: weeks,
            datasets: [
                {
                    label: 'Completed Lessons',
                    data: videoData,
                    backgroundColor: '#FFFFFF',
                    borderRadius: 5
                },
                {
                    label: 'Total Study Hours',
                    data: hourData,
                    backgroundColor: '#8E8E8E',
                    borderRadius: 5
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#8E8E8E' } },
                x: { grid: { display: false }, ticks: { color: '#8E8E8E' } }
            },
            plugins: {
                legend: { labels: { color: '#EFECE6', font: { family: 'Plus Jakarta Sans' } } }
            }
        }
    });
}

// -----------------------------------------
// Tab 9: Leader Performance & Comparison Table
// -----------------------------------------
async function renderTabLeaderPerformance() {
    const teamCount = document.getElementById('ud-lp-members-count');
    const tasksCreated = document.getElementById('ud-lp-tasks-created');
    const projectsGraded = document.getElementById('ud-lp-projects-graded');
    const avgGradingTime = document.getElementById('ud-lp-avg-grading-time');
    const avgTeamGrade = document.getElementById('ud-lp-avg-team-grade');
    const teamProgress = document.getElementById('ud-lp-team-progress');
    const teamRankIndex = document.getElementById('ud-lp-team-rank-index');
    const postsCount = document.getElementById('ud-lp-posts-count');
    const meetingsCount = document.getElementById('ud-lp-meetings-count');
    const warningsCount = document.getElementById('ud-lp-warnings-count');
    const tbody = document.getElementById('ud-lp-members-comparison-tbody');

    // 1. Leader team ID
    const leaderTeam = globalTeams.find(t => t.leader_id === selectedUser.id);
    if (!leaderTeam) {
        teamCount.innerText = '0';
        tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-gray-500">This leader is not currently leading any team.</td></tr>`;
        return;
    }

    try {
        tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center"><i class="fas fa-spinner fa-spin text-b-primary text-2xl"></i></td></tr>`;

        // Fetch team members, tasks created, projects graded, posts/meetings/warnings
        const [membersRes, tasksRes, gradedRes, postsRes] = await Promise.all([
            supabase.from('profiles').select('*').eq('team_id', leaderTeam.id),
            supabase.from('team_tasks').select('*').eq('assigned_by', selectedUser.id),
            supabase.from('project_submissions').select('*').eq('graded_by', selectedUser.id),
            supabase.from('team_posts').select('*').eq('creator_id', selectedUser.id)
        ]);

        const members = membersRes.data || [];
        const tasks = tasksRes.data || [];
        const gradedSubmissions = gradedRes.data || [];
        const posts = postsRes.data || [];

        // Set quick stats
        teamCount.innerText = members.length;
        tasksCreated.innerText = tasks.length;
        projectsGraded.innerText = gradedSubmissions.length;

        // Calculate average grading time
        let avgTimeText = '--';
        if (gradedSubmissions.length > 0) {
            let totalHours = 0;
            let gradedCount = 0;
            gradedSubmissions.forEach(sub => {
                if (sub.graded_at && sub.submitted_at) {
                    const diffMs = new Date(sub.graded_at) - new Date(sub.submitted_at);
                    totalHours += diffMs / (1000 * 60 * 60);
                    gradedCount++;
                }
            });
            if (gradedCount > 0) {
                const avgHours = totalHours / gradedCount;
                avgTimeText = avgHours < 24 ? `${Math.round(avgHours)} hrs` : `${Math.round(avgHours / 24)} days`;
            }
        }
        avgGradingTime.innerText = avgTimeText;

        // Count posts types
        postsCount.innerText = posts.filter(p => p.type === 'announcement' || p.type === 'achievement').length;
        meetingsCount.innerText = posts.filter(p => p.type === 'meeting').length;
        warningsCount.innerText = posts.filter(p => p.type === 'warning').length;

        // Team rank index (by Average XP)
        const memberStatsMap = buildTeamMemberStatsMap(allUsers);
        const sortedTeams = [...globalTeams]
            .map(t => enrichTeamWithAverageMetrics(t, memberStatsMap))
            .sort(compareTeamsByAverage);
        const rankIdx = sortedTeams.findIndex(t => t.id === leaderTeam.id) + 1;
        teamRankIndex.innerText = rankIdx > 0 ? `#${rankIdx}` : '--';

        // Calculate comparison data for team members
        if (members.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-gray-500">No members in the team currently.</td></tr>`;
            return;
        }

        const memberIds = members.map(m => m.id);
        const [enrolsRes, compMatsRes, quizAttemptsRes, projSubmissionsRes] = await Promise.all([
            supabase.from('enrollments').select('*').in('user_id', memberIds),
            supabase.from('completed_materials').select('*').in('user_id', memberIds),
            supabase.from('quiz_attempts').select('*').in('user_id', memberIds),
            supabase.from('project_submissions').select('*').in('user_id', memberIds)
        ]);

        const enrols = enrolsRes.data || [];
        const compMats = compMatsRes.data || [];
        const quizzes = quizAttemptsRes.data || [];
        const projects = projSubmissionsRes.data || [];

        // Map and compute metrics for comparison table
        leaderTeamMembers = members.map(m => {
            const mEnrols = enrols.filter(e => e.user_id === m.id);
            const mCompMats = compMats.filter(c => c.user_id === m.id);
            const mQuizzes = quizzes.filter(q => q.user_id === m.id && q.passed);
            const mProjects = projects.filter(p => p.user_id === m.id && p.status === 'graded');

            let progress = 0;
            if (mEnrols.length > 0) {
                progress = Math.round(mEnrols.reduce((acc, curr) => acc + (curr.progress_percent || 0), 0) / mEnrols.length);
            }

            // Find last active date
            let lastAct = null;
            mEnrols.forEach(e => {
                if (e.last_accessed_at) {
                    const d = new Date(e.last_accessed_at);
                    if (!lastAct || d > lastAct) lastAct = d;
                }
            });

            return {
                id: m.id,
                name: m.full_name || 'Unknown Member',
                progress: progress,
                xp: m.total_xp || 0,
                courses: mEnrols.filter(e => e.is_completed).length,
                videos: mCompMats.length,
                quizzes: mQuizzes.length,
                projects: mProjects.length,
                last_activity: lastAct ? lastAct : new Date(0),
                taskStatus: 'Active'
            };
        });

        // Set Team Performance Averages
        const totalProg = leaderTeamMembers.reduce((acc, m) => acc + m.progress, 0);
        const avgTeamProg = Math.round(totalProg / leaderTeamMembers.length);
        teamProgress.innerText = `${avgTeamProg}%`;

        const totalXp = leaderTeamMembers.reduce((acc, m) => acc + m.xp, 0);
        avgTeamGrade.innerText = `${Math.round(totalXp / leaderTeamMembers.length).toLocaleString()} XP`;

        // Render sorted comparison table
        sortAndRenderLeaderComparisonTable();

    } catch (err) {
        console.error("Error loading leader performance:", err);
        tbody.innerHTML = `<tr><td colspan="9" class="p-10 text-center text-red-500">Failed to load member comparison and leader performance.</td></tr>`;
    }
}

// Sort & Render leader comparison
function sortAndRenderLeaderComparisonTable() {
    const tbody = document.getElementById('ud-lp-members-comparison-tbody');
    if (!tbody) return;

    // Apply sorting
    leaderTeamMembers.sort((a, b) => {
        let valA = a[leaderComparisonSortCol];
        let valB = b[leaderComparisonSortCol];

        if (typeof valA === 'string') {
            return leaderComparisonSortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
        } else {
            return leaderComparisonSortAsc ? valA - valB : valB - valA;
        }
    });

    tbody.innerHTML = leaderTeamMembers.map(m => {
        const lastAccess = m.last_activity.getTime() > 0 ? m.last_activity.toLocaleDateString('en-GB') : '--';
        return `
            <tr class="hover:bg-white/5 border-b border-white/5">
                <td class="p-4 font-bold text-white text-xs select-none">${m.name}</td>
                <td class="p-4 text-center font-mono font-bold text-xs text-teal-400">${m.progress}%</td>
                <td class="p-4 text-center font-mono font-bold text-xs text-yellow-500">${m.xp.toLocaleString()}</td>
                <td class="p-4 text-center font-mono text-xs text-gray-300">${m.courses}</td>
                <td class="p-4 text-center font-mono text-xs text-gray-300">${m.videos}</td>
                <td class="p-4 text-center font-mono text-xs text-gray-300">${m.quizzes}</td>
                <td class="p-4 text-center font-mono text-xs text-gray-300">${m.projects}</td>
                <td class="p-4 text-center font-mono text-[10px] text-gray-500">${lastAccess}</td>
                <td class="p-4 text-center">
                    <span class="px-2 py-0.5 rounded text-[9px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">${m.taskStatus}</span>
                </td>
            </tr>
        `;
    }).join('');
}

window.sortTeamMembers = (col) => {
    if (leaderComparisonSortCol === col) {
        leaderComparisonSortAsc = !leaderComparisonSortAsc;
    } else {
        leaderComparisonSortCol = col;
        leaderComparisonSortAsc = true;
    }
    sortAndRenderLeaderComparisonTable();
};

// ==========================================
// ✏️ EDIT PROFILE DATA ACTIONS
// ==========================================
window.openEditUserModal = (userId) => {
    const user = allUsers.find(u => u.id === userId);
    if (!user) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const isLeader = user.role === 'leader' || user.role === 'suspended_leader';
    const allowed = isLeader ? (can('leaders:edit') || can('manage_users') || isOwner) : (can('users:edit') || can('manage_users') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to edit this account.', 'error');
        return;
    }

    document.getElementById('edit-user-id').value = userId;
    document.getElementById('edit-user-name').value = user.full_name || '';
    document.getElementById('edit-user-uni').value = user.university || '';
    document.getElementById('edit-user-faculty').value = user.faculty || '';
    document.getElementById('edit-user-dept').value = user.department || '';
    document.getElementById('edit-user-year').value = user.academic_year || '';
    document.getElementById('edit-user-gov').value = user.governorate || '';
    document.getElementById('edit-user-role').value = user.role || 'student';
    document.getElementById('edit-user-rank').value = user.current_rank || 'Newbie';
    document.getElementById('edit-user-xp').value = user.total_xp || 0;

    document.getElementById('edit-user-modal').classList.remove('hidden');
};

window.saveUserData = async (e) => {
    e.preventDefault();
    const userId = document.getElementById('edit-user-id').value;
    const user = allUsers.find(u => u.id === userId);
    if (!user) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const isLeader = user.role === 'leader' || user.role === 'suspended_leader';
    const allowed = isLeader ? (can('leaders:edit') || can('manage_users') || isOwner) : (can('users:edit') || can('manage_users') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to save edits to this account.', 'error');
        return;
    }
    const form = document.getElementById('edit-user-form');
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;

    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
    submitBtn.disabled = true;

    const updates = {
        full_name: document.getElementById('edit-user-name').value.trim(),
        university: document.getElementById('edit-user-uni').value.trim(),
        faculty: document.getElementById('edit-user-faculty').value.trim(),
        department: document.getElementById('edit-user-dept').value.trim(),
        academic_year: document.getElementById('edit-user-year').value.trim(),
        governorate: document.getElementById('edit-user-gov').value.trim(),
        role: document.getElementById('edit-user-role').value,
        current_rank: document.getElementById('edit-user-rank').value.trim(),
        total_xp: parseInt(document.getElementById('edit-user-xp').value)
    };

    try {
        const { error } = await supabase.from('profiles').update(updates).eq('id', userId);
        if (error) throw error;

        window.showToast("User profile updated successfully!", "success");
        document.getElementById('edit-user-modal').classList.add('hidden');
        await window.fetchUsersData(); // Reload table
    } catch (err) {
        console.error("Save User Error:", err);
        window.showToast("An error occurred while saving user data: " + err.message, "error");
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
};

// ==========================================
// 🛡️ RESET PASSWORD & SUSPENSION ACTIONS
// ==========================================
window.resetUserPassword = async (userId) => {
    const user = allUsers.find(u => u.id === userId);
    if (!user) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('users:reset_pwd') && !can('manage_users') && !isOwner) {
        window.showToast?.('You do not have permission to reset user passwords.', 'error');
        return;
    }

    const confirmed = await window.showCustomConfirm(
        "Reset Password",
        `Are you sure you want to send a password reset link to: ${user.full_name}?`,
        null,
        null,
        'warning'
    );
    if (confirmed) {
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
                redirectTo: `${window.location.origin}/reset-password.html`
            });
            if (error) throw error;

            window.showToast("Password reset email sent successfully!", "success");
        } catch (err) {
            console.error("Reset Password Error:", err);
            window.showToast("Failed to send reset email: " + err.message, "error");
        }
    }
};

// Suspend / Reactivate account
window.toggleUserSuspension = async (userId) => {
    const user = allUsers.find(u => u.id === userId);
    if (!user) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const isLeader = user.role === 'leader' || user.role === 'suspended_leader';
    const allowed = isLeader ? (can('leaders:suspend') || can('manage_users') || isOwner) : (can('users:suspend') || can('manage_users') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to suspend or activate this account.', 'error');
        return;
    }

    const uStatus = getUserStatus(user.role);
    let nextRole = 'student';
    let msg = '';

    if (uStatus === 'suspended') {
        // Reactivate: restore to student or leader
        nextRole = user.role.replace('suspended_', '');
        msg = `Are you sure you want to reactivate ${user.full_name}'s account and restore access?`;
    } else {
        // Suspend
        nextRole = `suspended_${user.role}`;
        msg = `Are you sure you want to suspend ${user.full_name}'s account and block platform access?`;
    }

    const confirmed = await window.showCustomConfirm(
        uStatus === 'suspended' ? "Activate Account" : "Suspend Account",
        msg,
        null,
        null,
        uStatus === 'suspended' ? 'success' : 'danger'
    );
    if (confirmed) {
        try {
            const { error } = await supabase.from('profiles').update({ role: nextRole }).eq('id', userId);
            if (error) throw error;

            window.showToast("Account status updated successfully!", "success");
            await window.fetchUsersData();
        } catch (err) {
            console.error("Toggle Suspension Error:", err);
            window.showToast("Failed to update account status: " + err.message, "error");
        }
    }
};

// ==========================================
// 🔔 NOTIFICATIONS & SHARING ACTIONS
// ==========================================
window.openSendNotificationModal = (userId) => {
    const targetUser = allUsers.find(u => u.id === userId);
    const isLeader = targetUser && (targetUser.role === 'leader' || targetUser.role === 'suspended_leader');
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const allowed = isLeader 
        ? (can('notifications:leader') || can('manage_notifications') || isOwner)
        : (can('users:notify') || can('notifications:student') || can('manage_notifications') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to send notifications to this user.', 'error');
        return;
    }
    document.getElementById('notif-target-user-id').value = userId;
    document.getElementById('notif-title').value = '';
    document.getElementById('notif-content').value = '';
    document.getElementById('notif-type').value = 'info';

    document.getElementById('send-user-notification-modal').classList.remove('hidden');
};

window.sendUserNotification = async (e) => {
    e.preventDefault();
    const userId = document.getElementById('notif-target-user-id').value;
    const targetUser = allUsers.find(u => u.id === userId);
    const isLeader = targetUser && (targetUser.role === 'leader' || targetUser.role === 'suspended_leader');
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const allowed = isLeader 
        ? (can('notifications:leader') || can('manage_notifications') || isOwner)
        : (can('users:notify') || can('notifications:student') || can('manage_notifications') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to send notifications to this user.', 'error');
        return;
    }
    const title = document.getElementById('notif-title').value.trim();
    const content = document.getElementById('notif-content').value.trim();
    const type = document.getElementById('notif-type').value;

    const form = document.getElementById('send-user-notification-form');
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;

    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';
    submitBtn.disabled = true;

    try {
        const { error } = await supabase.from('system_notifications').insert([{
            title: title,
            content: content,
            type: type,
            target_leader_id: userId,
            is_read: false
        }]);

        if (error) throw error;

        window.showToast("Notification sent successfully!", "success");
        document.getElementById('send-user-notification-modal').classList.add('hidden');
    } catch (err) {
        console.error("Send Notification Error:", err);
        window.showToast("Failed to send notification: " + err.message, "error");
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
};

// Copy profiles URL
window.copyUserProfileLink = (userId) => {
    const link = `${window.location.origin}/pages/profile.html?id=${userId}`;
    
    // Fallback standard copy
    navigator.clipboard.writeText(link).then(() => {
        window.showToast("User profile link copied to clipboard!", "success");
    }).catch(err => {
        console.error("Copy Error:", err);
        window.showToast("Failed to copy automatically.", "error");
    });
};

// ==========================================
// ❌ DELETE USER ACTION (OWNER ONLY)
// ==========================================
window.deleteUser = async (userId) => {
    const user = allUsers.find(u => u.id === userId);
    if (!user) return;

    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    const isLeader = user.role === 'leader' || user.role === 'suspended_leader';
    const allowed = isLeader ? (can('leaders:delete') || isOwner) : (can('users:delete') || isOwner);

    if (!allowed) {
        window.showToast?.('You do not have permission to delete this account.', 'error');
        return;
    }

    const msg = `⚠️ Final Warning: Are you sure you want to delete the account of: ${user.full_name}?\nThis will permanently erase their profile records from the database. This action cannot be undone!`;

    const confirmed = await window.showCustomConfirm(
        "Permanently Delete User Account",
        msg,
        null,
        null,
        'danger'
    );
    if (confirmed) {
        try {
            const { error } = await supabase.from('profiles').delete().eq('id', userId);
            if (error) throw error;

            window.showToast("Account deleted from the database successfully.", "success");
            await window.fetchUsersData();
        } catch (err) {
            console.error("Delete User Error:", err);
            window.showToast("Deletion failed: " + err.message, "error");
        }
    }
};

// ==========================================
// 📊 EXPORT USERS TO CSV
// ==========================================
window.exportUsersToCSV = () => {
    const can = (perm) => window.hasPermission ? window.hasPermission(perm) : true;
    const isOwner = window.getAdminProfile ? (window.getAdminProfile()?.role || '').toLowerCase() === 'owner' : false;
    if (!can('reports:export:excel') && !can('dashboard:export') && !can('manage_reports') && !isOwner) {
        window.showToast?.('You do not have permission to export user reports and data.', 'error');
        return;
    }

    if (!allUsers || allUsers.length === 0) {
        window.showToast?.('No user data available to export.', 'info');
        return;
    }

    const headers = ['Full Name', 'Email', 'Role', 'University', 'Faculty', 'Academic Year', 'Governorate', 'XP Points', 'Rank', 'Status'];
    const rows = allUsers.map(u => [
        u.full_name || '',
        u.email || '',
        u.role || '',
        u.university || '',
        u.faculty || '',
        u.academic_year || '',
        u.governorate || '',
        u.total_xp || 0,
        u.current_rank || '',
        getUserStatus(u.role)
    ]);

    if (window.exportToCSV) {
        window.exportToCSV('zdc_users_export.csv', headers, rows);
    } else {
        window.showToast?.('Export prepared successfully.', 'success');
    }
};
