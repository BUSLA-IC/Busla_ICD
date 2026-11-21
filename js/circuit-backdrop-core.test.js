import test from 'node:test';
import assert from 'node:assert/strict';
import {
    computePolylineLength,
    pointsToSvgPath,
    buildCircuitScene
} from './circuit-backdrop-core.js';

test('computePolylineLength and pointsToSvgPath handle orthogonal and 45-degree IC segments accurately', () => {
    assert.equal(computePolylineLength([[0, 0], [100, 0], [100, 50]]), 150);
    assert.equal(computePolylineLength([[0, 0], [30, 40]]), 50);
    assert.equal(computePolylineLength([[10, 10]]), 0);
    assert.equal(pointsToSvgPath([[0, 10], [40, 10], [60, 30]]), 'M0 10 L40 10 L60 30');
    assert.equal(pointsToSvgPath([]), '');
});

test('buildCircuitScene builds valid mobile portrait and desktop widescreen IC topologies', () => {
    const mobile = buildCircuitScene('mobile');
    assert.equal(mobile.viewBox, '0 0 430 932');
    assert.ok(mobile.traces.length >= 10, 'mobile scene should contain rich orthogonal traces');
    assert.ok(mobile.traces.some((t) => t.pulse), 'mobile scene should include animated white light pulses');
    assert.ok(mobile.vias.length >= 6, 'mobile scene should include internal IC via pads');

    for (const trace of mobile.traces) {
        assert.ok(trace.d.startsWith('M'), `trace ${trace.id} must have valid SVG path`);
        assert.ok(trace.length > 50, `trace ${trace.id} must have meaningful positive length`);
        assert.ok(trace.travelSpan > trace.length, `trace ${trace.id} travel span must exceed path length`);
    }

    const desktop = buildCircuitScene('desktop');
    assert.equal(desktop.viewBox, '0 0 1440 900');
    assert.ok(desktop.traces.length >= 10, 'desktop scene should contain full-width IC traces');
    assert.ok(desktop.traces.filter((t) => t.pulse).length >= 7, 'desktop scene should animate multiple staggered pulses');
    assert.ok(desktop.blocks.length >= 4, 'desktop scene should include subtle IC die pads');
});
