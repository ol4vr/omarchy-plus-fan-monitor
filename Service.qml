import QtQuick
import Quickshell.Io
import "Model.js" as Model

// Process-wide, read-only telemetry collector. Omarchy loads one service
// instance for the plugin; every per-monitor bar widget consumes the same
// snapshot instead of polling the hardware independently.
Item {
  id: root

  property var sensorData: ({ fans: [], temps: [] })
  property var gpuData: null
  property var fanControlData: null
  property var telemetry: ({ fans: [], temps: [] })
  property bool loaded: false

  function rebuildTelemetry() {
    var withGpu = Model.mergeGpuTelemetry(sensorData, gpuData)
    root.telemetry = Model.mergeFanControlStatus(withGpu, fanControlData)
  }

  function refresh() {
    if (!sensorsProc.running) sensorsProc.running = true
    if (!nvidiaProc.running) nvidiaProc.running = true
    if (!fanControlProc.running) fanControlProc.running = true
  }

  function parseSensors(raw) {
    var parsed = Model.parseSensorsJson(raw)
    if (!parsed) return
    sensorData = parsed
    loaded = true
    rebuildTelemetry()
  }

  function parseNvidia(raw) {
    gpuData = Model.parseNvidiaCsv(raw)
    rebuildTelemetry()
  }

  function parseFanControl(raw) {
    fanControlData = Model.parseFanControlStatusJson(raw)
    rebuildTelemetry()
  }

  function clearFanControl() {
    if (fanControlData === null) return
    fanControlData = null
    rebuildTelemetry()
  }

  Process {
    id: sensorsProc
    command: ["sensors", "-j"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.parseSensors(text)
    }
  }

  Process {
    id: nvidiaProc
    command: [
      "nvidia-smi",
      "--query-gpu=temperature.gpu,fan.speed",
      "--format=csv,noheader,nounits"
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.parseNvidia(text)
    }
  }

  Process {
    id: fanControlProc
    command: ["cat", "/run/omarchy-plus/fan-control/status.json"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.parseFanControl(text)
    }
    stderr: StdioCollector {
      waitForEnd: true
    }
    onExited: function(exitCode) {
      if (exitCode !== 0) root.clearFanControl()
    }
  }

  Timer {
    interval: 3000
    running: true
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }
}
