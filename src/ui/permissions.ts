import { DeviceKind } from "../recording/protocol";

export function devicePermission(kind: DeviceKind) {
  return navigator.permissions.query({ name: kind === "mic" ? "microphone" : "camera" });
}

export async function requestDevice(kind: DeviceKind, popup = false) {
  const permission = await devicePermission(kind);
  if (permission.state === "granted") return;
  const name = kind === "mic" ? "microphone" : "camera";
  if (popup) {
    await chrome.runtime.openOptionsPage();
    throw new Error(`Allow ${name} access in LooLite settings, then try again.`);
  }
  if (permission.state === "denied") throw new Error(`Allow ${name} access in Chrome’s site settings for LooLite.`);
  const stream = await navigator.mediaDevices.getUserMedia(kind === "mic" ? { audio: true } : { video: true });
  stream.getTracks().forEach((track) => track.stop());
}
