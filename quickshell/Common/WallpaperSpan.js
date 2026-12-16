.pragma library

.import "MonitorGeometry.js" as Geometry

// As much as DMS's own fit check allows; more is too soft.
const MAX_UPSCALE = 1.5;

function linked(a, b, gaps) {
    return Geometry.sideBySide(a, b) && Geometry.pairKey(a, b) in gaps;
}

function groups(monitors, gaps) {
    let result = [];
    for (const m of monitors) {
        const joined = result.filter(g => g.some(n => linked(m, n, gaps)));
        result = result.filter(g => !joined.includes(g));
        result.push([m].concat(...joined));
    }
    return result.map(g => g.slice().sort((a, b) => a.x - b.x || a.y - b.y));
}

// Gaps don't count: the picture is cut to them.
function compatible(variant, group) {
    const shape = group.reduce((sum, m) => sum + m.pxW / m.pxH, 0);
    return Math.abs(variant.width - shape * variant.height) <= 1;
}

function bounds(group) {
    const left = Math.min(...group.map(m => m.mmX));
    const top = Math.min(...group.map(m => m.mmY));
    return {
        "left": left,
        "top": top,
        "w": Math.max(...group.map(m => m.mmX + m.mmW)) - left,
        "h": Math.max(...group.map(m => m.mmY + m.mmH)) - top,
        "need": Math.max(...group.map(m => m.pxW / m.mmW))
    };
}

function choose(group, variants) {
    const box = bounds(group);
    const density = v => Math.min(v.width / box.w, v.height / box.h);
    const rank = v => {
        const d = density(v);
        const crop = Math.round((1 - box.w * box.h * d * d / (v.width * v.height)) * 1e6) / 1e6;
        const enlarge = box.need / d > 1 + 1e-9;
        const exact = crop === 0 && Math.round(box.need / d * 1e9) === 1e9;
        return [exact ? 0 : 1, enlarge ? 1 : 0, crop, enlarge ? box.need / d : -d];
    };
    const before = (a, b) => {
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i])
                return a[i] < b[i];
        }
        return false;
    };
    const fits = group.length === 1 ? variants : variants.filter(v => compatible(v, group) && box.need / density(v) <= MAX_UPSCALE + 1e-9);
    let best = null;
    for (const v of fits) {
        if (!best || before(rank(v), rank(best)))
            best = v;
    }
    if (!best)
        return null;
    const d = density(best);
    return {
        "variant": best,
        "density": d,
        "x": box.left - (best.width / d - box.w) / 2,
        "y": box.top - (best.height / d - box.h) / 2
    };
}

// Given a width and a height, Qt keeps the shape by the smaller of the two, so the width can come out a pixel or two
// short. Given a width only, it rounds the height. It never enlarges while loading.
function loadedSize(image, width) {
    return width < image.w ? {
        "w": width,
        "h": Math.round(image.h * (width / image.w))
    } : {
        "w": image.w,
        "h": image.h
    };
}

// A part to enlarge is cut at the picture's own size and stretched when drawn, as Qt can't enlarge while loading.
function cut(m, source) {
    const v = source.variant;
    const image = {
        "w": v.width,
        "h": v.height
    };
    const x = (m.mmX - source.x) * source.density;
    const y = (m.mmY - source.y) * source.density;
    const scale = m.pxW / (m.mmW * source.density);
    const shrink = scale <= 1 + 1e-9;
    const size = loadedSize(image, shrink ? Math.round(v.width * scale) : v.width);
    const at = shrink ? scale : 1;
    const w = Math.min(shrink ? m.pxW : Math.round(m.pxW / scale), size.w);
    const h = Math.min(shrink ? m.pxH : Math.round(m.pxH / scale), size.h);
    return {
        "path": v.path,
        "image": image,
        "sourceSize": size,
        "clip": {
            "x": clamp(x * at, size.w - w),
            "y": clamp(y * at, size.h - h),
            "w": w,
            "h": h
        }
    };
}

function clamp(value, room) {
    return Math.max(0, Math.min(Math.round(value), room));
}

function smaller(region, size) {
    const k = Math.min(1, size.width / region.clip.w, size.height / region.clip.h);
    if (k >= 1)
        return region;
    const whole = loadedSize(region.image, Math.round(region.sourceSize.w * k));
    const w = Math.min(Math.round(region.clip.w * k), whole.w);
    const h = Math.min(Math.round(region.clip.h * k), whole.h);
    return {
        "path": region.path,
        "image": region.image,
        "sourceSize": whole,
        "clip": {
            "x": clamp(region.clip.x * k, whole.w - w),
            "y": clamp(region.clip.y * k, whole.h - h),
            "w": w,
            "h": h
        }
    };
}

function regions(monitors, gaps, variants) {
    const result = {};
    const show = group => {
        const placed = group.map(m => Object.assign({}, m, {
                "mmX": 0,
                "mmY": 0
            }));
        Geometry.place(placed, gaps);
        const source = choose(placed, variants);
        if (!source)
            return false;
        for (const m of placed)
            result[m.name] = cut(m, source);
        return true;
    };
    if (variants.length === 0)
        return result;
    for (const group of groups(monitors, gaps)) {
        if (!show(group)) {
            for (const m of group)
                show([m]);
        }
    }
    return result;
}
