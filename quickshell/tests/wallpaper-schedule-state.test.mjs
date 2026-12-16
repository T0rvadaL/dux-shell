process.env.TZ = "Europe/Oslo";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
const load = (path, globals = {}) => {
    const context = vm.createContext(globals);
    vm.runInContext(readFileSync(new URL(path, import.meta.url), "utf8").replace(/^\.(pragma|import).*$/gm, ""), context);
    return context;
};
const geometry = load("../Common/MonitorGeometry.js");
const span = load("../Common/WallpaperSpan.js", { Geometry: geometry });
const schedule = load("../Common/WallpaperSchedule.js");
const state = load("../Services/WallpaperScheduleState.js", { Schedule: schedule, Span: span });

const mon = (name, x, y, w, h, pxW, pxH, mmW) => ({ name, id: name, x, y, w, h, pxW, pxH, mmW, mmH: mmW * pxH / pxW });
const desk = [mon("DP-1", 0, 55, 1920, 1080, 1920, 1080, 530), mon("DP-2", 1920, 0, 2048, 1152, 2560, 1440, 600)];
const item = (path, width, height) => ({ path, width, height });
const found = {
    "village": [item("/w/village/7680x2160.jpg", 7680, 2160), item("/w/village/3840x2160.jpg", 3840, 2160)],
    "still": [item("/w/still/3840x2160.jpg", 3840, 2160)]
};
const at = (h, m = 0) => new Date(2026, 11, 16, h, m);
const show = input => plain(state.show(Object.assign({ entries: ["village", "still"], found, folder: "/w", state: {}, now: at(9), random: () => 0, monitors: desk, gaps: { "DP-1+DP-2": 14.5 } }, input)));

test("library: each folder in the schedule's folder is an artwork, the pictures in it its sizes", () => {
    const items = [
        item("/w/village/7680x2160.jpg", 7680, 2160),
        item("/w/village/deep/3840x2160.jpg", 3840, 2160),
        item("/w/loose.jpg", 1920, 1080),
        item("/w2/other/a.jpg", 1920, 1080),
        item("/w/unknown/a.jpg", 0, 0),
        { path: "/w/kde/package", variants: [item("/w/kde/package/1920x1080.png", 1920, 1080)] }
    ];
    assert.deepEqual(plain(state.library(items, "/w")), {
        "village": [item("/w/village/7680x2160.jpg", 7680, 2160), item("/w/village/deep/3840x2160.jpg", 3840, 2160)],
        "kde": [item("/w/kde/package/1920x1080.png", 1920, 1080)]
    });
});

test("warnings: a missing folder, one without artwork, a cut-short listing, and names it doesn't have", () => {
    assert.deepEqual(plain(state.warnings({ missing: ["/w"] }, "/w", ["random"], {})), ["The wallpaper folder /w doesn't exist."]);
    assert.deepEqual(plain(state.warnings({}, "/w", ["moon"], {})), ["The wallpaper folder /w has no artwork folders with pictures in them."]);
    assert.deepEqual(plain(state.warnings({ truncated: true }, "/w", ["random !moon still"], found)), [
        "The wallpaper folder /w has too many pictures; only some were listed.",
        "The wallpaper schedule names artwork that isn't in /w (yet): moon"
    ]);
    assert.deepEqual(plain(state.warnings({}, "/w", ["village", "random"], found)), []);
});

test("path: a picture's file URL decoded back to its path", () => {
    assert.equal(state.path("file:///w/a%20b/c%23%25.jpg"), "/w/a b/c#%.jpg");
    assert.equal(state.path("/w/a b/c.jpg"), "/w/a b/c.jpg");
});

test("show: before the folder is listed, the artwork shown last keeps its cut and nothing else changes", () => {
    const before = show({ found: null, state: { artwork: "village", sizes: found.village } });
    assert.deepEqual(Object.keys(before), ["regions"]);
    assert.equal(before.regions["DP-2"].path, "/w/village/7680x2160.jpg");
    assert.deepEqual(show({ found: null, state: { sizes: "junk" } }), { regions: {} });
});

test("show: the artwork for now, cut for the monitors, and the state to keep, until the next turn", () => {
    const now = show({ now: at(14) });
    assert.deepEqual(Object.keys(now.regions), ["DP-1", "DP-2"]);
    assert.equal(now.regions["DP-1"].path, "/w/still/3840x2160.jpg");
    assert.equal(now.wait, at(24).toISOString());
    assert.deepEqual(now.state, { artwork: "still", sizes: found.still });
});

test("show: a problem waits for the next turn, keeping the picture, and is warned about only with artwork to choose from", () => {
    assert.deepEqual(show({ entries: ["moon", "still"] }), {
        wait: at(12).toISOString(),
        warning: "The wallpaper schedule names artwork that isn't in /w (yet): moon"
    });
    assert.deepEqual(show({ entries: ["random !village !still"] }), {
        wait: at(24).toISOString(),
        warning: "The wallpaper schedule's `random !village !still` leaves no artwork to choose from"
    });
    assert.deepEqual(show({ entries: ["random"], found: {} }), { wait: at(24).toISOString(), warning: null });
});
