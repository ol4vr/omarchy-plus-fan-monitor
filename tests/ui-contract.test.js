const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const barWidget = fs.readFileSync(path.join(root, "BarWidget.qml"), "utf8");
const panel = fs.readFileSync(path.join(root, "Panel.qml"), "utf8");
const service = fs.readFileSync(path.join(root, "Service.qml"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

test("manifest identifies Fan Monitor 0.8.0", () => {
  assert.equal(manifest.id, "io.github.ol4vr.fan-monitor");
  assert.equal(manifest.version, "0.8.0");
});

test("manifest registers one shared service alongside the bar widget", () => {
  assert.deepEqual(manifest.kinds, ["service", "bar-widget"]);
  assert.equal(manifest.entryPoints.service, "Service.qml");
  assert.equal(manifest.entryPoints.barWidget, "BarWidget.qml");
});

test("only the shared service launches telemetry processes", () => {
  assert.match(service, /command: Model\.sensorCommand\(\)/)
  assert.equal((service.match(/--query-gpu=temperature\.gpu,fan\.speed/g) || []).length, 1)
  assert.equal((service.match(/Process\s*\{/g) || []).length, 2)
  assert.doesNotMatch(service, /status\.json|fanControl|tierId/)
  assert.doesNotMatch(barWidget, /Process\s*\{/);
  assert.doesNotMatch(barWidget, /Timer\s*\{/);
  assert.doesNotMatch(barWidget, /command:/);
});

test("per-monitor widgets consume the same process-wide telemetry snapshot", () => {
  assert.match(
    barWidget,
    /bar\.shell\.serviceFor\("io\.github\.ol4vr\.fan-monitor"\)/
  );
  assert.match(barWidget, /service\.telemetry/);
  assert.match(barWidget, /readonly property var fans: telemetry\.fans \|\| \[\]/);
  assert.match(barWidget, /readonly property var temps: telemetry\.temps \|\| \[\]/);
});

test("shared refresh preserves cadence and coalesces active process runs", () => {
  assert.match(service, /interval: 3000/);
  assert.match(service, /triggeredOnStart: true/);
  for (const proc of ["sensorsProc", "nvidiaProc"]) {
    assert.ok(service.includes("if (!" + proc + ".running) {"))
    assert.ok(service.includes(proc + ".running = true"))
  }
  assert.match(barWidget, /if \(service\) service\.refresh\(\)/);
  assert.match(panel, /if \(hostWidget\) hostWidget\.refresh\(\)/);
});

test("missing and expired samples cannot be represented as healthy", () => {
  assert.match(service, /Model\.parseBoardOutput\(boardOutput.text\)/)
  assert.match(service, /Model\.parseNvidiaCsv\(gpuOutput.text\)/)
  assert.equal((service.match(/exitCode === 0 && Model\.fresh/g) || []).length, 2)
  assert.match(service, /sensorData \|\| Model\.missingBoard\(\)/)
  assert.match(barWidget, /if \(fanWarning\) return Commons.Color.urgent/)
  assert.match(panel, /root.fanWarning \|\| \(root.loaded \? "RPM detected"/)
})

test("panel uses the writable bar suppression method before the legacy fallback", () => {
  const methodGuard =
    'if (root.bar && typeof root.bar.setCenterHoverRevealSuppressed === "function")';
  const methodCall = "root.bar.setCenterHoverRevealSuppressed(value)";
  const legacyGuard =
    'else if (root.bar && "centerHoverRevealSuppressed" in root.bar)';
  const legacyWrite = "root.bar.centerHoverRevealSuppressed = value";

  const methodGuardIndex = panel.indexOf(methodGuard);
  const methodCallIndex = panel.indexOf(methodCall, methodGuardIndex + methodGuard.length);
  const legacyGuardIndex = panel.indexOf(legacyGuard);
  const legacyWriteIndex = panel.indexOf(legacyWrite);

  assert.notEqual(methodGuardIndex, -1);
  assert.ok(methodCallIndex > methodGuardIndex);
  assert.ok(legacyGuardIndex > methodCallIndex);
  assert.ok(legacyWriteIndex > legacyGuardIndex);
});
