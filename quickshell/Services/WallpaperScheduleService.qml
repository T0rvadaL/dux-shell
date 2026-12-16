pragma Singleton
pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import qs.Common
import qs.Services
import qs.Modules.Settings.DisplayConfig
import "../Common/WallpaperFormats.js" as WallpaperFormats
import "../Common/WallpaperSchedule.js" as Schedule
import "../Common/WallpaperSpan.js" as Span
import "WallpaperScheduleState.js" as State

Singleton {
    id: root

    readonly property var log: Log.scoped("WallpaperScheduleService")

    readonly property var entries: Array.isArray(SettingsData.wallpaperSchedule) ? SettingsData.wallpaperSchedule : []
    readonly property bool active: entries.length > 0 && entries.every(entry => typeof entry === "string" && Schedule.valid(entry))
    readonly property string folder: Paths.expandTilde(SettingsData.wallpaperScheduleFolder).replace(/\/+$/, "")
    readonly property bool connected: DMSService.capabilities.includes("wallpaper")

    property var library: null
    property var regions: ({})
    property int requestId: 0
    // So a problem is logged once, not at every turn, until the schedule, the folder or its contents change.
    property var warned: ({})

    readonly property var artworks: Object.keys(library ?? {}).sort()

    onActiveChanged: {
        if (!active && (SettingsData.wallpaperSchedule?.length ?? 0) > 0)
            warn("The wallpaper schedule should be a list of artwork names and `random [name ...] [!name ...]` entries, not " + JSON.stringify(SettingsData.wallpaperSchedule));
        reload();
    }
    onFolderChanged: {
        warned = {};
        reload();
    }
    onConnectedChanged: reload()
    onEntriesChanged: {
        warned = {};
        Qt.callLater(show);
    }
    Component.onCompleted: {
        reload();
        Qt.callLater(show);
    }

    Connections {
        target: DisplayConfigState
        function onAllOutputsChanged() {
            Qt.callLater(root.show);
        }
        function onPendingChangesChanged() {
            Qt.callLater(root.show);
        }
        function onGapsMmChanged() {
            Qt.callLater(root.show);
        }
    }

    // Switching between light and dark brings back that mode's wallpapers.
    Connections {
        target: SessionData
        function onMonitorWallpapersChanged() {
            Qt.callLater(root.show);
        }
    }

    Connections {
        target: Quickshell
        function onScreensChanged() {
            Qt.callLater(root.show);
        }
    }

    // Listing again at each turn also picks up artwork added since.
    Timer {
        id: tick
        repeat: false
        onTriggered: root.reload()
    }

    // The timer doesn't count time asleep.
    Connections {
        target: SessionService
        function onSessionResumed() {
            root.reload();
        }
    }

    function warn(message) {
        if (!message || message in warned)
            return;
        warned = Object.assign({}, warned, {
            [message]: true
        });
        log.warn(message);
    }

    function waitUntil(time) {
        tick.interval = Math.max(1000, time.getTime() - Date.now());
        tick.restart();
    }

    function reload() {
        const request = ++requestId;
        if (!active) {
            library = null;
            regions = {};
            return;
        }
        if (!connected)
            return;
        DMSService.sendRequest("wallpaper.list", {
            "folders": [
                {
                    "path": folder,
                    "recursive": true
                }
            ],
            "extensions": WallpaperFormats.extensions(false),
            "dimensions": true
        }, response => {
            if (request !== requestId)
                return;
            if (response.error) {
                warn("Can't list " + folder + ": " + response.error);
                waitUntil(Schedule.slot(entries.length, new Date()).upcoming);
                return;
            }
            const listing = response.result ?? {};
            const found = State.library(listing.items ?? [], folder);
            if (JSON.stringify(found) !== JSON.stringify(library))
                warned = {};
            library = found;
            for (const message of State.warnings(listing, folder, entries, found))
                warn(message);
            show();
        });
    }

    function monitors() {
        return Quickshell.screens.map(screen => screen.name).filter(name => {
            const od = DisplayConfigState.allOutputs[name];
            return od?.connected && od.logical && !DisplayConfigState.isOutputDisabled(name);
        }).map(name => DisplayConfigState.alignmentMonitor(name));
    }

    function saveState(state) {
        if (JSON.stringify(state) !== JSON.stringify(SessionData.wallpaperScheduleState))
            SessionData.set("wallpaperScheduleState", state);
    }

    function show() {
        if (!active)
            return;
        const next = State.show({
            "entries": entries,
            "found": library,
            "folder": folder,
            "state": SessionData.wallpaperScheduleState ?? {},
            "now": new Date(),
            "random": Math.random,
            "monitors": monitors(),
            "gaps": DisplayConfigState.gapsMm
        });
        warn(next.warning);
        if (next.wait)
            waitUntil(next.wait);
        if (next.regions)
            regions = next.regions;
        if (!next.state)
            return;
        if (!SessionData.perMonitorWallpaper)
            SessionData.setPerMonitorWallpaper(true);
        for (const name in regions) {
            if (SessionData.getMonitorWallpaper(name) !== regions[name].path)
                SessionData.setMonitorWallpaper(name, regions[name].path);
        }
        saveState(next.state);
    }

    function choose(pick) {
        if (!library)
            return "ERROR: The wallpaper folder isn't listed yet";
        if (!pick)
            return "ERROR: No artwork in " + folder;
        saveState(Object.assign({}, SessionData.wallpaperScheduleState ?? {}, {
            "pick": pick
        }));
        show();
        return pick.artwork;
    }

    function part(screenName, source) {
        const region = regions[screenName];
        return region && source && State.path(source) === region.path ? region : null;
    }

    function scaled(screenName, source, size) {
        const region = part(screenName, source);
        return region ? Span.smaller(region, size) : null;
    }

    // A width only: given both, Qt can load the picture a pixel or two narrower than the cut expects.
    function sourceSize(screenName, source, size) {
        const region = scaled(screenName, source, size);
        return region ? Qt.size(region.sourceSize.w, 0) : size;
    }

    function sourceClipRect(screenName, source, size) {
        const region = scaled(screenName, source, size);
        return region ? Qt.rect(region.clip.x, region.clip.y, region.clip.w, region.clip.h) : undefined;
    }

    function fillMode(screenName, source, otherwise) {
        return part(screenName, source) ? Image.Stretch : otherwise;
    }

    IpcHandler {
        target: "wallpaperSchedule"

        function next(): string {
            return root.active ? root.choose(Schedule.step(root.entries, root.artworks, SessionData.wallpaperScheduleState ?? {}, new Date(), 1)) : "ERROR: No wallpaper schedule";
        }

        function prev(): string {
            return root.active ? root.choose(Schedule.step(root.entries, root.artworks, SessionData.wallpaperScheduleState ?? {}, new Date(), -1)) : "ERROR: No wallpaper schedule";
        }

        function show(artwork: string): string {
            if (!root.active)
                return "ERROR: No wallpaper schedule";
            if (!root.library)
                return "ERROR: The wallpaper folder isn't listed yet";
            if (!root.artworks.includes(artwork))
                return "ERROR: No artwork " + artwork + " in " + root.folder;
            return root.choose(Schedule.pick(root.entries, artwork, new Date()));
        }

        function get(): string {
            return SessionData.wallpaperScheduleState?.artwork ?? "";
        }
    }
}
