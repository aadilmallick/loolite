import { downloadMedia } from "../recording/download";
import {
  DeviceKind, errorText, idleState, isLive, OffscreenCommand,
  RecorderUpdate, RecordingState, StartRecording,
} from "../recording/protocol";
import { MediaInput, stopTracks } from "./CameraRecorder";
import { compositeCamera } from "./compositor";
import { PreviewHub } from "./PreviewHub";

interface Session {
  settings: StartRecording;
  display?: MediaStream;
  composite?: ReturnType<typeof compositeCamera>;
  audio?: AudioContext;
  destination?: MediaStreamAudioDestinationNode;
  micSource?: MediaStreamAudioSourceNode;
  recorder?: MediaRecorder;
  chunks: Blob[];
  ready?: boolean;
  failure?: string;
}

async function publish(update: RecorderUpdate) {
  const result = await chrome.runtime.sendMessage({ target: "recorder-update", update });
  if (!result?.ok) throw new Error(result?.error || "Could not sync recording state.");
}

export class ScreenRecorder {
  private preview = new PreviewHub();
  private state = idleState;
  private session?: Session;
  private stateWrites = Promise.resolve();
  private camera = new MediaInput("camera", (stream) => this.cameraChanged(stream));
  private mic = new MediaInput("mic", (stream) => this.micChanged(stream));
  private desired = { camera: false, mic: false };
  private inputRequests = { camera: 0, mic: 0 };

  private update(patch: Partial<RecordingState>) {
    const state = this.state = { ...this.state, ...patch };
    this.stateWrites = this.stateWrites.catch(console.error).then(
      () => publish({ type: "state", state }),
    );
    return this.stateWrites;
  }

  async execute(command: OffscreenCommand) {
    if (command.type === "start") {
      if (this.session) throw new Error("Finish the current recording before starting another.");
      const { settings } = command;
      const session = this.session = { settings, chunks: [] };
      this.state = idleState;
      this.desired = { camera: settings.camera && settings.mode === "screen", mic: settings.mic || settings.mode === "audio" };
      const starting = this.update({
        phase: "starting", mode: settings.mode, audioDeviceId: settings.audioDeviceId, videoDeviceId: settings.videoDeviceId,
      });
      void this.capture(session).catch((error: unknown) => this.failStart(session, error));
      await starting;
      return;
    }

    if (command.type === "authorize-overlay" && !command.token) {
      this.preview.authorize(command.tabId, null);
      return;
    }

    const session = this.session;
    if (!session || !isLive(this.state)) throw new Error("There is no active recording.");
    switch (command.type) {
      case "authorize-overlay":
        if (session.settings.mode !== "screen") throw new Error("The page camera requires a screen recording.");
        this.preview.authorize(command.tabId, command.token);
        break;
      case "stop":
        await this.stop(session);
        break;
      case "pause":
        if (session.recorder?.state !== "recording") return;
        session.recorder.pause();
        await this.update({ phase: "paused", elapsed: this.elapsed(), runningSince: null });
        break;
      case "resume":
        if (session.recorder?.state !== "paused") return;
        session.recorder.resume();
        await this.update({ phase: "recording", runningSince: Date.now() });
        break;
      case "enable":
        if (command.kind === "camera" && session.settings.mode === "audio") throw new Error("This is an audio-only recording.");
        await this.changeInput(session, command.kind, command.enabled);
        break;
      case "select":
        await this.changeInput(session, command.kind, this.desired[command.kind], command.deviceId);
        break;
    }
  }

  private elapsed() {
    return this.state.elapsed + (this.state.runningSince === null ? 0 : Math.max(0, Date.now() - this.state.runningSince));
  }

  private async capture(session: Session) {
    const { settings } = session;
    if (settings.mode === "screen") {
      session.display = await navigator.mediaDevices.getDisplayMedia({
        audio: true,
        video: { frameRate: { ideal: 30, max: 30 } },
      });
      const screen = session.display.getVideoTracks()[0];
      if (!screen || screen.readyState !== "live") throw new Error("Screen sharing ended before recording started.");
      screen.addEventListener("ended", () => {
        if (session.ready) void this.stop(session);
      }, { once: true });
      session.composite = compositeCamera(screen, settings.circle, (error) => {
        session.failure = `Video capture failed. ${errorText(error)}`;
        if (session.ready) void this.stop(session);
      });
    }

    session.audio = new AudioContext();
    session.destination = session.audio.createMediaStreamDestination();
    if (session.display?.getAudioTracks().length) {
      session.audio.createMediaStreamSource(session.display).connect(session.destination);
    }
    // Keep the audio graph stable for live switches, independent of the number of sources.
    const inputs = await Promise.allSettled([
      this.desired.camera ? this.camera.open(settings.videoDeviceId, true) : undefined,
      this.desired.mic ? this.mic.open(settings.audioDeviceId, true) : undefined,
    ]);
    const [camera, mic] = inputs;
    if (settings.mode === "audio" && !this.mic.current) {
      throw new Error(mic.status === "rejected" ? `Microphone unavailable. ${errorText(mic.reason)}` : "No live microphone was found.");
    }
    await session.audio.resume();
    const screen = session.display?.getVideoTracks()[0];
    if (settings.mode === "screen" && (screen?.readyState !== "live" || session.failure)) {
      throw new Error(session.failure || "Screen sharing ended before recording started.");
    }
    const video = session.composite?.track ?? screen;
    const recording = new MediaStream([
      ...(video ? [video] : []),
      ...session.destination.stream.getAudioTracks(),
    ]);
    const mimeTypes = video
      ? ["video/webm;codecs=vp8,opus", "video/webm"]
      : ["audio/webm;codecs=opus", "audio/webm"];
    const mimeType = mimeTypes.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("Chrome could not start a WebM encoder.");
    const recorder = session.recorder = new MediaRecorder(recording, { mimeType });
    recorder.addEventListener("dataavailable", ({ data }) => {
      if (data.size) session.chunks.push(data);
    });
    recorder.addEventListener("error", () => {
      session.failure = "Chrome interrupted the recording.";
    });
    recorder.addEventListener("stop", () => void this.save(session).catch(console.error), { once: true });
    recorder.start(1000);
    session.ready = true;
    const notices = [
      camera.status === "rejected" ? `Camera unavailable. ${errorText(camera.reason)}` :
        this.desired.camera && settings.videoDeviceId && camera.value === "" ? "Using the default camera." : "",
      mic.status === "rejected" ? `Microphone unavailable. ${errorText(mic.reason)}` :
        this.desired.mic && settings.audioDeviceId && mic.value === "" ? "Using the default microphone." : "",
    ].filter(Boolean);
    this.desired = { camera: !!this.camera.current, mic: !!this.mic.current };
    await this.update({
      phase: "recording", runningSince: Date.now(),
      videoDeviceId: camera.status === "fulfilled" ? camera.value ?? settings.videoDeviceId : settings.videoDeviceId,
      audioDeviceId: mic.status === "fulfilled" ? mic.value ?? settings.audioDeviceId : settings.audioDeviceId,
      notice: notices.join(" ") || undefined,
    });
  }

  private cameraChanged(stream?: MediaStream) {
    const track = stream?.getVideoTracks()[0];
    this.session?.composite?.setCamera(track);
    this.preview.setTrack(track);
    if (!track && this.desired.camera && isLive(this.state)) {
      this.desired.camera = false;
      void this.update({ camera: false, notice: "The camera disconnected. Turn it on to reconnect." });
    } else if (this.state.camera !== !!track) {
      void this.update({ camera: !!track });
    }
  }

  private micChanged(stream?: MediaStream) {
    const session = this.session;
    session?.micSource?.disconnect();
    if (session) session.micSource = undefined;
    const track = stream?.getAudioTracks()[0];
    if (track && session?.audio && session.destination) {
      track.enabled = this.desired.mic;
      session.micSource = session.audio.createMediaStreamSource(stream!);
      session.micSource.connect(session.destination);
    }
    if (!track && this.desired.mic && isLive(this.state)) {
      this.desired.mic = false;
      void this.update({ mic: false, notice: "The microphone disconnected. Unmute it to reconnect." });
    } else if (this.state.mic !== !!track?.enabled) {
      void this.update({ mic: !!track?.enabled });
    }
  }

  private async changeInput(session: Session, kind: DeviceKind, enabled: boolean, selection?: string) {
    const input = this[kind];
    const key = kind === "camera" ? "videoDeviceId" : "audioDeviceId";
    const request = ++this.inputRequests[kind];
    this.desired[kind] = enabled;
    const id = selection ?? this.state[key];
    if (!enabled) {
      if (kind === "camera" || selection !== undefined || !input.current) input.close();
      if (kind === "mic") input.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
      if (selection !== undefined) await publish({ type: "preference", key, deviceId: selection });
      await this.update({ [kind]: false, [key]: id, notice: undefined });
      return;
    }
    try {
      const selected = await input.open(id, selection === undefined);
      if (this.session !== session || this.inputRequests[kind] !== request ||
          !isLive(this.state) || selected === undefined) return;
      if (kind === "mic") input.current?.getAudioTracks().forEach((track) => { track.enabled = true; });
      if (selection !== undefined || selected !== id) await publish({ type: "preference", key, deviceId: selected });
      await this.update({ [kind]: true, [key]: selected, notice: selected !== id ? `Using the default ${kind === "mic" ? "microphone" : "camera"}.` : undefined });
    } catch (error) {
      if (this.session !== session || this.inputRequests[kind] !== request || !isLive(this.state)) return;
      this.desired[kind] = this.state[kind];
      throw new Error(`Could not use the ${kind === "mic" ? "microphone" : "camera"}. ${errorText(error)}`);
    }
  }

  private async stop(session: Session) {
    if (this.session !== session || !isLive(this.state) || !session.recorder) return;
    const saving = this.update({ phase: "saving", elapsed: this.elapsed(), runningSince: null, progress: 0 });
    if (session.recorder.state !== "inactive") session.recorder.stop();
    await saving;
  }

  private release(session: Session) {
    this.desired = { camera: false, mic: false };
    this.camera.close();
    this.mic.close();
    this.preview.clearOverlays();
    session.composite?.close();
    stopTracks(session.display);
    stopTracks(session.destination?.stream);
    if (session.audio) void session.audio.close().catch(console.error);
  }

  private async failStart(session: Session, error: unknown) {
    await this.update({ phase: "idle", camera: false, mic: false, notice:
      error instanceof DOMException && error.name === "NotAllowedError" && !session.display && session.settings.mode === "screen"
        ? "Screen sharing was cancelled or blocked." : errorText(error),
    });
    this.release(session);
    this.session = undefined;
  }

  private async save(session: Session) {
    if (this.session !== session) return;
    await this.update({ phase: "saving", elapsed: this.elapsed(), runningSince: null, camera: false, mic: false, progress: 0 });
    this.release(session);
    let notice = session.failure;
    try {
      const raw = new Blob(session.chunks, { type: session.recorder!.mimeType });
      session.chunks = [];
      if (!raw.size) throw new Error("There was no recorded media to save.");
      const name = `LooLite-${session.settings.mode}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      let blob = raw;
      let extension = session.settings.format;
      try {
        let last = 0;
        const { convertMedia } = await import("../recording/export");
        blob = await convertMedia(raw, session.settings, (ratio) => {
          const progress = Math.floor(ratio * 100);
          if (progress >= last + 4) {
            last = progress;
            void this.update({ progress });
          }
        });
      } catch (error) {
        extension = "webm";
        notice = `Export conversion failed. The original WebM was saved. ${errorText(error)}`;
      }
      downloadMedia(blob, `${name}.${extension}`);
      notice ??= "Recording downloaded.";
    } catch (error) {
      notice = errorText(error);
    } finally {
      this.session = undefined;
      await this.update({ phase: "idle", progress: undefined, notice });
    }
  }
}
