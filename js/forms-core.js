// js/forms-core.js
// Pure, deterministic core engine for ZDC Dynamic Form Builder, Conditional Logic,
// Access Control, Validation, Analytics Aggregation, Filtering, and Export Mapping.

export const ADMIN_ROLE_NAMES = [
    'owner',
    'master admin',
    'admin',
    'leader supervisor',
    'content manager',
    'team reviewer',
    'project reviewer',
    'support'
];

export const FORM_STATUSES = ['draft', 'published', 'closed', 'archived'];
export const ACCESS_MODES = ['public', 'authenticated', 'roles'];
export const REVIEW_STATUSES = ['pending', 'accepted', 'rejected'];
export const ZDC_DEFAULT_ICON_PATH = (typeof window !== 'undefined' && import.meta?.url)
    ? new URL('../assets/icons/zdc-icon-512.png?v=2.9.0', import.meta.url).href
    : 'assets/icons/zdc-icon-512.png?v=2.9.0';

export const PRESET_FORM_ICONS = [
    { id: 'fa-clipboard-list', label: 'Clipboard' },
    { id: 'fa-microchip', label: 'IC / Microchip' },
    { id: 'fa-graduation-cap', label: 'Academy' },
    { id: 'fa-laptop-code', label: 'Engineering' },
    { id: 'fa-users', label: 'Community' },
    { id: 'fa-award', label: 'Certificate / Award' },
    { id: 'fa-rocket', label: 'Launch / Project' },
    { id: 'fa-poll', label: 'Survey / Poll' },
    { id: 'fa-calendar-check', label: 'Event Registration' },
    { id: 'fa-lightbulb', label: 'Ideas & Feedback' }
];

export const FIELD_TYPES = [
    { type: 'short_text', label: 'Short Answer', icon: 'fa-grip-lines', category: 'Text', hasOptions: false },
    { type: 'long_text', label: 'Paragraph', icon: 'fa-align-left', category: 'Text', hasOptions: false },
    { type: 'email', label: 'Email Address', icon: 'fa-envelope', category: 'Text', hasOptions: false },
    { type: 'phone', label: 'Phone Number', icon: 'fa-phone', category: 'Text', hasOptions: false },
    { type: 'number', label: 'Number', icon: 'fa-hashtag', category: 'Text', hasOptions: false },
    { type: 'url', label: 'Website / URL', icon: 'fa-link', category: 'Text', hasOptions: false },
    { type: 'radio', label: 'Multiple Choice', icon: 'fa-dot-circle', category: 'Choice', hasOptions: true },
    { type: 'checkbox', label: 'Checkboxes', icon: 'fa-check-square', category: 'Choice', hasOptions: true },
    { type: 'select', label: 'Dropdown', icon: 'fa-caret-square-down', category: 'Choice', hasOptions: true },
    { type: 'date', label: 'Date', icon: 'fa-calendar-alt', category: 'Date & Scale', hasOptions: false },
    { type: 'time', label: 'Time', icon: 'fa-clock', category: 'Date & Scale', hasOptions: false },
    { type: 'datetime', label: 'Date & Time', icon: 'fa-calendar-check', category: 'Date & Scale', hasOptions: false },
    { type: 'linear_scale', label: 'Linear Scale', icon: 'fa-sliders-h', category: 'Date & Scale', hasOptions: false },
    { type: 'rating', label: 'Star Rating', icon: 'fa-star', category: 'Date & Scale', hasOptions: false },
    { type: 'file', label: 'File Upload', icon: 'fa-cloud-upload-alt', category: 'Upload', hasOptions: false }
];

export const CONDITION_OPERATORS = [
    { id: 'equals', label: 'Equals' },
    { id: 'not_equals', label: 'Does not equal' },
    { id: 'in_list', label: 'Is any of (selected choices)' },
    { id: 'all_in_list', label: 'Includes all of (selected checkboxes)' },
    { id: 'not_in_list', label: 'Is none of (selected choices)' },
    { id: 'contains', label: 'Contains text' },
    { id: 'not_contains', label: 'Does not contain text' },
    { id: 'is_empty', label: 'Is empty / unanswered' },
    { id: 'not_empty', label: 'Is answered (not empty)' },
    { id: 'greater_than', label: 'Greater than / After' },
    { id: 'less_than', label: 'Less than / Before' }
];

export function getOperatorsForFieldType(fieldType) {
    switch (fieldType) {
        case 'radio':
        case 'select':
            return [
                { id: 'equals', label: 'Is equal to' },
                { id: 'not_equals', label: 'Is not equal to' },
                { id: 'in_list', label: 'Is any of (multiple choices)' },
                { id: 'not_in_list', label: 'Is none of' },
                { id: 'is_empty', label: 'Is unanswered' },
                { id: 'not_empty', label: 'Is answered' }
            ];
        case 'checkbox':
            return [
                { id: 'equals', label: 'Includes option' },
                { id: 'not_equals', label: 'Does not include option' },
                { id: 'in_list', label: 'Includes ANY of selected options' },
                { id: 'all_in_list', label: 'Includes ALL of selected options' },
                { id: 'not_in_list', label: 'Includes NONE of selected options' },
                { id: 'is_empty', label: 'No checkbox selected' },
                { id: 'not_empty', label: 'At least one checkbox selected' }
            ];
        case 'number':
        case 'linear_scale':
        case 'rating':
            return [
                { id: 'equals', label: 'Equals (=)' },
                { id: 'not_equals', label: 'Does not equal (≠)' },
                { id: 'greater_than', label: 'Greater than (>)' },
                { id: 'less_than', label: 'Less than (<)' },
                { id: 'is_empty', label: 'Is unanswered' },
                { id: 'not_empty', label: 'Is answered' }
            ];
        case 'date':
        case 'time':
        case 'datetime':
            return [
                { id: 'equals', label: 'Is exact date/time' },
                { id: 'not_equals', label: 'Is not date/time' },
                { id: 'greater_than', label: 'Is after' },
                { id: 'less_than', label: 'Is before' },
                { id: 'is_empty', label: 'Is unanswered' },
                { id: 'not_empty', label: 'Is answered' }
            ];
        case 'file':
            return [
                { id: 'not_empty', label: 'File is uploaded' },
                { id: 'is_empty', label: 'No file uploaded' }
            ];
        default:
            return [
                { id: 'equals', label: 'Equals' },
                { id: 'not_equals', label: 'Does not equal' },
                { id: 'contains', label: 'Contains text' },
                { id: 'not_contains', label: 'Does not contain text' },
                { id: 'is_empty', label: 'Is empty' },
                { id: 'not_empty', label: 'Is not empty' }
            ];
    }
}

export function getConditionValueInputMode(sourceField, operator) {
    if (!operator || operator === 'is_empty' || operator === 'not_empty') {
        return 'none';
    }
    const type = sourceField?.type || 'short_text';
    if (type === 'radio' || type === 'select' || type === 'checkbox') {
        if (operator === 'in_list' || operator === 'all_in_list' || operator === 'not_in_list') {
            return 'choice_multi';
        }
        return 'choice_single';
    }
    if (type === 'rating' || type === 'linear_scale') {
        return 'scale_select';
    }
    if (type === 'number') return 'number';
    if (type === 'date') return 'date';
    if (type === 'time') return 'time';
    if (type === 'datetime') return 'datetime';
    return 'text';
}

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function generateId(prefix = 'id') {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function generateSubmissionUuid() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
    }
    // RFC-4122 v4 fallback for environments without crypto.randomUUID
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.floor(Math.random() * 16);
        const v = c === 'x' ? r : ((r & 0x3) | 0x8);
        return v.toString(16);
    });
}

export function formatSubmissionError(err, form = null, userContext = {}) {
    const raw = String(err?.message || err?.details || err || '').trim();
    const lower = raw.toLowerCase();
    const mode = String(form?.access_mode || 'public').toLowerCase().trim();
    const isAuth = Boolean(userContext?.isAuthenticated);

    if (lower.includes('row-level security') || lower.includes('permission denied') || lower.includes('do not have permission')) {
        if (mode === 'authenticated' && !isAuth) {
            return 'This form requires a signed-in ZDC account. Please sign in and try submitting again.';
        }
        if (mode === 'roles') {
            if (!isAuth) {
                return 'This form is restricted to specific ZDC roles. Please sign in with an authorized account.';
            }
            const allowedLabel = Array.isArray(form?.allowed_roles) && form.allowed_roles.length > 0
                ? form.allowed_roles.map((r) => String(r).charAt(0).toUpperCase() + String(r).slice(1)).join(', ')
                : 'authorized roles';
            return `Your account role (${userContext?.role || 'student'}) is not permitted to submit this form. Allowed roles: ${allowedLabel}.`;
        }
        return 'Submission was blocked by form access rules. Please refresh the page and try again.';
    }

    if (lower.includes('only one submission')) {
        return 'You have already submitted a response. This form allows only one response per person.';
    }
    if (lower.includes('maximum response limit')) {
        return 'This form has reached its maximum response limit and is no longer accepting submissions.';
    }
    if (lower.includes('not opened yet')) {
        return 'This form is not open for submissions yet.';
    }
    if (lower.includes('already closed') || lower.includes('not currently accepting')) {
        return 'This form is currently closed and is no longer accepting responses.';
    }

    return raw || 'Could not submit your response. Please try again.';
}

export function slugifyFormTitle(title) {
    const cleaned = String(title ?? '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || 'zdc-form';
}

export function sanitizeSlug(rawSlug) {
    return String(rawSlug ?? '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '');
}

export function isAdminRole(role, customAdminRoles = []) {
    const normalized = String(role ?? '').toLowerCase().trim();
    if (!normalized) return false;
    if (ADMIN_ROLE_NAMES.includes(normalized)) return true;
    return customAdminRoles.some((r) => String(r ?? '').toLowerCase().trim() === normalized);
}

export function createDefaultHeaderConfig() {
    return {
        cover_image_url: '',
        icon_mode: 'zdc', // 'none' | 'zdc' | 'fontawesome' | 'custom'
        icon_value: 'fa-clipboard-list'
    };
}

export function createDefaultField(type = 'short_text', index = 0) {
    const meta = FIELD_TYPES.find((f) => f.type === type) || FIELD_TYPES[0];
    const field = {
        id: generateId('fld'),
        type: meta.type,
        label: `${meta.label} ${index + 1}`,
        placeholder: '',
        help_text: '',
        image_url: '',
        required: false,
        options: meta.hasOptions ? ['Option 1', 'Option 2'] : [],
        option_images: meta.hasOptions ? ['', ''] : [],
        validation: {
            minLength: null,
            maxLength: null,
            min: meta.type === 'linear_scale' ? 1 : null,
            max: meta.type === 'linear_scale' ? 5 : meta.type === 'rating' ? 5 : null,
            minLabel: meta.type === 'linear_scale' ? 'Low' : '',
            maxLabel: meta.type === 'linear_scale' ? 'High' : '',
            maxFileSizeMb: meta.type === 'file' ? 10 : null,
            allowedExtensions: meta.type === 'file' ? ['.pdf', '.png', '.jpg', '.jpeg', '.zip', '.docx'] : []
        },
        conditional_logic: {
            enabled: false,
            match: 'all',
            rules: []
        }
    };
    return field;
}

export function createDefaultSection(index = 0) {
    return {
        id: generateId('sec'),
        title: index === 0 ? 'General Information' : `Section ${index + 1}`,
        description: '',
        next_section_rule: {
            default_target: 'next',
            branches: []
        },
        fields: [createDefaultField('short_text', 0)]
    };
}

export function createDefaultFormDraft() {
    const firstSection = createDefaultSection(0);
    firstSection.fields = [
        {
            ...createDefaultField('short_text', 0),
            label: 'Full Name',
            placeholder: 'Enter your full name',
            required: true
        },
        {
            ...createDefaultField('email', 1),
            label: 'Email Address',
            placeholder: 'name@example.com',
            required: true
        }
    ];
    return {
        id: null,
        title: 'Untitled Form',
        slug: `form-${Math.random().toString(36).slice(2, 7)}`,
        description: '',
        status: 'draft',
        access_mode: 'public',
        allowed_roles: [],
        require_profile_autofill: true,
        single_submission: false,
        allow_edit_after_submit: false,
        max_responses: null,
        starts_at: null,
        ends_at: null,
        notify_on_submit: true,
        confirmation_message: 'Thank you! Your response has been recorded.',
        schema_version: 1,
        schema_json: {
            header: createDefaultHeaderConfig(),
            sections: [firstSection]
        }
    };
}

export function normalizeFormSchema(rawSchema) {
    const rawHeader = rawSchema?.header || {};
    const validIconModes = ['none', 'zdc', 'fontawesome', 'custom'];
    const header = {
        cover_image_url: String(rawHeader.cover_image_url ?? '').trim(),
        icon_mode: validIconModes.includes(rawHeader.icon_mode) ? rawHeader.icon_mode : 'none',
        icon_value: String(rawHeader.icon_value ?? 'fa-clipboard-list').trim()
    };

    const sectionsRaw = Array.isArray(rawSchema?.sections) ? rawSchema.sections : [];
    const sections = sectionsRaw.map((sec, sIdx) => {
        const fieldsRaw = Array.isArray(sec?.fields) ? sec.fields : [];
        const fields = fieldsRaw.map((fld, fIdx) => {
            const validType = FIELD_TYPES.some((t) => t.type === fld?.type) ? fld.type : 'short_text';
            const meta = FIELD_TYPES.find((t) => t.type === validType);
            const rawOptions = Array.isArray(fld?.options) ? fld.options : [];
            const rawOptImages = Array.isArray(fld?.option_images) ? fld.option_images : [];

            const options = [];
            const option_images = [];
            if (meta.hasOptions) {
                rawOptions.forEach((o, oIdx) => {
                    const labelStr = typeof o === 'object' && o !== null ? String(o.label ?? o.value ?? '').trim() : String(o ?? '').trim();
                    const imgStr = typeof o === 'object' && o !== null
                        ? String(o.image_url ?? '').trim()
                        : String(rawOptImages[oIdx] ?? '').trim();
                    if (labelStr) {
                        options.push(labelStr);
                        option_images.push(imgStr);
                    }
                });
                if (options.length === 0) {
                    options.push('Option 1');
                    option_images.push('');
                }
            }

            // Support both conditional_logic and legacy condition property
            const rawLogic = fld?.conditional_logic || (fld?.condition ? {
                enabled: Boolean(fld.condition.enabled),
                match: 'all',
                rules: [fld.condition]
            } : {});
            const rawRules = Array.isArray(rawLogic?.rules) ? rawLogic.rules : [];
            const normalizedRules = rawRules
                .filter((r) => r && r.fieldId && r.operator)
                .map((r) => {
                    let val = r.value ?? '';
                    if (Array.isArray(val)) {
                        val = val.map((v) => String(v ?? '').trim()).filter(Boolean);
                    } else if (
                        (r.operator === 'in_list' || r.operator === 'all_in_list' || r.operator === 'not_in_list') &&
                        typeof val === 'string'
                    ) {
                        val = val.split(',').map((s) => s.trim()).filter(Boolean);
                    }
                    return {
                        fieldId: String(r.fieldId),
                        operator: String(r.operator),
                        value: val
                    };
                });

            return {
                id: String(fld?.id || generateId('fld')),
                type: validType,
                label: String(fld?.label ?? `Question ${fIdx + 1}`).trim() || `Question ${fIdx + 1}`,
                placeholder: String(fld?.placeholder ?? ''),
                help_text: String(fld?.help_text ?? ''),
                image_url: String(fld?.image_url ?? '').trim(),
                required: Boolean(fld?.required),
                options,
                option_images,
                validation: {
                    minLength: fld?.validation?.minLength ?? null,
                    maxLength: fld?.validation?.maxLength ?? null,
                    min: fld?.validation?.min ?? (validType === 'linear_scale' ? 1 : null),
                    max: fld?.validation?.max ?? fld?.max ?? (validType === 'linear_scale' ? 5 : validType === 'rating' ? 5 : null),
                    minLabel: String(fld?.validation?.minLabel ?? (validType === 'linear_scale' ? 'Low' : '')),
                    maxLabel: String(fld?.validation?.maxLabel ?? (validType === 'linear_scale' ? 'High' : '')),
                    maxFileSizeMb: fld?.validation?.maxFileSizeMb ?? (validType === 'file' ? 10 : null),
                    allowedExtensions: Array.isArray(fld?.validation?.allowedExtensions)
                        ? fld.validation.allowedExtensions.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
                        : (validType === 'file' ? ['.pdf', '.png', '.jpg', '.jpeg', '.zip', '.docx'] : [])
                },
                conditional_logic: {
                    enabled: Boolean(rawLogic?.enabled) && normalizedRules.length > 0,
                    match: rawLogic?.match === 'any' ? 'any' : 'all',
                    rules: normalizedRules
                }
            };
        });

        const rawBranches = Array.isArray(sec?.next_section_rule?.branches)
            ? sec.next_section_rule.branches
            : [];

        return {
            id: String(sec?.id || generateId('sec')),
            title: String(sec?.title ?? `Section ${sIdx + 1}`).trim() || `Section ${sIdx + 1}`,
            description: String(sec?.description ?? ''),
            next_section_rule: {
                default_target: String(sec?.next_section_rule?.default_target || 'next'),
                branches: rawBranches
                    .filter((b) => b && b.fieldId && b.operator && b.target)
                    .map((b) => ({
                        fieldId: String(b.fieldId),
                        operator: String(b.operator),
                        value: b.value ?? '',
                        target: String(b.target)
                    }))
            },
            fields
        };
    });

    return { header, sections };
}

export function getAllFieldsFromSchema(schema) {
    const normalized = normalizeFormSchema(schema);
    const list = [];
    normalized.sections.forEach((sec, sIdx) => {
        sec.fields.forEach((fld) => {
            list.push({ ...fld, sectionId: sec.id, sectionTitle: sec.title, sectionIndex: sIdx });
        });
    });
    return list;
}

function toTargetList(target) {
    if (Array.isArray(target)) {
        return target.map((x) => String(x ?? '').trim().toLowerCase()).filter(Boolean);
    }
    return String(target ?? '')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
}

function toAnswerList(rawVal) {
    if (Array.isArray(rawVal)) {
        return rawVal.map((x) => String(x ?? '').trim().toLowerCase()).filter(Boolean);
    }
    if (rawVal === null || rawVal === undefined) return [];
    const s = String(rawVal).trim().toLowerCase();
    return s ? [s] : [];
}

function compareOrderableValues(rawVal, target) {
    if (rawVal === null || rawVal === undefined || rawVal === '' || target === null || target === undefined || target === '') {
        return null;
    }
    const numA = Number(rawVal);
    const numB = Number(target);
    if (!Number.isNaN(numA) && !Number.isNaN(numB) && String(rawVal).trim() !== '' && String(target).trim() !== '') {
        return numA - numB;
    }
    // Check ISO date or time strings (e.g. "2026-12-05", "14:30", "2026-12-05T14:30")
    const strA = String(rawVal).trim();
    const strB = String(target).trim();
    if (/^\d{2}:\d{2}/.test(strA) && /^\d{2}:\d{2}/.test(strB)) {
        return strA.localeCompare(strB);
    }
    const dateA = Date.parse(strA);
    const dateB = Date.parse(strB);
    if (!Number.isNaN(dateA) && !Number.isNaN(dateB)) {
        return dateA - dateB;
    }
    return strA.localeCompare(strB);
}

export function evaluateConditionRule(rule, answers = {}) {
    if (!rule || !rule.fieldId || !rule.operator) return true;
    const rawVal = answers[rule.fieldId];
    const target = rule.value ?? '';

    const isEmptyVal = (v) => {
        if (v === null || v === undefined) return true;
        if (Array.isArray(v)) return v.length === 0;
        if (typeof v === 'object') return !(v.name || v.url || Object.keys(v).length > 0);
        return String(v).trim() === '';
    };

    switch (rule.operator) {
        case 'is_empty':
            return isEmptyVal(rawVal);
        case 'not_empty':
            return !isEmptyVal(rawVal);
        case 'equals': {
            if (isEmptyVal(rawVal)) return false;
            const targetStr = String(Array.isArray(target) ? (target[0] ?? '') : target).trim().toLowerCase();
            if (Array.isArray(rawVal)) {
                return rawVal.map((x) => String(x).trim().toLowerCase()).includes(targetStr);
            }
            const numA = Number(rawVal);
            const numB = Number(targetStr);
            if (!Number.isNaN(numA) && !Number.isNaN(numB) && targetStr !== '' && String(rawVal).trim() !== '') {
                return numA === numB;
            }
            return String(rawVal ?? '').trim().toLowerCase() === targetStr;
        }
        case 'not_equals': {
            const targetStr = String(Array.isArray(target) ? (target[0] ?? '') : target).trim().toLowerCase();
            if (Array.isArray(rawVal)) {
                return !rawVal.map((x) => String(x).trim().toLowerCase()).includes(targetStr);
            }
            if (isEmptyVal(rawVal)) return targetStr !== '';
            const numA = Number(rawVal);
            const numB = Number(targetStr);
            if (!Number.isNaN(numA) && !Number.isNaN(numB) && targetStr !== '' && String(rawVal).trim() !== '') {
                return numA !== numB;
            }
            return String(rawVal ?? '').trim().toLowerCase() !== targetStr;
        }
        case 'in_list': {
            const targets = toTargetList(target);
            if (targets.length === 0) return false;
            const ansList = toAnswerList(rawVal);
            if (ansList.length === 0) return false;
            return ansList.some((a) => targets.includes(a));
        }
        case 'all_in_list': {
            const targets = toTargetList(target);
            if (targets.length === 0) return false;
            const ansList = toAnswerList(rawVal);
            if (ansList.length === 0) return false;
            return targets.every((t) => ansList.includes(t));
        }
        case 'not_in_list': {
            const targets = toTargetList(target);
            if (targets.length === 0) return true;
            const ansList = toAnswerList(rawVal);
            if (ansList.length === 0) return true;
            return !ansList.some((a) => targets.includes(a));
        }
        case 'contains': {
            const needle = String(Array.isArray(target) ? (target[0] ?? '') : target).trim().toLowerCase();
            if (!needle) return false;
            const hay = Array.isArray(rawVal) ? rawVal.join(' ') : String(rawVal ?? '');
            return hay.toLowerCase().includes(needle);
        }
        case 'not_contains': {
            const needle = String(Array.isArray(target) ? (target[0] ?? '') : target).trim().toLowerCase();
            if (!needle) return true;
            const hay = Array.isArray(rawVal) ? rawVal.join(' ') : String(rawVal ?? '');
            return !hay.toLowerCase().includes(needle);
        }
        case 'greater_than': {
            const targetScalar = Array.isArray(target) ? target[0] : target;
            const diff = compareOrderableValues(rawVal, targetScalar);
            return diff !== null && diff > 0;
        }
        case 'less_than': {
            const targetScalar = Array.isArray(target) ? target[0] : target;
            const diff = compareOrderableValues(rawVal, targetScalar);
            return diff !== null && diff < 0;
        }
        default:
            return true;
    }
}

export function isFieldVisible(field, answers = {}, allFieldsMap = null, visited = new Set()) {
    if (!field) return true;
    if (field.id && visited.has(field.id)) return true;
    const logic = field?.conditional_logic;
    if (!logic || !logic.enabled || !Array.isArray(logic.rules) || logic.rules.length === 0) {
        return true;
    }

    const nextVisited = new Set(visited);
    if (field.id) nextVisited.add(field.id);

    const evalSingleRule = (rule) => {
        if (allFieldsMap && rule?.fieldId && allFieldsMap.has(rule.fieldId)) {
            const parentField = allFieldsMap.get(rule.fieldId);
            if (!isFieldVisible(parentField, answers, allFieldsMap, nextVisited)) {
                return false;
            }
        }
        return evaluateConditionRule(rule, answers);
    };

    if (logic.match === 'any') {
        return logic.rules.some(evalSingleRule);
    }
    return logic.rules.every(evalSingleRule);
}

export function getVisibleFieldsForSection(section, answers = {}, allFieldsMap = null) {
    const fields = Array.isArray(section?.fields) ? section.fields : [];
    const map = allFieldsMap || new Map(fields.map((f) => [f.id, f]));
    return fields.filter((fld) => isFieldVisible(fld, answers, map));
}

export function resolveNextSectionIndex(sections, currentIndex, answers = {}) {
    if (!Array.isArray(sections) || currentIndex < 0 || currentIndex >= sections.length) {
        return -1;
    }
    const currentSection = sections[currentIndex];
    const rule = currentSection?.next_section_rule || { default_target: 'next', branches: [] };

    let target = rule.default_target || 'next';
    if (Array.isArray(rule.branches)) {
        for (const branch of rule.branches) {
            if (evaluateConditionRule(branch, answers)) {
                target = branch.target;
                break;
            }
        }
    }

    if (target === 'submit') return -1;
    if (target === 'next') {
        return currentIndex + 1 < sections.length ? currentIndex + 1 : -1;
    }
    const explicitIdx = sections.findIndex((s) => s.id === target);
    if (explicitIdx !== -1 && explicitIdx !== currentIndex) {
        return explicitIdx;
    }
    return currentIndex + 1 < sections.length ? currentIndex + 1 : -1;
}

export function sanitizeSubmissionUrl(rawUrl) {
    const cleaned = String(rawUrl ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!cleaned) return { valid: false, url: '' };
    const lower = cleaned.toLowerCase();
    if (
        lower.startsWith('javascript:') ||
        lower.startsWith('data:') ||
        lower.startsWith('vbscript:') ||
        lower.startsWith('file:')
    ) {
        return { valid: false, url: '' };
    }
    const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { valid: false, url: '' };
        }
        return { valid: true, url: parsed.toString() };
    } catch {
        return { valid: false, url: '' };
    }
}

export function validateFieldValue(field, value) {
    if (!field) return { valid: true, error: null };
    const isEmpty =
        value === null ||
        value === undefined ||
        (Array.isArray(value) && value.length === 0) ||
        (typeof value === 'string' && value.trim() === '') ||
        (field.type === 'file' && !(value && (value.name || value.url)));

    if (field.required && isEmpty) {
        return { valid: false, error: `${field.label} is required.` };
    }
    if (isEmpty) {
        return { valid: true, error: null };
    }

    const v = field.validation || {};
    if (field.type === 'short_text' || field.type === 'long_text') {
        const str = String(value).trim();
        if (v.minLength && str.length < Number(v.minLength)) {
            return { valid: false, error: `${field.label} must be at least ${v.minLength} characters.` };
        }
        if (v.maxLength && str.length > Number(v.maxLength)) {
            return { valid: false, error: `${field.label} must be at most ${v.maxLength} characters.` };
        }
    }

    if (field.type === 'email') {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(String(value).trim())) {
            return { valid: false, error: `Please enter a valid email address for ${field.label}.` };
        }
    }

    if (field.type === 'phone') {
        const digits = String(value).replace(/[\s\-().+]/g, '');
        if (!/^\d{7,16}$/.test(digits)) {
            return { valid: false, error: `Please enter a valid phone number for ${field.label}.` };
        }
    }

    if (field.type === 'url') {
        const res = sanitizeSubmissionUrl(value);
        if (!res.valid) {
            return { valid: false, error: `Please enter a valid http/https URL for ${field.label}.` };
        }
    }

    if (field.type === 'number' || field.type === 'linear_scale' || field.type === 'rating') {
        const num = Number(value);
        if (Number.isNaN(num)) {
            return { valid: false, error: `${field.label} must be a valid number.` };
        }
        if (v.min !== null && v.min !== undefined && v.min !== '' && num < Number(v.min)) {
            return { valid: false, error: `${field.label} must be at least ${v.min}.` };
        }
        if (v.max !== null && v.max !== undefined && v.max !== '' && num > Number(v.max)) {
            return { valid: false, error: `${field.label} must be at most ${v.max}.` };
        }
    }

    if (field.type === 'file' && value && typeof value === 'object') {
        const maxMb = Number(v.maxFileSizeMb || 10);
        if (value.size && value.size > maxMb * 1024 * 1024) {
            return { valid: false, error: `File size exceeds the ${maxMb} MB limit.` };
        }
        if (Array.isArray(v.allowedExtensions) && v.allowedExtensions.length > 0 && value.name) {
            const lowerName = String(value.name).toLowerCase();
            const allowed = v.allowedExtensions.some((ext) => lowerName.endsWith(ext.toLowerCase()));
            if (!allowed) {
                return {
                    valid: false,
                    error: `Allowed file types: ${v.allowedExtensions.join(', ')}`
                };
            }
        }
    }

    return { valid: true, error: null };
}

export function validateSectionAnswers(section, answers = {}, allFieldsMap = null) {
    const visibleFields = getVisibleFieldsForSection(section, answers, allFieldsMap);
    const errors = {};
    let valid = true;

    for (const field of visibleFields) {
        const res = validateFieldValue(field, answers[field.id]);
        if (!res.valid) {
            errors[field.id] = res.error;
            valid = false;
        }
    }

    return { valid, errors };
}

export function evaluateFormAccess(form, userContext = {}, stats = {}, now = new Date(), options = {}) {
    if (!form) {
        return { allowed: false, reason: 'not_found', message: 'Form not found.' };
    }

    const isPreview = Boolean(options.isPreview);
    const customAdminRoles = Array.isArray(options.customAdminRoles) ? options.customAdminRoles : [];
    const userIsAdmin = Boolean(userContext?.isAuthenticated) && isAdminRole(userContext.role, customAdminRoles);

    const alreadySubmitted = Boolean(stats?.already_submitted);
    const userSubmissionCount = Number(stats?.user_submission_count ?? (alreadySubmitted ? 1 : 0));
    const existingSubmissionId = stats?.existing_submission_id || null;
    const existingAnswers = stats?.existing_answers && typeof stats.existing_answers === 'object' ? stats.existing_answers : {};
    const existingSubmittedAt = stats?.existing_submitted_at || null;
    const totalResponses = Number(stats?.total_responses || 0);
    const maxResponses = form.max_responses !== null && form.max_responses !== undefined && Number(form.max_responses) > 0
        ? Number(form.max_responses)
        : null;

    if (!isPreview) {
        if (form.status === 'draft') {
            return {
                allowed: false,
                reason: 'not_published',
                message: 'This form is currently in draft mode and has not been opened for responses yet.'
            };
        }
        if (form.status === 'closed' || form.status === 'archived') {
            return {
                allowed: false,
                reason: 'closed',
                message: 'This form has been closed by the organizer and is no longer accepting responses.'
            };
        }

        const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
        if (form.starts_at) {
            const startMs = new Date(form.starts_at).getTime();
            if (!Number.isNaN(startMs) && nowMs < startMs) {
                return {
                    allowed: false,
                    reason: 'scheduled_not_started',
                    startsAt: new Date(startMs).toISOString(),
                    endsAt: form.ends_at || null,
                    message: `This form has not opened yet. It is scheduled to open on ${new Date(startMs).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.`
                };
            }
        }
        if (form.ends_at) {
            const endMs = new Date(form.ends_at).getTime();
            if (!Number.isNaN(endMs) && nowMs > endMs) {
                return {
                    allowed: false,
                    reason: 'ended',
                    endsAt: new Date(endMs).toISOString(),
                    message: `The submission deadline for this form ended on ${new Date(endMs).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.`
                };
            }
        }

        const mode = String(form.access_mode || 'public').toLowerCase().trim();
        if (mode === 'authenticated') {
            if (!userContext?.isAuthenticated) {
                return {
                    allowed: false,
                    reason: 'login_required',
                    message: 'Please sign in to your ZDC account to access this form.'
                };
            }
        } else if (mode === 'roles') {
            if (!userContext?.isAuthenticated) {
                return {
                    allowed: false,
                    reason: 'login_required',
                    message: 'Sign in with an authorized account to access this form.'
                };
            }

            const allowedRoles = Array.isArray(form.allowed_roles)
                ? form.allowed_roles.map((r) => String(r).toLowerCase().trim())
                : [];
            const uRole = String(userContext.role || 'student').toLowerCase().trim();

            const matchesExplicitRole = allowedRoles.includes(uRole);
            const matchesAdminGroup = allowedRoles.includes('admin') && userIsAdmin;

            if (!matchesExplicitRole && !matchesAdminGroup) {
                return {
                    allowed: false,
                    reason: 'role_forbidden',
                    message: 'Your account role does not have permission to access this form.'
                };
            }
        }

        // If user already submitted and form is single_submission:
        // - If editing is allowed, let them edit their existing response even if max_responses is reached!
        // - If editing is NOT allowed, inform them clearly that they already submitted and editing is locked.
        if (form.single_submission && alreadySubmitted) {
            if (form.allow_edit_after_submit) {
                return {
                    allowed: true,
                    reason: 'already_submitted_editable',
                    canEditExisting: true,
                    canSubmitNew: false,
                    userSubmissionCount,
                    existingSubmissionId,
                    existingAnswers,
                    existingSubmittedAt,
                    message: 'You have already submitted a response to this form. You can review or edit your response below.'
                };
            }
            return {
                allowed: false,
                reason: 'already_submitted',
                canEditExisting: false,
                canSubmitNew: false,
                userSubmissionCount,
                existingSubmissionId,
                existingSubmittedAt,
                message: 'You have already submitted a response to this form. Only one response is permitted and editing is disabled.'
            };
        }

        // Check max responses cap for new submissions
        if (maxResponses !== null && totalResponses >= maxResponses) {
            // If user already submitted on a multi-submission form that allows editing, let them edit their last response
            if (alreadySubmitted && form.allow_edit_after_submit) {
                return {
                    allowed: true,
                    reason: 'already_submitted_editable',
                    canEditExisting: true,
                    canSubmitNew: false,
                    userSubmissionCount,
                    existingSubmissionId,
                    existingAnswers,
                    existingSubmittedAt,
                    totalResponses,
                    maxResponses,
                    message: 'This form has reached its maximum capacity for new responses, but you can still edit your previous submission.'
                };
            }
            return {
                allowed: false,
                reason: 'quota_reached',
                totalResponses,
                maxResponses,
                userSubmissionCount,
                message: `This form has reached its maximum capacity of ${maxResponses} responses and is no longer accepting new submissions.`
            };
        }
    }

    return {
        allowed: true,
        reason: 'ok',
        message: '',
        canEditExisting: Boolean(alreadySubmitted && form.allow_edit_after_submit),
        canSubmitNew: !form.single_submission || !alreadySubmitted,
        alreadySubmitted,
        userSubmissionCount,
        existingSubmissionId,
        existingAnswers,
        existingSubmittedAt,
        totalResponses,
        maxResponses
    };
}

export function validateFormDraft(draft) {
    const errors = [];
    const title = String(draft?.title ?? '').trim();
    if (title.length < 2) {
        errors.push('Form title must be at least 2 characters.');
    }

    const slug = sanitizeSlug(draft?.slug);
    if (!slug || slug.length < 2) {
        errors.push('Form URL slug must contain at least 2 alphanumeric characters.');
    }

    const schema = normalizeFormSchema(draft?.schema_json);
    if (schema.sections.length === 0) {
        errors.push('Form must include at least one section.');
    } else {
        const totalFields = schema.sections.reduce((acc, s) => acc + s.fields.length, 0);
        if (totalFields === 0) {
            errors.push('Form must contain at least one question field.');
        }
    }

    if (draft?.access_mode === 'roles') {
        const roles = Array.isArray(draft?.allowed_roles) ? draft.allowed_roles.filter(Boolean) : [];
        if (roles.length === 0) {
            errors.push('Select at least one allowed role when access mode is restricted by role.');
        }
    }

    if (draft?.starts_at && draft?.ends_at) {
        const sMs = new Date(draft.starts_at).getTime();
        const eMs = new Date(draft.ends_at).getTime();
        if (!Number.isNaN(sMs) && !Number.isNaN(eMs) && eMs <= sMs) {
            errors.push('Closing date must be after the opening date.');
        }
    }

    if (draft?.max_responses !== null && draft?.max_responses !== undefined && draft?.max_responses !== '') {
        if (Number(draft.max_responses) < 1 || Number.isNaN(Number(draft.max_responses))) {
            errors.push('Maximum responses limit must be a positive number.');
        }
    }

    return { valid: errors.length === 0, errors, slug, schema };
}

export function formatAnswerDisplay(field, rawValue) {
    if (rawValue === null || rawValue === undefined || rawValue === '') return '—';
    if (Array.isArray(rawValue)) {
        return rawValue.length > 0 ? rawValue.join(', ') : '—';
    }
    if (field?.type === 'file' && typeof rawValue === 'object') {
        return rawValue.name || rawValue.url || 'Attachment';
    }
    if (typeof rawValue === 'object') {
        return JSON.stringify(rawValue);
    }
    return String(rawValue);
}

export function filterSubmissions(submissions = [], query = {}) {
    const search = String(query.search ?? '').trim().toLowerCase();
    const reviewStatus = query.reviewStatus || 'all';
    const roleFilter = query.role || 'all';
    const dateFrom = query.dateFrom ? new Date(query.dateFrom).getTime() : null;
    const dateTo = query.dateTo ? new Date(`${query.dateTo}T23:59:59.999Z`).getTime() : null;
    const fieldFilter = query.fieldFilter && query.fieldFilter.fieldId && query.fieldFilter.value !== ''
        ? query.fieldFilter
        : null;

    return submissions.filter((sub) => {
        if (reviewStatus !== 'all' && (sub.review_status || 'pending') !== reviewStatus) {
            return false;
        }
        if (roleFilter !== 'all') {
            const subRole = String(sub.respondent_role || 'guest').toLowerCase().trim();
            if (roleFilter === 'admin') {
                if (!isAdminRole(subRole)) return false;
            } else if (subRole !== roleFilter) {
                return false;
            }
        }
        if (dateFrom && !Number.isNaN(dateFrom)) {
            const subMs = new Date(sub.submitted_at).getTime();
            if (subMs < dateFrom) return false;
        }
        if (dateTo && !Number.isNaN(dateTo)) {
            const subMs = new Date(sub.submitted_at).getTime();
            if (subMs > dateTo) return false;
        }
        if (fieldFilter) {
            const ans = sub.answers_json?.[fieldFilter.fieldId];
            const needle = String(fieldFilter.value).trim().toLowerCase();
            if (Array.isArray(ans)) {
                if (!ans.some((v) => String(v).toLowerCase().includes(needle))) return false;
            } else if (!String(ans ?? '').toLowerCase().includes(needle)) {
                return false;
            }
        }
        if (search) {
            const parts = [
                sub.respondent_name,
                sub.respondent_email,
                sub.respondent_role,
                sub.review_status,
                sub.review_notes,
                ...Object.values(sub.answers_json || {}).map((v) =>
                    Array.isArray(v) ? v.join(' ') : typeof v === 'object' && v ? (v.name || v.url || '') : String(v ?? '')
                )
            ];
            const hay = parts.join(' ').toLowerCase();
            if (!hay.includes(search)) return false;
        }
        return true;
    });
}

export function computeQuestionAnalytics(form, submissions = []) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const totalResponses = submissions.length;

    const statusCounts = { pending: 0, accepted: 0, rejected: 0 };
    submissions.forEach((s) => {
        const st = s.review_status || 'pending';
        if (statusCounts[st] !== undefined) statusCounts[st] += 1;
    });

    const questions = fields.map((field) => {
        let answeredCount = 0;
        const counts = {};
        const numericValues = [];
        const samples = [];

        submissions.forEach((sub) => {
            const val = sub.answers_json?.[field.id];
            const empty =
                val === null ||
                val === undefined ||
                val === '' ||
                (Array.isArray(val) && val.length === 0);
            if (empty) return;

            answeredCount += 1;
            if (field.type === 'radio' || field.type === 'select') {
                const key = String(val);
                counts[key] = (counts[key] || 0) + 1;
            } else if (field.type === 'checkbox') {
                const arr = Array.isArray(val) ? val : [val];
                arr.forEach((item) => {
                    const key = String(item);
                    counts[key] = (counts[key] || 0) + 1;
                });
            } else if (field.type === 'linear_scale' || field.type === 'rating' || field.type === 'number') {
                const num = Number(val);
                if (!Number.isNaN(num)) {
                    numericValues.push(num);
                    const key = String(num);
                    counts[key] = (counts[key] || 0) + 1;
                }
            } else {
                if (samples.length < 5) {
                    samples.push(formatAnswerDisplay(field, val));
                }
            }
        });

        const avg =
            numericValues.length > 0
                ? Number((numericValues.reduce((a, b) => a + b, 0) / numericValues.length).toFixed(2))
                : null;

        return {
            fieldId: field.id,
            label: field.label,
            type: field.type,
            answeredCount,
            counts,
            average: avg,
            min: numericValues.length > 0 ? Math.min(...numericValues) : null,
            max: numericValues.length > 0 ? Math.max(...numericValues) : null,
            samples
        };
    });

    return {
        totalResponses,
        statusCounts,
        questions
    };
}

export function sanitizeCsvCell(rawValue) {
    const str = String(rawValue ?? '');
    const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
    const safe = needsFormulaGuard ? `'${str}` : str;
    const escaped = safe.replace(/"/g, '""');
    return `"${escaped}"`;
}

export function resolveSubmissionContact(form, submission = {}) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const answers = submission?.answers_json || {};
    const fieldMapById = {};
    const fieldMapByLabel = {};
    const fieldMapByLowerLabel = {};

    fields.forEach((f) => {
        const rawVal = answers[f.id];
        let display = '';
        if (f.type === 'file' && rawVal && typeof rawVal === 'object') {
            display = rawVal.url || rawVal.name || '';
        } else {
            const fmt = formatAnswerDisplay(f, rawVal);
            display = fmt === '—' ? '' : fmt;
        }
        fieldMapById[f.id] = display;
        if (f.label) {
            fieldMapByLabel[f.label] = display;
            fieldMapByLowerLabel[String(f.label).trim().toLowerCase()] = display;
        }
    });

    let name = String(submission?.respondent_name || '').trim();
    if (!name || name.toLowerCase() === 'guest') {
        const exactNameField = fields.find(
            (f) =>
                /^(full\s*name|name|student\s*name|your\s*name|applicant\s*name|الاسم|اسم\s*الطالب|الاسم\s*بالكامل)/i.test(
                    String(f.label || '').trim()
                ) && fieldMapById[f.id]
        );
        const partialNameField =
            exactNameField ||
            fields.find(
                (f) =>
                    /(name|الاسم|اسم)/i.test(String(f.label || '')) &&
                    f.type !== 'file' &&
                    f.type !== 'email' &&
                    fieldMapById[f.id]
            );
        if (partialNameField && fieldMapById[partialNameField.id]) {
            name = fieldMapById[partialNameField.id];
        }
    }
    if (!name) name = 'Guest';

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    let email = String(submission?.respondent_email || '').trim();
    if (!emailRegex.test(email)) {
        const emailField =
            fields.find((f) => f.type === 'email' && emailRegex.test(String(fieldMapById[f.id] || '').trim())) ||
            fields.find(
                (f) =>
                    /(email|e-mail|بريد|ايميل|إيميل)/i.test(String(f.label || '')) &&
                    emailRegex.test(String(fieldMapById[f.id] || '').trim())
            );
        if (emailField) {
            email = String(fieldMapById[emailField.id]).trim();
        }
    }

    let phone = '';
    const phoneField =
        fields.find((f) => (f.type === 'phone' || f.type === 'tel') && fieldMapById[f.id]) ||
        fields.find((f) => /(phone|mobile|whatsapp|tel\b|contact\s*number|رقم|تليفون|هاتف|موبايل|جوال|واتس)/i.test(String(f.label || '')) && fieldMapById[f.id]) ||
        fields.find((f) => !['email', 'url', 'file', 'date', 'time', 'rating', 'linear_scale'].includes(f.type) && looksLikePhoneAnswer(fieldMapById[f.id]));
    if (phoneField) {
        phone = String(fieldMapById[phoneField.id]).trim();
    }
    const whatsappPhone = normalizeWhatsAppPhone(phone);

    return {
        name,
        email,
        phone,
        whatsappPhone,
        role: submission?.respondent_role || 'guest',
        status: submission?.review_status || 'pending',
        submittedAt: submission?.submitted_at || '',
        reviewNotes: submission?.review_notes || '',
        fieldMapById,
        fieldMapByLabel,
        fieldMapByLowerLabel
    };
}

function normalizeArabicNumerals(str = '') {
    return String(str ?? '')
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function looksLikePhoneAnswer(val = '') {
    const raw = normalizeArabicNumerals(val).trim();
    if (!raw || raw.length < 9 || raw.length > 22) return false;
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(raw)) return false; // ISO date
    if (!/^[\s+()\-./\d]+$/.test(raw)) return false;
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
}

export function normalizeWhatsAppPhone(rawPhone = '', defaultCountryCode = '20') {
    const converted = normalizeArabicNumerals(rawPhone).trim();
    if (!converted) return '';
    // Strip formatting characters, spaces, and directional markers
    let cleaned = converted.replace(/[\s\-().\u200e\u200f\u202a-\u202e/]/g, '');
    if (cleaned.startsWith('+')) {
        cleaned = cleaned.slice(1);
    } else if (cleaned.startsWith('00')) {
        cleaned = cleaned.slice(2);
    }
    let digits = cleaned.replace(/\D/g, '');
    if (!digits) return '';

    const cc = String(defaultCountryCode || '20').replace(/\D/g, '') || '20';

    // Handle common "+20 010..." typo -> "2010..."
    if (cc && digits.startsWith(`${cc}0`) && digits.length >= cc.length + 9 && digits.length <= cc.length + 11) {
        digits = cc + digits.slice(cc.length + 1);
    } else if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 12) {
        digits = cc + digits.slice(1);
    } else if (cc === '20' && digits.length === 10 && /^1[0125]\d{8}$/.test(digits)) {
        digits = `20${digits}`;
    }

    if (digits.length < 8 || digits.length > 15) return '';
    return digits;
}

export function buildWhatsAppDirectUrl(rawPhone = '', messageText = '', defaultCountryCode = '20') {
    const digits = normalizeWhatsAppPhone(rawPhone, defaultCountryCode);
    if (!digits) return '';
    const msg = String(messageText ?? '').trim();
    if (!msg) return `https://wa.me/${digits}`;
    return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

export function formatSubmissionForCopy(form, submission, options = {}) {
    if (!submission) return '';
    const includeFormHeader = options.includeFormHeader !== false;
    const contact = resolveSubmissionContact(form, submission);
    const fields = getAllFieldsFromSchema(form?.schema_json);

    const lines = [];
    if (includeFormHeader && form?.title) {
        lines.push(`Form: ${form.title}`);
    }
    lines.push(`Respondent: ${contact.name || 'Guest'}`);
    if (contact.email) lines.push(`Email: ${contact.email}`);
    if (contact.phone) lines.push(`Phone: ${contact.phone}`);
    lines.push(`Role: ${contact.role || 'guest'}`);
    lines.push(`Status: ${String(contact.status || 'pending').toUpperCase()}`);
    if (submission.submitted_at) {
        const dt = new Date(submission.submitted_at);
        const formatted = Number.isNaN(dt.getTime())
            ? String(submission.submitted_at)
            : dt.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
        lines.push(`Submitted: ${formatted}`);
    }
    if (submission.id) {
        lines.push(`Submission ID: ${submission.id}`);
    }

    if (fields.length > 0) {
        lines.push('----------------------------------------');
        fields.forEach((f) => {
            const rawVal = submission.answers_json?.[f.id];
            const val = f.type === 'file' && rawVal && typeof rawVal === 'object'
                ? (rawVal.url || rawVal.name || '—')
                : formatAnswerDisplay(f, rawVal);
            const label = f.label || f.id;
            if (String(val).includes('\n')) {
                lines.push(`${label}:\n  ${String(val).replace(/\n/g, '\n  ')}`);
            } else {
                lines.push(`${label}: ${val}`);
            }
        });
    }

    if (submission.review_notes && String(submission.review_notes).trim()) {
        lines.push('----------------------------------------');
        lines.push(`Reviewer Notes: ${String(submission.review_notes).trim()}`);
    }

    return lines.join('\n');
}

export function formatMultipleSubmissionsForCopy(form, submissions = [], options = {}) {
    if (!Array.isArray(submissions) || submissions.length === 0) return '';
    if (submissions.length === 1) {
        return formatSubmissionForCopy(form, submissions[0], { ...options, includeFormHeader: true });
    }
    const header = [
        `Form: ${form?.title || 'ZDC Form'}`,
        `Selected Responses: ${submissions.length}`,
        '========================================'
    ].join('\n');

    const blocks = submissions.map((sub, idx) => {
        const body = formatSubmissionForCopy(form, sub, { ...options, includeFormHeader: false });
        return `#${idx + 1}\n${body}`;
    });

    return `${header}\n\n${blocks.join('\n\n========================================\n\n')}`;
}

export function getAvailableExportColumns(form) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const metaColumns = [
        { key: 'meta:id', label: 'Submission ID', category: 'meta', defaultSelected: true },
        { key: 'meta:submitted_at', label: 'Submitted At', category: 'meta', defaultSelected: true },
        { key: 'meta:respondent_name', label: 'Respondent Name', category: 'meta', defaultSelected: true },
        { key: 'meta:respondent_email', label: 'Respondent Email', category: 'meta', defaultSelected: true },
        { key: 'meta:respondent_role', label: 'Respondent Role', category: 'meta', defaultSelected: true },
        { key: 'meta:review_status', label: 'Review Status', category: 'meta', defaultSelected: true },
        { key: 'meta:review_notes', label: 'Review Notes', category: 'meta', defaultSelected: true }
    ];
    const questionColumns = fields.map((f) => ({
        key: `field:${f.id}`,
        fieldId: f.id,
        label: f.label || f.id,
        type: f.type,
        category: 'question',
        defaultSelected: true
    }));
    return [...metaColumns, ...questionColumns];
}

export function buildExportDataset(form, submissions = [], options = {}) {
    const allColumns = getAvailableExportColumns(form);
    const columnMap = new Map(allColumns.map((col) => [col.key, col]));

    let activeColumns = allColumns;
    if (Array.isArray(options?.selectedColumnKeys)) {
        const picked = options.selectedColumnKeys
            .map((key) => columnMap.get(key))
            .filter(Boolean);
        activeColumns = picked;
    }

    const headers = activeColumns.map((col) => col.label);
    const columnKeys = activeColumns.map((col) => col.key);

    const rows = submissions.map((sub) => {
        const contact = resolveSubmissionContact(form, sub);
        return activeColumns.map((col) => {
            switch (col.key) {
                case 'meta:id':
                    return sub.id || '';
                case 'meta:submitted_at':
                    return sub.submitted_at ? new Date(sub.submitted_at).toISOString() : '';
                case 'meta:respondent_name':
                    return contact.name || 'Guest';
                case 'meta:respondent_email':
                    return contact.email || '';
                case 'meta:respondent_role':
                    return sub.respondent_role || 'guest';
                case 'meta:review_status':
                    return sub.review_status || 'pending';
                case 'meta:review_notes':
                    return sub.review_notes || '';
                default: {
                    if (col.fieldId) {
                        return contact.fieldMapById[col.fieldId] ?? '';
                    }
                    return '';
                }
            }
        });
    });

    const csvLines = [
        headers.map(sanitizeCsvCell).join(','),
        ...rows.map((r) => r.map(sanitizeCsvCell).join(','))
    ];
    const csvWithBom = '\uFEFF' + csvLines.join('\r\n');

    return { headers, rows, csvWithBom, columnKeys };
}

export function getEmailMergeTags(form) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const systemTags = [
        { tag: '{{name}}', token: 'name', label: 'Respondent Name', category: 'system' },
        { tag: '{{email}}', token: 'email', label: 'Respondent Email', category: 'system' },
        { tag: '{{phone}}', token: 'phone', label: 'Respondent Phone', category: 'system' },
        { tag: '{{form_title}}', token: 'form_title', label: 'Form Title', category: 'system' },
        { tag: '{{status}}', token: 'status', label: 'Review Status', category: 'system' },
        { tag: '{{submitted_at}}', token: 'submitted_at', label: 'Submission Date', category: 'system' },
        { tag: '{{review_notes}}', token: 'review_notes', label: 'Review Notes', category: 'system' }
    ];
    const questionTags = fields.map((f) => ({
        tag: `{{${f.label}}}`,
        token: f.label,
        fieldId: f.id,
        label: f.label,
        category: 'question'
    }));
    return [...systemTags, ...questionTags];
}

export function interpolateEmailTemplate(templateStr = '', form = {}, submission = {}) {
    const raw = String(templateStr ?? '');
    if (!raw) return '';
    const contact = resolveSubmissionContact(form, submission);

    return raw.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, rawToken) => {
        const token = String(rawToken || '').trim();
        const lower = token.toLowerCase();

        if (lower === 'name' || lower === 'respondent_name') return contact.name || 'Applicant';
        if (lower === 'email' || lower === 'respondent_email') return contact.email || '';
        if (lower === 'phone' || lower === 'respondent_phone') return contact.phone || '';
        if (lower === 'form_title' || lower === 'form') return form?.title || 'ZDC Form';
        if (lower === 'status' || lower === 'review_status') return String(contact.status || 'pending').toUpperCase();
        if (lower === 'submitted_at' || lower === 'date') {
            if (!contact.submittedAt) return '';
            const dt = new Date(contact.submittedAt);
            return Number.isNaN(dt.getTime())
                ? String(contact.submittedAt)
                : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
        if (lower === 'review_notes' || lower === 'notes') return contact.reviewNotes || '';

        if (Object.prototype.hasOwnProperty.call(contact.fieldMapById, token)) {
            return contact.fieldMapById[token] || '';
        }
        if (Object.prototype.hasOwnProperty.call(contact.fieldMapByLowerLabel, lower)) {
            return contact.fieldMapByLowerLabel[lower] || '';
        }
        return '';
    });
}

function escapeEmailHtml(str = '') {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function buildZdcBrandedEmailHtml(options = {}) {
    const {
        form = {},
        submission = {},
        subject = '',
        badgeText = '',
        heading = '',
        bodyText = '',
        ctaLabel = '',
        ctaUrl = '',
        includeSummaryBox = true,
        summaryFieldIds = null,
        footerNote = '',
        siteOrigin = 'https://zdc-org.github.io'
    } = options;

    const contact = resolveSubmissionContact(form, submission);
    const fields = getAllFieldsFromSchema(form?.schema_json);

    const resolvedSubject = interpolateEmailTemplate(subject || `Update regarding ${form?.title || 'ZDC Form'}`, form, submission);
    const resolvedBadge = interpolateEmailTemplate(badgeText, form, submission).trim();
    const resolvedHeading = interpolateEmailTemplate(heading || `Hello {{name}},`, form, submission).trim();
    const resolvedBodyRaw = interpolateEmailTemplate(bodyText, form, submission).trim();
    const resolvedCtaLabel = interpolateEmailTemplate(ctaLabel, form, submission).trim();
    const resolvedCtaUrl = interpolateEmailTemplate(ctaUrl, form, submission).trim();
    const resolvedFooterNote = interpolateEmailTemplate(footerNote, form, submission).trim();

    const paragraphs = resolvedBodyRaw
        ? resolvedBodyRaw
              .split(/\n{2,}/)
              .map((para) => {
                  const lines = para
                      .split('\n')
                      .map((l) => escapeEmailHtml(l))
                      .join('<br />');
                  return `<p style="margin:0 0 18px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.7;color:#A09D96;">${lines}</p>`;
              })
              .join('')
        : '';

    let summaryRowsHtml = '';
    const summaryPlainTextLines = [];
    if (includeSummaryBox) {
        const chosenFields = Array.isArray(summaryFieldIds)
            ? fields.filter((f) => summaryFieldIds.includes(f.id))
            : fields;

        const nonEmptyEntries = chosenFields
            .map((f) => ({
                label: f.label || f.id,
                value: contact.fieldMapById[f.id] || ''
            }))
            .filter((entry) => entry.value !== '');

        if (nonEmptyEntries.length > 0) {
            const trs = nonEmptyEntries
                .map((entry, idx) => {
                    summaryPlainTextLines.push(`${entry.label}: ${entry.value}`);
                    const borderBottom = idx < nonEmptyEntries.length - 1 ? 'border-bottom:1px solid #2A2A2A;' : '';
                    return `<tr>
                        <td style="padding:10px 14px;${borderBottom}font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:#78756F;text-transform:uppercase;letter-spacing:0.05em;width:38%;vertical-align:top;">
                            ${escapeEmailHtml(entry.label)}
                        </td>
                        <td style="padding:10px 14px;${borderBottom}font-family:'JetBrains Mono','Courier New',monospace,sans-serif;font-size:13px;font-weight:600;color:#EFECE6;vertical-align:top;word-break:break-word;">
                            ${escapeEmailHtml(entry.value)}
                        </td>
                    </tr>`;
                })
                .join('');

            summaryRowsHtml = `
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;background-color:#222222;border:1px solid #2E2E2E;border-radius:10px;overflow:hidden;">
                <tr>
                    <td colspan="2" style="padding:10px 14px;background-color:#1A1A1A;border-bottom:1px solid #2E2E2E;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#A09D96;">
                        Recorded Submission Details
                    </td>
                </tr>
                ${trs}
            </table>`;
        }
    }

    const badgeHtml = resolvedBadge
        ? `<div style="margin-bottom:18px;">
            <span style="display:inline-block;padding:5px 12px;background-color:#222222;border:1px solid #2E2E2E;border-radius:6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#EFECE6;">
                ${escapeEmailHtml(resolvedBadge)}
            </span>
        </div>`
        : '';

    const ctaHtml =
        resolvedCtaLabel && resolvedCtaUrl
            ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 10px 0;">
                <tr>
                    <td align="center" bgcolor="#EFECE6" style="border-radius:8px;">
                        <a href="${escapeEmailHtml(resolvedCtaUrl)}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:700;color:#0D0D0D;text-decoration:none;letter-spacing:0.01em;border-radius:8px;background-color:#EFECE6;border:1px solid #EFECE6;">
                            ${escapeEmailHtml(resolvedCtaLabel)} &rarr;
                        </a>
                    </td>
                </tr>
            </table>`
            : '';

    const footerNoteHtml = resolvedFooterNote
        ? `<p style="margin:18px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#6E6B65;">${escapeEmailHtml(resolvedFooterNote)}</p>`
        : '';

    const logoOrigin = String(siteOrigin || 'https://zdc-org.github.io').replace(/\/+$/, '');
    const logoUrl = `${logoOrigin}/assets/icons/zdc-icon-192.png`;
    const formTitleText = String(form?.title || '').trim();
    const formTitleHtml = formTitleText
        ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid #222222;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:500;color:#A09D96;line-height:1.45;word-break:break-word;">
                ${escapeEmailHtml(formTitleText)}
              </div>`
        : '';

    const html = `<!DOCTYPE html>
<html lang="en" dir="auto">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark light" />
  <title>${escapeEmailHtml(resolvedSubject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0D0D0D;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#0D0D0D;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#161616;border:1px solid #2E2E2E;border-radius:14px;overflow:hidden;">
          <tr>
            <td align="center" style="padding:28px 24px 22px 24px;border-bottom:1px solid #242424;background-color:#121212;text-align:center;">
              <img src="${escapeEmailHtml(logoUrl)}" alt="ZDC" width="56" height="56" style="display:block;width:56px;height:56px;margin:0 auto 12px auto;border-radius:12px;border:1px solid #2E2E2E;background-color:#0D0D0D;" />
              <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:800;letter-spacing:0.06em;color:#EFECE6;line-height:1.2;">
                ZDC
              </div>
              <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:10px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:#8E8E8E;margin-top:4px;line-height:1.4;">
                ZAGAZIG DIGITAL COMMUNITY
              </div>
              ${formTitleHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 24px 26px 24px;" dir="auto">
              ${badgeHtml}
              <h1 style="margin:0 0 14px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:21px;font-weight:700;line-height:1.35;letter-spacing:-0.015em;color:#EFECE6;">
                ${escapeEmailHtml(resolvedHeading)}
              </h1>
              ${paragraphs}
              ${summaryRowsHtml}
              ${ctaHtml}
              ${footerNoteHtml}
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 24px;background-color:#111111;border-top:1px solid #242424;text-align:center;">
              <p style="margin:0 0 4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:600;color:#A09D96;">
                Zagazig Digital Community (ZDC)
              </p>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:1.6;color:#6E6B65;">
                Faculty of Engineering, Zagazig University &bull; IC Design &amp; Digital Electronics Community
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const plainTextParts = [
        resolvedHeading,
        '',
        resolvedBodyRaw,
        summaryPlainTextLines.length ? '\n--- Recorded Submission Details ---\n' + summaryPlainTextLines.join('\n') : '',
        resolvedCtaLabel && resolvedCtaUrl ? `\n${resolvedCtaLabel}: ${resolvedCtaUrl}` : '',
        resolvedFooterNote ? `\n${resolvedFooterNote}` : '',
        '\n--\nZagazig Digital Community (ZDC)'
    ].filter(Boolean);

    return {
        subject: resolvedSubject,
        html,
        plainText: plainTextParts.join('\n'),
        recipientName: contact.name,
        recipientEmail: contact.email,
        contact
    };
}

