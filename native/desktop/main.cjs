const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  nativeImage,
  screen,
  shell,
  dialog,
} = require("electron");
const path = require("node:path");
const {
  WORKSPACE,
  isTrustedNavigation,
  destination,
  compactBounds,
  WEB_PREFERENCES,
} = require("./policy.cjs");

app.setName("JARVIS");
app.enableSandbox();
const smoke = process.argv.includes("--smoke-test");
let window;
let tray;
let compact = false;
let previousBounds;
let shortcutEnabled = false;
let exiting = false;
const shortcut = "CommandOrControl+Shift+J";
const iconPath = path.join(__dirname, "icon.png");

function secureContents(contents) {
  const blockUntrusted = (event, legacyUrl) => {
    if (!isTrustedNavigation(event.url ?? legacyUrl)) event.preventDefault();
  };
  contents.on("will-navigate", blockUntrusted);
  contents.on("will-frame-navigate", blockUntrusted);
  contents.on("will-redirect", blockUntrusted);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  const ses = contents.session;
  ses.setPermissionCheckHandler(() => false);
  ses.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, reply) => reply({}));
  // The qualification build never downloads to disk automatically. Use the browser for exports.
  ses.on("will-download", (event) => event.preventDefault());
}

function validWindow() {
  return window && !window.isDestroyed();
}

function showWindow() {
  if (!validWindow()) createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function hideWindow() {
  if (!validWindow()) return;
  if (tray || shortcutEnabled) window.hide();
  else window.minimize();
}

function toggleWindow() {
  if (validWindow() && window.isVisible() && window.isFocused()) {
    hideWindow();
  } else {
    showWindow();
  }
}

function openBrowser() {
  // A deliberate native menu action only. Never forward renderer-supplied URLs.
  void shell
    .openExternal(WORKSPACE)
    .catch(() => dialog.showErrorBox("JARVIS", "Your browser could not be opened."));
}

function navigate(name) {
  showWindow();
  void window.loadURL(destination(name)).catch(() => {});
}

function setCompact(next) {
  showWindow();
  if (compact === next) return;
  if (next) {
    if (window.isFullScreen()) window.setFullScreen(false);
    if (window.isMaximized()) window.unmaximize();
    previousBounds = window.getBounds();
    const area = screen.getDisplayMatching(previousBounds).workArea;
    window.setMinimumSize(320, 300);
    window.setBounds(compactBounds(area));
    window.setAlwaysOnTop(true);
  } else {
    window.setAlwaysOnTop(false);
    if (previousBounds) window.setBounds(previousBounds);
    window.setMinimumSize(760, 520);
  }
  compact = next;
  updateMenus();
}

function toggleShortcut() {
  if (shortcutEnabled) {
    globalShortcut.unregister(shortcut);
    shortcutEnabled = false;
  } else {
    shortcutEnabled = globalShortcut.register(shortcut, toggleWindow);
    if (!shortcutEnabled)
      dialog.showErrorBox(
        "JARVIS",
        "The shortcut is already in use. You can still use the tray or application menu.",
      );
  }
  updateMenus();
}

function workspaceCommands() {
  return [
    { label: "Open workspace", click: showWindow },
    { label: "Home", click: () => navigate("home") },
    { label: "My day", click: () => navigate("today") },
    { label: "Actions", click: () => navigate("actions") },
    { label: "Brain", click: () => navigate("brain") },
    { label: "Devices", click: () => navigate("devices") },
    { type: "separator" },
    {
      label: "Compact floating window",
      type: "checkbox",
      checked: compact,
      click: () => setCompact(!compact),
    },
    {
      label: "Global show/hide shortcut",
      type: "checkbox",
      checked: shortcutEnabled,
      click: toggleShortcut,
    },
    { label: "Open in browser (voice, connections, exports)", click: openBrowser },
    { type: "separator" },
    { label: "Hide JARVIS", click: hideWindow },
    { role: "quit", label: "Quit JARVIS" },
  ];
}

function updateMenus() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "JARVIS", submenu: workspaceCommands() },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
        ],
      },
      { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
    ]),
  );
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(workspaceCommands()));
}

function createWindow() {
  compact = false;
  previousBounds = undefined;
  window = new BrowserWindow({
    title: "JARVIS — Trinity ONE",
    width: 1240,
    height: 860,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: "#0e0e0e",
    show: false,
    icon: iconPath,
    webPreferences: { ...WEB_PREFERENCES },
  });
  secureContents(window.webContents);
  window.on("page-title-updated", (event) => event.preventDefault());
  window.once("ready-to-show", () => {
    if (validWindow()) window.show();
  });
  window.on("closed", () => {
    window = undefined;
    compact = false;
  });
  // Failures show a local native dialog; no downgrade to HTTP or alternate host.
  window.webContents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3 && validWindow()) {
      window.show();
      dialog.showErrorBox(
        "JARVIS",
        "The secure workspace is unavailable. Use View > Reload to retry, or open it in your browser.",
      );
    }
  });
  window.webContents.on("render-process-gone", () => {
    if (validWindow() && !exiting)
      dialog.showErrorBox(
        "JARVIS",
        "The workspace stopped. Close and reopen the application to continue.",
      );
  });
  void window.loadURL(destination("home")).catch(() => {});
}

async function runSmoke() {
  const probe = new BrowserWindow({ show: false, webPreferences: { ...WEB_PREFERENCES } });
  secureContents(probe.webContents);
  await probe.loadURL("data:text/html,%3Ctitle%3EJARVIS%20local%20test%3C%2Ftitle%3E");
  const result = await probe.webContents.executeJavaScript(
    "({ node: typeof require, process: typeof process, popup: window.open('about:blank') === null })",
  );
  const prefs = probe.webContents.getLastWebPreferences();
  if (
    result.node !== "undefined" ||
    result.process !== "undefined" ||
    !result.popup ||
    prefs.nodeIntegration !== false ||
    prefs.contextIsolation !== true ||
    prefs.sandbox !== true
  ) {
    throw new Error("Desktop isolation smoke test failed");
  }
  probe.destroy();
  console.log("JARVIS desktop offline renderer isolation passed");
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (app.isReady() && !smoke) showWindow();
  });
  app.on("before-quit", () => {
    exiting = true;
    globalShortcut.unregisterAll();
  });
  // Closing the last window exits so the ephemeral sign-in session is discarded.
  app.on("window-all-closed", () => app.quit());
  app.on("activate", () => {
    if (!smoke) showWindow();
  });
  app
    .whenReady()
    .then(async () => {
      if (smoke) {
        try {
          await runSmoke();
          app.exit(0);
        } catch (error) {
          console.error(error);
          app.exit(1);
        }
        return;
      }
      createWindow();
      try {
        const icon = nativeImage.createFromPath(iconPath).resize({ width: 24, height: 24 });
        if (!icon.isEmpty()) {
          tray = new Tray(icon);
          tray.setToolTip("JARVIS — Trinity ONE");
          tray.on("click", toggleWindow);
        }
      } catch {
        // Native menu + window remain usable on devices without a tray.
      }
      updateMenus();
    })
    .catch(() => app.exit(1));
}
