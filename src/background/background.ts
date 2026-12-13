import Offscreen from "../chrome-api/offscreen";
import {
  BackgroundCommand, idleState, isLive, OffscreenCommand, RecorderUpdate, RecordingState,
  recordingStateKey, remotePath, replyTo,
} from "../recording/protocol";
import { injectCamera, removeCamera } from "./controllers/scriptingControllers";
import { appStorage } from "./controllers/storage";

const offscreenPath = "offscreen.html";
const remoteUrl = chrome.runtime.getURL(remotePath);
const controlPages = new Set(["popup.html", "options.html", remotePath].map((path) => chrome.runtime.getURL(path)));
const overlayTabs = new Set<number>();
let starting = false;
let openingRemote: Promise<void> | undefined;

async function ensureOffscreen() {
  await Offscreen.setupOffscreenDocument({
    url: offscreenPath,
    reasons: Offscreen.getReasons(["DISPLAY_MEDIA", "USER_MEDIA", "WEB_RTC", "BLOBS"]),
    justification: "Record the selected screen and input devices and share a local camera preview with the recording controls.",
  });
}

async function forward(command: OffscreenCommand) {
  const result = await chrome.runtime.sendMessage({ target: "offscreen", command });
  if (!result?.ok) throw new Error(result?.error || "The recorder is unavailable.");
}

async function openRemote(active: boolean) {
  if (openingRemote) {
    await openingRemote;
    if (!active) return;
  }
  openingRemote = (async () => {
    const [tab] = await chrome.tabs.query({ url: remoteUrl });
    if (tab?.id !== undefined) {
      if (active || !tab.pinned) {
        await chrome.tabs.update(tab.id, active ? { active: true, pinned: true } : { pinned: true });
      }
      if (active) await chrome.windows.update(tab.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: remoteUrl, pinned: true, active });
    }
  })();
  try {
    await openingRemote;
  } finally {
    openingRemote = undefined;
  }
}

async function updateState(state: RecordingState, previous?: RecordingState) {
  const badge = { idle: "", starting: "…", recording: "REC", paused: "Ⅱ", saving: "…" }[state.phase];
  await chrome.action.setBadgeText({ text: badge });
  await chrome.action.setBadgeBackgroundColor({ color: state.phase === "recording" ? "#bf304d" : "#55516b" });
  if (isLive(state) && previous?.phase === "starting" && state.mode === "screen") {
    await openRemote(false);
  }
  if (!isLive(state) && state.phase !== "starting" && overlayTabs.size) {
    const tabs = [...overlayTabs];
    overlayTabs.clear();
    await Promise.allSettled(tabs.map(removeCamera));
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[recordingStateKey];
  if (area === "session" && change) {
    void updateState(change.newValue ?? idleState, change.oldValue).catch(console.error);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => overlayTabs.delete(tabId));

async function handle(command: BackgroundCommand) {
  if (command.type === "remote") return openRemote(true);
  if (command.type === "start") {
    if (starting) throw new Error("A recording is already starting.");
    starting = true;
    try {
      await ensureOffscreen();
      await forward(command);
    } finally {
      starting = false;
    }
    return;
  }
  if (!await Offscreen.getOffscreenDocument()) throw new Error("There is no active recording.");
  if (command.type === "overlay") {
    const token = command.visible ? crypto.randomUUID() : null;
    await forward({ type: "authorize-overlay", tabId: command.tabId, token });
    if (!token) {
      overlayTabs.delete(command.tabId);
      await removeCamera(command.tabId);
      return;
    }
    try {
      await injectCamera(command.tabId, token);
      overlayTabs.add(command.tabId);
    } catch (error) {
      await forward({ type: "authorize-overlay", tabId: command.tabId, token: null });
      throw error;
    }
    return;
  }
  await forward(command);
}

chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (sender.id !== chrome.runtime.id || !sender.url) return;
  if (message?.target === "recorder-update" && sender.url === chrome.runtime.getURL(offscreenPath) && !sender.tab) {
    const update = message.update as RecorderUpdate;
    const write = update.type === "state"
      ? chrome.storage.session.set({ [recordingStateKey]: update.state })
      : appStorage.set(update.key, update.deviceId);
    replyTo(write, send);
    return true;
  }
  if (message?.target !== "background" || !controlPages.has(sender.url) || (sender.frameId ?? 0) !== 0) return;
  replyTo(handle(message.command as BackgroundCommand), send);
  return true;
});

async function reconcile() {
  if (!await Offscreen.getOffscreenDocument() && !starting) {
    await chrome.storage.session.remove(recordingStateKey);
    await updateState(idleState);
  }
}

chrome.runtime.onStartup.addListener(() => void reconcile().catch(console.error));
chrome.runtime.onInstalled.addListener(() => void reconcile().catch(console.error));
