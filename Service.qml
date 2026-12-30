import QtQuick
import Quickshell.Io
import "Model.js" as Model

// One read-only snapshot for all bars. A failed or overdue probe must
// invalidate its own readings even when the other device is healthy.
Item {
  id: root

  property var sensorData: null
  property var gpuData: null
  property bool loaded: false
  readonly property var telemetry: Model.mergeGpuTelemetry(sensorData || Model.missingBoard(), gpuData)

  function refresh() {
    const now = Date.now()
    if (sensorsProc.sampleStart && !Model.fresh(sensorsProc.received, now)) {
      sensorData = null
      loaded = true
    }
    if (!Model.fresh(nvidiaProc.received, now)) gpuData = null
    if (!sensorsProc.running) {
      if (!sensorsProc.sampleStart) sensorsProc.received = now
      sensorsProc.sampleStart = now
      sensorsProc.running = true
    }
    if (!nvidiaProc.running) {
      nvidiaProc.sampleStart = now
      nvidiaProc.running = true
    }
  }

  Process {
    id: sensorsProc
    property double sampleStart: 0
    property double received: 0
    command: Model.sensorCommand()
    stdout: StdioCollector { id: boardOutput; waitForEnd: true }
    onExited: function(exitCode, exitStatus) {
      received = sampleStart
      root.sensorData = exitStatus === 0 && exitCode === 0 && Model.fresh(sampleStart, Date.now())
        ? Model.parseBoardOutput(boardOutput.text) : null
      root.loaded = true
    }
  }

  Process {
    id: nvidiaProc
    property double sampleStart: 0
    property double received: 0
    command: [
      "/usr/bin/nvidia-smi",
      "--query-gpu=temperature.gpu,fan.speed",
      "--format=csv,noheader,nounits"
    ]
    stdout: StdioCollector { id: gpuOutput; waitForEnd: true }
    onExited: function(exitCode, exitStatus) {
      received = sampleStart
      root.gpuData = exitStatus === 0 && exitCode === 0 && Model.fresh(sampleStart, Date.now())
        ? Model.parseNvidiaCsv(gpuOutput.text) : null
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
