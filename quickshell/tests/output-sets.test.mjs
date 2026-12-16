import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
const source = name => readFileSync(new URL(`../Common/${name}`, import.meta.url), "utf8").replace(/^\.(pragma|import).*$/gm, "");
const context = vm.createContext({});
vm.runInContext(source("OutputModel.js"), context);
context.OutputModel = context;
vm.runInContext(source("OutputSets.js"), context);
const sets = new Proxy(context, { get: (target, name) => (...args) => plain(target[name](...args)) });

const rect = (name, x, y, w = 1920, h = 1080) => ({ name, x, y, w, h });
const positions = monitors => Object.fromEntries(monitors.map(m => [m.name, [m.x, m.y]]));
const entry = (name, outputs) => ({ id: name || "auto", name, outputs });

test("live set: each plugged-in monitor's key, marked when it's off, sorted", () => {
    const outputs = { "DP-2": { enabled: false }, "DP-1": { enabled: true }, "HDMI-A-1": {} };
    assert.deepEqual(sets.liveSet(outputs, "system", "umbriel"), ["DP-1", "DP-2:off", "HDMI-A-1"]);
});

test("entry set: an entry's keys marked where it turns the monitor off; with all on, the keys as DMS always had them", () => {
    assert.deepEqual(sets.entrySet(entry("", { "DP-2": { disabled: false }, "DP-1": {} })), ["DP-1", "DP-2"]);
    assert.deepEqual(sets.entrySet(entry("", { "DP-2": { disabled: true }, "DP-1": { disabled: false } })), ["DP-1", "DP-2:off"]);
    assert.deepEqual(sets.entrySet({}), []);
});

test("find entry: the layout for exactly these monitors and which are on, a named one before one DMS made", () => {
    const allOn = entry("", { "DP-1": {}, "DP-2": {} });
    const oneOff = entry("", { "DP-1": {}, "DP-2": { disabled: true } });
    const named = entry("Desk", { "DP-1": {}, "DP-2": { disabled: true } });
    const data = { configurations: [allOn, oneOff, named] };
    assert.deepEqual(sets.findEntry(data, ["DP-1", "DP-2"]), { entry: allOn, index: 0 });
    assert.deepEqual(sets.findEntry(data, ["DP-1", "DP-2:off"]), { entry: named, index: 2 });
    assert.deepEqual(sets.findEntry({ configurations: [allOn, oneOff] }, ["DP-1", "DP-2:off"]), { entry: oneOff, index: 1 });
    assert.equal(sets.findEntry(data, ["DP-1:off", "DP-2"]), null);
    assert.equal(sets.findEntry({}, ["DP-1"]), null);
});

test("touching: sharing part of an edge, within a pixel, side by side or stacked; corners alone don't count", () => {
    const a = rect("A", 0, 0);
    assert.deepEqual([rect("B", 1920, 500), rect("B", 1921, 0), rect("B", 500, 1080), rect("B", 500, -1079)].map(b => sets.touching(a, b)), [true, true, true, true]);
    assert.deepEqual([rect("B", 1920, 1080), rect("B", 1922, 0), rect("B", 1920, -1080)].map(b => sets.touching(a, b)), [false, false, false]);
});

test("close holes: with the middle of three gone, the right one moves over to touch the left, keeping its height", () => {
    assert.deepEqual(positions(sets.closeHoles([rect("DP-1", 0, 55), rect("DP-3", 3968, 300)])), { "DP-1": [0, 55], "DP-3": [1920, 300] });
});

test("close holes: monitors that already touch, and a lone one, stay where they are", () => {
    const desk = [rect("DP-1", 0, 55), rect("DP-2", 1920, 0, 2048, 1152)];
    assert.deepEqual(positions(sets.closeHoles(desk)), { "DP-1": [0, 55], "DP-2": [1920, 0] });
    assert.deepEqual(positions(sets.closeHoles([rect("DP-1", 500, 300)])), { "DP-1": [500, 300] });
    assert.deepEqual(sets.closeHoles([]), []);
});

test("close holes: the biggest group stays and a group apart moves whole, its monitors keeping how they sit", () => {
    const moved = sets.closeHoles([rect("C", 6000, 0), rect("D", 7920, 40), rect("A", 0, 0), rect("B", 1920, 0), rect("E", 3840, 0)]);
    assert.deepEqual(positions(moved), { A: [0, 0], B: [1920, 0], E: [3840, 0], C: [5760, 0], D: [7680, 40] });
    const pair = sets.closeHoles([rect("A", 0, 0), rect("B", 1920, 0), rect("C", 6000, 0), rect("D", 7920, 40)]);
    assert.deepEqual(positions(pair), { A: [0, 0], B: [1920, 0], C: [3840, 0], D: [5760, 40] });
});

test("close holes: a monitor below with a gap moves up to touch, keeping where it sits across", () => {
    assert.deepEqual(positions(sets.closeHoles([rect("DP-1", 0, 0, 2560, 1440), rect("eDP-1", 320, 2520, 1920, 1200)])), { "DP-1": [0, 0], "eDP-1": [320, 1440] });
});

test("close holes: a group never lands overlapping the rest", () => {
    const moved = sets.closeHoles([rect("A", 0, 0, 1920, 2160), rect("B", 1920, 0), rect("C", 1920, 1080), rect("X", 1000, 3000), rect("Y", 2920, 3000)]);
    const all = Object.entries(positions(moved)).map(([name, [x, y]]) => ({ ...moved.find(m => m.name === name), x, y }));
    for (const a of all)
        for (const b of all)
            if (a !== b)
                assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.name} overlaps ${b.name}`);
    assert.ok(all.filter(m => ["X", "Y"].includes(m.name)).some(m => all.filter(n => ["A", "B", "C"].includes(n.name)).some(n => sets.touching(m, n))));
});
