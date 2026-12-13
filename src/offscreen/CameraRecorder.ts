import { DeviceKind } from "../recording/protocol";

export function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function unavailable(error: unknown) {
  return error instanceof DOMException && ["NotFoundError", "OverconstrainedError"].includes(error.name);
}

export class MediaInput {
  private stream?: MediaStream;
  private deviceId = "";
  private generation = 0;

  constructor(private kind: DeviceKind, private changed: (stream?: MediaStream) => void) {}

  get current() {
    return this.stream?.getTracks().some((track) => track.readyState === "live") ? this.stream : undefined;
  }

  async open(id: string, allowDefault: boolean): Promise<string | undefined> {
    const generation = ++this.generation;
    if (this.current && this.deviceId === id) return id;
    let selected = id;
    let stream: MediaStream;
    const capture = (deviceId: string) => {
      const exact = deviceId ? { exact: deviceId } : undefined;
      return navigator.mediaDevices.getUserMedia(this.kind === "camera" ? {
        video: { deviceId: exact, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
      } : {
        audio: { deviceId: exact, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    };
    try {
      stream = await capture(id);
    } catch (error) {
      if (generation !== this.generation) return;
      if (!id || !allowDefault || !unavailable(error)) throw error;
      selected = "";
      stream = await capture(selected);
    }
    if (generation !== this.generation) {
      stopTracks(stream);
      return;
    }
    const track = stream.getTracks()[0];
    if (!track || track.readyState !== "live") {
      stopTracks(stream);
      throw new Error(this.kind === "camera" ? "No live camera was found." : "No live microphone was found.");
    }
    stopTracks(this.stream);
    this.stream = stream;
    this.deviceId = selected;
    track.addEventListener("ended", () => {
      if (this.stream !== stream) return;
      this.stream = undefined;
      this.changed();
    }, { once: true });
    this.changed(stream);
    return selected;
  }

  close() {
    this.generation++;
    if (!this.stream) return;
    stopTracks(this.stream);
    this.stream = undefined;
    this.changed();
  }
}
