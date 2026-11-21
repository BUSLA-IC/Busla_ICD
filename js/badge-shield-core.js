/**
 * Pure ZDC Architectural Shield Generator (Zero DOM dependencies).
 * Produces 512x512 Dark Monochrome & Warm Off-White silicon-inspired shields
 * for all 30 User Ranks and 15 Squad/Team Ranks.
 */

export const STAGE_PALETTES = {
    1: {
        stage: 1,
        name: 'Carbon Slate',
        accent: '#8E8E8E',
        rimBright: '#B8B5AE',
        rimMid: '#6E6D6A',
        rimDark: '#2A2A2A',
        faceTop: '#202020',
        faceMid: '#141414',
        faceBot: '#0B0B0B',
        emblemLight: '#DCD9D2',
        emblemMid: '#9A9790',
        emblemDark: '#4D4C49',
        glow: 'rgba(142, 142, 142, 0.22)',
        plateBg: '#111111',
        plateText: '#D8D5CE'
    },
    2: {
        stage: 2,
        name: 'Brushed Pewter',
        accent: '#A8A49C',
        rimBright: '#D6D2C9',
        rimMid: '#8A867F',
        rimDark: '#333230',
        faceTop: '#242321',
        faceMid: '#161615',
        faceBot: '#0B0B0A',
        emblemLight: '#EAE7E0',
        emblemMid: '#B2AEA6',
        emblemDark: '#5B5955',
        glow: 'rgba(168, 164, 156, 0.26)',
        plateBg: '#121211',
        plateText: '#E8E5DE'
    },
    3: {
        stage: 3,
        name: 'Machined Silver',
        accent: '#C8C4BC',
        rimBright: '#ECE9E2',
        rimMid: '#ABA7A0',
        rimDark: '#3E3D3A',
        faceTop: '#272624',
        faceMid: '#171716',
        faceBot: '#0C0C0B',
        emblemLight: '#F7F5F0',
        emblemMid: '#CCC8C0',
        emblemDark: '#6A6762',
        glow: 'rgba(200, 196, 188, 0.30)',
        plateBg: '#131312',
        plateText: '#F2EFE9'
    },
    4: {
        stage: 4,
        name: 'Warm Ivory Obsidian',
        accent: '#EFECE6',
        rimBright: '#FFFFFF',
        rimMid: '#EFECE6',
        rimDark: '#6E6B64',
        faceTop: '#282623',
        faceMid: '#161513',
        faceBot: '#0B0B0A',
        emblemLight: '#FFFFFF',
        emblemMid: '#EFECE6',
        emblemDark: '#8A857C',
        glow: 'rgba(239, 236, 230, 0.36)',
        plateBg: '#EFECE6',
        plateText: '#0D0D0D'
    },
    5: {
        stage: 5,
        name: 'Radiant Platinum',
        accent: '#FFFFFF',
        rimBright: '#FFFFFF',
        rimMid: '#F5F2EC',
        rimDark: '#88847C',
        faceTop: '#2E2D2A',
        faceMid: '#191817',
        faceBot: '#0D0D0D',
        emblemLight: '#FFFFFF',
        emblemMid: '#F4F1EA',
        emblemDark: '#9E9A90',
        glow: 'rgba(255, 255, 255, 0.44)',
        plateBg: '#FFFFFF',
        plateText: '#0D0D0D'
    }
};

export function getStagePalette(stage) {
    const clamped = Math.min(5, Math.max(1, Number(stage) || 1));
    return STAGE_PALETTES[clamped];
}

export function getSubTierIndex(level, kind = 'user') {
    const lv = Math.max(1, Number(level) || 1);
    const perStage = kind === 'team' ? 3 : 6;
    return ((lv - 1) % perStage) + 1;
}

export function getRankVisualSpec(rank, kind = 'user') {
    const level = Math.max(1, Number(rank?.level) || 1);
    const stage = Math.min(5, Math.max(1, Number(rank?.stage) || 1));
    const subTier = getSubTierIndex(level, kind);
    const palette = getStagePalette(stage);
    const prefix = kind === 'team' ? 'SQ' : 'LV';
    const levelTag = `${prefix}.${String(level).padStart(2, '0')}`;
    const key = String(rank?.key || `${kind}_${level}`);

    return {
        level,
        stage,
        subTier,
        perStage: kind === 'team' ? 3 : 6,
        palette,
        levelTag,
        key,
        kind
    };
}

/**
 * Render distinct geometric architectural emblems centered around (256, 222) within ~140x140 area.
 */
function renderCentralEmblem(key, gradId, accent, strokeDark) {
    const f = `url(#${gradId})`;
    const s = strokeDark;

    switch (key) {
        // --- USER STAGE 1 (INITIATION) ---
        case 'recruit':
            return `
                <rect x="218" y="184" width="76" height="76" rx="12" fill="none" stroke="${f}" stroke-width="8"/>
                <rect x="238" y="204" width="36" height="36" rx="6" fill="${f}"/>
                <path d="M256 164 V184 M256 260 V280 M198 222 H218 M294 222 H314" stroke="${f}" stroke-width="6" stroke-linecap="round"/>
            `;
        case 'trainee':
            return `
                <path d="M204 246 L256 196 L308 246" fill="none" stroke="${f}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M218 272 L256 236 L294 272" fill="none" stroke="${f}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.8"/>
                <circle cx="256" cy="176" r="8" fill="${f}"/>
            `;
        case 'fighter':
            return `
                <path d="M210 266 L302 174 M302 266 L210 174" stroke="${f}" stroke-width="12" stroke-linecap="round"/>
                <polygon points="256,168 274,220 256,272 238,220" fill="${f}" stroke="${s}" stroke-width="4"/>
            `;
        case 'warrior':
            return `
                <path d="M256 164 L304 184 V228 C304 256 282 274 256 284 C230 274 208 256 208 228 V184 Z" fill="none" stroke="${f}" stroke-width="9"/>
                <path d="M256 178 V270 M222 218 H290" stroke="${f}" stroke-width="8" stroke-linecap="round"/>
                <circle cx="256" cy="218" r="14" fill="${f}" stroke="${s}" stroke-width="4"/>
            `;
        case 'elite':
            return `
                <polygon points="256,162 272,202 316,204 282,232 294,274 256,250 218,274 230,232 196,204 240,202" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="256" cy="222" r="14" fill="${s}"/>
                <circle cx="256" cy="222" r="6" fill="${accent}"/>
            `;
        case 'vanguard':
            return `
                <polygon points="256,154 302,256 256,232 210,256" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <path d="M256 232 V282 M234 268 L256 250 L278 268" stroke="${f}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
            `;

        // --- USER STAGE 2 (DISCIPLINE) ---
        case 'guardian':
            return `
                <polygon points="256,160 310,190 310,252 256,282 202,252 202,190" fill="none" stroke="${f}" stroke-width="9"/>
                <polygon points="256,184 288,202 288,240 256,258 224,240 224,202" fill="${f}"/>
                <rect x="247" y="206" width="18" height="30" rx="4" fill="${s}"/>
            `;
        case 'knight':
            return `
                <path d="M256 156 L298 188 L286 266 L256 284 L226 266 L214 188 Z" fill="${f}" stroke="${s}" stroke-width="4"/>
                <path d="M228 210 H284 M256 186 V264" stroke="${s}" stroke-width="9" stroke-linecap="round"/>
                <circle cx="256" cy="210" r="8" fill="${accent}"/>
            `;
        case 'commander':
            return `
                <path d="M196 244 L256 196 L316 244 M208 268 L256 228 L304 268" fill="none" stroke="${f}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
                <polygon points="256,154 264,174 286,174 268,186 274,206 256,194 238,206 244,186 226,174 248,174" fill="${f}"/>
            `;
        case 'captain':
            return `
                <circle cx="256" cy="220" r="50" fill="none" stroke="${f}" stroke-width="7"/>
                <polygon points="256,156 270,220 256,284 242,220" fill="${f}"/>
                <polygon points="192,220 256,206 320,220 256,234" fill="${f}" opacity="0.82"/>
                <circle cx="256" cy="220" r="10" fill="${s}" stroke="${accent}" stroke-width="4"/>
            `;
        case 'champion':
            return `
                <path d="M214 176 H298 V212 C298 242 280 258 256 262 C232 258 214 242 214 212 Z" fill="${f}"/>
                <path d="M214 190 H194 C194 214 202 226 218 230 M298 190 H318 C318 214 310 226 294 230" fill="none" stroke="${f}" stroke-width="8" stroke-linecap="round"/>
                <rect x="246" y="256" width="20" height="18" fill="${f}"/>
                <rect x="226" y="274" width="60" height="10" rx="4" fill="${f}"/>
                <polygon points="256,194 263,212 282,212 267,223 272,240 256,230 240,240 245,223 230,212 249,212" fill="${s}"/>
            `;
        case 'hero':
            return `
                <polygon points="256,152 272,196 318,192 286,222 318,252 272,248 256,292 240,248 194,252 226,222 194,192 240,196" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="256" cy="222" r="18" fill="${s}" stroke="${accent}" stroke-width="4"/>
            `;

        // --- USER STAGE 3 (DOMINION) ---
        case 'warlord':
            return `
                <path d="M256 154 V286" stroke="${f}" stroke-width="11" stroke-linecap="round"/>
                <path d="M256 184 C290 172 314 192 314 220 C314 248 290 264 256 254 C222 264 198 248 198 220 C198 192 222 172 256 184 Z" fill="${f}" stroke="${s}" stroke-width="5"/>
                <polygon points="256,196 270,220 256,244 242,220" fill="${s}"/>
            `;
        case 'conqueror':
            return `
                <circle cx="256" cy="222" r="54" fill="none" stroke="${f}" stroke-width="8"/>
                <ellipse cx="256" cy="222" rx="26" ry="54" fill="none" stroke="${f}" stroke-width="6"/>
                <path d="M202 222 H310 M212 194 H300 M212 250 H300" stroke="${f}" stroke-width="5"/>
                <polygon points="256,152 268,176 244,176" fill="${accent}"/>
            `;
        case 'overlord':
            return `
                <path d="M196 252 L212 184 L240 218 L256 164 L272 218 L300 184 L316 252 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <rect x="200" y="260" width="112" height="16" rx="5" fill="${f}"/>
                <circle cx="256" cy="228" r="10" fill="${s}"/>
            `;
        case 'high_general':
            return `
                <path d="M192 224 L256 174 L320 224 M200 252 L256 206 L312 252 M210 278 L256 240 L302 278" fill="none" stroke="${f}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
                <polygon points="256,148 268,166 256,184 244,166" fill="${accent}"/>
            `;
        case 'supreme':
            return `
                <circle cx="256" cy="222" r="28" fill="${f}"/>
                <g stroke="${f}" stroke-width="8" stroke-linecap="round">
                    <line x1="256" y1="154" x2="256" y2="180"/><line x1="256" y1="264" x2="256" y2="290"/>
                    <line x1="188" y1="222" x2="214" y2="222"/><line x1="298" y1="222" x2="324" y2="222"/>
                    <line x1="208" y1="174" x2="226" y2="192"/><line x1="286" y1="252" x2="304" y2="270"/>
                    <line x1="304" y1="174" x2="286" y2="192"/><line x1="226" y1="252" x2="208" y2="270"/>
                </g>
                <circle cx="256" cy="222" r="11" fill="${s}"/>
            `;
        case 'titan':
            return `
                <polygon points="188,274 236,184 260,224 282,166 324,274" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <polygon points="282,166 296,204 282,196 268,204" fill="${s}"/>
                <line x1="184" y1="284" x2="328" y2="284" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>
            `;

        // --- USER STAGE 4 (ROYALTY) ---
        case 'noble':
            return `
                <polygon points="256,158 314,220 256,286 198,220" fill="${f}" stroke="${s}" stroke-width="5"/>
                <polygon points="256,184 288,220 256,258 224,220" fill="${s}"/>
                <polygon points="256,198 274,220 256,242 238,220" fill="${accent}"/>
            `;
        case 'prince':
            return `
                <path d="M204 256 L216 192 L256 226 L296 192 L308 256 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <polygon points="256,158 268,186 256,204 244,186" fill="${accent}"/>
                <rect x="206" y="264" width="100" height="14" rx="4" fill="${f}"/>
            `;
        case 'king':
            return `
                <path d="M192 256 L204 180 L236 220 L256 164 L276 220 L308 180 L320 256 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <circle cx="204" cy="174" r="7" fill="${accent}"/><circle cx="256" cy="156" r="9" fill="${accent}"/><circle cx="308" cy="174" r="7" fill="${accent}"/>
                <rect x="196" y="264" width="120" height="16" rx="5" fill="${f}"/>
            `;
        case 'high_king':
            return `
                <path d="M190 254 L206 184 L238 222 L256 162 L274 222 L306 184 L322 254 Z" fill="${f}"/>
                <path d="M256 144 V166 M246 154 H266" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>
                <rect x="194" y="262" width="124" height="14" rx="4" fill="${f}"/>
                <polygon points="256,214 268,232 256,248 244,232" fill="${s}"/>
            `;
        case 'emperor':
            return `
                <circle cx="256" cy="222" r="56" fill="none" stroke="${f}" stroke-width="7" stroke-dasharray="18 8"/>
                <path d="M206 248 L218 192 L244 220 L256 176 L268 220 L294 192 L306 248 Z" fill="${f}"/>
                <rect x="210" y="254" width="92" height="12" rx="4" fill="${accent}"/>
            `;
        case 'supreme_emperor':
            return `
                <polygon points="256,150 322,222 256,292 190,222" fill="none" stroke="${f}" stroke-width="7"/>
                <path d="M206 244 L218 190 L244 218 L256 172 L268 218 L294 190 L306 244 Z" fill="${f}"/>
                <circle cx="256" cy="226" r="9" fill="${s}"/>
                <rect x="212" y="252" width="88" height="10" rx="3" fill="${accent}"/>
            `;

        // --- USER STAGE 5 (ASCENSION) ---
        case 'ascended':
            return `
                <path d="M256 148 L314 216 L288 216 L256 178 L224 216 L198 216 Z" fill="${f}"/>
                <path d="M256 190 L310 252 L284 252 L256 220 L228 252 L202 252 Z" fill="${f}" opacity="0.88"/>
                <path d="M256 232 L294 278 L272 278 L256 258 L240 278 L218 278 Z" fill="${accent}"/>
            `;
        case 'mythic':
            return `
                <path d="M256 276 C214 252 184 218 186 174 C214 188 232 204 244 224 L256 154 L268 224 C280 204 298 188 326 174 C328 218 298 252 256 276 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <polygon points="256,198 268,226 256,254 244,226" fill="${s}"/>
            `;
        case 'paragon':
            return `
                <polygon points="256,154 316,188 316,256 256,290 196,256 196,188" fill="none" stroke="${f}" stroke-width="8"/>
                <polygon points="256,154 316,188 256,222 196,188" fill="${f}"/>
                <polygon points="256,222 316,188 316,256 256,290" fill="${f}" opacity="0.58"/>
                <polygon points="256,222 196,188 196,256 256,290" fill="${f}" opacity="0.32"/>
                <circle cx="256" cy="222" r="10" fill="${s}" stroke="${accent}" stroke-width="4"/>
            `;
        case 'legend':
            return `
                <polygon points="256,150 276,200 328,204 288,236 300,286 256,258 212,286 224,236 184,204 236,200" fill="${f}"/>
                <circle cx="256" cy="222" r="24" fill="${s}" stroke="${accent}" stroke-width="5"/>
                <polygon points="256,206 266,222 256,238 246,222" fill="${accent}"/>
            `;
        case 'immortal':
            return `
                <path d="M214 222 C214 196 244 196 256 222 C268 248 298 248 298 222 C298 196 268 196 256 222 C244 248 214 248 214 222 Z" fill="none" stroke="${f}" stroke-width="14" stroke-linecap="round"/>
                <polygon points="256,152 268,180 256,192 244,180" fill="${accent}"/>
                <polygon points="256,292 268,264 256,252 244,264" fill="${accent}"/>
            `;
        case 'apex_sovereign':
            return `
                <circle cx="256" cy="222" r="58" fill="none" stroke="${f}" stroke-width="4" stroke-dasharray="10 6"/>
                <polygon points="256,144 274,198 332,198 286,232 304,286 256,254 208,286 226,232 180,198 238,198" fill="${f}"/>
                <polygon points="256,174 274,222 256,270 238,222" fill="${s}" stroke="${accent}" stroke-width="4"/>
                <circle cx="256" cy="222" r="9" fill="${accent}"/>
            `;

        // --- TEAM / SQUAD RANKS (LV 1–15) ---
        case 'group':
            return `
                <circle cx="256" cy="186" r="16" fill="${f}"/>
                <circle cx="218" cy="246" r="16" fill="${f}" opacity="0.85"/>
                <circle cx="294" cy="246" r="16" fill="${f}" opacity="0.85"/>
                <path d="M256 202 L226 236 M256 202 L286 236 M234 246 H278" stroke="${f}" stroke-width="6"/>
            `;
        case 'squad':
            return `
                <polygon points="256,166 308,256 204,256" fill="none" stroke="${f}" stroke-width="9" stroke-linejoin="round"/>
                <circle cx="256" cy="176" r="11" fill="${accent}"/>
                <circle cx="212" cy="252" r="11" fill="${f}"/><circle cx="300" cy="252" r="11" fill="${f}"/>
                <circle cx="256" cy="228" r="13" fill="${f}"/>
            `;
        case 'unit':
            return `
                <rect x="206" y="172" width="42" height="42" rx="6" fill="${f}"/>
                <rect x="264" y="172" width="42" height="42" rx="6" fill="${f}" opacity="0.82"/>
                <rect x="206" y="230" width="42" height="42" rx="6" fill="${f}" opacity="0.82"/>
                <rect x="264" y="230" width="42" height="42" rx="6" fill="${f}"/>
            `;
        case 'crew':
            return `
                <polygon points="256,160 314,220 256,280 198,220" fill="none" stroke="${f}" stroke-width="9"/>
                <rect x="234" y="198" width="44" height="44" rx="6" fill="${f}"/>
                <circle cx="256" cy="220" r="10" fill="${s}"/>
            `;
        case 'division':
            return `
                <rect x="198" y="176" width="24" height="92" rx="5" fill="${f}" opacity="0.85"/>
                <rect x="244" y="162" width="24" height="120" rx="5" fill="${f}"/>
                <rect x="290" y="176" width="24" height="92" rx="5" fill="${f}" opacity="0.85"/>
                <line x1="190" y1="222" x2="322" y2="222" stroke="${s}" stroke-width="7"/>
            `;
        case 'battalion':
            return `
                <path d="M204 176 H308 V226 C308 258 282 276 256 286 C230 276 204 258 204 226 Z" fill="none" stroke="${f}" stroke-width="8"/>
                <path d="M222 204 L256 184 L290 204 M222 232 L256 212 L290 232 M222 258 L256 238 L290 258" fill="none" stroke="${f}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
            `;
        case 'legion':
            return `
                <path d="M256 154 V288 M212 184 H300" stroke="${f}" stroke-width="10" stroke-linecap="round"/>
                <polygon points="212,184 234,242 256,216 278,242 300,184" fill="${f}" opacity="0.85"/>
                <circle cx="256" cy="176" r="12" fill="${s}" stroke="${accent}" stroke-width="4"/>
            `;
        case 'fortress':
            return `
                <path d="M200 176 H220 V194 H242 V176 H270 V194 H292 V176 H312 V276 H200 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <path d="M240 276 V238 C240 228 247 222 256 222 C265 222 272 228 272 238 V276 Z" fill="${s}"/>
            `;
        case 'dominion':
            return `
                <polygon points="256,154 316,188 316,256 256,290 196,256 196,188" fill="none" stroke="${f}" stroke-width="8"/>
                <polygon points="256,174 298,248 214,248" fill="${f}"/>
                <circle cx="256" cy="226" r="12" fill="${s}"/>
            `;
        case 'kingdom':
            return `
                <path d="M196 254 L210 182 L240 218 L256 164 L272 218 L302 182 L316 254 Z" fill="${f}"/>
                <rect x="200" y="262" width="112" height="15" rx="4" fill="${accent}"/>
            `;
        case 'empire':
            return `
                <circle cx="256" cy="222" r="54" fill="none" stroke="${f}" stroke-width="7"/>
                <path d="M208 244 L218 190 L244 218 L256 174 L268 218 L294 190 L304 244 Z" fill="${f}"/>
                <rect x="212" y="250" width="88" height="11" rx="3" fill="${accent}"/>
            `;
        case 'supreme_empire':
            return `
                <polygon points="256,148 324,222 256,294 188,222" fill="none" stroke="${f}" stroke-width="7"/>
                <path d="M204 246 L216 186 L242 216 L256 168 L270 216 L296 186 L308 246 Z" fill="${f}"/>
                <rect x="210" y="254" width="92" height="12" rx="4" fill="${accent}"/>
            `;
        case 'mythic_order':
            return `
                <polygon points="256,150 274,202 326,202 284,234 300,284 256,254 212,284 228,234 186,202 238,202" fill="none" stroke="${f}" stroke-width="8" stroke-linejoin="round"/>
                <polygon points="256,178 294,244 218,244" fill="${f}"/>
                <circle cx="256" cy="222" r="10" fill="${s}"/>
            `;
        case 'eternal_throne':
            return `
                <path d="M210 278 V186 L232 204 L256 154 L280 204 L302 186 V278 Z" fill="${f}" stroke="${s}" stroke-width="4" stroke-linejoin="round"/>
                <rect x="224" y="228" width="64" height="12" rx="3" fill="${s}"/>
                <rect x="200" y="274" width="112" height="14" rx="4" fill="${accent}"/>
            `;
        case 'absolute_apex':
            return `
                <circle cx="256" cy="222" r="60" fill="none" stroke="${f}" stroke-width="4" stroke-dasharray="12 6"/>
                <polygon points="256,144 318,266 256,238 194,266" fill="${f}"/>
                <polygon points="256,176 286,236 256,222 226,236" fill="${s}"/>
                <circle cx="256" cy="212" r="10" fill="${accent}"/>
            `;
        default:
            return `
                <polygon points="256,164 308,222 256,280 204,222" fill="${f}"/>
                <circle cx="256" cy="222" r="14" fill="${s}"/>
            `;
    }
}

/**
 * Render progressive sub-tier pips (1..6 for user ranks, 1..3 for team ranks).
 */
function renderSubTierPips(subTier, perStage, accent, dimColor) {
    const gap = perStage === 6 ? 20 : 28;
    const totalWidth = (perStage - 1) * gap;
    const startX = 256 - totalWidth / 2;
    const y = 398;

    let out = '';
    for (let i = 1; i <= perStage; i++) {
        const cx = startX + (i - 1) * gap;
        const active = i <= subTier;
        if (active) {
            out += `<polygon points="${cx},${y - 6} ${cx + 5},${y} ${cx},${y + 6} ${cx - 5},${y}" fill="${accent}"/>`;
        } else {
            out += `<polygon points="${cx},${y - 4} ${cx + 3.5},${y} ${cx},${y + 4} ${cx - 3.5},${y}" fill="${dimColor}" opacity="0.55"/>`;
        }
    }
    return out;
}

/**
 * Build architectural PCB/IC interconnect circuit traces symmetrical around center X=256.
 */
function renderCircuitTraces(stage, accent) {
    const opacity = (0.14 + stage * 0.04).toFixed(2);
    return `
        <g stroke="${accent}" stroke-width="2.2" fill="none" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round">
            <!-- Left Bus Traces -->
            <path d="M98 205 H132 L152 225 H182"/>
            <path d="M94 242 H138 L158 262 H186"/>
            <path d="M114 282 H150 L166 298 H188"/>
            <circle cx="182" cy="225" r="3.5" fill="${accent}"/>
            <circle cx="186" cy="262" r="3.5" fill="${accent}"/>
            <circle cx="188" cy="298" r="3.5" fill="${accent}"/>
            <!-- Right Bus Traces -->
            <path d="M414 205 H380 L360 225 H330"/>
            <path d="M418 242 H374 L354 262 H326"/>
            <path d="M398 282 H362 L346 298 H324"/>
            <circle cx="330" cy="225" r="3.5" fill="${accent}"/>
            <circle cx="326" cy="262" r="3.5" fill="${accent}"/>
            <circle cx="324" cy="298" r="3.5" fill="${accent}"/>
        </g>
    `;
}

/**
 * Return the outer and inner shield geometry path/shape per stage and kind.
 */
function renderShieldChassis(stage, kind, ids, p) {
    if (kind === 'team') {
        // Collective Squad Fortress & Octagonal Geometry
        if (stage === 1) {
            return {
                wings: '',
                outer: `<polygon points="256,52 426,148 426,352 256,452 86,352 86,148" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
                inner: `<polygon points="256,74 404,158 404,342 256,428 108,342 108,158" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.32" stroke-width="2.5" stroke-linejoin="round"/>`,
                clip: `<polygon points="256,74 404,158 404,342 256,428 108,342 108,158"/>`
            };
        }
        if (stage === 2) {
            return {
                wings: '',
                outer: `<polygon points="172,56 340,56 432,148 432,336 256,456 80,336 80,148" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
                inner: `<polygon points="182,76 330,76 410,156 410,326 256,432 102,326 102,156" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.38" stroke-width="2.5" stroke-linejoin="round"/>`,
                clip: `<polygon points="182,76 330,76 410,156 410,326 256,432 102,326 102,156"/>`
            };
        }
        if (stage === 3) {
            return {
                wings: `
                    <path d="M84 152 L42 184 L58 290 L94 316 Z" fill="url(#${ids.rim})" opacity="0.82"/>
                    <path d="M428 152 L470 184 L454 290 L418 316 Z" fill="url(#${ids.rim})" opacity="0.82"/>
                `,
                outer: `<path d="M256 44 L424 106 L414 328 L256 462 L98 328 L88 106 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
                inner: `<path d="M256 68 L400 120 L392 318 L256 436 L120 318 L112 120 Z" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.45" stroke-width="2.5" stroke-linejoin="round"/>`,
                clip: `<path d="M256 68 L400 120 L392 318 L256 436 L120 318 L112 120 Z"/>`
            };
        }
        if (stage === 4) {
            return {
                wings: `
                    <path d="M92 122 L34 152 L54 252 L92 276 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                    <path d="M420 122 L478 152 L458 252 L420 276 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                    <path d="M180 80 L206 24 L240 54 L256 14 L272 54 L306 24 L332 80 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3.5" stroke-linejoin="round"/>
                `,
                outer: `<path d="M256 58 L424 112 L408 330 L256 466 L104 330 L88 112 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
                inner: `<path d="M256 80 L400 126 L386 320 L256 440 L126 320 L112 126 Z" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.55" stroke-width="3" stroke-linejoin="round"/>`,
                clip: `<path d="M256 80 L400 126 L386 320 L256 440 L126 320 L112 126 Z"/>`
            };
        }
        return {
            wings: `
                <circle cx="256" cy="256" r="228" fill="none" stroke="${p.accent}" stroke-width="2.5" stroke-dasharray="14 8" opacity="0.4"/>
                <path d="M94 114 L24 148 L48 258 L92 292 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                <path d="M418 114 L488 148 L464 258 L420 292 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                <path d="M172 80 L200 18 L238 52 L256 10 L274 52 L312 18 L340 80 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3.5" stroke-linejoin="round"/>
            `,
            outer: `<path d="M256 58 L428 114 L408 334 L256 472 L104 334 L84 114 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
            inner: `<path d="M256 82 L402 128 L386 322 L256 444 L126 322 L110 128 Z" fill="url(#${ids.face})" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="3" stroke-linejoin="round"/>`,
            clip: `<path d="M256 82 L402 128 L386 322 L256 444 L126 322 L110 128 Z"/>`
        };
    }

    // Individual User Rank Shields (Stages 1–5)
    if (stage === 1) {
        // Stage 1: Circular Silicon Wafer Disc Shield with perimeter rivets
        const rivets = Array.from({ length: 12 }, (_, i) => {
            const angle = (i * 30 - 90) * (Math.PI / 180);
            const rx = (256 + Math.cos(angle) * 188).toFixed(1);
            const ry = (256 + Math.sin(angle) * 188).toFixed(1);
            return `<circle cx="${rx}" cy="${ry}" r="4.5" fill="${p.rimBright}" stroke="${p.rimDark}" stroke-width="1.5"/>`;
        }).join('');
        return {
            wings: '',
            outer: `<circle cx="256" cy="256" r="204" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4"/>${rivets}`,
            inner: `<circle cx="256" cy="256" r="174" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.32" stroke-width="2.5"/>`,
            clip: `<circle cx="256" cy="256" r="174"/>`
        };
    }

    if (stage === 2) {
        // Stage 2: Chamfered Architectural Heater Shield
        return {
            wings: '',
            outer: `<path d="M96 86 L256 54 L416 86 V254 C416 364 344 424 256 460 C168 424 96 364 96 254 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
            inner: `<path d="M118 104 L256 76 L394 104 V252 C394 346 332 400 256 434 C180 400 118 346 118 252 Z" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.38" stroke-width="2.5" stroke-linejoin="round"/>`,
            clip: `<path d="M118 104 L256 76 L394 104 V252 C394 346 332 400 256 434 C180 400 118 346 118 252 Z"/>`
        };
    }

    if (stage === 3) {
        // Stage 3: Winged Angular Dominion Shield
        return {
            wings: `
                <path d="M92 118 L40 156 L58 264 L96 296 Z" fill="url(#${ids.rim})" opacity="0.85"/>
                <path d="M420 118 L472 156 L454 264 L416 296 Z" fill="url(#${ids.rim})" opacity="0.85"/>
            `,
            outer: `<path d="M256 46 L422 96 L406 276 C398 366 338 426 256 466 C174 426 114 366 106 276 L90 96 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
            inner: `<path d="M256 70 L398 112 L384 274 C378 352 326 404 256 440 C186 404 134 352 128 274 L114 112 Z" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.46" stroke-width="2.5" stroke-linejoin="round"/>`,
            clip: `<path d="M256 70 L398 112 L384 274 C378 352 326 404 256 440 C186 404 134 352 128 274 L114 112 Z"/>`
        };
    }

    if (stage === 4) {
        // Stage 4: Crowned Warm-Ivory Royalty Crest
        return {
            wings: `
                <path d="M96 112 L34 140 L52 246 L98 286 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                <path d="M416 112 L478 140 L460 246 L414 286 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
                <path d="M180 80 L206 24 L240 54 L256 14 L272 54 L306 24 L332 80 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3.5" stroke-linejoin="round"/>
            `,
            outer: `<path d="M256 58 L424 106 L408 280 C398 370 338 428 256 468 C174 428 114 370 104 280 L88 106 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
            inner: `<path d="M256 82 L400 122 L386 278 C378 354 326 406 256 442 C186 406 134 354 126 278 L112 122 Z" fill="url(#${ids.face})" stroke="${p.rimBright}" stroke-opacity="0.58" stroke-width="3" stroke-linejoin="round"/>`,
            clip: `<path d="M256 82 L400 122 L386 278 C378 354 326 406 256 442 C186 406 134 354 126 278 L112 122 Z"/>`
        };
    }

    // Stage 5: Radiant Apex Monolith Shield
    return {
        wings: `
            <circle cx="256" cy="256" r="230" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-dasharray="16 8" opacity="0.45"/>
            <path d="M96 106 L22 134 L46 248 L96 296 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
            <path d="M416 106 L490 134 L466 248 L416 296 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3" stroke-linejoin="round"/>
            <path d="M84 282 L44 334 L98 364 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="2.5" stroke-linejoin="round" opacity="0.88"/>
            <path d="M428 282 L468 334 L414 364 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="2.5" stroke-linejoin="round" opacity="0.88"/>
            <path d="M170 80 L200 16 L238 52 L256 10 L274 52 L312 16 L342 80 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="3.5" stroke-linejoin="round"/>
        `,
        outer: `<path d="M256 58 L428 108 L410 284 C400 374 338 432 256 474 C174 432 112 374 102 284 L84 108 Z" fill="url(#${ids.rim})" stroke="${p.rimDark}" stroke-width="4" stroke-linejoin="round"/>`,
        inner: `<path d="M256 82 L402 124 L386 280 C378 358 326 410 256 446 C186 410 134 358 126 280 L110 124 Z" fill="url(#${ids.face})" stroke="#FFFFFF" stroke-opacity="0.72" stroke-width="3" stroke-linejoin="round"/>`,
        clip: `<path d="M256 82 L402 124 L386 280 C378 358 326 410 256 446 C186 410 134 358 126 280 L110 124 Z"/>`
    };
}

/**
 * Build a complete 512x512 SVG string for a given rank object and kind ('user' | 'team').
 */
export function buildShieldSvg(rank, kind = 'user') {
    const spec = getRankVisualSpec(rank, kind);
    const p = spec.palette;
    const uid = `${kind}_${spec.level}`;
    const ids = {
        bg: `bg_${uid}`,
        rim: `rim_${uid}`,
        face: `face_${uid}`,
        emblem: `emb_${uid}`,
        sheen: `shn_${uid}`,
        clip: `clp_${uid}`,
        shadow: `shd_${uid}`
    };

    const chassis = renderShieldChassis(spec.stage, kind, ids, p);
    const emblemSvg = renderCentralEmblem(spec.key, ids.emblem, p.accent, p.faceBot);
    const pipsSvg = renderSubTierPips(spec.subTier, spec.perStage, p.accent, p.rimDark);
    const tracesSvg = renderCircuitTraces(spec.stage, p.accent);

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="ZDC ${spec.levelTag} ${rank?.title || 'Rank'} Shield">
    <defs>
        <radialGradient id="${ids.bg}" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stop-color="${p.glow}"/>
            <stop offset="60%" stop-color="#121212"/>
            <stop offset="100%" stop-color="#090909"/>
        </radialGradient>
        <linearGradient id="${ids.rim}" x1="12%" y1="6%" x2="88%" y2="94%">
            <stop offset="0%" stop-color="${p.rimBright}"/>
            <stop offset="35%" stop-color="${p.rimMid}"/>
            <stop offset="68%" stop-color="${p.rimDark}"/>
            <stop offset="100%" stop-color="${p.rimBright}"/>
        </linearGradient>
        <linearGradient id="${ids.face}" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stop-color="${p.faceTop}"/>
            <stop offset="52%" stop-color="${p.faceMid}"/>
            <stop offset="100%" stop-color="${p.faceBot}"/>
        </linearGradient>
        <linearGradient id="${ids.emblem}" x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stop-color="${p.emblemLight}"/>
            <stop offset="55%" stop-color="${p.emblemMid}"/>
            <stop offset="100%" stop-color="${p.emblemDark}"/>
        </linearGradient>
        <linearGradient id="${ids.sheen}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.16"/>
            <stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.02"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </linearGradient>
        <filter id="${ids.shadow}" x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000000" flood-opacity="0.72"/>
        </filter>
        <clipPath id="${ids.clip}">
            ${chassis.clip}
        </clipPath>
    </defs>

    <!-- Obsidian Backdrop with Subtle Silicon Wafer Grid -->
    <rect width="512" height="512" fill="url(#${ids.bg})"/>
    <g stroke="${p.accent}" stroke-opacity="0.06" stroke-width="1">
        <path d="M0 128 H512 M0 256 H512 M0 384 H512 M128 0 V512 M256 0 V512 M384 0 V512"/>
    </g>

    <!-- Shield Architecture -->
    <g filter="url(#${ids.shadow})">
        ${chassis.wings}
        ${chassis.outer}
        ${chassis.inner}
    </g>

    <!-- Clipped Interior Details (Wafer Micro-Grid, Circuit Traces, Specular Sweep) -->
    <g clip-path="url(#${ids.clip})">
        <g stroke="${p.accent}" stroke-opacity="0.07" stroke-width="1">
            <path d="M128 80 V440 M192 80 V440 M256 80 V440 M320 80 V440 M384 80 V440"/>
            <path d="M80 144 H432 M80 208 H432 M80 272 H432 M80 336 H432"/>
        </g>
        ${tracesSvg}
        <polygon points="70,50 310,50 185,460 70,460" fill="url(#${ids.sheen})"/>
    </g>

    <!-- Top Level Monogram Marker -->
    <text x="256" y="${spec.stage === 1 ? 132 : 124}" text-anchor="middle" fill="${p.emblemLight}" stroke="#0A0A0A" stroke-width="4" paint-order="stroke" font-family="JetBrains Mono, monospace" font-size="20" font-weight="700" letter-spacing="3.5">${spec.levelTag}</text>

    <!-- Bespoke Rank Emblem -->
    <g filter="url(#${ids.shadow})">
        ${emblemSvg}
    </g>

    <!-- ZDC Signature Nameplate -->
    <g>
        <rect x="165" y="312" width="182" height="58" rx="11" fill="${p.plateBg}" stroke="${p.rimBright}" stroke-width="2.8"/>
        <circle cx="185" cy="341" r="3.8" fill="${p.plateText}" opacity="0.7"/>
        <circle cx="327" cy="341" r="3.8" fill="${p.plateText}" opacity="0.7"/>
        <text x="256" y="354" text-anchor="middle" fill="${p.plateText}" font-family="Outfit, Plus Jakarta Sans, sans-serif" font-size="38" font-weight="900" letter-spacing="6">ZDC</text>
    </g>

    <!-- Sub-Stage Progression Pips -->
    ${pipsSvg}
</svg>`;
}
