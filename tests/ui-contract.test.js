const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const panel = fs.readFileSync(path.join(root, "Panel.qml"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

test("manifest identifies Fan Monitor 0.7.1", () => {
  assert.equal(manifest.id, "io.github.ol4vr.fan-monitor");
  assert.equal(manifest.version, "0.7.1");
});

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
