// admin/js/forms-mgmt.js
// ZDC Admin Control Center — Dynamic Forms Studio & Responses Analytics Hub

import { supabase } from '../../js/supabase-config.js';
import {
    FIELD_TYPES,
    CONDITION_OPERATORS,
    PRESET_FORM_ICONS,
    ZDC_DEFAULT_ICON_PATH,
    getOperatorsForFieldType,
    getConditionValueInputMode,
    escapeHtml,
    generateId,
    slugifyFormTitle,
    sanitizeSlug,
    createDefaultHeaderConfig,
    createDefaultField,
    createDefaultSection,
    createDefaultFormDraft,
    normalizeFormSchema,
    getAllFieldsFromSchema,
    validateFormDraft,
    filterSubmissions,
    computeQuestionAnalytics,
    buildExportDataset,
    formatAnswerDisplay
} from '../../js/forms-core.js?v=2.9.0';
import { mountFormRenderer } from '../../js/form-renderer.js?v=2.9.0';

const state = {
    view: 'directory', // 'directory' | 'studio' | 'responses'
    studioTab: 'builder', // 'builder' | 'access' | 'preview'
    responsesTab: 'grid', // 'grid' | 'analytics'
    forms: [],
    submissionsCounts: {},
    loadingForms: false,
    schemaMissing: false,

    // Directory filters
    dirSearch: '',
    dirStatus: 'all',
    dirAccess: 'all',

    // Studio state
    draft: createDefaultFormDraft(),
    activeSectionIndex: 0,
    expandedFieldId: null,
    savingForm: false,
    uploadingMedia: false,
    slugManuallyEdited: false,

    // Responses hub state
    selectedForm: null,
    submissions: [],
    loadingSubmissions: false,
    selectedSubmissionIds: new Set(),
    inspectingSubmission: null,
    chartInstances: [],
    respFilters: {
        search: '',
        reviewStatus: 'all',
        role: 'all',
        dateFrom: '',
        dateTo: '',
        fieldId: '',
        fieldValue: ''
    }
};

function notify(msg, type = 'success') {
    if (typeof window.showToast === 'function') {
        window.showToast(msg, type);
    }
}

async function confirmDialog(title, message) {
    if (typeof window.showConfirmModal === 'function') {
        return new Promise((resolve) => {
            window.showConfirmModal(title, message, () => resolve(true));
        });
    }
    return true;
}

function getFormShareUrl(slug) {
    const clean = sanitizeSlug(slug || '');
    const base = window.location.origin;
    return `${base}/form.html?slug=${encodeURIComponent(clean)}`;
}

async function copyText(text, successMsg = 'Link copied to clipboard') {
    try {
        await navigator.clipboard.writeText(text);
        notify(successMsg, 'success');
    } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        notify(successMsg, 'success');
    }
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
    });
}

async function uploadFormMediaAsset(file, folder = 'assets') {
    if (!file) return null;
    if (file.size > 8 * 1024 * 1024) {
        notify('Image size must be under 8 MB.', 'error');
        return null;
    }
    state.uploadingMedia = true;
    try {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `builder_${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName}`;
        const { data, error } = await supabase.storage
            .from('form-uploads')
            .upload(path, file, { upsert: false });

        if (!error && data?.path) {
            const { data: urlData } = supabase.storage.from('form-uploads').getPublicUrl(data.path);
            if (urlData?.publicUrl) {
                notify('Image uploaded', 'success');
                return urlData.publicUrl;
            }
        }
        // Fallback to Data URL if bucket isn't provisioned yet or offline
        const dataUrl = await readFileAsDataUrl(file);
        notify('Image attached', 'success');
        return dataUrl;
    } catch {
        try {
            const dataUrl = await readFileAsDataUrl(file);
            notify('Image attached', 'success');
            return dataUrl;
        } catch (readErr) {
            notify(`Failed to attach image: ${readErr.message || readErr}`, 'error');
            return null;
        }
    } finally {
        state.uploadingMedia = false;
    }
}

function destroyAnalyticsCharts() {
    state.chartInstances.forEach((inst) => {
        try { inst.destroy(); } catch {}
    });
    state.chartInstances = [];
}

function getRoot() {
    return document.getElementById('forms-mgmt-root');
}

// ============================================================================
// DATA FETCHING (SUPABASE)
// ============================================================================
async function fetchFormsDirectory() {
    state.loadingForms = true;
    state.schemaMissing = false;
    render();

    try {
        const { data: formsData, error: formsErr } = await supabase
            .from('forms')
            .select('*')
            .order('updated_at', { ascending: false });

        if (formsErr) {
            if (
                formsErr.code === '42P01' ||
                String(formsErr.message || '').includes('does not exist') ||
                String(formsErr.message || '').includes('schema cache')
            ) {
                state.schemaMissing = true;
                state.forms = [];
                state.loadingForms = false;
                render();
                return;
            }
            throw formsErr;
        }

        state.forms = formsData || [];

        const { data: subCountsData } = await supabase
            .from('form_submissions')
            .select('form_id, review_status');

        const countMap = {};
        (subCountsData || []).forEach((row) => {
            if (!countMap[row.form_id]) {
                countMap[row.form_id] = { total: 0, pending: 0, accepted: 0, rejected: 0 };
            }
            countMap[row.form_id].total += 1;
            const st = row.review_status || 'pending';
            if (countMap[row.form_id][st] !== undefined) {
                countMap[row.form_id][st] += 1;
            }
        });
        state.submissionsCounts = countMap;
    } catch (err) {
        console.error('Error loading forms:', err);
        notify(`Failed to load forms: ${err.message || err}`, 'error');
    } finally {
        state.loadingForms = false;
        render();
    }
}

async function fetchFormSubmissions(formId) {
    state.loadingSubmissions = true;
    state.selectedSubmissionIds.clear();
    render();

    try {
        const { data, error } = await supabase
            .from('form_submissions')
            .select('*')
            .eq('form_id', formId)
            .order('submitted_at', { ascending: false });

        if (error) throw error;
        state.submissions = data || [];
    } catch (err) {
        console.error('Error fetching form submissions:', err);
        notify(`Failed to load responses: ${err.message || err}`, 'error');
        state.submissions = [];
    } finally {
        state.loadingSubmissions = false;
        render();
    }
}

// ============================================================================
// MAIN RENDERER
// ============================================================================
function render() {
    const root = getRoot();
    if (!root) return;

    destroyAnalyticsCharts();

    if (state.view === 'directory') {
        renderDirectory(root);
    } else if (state.view === 'studio') {
        renderStudio(root);
    } else if (state.view === 'responses') {
        renderResponsesHub(root);
    }
}

// ============================================================================
// VIEW 1: FORMS DIRECTORY
// ============================================================================
function renderDirectory(root) {
    const filteredForms = state.forms.filter((f) => {
        const q = state.dirSearch.trim().toLowerCase();
        if (q) {
            const hay = `${f.title || ''} ${f.slug || ''} ${f.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        if (state.dirStatus !== 'all' && f.status !== state.dirStatus) return false;
        if (state.dirAccess !== 'all' && f.access_mode !== state.dirAccess) return false;
        return true;
    });

    const totalForms = state.forms.length;
    const publishedCount = state.forms.filter((f) => f.status === 'published').length;
    const totalResponses = Object.values(state.submissionsCounts).reduce((acc, c) => acc + c.total, 0);
    const pendingReviews = Object.values(state.submissionsCounts).reduce((acc, c) => acc + c.pending, 0);

    root.innerHTML = `
        <div class="space-y-3 sm:space-y-5">
            <!-- Compact Header -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 flex items-center justify-between gap-2.5">
                <div class="min-w-0 flex-1">
                    <div class="hidden sm:flex items-center gap-2 text-[11px] text-[#8E8E8E] mb-0.5">
                        <span>Admin Control</span>
                        <span aria-hidden="true">·</span>
                        <span>Dynamic Forms &amp; Surveys</span>
                    </div>
                    <h2 class="text-sm sm:text-2xl font-extrabold text-[#EFECE6] font-display tracking-tight truncate">
                        <span class="sm:hidden">Forms &amp; Surveys</span>
                        <span class="hidden sm:inline">Forms &amp; Data Collection</span>
                    </h2>
                    <p class="text-[11px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Create &amp; manage custom forms</span>
                        <span class="hidden sm:inline">Manage custom forms, access links &amp; collected responses.</span>
                    </p>
                </div>
                <div class="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <button type="button" id="btn-forms-refresh" class="px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap inline-flex items-center gap-1.5" title="Refresh forms">
                        <i class="fas fa-sync-alt text-[10px] sm:text-xs ${state.loadingForms ? 'fa-spin' : ''}"></i>
                        <span>Refresh</span>
                    </button>
                    <button type="button" id="btn-create-new-form" class="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] sm:text-xs font-extrabold hover:bg-white transition-colors whitespace-nowrap inline-flex items-center gap-1.5">
                        <i class="fas fa-plus text-[10px] sm:text-xs"></i>
                        <span>New Form</span>
                    </button>
                </div>
            </div>

            ${state.schemaMissing ? `
                <div class="bg-[#161616] border border-[#D97706]/40 rounded-2xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div class="space-y-1">
                        <h3 class="text-xs sm:text-sm font-bold text-[#D97706] flex items-center gap-2">
                            <i class="fas fa-database"></i>Supabase Forms Schema Required
                        </h3>
                        <p class="text-[11px] sm:text-xs text-[#8E8E8E]">Run <code class="font-mono text-[#EFECE6]">docs/create_forms_schema.sql</code> in Supabase SQL Editor to enable form storage and RLS.</p>
                    </div>
                    <button type="button" id="btn-copy-sql-path" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap shrink-0 self-start sm:self-auto">
                        <i class="fas fa-copy mr-1.5"></i>Copy SQL Path
                    </button>
                </div>
            ` : ''}

            <!-- Compact 4-Column KPI Strip -->
            <div class="grid grid-cols-4 gap-2 sm:gap-4">
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Forms</span>
                        <span class="hidden sm:inline">Total Forms</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${totalForms}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Active</span>
                        <span class="hidden sm:inline">Published &amp; Active</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-0.5">${publishedCount}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Responses</span>
                        <span class="hidden sm:inline">Total Responses</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${totalResponses}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] font-medium truncate">
                        <span class="sm:hidden">Pending</span>
                        <span class="hidden sm:inline">Pending Review</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-0.5">${pendingReviews}</p>
                </div>
            </div>

            <!-- Compact Filter Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-2.5 sm:p-3.5 flex flex-col md:flex-row items-stretch md:items-center gap-2 sm:gap-3">
                <div class="relative flex-1">
                    <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[#5A5A5A] text-xs"></i>
                    <input id="forms-dir-search" type="text" value="${escapeHtml(state.dirSearch)}" placeholder="Search forms by title, slug, or description..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl pl-8 pr-3 py-1.5 sm:py-2 text-xs text-[#EFECE6] placeholder-[#5A5A5A] focus:border-[#EFECE6] outline-none">
                </div>
                <div class="grid grid-cols-2 md:flex items-center gap-2 sm:gap-2.5 shrink-0">
                    <select id="forms-dir-status" class="w-full md:w-auto bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                        <option value="all" ${state.dirStatus === 'all' ? 'selected' : ''}>Status: All</option>
                        <option value="published" ${state.dirStatus === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${state.dirStatus === 'draft' ? 'selected' : ''}>Draft</option>
                        <option value="closed" ${state.dirStatus === 'closed' ? 'selected' : ''}>Closed</option>
                        <option value="archived" ${state.dirStatus === 'archived' ? 'selected' : ''}>Archived</option>
                    </select>
                    <select id="forms-dir-access" class="w-full md:w-auto bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                        <option value="all" ${state.dirAccess === 'all' ? 'selected' : ''}>Access: All</option>
                        <option value="public" ${state.dirAccess === 'public' ? 'selected' : ''}>Public Link</option>
                        <option value="authenticated" ${state.dirAccess === 'authenticated' ? 'selected' : ''}>Signed-in</option>
                        <option value="roles" ${state.dirAccess === 'roles' ? 'selected' : ''}>Role-Based</option>
                    </select>
                </div>
            </div>

            <!-- Forms List (Mobile Cards + Desktop Table) -->
            ${state.loadingForms ? renderFormsSkeleton() : filteredForms.length === 0 ? `
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-12 text-center space-y-3">
                    <div class="w-11 h-11 mx-auto rounded-2xl bg-[#222222] border border-[#2E2E2E] flex items-center justify-center text-[#8E8E8E]">
                        <i class="fas fa-clipboard-list text-lg"></i>
                    </div>
                    <div class="space-y-1">
                        <h3 class="text-sm sm:text-base font-bold text-[#EFECE6]">${state.forms.length === 0 ? 'No Forms Created Yet' : 'No Forms Match Your Filter'}</h3>
                        <p class="text-xs text-[#8E8E8E]">Create a custom form or survey with unlimited fields, conditional logic, and role-based links.</p>
                    </div>
                    <button type="button" id="btn-empty-create-form" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors">
                        <i class="fas fa-plus mr-1.5"></i>Create First Form
                    </button>
                </div>
            ` : `
                <!-- Mobile Card List -->
                <div class="md:hidden space-y-2.5">
                    ${filteredForms.map((f) => renderFormDirectoryCard(f)).join('')}
                </div>

                <!-- Desktop Table View -->
                <div class="hidden md:block bg-[#161616] border border-[#2E2E2E] rounded-2xl overflow-hidden">
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead class="bg-[#0D0D0D] border-b border-[#2E2E2E] text-[11px] font-bold text-[#8E8E8E]">
                                <tr>
                                    <th class="py-3 px-4">Form</th>
                                    <th class="py-3 px-4">Access Scope</th>
                                    <th class="py-3 px-4">Status</th>
                                    <th class="py-3 px-4 text-right">Responses</th>
                                    <th class="py-3 px-4">Share Link</th>
                                    <th class="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-[#2E2E2E] text-xs">
                                ${filteredForms.map((f) => renderFormDirectoryRow(f)).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            `}
        </div>
    `;

    bindDirectoryEvents(root);
}

function renderFormsSkeleton() {
    return `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
            ${[1, 2, 3].map(() => `<div class="h-12 bg-[#222222] rounded-xl animate-pulse"></div>`).join('')}
        </div>
    `;
}

function getFormDirectoryMeta(form) {
    const counts = state.submissionsCounts[form.id] || { total: 0, pending: 0 };
    const fieldsCount = getAllFieldsFromSchema(form.schema_json).length;
    const sectionsCount = normalizeFormSchema(form.schema_json).sections.length;
    const shareUrl = getFormShareUrl(form.slug);

    const statusMeta = {
        published: { text: 'Published', cls: 'text-[#16A34A]', icon: 'fa-check-circle' },
        draft: { text: 'Draft', cls: 'text-[#D97706]', icon: 'fa-pen' },
        closed: { text: 'Closed', cls: 'text-[#DC2626]', icon: 'fa-lock' },
        archived: { text: 'Archived', cls: 'text-[#8E8E8E]', icon: 'fa-archive' }
    }[form.status] || { text: form.status, cls: 'text-[#8E8E8E]', icon: 'fa-circle' };

    const accessSummary = form.access_mode === 'public'
        ? 'Anyone with link'
        : form.access_mode === 'authenticated'
            ? 'All signed-in users'
            : (form.allowed_roles || []).map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ') || 'Restricted';

    return { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary };
}

function renderFormDirectoryCard(form) {
    const { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary } = getFormDirectoryMeta(form);

    return `
        <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
            <!-- Top Row: Title & Status -->
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                    <h3 class="font-bold text-[#EFECE6] text-sm leading-snug truncate">${escapeHtml(form.title)}</h3>
                    <p class="text-[11px] text-[#8E8E8E] mt-0.5 truncate">
                        ${sectionsCount} ${sectionsCount === 1 ? 'sec' : 'secs'} · ${fieldsCount} ${fieldsCount === 1 ? 'field' : 'fields'} · ${escapeHtml(accessSummary)}
                    </p>
                </div>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0D0D0D] border border-[#2E2E2E] text-[10px] font-bold shrink-0 ${statusMeta.cls}">
                    <i class="fas ${statusMeta.icon} text-[9px]"></i>${statusMeta.text}
                </span>
            </div>

            <!-- Middle Row: Responses Count + Share Link + Quick Copy/Open -->
            <div class="flex items-center gap-1.5">
                <div class="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-[11px] shrink-0">
                    <span class="text-[#8E8E8E]">Resp:</span>
                    <span class="font-mono font-bold text-[#EFECE6] tabular-nums">${counts.total}${form.max_responses ? `/${form.max_responses}` : ''}</span>
                    ${counts.pending > 0 ? `<span class="text-[10px] font-mono text-[#D97706]">(${counts.pending})</span>` : ''}
                </div>
                <code class="flex-1 min-w-0 text-[10px] font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-2.5 py-1.5 rounded-xl truncate">/form.html?slug=${escapeHtml(form.slug)}</code>
                <button type="button" data-copy-form-url="${escapeHtml(shareUrl)}" class="w-7 h-7 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" title="Copy share link" aria-label="Copy link for ${escapeHtml(form.title)}">
                    <i class="fas fa-copy text-[10px]"></i>
                </button>
                <a href="../../form.html?slug=${encodeURIComponent(form.slug)}" target="_blank" rel="noopener noreferrer" class="w-7 h-7 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" title="Open form" aria-label="Open ${escapeHtml(form.title)}">
                    <i class="fas fa-external-link-alt text-[10px]"></i>
                </a>
            </div>

            <!-- Bottom Actions Bar -->
            <div class="flex items-center gap-1.5 pt-2 border-t border-[#2E2E2E]">
                <button type="button" data-open-responses="${form.id}" class="flex-1 py-1.5 px-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <i class="fas fa-table text-[10px]"></i>
                    <span>Responses</span>
                </button>
                <button type="button" data-edit-form="${form.id}" class="flex-1 py-1.5 px-2.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 text-xs font-bold transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <i class="fas fa-pen text-[10px]"></i>
                    <span>Edit</span>
                </button>
                <button type="button" data-duplicate-form="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" title="Duplicate form" aria-label="Duplicate ${escapeHtml(form.title)}">
                    <i class="fas fa-clone text-xs"></i>
                </button>
                <button type="button" data-toggle-status="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center shrink-0" title="${form.status === 'published' ? 'Close form' : 'Publish form'}" aria-label="Toggle status for ${escapeHtml(form.title)}">
                    <i class="fas ${form.status === 'published' ? 'fa-pause' : 'fa-play'} text-xs"></i>
                </button>
                <button type="button" data-delete-form="${form.id}" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#DC2626] hover:border-[#DC2626]/40 flex items-center justify-center shrink-0" title="Delete form" aria-label="Delete ${escapeHtml(form.title)}">
                    <i class="fas fa-trash text-xs"></i>
                </button>
            </div>
        </div>
    `;
}

function renderFormDirectoryRow(form) {
    const { counts, fieldsCount, sectionsCount, shareUrl, statusMeta, accessSummary } = getFormDirectoryMeta(form);

    return `
        <tr class="hover:bg-[#222222]/50 transition-colors">
            <td class="py-3.5 px-4 max-w-[280px]">
                <p class="font-bold text-[#EFECE6] text-sm truncate">${escapeHtml(form.title)}</p>
                <p class="text-[11px] text-[#8E8E8E] mt-0.5 truncate">
                    ${sectionsCount} ${sectionsCount === 1 ? 'section' : 'sections'} · ${fieldsCount} ${fieldsCount === 1 ? 'field' : 'fields'}${form.ends_at ? ` · Ends ${new Date(form.ends_at).toLocaleDateString('en-GB')}` : ''}
                </p>
            </td>
            <td class="py-3.5 px-4 text-[#EFECE6]">
                <span>${escapeHtml(accessSummary)}</span>
                <span class="block text-[11px] text-[#8E8E8E]">${form.single_submission ? '1 response / user' : 'Multiple responses'}${form.allow_edit_after_submit ? ' · Editable' : ''}</span>
            </td>
            <td class="py-3.5 px-4">
                <span class="inline-flex items-center gap-1.5 font-semibold ${statusMeta.cls}">
                    <i class="fas ${statusMeta.icon} text-[11px]"></i>${statusMeta.text}
                </span>
            </td>
            <td class="py-3.5 px-4 text-right font-mono tabular-nums">
                <span class="text-sm font-bold text-[#EFECE6]">${counts.total}</span>
                ${form.max_responses ? `<span class="text-[#8E8E8E]"> / ${form.max_responses}</span>` : ''}
                ${counts.pending > 0 ? `<span class="block text-[10px] text-[#D97706]">${counts.pending} pending</span>` : ''}
            </td>
            <td class="py-3.5 px-4">
                <div class="flex items-center gap-1.5">
                    <code class="text-[11px] font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-2 py-1 rounded-lg max-w-[160px] truncate">/form.html?slug=${escapeHtml(form.slug)}</code>
                    <button type="button" data-copy-form-url="${escapeHtml(shareUrl)}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40" title="Copy share link" aria-label="Copy link for ${escapeHtml(form.title)}">
                        <i class="fas fa-copy text-[11px]"></i>
                    </button>
                    <a href="../../form.html?slug=${encodeURIComponent(form.slug)}" target="_blank" rel="noopener noreferrer" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40" title="Open form" aria-label="Open ${escapeHtml(form.title)}">
                        <i class="fas fa-external-link-alt text-[11px]"></i>
                    </a>
                </div>
            </td>
            <td class="py-3.5 px-4 text-right">
                <div class="inline-flex items-center justify-end gap-1.5">
                    <button type="button" data-open-responses="${form.id}" class="px-2.5 py-1.5 rounded-lg bg-[#EFECE6] text-[#0D0D0D] font-bold hover:bg-white whitespace-nowrap" title="View & analyze responses">
                        <i class="fas fa-table mr-1"></i>Responses
                    </button>
                    <button type="button" data-edit-form="${form.id}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 font-semibold whitespace-nowrap" title="Edit form">
                        Edit
                    </button>
                    <button type="button" data-duplicate-form="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6]" title="Duplicate form" aria-label="Duplicate ${escapeHtml(form.title)}">
                        <i class="fas fa-clone text-xs"></i>
                    </button>
                    <button type="button" data-toggle-status="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6]" title="${form.status === 'published' ? 'Close form' : 'Publish form'}" aria-label="Toggle status for ${escapeHtml(form.title)}">
                        <i class="fas ${form.status === 'published' ? 'fa-pause' : 'fa-play'} text-xs"></i>
                    </button>
                    <button type="button" data-delete-form="${form.id}" class="p-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#DC2626] hover:border-[#DC2626]/40" title="Delete form" aria-label="Delete ${escapeHtml(form.title)}">
                        <i class="fas fa-trash text-xs"></i>
                    </button>
                </div>
            </td>
        </tr>
    `;
}

function bindDirectoryEvents(root) {
    root.querySelector('#btn-forms-refresh')?.addEventListener('click', () => fetchFormsDirectory());

    const startNewForm = () => {
        state.draft = createDefaultFormDraft();
        state.activeSectionIndex = 0;
        state.expandedFieldId = state.draft.schema_json.sections[0]?.fields[0]?.id || null;
        state.slugManuallyEdited = false;
        state.studioTab = 'builder';
        state.view = 'studio';
        render();
    };
    root.querySelector('#btn-create-new-form')?.addEventListener('click', startNewForm);
    root.querySelector('#btn-empty-create-form')?.addEventListener('click', startNewForm);

    root.querySelector('#btn-copy-sql-path')?.addEventListener('click', () => {
        copyText('docs/create_forms_schema.sql', 'Migration file path copied');
    });

    root.querySelector('#forms-dir-search')?.addEventListener('input', (e) => {
        state.dirSearch = e.target.value;
        render();
        const input = getRoot()?.querySelector('#forms-dir-search');
        if (input) {
            input.focus();
            input.setSelectionRange(state.dirSearch.length, state.dirSearch.length);
        }
    });

    root.querySelector('#forms-dir-status')?.addEventListener('change', (e) => {
        state.dirStatus = e.target.value;
        render();
    });

    root.querySelector('#forms-dir-access')?.addEventListener('change', (e) => {
        state.dirAccess = e.target.value;
        render();
    });

    root.querySelectorAll('[data-copy-form-url]').forEach((btn) => {
        btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-form-url')));
    });

    root.querySelectorAll('[data-edit-form]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-edit-form'));
            if (!form) return;
            state.draft = {
                ...JSON.parse(JSON.stringify(form)),
                schema_json: normalizeFormSchema(form.schema_json)
            };
            state.activeSectionIndex = 0;
            state.expandedFieldId = state.draft.schema_json.sections[0]?.fields[0]?.id || null;
            state.slugManuallyEdited = true;
            state.studioTab = 'builder';
            state.view = 'studio';
            render();
        });
    });

    root.querySelectorAll('[data-open-responses]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-open-responses'));
            if (!form) return;
            state.selectedForm = { ...form, schema_json: normalizeFormSchema(form.schema_json) };
            state.respFilters = {
                search: '',
                reviewStatus: 'all',
                role: 'all',
                dateFrom: '',
                dateTo: '',
                fieldId: '',
                fieldValue: ''
            };
            state.responsesTab = 'grid';
            state.view = 'responses';
            fetchFormSubmissions(form.id);
        });
    });

    root.querySelectorAll('[data-duplicate-form]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const src = state.forms.find((f) => f.id === btn.getAttribute('data-duplicate-form'));
            if (!src) return;
            const copyPayload = {
                title: `${src.title} (Copy)`,
                slug: `${sanitizeSlug(src.slug)}-copy-${Math.random().toString(36).slice(2, 5)}`,
                description: src.description || '',
                status: 'draft',
                access_mode: src.access_mode || 'public',
                allowed_roles: src.allowed_roles || [],
                require_profile_autofill: Boolean(src.require_profile_autofill),
                single_submission: Boolean(src.single_submission),
                allow_edit_after_submit: Boolean(src.allow_edit_after_submit),
                max_responses: src.max_responses || null,
                starts_at: src.starts_at || null,
                ends_at: src.ends_at || null,
                notify_on_submit: Boolean(src.notify_on_submit),
                confirmation_message: src.confirmation_message || 'Thank you! Your response has been recorded.',
                schema_json: normalizeFormSchema(src.schema_json),
                schema_version: 1
            };
            const { error } = await supabase.from('forms').insert([copyPayload]);
            if (error) {
                notify(`Could not duplicate form: ${error.message}`, 'error');
                return;
            }
            notify('Form duplicated as draft', 'success');
            await fetchFormsDirectory();
        });
    });

    root.querySelectorAll('[data-toggle-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-toggle-status'));
            if (!form) return;
            const nextStatus = form.status === 'published' ? 'closed' : 'published';
            const { error } = await supabase
                .from('forms')
                .update({ status: nextStatus, updated_at: new Date().toISOString() })
                .eq('id', form.id);
            if (error) {
                notify(`Failed to update status: ${error.message}`, 'error');
                return;
            }
            notify(`Form is now ${nextStatus}`, 'success');
            await fetchFormsDirectory();
        });
    });

    root.querySelectorAll('[data-delete-form]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const form = state.forms.find((f) => f.id === btn.getAttribute('data-delete-form'));
            if (!form) return;
            const ok = await confirmDialog('Delete Form', `Permanently delete "${form.title}" and all of its collected responses?`);
            if (!ok) return;
            const { error } = await supabase.from('forms').delete().eq('id', form.id);
            if (error) {
                notify(`Delete failed: ${error.message}`, 'error');
                return;
            }
            notify('Form deleted', 'success');
            await fetchFormsDirectory();
        });
    });
}

// ============================================================================
// VIEW 2: FORM STUDIO (BUILDER / ACCESS & RULES / PREVIEW)
// ============================================================================
function renderStudio(root) {
    const draft = state.draft;
    draft.schema_json = normalizeFormSchema(draft.schema_json);
    const shareUrl = getFormShareUrl(draft.slug);

    root.innerHTML = `
        <div class="space-y-3.5 sm:space-y-5">
            <!-- Studio Top Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:justify-between gap-3">
                <div class="flex items-center justify-between gap-2 min-w-0">
                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                        <button type="button" id="btn-studio-back" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" aria-label="Back to forms list">
                            <i class="fas fa-arrow-left text-xs"></i>
                        </button>
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[#8E8E8E]">
                                <span>${draft.id ? 'Edit Form' : 'New Form'}</span>
                                <span aria-hidden="true">·</span>
                                <span class="font-mono uppercase">${escapeHtml(draft.status)}</span>
                            </div>
                            <h2 class="text-sm sm:text-xl font-extrabold text-[#EFECE6] font-display truncate">${escapeHtml(draft.title || 'Untitled Form')}</h2>
                        </div>
                    </div>

                    <div class="flex items-center gap-1.5 sm:gap-2 shrink-0 lg:hidden">
                        <button type="button" data-save-draft-btn ${state.savingForm ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap">
                            <i class="fas fa-save mr-1"></i>Draft
                        </button>
                        <button type="button" data-publish-form-btn ${state.savingForm ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] font-extrabold hover:bg-white transition-colors whitespace-nowrap">
                            ${state.savingForm ? '<i class="fas fa-spinner fa-spin mr-1"></i>...' : '<i class="fas fa-rocket mr-1"></i>Publish'}
                        </button>
                    </div>
                </div>

                <div class="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
                    <div class="grid grid-cols-3 w-full lg:w-auto lg:inline-flex items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        ${['builder', 'access', 'preview'].map((tab) => {
                            const labels = { builder: '1. Builder', access: '2. Access & Rules', preview: '3. Preview' };
                            const active = state.studioTab === tab;
                            return `
                                <button type="button" data-studio-tab="${tab}" class="px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors whitespace-nowrap text-center ${active ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                                    ${labels[tab]}
                                </button>
                            `;
                        }).join('')}
                    </div>

                    <div class="hidden lg:flex items-center gap-2">
                        <button type="button" id="btn-save-draft" data-save-draft-btn ${state.savingForm ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 transition-colors whitespace-nowrap">
                            <i class="fas fa-save mr-1.5"></i>Save Draft
                        </button>
                        <button type="button" id="btn-publish-form" data-publish-form-btn ${state.savingForm ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors whitespace-nowrap">
                            ${state.savingForm ? '<i class="fas fa-spinner fa-spin mr-1.5"></i>Saving...' : '<i class="fas fa-rocket mr-1.5"></i>Save &amp; Publish'}
                        </button>
                    </div>
                </div>
            </div>

            <!-- Studio Body -->
            ${state.studioTab === 'builder' ? renderStudioBuilder(draft) : ''}
            ${state.studioTab === 'access' ? renderStudioAccess(draft, shareUrl) : ''}
            ${state.studioTab === 'preview' ? renderStudioPreview(draft) : ''}
        </div>
    `;

    bindStudioEvents(root);
}

function renderHeaderBrandingControls(draft) {
    const hdr = draft.schema_json.header || createDefaultHeaderConfig();
    return `
        <div class="pt-4 border-t border-[#2E2E2E] space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h4 class="text-xs font-bold text-[#EFECE6] flex items-center gap-1.5">
                        <i class="fas fa-image text-[#8E8E8E]"></i>Header Cover Image &amp; Form Icon
                    </h4>
                    <p class="text-[11px] text-[#8E8E8E]">Customize the top banner image and display icon (or use the official ZDC icon directly).</p>
                </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <!-- Header Cover Image -->
                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] font-bold text-[#8E8E8E]">Header Cover Image</span>
                        ${hdr.cover_image_url ? `
                            <button type="button" id="btn-clear-header-cover" class="text-[11px] text-[#DC2626] hover:underline font-semibold">
                                <i class="fas fa-times mr-1"></i>Remove Cover
                            </button>
                        ` : ''}
                    </div>
                    ${hdr.cover_image_url ? `
                        <div class="w-full h-28 rounded-xl overflow-hidden border border-[#2E2E2E] bg-[#161616]">
                            <img src="${escapeHtml(hdr.cover_image_url)}" alt="Form cover" class="w-full h-full object-cover">
                        </div>
                    ` : ''}
                    <div class="flex items-center gap-2">
                        <input id="studio-header-cover-url" type="url" value="${escapeHtml(hdr.cover_image_url || '')}" placeholder="Paste image URL or upload..." class="flex-1 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        <label for="studio-header-cover-file" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                            <i class="fas fa-upload mr-1"></i>Upload
                        </label>
                        <input id="studio-header-cover-file" type="file" accept="image/*" class="sr-only">
                    </div>
                </div>

                <!-- Header Icon / ZDC Logo -->
                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-3">
                    <span class="block text-[11px] font-bold text-[#8E8E8E]">Form Icon / Emblem</span>
                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        ${[
                            { id: 'none', label: 'No Icon', icon: 'fa-ban' },
                            { id: 'zdc', label: 'ZDC Icon', icon: 'fa-compass' },
                            { id: 'fontawesome', label: 'Preset Icon', icon: 'fa-icons' },
                            { id: 'custom', label: 'Custom Image', icon: 'fa-image' }
                        ].map((m) => `
                            <button type="button" data-header-icon-mode="${m.id}" class="px-2.5 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${hdr.icon_mode === m.id ? 'bg-[#222222] text-[#EFECE6] border-[#EFECE6]' : 'bg-[#161616] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                <i class="fas ${m.icon} text-[10px]"></i><span>${m.label}</span>
                            </button>
                        `).join('')}
                    </div>

                    ${hdr.icon_mode === 'zdc' ? `
                        <div class="flex items-center gap-3 p-2.5 rounded-lg bg-[#161616] border border-[#2E2E2E]">
                            <img src="${ZDC_DEFAULT_ICON_PATH}" alt="ZDC Icon" class="w-11 h-11 rounded-xl object-contain border border-[#2E2E2E] bg-[#0D0D0D] shrink-0">
                            <div class="text-xs">
                                <p class="font-bold text-[#EFECE6]">Official ZDC Badge Active</p>
                                <p class="text-[11px] text-[#8E8E8E]">Displayed prominently in the form header.</p>
                            </div>
                        </div>
                    ` : ''}

                    ${hdr.icon_mode === 'fontawesome' ? `
                        <div class="space-y-2">
                            <div class="flex flex-wrap gap-1.5">
                                ${PRESET_FORM_ICONS.map((ic) => {
                                    const active = (hdr.icon_value || 'fa-clipboard-list') === ic.id;
                                    return `
                                        <button type="button" data-pick-preset-icon="${ic.id}" title="${escapeHtml(ic.label)}" class="w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${active ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#161616] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                            <i class="fas ${ic.id} text-xs"></i>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                            <input id="studio-header-fa-input" type="text" value="${escapeHtml(hdr.icon_value || 'fa-clipboard-list')}" placeholder="FontAwesome class (e.g. fa-microchip)" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs font-mono text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                        </div>
                    ` : ''}

                    ${hdr.icon_mode === 'custom' ? `
                        <div class="space-y-2">
                            <div class="flex items-center gap-2">
                                ${hdr.icon_value && (hdr.icon_value.startsWith('http') || hdr.icon_value.startsWith('/') || hdr.icon_value.startsWith('data:')) ? `
                                    <img src="${escapeHtml(hdr.icon_value)}" alt="Custom Icon" class="w-9 h-9 rounded-lg object-cover border border-[#2E2E2E] shrink-0">
                                ` : ''}
                                <input id="studio-header-custom-icon-url" type="url" value="${escapeHtml(hdr.icon_value?.startsWith('fa-') ? '' : (hdr.icon_value || ''))}" placeholder="Icon image URL or upload..." class="flex-1 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                                <label for="studio-header-custom-icon-file" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                                    <i class="fas fa-upload mr-1"></i>Upload
                                </label>
                                <input id="studio-header-custom-icon-file" type="file" accept="image/*" class="sr-only">
                            </div>
                        </div>
                    ` : ''}
                </div>
            </div>
        </div>
    `;
}

function renderStudioBuilder(draft) {
    const sections = draft.schema_json.sections;
    if (state.activeSectionIndex >= sections.length) state.activeSectionIndex = Math.max(0, sections.length - 1);
    const activeSec = sections[state.activeSectionIndex];
    const allFields = getAllFieldsFromSchema(draft.schema_json);

    return `
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <!-- Main Builder Column -->
            <div class="xl:col-span-8 space-y-5">
                <!-- Form Metadata & Header Branding Card -->
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 sm:p-6 space-y-4">
                    <div>
                        <label for="studio-form-title" class="block text-xs font-bold text-[#8E8E8E] mb-1.5">Form Title *</label>
                        <input id="studio-form-title" type="text" value="${escapeHtml(draft.title)}" placeholder="e.g., ZDC Track Registration 2026" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-4 py-2.5 text-base font-bold text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                    </div>
                    <div>
                        <label for="studio-form-desc" class="block text-xs font-bold text-[#8E8E8E] mb-1.5">Form Description / Instructions</label>
                        <textarea id="studio-form-desc" rows="2" placeholder="Describe the purpose of this form or instructions for respondents..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-4 py-2.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none resize-y">${escapeHtml(draft.description || '')}</textarea>
                    </div>

                    ${renderHeaderBrandingControls(draft)}
                </div>

                <!-- Section Selector Bar -->
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <div class="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        ${sections.map((sec, idx) => `
                            <button type="button" data-select-section="${idx}" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${idx === state.activeSectionIndex ? 'bg-[#222222] text-[#EFECE6] border border-[#2E2E2E]' : 'text-[#8E8E8E] hover:text-[#EFECE6] border border-transparent'}">
                                Section ${idx + 1}: ${escapeHtml(sec.title)}
                            </button>
                        `).join('')}
                    </div>
                    <button type="button" id="btn-add-section" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap">
                        <i class="fas fa-layer-group mr-1.5"></i>Add Section
                    </button>
                </div>

                <!-- Active Section Card -->
                ${activeSec ? `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 sm:p-6 space-y-5">
                        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[#2E2E2E]">
                            <div class="flex-1 space-y-3">
                                <div class="flex items-center gap-2">
                                    <span class="text-xs font-mono text-[#8E8E8E]">Section ${state.activeSectionIndex + 1} of ${sections.length}</span>
                                </div>
                                <input id="studio-sec-title" type="text" value="${escapeHtml(activeSec.title)}" placeholder="Section title" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-sm font-bold text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                <input id="studio-sec-desc" type="text" value="${escapeHtml(activeSec.description || '')}" placeholder="Optional section subtitle or helper note" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#8E8E8E] focus:border-[#EFECE6] outline-none">
                            </div>
                            ${sections.length > 1 ? `
                                <button type="button" id="btn-delete-section" class="px-3 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs text-[#DC2626] hover:border-[#DC2626]/40 whitespace-nowrap shrink-0">
                                    <i class="fas fa-trash mr-1"></i>Remove Section
                                </button>
                            ` : ''}
                        </div>

                        <!-- Fields List (Sortable) -->
                        <div id="builder-fields-list" class="space-y-3">
                            ${activeSec.fields.length === 0 ? `
                                <div class="p-8 text-center border border-dashed border-[#2E2E2E] rounded-xl text-xs text-[#8E8E8E]">
                                    No questions in this section yet. Click any field type on the right palette to add one.
                                </div>
                            ` : activeSec.fields.map((fld, fIdx) => renderBuilderFieldCard(fld, fIdx, activeSec.fields.length, allFields)).join('')}
                        </div>

                        <!-- Section Routing / Branching -->
                        ${sections.length > 1 ? renderSectionBranchingEditor(activeSec, sections, allFields) : ''}
                    </div>
                ` : ''}
            </div>

            <!-- Right Sticky Field Palette -->
            <aside class="xl:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 space-y-4 xl:sticky xl:top-4">
                <div class="space-y-1">
                    <h3 class="text-sm font-bold text-[#EFECE6]">Field Palette</h3>
                    <p class="text-xs text-[#8E8E8E]">Click any field type to insert it into Section ${state.activeSectionIndex + 1}.</p>
                </div>

                ${['Text', 'Choice', 'Date & Scale', 'Upload'].map((cat) => {
                    const items = FIELD_TYPES.filter((t) => t.category === cat);
                    return `
                        <div class="space-y-2">
                            <p class="text-[11px] font-bold text-[#8E8E8E]">${cat}</p>
                            <div class="grid grid-cols-2 gap-2">
                                ${items.map((t) => `
                                    <button type="button" data-add-field="${t.type}" class="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-xs font-semibold text-[#EFECE6] hover:border-[#EFECE6]/50 hover:bg-[#222222] transition-colors text-left">
                                        <i class="fas ${t.icon} text-[#8E8E8E] w-4 text-center shrink-0"></i>
                                        <span class="truncate">${t.label}</span>
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }).join('')}
            </aside>
        </div>
    `;
}

function renderSmartConditionValueControl(fieldId, rIdx, rule, sourceField) {
    const mode = getConditionValueInputMode(sourceField, rule.operator);

    if (mode === 'none') {
        return `
            <div class="sm:col-span-4 px-3 py-1.5 rounded-lg bg-[#161616]/50 border border-[#2E2E2E] text-[11px] text-[#8E8E8E] italic">
                No value needed (${rule.operator === 'is_empty' ? 'checks if unanswered' : 'checks if answered'})
            </div>
        `;
    }

    if (mode === 'choice_single') {
        const opts = Array.isArray(sourceField?.options) ? sourceField.options : [];
        const currentVal = Array.isArray(rule.value) ? (rule.value[0] || '') : String(rule.value ?? '');
        return `
            <select data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                <option value="">Select choice...</option>
                ${opts.map((opt) => `<option value="${escapeHtml(opt)}" ${currentVal === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
            </select>
        `;
    }

    if (mode === 'choice_multi') {
        const opts = Array.isArray(sourceField?.options) ? sourceField.options : [];
        const selectedArr = Array.isArray(rule.value)
            ? rule.value.map((x) => String(x))
            : String(rule.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        return `
            <div class="sm:col-span-12 mt-1 p-2.5 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-1.5">
                <span class="block text-[10px] font-bold text-[#8E8E8E]">
                    ${rule.operator === 'all_in_list' ? 'Respondent must check ALL of these choices:' : rule.operator === 'not_in_list' ? 'Respondent must NOT select any of these choices:' : 'Show question if respondent selects ANY of these choices:'}
                </span>
                <div class="flex flex-wrap gap-2">
                    ${opts.map((opt) => {
                        const checked = selectedArr.includes(opt);
                        return `
                            <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors ${checked ? 'bg-[#222222] text-[#EFECE6] border-[#EFECE6]' : 'bg-[#0D0D0D] text-[#8E8E8E] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                <input type="checkbox" data-cond-multi-choice="${escapeHtml(fieldId)}" data-ridx="${rIdx}" value="${escapeHtml(opt)}" ${checked ? 'checked' : ''} class="w-3.5 h-3.5 accent-[#EFECE6]">
                                <span>${escapeHtml(opt)}</span>
                            </label>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    if (mode === 'scale_select') {
        const min = Number(sourceField?.validation?.min ?? 1);
        const max = Number(sourceField?.validation?.max ?? 5);
        const nums = [];
        for (let n = min; n <= max; n++) nums.push(n);
        const currentVal = String(rule.value ?? '');
        return `
            <select data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6] cursor-pointer">
                <option value="">Select rating/scale value...</option>
                ${nums.map((n) => `<option value="${n}" ${currentVal === String(n) ? 'selected' : ''}>${n}</option>`).join('')}
            </select>
        `;
    }

    if (mode === 'date') {
        return `
            <input type="date" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'time') {
        return `
            <input type="time" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'datetime') {
        return `
            <input type="datetime-local" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    if (mode === 'number') {
        return `
            <input type="number" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" placeholder="Enter number..." class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#EFECE6]">
        `;
    }

    return `
        <input type="text" data-cond-rule-prop="${escapeHtml(fieldId)}" data-ridx="${rIdx}" data-rprop="value" value="${escapeHtml(String(rule.value ?? ''))}" placeholder="Enter text value..." class="sm:col-span-4 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6]">
    `;
}

function renderBuilderFieldCard(field, idx, totalFields, allFields) {
    const isExpanded = state.expandedFieldId === field.id;
    const typeMeta = FIELD_TYPES.find((t) => t.type === field.type) || FIELD_TYPES[0];
    const priorFields = allFields.filter((f) => f.id !== field.id);
    const optImages = Array.isArray(field.option_images) ? field.option_images : [];

    return `
        <div class="bg-[#0D0D0D] border ${isExpanded ? 'border-[#EFECE6]/60' : 'border-[#2E2E2E]'} rounded-xl transition-colors" data-builder-field-id="${escapeHtml(field.id)}">
            <!-- Field Card Header -->
            <div class="p-3.5 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                    <span class="field-drag-handle cursor-grab text-[#5A5A5A] hover:text-[#EFECE6] px-1" title="Drag to reorder">
                        <i class="fas fa-grip-vertical text-xs"></i>
                    </span>
                    <button type="button" data-toggle-expand-field="${escapeHtml(field.id)}" class="flex items-center gap-2.5 min-w-0 flex-1 text-left">
                        <i class="fas ${typeMeta.icon} text-xs text-[#8E8E8E] shrink-0"></i>
                        <span class="text-sm font-bold text-[#EFECE6] truncate">${escapeHtml(field.label)}</span>
                        <span class="text-[11px] text-[#8E8E8E] shrink-0">· ${typeMeta.label}${field.required ? ' · Required' : ''}${field.image_url ? ' · Image' : ''}${field.conditional_logic?.enabled ? ' · Conditional' : ''}</span>
                    </button>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    ${idx > 0 ? `<button type="button" data-move-field="${escapeHtml(field.id)}" data-dir="-1" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Move up" aria-label="Move field up"><i class="fas fa-arrow-up text-[11px]"></i></button>` : ''}
                    ${idx < totalFields - 1 ? `<button type="button" data-move-field="${escapeHtml(field.id)}" data-dir="1" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Move down" aria-label="Move field down"><i class="fas fa-arrow-down text-[11px]"></i></button>` : ''}
                    <button type="button" data-dup-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" title="Duplicate field" aria-label="Duplicate field"><i class="fas fa-clone text-[11px]"></i></button>
                    <button type="button" data-del-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#DC2626] hover:bg-[#222222]" title="Delete field" aria-label="Delete field"><i class="fas fa-trash text-[11px]"></i></button>
                    <button type="button" data-toggle-expand-field="${escapeHtml(field.id)}" class="p-1.5 rounded-lg text-[#8E8E8E] hover:text-[#EFECE6] hover:bg-[#222222]" aria-label="Configure field">
                        <i class="fas fa-chevron-${isExpanded ? 'up' : 'down'} text-[11px]"></i>
                    </button>
                </div>
            </div>

            ${isExpanded ? `
                <div class="p-4 pt-3 border-t border-[#2E2E2E] space-y-4">
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Question Label *</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="label" value="${escapeHtml(field.label)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Input Type</label>
                            <select data-fld-type="${escapeHtml(field.id)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none cursor-pointer">
                                ${FIELD_TYPES.map((t) => `<option value="${t.type}" ${t.type === field.type ? 'selected' : ''}>${t.label}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Placeholder</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="placeholder" value="${escapeHtml(field.placeholder || '')}" placeholder="Optional placeholder hint" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                        <div>
                            <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Helper Description</label>
                            <input type="text" data-fld-prop="${escapeHtml(field.id)}" data-prop="help_text" value="${escapeHtml(field.help_text || '')}" placeholder="Shown below question label" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-2 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                        </div>
                    </div>

                    <!-- Question Image Attachment -->
                    <div class="p-3 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-2">
                        <div class="flex items-center justify-between">
                            <span class="text-[11px] font-bold text-[#8E8E8E]"><i class="fas fa-image mr-1.5"></i>Question Illustration / Image (Optional)</span>
                            ${field.image_url ? `
                                <button type="button" data-clear-fld-image="${escapeHtml(field.id)}" class="text-[11px] text-[#DC2626] hover:underline font-semibold">
                                    <i class="fas fa-times mr-1"></i>Remove Image
                                </button>
                            ` : ''}
                        </div>
                        ${field.image_url ? `
                            <div class="max-h-40 rounded-lg overflow-hidden border border-[#2E2E2E] bg-[#0D0D0D] inline-block">
                                <img src="${escapeHtml(field.image_url)}" alt="Question preview" class="max-h-40 w-auto object-contain">
                            </div>
                        ` : ''}
                        <div class="flex items-center gap-2">
                            <input type="url" data-fld-image-url="${escapeHtml(field.id)}" value="${escapeHtml(field.image_url || '')}" placeholder="Paste image URL or upload a diagram/photo..." class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                            <label class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap shrink-0">
                                <i class="fas fa-upload mr-1"></i>Upload Image
                                <input type="file" accept="image/*" data-fld-image-file="${escapeHtml(field.id)}" class="sr-only">
                            </label>
                        </div>
                    </div>

                    <div class="flex items-center justify-between pt-1">
                        <label class="inline-flex items-center gap-2 text-xs font-semibold text-[#EFECE6] cursor-pointer">
                            <input type="checkbox" data-fld-required="${escapeHtml(field.id)}" ${field.required ? 'checked' : ''} class="w-4 h-4 rounded accent-[#EFECE6]">
                            Required question
                        </label>
                    </div>

                    ${typeMeta.hasOptions ? `
                        <div class="pt-3 border-t border-[#2E2E2E] space-y-2.5">
                            <div class="flex items-center justify-between">
                                <span class="text-[11px] font-bold text-[#8E8E8E]">Choices / Options (Supports text &amp; per-option image)</span>
                                <button type="button" data-add-opt="${escapeHtml(field.id)}" class="px-2.5 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                    <i class="fas fa-plus mr-1"></i>Add Option
                                </button>
                            </div>
                            <div class="space-y-2">
                                ${(field.options || []).map((opt, oIdx) => {
                                    const optImg = optImages[oIdx] || '';
                                    return `
                                        <div class="p-2.5 rounded-xl bg-[#161616] border border-[#2E2E2E] space-y-2">
                                            <div class="flex items-center gap-2">
                                                <span class="text-[11px] font-mono text-[#5A5A5A] w-5 text-right tabular-nums">${oIdx + 1}.</span>
                                                <input type="text" data-opt-input="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" value="${escapeHtml(opt)}" placeholder="Option label" class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                                <label class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-semibold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer whitespace-nowrap" title="Upload image for this option">
                                                    <i class="fas fa-image mr-1"></i>Image
                                                    <input type="file" accept="image/*" data-opt-image-file="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="sr-only">
                                                </label>
                                                ${(field.options || []).length > 1 ? `
                                                    <button type="button" data-del-opt="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="p-1.5 text-[#DC2626] hover:bg-[#222222] rounded-lg" aria-label="Remove option">
                                                        <i class="fas fa-times text-xs"></i>
                                                    </button>
                                                ` : ''}
                                            </div>
                                            <div class="flex items-center gap-2 pl-7">
                                                ${optImg ? `
                                                    <img src="${escapeHtml(optImg)}" alt="Option ${oIdx + 1}" class="w-10 h-10 rounded-lg object-cover border border-[#2E2E2E] shrink-0">
                                                ` : ''}
                                                <input type="url" data-opt-image-url="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" value="${escapeHtml(optImg)}" placeholder="Optional image URL for Option ${oIdx + 1}..." class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1 text-[11px] text-[#8E8E8E] focus:text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                                                ${optImg ? `
                                                    <button type="button" data-clear-opt-image="${escapeHtml(field.id)}" data-opt-idx="${oIdx}" class="text-[11px] text-[#DC2626] hover:underline px-1.5">Clear</button>
                                                ` : ''}
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}

                    ${renderFieldValidationConfig(field)}

                    <!-- Smart Conditional Visibility Logic -->
                    <div class="pt-3 border-t border-[#2E2E2E] space-y-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <label class="inline-flex items-center gap-2 text-xs font-semibold text-[#EFECE6] cursor-pointer">
                                <input type="checkbox" data-cond-toggle="${escapeHtml(field.id)}" ${field.conditional_logic?.enabled ? 'checked' : ''} class="w-4 h-4 rounded accent-[#EFECE6]">
                                Conditional Visibility (Show this question only when...)
                            </label>
                            ${field.conditional_logic?.enabled ? `
                                <select data-cond-match="${escapeHtml(field.id)}" class="bg-[#161616] border border-[#2E2E2E] rounded-lg px-2.5 py-1 text-[11px] font-bold text-[#EFECE6] cursor-pointer">
                                    <option value="all" ${field.conditional_logic.match === 'all' ? 'selected' : ''}>Match ALL conditions (AND)</option>
                                    <option value="any" ${field.conditional_logic.match === 'any' ? 'selected' : ''}>Match ANY condition (OR)</option>
                                </select>
                            ` : ''}
                        </div>

                        ${field.conditional_logic?.enabled ? `
                            <div class="space-y-2.5 pl-1">
                                ${priorFields.length === 0 ? `<p class="text-[11px] text-[#D97706]">Add another question first to create a condition.</p>` : `
                                    ${(field.conditional_logic.rules || []).map((rule, rIdx) => {
                                        const sourceField = priorFields.find((pf) => pf.id === rule.fieldId) || priorFields[0];
                                        const validOps = getOperatorsForFieldType(sourceField?.type);
                                        return `
                                            <div class="p-3 rounded-xl bg-[#161616]/70 border border-[#2E2E2E] space-y-2">
                                                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                    <select data-cond-rule-prop="${escapeHtml(field.id)}" data-ridx="${rIdx}" data-rprop="fieldId" class="sm:col-span-4 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                                                        ${priorFields.map((pf) => `<option value="${escapeHtml(pf.id)}" ${sourceField?.id === pf.id ? 'selected' : ''}>${escapeHtml(pf.label)} (${pf.type})</option>`).join('')}
                                                    </select>
                                                    <select data-cond-rule-prop="${escapeHtml(field.id)}" data-ridx="${rIdx}" data-rprop="operator" class="sm:col-span-3 bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-2.5 py-1.5 text-xs text-[#EFECE6] cursor-pointer">
                                                        ${validOps.map((op) => `<option value="${op.id}" ${rule.operator === op.id ? 'selected' : ''}>${escapeHtml(op.label)}</option>`).join('')}
                                                    </select>
                                                    ${getConditionValueInputMode(sourceField, rule.operator) !== 'choice_multi' ? renderSmartConditionValueControl(field.id, rIdx, rule, sourceField) : `<div class="sm:col-span-4 text-[11px] text-[#8E8E8E] px-2">Pick choices below:</div>`}
                                                    <button type="button" data-del-cond-rule="${escapeHtml(field.id)}" data-ridx="${rIdx}" class="sm:col-span-1 p-1.5 text-[#DC2626] hover:bg-[#222222] rounded-lg justify-self-end" aria-label="Remove rule">
                                                        <i class="fas fa-times text-xs"></i>
                                                    </button>
                                                </div>
                                                ${getConditionValueInputMode(sourceField, rule.operator) === 'choice_multi' ? renderSmartConditionValueControl(field.id, rIdx, rule, sourceField) : ''}
                                            </div>
                                        `;
                                    }).join('')}
                                    <button type="button" data-add-cond-rule="${escapeHtml(field.id)}" class="px-2.5 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                        <i class="fas fa-plus mr-1"></i>Add Condition Rule
                                    </button>
                                `}
                            </div>
                        ` : ''}
                    </div>
                </div>
            ` : ''}
        </div>
    `;
}

function renderFieldValidationConfig(field) {
    const v = field.validation || {};
    if (field.type === 'short_text' || field.type === 'long_text') {
        return `
            <div class="grid grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Min Characters</label>
                    <input type="number" min="0" data-fld-val="${escapeHtml(field.id)}" data-vprop="minLength" value="${escapeHtml(v.minLength ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max Characters</label>
                    <input type="number" min="1" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxLength" value="${escapeHtml(v.maxLength ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    if (field.type === 'number') {
        return `
            <div class="grid grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Minimum Value</label>
                    <input type="number" data-fld-val="${escapeHtml(field.id)}" data-vprop="min" value="${escapeHtml(v.min ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Maximum Value</label>
                    <input type="number" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? '')}" placeholder="None" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    if (field.type === 'linear_scale') {
        return `
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Scale Start</label>
                    <input type="number" min="0" max="1" data-fld-val="${escapeHtml(field.id)}" data-vprop="min" value="${escapeHtml(v.min ?? 1)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Scale End</label>
                    <input type="number" min="2" max="10" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? 5)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Low Label</label>
                    <input type="text" data-fld-val="${escapeHtml(field.id)}" data-vprop="minLabel" value="${escapeHtml(v.minLabel || '')}" placeholder="Low" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">High Label</label>
                    <input type="text" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxLabel" value="${escapeHtml(v.maxLabel || '')}" placeholder="High" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                </div>
            </div>
        `;
    }
    if (field.type === 'rating') {
        return `
            <div class="pt-2 border-t border-[#2E2E2E]">
                <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max Stars (3–10)</label>
                <input type="number" min="3" max="10" data-fld-val="${escapeHtml(field.id)}" data-vprop="max" value="${escapeHtml(v.max ?? 5)}" class="w-32 bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
            </div>
        `;
    }
    if (field.type === 'file') {
        return `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Max File Size (MB)</label>
                    <input type="number" min="1" max="50" data-fld-val="${escapeHtml(field.id)}" data-vprop="maxFileSizeMb" value="${escapeHtml(v.maxFileSizeMb ?? 10)}" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
                <div>
                    <label class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Allowed Extensions (comma-separated)</label>
                    <input type="text" data-fld-exts="${escapeHtml(field.id)}" value="${escapeHtml((v.allowedExtensions || []).join(', '))}" placeholder=".pdf, .png, .jpg, .zip" class="w-full bg-[#161616] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6] font-mono">
                </div>
            </div>
        `;
    }
    return '';
}

function renderSectionBranchingEditor(section, sections) {
    const rule = section.next_section_rule || { default_target: 'next', branches: [] };
    const targetOptions = [
        { id: 'next', label: 'Continue to next section' },
        { id: 'submit', label: 'Submit form directly' },
        ...sections
            .filter((s) => s.id !== section.id)
            .map((s) => ({ id: s.id, label: `Jump to: ${s.title}` }))
    ];

    return `
        <div class="pt-4 border-t border-[#2E2E2E] space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h4 class="text-xs font-bold text-[#EFECE6]">Section Navigation &amp; Branching</h4>
                    <p class="text-[11px] text-[#8E8E8E]">Define where respondents go after completing this section.</p>
                </div>
                <select id="sec-default-target" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-lg px-3 py-1.5 text-xs text-[#EFECE6]">
                    ${targetOptions.map((opt) => `<option value="${escapeHtml(opt.id)}" ${rule.default_target === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
                </select>
            </div>

            ${(rule.branches || []).map((br, bIdx) => {
                const brField = section.fields.find((f) => f.id === br.fieldId) || section.fields[0];
                const brOps = getOperatorsForFieldType(brField?.type);
                const brMode = getConditionValueInputMode(brField, br.operator);
                return `
                    <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-[#0D0D0D] p-2.5 rounded-xl border border-[#2E2E2E]">
                        <select data-sec-branch="${bIdx}" data-bprop="fieldId" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${section.fields.map((f) => `<option value="${escapeHtml(f.id)}" ${brField?.id === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                        </select>
                        <select data-sec-branch="${bIdx}" data-bprop="operator" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${brOps.map((op) => `<option value="${op.id}" ${br.operator === op.id ? 'selected' : ''}>${escapeHtml(op.label)}</option>`).join('')}
                        </select>
                        ${brMode === 'choice_single' || brMode === 'choice_multi' ? `
                            <select data-sec-branch="${bIdx}" data-bprop="value" class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                                <option value="">Select option...</option>
                                ${(brField?.options || []).map((opt) => `<option value="${escapeHtml(opt)}" ${String(br.value ?? '') === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                            </select>
                        ` : brMode === 'date' ? `
                            <input type="date" data-sec-branch="${bIdx}" data-bprop="value" value="${escapeHtml(br.value ?? '')}" class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs font-mono text-[#EFECE6]">
                        ` : `
                            <input type="text" data-sec-branch="${bIdx}" data-bprop="value" value="${escapeHtml(br.value ?? '')}" placeholder="Answer value" ${brMode === 'none' ? 'disabled' : ''} class="sm:col-span-2 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6] disabled:opacity-40">
                        `}
                        <select data-sec-branch="${bIdx}" data-bprop="target" class="sm:col-span-3 bg-[#161616] border border-[#2E2E2E] rounded-lg px-2 py-1.5 text-xs text-[#EFECE6]">
                            ${targetOptions.map((opt) => `<option value="${escapeHtml(opt.id)}" ${br.target === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
                        </select>
                        <button type="button" data-del-sec-branch="${bIdx}" class="sm:col-span-1 p-1.5 text-[#DC2626] justify-self-end"><i class="fas fa-times text-xs"></i></button>
                    </div>
                `;
            }).join('')}

            ${section.fields.length > 0 ? `
                <button type="button" id="btn-add-sec-branch" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                    <i class="fas fa-code-branch mr-1.5"></i>Add Conditional Branch
                </button>
            ` : ''}
        </div>
    `;
}

function renderStudioAccess(draft, shareUrl) {
    const roles = new Set(draft.allowed_roles || []);
    const toLocalDt = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <!-- Shareable Link & Access Control -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 space-y-5">
                <div class="space-y-1">
                    <h3 class="text-base font-bold text-[#EFECE6]">Shareable Link &amp; Audience Access</h3>
                    <p class="text-xs text-[#8E8E8E]">Define who can open and submit this form via its direct link.</p>
                </div>

                <div class="space-y-2">
                    <label for="studio-form-slug" class="block text-xs font-bold text-[#8E8E8E]">Form URL Slug *</label>
                    <div class="flex items-center gap-2">
                        <span class="text-xs font-mono text-[#8E8E8E] bg-[#0D0D0D] border border-[#2E2E2E] px-3 py-2 rounded-xl whitespace-nowrap">form.html?slug=</span>
                        <input id="studio-form-slug" type="text" value="${escapeHtml(draft.slug)}" class="flex-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs font-mono text-[#EFECE6] focus:border-[#EFECE6] outline-none">
                    </div>
                    <div class="flex items-center justify-between gap-2 pt-1">
                        <code id="studio-full-share-url" class="text-[11px] font-mono text-[#8E8E8E] truncate">${escapeHtml(shareUrl)}</code>
                        <button type="button" id="btn-copy-studio-url" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap shrink-0">
                            <i class="fas fa-copy mr-1"></i>Copy Link
                        </button>
                    </div>
                </div>

                <div class="space-y-2.5 pt-2 border-t border-[#2E2E2E]">
                    <span class="block text-xs font-bold text-[#8E8E8E]">Who Can Access This Link?</span>
                    ${[
                        { id: 'public', title: 'Anyone with the link (Public)', desc: 'Guests and signed-in members can open and submit without logging in.' },
                        { id: 'authenticated', title: 'All Signed-in ZDC Users', desc: 'Requires an active ZDC account (Students, Leaders, or Admins).' },
                        { id: 'roles', title: 'Specific Roles Only', desc: 'Restrict access strictly to selected platform roles below.' }
                    ].map((opt) => `
                        <label class="flex items-start gap-3 p-3.5 rounded-xl bg-[#0D0D0D] border ${draft.access_mode === opt.id ? 'border-[#EFECE6]' : 'border-[#2E2E2E]'} cursor-pointer">
                            <input type="radio" name="studio_access_mode" value="${opt.id}" ${draft.access_mode === opt.id ? 'checked' : ''} class="mt-0.5 accent-[#EFECE6]">
                            <div>
                                <p class="text-xs font-bold text-[#EFECE6]">${opt.title}</p>
                                <p class="text-[11px] text-[#8E8E8E] mt-0.5">${opt.desc}</p>
                            </div>
                        </label>
                    `).join('')}
                </div>

                ${draft.access_mode === 'roles' ? `
                    <div class="p-4 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-2.5">
                        <span class="block text-xs font-bold text-[#EFECE6]">Allowed Roles *</span>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            ${[
                                { id: 'student', label: 'Students' },
                                { id: 'leader', label: 'Leaders' },
                                { id: 'admin', label: 'Admins & Staff' }
                            ].map((r) => `
                                <label class="flex items-center gap-2 p-2.5 rounded-lg bg-[#161616] border ${roles.has(r.id) ? 'border-[#EFECE6]' : 'border-[#2E2E2E]'} cursor-pointer text-xs font-semibold text-[#EFECE6]">
                                    <input type="checkbox" data-allowed-role="${r.id}" ${roles.has(r.id) ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                                    ${r.label}
                                </label>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
            </div>

            <!-- Rules, Schedule, Quota & Notifications -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 space-y-5">
                <div class="space-y-1">
                    <h3 class="text-base font-bold text-[#EFECE6]">Rules, Schedule &amp; Response Editing</h3>
                    <p class="text-xs text-[#8E8E8E]">Configure submission limits, response editing, opening/closing schedule, and alerts.</p>
                </div>

                <div class="space-y-3">
                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Limit to 1 response per user</p>
                            <p class="text-[11px] text-[#8E8E8E]">When enabled, each user can only submit once. When disabled, users can submit multiple times.</p>
                        </div>
                        <input id="rule-single-sub" type="checkbox" ${draft.single_submission ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Allow respondents to edit their response after submitting</p>
                            <p class="text-[11px] text-[#8E8E8E]">Respondents returning to the form link can view and update their submitted answers while the form is open.</p>
                        </div>
                        <input id="rule-allow-edit" type="checkbox" ${draft.allow_edit_after_submit ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Auto-fill ZDC profile details</p>
                            <p class="text-[11px] text-[#8E8E8E]">Pre-populate matching Name, Email, University, and Track fields.</p>
                        </div>
                        <input id="rule-autofill" type="checkbox" ${draft.require_profile_autofill ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>

                    <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] cursor-pointer">
                        <div>
                            <p class="text-xs font-bold text-[#EFECE6]">Auto in-app notification on submission</p>
                            <p class="text-[11px] text-[#8E8E8E]">Dispatch an alert into ZDC notifications when a response is received.</p>
                        </div>
                        <input id="rule-notify" type="checkbox" ${draft.notify_on_submit ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]">
                    </label>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#2E2E2E]">
                    <div>
                        <label for="rule-starts-at" class="block text-xs font-bold text-[#8E8E8E] mb-1">Opens At (Optional)</label>
                        <input id="rule-starts-at" type="datetime-local" value="${escapeHtml(toLocalDt(draft.starts_at))}" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                    <div>
                        <label for="rule-ends-at" class="block text-xs font-bold text-[#8E8E8E] mb-1">Closes At (Optional)</label>
                        <input id="rule-ends-at" type="datetime-local" value="${escapeHtml(toLocalDt(draft.ends_at))}" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label for="rule-max-responses" class="block text-xs font-bold text-[#8E8E8E] mb-1">Maximum Responses Cap</label>
                        <input id="rule-max-responses" type="number" min="1" value="${escapeHtml(draft.max_responses ?? '')}" placeholder="Unlimited" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs font-mono text-[#EFECE6]">
                    </div>
                    <div>
                        <label for="rule-status" class="block text-xs font-bold text-[#8E8E8E] mb-1">Form Status</label>
                        <select id="rule-status" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6] cursor-pointer">
                            <option value="draft" ${draft.status === 'draft' ? 'selected' : ''}>Draft (Not Yet Open)</option>
                            <option value="published" ${draft.status === 'published' ? 'selected' : ''}>Published (Live)</option>
                            <option value="closed" ${draft.status === 'closed' ? 'selected' : ''}>Closed</option>
                            <option value="archived" ${draft.status === 'archived' ? 'selected' : ''}>Archived</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label for="rule-confirmation-msg" class="block text-xs font-bold text-[#8E8E8E] mb-1">Confirmation Message After Submit</label>
                    <textarea id="rule-confirmation-msg" rows="2" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#EFECE6] resize-none">${escapeHtml(draft.confirmation_message || '')}</textarea>
                </div>
            </div>
        </div>
    `;
}

function renderStudioPreview() {
    return `
        <div class="max-w-3xl mx-auto">
            <div id="studio-live-preview-mount"></div>
        </div>
    `;
}

function bindStudioEvents(root) {
    const draft = state.draft;
    draft.schema_json = normalizeFormSchema(draft.schema_json);
    const sections = draft.schema_json.sections;
    const activeSec = sections[state.activeSectionIndex];

    root.querySelector('#btn-studio-back')?.addEventListener('click', () => {
        state.view = 'directory';
        fetchFormsDirectory();
    });

    root.querySelectorAll('[data-studio-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.studioTab = btn.getAttribute('data-studio-tab');
            render();
        });
    });

    root.querySelectorAll('[data-save-draft-btn]').forEach((btn) => {
        btn.addEventListener('click', () => saveStudioForm(null));
    });
    root.querySelectorAll('[data-publish-form-btn]').forEach((btn) => {
        btn.addEventListener('click', () => saveStudioForm('published'));
    });

    if (state.studioTab === 'preview') {
        const mount = root.querySelector('#studio-live-preview-mount');
        if (mount) {
            mountFormRenderer(mount, { form: draft, isPreview: true });
        }
        return;
    }

    if (state.studioTab === 'access') {
        root.querySelector('#studio-form-slug')?.addEventListener('input', (e) => {
            state.slugManuallyEdited = true;
            draft.slug = sanitizeSlug(e.target.value);
            const urlPreview = root.querySelector('#studio-full-share-url');
            if (urlPreview) urlPreview.textContent = getFormShareUrl(draft.slug);
        });
        root.querySelector('#btn-copy-studio-url')?.addEventListener('click', () => {
            copyText(getFormShareUrl(draft.slug));
        });
        root.querySelectorAll('input[name="studio_access_mode"]').forEach((r) => {
            r.addEventListener('change', () => {
                draft.access_mode = r.value;
                render();
            });
        });
        root.querySelectorAll('[data-allowed-role]').forEach((chk) => {
            chk.addEventListener('change', () => {
                const roleName = chk.getAttribute('data-allowed-role');
                const set = new Set(draft.allowed_roles || []);
                if (chk.checked) set.add(roleName);
                else set.delete(roleName);
                draft.allowed_roles = Array.from(set);
                render();
            });
        });
        root.querySelector('#rule-single-sub')?.addEventListener('change', (e) => { draft.single_submission = e.target.checked; });
        root.querySelector('#rule-allow-edit')?.addEventListener('change', (e) => { draft.allow_edit_after_submit = e.target.checked; });
        root.querySelector('#rule-autofill')?.addEventListener('change', (e) => { draft.require_profile_autofill = e.target.checked; });
        root.querySelector('#rule-notify')?.addEventListener('change', (e) => { draft.notify_on_submit = e.target.checked; });
        root.querySelector('#rule-starts-at')?.addEventListener('change', (e) => {
            draft.starts_at = e.target.value ? new Date(e.target.value).toISOString() : null;
        });
        root.querySelector('#rule-ends-at')?.addEventListener('change', (e) => {
            draft.ends_at = e.target.value ? new Date(e.target.value).toISOString() : null;
        });
        root.querySelector('#rule-max-responses')?.addEventListener('input', (e) => {
            draft.max_responses = e.target.value ? Number(e.target.value) : null;
        });
        root.querySelector('#rule-status')?.addEventListener('change', (e) => { draft.status = e.target.value; });
        root.querySelector('#rule-confirmation-msg')?.addEventListener('input', (e) => { draft.confirmation_message = e.target.value; });
        return;
    }

    // Builder Tab Events
    root.querySelector('#studio-form-title')?.addEventListener('input', (e) => {
        draft.title = e.target.value;
        if (!state.slugManuallyEdited && !draft.id) {
            draft.slug = slugifyFormTitle(draft.title);
        }
        const heading = root.querySelector('h2');
        if (heading) heading.textContent = draft.title || 'Untitled Form';
    });

    root.querySelector('#studio-form-desc')?.addEventListener('input', (e) => {
        draft.description = e.target.value;
    });

    // Header Branding Events
    const hdr = draft.schema_json.header;
    root.querySelector('#studio-header-cover-url')?.addEventListener('change', (e) => {
        hdr.cover_image_url = e.target.value.trim();
        render();
    });
    root.querySelector('#studio-header-cover-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const url = await uploadFormMediaAsset(file, 'covers');
        if (url) {
            hdr.cover_image_url = url;
            render();
        }
    });
    root.querySelector('#btn-clear-header-cover')?.addEventListener('click', () => {
        hdr.cover_image_url = '';
        render();
    });

    root.querySelectorAll('[data-header-icon-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-header-icon-mode');
            hdr.icon_mode = mode;
            if (mode === 'fontawesome' && (!hdr.icon_value || !hdr.icon_value.startsWith('fa-'))) {
                hdr.icon_value = 'fa-clipboard-list';
            }
            render();
        });
    });

    root.querySelectorAll('[data-pick-preset-icon]').forEach((btn) => {
        btn.addEventListener('click', () => {
            hdr.icon_mode = 'fontawesome';
            hdr.icon_value = btn.getAttribute('data-pick-preset-icon');
            render();
        });
    });

    root.querySelector('#studio-header-fa-input')?.addEventListener('input', (e) => {
        hdr.icon_value = e.target.value.trim() || 'fa-clipboard-list';
    });

    root.querySelector('#studio-header-custom-icon-url')?.addEventListener('change', (e) => {
        hdr.icon_value = e.target.value.trim();
        render();
    });
    root.querySelector('#studio-header-custom-icon-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const url = await uploadFormMediaAsset(file, 'icons');
        if (url) {
            hdr.icon_value = url;
            render();
        }
    });

    root.querySelectorAll('[data-select-section]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.activeSectionIndex = Number(btn.getAttribute('data-select-section'));
            state.expandedFieldId = sections[state.activeSectionIndex]?.fields[0]?.id || null;
            render();
        });
    });

    root.querySelector('#btn-add-section')?.addEventListener('click', () => {
        const newSec = createDefaultSection(sections.length);
        sections.push(newSec);
        state.activeSectionIndex = sections.length - 1;
        state.expandedFieldId = newSec.fields[0]?.id || null;
        render();
    });

    root.querySelector('#btn-delete-section')?.addEventListener('click', () => {
        if (sections.length <= 1) return;
        sections.splice(state.activeSectionIndex, 1);
        state.activeSectionIndex = Math.max(0, state.activeSectionIndex - 1);
        state.expandedFieldId = sections[state.activeSectionIndex]?.fields[0]?.id || null;
        render();
    });

    if (activeSec) {
        root.querySelector('#studio-sec-title')?.addEventListener('input', (e) => {
            activeSec.title = e.target.value;
            const tabBtn = root.querySelector(`[data-select-section="${state.activeSectionIndex}"]`);
            if (tabBtn) tabBtn.textContent = `Section ${state.activeSectionIndex + 1}: ${activeSec.title || 'Untitled'}`;
        });
        root.querySelector('#studio-sec-desc')?.addEventListener('input', (e) => {
            activeSec.description = e.target.value;
        });

        // SortableJS drag-and-drop field reordering
        const fieldsListEl = root.querySelector('#builder-fields-list');
        if (fieldsListEl && typeof window.Sortable !== 'undefined' && activeSec.fields.length > 1) {
            new window.Sortable(fieldsListEl, {
                handle: '.field-drag-handle',
                animation: 150,
                onEnd: (evt) => {
                    if (evt.oldIndex === evt.newIndex) return;
                    const [moved] = activeSec.fields.splice(evt.oldIndex, 1);
                    activeSec.fields.splice(evt.newIndex, 0, moved);
                    render();
                }
            });
        }

        // Section branching
        root.querySelector('#sec-default-target')?.addEventListener('change', (e) => {
            activeSec.next_section_rule.default_target = e.target.value;
        });
        root.querySelector('#btn-add-sec-branch')?.addEventListener('click', () => {
            if (!activeSec.fields.length) return;
            const firstFld = activeSec.fields[0];
            activeSec.next_section_rule.branches.push({
                fieldId: firstFld.id,
                operator: 'equals',
                value: firstFld.options?.[0] || '',
                target: 'next'
            });
            render();
        });
        root.querySelectorAll('[data-sec-branch]').forEach((el) => {
            const evtType = el.tagName === 'SELECT' ? 'change' : 'input';
            el.addEventListener(evtType, () => {
                const idx = Number(el.getAttribute('data-sec-branch'));
                const prop = el.getAttribute('data-bprop');
                const br = activeSec.next_section_rule.branches[idx];
                if (!br) return;
                br[prop] = el.value;
                if (prop === 'fieldId' || prop === 'operator') {
                    render();
                }
            });
        });
        root.querySelectorAll('[data-del-sec-branch]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-del-sec-branch'));
                activeSec.next_section_rule.branches.splice(idx, 1);
                render();
            });
        });
    }

    // Add field from palette
    root.querySelectorAll('[data-add-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const type = btn.getAttribute('data-add-field');
            const newFld = createDefaultField(type, activeSec.fields.length);
            activeSec.fields.push(newFld);
            state.expandedFieldId = newFld.id;
            render();
        });
    });

    // Field card actions
    root.querySelectorAll('[data-toggle-expand-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-toggle-expand-field');
            state.expandedFieldId = state.expandedFieldId === id ? null : id;
            render();
        });
    });

    root.querySelectorAll('[data-move-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-move-field');
            const dir = Number(btn.getAttribute('data-dir'));
            const idx = activeSec.fields.findIndex((f) => f.id === id);
            const targetIdx = idx + dir;
            if (idx === -1 || targetIdx < 0 || targetIdx >= activeSec.fields.length) return;
            const [item] = activeSec.fields.splice(idx, 1);
            activeSec.fields.splice(targetIdx, 0, item);
            render();
        });
    });

    root.querySelectorAll('[data-dup-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-dup-field');
            const idx = activeSec.fields.findIndex((f) => f.id === id);
            if (idx === -1) return;
            const copy = JSON.parse(JSON.stringify(activeSec.fields[idx]));
            copy.id = generateId('fld');
            copy.label = `${copy.label} (Copy)`;
            activeSec.fields.splice(idx + 1, 0, copy);
            state.expandedFieldId = copy.id;
            render();
        });
    });

    root.querySelectorAll('[data-del-field]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!activeSec) return;
            const id = btn.getAttribute('data-del-field');
            activeSec.fields = activeSec.fields.filter((f) => f.id !== id);
            if (state.expandedFieldId === id) {
                state.expandedFieldId = activeSec.fields[0]?.id || null;
            }
            render();
        });
    });

    const findField = (id) => activeSec?.fields.find((f) => f.id === id);

    root.querySelectorAll('[data-fld-prop]').forEach((el) => {
        el.addEventListener('input', () => {
            const fld = findField(el.getAttribute('data-fld-prop'));
            if (!fld) return;
            fld[el.getAttribute('data-prop')] = el.value;
            if (el.getAttribute('data-prop') === 'label') {
                const titleEl = root.querySelector(`[data-builder-field-id="${CSS.escape(fld.id)}"] [data-toggle-expand-field] span.text-sm`);
                if (titleEl) titleEl.textContent = el.value || 'Untitled Question';
            }
        });
    });

    // Question Image Events
    root.querySelectorAll('[data-fld-image-url]').forEach((inp) => {
        inp.addEventListener('change', () => {
            const fld = findField(inp.getAttribute('data-fld-image-url'));
            if (!fld) return;
            fld.image_url = inp.value.trim();
            render();
        });
    });
    root.querySelectorAll('[data-fld-image-file]').forEach((inp) => {
        inp.addEventListener('change', async () => {
            const fld = findField(inp.getAttribute('data-fld-image-file'));
            const file = inp.files?.[0];
            if (!fld || !file) return;
            const url = await uploadFormMediaAsset(file, 'questions');
            if (url) {
                fld.image_url = url;
                render();
            }
        });
    });
    root.querySelectorAll('[data-clear-fld-image]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-clear-fld-image'));
            if (fld) {
                fld.image_url = '';
                render();
            }
        });
    });

    root.querySelectorAll('[data-fld-type]').forEach((sel) => {
        sel.addEventListener('change', () => {
            const fld = findField(sel.getAttribute('data-fld-type'));
            if (!fld) return;
            const replacement = createDefaultField(sel.value, 0);
            fld.type = replacement.type;
            const meta = FIELD_TYPES.find((t) => t.type === fld.type);
            if (meta?.hasOptions && (!fld.options || fld.options.length === 0)) {
                fld.options = ['Option 1', 'Option 2'];
                fld.option_images = ['', ''];
            }
            fld.validation = replacement.validation;
            render();
        });
    });

    root.querySelectorAll('[data-fld-required]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-fld-required'));
            if (fld) {
                fld.required = chk.checked;
                render();
            }
        });
    });

    root.querySelectorAll('[data-add-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-add-opt'));
            if (!fld) return;
            fld.options = fld.options || [];
            fld.option_images = fld.option_images || [];
            fld.options.push(`Option ${fld.options.length + 1}`);
            fld.option_images.push('');
            render();
        });
    });

    root.querySelectorAll('[data-opt-input]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-opt-input'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.options)) {
                fld.options[oIdx] = inp.value;
            }
        });
    });

    root.querySelectorAll('[data-opt-image-url]').forEach((inp) => {
        inp.addEventListener('change', () => {
            const fld = findField(inp.getAttribute('data-opt-image-url'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            if (fld) {
                fld.option_images = fld.option_images || [];
                fld.option_images[oIdx] = inp.value.trim();
                render();
            }
        });
    });

    root.querySelectorAll('[data-opt-image-file]').forEach((inp) => {
        inp.addEventListener('change', async () => {
            const fld = findField(inp.getAttribute('data-opt-image-file'));
            const oIdx = Number(inp.getAttribute('data-opt-idx'));
            const file = inp.files?.[0];
            if (!fld || !file) return;
            const url = await uploadFormMediaAsset(file, 'options');
            if (url) {
                fld.option_images = fld.option_images || [];
                fld.option_images[oIdx] = url;
                render();
            }
        });
    });

    root.querySelectorAll('[data-clear-opt-image]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-clear-opt-image'));
            const oIdx = Number(btn.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.option_images)) {
                fld.option_images[oIdx] = '';
                render();
            }
        });
    });

    root.querySelectorAll('[data-del-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-del-opt'));
            const oIdx = Number(btn.getAttribute('data-opt-idx'));
            if (fld && Array.isArray(fld.options) && fld.options.length > 1) {
                fld.options.splice(oIdx, 1);
                if (Array.isArray(fld.option_images)) {
                    fld.option_images.splice(oIdx, 1);
                }
                render();
            }
        });
    });

    root.querySelectorAll('[data-fld-val]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-fld-val'));
            const prop = inp.getAttribute('data-vprop');
            if (!fld) return;
            fld.validation = fld.validation || {};
            if (inp.type === 'number') {
                fld.validation[prop] = inp.value === '' ? null : Number(inp.value);
            } else {
                fld.validation[prop] = inp.value;
            }
        });
    });

    root.querySelectorAll('[data-fld-exts]').forEach((inp) => {
        inp.addEventListener('input', () => {
            const fld = findField(inp.getAttribute('data-fld-exts'));
            if (!fld) return;
            fld.validation = fld.validation || {};
            fld.validation.allowedExtensions = inp.value
                .split(',')
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean)
                .map((s) => (s.startsWith('.') ? s : `.${s}`));
        });
    });

    // Smart Conditional Visibility Events
    root.querySelectorAll('[data-cond-toggle]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-cond-toggle'));
            if (!fld) return;
            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld.id);
            fld.conditional_logic = fld.conditional_logic || { enabled: false, match: 'all', rules: [] };
            fld.conditional_logic.enabled = chk.checked;
            if (chk.checked && fld.conditional_logic.rules.length === 0 && allFields.length > 0) {
                const src = allFields[0];
                const defaultOp = getOperatorsForFieldType(src.type)[0]?.id || 'equals';
                const defaultVal = (src.options && src.options.length > 0) ? src.options[0] : '';
                fld.conditional_logic.rules.push({ fieldId: src.id, operator: defaultOp, value: defaultVal });
            }
            render();
        });
    });

    root.querySelectorAll('[data-cond-match]').forEach((sel) => {
        sel.addEventListener('change', () => {
            const fld = findField(sel.getAttribute('data-cond-match'));
            if (fld?.conditional_logic) fld.conditional_logic.match = sel.value;
        });
    });

    root.querySelectorAll('[data-add-cond-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-add-cond-rule'));
            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld?.id);
            if (!fld || !allFields.length) return;
            const src = allFields[0];
            const defaultOp = getOperatorsForFieldType(src.type)[0]?.id || 'equals';
            const defaultVal = (src.options && src.options.length > 0) ? src.options[0] : '';
            fld.conditional_logic.rules.push({ fieldId: src.id, operator: defaultOp, value: defaultVal });
            render();
        });
    });

    root.querySelectorAll('[data-cond-rule-prop]').forEach((el) => {
        const evt = el.tagName === 'SELECT' || el.type === 'date' || el.type === 'time' || el.type === 'datetime-local' ? 'change' : 'input';
        el.addEventListener(evt, () => {
            const fld = findField(el.getAttribute('data-cond-rule-prop'));
            const rIdx = Number(el.getAttribute('data-ridx'));
            const rProp = el.getAttribute('data-rprop');
            const rule = fld?.conditional_logic?.rules?.[rIdx];
            if (!rule) return;

            const allFields = getAllFieldsFromSchema(draft.schema_json).filter((f) => f.id !== fld.id);

            if (rProp === 'fieldId') {
                rule.fieldId = el.value;
                const newSrc = allFields.find((f) => f.id === el.value);
                const validOps = getOperatorsForFieldType(newSrc?.type);
                if (!validOps.some((o) => o.id === rule.operator)) {
                    rule.operator = validOps[0]?.id || 'equals';
                }
                const newMode = getConditionValueInputMode(newSrc, rule.operator);
                if (newMode === 'choice_single') {
                    rule.value = newSrc?.options?.[0] || '';
                } else if (newMode === 'choice_multi') {
                    rule.value = newSrc?.options?.[0] ? [newSrc.options[0]] : [];
                } else {
                    rule.value = '';
                }
                render();
                return;
            }

            if (rProp === 'operator') {
                rule.operator = el.value;
                const src = allFields.find((f) => f.id === rule.fieldId);
                const newMode = getConditionValueInputMode(src, rule.operator);
                if (newMode === 'choice_multi') {
                    if (!Array.isArray(rule.value)) {
                        rule.value = rule.value ? [String(rule.value)] : (src?.options?.[0] ? [src.options[0]] : []);
                    }
                } else if (newMode === 'choice_single') {
                    if (Array.isArray(rule.value)) {
                        rule.value = rule.value[0] || src?.options?.[0] || '';
                    } else if (!src?.options?.includes(rule.value)) {
                        rule.value = src?.options?.[0] || '';
                    }
                } else if (newMode === 'none') {
                    rule.value = '';
                }
                render();
                return;
            }

            rule[rProp] = el.value;
        });
    });

    root.querySelectorAll('[data-cond-multi-choice]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const fld = findField(chk.getAttribute('data-cond-multi-choice'));
            const rIdx = Number(chk.getAttribute('data-ridx'));
            const rule = fld?.conditional_logic?.rules?.[rIdx];
            if (!rule) return;
            const current = Array.isArray(rule.value)
                ? [...rule.value]
                : String(rule.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
            const val = chk.value;
            if (chk.checked) {
                if (!current.includes(val)) current.push(val);
            } else {
                const idx = current.indexOf(val);
                if (idx !== -1) current.splice(idx, 1);
            }
            rule.value = current;
            render();
        });
    });

    root.querySelectorAll('[data-del-cond-rule]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const fld = findField(btn.getAttribute('data-del-cond-rule'));
            const rIdx = Number(btn.getAttribute('data-ridx'));
            if (fld?.conditional_logic?.rules) {
                fld.conditional_logic.rules.splice(rIdx, 1);
                render();
            }
        });
    });
}

async function saveStudioForm(forceStatus = null) {
    if (state.savingForm) return;
    const draft = { ...state.draft };
    if (forceStatus) draft.status = forceStatus;

    const validation = validateFormDraft(draft);
    if (!validation.valid) {
        notify(validation.errors[0], 'error');
        return;
    }

    state.savingForm = true;
    render();

    try {
        const { data: userRes } = await supabase.auth.getUser();
        const payload = {
            title: draft.title.trim(),
            slug: validation.slug,
            description: (draft.description || '').trim(),
            status: draft.status || 'draft',
            access_mode: draft.access_mode || 'public',
            allowed_roles: draft.access_mode === 'roles' ? (draft.allowed_roles || []) : [],
            require_profile_autofill: Boolean(draft.require_profile_autofill),
            single_submission: Boolean(draft.single_submission),
            allow_edit_after_submit: Boolean(draft.allow_edit_after_submit),
            max_responses: draft.max_responses ? Number(draft.max_responses) : null,
            starts_at: draft.starts_at || null,
            ends_at: draft.ends_at || null,
            notify_on_submit: Boolean(draft.notify_on_submit),
            confirmation_message: (draft.confirmation_message || 'Thank you! Your response has been recorded.').trim(),
            schema_json: validation.schema,
            schema_version: (draft.schema_version || 1) + (draft.id ? 1 : 0),
            updated_at: new Date().toISOString()
        };

        let result;
        if (draft.id) {
            result = await supabase.from('forms').update(payload).eq('id', draft.id).select().single();
        } else {
            payload.created_by = userRes?.user?.id || null;
            result = await supabase.from('forms').insert([payload]).select().single();
        }

        if (result.error) throw result.error;
        state.draft = {
            ...result.data,
            schema_json: normalizeFormSchema(result.data.schema_json)
        };
        notify(draft.status === 'published' ? 'Form saved and published!' : 'Form draft saved', 'success');
        await fetchFormsDirectory();
        state.view = 'directory';
        render();
    } catch (err) {
        console.error('Save Form Error:', err);
        notify(`Could not save form: ${err.message || err}`, 'error');
    } finally {
        state.savingForm = false;
        render();
    }
}

// ============================================================================
// VIEW 3: PER-FORM RESPONSES HUB (GRID + ANALYTICS + EXPORT + INSPECTOR)
// ============================================================================
function renderResponsesHub(root) {
    const form = state.selectedForm;
    if (!form) return;

    const fields = getAllFieldsFromSchema(form.schema_json);
    const filtered = filterSubmissions(state.submissions, {
        search: state.respFilters.search,
        reviewStatus: state.respFilters.reviewStatus,
        role: state.respFilters.role,
        dateFrom: state.respFilters.dateFrom,
        dateTo: state.respFilters.dateTo,
        fieldFilter: state.respFilters.fieldId
            ? { fieldId: state.respFilters.fieldId, value: state.respFilters.fieldValue }
            : null
    });

    const analytics = computeQuestionAnalytics(form, filtered);
    const shareUrl = getFormShareUrl(form.slug);

    root.innerHTML = `
        <div class="space-y-3 sm:space-y-5">
            <!-- Compact Breadcrumb & Export Top Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 sm:p-5 space-y-2.5 lg:space-y-0 lg:flex lg:items-center lg:justify-between gap-3">
                <div class="flex items-center gap-2.5 min-w-0">
                    <button type="button" id="btn-resp-back" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] hover:border-[#EFECE6]/40 flex items-center justify-center shrink-0" aria-label="Back to forms list">
                        <i class="fas fa-arrow-left text-xs"></i>
                    </button>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[#8E8E8E]">
                            <span>Forms</span>
                            <span aria-hidden="true">/</span>
                            <span class="truncate max-w-[160px] sm:max-w-[240px]">${escapeHtml(form.title)}</span>
                            <span aria-hidden="true">/</span>
                            <span>Responses</span>
                        </div>
                        <h2 class="text-sm sm:text-xl font-extrabold text-[#EFECE6] font-display truncate">${escapeHtml(form.title)} — Responses</h2>
                    </div>
                </div>

                <div class="grid grid-cols-4 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                    <button type="button" id="btn-resp-copy-link" class="px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center">
                        <i class="fas fa-link mr-1"></i>Link
                    </button>
                    <button type="button" id="btn-export-xlsx" class="px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center">
                        <i class="fas fa-file-excel mr-1 text-[#16A34A]"></i>Excel
                    </button>
                    <button type="button" id="btn-export-csv" class="px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[11px] sm:text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap text-center">
                        <i class="fas fa-file-csv mr-1"></i>CSV
                    </button>
                    <button type="button" id="btn-print-summary" class="px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-[11px] sm:text-xs font-extrabold hover:bg-white whitespace-nowrap text-center">
                        <i class="fas fa-print mr-1"></i>PDF
                    </button>
                </div>
            </div>

            <!-- Compact 4-Column KPI Strip -->
            <div class="grid grid-cols-4 gap-2 sm:gap-4">
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Total</span>
                        <span class="hidden sm:inline">Filtered / Total</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#EFECE6] font-mono tabular-nums mt-0.5">${filtered.length}<span class="text-xs sm:text-sm text-[#8E8E8E]">/${state.submissions.length}</span></p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">
                        <span class="sm:hidden">Pending</span>
                        <span class="hidden sm:inline">Pending Review</span>
                    </p>
                    <p class="text-base sm:text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-0.5">${analytics.statusCounts.pending}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">Accepted</p>
                    <p class="text-base sm:text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-0.5">${analytics.statusCounts.accepted}</p>
                </div>
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl sm:rounded-2xl p-2.5 sm:p-4">
                    <p class="text-[10px] sm:text-xs text-[#8E8E8E] truncate">Rejected</p>
                    <p class="text-base sm:text-2xl font-bold text-[#DC2626] font-mono tabular-nums mt-0.5">${analytics.statusCounts.rejected}</p>
                </div>
            </div>

            <!-- View Switcher + Multi-Criteria Filter Bar -->
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3 sm:p-4 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <div class="grid grid-cols-2 w-full sm:w-auto sm:inline-flex items-center gap-1 p-1 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl">
                        <button type="button" data-resp-tab="grid" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors text-center ${state.responsesTab === 'grid' ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                            <i class="fas fa-table mr-1.5"></i>Responses
                        </button>
                        <button type="button" data-resp-tab="analytics" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors text-center ${state.responsesTab === 'analytics' ? 'bg-[#EFECE6] text-[#0D0D0D]' : 'text-[#8E8E8E] hover:text-[#EFECE6]'}">
                            <i class="fas fa-chart-pie mr-1.5"></i>Analytics
                        </button>
                    </div>

                    ${state.selectedSubmissionIds.size > 0 ? `
                        <div class="flex flex-wrap items-center gap-1.5 text-xs">
                            <span class="font-mono text-[#EFECE6] font-bold">${state.selectedSubmissionIds.size} selected</span>
                            <button type="button" data-bulk-status="accepted" class="px-2 py-1 rounded-lg bg-[#16A34A]/15 border border-[#16A34A]/40 text-[#16A34A] font-bold">Accept</button>
                            <button type="button" data-bulk-status="rejected" class="px-2 py-1 rounded-lg bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#DC2626] font-bold">Reject</button>
                            <button type="button" data-bulk-status="pending" class="px-2 py-1 rounded-lg bg-[#D97706]/15 border border-[#D97706]/40 text-[#D97706] font-bold">Pending</button>
                            <button type="button" id="btn-bulk-delete-subs" class="px-2 py-1 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[#DC2626] font-bold">Delete</button>
                        </div>
                    ` : ''}
                </div>

                <!-- Filters Row -->
                <div class="grid grid-cols-2 lg:grid-cols-6 gap-2">
                    <div class="relative col-span-2">
                        <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-[#5A5A5A] text-xs"></i>
                        <input id="resp-filter-search" type="text" value="${escapeHtml(state.respFilters.search)}" placeholder="Search answers, names, emails..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl pl-8 pr-3 py-1.5 sm:py-2 text-xs text-[#EFECE6] outline-none focus:border-[#EFECE6]">
                    </div>
                    <select id="resp-filter-status" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="all" ${state.respFilters.reviewStatus === 'all' ? 'selected' : ''}>Status: All</option>
                        <option value="pending" ${state.respFilters.reviewStatus === 'pending' ? 'selected' : ''}>Pending</option>
                        <option value="accepted" ${state.respFilters.reviewStatus === 'accepted' ? 'selected' : ''}>Accepted</option>
                        <option value="rejected" ${state.respFilters.reviewStatus === 'rejected' ? 'selected' : ''}>Rejected</option>
                    </select>
                    <select id="resp-filter-role" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="all" ${state.respFilters.role === 'all' ? 'selected' : ''}>Role: All</option>
                        <option value="student" ${state.respFilters.role === 'student' ? 'selected' : ''}>Student</option>
                        <option value="leader" ${state.respFilters.role === 'leader' ? 'selected' : ''}>Leader</option>
                        <option value="admin" ${state.respFilters.role === 'admin' ? 'selected' : ''}>Admin</option>
                        <option value="guest" ${state.respFilters.role === 'guest' ? 'selected' : ''}>Guest</option>
                    </select>
                    <input id="resp-filter-from" type="date" value="${escapeHtml(state.respFilters.dateFrom)}" title="Submitted From" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-mono text-[#EFECE6]">
                    <input id="resp-filter-to" type="date" value="${escapeHtml(state.respFilters.dateTo)}" title="Submitted To" class="bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs font-mono text-[#EFECE6]">
                </div>

                <!-- Dynamic Question Filter -->
                <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <select id="resp-filter-field-id" class="sm:col-span-5 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] cursor-pointer">
                        <option value="">Filter by Specific Question...</option>
                        ${fields.map((f) => `<option value="${escapeHtml(f.id)}" ${state.respFilters.fieldId === f.id ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                    </select>
                    <div class="grid grid-cols-3 sm:col-span-7 gap-2">
                        <input id="resp-filter-field-val" type="text" value="${escapeHtml(state.respFilters.fieldValue)}" placeholder="Match answer..." ${state.respFilters.fieldId ? '' : 'disabled'} class="col-span-2 bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs text-[#EFECE6] disabled:opacity-40">
                        <button type="button" id="btn-resp-reset-filters" class="px-2.5 py-1.5 sm:py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#8E8E8E] hover:text-[#EFECE6] whitespace-nowrap">Reset</button>
                    </div>
                </div>
            </div>

            ${state.loadingSubmissions ? renderFormsSkeleton() : state.responsesTab === 'analytics'
                ? renderResponsesAnalytics(analytics)
                : renderResponsesTable(fields, filtered)}
        </div>

        ${state.inspectingSubmission ? renderSubmissionInspectorModal(form, fields, state.inspectingSubmission) : ''}
    `;

    bindResponsesEvents(root, form, fields, filtered, analytics, shareUrl);
}

function renderResponsesTable(fields, filtered) {
    if (filtered.length === 0) {
        return `
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-12 text-center space-y-2">
                <i class="fas fa-inbox text-2xl text-[#5A5A5A]"></i>
                <h3 class="text-sm font-bold text-[#EFECE6]">No Responses Found</h3>
                <p class="text-xs text-[#8E8E8E]">Responses will appear here as soon as users submit this form or adjust your active filters.</p>
            </div>
        `;
    }

    const previewFields = fields.slice(0, 5);
    const mobilePreviewFields = fields.slice(0, 3);
    const allChecked = filtered.length > 0 && filtered.every((s) => state.selectedSubmissionIds.has(s.id));

    return `
        <!-- Mobile Response Cards -->
        <div class="md:hidden space-y-2.5">
            ${filtered.map((sub) => {
                const st = sub.review_status || 'pending';
                const statusCls = st === 'accepted'
                    ? 'text-[#16A34A]'
                    : st === 'rejected'
                        ? 'text-[#DC2626]'
                        : 'text-[#D97706]';
                const statusIcon = st === 'accepted' ? 'fa-check-circle' : st === 'rejected' ? 'fa-times-circle' : 'fa-clock';
                return `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-3.5 space-y-2.5">
                        <div class="flex items-start justify-between gap-2">
                            <label class="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                                <input type="checkbox" data-select-sub="${sub.id}" ${state.selectedSubmissionIds.has(sub.id) ? 'checked' : ''} class="w-4 h-4 mt-0.5 accent-[#EFECE6] shrink-0" aria-label="Select response ${sub.id}">
                                <div class="min-w-0 flex-1">
                                    <p class="font-bold text-[#EFECE6] text-xs truncate">${escapeHtml(sub.respondent_name || 'Guest Respondent')}</p>
                                    <p class="text-[11px] text-[#8E8E8E] font-mono truncate">${escapeHtml(sub.respondent_email || sub.respondent_role || 'guest')}</p>
                                </div>
                            </label>
                            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0D0D0D] border border-[#2E2E2E] text-[10px] font-bold capitalize shrink-0 ${statusCls}">
                                <i class="fas ${statusIcon} text-[9px]"></i>${st}
                            </span>
                        </div>

                        ${mobilePreviewFields.length > 0 ? `
                            <div class="space-y-1.5 pt-2 border-t border-[#2E2E2E]">
                                ${mobilePreviewFields.map((f) => {
                                    const raw = sub.answers_json?.[f.id];
                                    return `
                                        <div class="flex items-baseline justify-between gap-2 text-[11px]">
                                            <span class="text-[#8E8E8E] truncate max-w-[45%]">${escapeHtml(f.label)}</span>
                                            <span class="text-[#EFECE6] font-medium truncate max-w-[55%] text-right">${escapeHtml(formatAnswerDisplay(f, raw))}</span>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        ` : ''}

                        <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#2E2E2E]">
                            <span class="text-[10px] font-mono tabular-nums text-[#8E8E8E]">
                                ${new Date(sub.submitted_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                            <button type="button" data-inspect-sub="${sub.id}" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                Inspect &amp; Review
                            </button>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>

        <!-- Desktop Responses Table -->
        <div class="hidden md:block bg-[#161616] border border-[#2E2E2E] rounded-2xl overflow-hidden">
            <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse">
                    <thead class="bg-[#0D0D0D] border-b border-[#2E2E2E] text-[11px] font-bold text-[#8E8E8E]">
                        <tr>
                            <th class="py-3 px-3 w-10 text-center">
                                <input id="resp-select-all" type="checkbox" ${allChecked ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]" aria-label="Select all responses">
                            </th>
                            <th class="py-3 px-3">Respondent</th>
                            <th class="py-3 px-3">Submitted</th>
                            ${previewFields.map((f) => `<th class="py-3 px-3 max-w-[180px] truncate">${escapeHtml(f.label)}</th>`).join('')}
                            <th class="py-3 px-3">Status</th>
                            <th class="py-3 px-3 text-right">Action</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-[#2E2E2E] text-xs">
                        ${filtered.map((sub) => {
                            const st = sub.review_status || 'pending';
                            const statusCls = st === 'accepted'
                                ? 'text-[#16A34A]'
                                : st === 'rejected'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#D97706]';
                            const statusIcon = st === 'accepted' ? 'fa-check-circle' : st === 'rejected' ? 'fa-times-circle' : 'fa-clock';
                            return `
                                <tr class="hover:bg-[#222222]/50 transition-colors">
                                    <td class="py-3 px-3 text-center">
                                        <input type="checkbox" data-select-sub="${sub.id}" ${state.selectedSubmissionIds.has(sub.id) ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6]" aria-label="Select response ${sub.id}">
                                    </td>
                                    <td class="py-3 px-3">
                                        <p class="font-bold text-[#EFECE6] truncate max-w-[170px]">${escapeHtml(sub.respondent_name || 'Guest Respondent')}</p>
                                        <p class="text-[11px] text-[#8E8E8E] font-mono truncate max-w-[170px]">${escapeHtml(sub.respondent_email || sub.respondent_role || 'guest')}</p>
                                    </td>
                                    <td class="py-3 px-3 font-mono tabular-nums text-[#8E8E8E] whitespace-nowrap">
                                        ${new Date(sub.submitted_at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}
                                    </td>
                                    ${previewFields.map((f) => {
                                        const raw = sub.answers_json?.[f.id];
                                        if (f.type === 'file' && raw && raw.url) {
                                            return `<td class="py-3 px-3"><a href="${escapeHtml(raw.url)}" target="_blank" rel="noopener noreferrer" class="text-[#EFECE6] underline hover:text-white truncate block max-w-[150px]"><i class="fas fa-paperclip mr-1"></i>${escapeHtml(raw.name || 'File')}</a></td>`;
                                        }
                                        return `<td class="py-3 px-3 text-[#EFECE6] max-w-[180px] truncate">${escapeHtml(formatAnswerDisplay(f, raw))}</td>`;
                                    }).join('')}
                                    <td class="py-3 px-3 whitespace-nowrap">
                                        <span class="inline-flex items-center gap-1.5 font-semibold capitalize ${statusCls}">
                                            <i class="fas ${statusIcon} text-[11px]"></i>${st}
                                        </span>
                                    </td>
                                    <td class="py-3 px-3 text-right">
                                        <button type="button" data-inspect-sub="${sub.id}" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap">
                                            Inspect
                                        </button>
                                    </td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderResponsesAnalytics(analytics) {
    if (analytics.totalResponses === 0) {
        return `
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-12 text-center text-xs text-[#8E8E8E]">
                No responses available to chart yet.
            </div>
        `;
    }

    return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
            ${analytics.questions.map((q) => {
                const isChartable = ['radio', 'checkbox', 'select', 'linear_scale', 'rating'].includes(q.type);
                return `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-5 space-y-4">
                        <div class="flex items-start justify-between gap-3">
                            <div>
                                <h4 class="text-sm font-bold text-[#EFECE6]">${escapeHtml(q.label)}</h4>
                                <p class="text-[11px] text-[#8E8E8E] font-mono tabular-nums mt-0.5">${q.answeredCount} responses${q.average !== null ? ` · Avg: ${q.average}` : ''}</p>
                            </div>
                        </div>

                        ${isChartable && Object.keys(q.counts).length > 0 ? `
                            <div class="h-52 relative">
                                <canvas id="resp-chart-${escapeHtml(q.fieldId)}"></canvas>
                            </div>
                        ` : `
                            <div class="space-y-2 max-h-52 overflow-y-auto custom-scroll">
                                ${q.samples.length === 0 ? `<p class="text-xs text-[#5A5A5A]">No text entries recorded.</p>` : q.samples.map((s) => `
                                    <div class="p-2.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] text-xs text-[#EFECE6]">${escapeHtml(s)}</div>
                                `).join('')}
                            </div>
                        `}
                    </div>
                `;
            }).join('')}
        </div>
    `;
}

function renderSubmissionInspectorModal(form, fields, sub) {
    return `
        <div id="submission-inspector-overlay" class="fixed inset-0 z-[800] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
                <div class="p-5 border-b border-[#2E2E2E] flex items-center justify-between gap-3">
                    <div class="min-w-0">
                        <p class="text-[11px] font-mono text-[#8E8E8E]">Submission ID: ${escapeHtml(sub.id)}</p>
                        <h3 class="text-lg font-bold text-[#EFECE6] truncate">${escapeHtml(sub.respondent_name || 'Guest Respondent')}</h3>
                        <p class="text-xs text-[#8E8E8E]">${escapeHtml(sub.respondent_email || 'No email')} · ${escapeHtml(sub.respondent_role || 'guest')} · ${new Date(sub.submitted_at).toLocaleString('en-GB')}</p>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" id="btn-print-single-sub" class="px-3 py-1.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                            <i class="fas fa-print mr-1"></i>Print / PDF
                        </button>
                        <button type="button" id="btn-close-inspector" class="w-8 h-8 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#8E8E8E] hover:text-[#EFECE6] flex items-center justify-center" aria-label="Close inspector">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>

                <div class="flex-1 overflow-y-auto p-5 space-y-4 custom-scroll">
                    <div class="space-y-3">
                        ${fields.map((f) => {
                            const val = sub.answers_json?.[f.id];
                            return `
                                <div class="p-3.5 rounded-xl bg-[#0D0D0D] border border-[#2E2E2E] space-y-1">
                                    <p class="text-[11px] font-bold text-[#8E8E8E]">${escapeHtml(f.label)}</p>
                                    ${f.type === 'file' && val && val.url ? `
                                        <a href="${escapeHtml(val.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 text-xs font-bold text-[#EFECE6] underline hover:text-white">
                                            <i class="fas fa-download"></i>${escapeHtml(val.name || 'Download Attachment')}
                                        </a>
                                    ` : `<p class="text-sm text-[#EFECE6] whitespace-pre-wrap">${escapeHtml(formatAnswerDisplay(f, val))}</p>`}
                                </div>
                            `;
                        }).join('')}
                    </div>

                    <div class="pt-4 border-t border-[#2E2E2E] space-y-3">
                        <h4 class="text-xs font-bold text-[#EFECE6]">Admin Review Decision</h4>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label for="insp-review-status" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Status</label>
                                <select id="insp-review-status" class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3 py-2 text-xs text-[#EFECE6]">
                                    <option value="pending" ${(sub.review_status || 'pending') === 'pending' ? 'selected' : ''}>Pending</option>
                                    <option value="accepted" ${sub.review_status === 'accepted' ? 'selected' : ''}>Accepted</option>
                                    <option value="rejected" ${sub.review_status === 'rejected' ? 'selected' : ''}>Rejected</option>
                                </select>
                            </div>
                            ${sub.respondent_user_id ? `
                                <label class="flex items-center gap-2 self-end pb-2 text-xs text-[#EFECE6] cursor-pointer">
                                    <input id="insp-notify-user" type="checkbox" checked class="w-4 h-4 accent-[#EFECE6]">
                                    Notify user of decision
                                </label>
                            ` : ''}
                        </div>
                        <div>
                            <label for="insp-review-notes" class="block text-[11px] font-bold text-[#8E8E8E] mb-1">Reviewer Notes</label>
                            <textarea id="insp-review-notes" rows="2" placeholder="Optional feedback or internal review notes..." class="w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-3.5 py-2 text-xs text-[#EFECE6] resize-none">${escapeHtml(sub.review_notes || '')}</textarea>
                        </div>
                    </div>
                </div>

                <div class="p-4 border-t border-[#2E2E2E] flex items-center justify-end gap-3">
                    <button type="button" id="btn-cancel-inspector" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6]">Close</button>
                    <button type="button" id="btn-save-review" class="px-5 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white">Save Decision</button>
                </div>
            </div>
        </div>
    `;
}

function bindResponsesEvents(root, form, fields, filtered, analytics, shareUrl) {
    root.querySelector('#btn-resp-back')?.addEventListener('click', () => {
        state.view = 'directory';
        fetchFormsDirectory();
    });

    root.querySelector('#btn-resp-copy-link')?.addEventListener('click', () => copyText(shareUrl));

    root.querySelectorAll('[data-resp-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.responsesTab = btn.getAttribute('data-resp-tab');
            render();
        });
    });

    // Filters
    root.querySelector('#resp-filter-search')?.addEventListener('input', (e) => {
        state.respFilters.search = e.target.value;
        render();
        const inp = getRoot()?.querySelector('#resp-filter-search');
        if (inp) {
            inp.focus();
            inp.setSelectionRange(state.respFilters.search.length, state.respFilters.search.length);
        }
    });
    root.querySelector('#resp-filter-status')?.addEventListener('change', (e) => {
        state.respFilters.reviewStatus = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-role')?.addEventListener('change', (e) => {
        state.respFilters.role = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-from')?.addEventListener('change', (e) => {
        state.respFilters.dateFrom = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-to')?.addEventListener('change', (e) => {
        state.respFilters.dateTo = e.target.value;
        render();
    });
    root.querySelector('#resp-filter-field-id')?.addEventListener('change', (e) => {
        state.respFilters.fieldId = e.target.value;
        if (!e.target.value) state.respFilters.fieldValue = '';
        render();
    });
    root.querySelector('#resp-filter-field-val')?.addEventListener('input', (e) => {
        state.respFilters.fieldValue = e.target.value;
        render();
        const inp = getRoot()?.querySelector('#resp-filter-field-val');
        if (inp) {
            inp.focus();
            inp.setSelectionRange(state.respFilters.fieldValue.length, state.respFilters.fieldValue.length);
        }
    });
    root.querySelector('#btn-resp-reset-filters')?.addEventListener('click', () => {
        state.respFilters = { search: '', reviewStatus: 'all', role: 'all', dateFrom: '', dateTo: '', fieldId: '', fieldValue: '' };
        render();
    });

    // Bulk selection & actions
    root.querySelector('#resp-select-all')?.addEventListener('change', (e) => {
        if (e.target.checked) filtered.forEach((s) => state.selectedSubmissionIds.add(s.id));
        else filtered.forEach((s) => state.selectedSubmissionIds.delete(s.id));
        render();
    });
    root.querySelectorAll('[data-select-sub]').forEach((chk) => {
        chk.addEventListener('change', () => {
            const id = chk.getAttribute('data-select-sub');
            if (chk.checked) state.selectedSubmissionIds.add(id);
            else state.selectedSubmissionIds.delete(id);
            render();
        });
    });

    root.querySelectorAll('[data-bulk-status]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const status = btn.getAttribute('data-bulk-status');
            const ids = Array.from(state.selectedSubmissionIds);
            if (!ids.length) return;
            const { data: userRes } = await supabase.auth.getUser();
            const { error } = await supabase
                .from('form_submissions')
                .update({
                    review_status: status,
                    reviewed_by: userRes?.user?.id || null,
                    reviewed_at: new Date().toISOString()
                })
                .in('id', ids);
            if (error) {
                notify(`Bulk update failed: ${error.message}`, 'error');
                return;
            }
            notify(`Updated ${ids.length} responses to ${status}`, 'success');
            await fetchFormSubmissions(form.id);
        });
    });

    root.querySelector('#btn-bulk-delete-subs')?.addEventListener('click', async () => {
        const ids = Array.from(state.selectedSubmissionIds);
        if (!ids.length) return;
        const ok = await confirmDialog('Delete Responses', `Delete ${ids.length} selected response(s)? This cannot be undone.`);
        if (!ok) return;
        const { error } = await supabase.from('form_submissions').delete().in('id', ids);
        if (error) {
            notify(`Bulk delete failed: ${error.message}`, 'error');
            return;
        }
        notify(`Deleted ${ids.length} responses`, 'success');
        await fetchFormSubmissions(form.id);
    });

    // Exports
    root.querySelector('#btn-export-csv')?.addEventListener('click', () => {
        const { csvWithBom } = buildExportDataset(form, filtered);
        const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${sanitizeSlug(form.slug)}-responses.csv`;
        a.click();
        URL.revokeObjectURL(url);
        notify(`Exported ${filtered.length} rows to CSV`, 'success');
    });

    root.querySelector('#btn-export-xlsx')?.addEventListener('click', () => {
        const { headers, rows } = buildExportDataset(form, filtered);
        if (typeof window.XLSX !== 'undefined') {
            const ws = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
            const wb = window.XLSX.utils.book_new();
            window.XLSX.utils.book_append_sheet(wb, ws, 'Responses');
            window.XLSX.writeFile(wb, `${sanitizeSlug(form.slug)}-responses.xlsx`);
            notify(`Exported ${filtered.length} rows to Excel (.xlsx)`, 'success');
        } else {
            root.querySelector('#btn-export-csv')?.click();
        }
    });

    root.querySelector('#btn-print-summary')?.addEventListener('click', () => {
        triggerPrintReport(form, fields, filtered, null);
    });

    // Inspector modal
    root.querySelectorAll('[data-inspect-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sub = state.submissions.find((s) => s.id === btn.getAttribute('data-inspect-sub'));
            if (sub) {
                state.inspectingSubmission = sub;
                render();
            }
        });
    });

    const closeInsp = () => {
        state.inspectingSubmission = null;
        render();
    };
    root.querySelector('#btn-close-inspector')?.addEventListener('click', closeInsp);
    root.querySelector('#btn-cancel-inspector')?.addEventListener('click', closeInsp);
    root.querySelector('#btn-print-single-sub')?.addEventListener('click', () => {
        if (state.inspectingSubmission) {
            triggerPrintReport(form, fields, [], state.inspectingSubmission);
        }
    });

    root.querySelector('#btn-save-review')?.addEventListener('click', async () => {
        const sub = state.inspectingSubmission;
        if (!sub) return;
        const newStatus = root.querySelector('#insp-review-status')?.value || 'pending';
        const notes = root.querySelector('#insp-review-notes')?.value || '';
        const shouldNotify = root.querySelector('#insp-notify-user')?.checked;

        const { data: userRes } = await supabase.auth.getUser();
        const { error } = await supabase
            .from('form_submissions')
            .update({
                review_status: newStatus,
                review_notes: notes,
                reviewed_by: userRes?.user?.id || null,
                reviewed_at: new Date().toISOString()
            })
            .eq('id', sub.id);

        if (error) {
            notify(`Failed to save decision: ${error.message}`, 'error');
            return;
        }

        if (shouldNotify && sub.respondent_user_id && (newStatus === 'accepted' || newStatus === 'rejected')) {
            await supabase.from('system_notifications').insert([{
                title: `Form Submission ${newStatus === 'accepted' ? 'Accepted' : 'Reviewed'}: ${form.title}`,
                content: notes
                    ? `Your submission for "${form.title}" has been marked as ${newStatus.toUpperCase()}. Reviewer note: ${notes}`
                    : `Your submission for "${form.title}" has been marked as ${newStatus.toUpperCase()}.`,
                type: newStatus === 'accepted' ? 'achievement' : 'warning',
                target_leader_id: sub.respondent_user_id
            }]);
        }

        notify('Review decision saved', 'success');
        state.inspectingSubmission = null;
        await fetchFormSubmissions(form.id);
    });

    // Mount Chart.js visualizations in Analytics tab
    if (state.responsesTab === 'analytics' && typeof window.Chart !== 'undefined') {
        analytics.questions.forEach((q) => {
            const canvas = root.querySelector(`#resp-chart-${CSS.escape(q.fieldId)}`);
            if (!canvas) return;
            const labels = Object.keys(q.counts);
            const values = Object.values(q.counts);
            const isChoice = q.type === 'radio' || q.type === 'select';
            const inst = new window.Chart(canvas.getContext('2d'), {
                type: isChoice ? 'doughnut' : 'bar',
                data: {
                    labels,
                    datasets: [{
                        label: 'Responses',
                        data: values,
                        backgroundColor: isChoice
                            ? ['#EFECE6', '#8E8E8E', '#5A5A5A', '#D4CFC6', '#444444', '#C8C5BE']
                            : '#EFECE6',
                        borderColor: '#161616',
                        borderWidth: 1,
                        borderRadius: isChoice ? 0 : 6,
                        maxBarThickness: isChoice ? undefined : 42
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: isChoice,
                            position: 'right',
                            labels: { color: '#EFECE6', font: { size: 11 } }
                        }
                    },
                    scales: isChoice ? {} : {
                        x: { ticks: { color: '#8E8E8E' }, grid: { color: '#222222' } },
                        y: { beginAtZero: true, ticks: { color: '#8E8E8E', precision: 0 }, grid: { color: '#222222' } }
                    }
                }
            });
            state.chartInstances.push(inst);
        });
    }
}

function triggerPrintReport(form, fields, submissionsList, singleSubmission) {
    let sheet = document.getElementById('zdc-forms-print-sheet');
    if (!sheet) {
        sheet = document.createElement('div');
        sheet.id = 'zdc-forms-print-sheet';
        document.body.appendChild(sheet);
    }

    if (singleSubmission) {
        sheet.innerHTML = `
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; color: #111; padding: 24px;">
                <h1 style="font-size: 20px; font-weight: 800; margin-bottom: 4px;">${escapeHtml(form.title)}</h1>
                <p style="font-size: 12px; color: #555; margin-bottom: 16px;">
                    Respondent: ${escapeHtml(singleSubmission.respondent_name || 'Guest')} (${escapeHtml(singleSubmission.respondent_email || 'N/A')}) ·
                    Submitted: ${new Date(singleSubmission.submitted_at).toLocaleString('en-GB')} ·
                    Status: ${(singleSubmission.review_status || 'pending').toUpperCase()}
                </p>
                <hr style="border: 0; border-top: 1px solid #ddd; margin-bottom: 16px;" />
                ${fields.map((f) => `
                    <div style="margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid #eee;">
                        <div style="font-size: 11px; font-weight: 700; color: #555; margin-bottom: 4px;">${escapeHtml(f.label)}</div>
                        <div style="font-size: 13px; color: #111; white-space: pre-wrap;">${escapeHtml(formatAnswerDisplay(f, singleSubmission.answers_json?.[f.id]))}</div>
                    </div>
                `).join('')}
                ${singleSubmission.review_notes ? `
                    <div style="margin-top: 16px; padding: 12px; background: #f5f5f5; border-radius: 8px;">
                        <div style="font-size: 11px; font-weight: 700; color: #555;">Reviewer Notes</div>
                        <div style="font-size: 13px; color: #111; margin-top: 4px;">${escapeHtml(singleSubmission.review_notes)}</div>
                    </div>
                ` : ''}
            </div>
        `;
    } else {
        sheet.innerHTML = `
            <div style="font-family: 'Plus Jakarta Sans', sans-serif; color: #111; padding: 20px;">
                <h1 style="font-size: 18px; font-weight: 800; margin-bottom: 4px;">${escapeHtml(form.title)} — Responses Summary</h1>
                <p style="font-size: 12px; color: #555; margin-bottom: 14px;">Total Exported Responses: ${submissionsList.length} · Generated ${new Date().toLocaleString('en-GB')}</p>
                <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                    <thead>
                        <tr style="background: #f3f3f3;">
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Respondent</th>
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Submitted</th>
                            <th style="border: 1px solid #ccc; padding: 6px; text-align: left;">Status</th>
                            ${fields.slice(0, 5).map((f) => `<th style="border: 1px solid #ccc; padding: 6px; text-align: left;">${escapeHtml(f.label)}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${submissionsList.map((s) => `
                            <tr>
                                <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(s.respondent_name || 'Guest')}</td>
                                <td style="border: 1px solid #ccc; padding: 6px;">${new Date(s.submitted_at).toLocaleDateString('en-GB')}</td>
                                <td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(s.review_status || 'pending')}</td>
                                ${fields.slice(0, 5).map((f) => `<td style="border: 1px solid #ccc; padding: 6px;">${escapeHtml(formatAnswerDisplay(f, s.answers_json?.[f.id]))}</td>`).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    document.body.classList.add('zdc-printing-forms');
    window.print();
    setTimeout(() => {
        document.body.classList.remove('zdc-printing-forms');
    }, 300);
}

window.initFormsMgmt = () => {
    fetchFormsDirectory();
};
