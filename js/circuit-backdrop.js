import { buildCircuitScene } from './circuit-backdrop-core.js';

function renderSceneSvg(scene, className) {
    const blocksMarkup = scene.blocks
        .map(
            (b) => `
                <g class="zdc-ic-block">
                    <rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="4" />
                    <rect x="${b.x + 5}" y="${b.y + 5}" width="${Math.max(4, b.width - 10)}" height="${Math.max(4, b.height - 10)}" rx="2" class="zdc-ic-block-inner" />
                </g>
            `
        )
        .join('');

    const baseTracesMarkup = scene.traces
        .map(
            (trace) => `<path d="${trace.d}" class="zdc-circuit-trace" />`
        )
        .join('');

    const pulseTracesMarkup = scene.traces
        .filter((trace) => trace.pulse)
        .map((trace) => {
            const fromOffset = trace.reverse ? -trace.travelSpan : trace.pulseLen;
            const toOffset = trace.reverse ? trace.pulseLen : -trace.travelSpan;
            const style = `--pulse-from:${fromOffset};--pulse-to:${toOffset};--pulse-dur:${trace.durationSec}s;--pulse-delay:${trace.delaySec}s;`;
            const dash = `${trace.pulseLen} ${trace.gapLen}`;
            return `
                <path d="${trace.d}" class="zdc-circuit-pulse-halo" stroke-dasharray="${dash}" style="${style}" />
                <path d="${trace.d}" class="zdc-circuit-pulse-core" stroke-dasharray="${dash}" style="${style}" />
            `;
        })
        .join('');

    const viasMarkup = scene.vias
        .map(
            (via) => `
                <g class="zdc-circuit-via${via.pulsing ? ' is-live' : ''}">
                    <circle cx="${via.x}" cy="${via.y}" r="3.2" class="zdc-circuit-via-ring" />
                    <circle cx="${via.x}" cy="${via.y}" r="1.2" class="zdc-circuit-via-core" />
                </g>
            `
        )
        .join('');

    return `
        <svg
            class="${className}"
            viewBox="${scene.viewBox}"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            focusable="false"
        >
            <g class="zdc-circuit-layer-blocks">${blocksMarkup}</g>
            <g class="zdc-circuit-layer-base">${baseTracesMarkup}</g>
            <g class="zdc-circuit-layer-pulses">${pulseTracesMarkup}</g>
            <g class="zdc-circuit-layer-vias">${viasMarkup}</g>
        </svg>
    `;
}

/**
 * Mounts the subtle ZDC Digital IC animated circuit-trace backdrop behind page content.
 * Uses pure vector SVG traces with staggered warm-white signal pulses and respects reduced motion.
 */
export function initCircuitBackdrop() {
    if (typeof document === 'undefined' || document.getElementById('zdc-circuit-backdrop')) {
        return;
    }

    const mobileScene = buildCircuitScene('mobile');
    const desktopScene = buildCircuitScene('desktop');

    const container = document.createElement('div');
    container.id = 'zdc-circuit-backdrop';
    container.className = 'zdc-circuit-backdrop';
    container.style.cssText = 'position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden;';
    container.setAttribute('aria-hidden', 'true');

    container.innerHTML = `
        <div class="zdc-circuit-grid-tint"></div>
        ${renderSceneSvg(mobileScene, 'zdc-circuit-svg zdc-circuit-svg--mobile')}
        ${renderSceneSvg(desktopScene, 'zdc-circuit-svg zdc-circuit-svg--desktop')}
        <div class="zdc-circuit-vignette"></div>
    `;

    document.body.prepend(container);
}
