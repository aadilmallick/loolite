import { SyncStorage } from "../../chrome-api/storage";
import { RecordingSettings } from "../../recording/protocol";

export const defaultSettings: RecordingSettings = {
  mic: false,
  camera: false,
  audioDeviceId: "",
  videoDeviceId: "",
  circle: true,
  format: "webm",
  compress: false,
};

export const appStorage = new SyncStorage(defaultSettings);

export async function readSettings() {
  const stored = await appStorage.getAll();
  return { ...defaultSettings, ...stored };
}
