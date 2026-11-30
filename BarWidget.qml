import QtQuick
import Quickshell
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

// Per-monitor bar host. Telemetry is collected once by the plugin service;
// the nested Panel.qml owns the details surface and this root forwards the
// lifecycle required by Quattro.
BarWidget {
  id: root
  moduleName: "io.github.ol4vr.fan-monitor"

  readonly property var service: bar && bar.shell
    ? bar.shell.serviceFor("io.github.ol4vr.fan-monitor") : null
  readonly property var telemetry: service
    ? service.telemetry : ({ fans: [], temps: [] })
  readonly property var fans: telemetry.fans || []
  readonly property var temps: telemetry.temps || []
  readonly property bool loaded: service ? service.loaded === true : false

  readonly property bool hasDeadFan: {
    var f = fans
    for (var i = 0; i < f.length; i++) {
      if (Model.fanStopped(f[i])) return true
    }
    return false
  }

  function refresh() {
    if (service) service.refresh()
  }

  readonly property string tooltipText: Model.fanTooltipText(fans)

  readonly property color primaryColor: root.bar ? root.bar.barForeground : Commons.Color.foreground

  readonly property real worstTemp: {
    var highest = -999
    for (var i = 0; i < temps.length; i++) {
      var value = parseFloat(temps[i].value)
      if (value > highest) highest = value
    }
    return highest
  }

  function badgeColor() {
    var state = Model.temperatureState(worstTemp)
    if (state === "elevated") return "#e8a33d"
    if (state === "hot" || state === "critical" || state === "emergency")
      return Commons.Color.urgent
    return root.primaryColor
  }

  // Quattro panel lifecycle forwarded from the nested Panel.qml.
  readonly property bool opened: panelLoader.item
    ? panelLoader.item.opened === true
    : false
  readonly property bool popoutSwitchClosing: panelLoader.item
    ? panelLoader.item.popoutSwitchClosing === true
    : false

  function open() {
    root.refresh()
    if (panelLoader.item) panelLoader.item.open()
  }

  function close() {
    if (panelLoader.item) panelLoader.item.close()
  }

  function toggle() {
    if (panelLoader.item) panelLoader.item.toggle()
  }

  function closeForPopoutSwitch() {
    if (!panelLoader.item) return
    if (typeof panelLoader.item.closeForPopoutSwitch === "function")
      panelLoader.item.closeForPopoutSwitch()
    else
      panelLoader.item.close()
  }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    target.bar = root.bar
    target.anchorItem = button
    target.hostWidget = root
  }

  visible: true
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onBarChanged: injectPanel()

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "󰈐"
    slotSize: Style.bar.statusSlot
    fontSize: Style.bar.iconFont
    tooltipText: root.tooltipText
    activeColor: root.badgeColor()
    active: true
    onPressed: root.toggle()
  }
}
