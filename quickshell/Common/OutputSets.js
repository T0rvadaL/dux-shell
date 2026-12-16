.pragma library
.import "OutputModel.js" as OutputModel

// Off monitors count, so turning one off or on brings back the layout saved for that, as unplugging does.
function liveSet(outputs, displayNameMode, compositor) {
    return Object.keys(outputs).map(name => OutputModel.profileIdentifier(outputs[name], name, displayNameMode, compositor) + (outputs[name].enabled === false ? ":off" : "")).sort();
}

function entrySet(entry) {
    const outputs = entry.outputs || {};
    return Object.keys(outputs).map(key => key + (outputs[key].disabled ? ":off" : "")).sort();
}

// Named first, as DMS picks.
function findEntry(data, set) {
    const key = set.join("+");
    const matches = (data.configurations || []).map((entry, index) => ({
                "entry": entry,
                "index": index
            })).filter(match => entrySet(match.entry).join("+") === key);
    return matches.find(match => match.entry.name) ?? matches[0] ?? null;
}

// Within a pixel, as logical sizes are rounded at scales like 1.5.
function touching(a, b) {
    const near = (p, q) => Math.abs(p - q) <= 1;
    const sideBySide = (near(a.x + a.w, b.x) || near(b.x + b.w, a.x)) && a.y < b.y + b.h && b.y < a.y + a.h;
    const stacked = (near(a.y + a.h, b.y) || near(b.y + b.h, a.y)) && a.x < b.x + b.w && b.x < a.x + a.w;
    return sideBySide || stacked;
}

function closeHoles(monitors) {
    let groups = [];
    for (const m of monitors.map(m => Object.assign({}, m))) {
        const joined = groups.filter(g => g.some(n => touching(m, n)));
        groups = groups.filter(g => !joined.includes(g)).concat([[m].concat(...joined)]);
    }
    groups.sort((a, b) => b.length - a.length || Math.min(...a.map(m => m.x)) - Math.min(...b.map(m => m.x)));
    const placed = groups.shift() ?? [];
    const layout = () => {
        const outputs = {};
        for (const m of placed)
            outputs[m.name] = {
                "logical": {
                    "x": m.x,
                    "y": m.y,
                    "width": m.w,
                    "height": m.h,
                    "scale": 1
                }
            };
        return {
            "outputs": outputs,
            "disabled": {},
            "compositor": ""
        };
    };
    while (groups.length > 0) {
        let best = null;
        for (const group of groups) {
            for (const m of group) {
                const to = OutputModel.snapToEdges(layout(), m.name, m.x, m.y, m.w, m.h, false);
                const dx = to.x - m.x, dy = to.y - m.y;
                const distance = Math.hypot(dx, dy);
                const fits = group.every(n => !OutputModel.checkOverlap(layout(), n.name, n.x + dx, n.y + dy, n.w, n.h));
                if (fits && (!best || distance < best.distance))
                    best = {
                        "group": group,
                        "dx": dx,
                        "dy": dy,
                        "distance": distance
                    };
            }
        }
        if (!best)
            break;
        for (const m of best.group) {
            m.x += best.dx;
            m.y += best.dy;
        }
        placed.push(...best.group);
        groups = groups.filter(g => g !== best.group);
    }
    return placed.concat(...groups);
}
