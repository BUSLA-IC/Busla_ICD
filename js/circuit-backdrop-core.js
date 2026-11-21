/**
 * Pure deterministic Digital IC / VLSI routing geometry for the ZDC animated circuit backdrop.
 * Decoupled from DOM rendering so trace geometry, lengths, and pulse timings are unit-tested.
 */

/**
 * Compute Euclidean length of an ordered polyline of [x, y] points.
 *
 * @param {Array<[number, number]>} points
 * @returns {number}
 */
export function computePolylineLength(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
        const dx = points[i][0] - points[i - 1][0];
        const dy = points[i][1] - points[i - 1][1];
        total += Math.hypot(dx, dy);
    }
    return Math.round(total * 10) / 10;
}

/**
 * Convert an array of [x, y] coordinates into a clean SVG path `d` string.
 *
 * @param {Array<[number, number]>} points
 * @returns {string}
 */
export function pointsToSvgPath(points) {
    if (!Array.isArray(points) || points.length < 2) return '';
    return points
        .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`)
        .join(' ');
}

/**
 * Normalize a raw trace specification into a renderable trace descriptor with
 * precomputed path string, exact length, pulse dash geometry, and endpoints.
 *
 * @param {{ id: string, points: Array<[number, number]>, pulse?: boolean, durationSec?: number, delaySec?: number, pulseLen?: number, reverse?: boolean }} spec
 */
function buildTraceDescriptor(spec) {
    const length = computePolylineLength(spec.points);
    const d = pointsToSvgPath(spec.points);
    const pulseLen = spec.pulseLen || Math.max(46, Math.min(96, Math.round(length * 0.16)));
    const gapLen = Math.max(220, Math.round(length + pulseLen));
    const start = spec.points[0];
    const end = spec.points[spec.points.length - 1];

    return {
        id: spec.id,
        d,
        length,
        pulse: Boolean(spec.pulse),
        durationSec: spec.durationSec || 9,
        delaySec: spec.delaySec ?? 0,
        pulseLen,
        gapLen,
        travelSpan: Math.round(length + pulseLen * 1.4),
        reverse: Boolean(spec.reverse),
        start,
        end
    };
}

/**
 * Mobile portrait IC routing topology (viewBox 0 0 430 932).
 * Dense near top header edge, side rails, and lower margin so the backdrop breathes
 * organically around mobile cards without overpowering foreground copy.
 */
const MOBILE_TRACE_SPECS = [
    // Top-left horizontal + 45° bus dropping down left rail
    {
        id: 'm-tl-1',
        points: [[0, 74], [58, 74], [86, 102], [86, 212], [54, 244], [54, 430], [22, 462], [22, 740], [54, 772], [54, 860]],
        pulse: true,
        durationSec: 9.2,
        delaySec: -1.4,
        pulseLen: 72
    },
    {
        id: 'm-tl-2',
        points: [[0, 92], [48, 92], [70, 114], [70, 198], [36, 232], [36, 378]],
        pulse: true,
        durationSec: 7.4,
        delaySec: -4.2,
        pulseLen: 54
    },
    // Top header cross-bus connecting left and right IC pads
    {
        id: 'm-top-bus',
        points: [[118, 48], [156, 86], [274, 86], [312, 48]],
        pulse: true,
        durationSec: 6.8,
        delaySec: -2.1,
        pulseLen: 52
    },
    // Top-right orthogonal bus running down right margin
    {
        id: 'm-tr-1',
        points: [[430, 68], [372, 68], [344, 96], [344, 224], [378, 258], [378, 488], [404, 514], [404, 760], [370, 794], [370, 868]],
        pulse: true,
        durationSec: 10.4,
        delaySec: -5.6,
        pulseLen: 78
    },
    {
        id: 'm-tr-2',
        points: [[430, 112], [386, 112], [362, 136], [362, 266], [398, 302], [398, 444]],
        pulse: true,
        durationSec: 8.1,
        delaySec: -0.9,
        pulseLen: 58,
        reverse: true
    },
    // Mid-left IC tap spur
    {
        id: 'm-ml-1',
        points: [[0, 316], [28, 316], [56, 344], [56, 542], [28, 570], [28, 690]],
        pulse: false
    },
    // Mid-right IC tap spur
    {
        id: 'm-mr-1',
        points: [[430, 356], [396, 356], [368, 384], [368, 610], [396, 638], [396, 730]],
        pulse: false
    },
    // Upper-center subtle silicon spine behind hero
    {
        id: 'm-center-top',
        points: [[215, 0], [215, 62], [186, 91], [186, 178], [134, 230], [134, 372], [176, 414], [176, 560]],
        pulse: true,
        durationSec: 8.8,
        delaySec: -3.1,
        pulseLen: 64
    },
    // Cross-hero diagonal-orthogonal bus visible through translucent hero glass
    {
        id: 'm-hero-cross-1',
        points: [[0, 212], [94, 212], [148, 266], [282, 266], [336, 212], [430, 212]],
        pulse: true,
        durationSec: 9.6,
        delaySec: -1.6,
        pulseLen: 68
    },
    {
        id: 'm-hero-cross-2',
        points: [[430, 464], [326, 464], [278, 512], [152, 512], [104, 464], [0, 464]],
        pulse: true,
        durationSec: 10.2,
        delaySec: -4.8,
        pulseLen: 72,
        reverse: true
    },
    // Lower-left to bottom-center signal return path
    {
        id: 'm-bl-1',
        points: [[0, 650], [42, 650], [74, 682], [74, 796], [116, 838], [182, 838]],
        pulse: true,
        durationSec: 8.6,
        delaySec: -6.3,
        pulseLen: 60
    },
    // Lower-right to bottom-center signal return path
    {
        id: 'm-br-1',
        points: [[430, 676], [386, 676], [354, 708], [354, 804], [312, 846], [248, 846]],
        pulse: true,
        durationSec: 8.8,
        delaySec: -2.8,
        pulseLen: 60,
        reverse: true
    },
    // Diagonal subtle interconnect traces across lower viewport
    {
        id: 'm-cross-low',
        points: [[96, 742], [142, 788], [288, 788], [334, 742]],
        pulse: false
    },
    {
        id: 'm-top-grid-l',
        points: [[16, 146], [42, 172], [42, 266]],
        pulse: false
    },
    {
        id: 'm-top-grid-r',
        points: [[414, 168], [388, 194], [388, 286]],
        pulse: false
    }
];

const MOBILE_IC_BLOCKS = [
    { x: 14, y: 122, width: 22, height: 22 },
    { x: 392, y: 142, width: 22, height: 22 },
    { x: 12, y: 584, width: 24, height: 34 },
    { x: 392, y: 598, width: 24, height: 34 }
];

/**
 * Desktop widescreen IC routing topology (viewBox 0 0 1440 900).
 * Architectural multi-lane VLSI signal buses across left/right flanks and upper/lower rails.
 */
const DESKTOP_TRACE_SPECS = [
    // Left upper-to-lower primary clock bus
    {
        id: 'd-l-1',
        points: [[0, 128], [134, 128], [186, 180], [186, 392], [132, 446], [132, 688], [194, 750], [420, 750]],
        pulse: true,
        durationSec: 11.2,
        delaySec: -1.8,
        pulseLen: 92
    },
    {
        id: 'd-l-2',
        points: [[0, 152], [116, 152], [160, 196], [160, 376], [96, 440], [96, 622], [46, 672], [0, 672]],
        pulse: true,
        durationSec: 9.6,
        delaySec: -5.4,
        pulseLen: 76
    },
    {
        id: 'd-l-3',
        points: [[0, 310], [72, 310], [118, 356], [118, 560], [174, 616], [174, 824], [250, 900]],
        pulse: false
    },
    // Top architectural data bus spanning header to right die
    {
        id: 'd-top-1',
        points: [[240, 0], [240, 68], [292, 120], [568, 120], [614, 74], [836, 74], [888, 126], [1144, 126], [1200, 70], [1200, 0]],
        pulse: true,
        durationSec: 12.6,
        delaySec: -3.5,
        pulseLen: 98
    },
    {
        id: 'd-top-2',
        points: [[410, 0], [410, 48], [456, 94], [648, 94]],
        pulse: true,
        durationSec: 7.2,
        delaySec: -1.1,
        pulseLen: 58
    },
    // Right upper-to-lower primary clock bus
    {
        id: 'd-r-1',
        points: [[1440, 140], [1302, 140], [1248, 194], [1248, 412], [1306, 470], [1306, 702], [1238, 770], [1012, 770]],
        pulse: true,
        durationSec: 11.8,
        delaySec: -6.2,
        pulseLen: 94,
        reverse: true
    },
    {
        id: 'd-r-2',
        points: [[1440, 166], [1322, 166], [1274, 214], [1274, 424], [1344, 494], [1344, 650], [1396, 702], [1440, 702]],
        pulse: true,
        durationSec: 9.8,
        delaySec: -2.4,
        pulseLen: 76
    },
    {
        id: 'd-r-3',
        points: [[1440, 344], [1368, 344], [1322, 390], [1322, 594], [1268, 648], [1268, 832], [1200, 900]],
        pulse: false
    },
    // Mid-right emblem feeder bus
    {
        id: 'd-mid-r',
        points: [[974, 224], [1046, 224], [1092, 270], [1092, 520], [1152, 580], [1440, 580]],
        pulse: true,
        durationSec: 10.2,
        delaySec: -4.7,
        pulseLen: 82
    },
    // Mid-left feeder bus passing subtly behind desktop hero card
    {
        id: 'd-mid-l',
        points: [[620, 240], [372, 240], [326, 286], [326, 536], [268, 594], [0, 594]],
        pulse: true,
        durationSec: 10.6,
        delaySec: -7.1,
        pulseLen: 82,
        reverse: true
    },
    {
        id: 'd-hero-l',
        points: [[0, 420], [210, 420], [262, 368], [520, 368], [572, 420], [720, 420]],
        pulse: true,
        durationSec: 9.4,
        delaySec: -2.2,
        pulseLen: 84
    },
    // Bottom horizontal spine
    {
        id: 'd-bot-1',
        points: [[330, 900], [386, 844], [640, 844], [684, 800], [764, 800], [808, 844], [1054, 844], [1110, 900]],
        pulse: true,
        durationSec: 11.4,
        delaySec: -3.9,
        pulseLen: 86
    },
    // Fine background reference lines
    {
        id: 'd-ref-l',
        points: [[64, 210], [114, 260], [114, 410]],
        pulse: false
    },
    {
        id: 'd-ref-r',
        points: [[1376, 226], [1326, 276], [1326, 426]],
        pulse: false
    }
];

const DESKTOP_IC_BLOCKS = [
    { x: 42, y: 204, width: 34, height: 34 },
    { x: 1364, y: 218, width: 34, height: 34 },
    { x: 54, y: 694, width: 40, height: 28 },
    { x: 1346, y: 716, width: 40, height: 28 },
    { x: 696, y: 778, width: 48, height: 42 }
];

/**
 * Build a complete renderable circuit scene for either 'mobile' or 'desktop'.
 *
 * @param {'mobile' | 'desktop'} variant
 */
export function buildCircuitScene(variant = 'desktop') {
    const isMobile = variant === 'mobile';
    const specs = isMobile ? MOBILE_TRACE_SPECS : DESKTOP_TRACE_SPECS;
    const blocks = isMobile ? MOBILE_IC_BLOCKS : DESKTOP_IC_BLOCKS;
    const width = isMobile ? 430 : 1440;
    const height = isMobile ? 932 : 900;

    const traces = specs.map(buildTraceDescriptor);

    // Extract deduplicated internal via pads at non-edge endpoints
    const seen = new Set();
    const vias = [];
    traces.forEach((trace) => {
        [trace.start, trace.end].forEach(([x, y]) => {
            const onEdge = x <= 0 || x >= width || y <= 0 || y >= height;
            if (onEdge) return;
            const key = `${x},${y}`;
            if (!seen.has(key)) {
                seen.add(key);
                vias.push({ x, y, pulsing: trace.pulse });
            }
        });
    });

    return {
        variant: isMobile ? 'mobile' : 'desktop',
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
        traces,
        vias,
        blocks
    };
}
