export type VideoFormat = "webm" | "mp4";
export type ExportSettings = { format: VideoFormat; compress: boolean };
export type DeviceKind = "camera" | "mic";

export interface RecordingSettings extends ExportSettings {
  mic: boolean;
  camera: boolean;
  audioDeviceId: string;
  videoDeviceId: string;
  circle: boolean;
}

export interface StartRecording extends RecordingSettings {
  mode: "screen" | "audio";
}

export interface RecordingState {
  phase: "idle" | "starting" | "recording" | "paused" | "saving";
  mode: StartRecording["mode"];
  camera: boolean;
  mic: boolean;
  audioDeviceId: string;
  videoDeviceId: string;
  elapsed: number;
  runningSince: number | null;
  progress?: number;
  notice?: string;
}

export const idleState: RecordingState = {
  phase: "idle", mode: "screen", camera: false, mic: false,
  audioDeviceId: "", videoDeviceId: "", elapsed: 0, runningSince: null,
};

export const recordingStateKey = "recordingState";
export const remotePath = "enableCamera.html";
export const previewPort = "loolite:camera-preview";

export type RecordingCommand =
  | { type: "start"; settings: StartRecording }
  | { type: "stop" | "pause" | "resume" }
  | { type: "enable"; kind: DeviceKind; enabled: boolean }
  | { type: "select"; kind: DeviceKind; deviceId: string };

export type BackgroundCommand = RecordingCommand
  | { type: "remote" }
  | { type: "overlay"; visible: boolean; tabId: number };

export type OffscreenCommand = RecordingCommand
  | { type: "authorize-overlay"; tabId: number; token: string | null };

export type RecorderUpdate =
  | { type: "state"; state: RecordingState }
  | { type: "preference"; key: "videoDeviceId" | "audioDeviceId"; deviceId: string };

export type PreviewMessage =
  | { type: "token"; token: string }
  | { type: "description"; description: RTCSessionDescriptionInit }
  | { type: "state"; camera: boolean };

export function isLive(state: RecordingState) {
  return state.phase === "recording" || state.phase === "paused";
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function sendCommand(command: BackgroundCommand) {
  const response = await chrome.runtime.sendMessage({ target: "background", command });
  if (!response?.ok) throw new Error(response?.error || "LooLite could not reach the recorder. Try reopening the extension.");
}

export function replyTo(promise: Promise<unknown>, send: (response: unknown) => void) {
  void promise.then(
    () => send({ ok: true }),
    (error: unknown) => send({ ok: false, error: errorText(error) }),
  );
}
