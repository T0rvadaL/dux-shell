process.env.TZ = "Europe/Oslo";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../Common/WallpaperSchedule.js", import.meta.url), "utf8").replace(/^\.pragma.*$/m, ""), context);
const schedule = context;

const at = (h, m = 0, day = 16, month = 11) => new Date(2026, month, day, h, m);
const clock = date => `${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const every = ["chirp_chirp", "still", "village"];
const first = () => 0;
const last = () => 0.999;

test("valid: a name, or random with names to pick from and !names to leave out", () => {
    for (const entry of ["village", "random", "random still village", "random !still", "random still !village"])
        assert.ok(schedule.valid(entry), entry);
    for (const entry of ["", "two names", "!village", "random !", "random  still", " village"])
        assert.ok(!schedule.valid(entry), JSON.stringify(entry));
});

test("slot: the day split evenly from midnight, the last turn ending at the next midnight", () => {
    const turns = [at(0), at(5, 59), at(6), at(17, 30), at(23, 59)].map(now => schedule.slot(4, now));
    assert.deepEqual(turns.map(t => [t.index, clock(t.began), clock(t.upcoming)]), [
        [0, "16 00:00", "16 06:00"], [0, "16 00:00", "16 06:00"], [1, "16 06:00", "16 12:00"],
        [2, "16 12:00", "16 18:00"], [3, "16 18:00", "17 00:00"]
    ]);
    assert.deepEqual([schedule.slot(1, at(13))].map(t => [t.index, clock(t.began), clock(t.upcoming)]), [[0, "16 00:00", "17 00:00"]]);
    const third = schedule.slot(3, at(9));
    assert.deepEqual([third.index, clock(third.began), clock(third.upcoming)], [1, "16 08:00", "16 16:00"]);
});

test("slot: on the days the clocks change the turns still start at the same clock times", () => {
    const turns = (day, month, times) => times.map(([h, m]) => schedule.slot(12, new Date(2026, month, day, h, m))).map(t => [t.index, clock(t.began), clock(t.upcoming)]);
    // 02:00 doesn't exist on 29 March; the turn that would start then starts at 03:00.
    assert.deepEqual(turns(29, 2, [[1, 30], [3, 30], [4, 30], [23, 0]]), [
        [0, "29 00:00", "29 03:00"], [1, "29 03:00", "29 04:00"], [2, "29 04:00", "29 06:00"], [11, "29 22:00", "30 00:00"]
    ]);
    // 02:00 to 03:00 comes twice on 25 October.
    assert.deepEqual(turns(25, 9, [[2, 30], [4, 30]]), [[1, "25 02:00", "25 04:00"], [2, "25 04:00", "25 06:00"]]);
});

test("artwork now: a named entry is that artwork until the next entry", () => {
    const now = schedule.artworkNow(["still", "village"], every, {}, at(14), first);
    assert.deepEqual([now.artwork, clock(now.upcoming), now.state], ["village", "17 00:00", {}]);
});

test("artwork now: random picks from all, the named ones, or all but the !named, never the one shown last when it can", () => {
    const pick = (entry, state = {}, random = first) => schedule.artworkNow([entry], every, state, at(9), random).artwork;
    assert.equal(pick("random"), "chirp_chirp");
    assert.equal(pick("random", {}, last), "village");
    assert.equal(pick("random", { artwork: "chirp_chirp" }), "still");
    assert.equal(pick("random still village"), "still");
    assert.equal(pick("random !chirp_chirp"), "still");
    assert.equal(pick("random !chirp_chirp !still"), "village");
    assert.equal(pick("random village", { artwork: "village" }), "village");
});

test("artwork now: a random pick holds for the rest of its turn, and is new in the next turn", () => {
    const entries = ["random", "random"];
    const morning = schedule.artworkNow(entries, every, {}, at(9), first);
    assert.equal(morning.artwork, "chirp_chirp");
    const later = schedule.artworkNow(entries, every, morning.state, at(11), last);
    assert.equal(later.artwork, "chirp_chirp");
    const evening = schedule.artworkNow(entries, every, { ...later.state, artwork: "chirp_chirp" }, at(13), first);
    assert.equal(evening.artwork, "still");
    assert.notEqual(evening.state.since, morning.state.since);
});

test("artwork now: a held pick that the schedule no longer allows is picked again", () => {
    const state = { since: at(0).getTime(), picked: "still" };
    assert.equal(schedule.artworkNow(["random !still"], every, state, at(9), first).artwork, "chirp_chirp");
});

test("artwork now: a pick by hand wins until the next entry", () => {
    const entries = ["still", "village"];
    const pick = schedule.pick(entries, "chirp_chirp", at(9));
    assert.equal(schedule.artworkNow(entries, every, { pick }, at(11), first).artwork, "chirp_chirp");
    assert.equal(schedule.artworkNow(entries, every, { pick }, at(12), first).artwork, "village");
});

test("artwork now: names the schedule has that the folder doesn't, and an entry that leaves nothing, are errors", () => {
    assert.match(schedule.artworkNow(["random still moon !sun"], every, {}, at(9), first).error, /moon, sun/);
    assert.match(schedule.artworkNow(["random !chirp_chirp !still !village"], every, {}, at(9), first).error, /leaves no artwork/);
});

test("step: next and previous from the last pick, else from what's shown, wrapping around", () => {
    const entries = ["random"];
    assert.equal(schedule.step(entries, every, { artwork: "still" }, at(9), 1).artwork, "village");
    assert.equal(schedule.step(entries, every, { artwork: "village" }, at(9), 1).artwork, "chirp_chirp");
    assert.equal(schedule.step(entries, every, { artwork: "chirp_chirp" }, at(9), -1).artwork, "village");
    const pick = schedule.pick(entries, "still", at(9));
    assert.equal(schedule.step(entries, every, { artwork: "village", pick }, at(10), -1).artwork, "chirp_chirp");
    assert.equal(schedule.step(entries, every, { artwork: "gone" }, at(9), -1).artwork, "village");
    assert.equal(schedule.step(entries, every, {}, at(9), 1).until, at(0, 0, 17).getTime());
    assert.equal(schedule.step(entries, [], {}, at(9), 1), null);
});
