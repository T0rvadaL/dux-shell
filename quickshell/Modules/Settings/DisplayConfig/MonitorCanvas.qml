import QtQuick
import qs.Common
import qs.Services
import qs.DCommon.Widgets
import qs.Modules.Settings.Widgets

Rectangle {
    id: root

    property string draggingOutput: ""
    readonly property bool identifyActive: draggingOutput !== "" || identifyButton.pressed

    property var filteredOutputs: {
        void (DisplayConfigState.pendingHyprlandChanges);
        void (DisplayConfigState.pendingNiriChanges);
        const all = DisplayConfigState.allOutputs || {};
        const keys = Object.keys(all);
        return keys.filter(k => {
            const od = all[k];
            const isConnected = od?.connected ?? false;
            if (!isConnected)
                return SettingsData.displayShowDisconnected;
            if (CompositorService.isHyprland && DisplayConfigState.getHyprlandSetting(od, k, "disabled", false))
                return false;
            if (CompositorService.isNiri && (DisplayConfigState.getNiriSetting(od, k, "disabled", false) || DisplayConfigState.isNiriOutputLeased(od, k)))
                return false;
            return od.enabled !== false;
        });
    }

    property var filteredBounds: {
        const all = DisplayConfigState.allOutputs || {};
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const name of filteredOutputs) {
            const output = all[name];
            if (!output?.logical)
                continue;
            const x = output.logical.x;
            const y = output.logical.y;
            const size = DisplayConfigState.getLogicalSize(output);
            const w = size.w || 1920;
            const h = size.h || 1080;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x + w);
            maxY = Math.max(maxY, y + h);
        }
        if (minX === Infinity)
            return {
                minX: 0,
                minY: 0,
                width: 1920,
                height: 1080
            };
        return {
            minX: minX,
            minY: minY,
            width: maxX - minX,
            height: maxY - minY
        };
    }

    signal linkRequested(var spot)

    width: parent.width
    height: 280
    radius: Theme.cornerRadius
    color: SettingsMetrics.rowColor
    border.color: Theme.outlineMedium
    border.width: Theme.layerOutlineWidth

    Item {
        id: canvas
        anchors.fill: parent
        anchors.margins: Theme.spacingL

        property var bounds: root.filteredBounds
        property real scaleFactor: {
            if (bounds.width === 0 || bounds.height === 0)
                return 0.1;
            const padding = Theme.spacingL * 2;
            const scaleX = (width - padding) / bounds.width;
            const scaleY = (height - padding) / bounds.height;
            return Math.min(scaleX, scaleY);
        }
        property point offset: Qt.point((width - bounds.width * scaleFactor) / 2 - bounds.minX * scaleFactor, (height - bounds.height * scaleFactor) / 2 - bounds.minY * scaleFactor)

        Repeater {
            model: root.filteredOutputs

            delegate: MonitorRect {
                required property string modelData
                outputName: modelData
                outputData: DisplayConfigState.allOutputs[modelData]
                canvasScaleFactor: canvas.scaleFactor
                canvasOffset: canvas.offset
                onIsDraggingChanged: {
                    if (isDragging) {
                        root.draggingOutput = outputName;
                        return;
                    }
                    if (root.draggingOutput === outputName)
                        root.draggingOutput = "";
                }
            }
        }

        Repeater {
            model: root.draggingOutput === "" ? DisplayConfigState.linkSpots() : []

            delegate: Item {
                id: spot
                required property var modelData
                readonly property bool linked: modelData.key in DisplayConfigState.gapsMm
                x: modelData.x * canvas.scaleFactor + canvas.offset.x
                y: modelData.y * canvas.scaleFactor + canvas.offset.y
                z: 150

                Rectangle {
                    visible: spot.linked
                    anchors.centerIn: parent
                    width: 2 * Theme.outlineWidthFocused
                    height: Math.max(0, (spot.modelData.bottom - spot.modelData.top) * canvas.scaleFactor - 2 * Theme.cornerRadius)
                    radius: width / 2
                    color: Theme.primary
                }

                Rectangle {
                    anchors.centerIn: parent
                    width: button.width + 2 * Theme.spacingXS
                    height: width
                    radius: width / 2
                    color: root.color
                }

                DActionButton {
                    id: button
                    anchors.centerIn: parent
                    buttonSize: Theme.iconSizeSmall + Theme.spacingS
                    iconColor: spot.linked ? Theme.onPrimary : Theme.surfaceVariantText
                    backgroundColor: spot.linked ? Theme.primary : SettingsMetrics.controlColor
                    tooltipText: spot.linked ? I18n.tr("Compatible wallpapers span %1 and %2. Click to adjust, right-click to unlink").arg(spot.modelData.left).arg(spot.modelData.right) : I18n.tr("Span compatible wallpapers across %1 and %2").arg(spot.modelData.left).arg(spot.modelData.right)
                    onClicked: root.linkRequested(spot.modelData)

                    DIcon {
                        anchors.centerIn: parent
                        anchors.alignWhenCentered: false
                        anchors.verticalCenterOffset: emCenterShift()
                        smoothTransform: true
                        name: spot.linked ? "link" : "link_off"
                        size: Theme.iconSizeSmall
                        color: button.iconColor
                    }

                    TapHandler {
                        acceptedButtons: Qt.RightButton
                        onTapped: {
                            if (spot.linked)
                                DisplayConfigState.setGap(spot.modelData.key, null);
                        }
                    }
                }
            }
        }
    }

    DActionButton {
        id: identifyButton
        anchors.top: parent.top
        anchors.right: parent.right
        anchors.margins: Theme.spacingS
        iconName: "badge"
        iconColor: pressed ? Theme.primary : Theme.surfaceVariantText
        tooltipText: I18n.tr("Identify", "button for identifying monitor positions")
        z: 200
    }
}
