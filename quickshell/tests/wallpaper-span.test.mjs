import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
const source = name => readFileSync(new URL(`../Common/${name}`, import.meta.url), "utf8").replace(/^\.(pragma|import).*$/gm, "");
const context = vm.createContext({});
vm.runInContext(source("MonitorGeometry.js"), context);
context.Geometry = context;
vm.runInContext(source("WallpaperSpan.js"), context);
const span = new Proxy(context, { get: (target, name) => (...args) => plain(target[name](...args)) });

const mon = (name, x, y, w, h, pxW, pxH, mmW) => ({ name, id: name, x, y, w, h, pxW, pxH, mmW, mmH: mmW * pxH / pxW });
const fhd = (name, x, y) => mon(name, x, y, 1920, 1080, 1920, 1080, 530);
const qhd = (name, x, y) => mon(name, x, y, 2048, 1152, 2560, 1440, 600);
const sizes = (...names) => names.map(name => {
    const [width, height] = name.split("x").map(Number);
    return { path: `/art/${name}.jpg`, width, height };
});
const vlad = sizes("7680x2160", "3440x1440", "3840x2160", "3840x2400", "7680x1440");
const names = groups => groups.map(g => g.map(m => m.name));

test("groups: linked monitors side by side join, listed from the left; the rest stay alone", () => {
    const row = [fhd("C", 3840, 0), fhd("A", 0, 0), fhd("B", 1920, 0)];
    assert.deepEqual(names(span.groups(row, { "A+B": 0, "B+C": 5 })), [["A", "B", "C"]]);
    assert.deepEqual(names(span.groups(row, { "A+B": 0 })), [["C"], ["A", "B"]]);
    assert.deepEqual(names(span.groups(row, {})), [["C"], ["A"], ["B"]]);
    assert.deepEqual(names(span.groups([fhd("A", 0, 0), fhd("B", 0, 1080)], { "A+B": 0 })), [["A"], ["B"]]);
});

test("compatible: as wide as the monitors' shapes added up, to a pixel", () => {
    const pair = [fhd("A", 0, 0), qhd("B", 1920, 0)];
    assert.deepEqual(vlad.map(v => span.compatible(v, pair)), [true, false, false, false, false]);
    assert.deepEqual(vlad.map(v => span.compatible(v, [...pair, fhd("C", 3968, 0)])), [false, false, false, false, true]);
    assert.ok(span.compatible({ width: 3441, height: 1440 }, [mon("U", 0, 0, 3440, 1440, 3440, 1440, 800)]));
    assert.ok(!span.compatible({ width: 3442, height: 1440 }, [mon("U", 0, 0, 3440, 1440, 3440, 1440, 800)]));
});

test("regions: on the desk, the same parts as wallpapers.py cuts, in Qt's terms", () => {
    const regions = span.regions([fhd("DP-1", 0, 55), qhd("DP-2", 1920, 0)], { "DP-1+DP-2": 14.5 }, vlad);
    assert.deepEqual(regions, {
        "DP-1": { path: "/art/7680x2160.jpg", image: { w: 7680, h: 2160 }, sourceSize: { w: 4347, h: 1223 }, clip: { x: 101, y: 91, w: 1920, h: 1080 } },
        "DP-2": { path: "/art/7680x2160.jpg", image: { w: 7680, h: 2160 }, sourceSize: { w: 5120, h: 1440 }, clip: { x: 2442, y: 0, w: 2560, h: 1440 } }
    });
});

test("regions: unlinked monitors each get the size made for one, filling it", () => {
    const regions = span.regions([fhd("DP-1", 0, 55), qhd("DP-2", 1920, 0)], {}, vlad);
    assert.deepEqual(regions, {
        "DP-1": { path: "/art/3840x2160.jpg", image: { w: 3840, h: 2160 }, sourceSize: { w: 1920, h: 1080 }, clip: { x: 0, y: 0, w: 1920, h: 1080 } },
        "DP-2": { path: "/art/3840x2160.jpg", image: { w: 3840, h: 2160 }, sourceSize: { w: 2560, h: 1440 }, clip: { x: 0, y: 0, w: 2560, h: 1440 } }
    });
});

test("regions: linked monitors with no size made for them each get their own", () => {
    const row = [fhd("A", 0, 0), fhd("B", 1920, 0), fhd("C", 3840, 0)];
    const regions = span.regions(row, { "A+B": 0, "B+C": 0 }, sizes("7680x2160", "3840x2160"));
    assert.deepEqual(Object.values(regions).map(r => r.path), Array(3).fill("/art/3840x2160.jpg"));
    const triple = span.regions(row, { "A+B": 0, "B+C": 0 }, vlad);
    assert.deepEqual(Object.values(triple).map(r => [r.path, r.clip.x]), [["/art/7680x1440.jpg", 0], ["/art/7680x1440.jpg", 2560], ["/art/7680x1440.jpg", 5120]].map(([p, x]) => [p, x * 0.75]));
});

test("regions: a size made for them that's too small to enlarge 1.5 times doesn't span; one that isn't is cut at its own size", () => {
    const pair = [qhd("A", 0, 0), qhd("B", 2048, 0)];
    const small = span.regions(pair, { "A+B": 0 }, sizes("3200x900", "2560x1440"));
    assert.deepEqual(Object.values(small).map(r => r.path), ["/art/2560x1440.jpg", "/art/2560x1440.jpg"]);
    const enlarged = span.regions(pair, { "A+B": 0 }, sizes("3840x1080"));
    assert.deepEqual(enlarged.B, { path: "/art/3840x1080.jpg", image: { w: 3840, h: 1080 }, sourceSize: { w: 3840, h: 1080 }, clip: { x: 1920, y: 0, w: 1920, h: 1080 } });
});

// Checked against Qt 6.12 at about 480 widths.
const qtLoads = (image, width) => width < image.w ? { w: width, h: Math.round(image.h * (width / image.w)) } : image;
const inside = r => {
    const loaded = qtLoads(r.image, r.sourceSize.w);
    assert.deepEqual(r.sourceSize, loaded, JSON.stringify(r));
    assert.ok(r.clip.x >= 0 && r.clip.y >= 0, JSON.stringify(r));
    assert.ok(r.clip.x + r.clip.w <= loaded.w && r.clip.y + r.clip.h <= loaded.h, JSON.stringify(r));
};

test("regions: a part never reaches past the picture as Qt loads it, whatever the rounding", () => {
    for (let y = -1100; y <= 1100; y += 37) {
        for (const r of Object.values(span.regions([fhd("A", 0, y), qhd("B", 1920, 0)], { "A+B": 9.3 }, vlad)))
            inside(r);
    }
    // Two 600 mm monitors 14.5 mm apart: asked for 5182x1457, Qt would load 5180x1457.
    for (let gap = 0; gap <= 40; gap += 0.5) {
        for (const r of Object.values(span.regions([qhd("A", 0, 0), qhd("B", 2048, 0)], { "A+B": gap }, vlad)))
            inside(r);
    }
});

test("smaller: the same part from a smaller picture, still inside it as Qt loads it", () => {
    const regions = span.regions([fhd("DP-1", 0, 55), qhd("DP-2", 1920, 0)], { "DP-1+DP-2": 14.5 }, vlad);
    for (const r of Object.values(regions)) {
        assert.equal(span.smaller(r, { width: 4000, height: 4000 }).clip.w, r.clip.w);
        for (let side = 16; side <= 1500; side += 7) {
            const small = span.smaller(r, { width: side, height: side });
            inside(small);
            assert.ok(small.clip.w <= side && small.clip.h <= side, JSON.stringify(small));
        }
    }
});

test("regions: nothing to show without pictures", () => {
    assert.deepEqual(span.regions([fhd("A", 0, 0)], {}, []), {});
});

test("cut: a part to enlarge whose start and width round up on the picture's edge is pulled back inside it", () => {
    // 100.5 picture pixels from 899.5, enlarged twice: rounded, 900 + 101 would end a pixel past the 1000.
    const source = { variant: { path: "/art/a.jpg", width: 1000, height: 500 }, density: 1, x: 0, y: 0 };
    const m = { name: "A", pxW: 201, pxH: 2, mmW: 100.5, mmH: 1, mmX: 899.5, mmY: 0 };
    assert.deepEqual(span.cut(m, source), { path: "/art/a.jpg", image: { w: 1000, h: 500 }, sourceSize: { w: 1000, h: 500 }, clip: { x: 899, y: 0, w: 101, h: 1 } });
});

test("regions: linked monitors still span, with their gap, after they swap sides", () => {
    const before = span.regions([fhd("A", 0, 0), fhd("B", 1920, 0)], { "A+B": 10 }, vlad);
    const after = span.regions([fhd("B", 0, 0), fhd("A", 1920, 0)], { "A+B": 10 }, vlad);
    assert.equal(after.A.path, "/art/7680x2160.jpg");
    assert.deepEqual([after.B.clip, after.A.clip], [before.A.clip, before.B.clip]);
});
