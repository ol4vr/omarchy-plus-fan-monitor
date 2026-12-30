// Pure telemetry parsing and presentation helpers for Fan Monitor.
//
// Keep this file independent of Qt and Quickshell so the same data contract
// can be verified under Node before the plugin is loaded into omarchy-shell.

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function finiteNumber(value) {
  if ((typeof value !== "string" && typeof value !== "number") || String(value).trim() === "") return null
  var number = Number(value)
  return isFinite(number) ? number : null
}

function firstInputValue(sensor) {
  if (!isObject(sensor)) return null
  var keys = Object.keys(sensor)
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf("_input") === -1) continue
    var number = finiteNumber(sensor[keys[i]])
    if (number !== null) return number
  }
  return null
}

function validTemperature(value, maximum) {
  return value !== null && value > -50 && value < maximum
}

function isBoardChip(chip) {
  var name = String(chip).toLowerCase()
  return name.indexOf("nct6798") !== -1 ||
    name.indexOf("it8689") !== -1 ||
    name.indexOf("it87") !== -1
}

// Use sysfs bytes. The local sensors JSON reports half the raw PWM value.
function sensorCommand() {
  return ["/bin/sh", "-c", [
    "board=",
    "for d in /sys/class/hwmon/hwmon*; do",
    "  [ -r \"$d/name\" ] && read -r name < \"$d/name\" && [ \"$name\" = nct6798 ] || continue",
    "  if [ -n \"$board\" ]; then board=; break; fi",
    "  board=$d",
    "done",
    "for i in 1 2; do",
    "  p=\"$board/pwm$i\"",
    "  if [ -n \"$board\" ] && read -r mode < \"${p}_mode\" && [ \"$mode\" = 1 ] && read -r duty < \"$p\"; then",
    "    printf '%s ' \"$duty\"",
    "  else",
    "    printf '%s ' -",
    "  fi",
    "done",
    "echo",
    "exec /usr/bin/sensors -j"
  ].join("\n")]
}

function parseBoardOutput(raw) {
  var lines = String(raw).split("\n")
  var duty = lines.shift().trim().split(/\s+/)
  var parsed = parseSensorsJson(lines.join("\n"))
  if (!parsed) return null
  for (var i = 0; i < parsed.fans.length; i++) {
    var fan = parsed.fans[i]
    var value = duty[fan.channel - 1]
    if (fan.role === "fan" && fan.name === "Group " + fan.channel && duty.length === 2 &&
        /^[0-9]{1,3}$/.test(value) && Number(value) <= 255)
      fan.percent = Math.round(Number(value) * 100 / 255)
  }
  return parsed
}

function boardFan(index, value) {
  var rpm = typeof value === "number" && isFinite(value) && value >= 0 ? value : null
  return {
    name: index === 7 ? "AIO Pump" : "Group " + index,
    channel: index,
    role: index === 7 ? "pump" : "fan",
    rpm: rpm === null ? null : Math.round(rpm)
  }
}

// Hugin's full-speed pump normally reports about 3100 RPM. This is a
// visible deviation warning, not a flow test or a firmware threshold.
function fanWarning(fans) {
  var missing = false
  var low = false
  for (var i = 0; i < fans.length; i++) {
    var fan = fans[i]
    if (fanStopped(fan)) return "FAN STOPPED"
    if (fan.role === "gpu") continue
    if (fan.rpm == null) missing = true
    else if (fan.role === "pump" && fan.rpm < 2400) low = true
  }
  if (low) return "PUMP LOW"
  return missing ? "RPM unavailable" : ""
}

function fresh(start, now) {
  return start > 0 && now >= start && now - start < 5500
}

function missingBoard() {
  return { fans: [boardFan(1), boardFan(2), boardFan(7)], temps: [] }
}

function appendBoardData(chip, chipData, fans, systemTemps, legacyBoardTemps) {
  var isNct6798 = String(chip).toLowerCase().indexOf("nct6798") !== -1
  var sensorNames = Object.keys(chipData)
  if (isNct6798) {
    for (var n of [1, 2, 7]) {
      var input = chipData["fan" + n]
      fans.push(boardFan(n, isObject(input) ? input["fan" + n + "_input"] : null))
    }
  }

  for (var i = 0; i < sensorNames.length; i++) {
    var sensorName = sensorNames[i]
    var sensor = chipData[sensorName]
    if (!isObject(sensor)) continue

    var fanMatch = /^fan([0-9]+)$/.exec(sensorName)
    if (fanMatch) {
      var channel = Number(fanMatch[1])
      if (isNct6798) continue
      var rpm = finiteNumber(sensor[sensorName + "_input"])
      if (rpm !== null && rpm >= 0)
        fans.push({ name: sensorName, channel: channel, role: "fan", rpm: Math.round(rpm) })
      continue
    }

    // Hugin's NCT6798D exposes several duplicate, unlabelled, zero, or
    // demonstrably spurious motherboard readings. SYSTIN is the sole board
    // temperature accepted for display until the other inputs are mapped.
    if (isNct6798) {
      if (sensorName === "SYSTIN") {
        var systemValue = firstInputValue(sensor)
        if (validTemperature(systemValue, 120))
          systemTemps.push({ name: "System", value: systemValue.toFixed(1) })
      }
      continue
    }

    var tempMatch = /^temp([0-9]+)$/.exec(sensorName)
    if (tempMatch) {
      var boardValue = finiteNumber(sensor[sensorName + "_input"])
      if (validTemperature(boardValue, 120)) {
        legacyBoardTemps.push({
          name: "Board " + tempMatch[1],
          value: boardValue.toFixed(1)
        })
      }
    }
  }
}

function appendCpuTemperature(chipData, temps) {
  var value = firstInputValue(chipData["Package id 0"])
  if (!validTemperature(value, 120)) return
  temps.push({ name: "CPU", value: value.toFixed(1) })
}

function appendMemoryTemperature(chip, chipData, memorySources) {
  var value = firstInputValue(chipData.temp1)
  if (!validTemperature(value, 100)) return
  memorySources.push({ chip: String(chip), value: value })
}

function appendNvmeTemperature(chip, chipData, nvmeSources) {
  var value = firstInputValue(chipData.Composite)
  if (!validTemperature(value, 100)) return
  nvmeSources.push({ chip: String(chip), value: value })
}

function parseSensors(data) {
  if (!isObject(data)) return missingBoard()

  var fans = []
  var cpuTemps = []
  var systemTemps = []
  var memorySources = []
  var legacyBoardTemps = []
  var nvmeSources = []
  var chips = Object.keys(data)
  var nctCount = chips.filter(function(name) { return /nct6798/i.test(name) }).length

  for (var i = 0; i < chips.length; i++) {
    var chip = chips[i]
    var chipData = data[chip]
    if (!isObject(chipData)) continue

    var lowerChip = String(chip).toLowerCase()
    if (nctCount > 1 && isBoardChip(chip)) continue
    if (isBoardChip(chip))
      appendBoardData(chip, chipData, fans, systemTemps, legacyBoardTemps)
    else if (lowerChip.indexOf("coretemp") !== -1)
      appendCpuTemperature(chipData, cpuTemps)
    else if (lowerChip.indexOf("spd5118") !== -1)
      appendMemoryTemperature(chip, chipData, memorySources)
    else if (lowerChip.indexOf("nvme") !== -1)
      appendNvmeTemperature(chip, chipData, nvmeSources)
  }

  if (!fans.length) fans = missingBoard().fans
  fans.sort(function(a, b) { return a.channel - b.channel })
  memorySources.sort(function(a, b) { return a.chip.localeCompare(b.chip) })
  nvmeSources.sort(function(a, b) { return a.chip.localeCompare(b.chip) })

  var memoryTemps = []
  for (var memoryIndex = 0; memoryIndex < memorySources.length; memoryIndex++) {
    memoryTemps.push({
      name: "RAM " + (memoryIndex + 1),
      value: memorySources[memoryIndex].value.toFixed(1)
    })
  }

  var nvmeTemps = []
  for (var nvmeIndex = 0; nvmeIndex < nvmeSources.length; nvmeIndex++) {
    var parts = nvmeSources[nvmeIndex].chip.split("-")
    nvmeTemps.push({
      name: "NVMe " + parts[parts.length - 1].replace(/[^a-zA-Z0-9]/g, "").slice(0, 8),
      value: nvmeSources[nvmeIndex].value.toFixed(1)
    })
  }

  return {
    fans: fans,
    temps: cpuTemps.concat(systemTemps, memoryTemps, legacyBoardTemps, nvmeTemps)
  }
}

function parseSensorsJson(raw) {
  try {
    return parseSensors(JSON.parse(String(raw)))
  } catch (error) {
    return null
  }
}

function parseNvidiaCsv(raw) {
  var line = String(raw || "").trim().split(/\r?\n/)[0]
  if (!line) return null
  var fields = line.split(",")
  if (fields.length < 2) return null

  var temperature = finiteNumber(fields[0].trim())
  var percentage = finiteNumber(fields[1].trim())
  var result = { temp: null, fan: null }

  if (validTemperature(temperature, 120))
    result.temp = { name: "GPU", value: temperature.toFixed(1) }
  if (percentage !== null && percentage >= 0 && percentage <= 100) {
    result.fan = {
      name: "GPU Fans",
      role: "gpu",
      percent: Math.round(percentage)
    }
  }

  return result.temp || result.fan ? result : null
}

function mergeGpuTelemetry(sensorData, gpuData) {
  var base = isObject(sensorData) ? sensorData : { fans: [], temps: [] }
  var fans = Array.isArray(base.fans) ? base.fans.slice() : []
  var temps = Array.isArray(base.temps) ? base.temps.slice() : []

  if (gpuData && gpuData.fan) {
    var pumpIndex = fans.length
    for (var fanIndex = 0; fanIndex < fans.length; fanIndex++) {
      if (fans[fanIndex].role === "pump") {
        pumpIndex = fanIndex
        break
      }
    }
    fans.splice(pumpIndex, 0, gpuData.fan)
  }

  if (gpuData && gpuData.temp) {
    var cpuIndex = -1
    for (var tempIndex = 0; tempIndex < temps.length; tempIndex++) {
      if (temps[tempIndex].name === "CPU") {
        cpuIndex = tempIndex
        break
      }
    }
    temps.splice(cpuIndex + 1, 0, gpuData.temp)
  }

  return { fans: fans, temps: temps }
}

function fanStopped(fan) {
  if (!isObject(fan) || fan.role === "gpu") return false
  var rpm = finiteNumber(fan.rpm)
  return rpm !== null && rpm === 0
}

function fanReadingText(fan, includePercentage) {
  if (!isObject(fan)) return "Unavailable"
  var rpm = finiteNumber(fan.rpm)
  var percentage = finiteNumber(fan.percent)
  var text = ""
  if (fan.role !== "gpu" && rpm === null) return "Unavailable"

  if (fan.role === "gpu" && percentage === 0)
    return "Idle"
  if (rpm !== null)
    text = rpm === 0 ? "STOPPED" : Math.round(rpm) + " RPM"
  else if (percentage !== null)
    return Math.round(percentage) + "%"
  else
    return "Unavailable"

  if (includePercentage && percentage !== null)
    text += " (" + Math.round(percentage) + "%)"
  return text
}

function padRight(value, width) {
  var text = String(value)
  while (text.length < width) text += "\u00a0"
  return text
}

function fanTooltipText(fans) {
  var rows = []
  var values = Array.isArray(fans) ? fans : []
  if (values.length === 0) rows.push("No fan data")
  else {
    for (var i = 0; i < values.length; i++)
      rows.push(values[i].name + ": " + fanReadingText(values[i], true))
  }
  rows.push("Click to view details")

  var width = 0
  for (var rowIndex = 0; rowIndex < rows.length; rowIndex++)
    if (rows[rowIndex].length > width) width = rows[rowIndex].length
  for (var padIndex = 0; padIndex < rows.length; padIndex++)
    rows[padIndex] = padRight(rows[padIndex], width)
  return rows.join("\n")
}

// Temperature colors only.
function temperatureState(value) {
  var temperature = finiteNumber(value)
  if (temperature === null) return "unknown"
  if (temperature >= 95) return "emergency"
  if (temperature >= 90) return "critical"
  if (temperature >= 85) return "hot"
  if (temperature >= 68) return "elevated"
  return "normal"
}

if (typeof module !== "undefined") {
  module.exports = {
    parseSensors: parseSensors,
    parseSensorsJson: parseSensorsJson,
    parseNvidiaCsv: parseNvidiaCsv,
    sensorCommand, parseBoardOutput, fanWarning, missingBoard, fresh,
    mergeGpuTelemetry: mergeGpuTelemetry,
    fanStopped: fanStopped,
    fanReadingText: fanReadingText,
    fanTooltipText: fanTooltipText,
    temperatureState: temperatureState
  }
}
