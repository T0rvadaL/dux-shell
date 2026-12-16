.pragma library

const DAY = 24 * 60 * 60 * 1000;

function valid(entry) {
    return /^(random( !?[^\s!]+)*|[^\s!]+)$/.test(entry);
}

function words(entry) {
    return entry.trim().split(/\s+/);
}

// By the clock, not time elapsed, so on the days the clocks change the turns still start at the same times.
function slot(count, now) {
    const elapsed = ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
    const length = DAY / count;
    const index = Math.min(Math.floor(elapsed / length), count - 1);
    const at = ms => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, ms);
    return {
        "index": index,
        "began": at(index * length),
        "upcoming": index === count - 1 ? at(DAY) : at((index + 1) * length)
    };
}

function artworkNow(entries, every, state, now, random) {
    const turn = slot(entries.length, now);
    const result = (artwork, kept) => ({
            "artwork": artwork,
            "upcoming": turn.upcoming,
            "state": kept ?? state
        });
    if (state.pick?.until === turn.upcoming.getTime())
        return result(state.pick.artwork);
    const [name, ...names] = words(entries[turn.index]);
    if (name !== "random")
        return result(name);
    const unknown = names.map(n => n.replace(/^!/, "")).filter(n => !every.includes(n));
    if (unknown.length > 0)
        return {
            "error": "The wallpaper schedule names artwork that isn't in the folder: " + unknown.join(", ")
        };
    const named = names.filter(n => !n.startsWith("!"));
    const choices = (named.length > 0 ? named : every).filter(a => !names.includes("!" + a));
    if (choices.length === 0)
        return {
            "error": "The wallpaper schedule's `" + entries[turn.index] + "` leaves no artwork to choose from"
        };
    const since = turn.began.getTime();
    if (state.since === since && choices.includes(state.picked))
        return result(state.picked);
    const others = choices.filter(a => a !== state.artwork);
    const pool = others.length > 0 ? others : choices;
    const picked = pool[Math.floor(random() * pool.length)];
    return result(picked, Object.assign({}, state, {
        "since": since,
        "picked": picked
    }));
}

function step(entries, every, state, now, by) {
    if (every.length === 0)
        return null;
    const upcoming = slot(entries.length, now).upcoming.getTime();
    const current = state.pick?.until === upcoming ? state.pick.artwork : state.artwork;
    const index = every.indexOf(current);
    const artwork = index >= 0 ? every[(index + by + every.length) % every.length] : every[by > 0 ? 0 : every.length - 1];
    return pick(entries, artwork, now);
}

function pick(entries, artwork, now) {
    return {
        "artwork": artwork,
        "until": slot(entries.length, now).upcoming.getTime()
    };
}
