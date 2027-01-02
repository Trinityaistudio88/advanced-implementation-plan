const test = require("node:test");
const assert = require("node:assert/strict");
const {
  WORKSPACE,
  isTrustedNavigation,
  destination,
  compactBounds,
  WEB_PREFERENCES,
} = require("./policy.cjs");

test("exact HTTPS origin only", () => {
  for (const value of [WORKSPACE, WORKSPACE + "/today", WORKSPACE + "/?a=1"])
    assert.equal(isTrustedNavigation(value), true);
  for (const value of [
    "http://brightpath-feature-forge.lovable.app",
    WORKSPACE + ".evil.test",
    WORKSPACE + ":444",
    "https://user:pass@brightpath-feature-forge.lovable.app",
    "file:///tmp/x",
    "javascript:alert(1)",
    "data:text/html,x",
    "https://other.lovable.app",
    "",
    null,
  ])
    assert.equal(isTrustedNavigation(value), false);
});

test("menu destinations are fixed and cannot launch a supplied URL", () => {
  for (const name of ["home", "today", "actions", "brain", "devices"])
    assert.equal(isTrustedNavigation(destination(name)), true);
  for (const name of ["__proto__", "constructor", "https://evil.test", "../"])
    assert.throws(() => destination(name));
});

test("compact mode stays on the selected monitor, including small and negative-offset displays", () => {
  assert.deepEqual(compactBounds({ x: -1920, y: 0, width: 1920, height: 1080 }), {
    x: -480,
    y: 320,
    width: 480,
    height: 760,
  });
  assert.deepEqual(compactBounds({ x: 10, y: 20, width: 320, height: 500 }), {
    x: 10,
    y: 20,
    width: 320,
    height: 500,
  });
});

test("the remote renderer has no native bridge or persistent partition", () => {
  assert.equal(WEB_PREFERENCES.nodeIntegration, false);
  assert.equal(WEB_PREFERENCES.contextIsolation, true);
  assert.equal(WEB_PREFERENCES.sandbox, true);
  assert.equal(WEB_PREFERENCES.webSecurity, true);
  assert.equal(WEB_PREFERENCES.webviewTag, false);
  assert.equal(WEB_PREFERENCES.allowRunningInsecureContent, false);
  assert.equal(WEB_PREFERENCES.partition.startsWith("persist:"), false);
  assert.equal(Object.hasOwn(WEB_PREFERENCES, "preload"), false);
});
