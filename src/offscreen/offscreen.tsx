import { OffscreenCommand, replyTo } from "../recording/protocol";
import { ScreenRecorder } from "./ScreenRecorder";

const recorder = new ScreenRecorder();

chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (message?.target !== "offscreen" || sender.id !== chrome.runtime.id ||
      sender.tab || (sender.url && sender.url !== chrome.runtime.getURL("background.js"))) return;
  replyTo(recorder.execute(message.command as OffscreenCommand), send);
  return true;
});
