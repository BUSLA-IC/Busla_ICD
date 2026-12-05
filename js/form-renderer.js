// js/form-renderer.js
// Shared interactive Multi-Section Conditional Form Renderer for both
// Admin Live Preview and Public/Role-Restricted form.html?slug=...

import {
    ZDC_DEFAULT_ICON_PATH,
    escapeHtml,
    normalizeFormSchema,
    getAllFieldsFromSchema,
    isFieldVisible,
    resolveNextSectionIndex,
    validateSectionAnswers,
    sanitizeSubmissionUrl
} from './forms-core.js?v=2.10.0';

export function renderFormHeaderBrandMarkup(header = {}) {
    const coverUrl = String(header?.cover_image_url || '').trim();
    const iconMode = header?.icon_mode || 'none';
    const iconValue = String(header?.icon_value || 'fa-clipboard-list').trim();

    let iconHtml = '';
    if (iconMode === 'zdc') {
        iconHtml = `
            <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#0D0D0D] border border-[#2E2E2E] overflow-hidden flex items-center justify-center shrink-0 shadow-lg" data-form-header-icon="zdc">
                <img src="${ZDC_DEFAULT_ICON_PATH}" alt="ZDC Official Emblem" class="w-full h-full object-contain rounded-2xl block" referrerpolicy="no-referrer">
            </div>
        `;
    } else if (iconMode === 'fontawesome') {
        const faCls = iconValue.startsWith('fa-') ? iconValue : 'fa-clipboard-list';
        iconHtml = `
            <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#222222] border border-[#2E2E2E] flex items-center justify-center text-[#EFECE6] text-2xl shrink-0 shadow-lg" data-form-header-icon="fontawesome">
                <i class="fas ${escapeHtml(faCls)}"></i>
            </div>
        `;
    } else if (iconMode === 'custom' && iconValue) {
        iconHtml = `
            <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#0D0D0D] border border-[#2E2E2E] overflow-hidden flex items-center justify-center shrink-0 shadow-lg" data-form-header-icon="custom">
                <img src="${escapeHtml(iconValue)}" alt="Form Icon" class="w-full h-full object-cover rounded-2xl block" referrerpolicy="no-referrer">
            </div>
        `;
    }

    const coverHtml = coverUrl ? `
        <div class="w-full h-44 sm:h-52 rounded-xl overflow-hidden border border-[#2E2E2E] bg-[#0D0D0D]" data-form-header-cover>
            <img src="${escapeHtml(coverUrl)}" alt="Form Cover Banner" class="w-full h-full object-cover">
        </div>
    ` : '';

    return { coverHtml, iconHtml };
}

export function mountFormRenderer(container, {
    form,
    userProfile = null,
    initialAnswers = {},
    isPreview = false,
    isEditingExisting = false,
    existingSubmissionId = null,
    userSubmissionCount = 0,
    onEditExistingRequest = null,
    onSubmit = null
}) {
    if (!container || !form) return null;

    const schema = normalizeFormSchema(form.schema_json);
    const sections = schema.sections;
    const allFields = getAllFieldsFromSchema(schema);
    const allFieldsMap = new Map(allFields.map((f) => [f.id, f]));

    const state = {
        currentSectionIndex: 0,
        historyStack: [],
        answers: { ...initialAnswers },
        pendingFiles: {}, // fieldId -> File
        errors: {},
        submitError: null,
        submitting: false,
        submitted: false,
        isEditing: Boolean(isEditingExisting),
        editingSubmissionId: existingSubmissionId || null,
        submissionCount: Number(userSubmissionCount || 0)
    };

    // Optional profile autofill for authenticated users when creating a fresh response
    if (form.require_profile_autofill && userProfile && Object.keys(initialAnswers).length === 0 && !state.isEditing) {
        sections.forEach((sec) => {
            sec.fields.forEach((fld) => {
                if (state.answers[fld.id] !== undefined) return;
                const lbl = fld.label.toLowerCase();
                if (fld.type === 'email' && userProfile.email) {
                    state.answers[fld.id] = userProfile.email;
                } else if (fld.type === 'short_text') {
                    if ((lbl.includes('full name') || lbl === 'name') && userProfile.full_name) {
                        state.answers[fld.id] = userProfile.full_name;
                    } else if (lbl.includes('university') && userProfile.university) {
                        state.answers[fld.id] = userProfile.university;
                    } else if (lbl.includes('faculty') && userProfile.faculty) {
                        state.answers[fld.id] = userProfile.faculty;
                    } else if (lbl.includes('department') && userProfile.department) {
                        state.answers[fld.id] = userProfile.department;
                    } else if (lbl.includes('track') && userProfile.track) {
                        state.answers[fld.id] = userProfile.track;
                    }
                }
            });
        });
    }

    function render() {
        if (state.submitted) {
            const canEditNow = Boolean(form.allow_edit_after_submit && state.editingSubmissionId);
            const canSubmitMultiple = !form.single_submission;

            let policyNote = '';
            if (canEditNow && canSubmitMultiple) {
                policyNote = 'You can edit the response you just submitted or submit another new response at any time.';
            } else if (canEditNow) {
                policyNote = 'Editing is enabled for this form. You can review or modify your submitted response below.';
            } else if (canSubmitMultiple) {
                policyNote = `This form allows multiple submissions${state.submissionCount > 1 ? ` (you have submitted ${state.submissionCount} responses so far)` : ''}.`;
            } else {
                policyNote = 'This form is limited to 1 response per user and responses are locked after submission.';
            }

            container.innerHTML = `
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-8 sm:p-10 text-center space-y-5">
                    <div class="w-14 h-14 mx-auto rounded-2xl bg-[#16A34A]/15 border border-[#16A34A]/40 flex items-center justify-center text-[#16A34A] text-2xl">
                        <i class="fas fa-check"></i>
                    </div>
                    <div class="space-y-2 max-w-lg mx-auto">
                        <h2 class="text-2xl font-bold text-[#EFECE6] font-display">${state.isEditing ? 'Response Updated' : 'Response Submitted'}</h2>
                        <p class="text-sm text-[#8E8E8E] leading-relaxed">${escapeHtml(form.confirmation_message || 'Thank you! Your response has been recorded.')}</p>
                        <p class="text-xs text-[#8E8E8E] pt-1">${escapeHtml(policyNote)}</p>
                    </div>
                    <div class="pt-4 border-t border-[#2E2E2E] flex flex-wrap items-center justify-center gap-3">
                        ${isPreview ? `
                            <button type="button" data-action="reset-preview" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-bold hover:bg-white transition-colors">
                                Restart Preview
                            </button>
                        ` : `
                            ${canEditNow ? `
                                <button type="button" data-action="edit-just-submitted" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] text-xs font-bold hover:border-[#EFECE6]/40 transition-colors">
                                    <i class="fas fa-pen mr-1.5"></i>Edit Your Response
                                </button>
                            ` : ''}
                            ${canSubmitMultiple ? `
                                <button type="button" data-action="submit-another" class="px-4 py-2 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] text-xs font-bold hover:border-[#EFECE6]/40 transition-colors">
                                    <i class="fas fa-plus mr-1.5"></i>Submit Another Response
                                </button>
                            ` : ''}
                            <a href="index.html" class="px-4 py-2 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-bold hover:bg-white transition-colors">
                                Back to Platform
                            </a>
                        `}
                    </div>
                </div>
            `;
            bindSuccessActions();
            return;
        }

        const section = sections[state.currentSectionIndex];
        if (!section) {
            container.innerHTML = `<div class="p-8 text-center text-sm text-[#8E8E8E] bg-[#161616] border border-[#2E2E2E] rounded-2xl">This form currently has no sections configured.</div>`;
            return;
        }

        const totalSections = sections.length;
        const nextIdx = resolveNextSectionIndex(sections, state.currentSectionIndex, state.answers);
        const isFinalStep = nextIdx === -1;
        const progressPercent = Math.round(((state.currentSectionIndex + 1) / totalSections) * 100);

        const accessText = form.access_mode === 'public'
            ? 'Public Access'
            : form.access_mode === 'authenticated'
                ? 'Signed-in Users'
                : `Restricted: ${(form.allowed_roles || []).map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ') || 'Selected Roles'}`;

        const { coverHtml, iconHtml } = renderFormHeaderBrandMarkup(schema.header);

        container.innerHTML = `
            <form id="zdc-dynamic-form-runner" class="space-y-6" novalidate>
                ${isPreview ? `
                    <div class="bg-[#222222] border border-[#2E2E2E] rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <span class="text-[#EFECE6] font-semibold"><i class="fas fa-eye mr-2 text-[#8E8E8E]"></i>Live Interactive Preview</span>
                        <span class="text-[#8E8E8E] font-mono">Submissions are not saved in preview mode</span>
                    </div>
                ` : ''}

                ${!isPreview && state.isEditing ? `
                    <div class="bg-[#222222] border border-[#EFECE6]/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div class="flex items-center gap-2 text-[#EFECE6]">
                            <i class="fas fa-pen-to-square text-[#16A34A]"></i>
                            <span class="font-bold">Editing Your Submitted Response</span>
                            <span class="text-[#8E8E8E]">— Update any answers below and click Save Changes.</span>
                        </div>
                        ${!form.single_submission ? `
                            <button type="button" data-action="switch-to-new-response" class="px-3 py-1 rounded-lg bg-[#0D0D0D] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40">
                                Submit New Instead
                            </button>
                        ` : ''}
                    </div>
                ` : ''}

                ${!isPreview && !state.isEditing && state.submissionCount > 0 && !form.single_submission ? `
                    <div class="bg-[#161616] border border-[#2E2E2E] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div class="flex items-center gap-2 text-[#EFECE6]">
                            <i class="fas fa-layer-group text-[#16A34A]"></i>
                            <span>You have previously submitted <strong class="font-mono">${state.submissionCount}</strong> ${state.submissionCount === 1 ? 'response' : 'responses'} to this form. Multiple submissions are allowed.</span>
                        </div>
                        ${form.allow_edit_after_submit && state.editingSubmissionId ? `
                            <button type="button" data-action="switch-to-edit-existing" class="px-3 py-1.5 rounded-lg bg-[#222222] border border-[#2E2E2E] text-[11px] font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 whitespace-nowrap">
                                <i class="fas fa-pen mr-1"></i>Edit Last Response
                            </button>
                        ` : ''}
                    </div>
                ` : ''}

                <!-- Form Header Card -->
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 sm:p-8 space-y-4">
                    ${coverHtml}
                    <div class="flex items-start gap-4">
                        ${iconHtml}
                        <div class="space-y-2 min-w-0 flex-1">
                            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#8E8E8E]">
                                <span class="whitespace-nowrap">ZDC Form</span>
                                <span class="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden="true">·</span><span>${escapeHtml(accessText)}</span></span>
                                ${totalSections > 1 ? `<span class="inline-flex items-center gap-2 font-mono tabular-nums whitespace-nowrap"><span aria-hidden="true">·</span><span>Section ${state.currentSectionIndex + 1} of ${totalSections}</span></span>` : ''}
                            </div>
                            <h1 class="text-2xl sm:text-3xl font-extrabold text-[#EFECE6] font-display tracking-tight" style="text-wrap: balance;">${escapeHtml(form.title || 'Untitled Form')}</h1>
                            ${form.description ? `<p class="text-sm text-[#8E8E8E] leading-relaxed whitespace-pre-line">${escapeHtml(form.description)}</p>` : ''}
                        </div>
                    </div>
                    ${totalSections > 1 ? `
                        <div class="pt-2 space-y-1.5">
                            <div class="flex items-center justify-between text-[11px] font-mono text-[#8E8E8E] tabular-nums">
                                <span>${escapeHtml(section.title)}</span>
                                <span>${progressPercent}%</span>
                            </div>
                            <div class="w-full h-1.5 bg-[#0D0D0D] rounded-full overflow-hidden border border-[#2E2E2E]">
                                <div class="h-full bg-[#EFECE6] transition-all duration-300" style="width: ${progressPercent}%"></div>
                            </div>
                        </div>
                    ` : ''}
                </div>

                <!-- Current Section Card -->
                <div class="bg-[#161616] border border-[#2E2E2E] rounded-2xl p-6 sm:p-8 space-y-6">
                    ${totalSections > 1 || section.description ? `
                        <div class="pb-4 border-b border-[#2E2E2E] space-y-1">
                            <h2 class="text-lg font-bold text-[#EFECE6] font-display">${escapeHtml(section.title)}</h2>
                            ${section.description ? `<p class="text-xs text-[#8E8E8E] leading-relaxed">${escapeHtml(section.description)}</p>` : ''}
                        </div>
                    ` : ''}

                    <div id="zdc-runner-fields" class="space-y-6">
                        ${section.fields.map((fld) => renderFieldWrapper(fld)).join('')}
                    </div>

                    ${state.submitError ? `
                        <div class="p-3.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/40 text-xs text-[#FCA5A5] flex items-start gap-2.5" role="alert" data-form-submit-error>
                            <i class="fas fa-exclamation-circle text-[#DC2626] mt-0.5 shrink-0"></i>
                            <span>${escapeHtml(state.submitError)}</span>
                        </div>
                    ` : ''}

                    <div class="pt-6 border-t border-[#2E2E2E] flex items-center justify-between gap-3">
                        <div>
                            ${state.historyStack.length > 0 ? `
                                <button type="button" data-action="prev-section" class="px-4 py-2.5 rounded-xl bg-[#222222] border border-[#2E2E2E] text-[#EFECE6] text-xs font-bold hover:border-[#EFECE6]/40 transition-colors">
                                    <i class="fas fa-arrow-left mr-1.5"></i>Back
                                </button>
                            ` : ''}
                        </div>
                        <div class="flex items-center gap-3">
                            ${isFinalStep ? `
                                <button type="submit" ${state.submitting ? 'disabled' : ''} class="px-6 py-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors disabled:opacity-50 flex items-center gap-2 whitespace-nowrap shrink-0">
                                    ${state.submitting
                                        ? '<i class="fas fa-spinner fa-spin"></i> Saving...'
                                        : state.isEditing
                                            ? '<i class="fas fa-save"></i> Save Changes'
                                            : '<i class="fas fa-paper-plane"></i> Submit Form'}
                                </button>
                            ` : `
                                <button type="button" data-action="next-section" class="px-6 py-2.5 rounded-xl bg-[#EFECE6] text-[#0D0D0D] text-xs font-extrabold hover:bg-white transition-colors flex items-center gap-2 whitespace-nowrap shrink-0">
                                    Continue <i class="fas fa-arrow-right"></i>
                                </button>
                            `}
                        </div>
                    </div>
                </div>
            </form>
        `;

        bindRunnerEvents(section);
    }

    function renderFieldWrapper(field) {
        const visible = isFieldVisible(field, state.answers, allFieldsMap);
        const errorMsg = state.errors[field.id] || '';
        return `
            <div class="zdc-runner-field ${visible ? '' : 'hidden'}" data-field-id="${escapeHtml(field.id)}">
                <div class="space-y-2.5">
                    <div class="space-y-1">
                        <label for="fld-input-${escapeHtml(field.id)}" class="block text-sm font-semibold text-[#EFECE6]">
                            ${escapeHtml(field.label)}
                            ${field.required ? '<span class="text-[#DC2626] ml-1" aria-label="required">*</span>' : ''}
                        </label>
                        ${field.help_text ? `<p class="text-xs text-[#8E8E8E]">${escapeHtml(field.help_text)}</p>` : ''}
                    </div>
                    ${field.image_url ? `
                        <div class="rounded-xl overflow-hidden border border-[#2E2E2E] bg-[#0D0D0D] max-h-64 inline-block" data-question-image="${escapeHtml(field.id)}">
                            <img src="${escapeHtml(field.image_url)}" alt="${escapeHtml(field.label)}" class="max-h-64 w-auto object-contain">
                        </div>
                    ` : ''}
                    ${renderFieldInput(field)}
                    <p id="fld-err-${escapeHtml(field.id)}" class="text-xs text-[#DC2626] font-medium ${errorMsg ? '' : 'hidden'}">
                        ${errorMsg ? `<i class="fas fa-exclamation-circle mr-1"></i>${escapeHtml(errorMsg)}` : ''}
                    </p>
                </div>
            </div>
        `;
    }

    function renderFieldInput(field) {
        const val = state.answers[field.id];
        const inputId = `fld-input-${escapeHtml(field.id)}`;
        const baseInputCls = 'w-full bg-[#0D0D0D] border border-[#2E2E2E] rounded-xl px-4 py-2.5 text-sm text-[#EFECE6] placeholder-[#5A5A5A] focus:border-[#EFECE6] focus:outline-none transition-colors';
        const optImages = Array.isArray(field.option_images) ? field.option_images : [];
        const hasAnyOptionImage = optImages.some((img) => Boolean(img && String(img).trim()));

        switch (field.type) {
            case 'long_text':
                return `<textarea id="${inputId}" data-fld="${escapeHtml(field.id)}" rows="4" placeholder="${escapeHtml(field.placeholder || 'Write your detailed answer...')}" class="${baseInputCls} resize-y">${escapeHtml(val ?? '')}</textarea>`;

            case 'email':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="email" value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(field.placeholder || 'name@example.com')}" class="${baseInputCls}">`;

            case 'phone':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="tel" value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(field.placeholder || '+20 100 000 0000')}" class="${baseInputCls} font-mono">`;

            case 'number':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="number" ${field.validation?.min !== null && field.validation?.min !== undefined && field.validation?.min !== '' ? `min="${escapeHtml(field.validation.min)}"` : ''} ${field.validation?.max !== null && field.validation?.max !== undefined && field.validation?.max !== '' ? `max="${escapeHtml(field.validation.max)}"` : ''} value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(field.placeholder || 'Enter a number')}" class="${baseInputCls} font-mono tabular-nums">`;

            case 'url':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="url" value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(field.placeholder || 'https://example.com')}" class="${baseInputCls}">`;

            case 'date':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="date" value="${escapeHtml(val ?? '')}" class="${baseInputCls} font-mono">`;

            case 'time':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="time" value="${escapeHtml(val ?? '')}" class="${baseInputCls} font-mono">`;

            case 'datetime':
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="datetime-local" value="${escapeHtml(val ?? '')}" class="${baseInputCls} font-mono">`;

            case 'select':
                return `
                    <select id="${inputId}" data-fld="${escapeHtml(field.id)}" class="${baseInputCls} cursor-pointer">
                        <option value="">Select an option...</option>
                        ${(field.options || []).map((opt) => `
                            <option value="${escapeHtml(opt)}" ${String(val ?? '') === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>
                        `).join('')}
                    </select>
                `;

            case 'radio':
                return `
                    <div id="${inputId}" class="${hasAnyOptionImage ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-2'}" role="radiogroup" aria-label="${escapeHtml(field.label)}">
                        ${(field.options || []).map((opt, idx) => {
                            const checked = String(val ?? '') === opt;
                            const optImg = optImages[idx] ? String(optImages[idx]).trim() : '';
                            return `
                                <label class="flex flex-col gap-2.5 p-3 rounded-xl bg-[#0D0D0D] border ${checked ? 'border-[#EFECE6]' : 'border-[#2E2E2E] hover:border-[#5A5A5A]'} cursor-pointer transition-colors">
                                    ${optImg ? `
                                        <div class="w-full h-36 rounded-lg overflow-hidden border border-[#2E2E2E] bg-[#161616]">
                                            <img src="${escapeHtml(optImg)}" alt="${escapeHtml(opt)}" class="w-full h-full object-cover">
                                        </div>
                                    ` : ''}
                                    <div class="flex items-center gap-3">
                                        <input type="radio" name="radio_${escapeHtml(field.id)}" data-fld-radio="${escapeHtml(field.id)}" value="${escapeHtml(opt)}" ${checked ? 'checked' : ''} class="w-4 h-4 accent-[#EFECE6] shrink-0">
                                        <span class="text-sm text-[#EFECE6]">${escapeHtml(opt)}</span>
                                    </div>
                                </label>
                            `;
                        }).join('')}
                    </div>
                `;

            case 'checkbox': {
                const selectedArr = Array.isArray(val) ? val : [];
                return `
                    <div id="${inputId}" class="${hasAnyOptionImage ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-2'}" role="group" aria-label="${escapeHtml(field.label)}">
                        ${(field.options || []).map((opt, idx) => {
                            const checked = selectedArr.includes(opt);
                            const optImg = optImages[idx] ? String(optImages[idx]).trim() : '';
                            return `
                                <label class="flex flex-col gap-2.5 p-3 rounded-xl bg-[#0D0D0D] border ${checked ? 'border-[#EFECE6]' : 'border-[#2E2E2E] hover:border-[#5A5A5A]'} cursor-pointer transition-colors">
                                    ${optImg ? `
                                        <div class="w-full h-36 rounded-lg overflow-hidden border border-[#2E2E2E] bg-[#161616]">
                                            <img src="${escapeHtml(optImg)}" alt="${escapeHtml(opt)}" class="w-full h-full object-cover">
                                        </div>
                                    ` : ''}
                                    <div class="flex items-center gap-3">
                                        <input type="checkbox" data-fld-check="${escapeHtml(field.id)}" value="${escapeHtml(opt)}" ${checked ? 'checked' : ''} class="w-4 h-4 rounded accent-[#EFECE6] shrink-0">
                                        <span class="text-sm text-[#EFECE6]">${escapeHtml(opt)}</span>
                                    </div>
                                </label>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            case 'linear_scale': {
                const min = Number(field.validation?.min ?? 1);
                const max = Number(field.validation?.max ?? 5);
                const steps = [];
                for (let n = min; n <= max; n++) steps.push(n);
                return `
                    <div id="${inputId}" class="space-y-2">
                        <div class="flex flex-wrap items-center gap-2">
                            ${steps.map((num) => {
                                const active = Number(val) === num;
                                return `
                                    <button type="button" data-fld-scale="${escapeHtml(field.id)}" data-val="${num}" class="min-w-[42px] h-10 px-3 rounded-xl border text-xs font-mono font-bold tabular-nums transition-colors ${active ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#0D0D0D] text-[#EFECE6] border-[#2E2E2E] hover:border-[#8E8E8E]'}">
                                        ${num}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                        ${(field.validation?.minLabel || field.validation?.maxLabel) ? `
                            <div class="flex items-center justify-between text-[11px] text-[#8E8E8E]">
                                <span>${escapeHtml(field.validation?.minLabel || '')}</span>
                                <span>${escapeHtml(field.validation?.maxLabel || '')}</span>
                            </div>
                        ` : ''}
                    </div>
                `;
            }

            case 'rating': {
                const maxStars = Number(field.validation?.max ?? 5);
                const current = Number(val || 0);
                const stars = [];
                for (let s = 1; s <= maxStars; s++) stars.push(s);
                return `
                    <div id="${inputId}" class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="${escapeHtml(field.label)}">
                        ${stars.map((s) => {
                            const active = s <= current;
                            return `
                                <button type="button" data-fld-rating="${escapeHtml(field.id)}" data-val="${s}" aria-label="Rate ${s} of ${maxStars}" class="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${active ? 'bg-[#EFECE6] text-[#0D0D0D] border-[#EFECE6]' : 'bg-[#0D0D0D] text-[#5A5A5A] border-[#2E2E2E] hover:text-[#EFECE6]'}">
                                    <i class="fas fa-star text-sm"></i>
                                </button>
                            `;
                        }).join('')}
                        <span data-rating-label class="text-xs font-mono text-[#8E8E8E] ml-1 tabular-nums whitespace-nowrap shrink-0">${current > 0 ? `${current} / ${maxStars}` : 'Not rated'}</span>
                    </div>
                `;
            }

            case 'file': {
                const fileMeta = val && typeof val === 'object' ? val : null;
                const maxMb = Number(field.validation?.maxFileSizeMb || 10);
                const exts = (field.validation?.allowedExtensions || []).join(', ');
                return `
                    <div class="bg-[#0D0D0D] border border-dashed border-[#2E2E2E] rounded-xl p-4 space-y-3">
                        <div class="flex flex-wrap items-center justify-between gap-3">
                            <div class="text-xs text-[#8E8E8E]">
                                <p class="text-[#EFECE6] font-semibold">${fileMeta ? escapeHtml(fileMeta.name) : 'Choose a file to upload'}</p>
                                <p class="mt-0.5 font-mono text-[11px]">Max ${maxMb} MB${exts ? ` · ${escapeHtml(exts)}` : ''}</p>
                            </div>
                            <div class="flex items-center gap-2">
                                <label for="${inputId}" class="px-3.5 py-2 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs font-bold text-[#EFECE6] hover:border-[#EFECE6]/40 cursor-pointer transition-colors whitespace-nowrap">
                                    <i class="fas fa-upload mr-1.5"></i>${fileMeta ? 'Replace File' : 'Select File'}
                                </label>
                                ${fileMeta ? `
                                    <button type="button" data-fld-file-clear="${escapeHtml(field.id)}" class="px-2.5 py-2 rounded-lg bg-[#222222] border border-[#2E2E2E] text-xs text-[#DC2626] hover:border-[#DC2626]/40" aria-label="Remove file">
                                        <i class="fas fa-trash"></i>
                                    </button>
                                ` : ''}
                            </div>
                        </div>
                        <input id="${inputId}" data-fld-file="${escapeHtml(field.id)}" type="file" ${exts ? `accept="${escapeHtml(exts)}"` : ''} class="sr-only">
                    </div>
                `;
            }

            default:
                return `<input id="${inputId}" data-fld="${escapeHtml(field.id)}" type="text" value="${escapeHtml(val ?? '')}" placeholder="${escapeHtml(field.placeholder || 'Your answer')}" class="${baseInputCls}">`;
        }
    }

    function refreshVisibilityAndActions(section) {
        section.fields.forEach((fld) => {
            const wrapper = container.querySelector(`.zdc-runner-field[data-field-id="${CSS.escape(fld.id)}"]`);
            if (!wrapper) return;
            const visible = isFieldVisible(fld, state.answers, allFieldsMap);
            wrapper.classList.toggle('hidden', !visible);
        });
    }

    function clearFieldError(fieldId) {
        if (state.errors[fieldId]) {
            delete state.errors[fieldId];
            const errEl = container.querySelector(`#fld-err-${CSS.escape(fieldId)}`);
            if (errEl) {
                errEl.classList.add('hidden');
                errEl.innerHTML = '';
            }
        }
    }

    function bindRunnerEvents(section) {
        const formEl = container.querySelector('#zdc-dynamic-form-runner');
        if (!formEl) return;

        formEl.querySelector('[data-action="switch-to-edit-existing"]')?.addEventListener('click', () => {
            if (typeof onEditExistingRequest === 'function') {
                onEditExistingRequest(true);
            }
        });

        formEl.querySelector('[data-action="switch-to-new-response"]')?.addEventListener('click', () => {
            if (typeof onEditExistingRequest === 'function') {
                onEditExistingRequest(false);
            }
        });

        formEl.querySelectorAll('[data-fld]').forEach((el) => {
            const evtName = el.tagName === 'SELECT' || el.type === 'date' || el.type === 'time' || el.type === 'datetime-local' ? 'change' : 'input';
            el.addEventListener(evtName, () => {
                const fldId = el.getAttribute('data-fld');
                state.answers[fldId] = el.value;
                clearFieldError(fldId);
                refreshVisibilityAndActions(section);
            });
            if (evtName === 'change' && el.tagName === 'INPUT') {
                el.addEventListener('input', () => {
                    const fldId = el.getAttribute('data-fld');
                    state.answers[fldId] = el.value;
                    clearFieldError(fldId);
                    refreshVisibilityAndActions(section);
                });
            }
        });

        formEl.querySelectorAll('[data-fld-radio]').forEach((el) => {
            el.addEventListener('change', () => {
                const fldId = el.getAttribute('data-fld-radio');
                state.answers[fldId] = el.value;
                clearFieldError(fldId);
                render();
            });
        });

        formEl.querySelectorAll('[data-fld-check]').forEach((el) => {
            el.addEventListener('change', () => {
                const fldId = el.getAttribute('data-fld-check');
                const current = Array.isArray(state.answers[fldId]) ? [...state.answers[fldId]] : [];
                if (el.checked) {
                    if (!current.includes(el.value)) current.push(el.value);
                } else {
                    const idx = current.indexOf(el.value);
                    if (idx !== -1) current.splice(idx, 1);
                }
                state.answers[fldId] = current;
                clearFieldError(fldId);
                render();
            });
        });

        formEl.querySelectorAll('[data-fld-scale]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const fldId = btn.getAttribute('data-fld-scale');
                state.answers[fldId] = Number(btn.getAttribute('data-val'));
                clearFieldError(fldId);
                render();
            });
        });

        formEl.querySelectorAll('[data-fld-rating]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const fldId = btn.getAttribute('data-fld-rating');
                state.answers[fldId] = Number(btn.getAttribute('data-val'));
                clearFieldError(fldId);
                render();
            });
        });

        formEl.querySelectorAll('[data-fld-file]').forEach((input) => {
            input.addEventListener('change', () => {
                const fldId = input.getAttribute('data-fld-file');
                const file = input.files?.[0];
                if (file) {
                    state.pendingFiles[fldId] = file;
                    state.answers[fldId] = { name: file.name, size: file.size, type: file.type };
                    clearFieldError(fldId);
                    render();
                }
            });
        });

        formEl.querySelectorAll('[data-fld-file-clear]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const fldId = btn.getAttribute('data-fld-file-clear');
                delete state.pendingFiles[fldId];
                delete state.answers[fldId];
                clearFieldError(fldId);
                render();
            });
        });

        formEl.querySelector('[data-action="next-section"]')?.addEventListener('click', () => {
            const check = validateSectionAnswers(section, state.answers, allFieldsMap);
            if (!check.valid) {
                state.errors = check.errors;
                render();
                const firstErrId = Object.keys(check.errors)[0];
                container.querySelector(`.zdc-runner-field[data-field-id="${CSS.escape(firstErrId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                return;
            }
            state.errors = {};
            const nextIdx = resolveNextSectionIndex(sections, state.currentSectionIndex, state.answers);
            if (nextIdx === -1) {
                handleFinalSubmit(section);
            } else {
                state.historyStack.push(state.currentSectionIndex);
                state.currentSectionIndex = nextIdx;
                render();
                container.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });

        formEl.querySelector('[data-action="prev-section"]')?.addEventListener('click', () => {
            if (state.historyStack.length > 0) {
                state.errors = {};
                state.currentSectionIndex = state.historyStack.pop();
                render();
                container.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });

        formEl.addEventListener('submit', async (e) => {
            e.preventDefault();
            await handleFinalSubmit(section);
        });
    }

    async function handleFinalSubmit(section) {
        if (state.submitting) return;
        const check = validateSectionAnswers(section, state.answers, allFieldsMap);
        if (!check.valid) {
            state.errors = check.errors;
            render();
            const firstErrId = Object.keys(check.errors)[0];
            container.querySelector(`.zdc-runner-field[data-field-id="${CSS.escape(firstErrId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }

        const cleanedAnswers = { ...state.answers };
        sections.forEach((sec) => {
            sec.fields.forEach((fld) => {
                if (fld.type === 'url' && cleanedAnswers[fld.id]) {
                    const res = sanitizeSubmissionUrl(cleanedAnswers[fld.id]);
                    if (res.valid) cleanedAnswers[fld.id] = res.url;
                }
            });
        });

        if (isPreview) {
            state.submitted = true;
            render();
            return;
        }

        if (typeof onSubmit === 'function') {
            state.submitError = null;
            state.submitting = true;
            render();
            try {
                const res = await onSubmit({
                    answers: cleanedAnswers,
                    pendingFiles: state.pendingFiles,
                    isEditing: state.isEditing,
                    editingSubmissionId: state.editingSubmissionId
                });
                if (res && res.submissionId) {
                    state.editingSubmissionId = res.submissionId;
                }
                if (!state.isEditing) {
                    state.submissionCount += 1;
                }
                state.submitted = true;
                state.submitError = null;
            } catch (err) {
                state.submitting = false;
                state.submitError = err?.friendlyMessage || err?.message || 'Could not submit your response. Please try again.';
                render();
                return;
            }
            state.submitting = false;
            render();
        }
    }

    function bindSuccessActions() {
        container.querySelector('[data-action="reset-preview"]')?.addEventListener('click', () => {
            state.currentSectionIndex = 0;
            state.historyStack = [];
            state.answers = {};
            state.pendingFiles = {};
            state.errors = {};
            state.submitted = false;
            render();
        });
        container.querySelector('[data-action="edit-just-submitted"]')?.addEventListener('click', () => {
            state.currentSectionIndex = 0;
            state.historyStack = [];
            state.pendingFiles = {};
            state.errors = {};
            state.isEditing = true;
            state.submitted = false;
            render();
        });
        container.querySelector('[data-action="submit-another"]')?.addEventListener('click', () => {
            state.currentSectionIndex = 0;
            state.historyStack = [];
            state.answers = {};
            state.pendingFiles = {};
            state.errors = {};
            state.isEditing = false;
            state.submitted = false;
            render();
        });
    }

    render();
    return {
        getAnswers: () => ({ ...state.answers }),
        reset: () => {
            state.currentSectionIndex = 0;
            state.historyStack = [];
            state.answers = {};
            state.pendingFiles = {};
            state.errors = {};
            state.submitted = false;
            render();
        }
    };
}
