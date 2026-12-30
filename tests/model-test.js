#!/usr/bin/env node

"use strict"

const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Model = require("../Model.js")

const fixturePath = path.join(__dirname, "fixtures", "hugin-nct6798.json")
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"))
const parsed = Model.parseSensors(fixture)

assert.deepEqual(parsed.fans, [
  { name: "Group 1", channel: 1, role: "fan", rpm: 486 },
  { name: "Group 2", channel: 2, role: "fan", rpm: 656 },
  { name: "AIO Pump", channel: 7, role: "pump", rpm: 3169 }
])

assert.deepEqual(parsed.temps, [
  { name: "CPU", value: "38.0" },
  { name: "System", value: "34.0" },
  { name: "RAM 1", value: "38.8" },
  { name: "RAM 2", value: "39.0" },
  { name: "RAM 3", value: "38.8" },
  { name: "RAM 4", value: "36.8" },
  { name: "NVMe 0200", value: "42.9" },
  { name: "NVMe 0300", value: "39.9" },
  { name: "NVMe 0500", value: "38.9" },
  { name: "NVMe 0900", value: "37.9" }
])

assert.equal(parsed.temps.some(item => item.name === "CPUTIN"), false)
assert.equal(parsed.temps.some(item => item.value === "127.0"), false)
assert.equal(parsed.temps.some(item => item.name.indexOf("PCH") !== -1), false)
assert.equal(Model.parseSensorsJson("not json"), null)
assert.deepEqual(Model.parseSensors(null), Model.missingBoard())

const gpu = Model.parseNvidiaCsv("52, 0\n")
assert.deepEqual(gpu, {
  temp: { name: "GPU", value: "52.0" },
  fan: { name: "GPU Fans", role: "gpu", percent: 0 }
})
assert.equal(Model.parseNvidiaCsv("N/A, N/A"), null)

const merged = Model.mergeGpuTelemetry(parsed, gpu)
assert.equal(merged.fans[2].name, "GPU Fans")
assert.equal(merged.fans[3].name, "AIO Pump")
assert.equal(merged.temps[0].name, "CPU")
assert.equal(merged.temps[1].name, "GPU")
assert.equal(Model.fanStopped(gpu.fan), false)
assert.equal(Model.fanReadingText(gpu.fan, true), "Idle")
assert.equal(Model.fanReadingText(parsed.fans[0], true), "486 RPM")
assert.equal(Model.fanReadingText(parsed.fans[2], true), "3169 RPM")

const boardOutput = (duties, payload = fixture) =>
  Model.parseBoardOutput(duties + "\n" + JSON.stringify(payload))
const ambiguous = { ...fixture, "nct6798-isa-0390": fixture["nct6798-isa-0290"] }
assert.equal(Model.fanWarning(boardOutput("- -", ambiguous).fans), "RPM unavailable")
const firmware = boardOutput("64 255")
assert.equal(Model.fanReadingText(firmware.fans[0], true), "486 RPM (25%)")
assert.equal(Model.fanReadingText(firmware.fans[1], true), "656 RPM (100%)")
assert.equal(firmware.fans[2].percent, undefined)
assert.equal(boardOutput("0 46").fans[1].percent, 18)
assert.equal(boardOutput("0 46").fans[0].percent, 0)
assert.deepEqual(boardOutput("- 256").fans, parsed.fans)
assert.equal(Model.parseBoardOutput("64 46\ninvalid"), null)
assert.equal(Model.fanWarning(boardOutput("64 46", {}).fans), "RPM unavailable")
for (const index of [1, 2, 7]) {
  const copy = structuredClone(fixture)
  const chip = copy["nct6798-isa-0290"]
  const field = "fan" + index
  for (const value of [null, -1, false, "unknown", 0]) {
    chip[field][field + "_input"] = value
    const fans = boardOutput("89 89", copy).fans
    assert.equal(Model.fanWarning(fans), value === 0 ? "FAN STOPPED" : "RPM unavailable")
    if (value !== 0)
      assert.equal(Model.fanReadingText(fans.find(f => f.channel === index), true), "Unavailable")
  }
  delete chip[field]
  assert.equal(Model.fanWarning(boardOutput("95 95", copy).fans), "RPM unavailable")
}
assert.equal(Model.fanWarning([{role: "pump", rpm: 1500}]), "PUMP LOW")
assert.equal(Model.fanWarning(Model.missingBoard().fans), "RPM unavailable")
assert.equal(Model.fanWarning(merged.fans), "")
assert.equal(Model.fresh(1234, 4234), true)
assert.equal(Model.fresh(1234, 7234), false)
assert.equal(Model.fresh(1234, 1233), false)
assert.equal(Model.parseNvidiaCsv("70, 45").fan.percent, 45)
assert.doesNotMatch(Model.sensorCommand().join(" "), /status\.json|sudo|tee|>/)

const tooltipLines = Model.fanTooltipText(merged.fans).split("\n")
assert.equal(tooltipLines[0].trimEnd(), "Group 1: 486 RPM")
assert.equal(tooltipLines[1].trimEnd(), "Group 2: 656 RPM")
assert.equal(tooltipLines[2].trimEnd(), "GPU Fans: Idle")
assert.equal(tooltipLines[3].trimEnd(), "AIO Pump: 3169 RPM")
assert.equal(tooltipLines[4].trimEnd(), "Click to view details")
assert.equal(new Set(tooltipLines.map(line => line.length)).size, 1)

const legacy = Model.parseSensors({
  "it8689-isa-0a40": {
    fan1: { fan1_input: 720.4 },
    temp1: { temp1_input: 30.0 }
  }
})
assert.deepEqual(legacy.fans, [
  { name: "fan1", channel: 1, role: "fan", rpm: 720 }
])
assert.deepEqual(legacy.temps, [
  { name: "Board 1", value: "30.0" }
])

assert.equal(Model.temperatureState("invalid"), "unknown")
assert.equal(Model.temperatureState(67.9), "normal")
assert.equal(Model.temperatureState(68), "elevated")
assert.equal(Model.temperatureState(84.9), "elevated")
assert.equal(Model.temperatureState(85), "hot")
assert.equal(Model.temperatureState(89.9), "hot")
assert.equal(Model.temperatureState(90), "critical")
assert.equal(Model.temperatureState(94.9), "critical")
assert.equal(Model.temperatureState(95), "emergency")

console.log("Fan Monitor model tests: PASS")
