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
    { id: 'contains', label: 'Contains' },
    { id: 'not_contains', label: 'Does not contain' },
    { id: 'is_empty', label: 'Is empty' },
    { id: 'not_empty', label: 'Is not empty' },
    { id: 'greater_than', label: 'Greater than' },
    { id: 'less_than', label: 'Less than' }
];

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

export function createDefaultField(type = 'short_text', index = 0) {
    const meta = FIELD_TYPES.find((f) => f.type === type) || FIELD_TYPES[0];
    const field = {
        id: generateId('fld'),
        type: meta.type,
        label: `${meta.label} ${index + 1}`,
        placeholder: '',
        help_text: '',
        required: false,
        options: meta.hasOptions ? ['Option 1', 'Option 2'] : [],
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
            sections: [firstSection]
        }
    };
}

export function normalizeFormSchema(rawSchema) {
    const sectionsRaw = Array.isArray(rawSchema?.sections) ? rawSchema.sections : [];
    const sections = sectionsRaw.map((sec, sIdx) => {
        const fieldsRaw = Array.isArray(sec?.fields) ? sec.fields : [];
        const fields = fieldsRaw.map((fld, fIdx) => {
            const validType = FIELD_TYPES.some((t) => t.type === fld?.type) ? fld.type : 'short_text';
            const meta = FIELD_TYPES.find((t) => t.type === validType);
            const rawOptions = Array.isArray(fld?.options) ? fld.options : [];
            const options = meta.hasOptions
                ? rawOptions.map((o) => String(o ?? '').trim()).filter(Boolean)
                : [];
            if (meta.hasOptions && options.length === 0) {
                options.push('Option 1');
            }
            const rawRules = Array.isArray(fld?.conditional_logic?.rules) ? fld.conditional_logic.rules : [];
            return {
                id: String(fld?.id || generateId('fld')),
                type: validType,
                label: String(fld?.label ?? `Question ${fIdx + 1}`).trim() || `Question ${fIdx + 1}`,
                placeholder: String(fld?.placeholder ?? ''),
                help_text: String(fld?.help_text ?? ''),
                required: Boolean(fld?.required),
                options,
                validation: {
                    minLength: fld?.validation?.minLength ?? null,
                    maxLength: fld?.validation?.maxLength ?? null,
                    min: fld?.validation?.min ?? (validType === 'linear_scale' ? 1 : null),
                    max: fld?.validation?.max ?? (validType === 'linear_scale' ? 5 : validType === 'rating' ? 5 : null),
                    minLabel: String(fld?.validation?.minLabel ?? (validType === 'linear_scale' ? 'Low' : '')),
                    maxLabel: String(fld?.validation?.maxLabel ?? (validType === 'linear_scale' ? 'High' : '')),
                    maxFileSizeMb: fld?.validation?.maxFileSizeMb ?? (validType === 'file' ? 10 : null),
                    allowedExtensions: Array.isArray(fld?.validation?.allowedExtensions)
                        ? fld.validation.allowedExtensions.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
                        : (validType === 'file' ? ['.pdf', '.png', '.jpg', '.jpeg', '.zip', '.docx'] : [])
                },
                conditional_logic: {
                    enabled: Boolean(fld?.conditional_logic?.enabled) && rawRules.length > 0,
                    match: fld?.conditional_logic?.match === 'any' ? 'any' : 'all',
                    rules: rawRules
                        .filter((r) => r && r.fieldId && r.operator)
                        .map((r) => ({
                            fieldId: String(r.fieldId),
                            operator: String(r.operator),
                            value: r.value ?? ''
                        }))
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

    return { sections };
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

export function evaluateConditionRule(rule, answers = {}) {
    if (!rule || !rule.fieldId || !rule.operator) return true;
    const rawVal = answers[rule.fieldId];
    const target = rule.value ?? '';

    const isEmptyVal = (v) => {
        if (v === null || v === undefined) return true;
        if (Array.isArray(v)) return v.length === 0;
        if (typeof v === 'object') return Object.keys(v).length === 0;
        return String(v).trim() === '';
    };

    switch (rule.operator) {
        case 'is_empty':
            return isEmptyVal(rawVal);
        case 'not_empty':
            return !isEmptyVal(rawVal);
        case 'equals': {
            if (Array.isArray(rawVal)) {
                return rawVal.map((x) => String(x).trim().toLowerCase()).includes(String(target).trim().toLowerCase());
            }
            return String(rawVal ?? '').trim().toLowerCase() === String(target).trim().toLowerCase();
        }
        case 'not_equals': {
            if (Array.isArray(rawVal)) {
                return !rawVal.map((x) => String(x).trim().toLowerCase()).includes(String(target).trim().toLowerCase());
            }
            return String(rawVal ?? '').trim().toLowerCase() !== String(target).trim().toLowerCase();
        }
        case 'contains': {
            const hay = Array.isArray(rawVal) ? rawVal.join(' ') : String(rawVal ?? '');
            return hay.toLowerCase().includes(String(target).trim().toLowerCase());
        }
        case 'not_contains': {
            const hay = Array.isArray(rawVal) ? rawVal.join(' ') : String(rawVal ?? '');
            return !hay.toLowerCase().includes(String(target).trim().toLowerCase());
        }
        case 'greater_than': {
            const a = Number(rawVal);
            const b = Number(target);
            return !Number.isNaN(a) && !Number.isNaN(b) && a > b;
        }
        case 'less_than': {
            const a = Number(rawVal);
            const b = Number(target);
            return !Number.isNaN(a) && !Number.isNaN(b) && a < b;
        }
        default:
            return true;
    }
}

export function isFieldVisible(field, answers = {}) {
    const logic = field?.conditional_logic;
    if (!logic || !logic.enabled || !Array.isArray(logic.rules) || logic.rules.length === 0) {
        return true;
    }
    if (logic.match === 'any') {
        return logic.rules.some((rule) => evaluateConditionRule(rule, answers));
    }
    return logic.rules.every((rule) => evaluateConditionRule(rule, answers));
}

export function getVisibleFieldsForSection(section, answers = {}) {
    const fields = Array.isArray(section?.fields) ? section.fields : [];
    return fields.filter((fld) => isFieldVisible(fld, answers));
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

export function validateSectionAnswers(section, answers = {}) {
    const visibleFields = getVisibleFieldsForSection(section, answers);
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

    if (!isPreview) {
        if (form.status === 'draft') {
            return {
                allowed: false,
                reason: 'not_published',
                message: 'This form is currently in draft mode and is not accepting responses.'
            };
        }
        if (form.status === 'closed' || form.status === 'archived') {
            return {
                allowed: false,
                reason: 'closed',
                message: 'This form is closed and no longer accepts responses.'
            };
        }

        const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
        if (form.starts_at) {
            const startMs = new Date(form.starts_at).getTime();
            if (!Number.isNaN(startMs) && nowMs < startMs) {
                return {
                    allowed: false,
                    reason: 'scheduled_not_started',
                    message: `This form opens on ${new Date(startMs).toLocaleString('en-US')}.`
                };
            }
        }
        if (form.ends_at) {
            const endMs = new Date(form.ends_at).getTime();
            if (!Number.isNaN(endMs) && nowMs > endMs) {
                return {
                    allowed: false,
                    reason: 'ended',
                    message: 'The submission window for this form has ended.'
                };
            }
        }

        if (form.max_responses !== null && form.max_responses !== undefined && Number(form.max_responses) > 0) {
            const total = Number(stats?.total_responses || 0);
            if (total >= Number(form.max_responses)) {
                return {
                    allowed: false,
                    reason: 'quota_reached',
                    message: 'This form has reached its maximum number of responses.'
                };
            }
        }

        const mode = form.access_mode || 'public';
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

        if (form.single_submission && stats?.already_submitted && !form.allow_edit_after_submit) {
            return {
                allowed: false,
                reason: 'already_submitted',
                message: 'You have already submitted a response to this form.'
            };
        }
    }

    return {
        allowed: true,
        reason: 'ok',
        message: '',
        existingSubmissionId: stats?.existing_submission_id || null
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

export function buildExportDataset(form, submissions = []) {
    const fields = getAllFieldsFromSchema(form?.schema_json);
    const headers = [
        'Submission ID',
        'Submitted At',
        'Respondent Name',
        'Respondent Email',
        'Respondent Role',
        'Review Status',
        'Review Notes',
        ...fields.map((f) => f.label)
    ];

    const rows = submissions.map((sub) => {
        const base = [
            sub.id || '',
            sub.submitted_at ? new Date(sub.submitted_at).toISOString() : '',
            sub.respondent_name || 'Guest',
            sub.respondent_email || '',
            sub.respondent_role || 'guest',
            sub.review_status || 'pending',
            sub.review_notes || ''
        ];
        const answers = fields.map((f) => {
            const val = sub.answers_json?.[f.id];
            if (f.type === 'file' && val && typeof val === 'object') {
                return val.url || val.name || '';
            }
            return formatAnswerDisplay(f, val) === '—' ? '' : formatAnswerDisplay(f, val);
        });
        return [...base, ...answers];
    });

    const csvLines = [
        headers.map(sanitizeCsvCell).join(','),
        ...rows.map((r) => r.map(sanitizeCsvCell).join(','))
    ];
    const csvWithBom = '\uFEFF' + csvLines.join('\r\n');

    return { headers, rows, csvWithBom };
}
