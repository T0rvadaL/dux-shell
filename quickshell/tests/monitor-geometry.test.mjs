import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../Common/MonitorGeometry.js", import.meta.url), "utf8").replace(/^\.pragma.*$/m, ""), context);
const geometry = new Proxy(context, { get: (target, name) => (...args) => plain(target[name](...args)) });

const mon = (name, x, y, w, h, pxW, pxH, mmW) => ({ name, id: name, x, y, w, h, pxW, pxH, mmW, mmH: mmW * pxH / pxW, mmX: 0, mmY: 0 });
const fhd = (name, x, y) => mon(name, x, y, 1920, 1080, 1920, 1080, 530);
const qhd = (name, x, y) => mon(name, x, y, 2048, 1152, 2560, 1440, 600);
const placed = (group, gaps = {}) => {
    const copy = plain(group);
    context.place(copy, gaps);
    return copy.map(m => [m.name, m.mmX, m.mmY]);
};
const closest = (left, right, lower, moving) => {
    const off = dy => {
        const [l, r] = [left, right].map(m => m === moving ? { ...m, y: m.y + dy } : m);
        return Math.abs(geometry.pair(l, r, r.y)[1].mmY - lower);
    };
    assert.ok(off(0) <= off(-1) && off(0) <= off(1), `${moving.name} at ${moving.y} is not the closest pixel to ${lower} mm`);
};

test("side by side: edges within a pixel of touching and some height in common", () => {
    const a = fhd("A", 0, 0);
    assert.deepEqual([1920, 1921, 1919, 1922].map(x => geometry.sideBySide(a, fhd("B", x, 0))), [true, true, true, false]);
    assert.deepEqual([1079, 1080, -1079, -1080].map(y => geometry.sideBySide(a, fhd("B", 1920, y))), [true, false, true, false]);
    assert.equal(geometry.sideBySide(fhd("B", -1920, 500), a), true);
});

test("links: a group is laid out from its first monitor, each next one beside one already placed", () => {
    const column = [fhd("L", 0, 300), fhd("R1", 1920, 0), fhd("R2", 1920, 1080)];
    assert.deepEqual(geometry.links(column).map(l => l.map(m => m.name)), [["L", "R1"], ["L", "R2"]]);
    const tall = mon("B", 1920, 0, 1920, 2160, 2160, 3840, 600);
    const hooked = [fhd("A", 0, 0), fhd("C", 0, 1080), tall];
    assert.deepEqual(geometry.links(hooked).map(l => l.map(m => m.name)), [["A", "B"], ["B", "C"]]);
});

test("place: the layout is true half way up the edge the two share, the gap between the pictures kept", () => {
    // Tops level share 0..1080, so the middle is 540 px down both: 540 * 530/1920 mm on A, 540 * 600/2048 mm on B.
    const level = 540 * 530 / 1920 - 540 * 600 / 2048;
    assert.deepEqual(placed([fhd("A", 0, 0), qhd("B", 1920, 0)], { "A+B": 10 }), [["A", 0, 0], ["B", 540, level]]);
    assert.deepEqual(placed([fhd("A", 2048, 0), qhd("B", 0, 0)], { "A+B": 7.5 }), [["A", 0, 0], ["B", -607.5, level]]);
    // They share 55..1135, so the middle is 595: 540 px down A, 595 px down B.
    assert.deepEqual(placed([fhd("A", 0, 55), qhd("B", 1920, 0)]), [["A", 0, 0], ["B", 530, 540 * 530 / 1920 - 595 * 600 / 2048]]);
});

test("place: with the same mm per pixel, edges lined up in the layout line up on the desk", () => {
    assert.deepEqual(placed([fhd("A", 0, 0), fhd("B", 1920, 0)]), [["A", 0, 0], ["B", 530, 0]]);
    assert.deepEqual(placed([fhd("A", 0, 0), fhd("B", 1920, 192)]), [["A", 0, 0], ["B", 530, 53]]);
});

test("place: a pixel lower in the layout is lower on the desk by between the two pixel sizes, without jumps", () => {
    const a = fhd("A", 0, 0), sizes = [530 / 1920, 600 / 2048];
    for (const b of [qhd("B", 1920, 0), qhd("B", -2048, 0)]) {
        for (let y = a.y - b.h + 1; y < a.y + a.h - 1; y++) {
            const step = geometry.pair(a, b, y + 1)[1].mmY - geometry.pair(a, b, y)[1].mmY;
            assert.ok(step >= Math.min(...sizes) - 1e-9 && step <= Math.max(...sizes) + 1e-9, `${step} mm at ${y}`);
        }
    }
});

test("place: a monitor alone goes by its pixels; a group with one of unknown size goes by the layout and drops the gaps", () => {
    const alone = [qhd("A", 0, 0)];
    context.place(alone, {});
    assert.deepEqual([alone[0].mmW, alone[0].mmH], [2560, 1440]);
    const unsized = plain([mon("A", 0, 0, 1920, 1080, 1920, 1080, 0), qhd("B", 1920, 0)]);
    context.place(unsized, { "A+B": 10 });
    assert.deepEqual(unsized.map(m => [m.mmX, m.mmY, m.mmW, m.mmH]), [[0, 0, 1920, 1080], [1920, 0, 2048, 1152]]);
});

test("height: the whole-pixel height for a distance in mm, on either side, the nearest pixel in between", () => {
    const a = fhd("A", 0, 0);
    for (const b of [qhd("B", 1920, 0), qhd("B", -2048, 0)]) {
        for (let y = a.y - b.h + 1; y < a.y + a.h; y++)
            assert.equal(geometry.height(a, { ...b, y: 0 }, geometry.pair(a, b, y)[1].mmY), y);
    }
    const [at10, at11] = [10, 11].map(y => geometry.pair(a, qhd("B", 1920, y), y)[1].mmY);
    assert.deepEqual([0.3, 0.7].map(t => geometry.height(a, qhd("B", 1920, 0), at10 + t * (at11 - at10))), [10, 11]);
});

test("alignment: the left one, the right one, their key and how far the right one's top is below, given in either order", () => {
    const [a, b] = [fhd("DP-1", 0, 55), qhd("DP-2", 1920, 0)];
    const lower = 540 * 530 / 1920 - 595 * 600 / 2048;
    for (const desk of [geometry.alignment(a, b), geometry.alignment(b, a)])
        assert.deepEqual([desk.left.name, desk.right.name, desk.key, desk.lower], ["DP-1", "DP-2", "DP-1+DP-2", lower]);
});

test("aligned: the same distance keeps the height; a new one moves the right monitor to the closest pixel", () => {
    const desk = geometry.alignment(fhd("A", 0, 55), qhd("B", 1920, 0));
    assert.equal(geometry.aligned(desk, desk.lower), 0);
    const y = geometry.aligned(desk, desk.lower + 10);
    assert.ok(y > 0);
    closest(desk.left, { ...desk.right, y }, desk.lower + 10, { ...desk.right, y });

    // A 27" turned upright, 340 mm wide, left of a 24".
    const upright = geometry.alignment(mon("U", 0, 0, 1440, 2560, 1440, 2560, 340), fhd("A", 1440, 800));
    assert.equal(geometry.aligned(upright, upright.lower), 800);
    const raised = geometry.aligned(upright, upright.lower - 10);
    assert.ok(raised < 800);
    closest(upright.left, { ...upright.right, y: raised }, upright.lower - 10, { ...upright.right, y: raised });
});

test("corners: the left one at 0, the right one past its width and the gap, at the distance below", () => {
    const desk = geometry.alignment(fhd("A", 0, 55), qhd("B", 1920, 0));
    assert.deepEqual(geometry.corners(desk, -25, 14.5), [{ x: 0, y: 0 }, { x: 544.5, y: -25 }]);
});

test("pairKey: the same key for two monitors whichever side each is on, so a gap stays when they swap", () => {
    assert.equal(geometry.pairKey(fhd("DP-2", 0, 0), fhd("DP-1", 1920, 0)), "DP-1+DP-2");
    assert.equal(geometry.pairKey(fhd("DP-1", 0, 0), fhd("DP-2", 1920, 0)), "DP-1+DP-2");
    const swapped = placed([fhd("DP-2", 0, 0), fhd("DP-1", 1920, 0)], { "DP-1+DP-2": 10 });
    assert.equal(swapped[1][1], 540);
});
