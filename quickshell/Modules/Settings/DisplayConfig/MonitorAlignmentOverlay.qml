import QtQuick
import QtQuick.Shapes
import Quickshell
import Quickshell.Wayland
import qs.Common
import qs.Services
import qs.DCommon.Widgets
import "../../../Common/MonitorGeometry.js" as MonitorGeometry

Scope {
    id: root

    required property var alignment
    required property real startGap
    required property bool linked
    property string problem: ""

    readonly property var monitors: [alignment.left, alignment.right]
    // Both in mm: how far the right one's top is below the left one's, and the gap.
    property real lower: alignment.lower
    property real gap: startGap
    readonly property string focusName: {
        const focused = CompositorService.getFocusedScreen()?.name;
        return monitors.some(m => m.name === focused) ? focused : monitors[0].name;
    }

    signal saved(real lower, real gap)
    signal unlinked
    signal cancelled

    onLowerChanged: problem = ""
    onGapChanged: problem = ""

    readonly property var corners: MonitorGeometry.corners(alignment, lower, gap)

    // Placed from where the right one started, so the left one's half stays put while the right one's moves.
    readonly property var lines: {
        const [a, b] = monitors, [A, B] = corners;
        const start = alignment.lower;
        const top = Math.max(0, start), h = Math.min(a.mmH, start + b.mmH) - top;
        const reach = Math.min(160, 0.35 * a.mmW, 0.35 * b.mmW);
        const edge = A.x + a.mmW;
        // Through the left monitor's edge at the middle, so a wrong gap bends the two apart.
        const cy = A.y + top + h / 2, arm = Math.min(reach, 0.3 * h);
        return {
            "straight": [0.15, 0.85].map(f => A.y + top + f * h).map(y => [Qt.point(edge - reach, y), Qt.point(B.x + reach, y)]),
            "slanted": [1, -1].map(s => [Qt.point(edge - arm, cy - s * arm), Qt.point(B.x + arm, cy + s * (B.x + arm - edge))])
        };
    }

    function nudgeGap(by) {
        gap = Math.max(0, gap + by);
    }

    function key(event) {
        const step = event.modifiers & Qt.ShiftModifier ? 2.5 : 0.25;
        switch (event.key) {
        case Qt.Key_Up:
            lower += step;
            break;
        case Qt.Key_Down:
            lower -= step;
            break;
        case Qt.Key_Right:
            nudgeGap(step);
            break;
        case Qt.Key_Left:
            nudgeGap(-step);
            break;
        case Qt.Key_Return:
        case Qt.Key_Enter:
            saved(lower, gap);
            break;
        case Qt.Key_Escape:
            cancelled();
            break;
        default:
            return;
        }
        event.accepted = true;
    }

    // The monitors it was opened for may be gone.
    Connections {
        target: Quickshell
        function onScreensChanged() {
            root.cancelled();
        }
    }

    Variants {
        model: root.monitors.map((m, i) => i).filter(i => Quickshell.screens.some(s => s.name === root.monitors[i].name))

        PanelWindow {
            id: win

            required property int modelData
            readonly property var monitor: root.monitors[modelData]

            function at(p) {
                const c = root.corners[modelData];
                return Qt.point((p.x - c.x) * width / monitor.mmW, (p.y - c.y) * height / monitor.mmH);
            }

            screen: Quickshell.screens.find(s => s.name === monitor.name)
            anchors {
                left: true
                right: true
                top: true
                bottom: true
            }
            exclusionMode: ExclusionMode.Ignore
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.namespace: "dms:monitor-alignment"
            WlrLayershell.keyboardFocus: monitor.name === root.focusName ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
            color: Theme.background

            Item {
                anchors.fill: parent
                focus: true
                Keys.onPressed: event => root.key(event)
            }

            Shape {
                anchors.fill: parent
                preferredRendererType: Shape.CurveRenderer

                ShapePath {
                    strokeColor: Theme.primary
                    strokeWidth: 2
                    fillColor: "transparent"
                    capStyle: ShapePath.FlatCap
                    PathMultiline {
                        paths: root.lines.straight.map(l => l.map(win.at))
                    }
                }

                ShapePath {
                    strokeColor: Theme.tertiary
                    strokeWidth: 2
                    fillColor: "transparent"
                    capStyle: ShapePath.FlatCap
                    PathMultiline {
                        paths: root.lines.slanted.map(l => l.map(win.at))
                    }
                }
            }

            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.top: parent.top
                anchors.topMargin: Theme.spacingXL
                width: name.implicitWidth + Theme.spacingL * 2
                height: name.implicitHeight + Theme.spacingS * 2
                radius: height / 2
                color: Theme.secondaryContainer

                StyledText {
                    id: name
                    anchors.centerIn: parent
                    text: win.monitor.name
                    font.pixelSize: Theme.fontSizeMedium
                    font.weight: Theme.fontWeightMedium
                    color: Theme.onSecondaryContainer
                }
            }

            DCard {
                visible: win.monitor.name === root.focusName
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.bottom: parent.bottom
                anchors.bottomMargin: Theme.spacingXL
                width: panel.implicitWidth + pad * 2
                height: panel.implicitHeight + pad * 2
                pad: Theme.spacingXL
                radius: Theme.windowRadius
                color: Theme.floatingSurface

                Column {
                    id: panel
                    spacing: Theme.spacingL

                    Column {
                        spacing: Theme.spacingXS

                        StyledText {
                            text: I18n.tr("Line up %1 and %2").arg(root.monitors[0].name).arg(root.monitors[1].name)
                            font.pixelSize: Theme.fontSizeXLarge
                            font.weight: Theme.fontWeightMedium
                            color: Theme.surfaceText
                        }

                        StyledText {
                            text: I18n.tr("Move %1's lines until they run straight across the frames.").arg(root.monitors[1].name)
                            font.pixelSize: Theme.fontSizeMedium
                            color: Theme.surfaceVariantText
                        }
                    }

                    Grid {
                        columns: 3
                        columnSpacing: Theme.spacingL
                        rowSpacing: Theme.spacingM
                        verticalItemAlignment: Grid.AlignVCenter

                        KeyHint {
                            names: ["↑", "↓"]
                            colour: Theme.primary
                            onPressed: name => root.lower += name === "↑" ? 0.25 : -0.25
                        }
                        Caption {
                            text: I18n.tr("Height")
                        }
                        Reading {
                            text: {
                                const l = root.lower;
                                const name = root.monitors[1].name;
                                return l < 0 ? I18n.tr("%1 %2 mm higher").arg(name).arg(Math.abs(l).toFixed(2)) : I18n.tr("%1 %2 mm lower").arg(name).arg(l.toFixed(2));
                            }
                        }

                        KeyHint {
                            names: ["←", "→"]
                            colour: Theme.tertiary
                            onPressed: name => root.nudgeGap(name === "→" ? 0.25 : -0.25)
                        }
                        Caption {
                            text: I18n.tr("Gap")
                        }
                        Reading {
                            text: root.gap.toFixed(2) + " mm"
                        }
                    }

                    StyledText {
                        text: I18n.tr("Hold Shift for steps of 2.5 mm.")
                        font.pixelSize: Theme.fontSizeSmall
                        color: Theme.surfaceVariantText
                    }

                    StyledText {
                        visible: root.problem !== ""
                        text: root.problem
                        font.pixelSize: Theme.fontSizeMedium
                        color: Theme.error
                    }

                    Row {
                        anchors.right: parent.right
                        spacing: Theme.spacingS

                        DButton {
                            visible: root.linked
                            text: I18n.tr("Unlink")
                            variant: "text"
                            focusPolicy: Qt.NoFocus
                            onClicked: root.unlinked()
                        }

                        DButton {
                            text: I18n.tr("Cancel")
                            variant: "text"
                            focusPolicy: Qt.NoFocus
                            onClicked: root.cancelled()
                        }

                        DButton {
                            text: I18n.tr("Save")
                            focusPolicy: Qt.NoFocus
                            onClicked: root.saved(root.lower, root.gap)
                        }
                    }
                }
            }
        }
    }

    component KeyHint: Row {
        id: keys

        property var names
        property color colour
        signal pressed(string name)

        spacing: Theme.spacingXS

        Rectangle {
            anchors.verticalCenter: parent.verticalCenter
            width: Theme.spacingS
            height: width
            radius: width / 2
            color: keys.colour
        }

        Repeater {
            model: keys.names

            DKeycap {
                required property string modelData
                text: modelData

                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: keys.pressed(parent.modelData)
                }
            }
        }
    }

    component Caption: StyledText {
        font.pixelSize: Theme.fontSizeMedium
        color: Theme.surfaceVariantText
    }

    component Reading: StyledText {
        font.pixelSize: Theme.fontSizeMedium
        font.weight: Theme.fontWeightMedium
        color: Theme.surfaceText
    }
}
