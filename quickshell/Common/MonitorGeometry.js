.pragma library

// Sorted, so the gap stays when the two swap sides.
function pairKey(a, b) {
    return [a.id, b.id].sort().join("+");
}

// Logical sizes are rounded to whole pixels at scales like 1.5.
function near(a, b) {
    return Math.abs(a - b) <= 1;
}

function sideBySide(a, b) {
    const touching = near(a.x + a.w, b.x) || near(b.x + b.w, a.x);
    return touching && a.y < b.y + b.h && b.y < a.y + a.h;
}

function links(group) {
    const placed = [group[0]], result = [];
    while (placed.length < group.length) {
        const a = placed.find(p => group.some(m => !placed.includes(m) && sideBySide(p, m)));
        const b = group.find(m => !placed.includes(m) && sideBySide(a, m));
        result.push([a, b]);
        placed.push(b);
    }
    return result;
}

function place(group, gaps) {
    if (group.length === 1) {
        // Alone, only its shape counts, and its pixels give that exactly.
        group[0].mmW = group[0].pxW;
        group[0].mmH = group[0].pxH;
        return;
    }
    if (group.some(m => !m.mmW)) {
        // Without one monitor's size, mm mean nothing, so the group goes by the layout.
        gaps = {};
        for (const m of group) {
            m.mmW = m.w;
            m.mmH = m.w * m.pxH / m.pxW;
        }
    }
    for (const [a, b] of links(group)) {
        if (b.x > a.x)
            b.mmX = a.mmX + a.mmW + (gaps[pairKey(a, b)] ?? 0);
        else
            b.mmX = a.mmX - b.mmW - (gaps[pairKey(a, b)] ?? 0);
        // Logical pixels differ in size between monitors, so the layout can be true at one height
        // only. At the middle of where they meet, the cursor is off least along the shared edge.
        const mid = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
        b.mmY = a.mmY + (mid - a.y) * a.mmH / a.h - (mid - b.y) * b.mmH / b.h;
    }
}

function pair(a, b, y) {
    const pa = Object.assign({}, a, { "mmX": 0, "mmY": 0 });
    const pb = Object.assign({}, b, { "y": y });
    place([pa, pb], {});
    return [pa, pb];
}

function height(a, b, lower) {
    let best = b.y, bestOff = Infinity;
    for (let y = a.y - b.h + 1; y < a.y + a.h; y++) {
        const off = Math.abs(pair(a, b, y)[1].mmY - lower);
        if (off < bestOff || (off === bestOff && Math.abs(y - b.y) < Math.abs(best - b.y))) {
            best = y;
            bestOff = off;
        }
    }
    return best;
}

function alignment(a, b) {
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    return {
        "left": left,
        "right": right,
        "key": pairKey(left, right),
        "lower": pair(left, right, right.y)[1].mmY
    };
}

function aligned(alignment, lower) {
    return height(alignment.left, alignment.right, lower);
}

function corners(alignment, lower, gap) {
    return [{
            "x": 0,
            "y": 0
        }, {
            "x": alignment.left.mmW + gap,
            "y": lower
        }];
}
