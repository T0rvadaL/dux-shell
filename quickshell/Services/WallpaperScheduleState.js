.pragma library

.import "../Common/WallpaperSchedule.js" as Schedule
.import "../Common/WallpaperSpan.js" as Span

function library(items, folder) {
    const result = {};
    for (const item of items) {
        if (!item.path.startsWith(folder + "/"))
            continue;
        const parts = item.path.slice(folder.length + 1).split("/");
        if (parts.length < 2)
            continue;
        const sizes = item.variants?.length > 0 ? item.variants : [
            {
                "path": item.path,
                "width": item.width ?? 0,
                "height": item.height ?? 0
            }
        ];
        const known = sizes.filter(size => size.width > 0 && size.height > 0);
        if (known.length > 0)
            result[parts[0]] = (result[parts[0]] ?? []).concat(known);
    }
    return result;
}

function warnings(listing, folder, entries, found) {
    const result = [];
    const artworks = Object.keys(found);
    if ((listing.missing ?? []).length > 0)
        result.push("The wallpaper folder " + folder + " doesn't exist.");
    else if (artworks.length === 0)
        result.push("The wallpaper folder " + folder + " has no artwork folders with pictures in them.");
    if (listing.truncated)
        result.push("The wallpaper folder " + folder + " has too many pictures; only some were listed.");
    const named = new Set([].concat(...entries.map(entry => Schedule.words(entry))).filter(word => word !== "random").map(word => word.replace(/^!/, "")));
    const missing = Array.from(named).filter(name => !(name in found));
    if (missing.length > 0 && artworks.length > 0)
        result.push(unknown(folder, missing));
    return result;
}

function unknown(folder, names) {
    return "The wallpaper schedule names artwork that isn't in " + folder + " (yet): " + names.join(", ");
}

function path(source) {
    const text = source.toString();
    return text.startsWith("file://") ? decodeURIComponent(text.slice(7)) : text;
}

// found is null until the folder is listed.
function show(input) {
    if (!input.found) {
        // The artwork shown last keeps its cut, so the picture on screen doesn't jump at login.
        const saved = input.state.sizes;
        return {
            "regions": Span.regions(input.monitors, input.gaps, Array.isArray(saved) ? saved : [])
        };
    }
    const artworks = Object.keys(input.found).sort();
    const nextTurn = Schedule.slot(input.entries.length, input.now).upcoming;
    const result = Schedule.artworkNow(input.entries, artworks, input.state, input.now, input.random);
    if (result.error)
        return {
            "wait": nextTurn,
            "warning": artworks.length > 0 ? result.error : null
        };
    const sizes = input.found[result.artwork];
    if (!sizes)
        return {
            "wait": nextTurn,
            "warning": unknown(input.folder, [result.artwork])
        };
    return {
        "regions": Span.regions(input.monitors, input.gaps, sizes),
        "wait": result.upcoming,
        "state": Object.assign({}, result.state, {
            "artwork": result.artwork,
            "sizes": sizes
        })
    };
}
