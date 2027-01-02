const WORKSPACE = "https://brightpath-feature-forge.lovable.app";
const DESTINATIONS = Object.freeze({
  home: "/",
  today: "/today",
  actions: "/actions",
  brain: "/brain",
  devices: "/install",
});

function isTrustedNavigation(raw) {
  if (typeof raw !== "string" || raw.length > 8192) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.origin === WORKSPACE && !url.username && !url.password;
  } catch {
    return false;
  }
}

function destination(name) {
  if (!Object.hasOwn(DESTINATIONS, name)) throw new Error("Unknown desktop destination");
  return new URL(DESTINATIONS[name], WORKSPACE).href;
}

function compactBounds(workArea) {
  const width = Math.min(480, workArea.width);
  const height = Math.min(760, workArea.height);
  return {
    width,
    height,
    x: workArea.x + workArea.width - width,
    y: workArea.y + workArea.height - height,
  };
}

const WEB_PREFERENCES = Object.freeze({
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  navigateOnDragDrop: false,
  devTools: false,
  backgroundThrottling: true,
  partition: "jarvis-desktop-ephemeral",
});

module.exports = { WORKSPACE, isTrustedNavigation, destination, compactBounds, WEB_PREFERENCES };
