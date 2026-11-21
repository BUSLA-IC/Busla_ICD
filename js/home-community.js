import {
    escapeHtml,
    filterBoardMembers,
    buildPeopleIndex
} from './about-core.js';
import {
    renderBoardFilters,
    renderBoardGrid,
    renderCommitteesGrid,
    renderVisionMissionValues,
    createProfileModal
} from './community-ui.js';
import { initSectionTabs } from './section-tabs.js';
import { initMobileDock } from './mobile-dock.js';
import { initCircuitBackdrop } from './circuit-backdrop.js';

let cachedAboutData = null;
let peopleIndex = {};
let activeBoardDepartment = 'all';
let profileModal = null;
let homeTabsController = null;

function renderAboutPillars(pillars) {
    const container = document.getElementById('home-about-pillars');
    if (!container || !Array.isArray(pillars)) return;

    container.innerHTML = pillars.map(pillar => `
        <article class="bg-b-surface/35 backdrop-blur-[2px] border border-b-border/80 rounded-2xl p-5 sm:p-6 text-left">
            <span class="text-xs font-mono text-b-muted tabular-nums block mb-2.5">${escapeHtml(pillar.number || '')}</span>
            <h3 class="text-base font-bold font-display text-white tracking-tight mb-2">${escapeHtml(pillar.title || '')}</h3>
            <p class="text-xs sm:text-[13px] text-b-muted leading-relaxed">${escapeHtml(pillar.summary || '')}</p>
        </article>
    `).join('');
}

function updateBoardSection() {
    if (!cachedAboutData) return;
    const allBoard = cachedAboutData.board || [];
    const filtered = filterBoardMembers(allBoard, activeBoardDepartment);

    const filtersContainer = document.getElementById('home-board-filters');
    const gridContainer = document.getElementById('home-board-grid');

    renderBoardFilters(filtersContainer, allBoard, activeBoardDepartment, (dept) => {
        activeBoardDepartment = dept;
        updateBoardSection();
    });

    renderBoardGrid(gridContainer, filtered, (personId) => {
        const person = peopleIndex[personId];
        if (person && profileModal) {
            profileModal.open(person);
        }
    });
}

function renderAboutCopy(data) {
    const headlineEl = document.getElementById('home-about-headline');
    const leadEl = document.getElementById('home-about-lead');
    const bodyEl = document.getElementById('home-about-body');
    const instEl = document.getElementById('home-about-institution');

    if (headlineEl && data?.about?.headline) headlineEl.textContent = data.about.headline;
    if (leadEl && data?.about?.lead) leadEl.textContent = data.about.lead;
    if (bodyEl && data?.about?.body) bodyEl.textContent = data.about.body;
    if (instEl && data?.organization) {
        const category = String(data.organization.category || 'Non-profit · Electronics')
            .replace(/Non-profit organisation/i, 'Non-profit');
        const location = data.organization.location || 'Zagazig, Sharkia, Egypt';
        instEl.innerHTML = `
            <span class="text-b-primary/90 whitespace-nowrap">${escapeHtml(category)}</span>
            <span class="w-px h-3 bg-b-border shrink-0" aria-hidden="true"></span>
            <span class="whitespace-nowrap">${escapeHtml(location)}</span>
        `;
    }
}

function setupHomeTabs() {
    homeTabsController = initSectionTabs({
        tabIds: ['home-about', 'home-vision', 'home-board', 'home-committees'],
        railSelectors: ['#home-community-tabs'],
        defaultTabId: 'home-about',
        scrollTargetSelector: '#home-community-stage',
        syncHash: true
    });

    if (homeTabsController) {
        window.activateHomeCommunityTab = (tabId, options = {}) => {
            homeTabsController.activate(tabId, options);
        };
        window.repositionHomeCommunityTabs = () => {
            homeTabsController.reposition();
        };
    }
}

export async function initHomeCommunitySections() {
    initCircuitBackdrop();
    initMobileDock();

    const boardGrid = document.getElementById('home-board-grid');
    if (!boardGrid) return;

    setupHomeTabs();

    profileModal = createProfileModal({
        overlayId: 'community-profile-modal',
        contentId: 'community-profile-dialog',
        bodyId: 'community-profile-body',
        closeBtnId: 'community-profile-close'
    });

    try {
        const response = await fetch('data/about_data.json', { cache: 'no-store' });
        if (!response.ok) {
            throw new Error(`Failed to fetch community data (${response.status})`);
        }

        cachedAboutData = await response.json();
        peopleIndex = buildPeopleIndex(cachedAboutData);

        renderAboutCopy(cachedAboutData);
        renderAboutPillars(cachedAboutData.about?.pillars || []);
        renderVisionMissionValues({
            visionEl: document.getElementById('home-vision-card'),
            missionEl: document.getElementById('home-mission-card'),
            valuesEl: document.getElementById('home-values-grid')
        }, cachedAboutData);

        updateBoardSection();
        renderCommitteesGrid(document.getElementById('home-committees-grid'), cachedAboutData.committees || []);
        homeTabsController?.reposition();
    } catch (error) {
        console.error('Error initializing ZDC community sections:', error);
        if (boardGrid) {
            boardGrid.innerHTML = `
                <div class="col-span-full bg-b-surface border border-b-border rounded-2xl p-8 text-center">
                    <p class="text-sm font-semibold text-white mb-1">Unable to load community directory</p>
                    <p class="text-xs text-b-muted">Please refresh the page to try again.</p>
                </div>
            `;
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHomeCommunitySections);
} else {
    initHomeCommunitySections();
}
