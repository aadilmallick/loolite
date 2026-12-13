import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { connectPreview } from "../recording/preview";
import { isLive, RecordingState } from "../recording/protocol";
import { Brand, DeviceSelect, Icon, Notice, RecordingControls, Status } from "../ui/controls";
import { useAction, useDevices, useRecording } from "../ui/hooks";
import "../ui/recorder.css";

function Preview({ stream, state, connected }: { stream: MediaStream | null; state: RecordingState; connected: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current!;
    video.srcObject = stream;
    if (stream) void video.play().catch(() => {});
    return () => { video.srcObject = null; };
  }, [stream]);
  const showing = state.camera && !!stream && connected;
  return <div className="preview">
    <video ref={ref} autoPlay muted playsInline aria-label="Mirrored camera preview" hidden={!showing}/>
    {!showing && <div className="preview-empty">
      <span className="tile-icon"><Icon name={state.mode === "audio" ? "mic" : "camera"} off={!state.camera}/></span>
      <strong>{state.mode === "audio" && isLive(state) ? "Audio recording" : state.camera ? "Connecting to camera" : "Camera is off"}</strong>
    </div>}
  </div>;
}

function Remote() {
  const { state } = useRecording();
  const { devices, refresh } = useDevices();
  const action = useAction();
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [connected, setConnected] = useState(false);
  const [pip, setPip] = useState<Window | null>(null);
  const live = isLive(state);
  const screen = state.mode === "screen";
  const cameraPreview = live && screen && state.camera;

  useEffect(() => {
    if (!cameraPreview) {
      setStream(null);
      setConnected(false);
      return;
    }
    return connectPreview({ onStream: setStream, onConnection: setConnected });
  }, [cameraPreview]);
  useEffect(refresh, [state.camera, state.mic, refresh]);

  async function openPip() {
    if (pip && !pip.closed) {
      pip.close();
      return;
    }
    await action.run(async () => {
      const controller = window.documentPictureInPicture;
      if (!controller) throw new Error("This version of Chrome does not support floating controls.");
      const floating = await controller.requestWindow({ width: 392, height: 375 });
      floating.document.title = "LooLite recording remote";
      for (const style of document.querySelectorAll<HTMLStyleElement>("style")) {
        floating.document.head.append(style.cloneNode(true));
      }
      floating.document.body.className = "pip-body";
      floating.addEventListener("pagehide", () => setPip(null), { once: true });
      setPip(floating);
    });
  }

  const devicesPanel = <div className="device-grid">
    {screen && <DeviceSelect kind="camera" devices={devices} value={state.videoDeviceId}
      disabled={action.pending} onChange={(deviceId) => void action.command({ type: "select", kind: "camera", deviceId })}/>}
    <DeviceSelect kind="mic" devices={devices} value={state.audioDeviceId}
      disabled={action.pending} onChange={(deviceId) => void action.command({ type: "select", kind: "mic", deviceId })}/>
  </div>;
  const notice = action.notice || state.notice;

  return <>
    <main className="shell remote-shell">
      <header className="topbar">
        <Brand/>
        <button type="button" className="button button-quiet" onClick={() => void chrome.runtime.openOptionsPage()}><Icon name="settings"/> Settings</button>
      </header>
      <section className="page-heading">
        <h1>Recording remote</h1>
        <p>Control your recording from this tab or keep the remote floating over your work.</p>
      </section>
      <div className="remote-grid">
        <section className="panel remote-stage" aria-label="Camera preview">
          <div className="panel-head"><h2>Preview</h2><Status state={state}/></div>
          <Preview stream={stream} state={state} connected={connected}/>
        </section>
        <section className="panel remote-controls">
          <h2>Controls</h2>
          {live ? <>
            <RecordingControls state={state} action={action}/>
            <div className="rule"/>
            {devicesPanel}
            <button className="button button-primary wide" type="button" onClick={() => void openPip()} disabled={action.pending}>
              <Icon name="pip"/>{pip ? "Close floating remote" : "Open floating remote"}
            </button>
          </> : <p className="muted">{state.phase === "saving" ? "Preparing your download." : state.phase === "starting" ? "Waiting for capture to start." : "Start a recording from the toolbar or settings."}</p>}
          <Notice text={notice}/>
        </section>
      </div>
    </main>
    {pip && createPortal(<main className="pip-remote">
      <header><Brand/><Status state={state}/></header>
      <Preview stream={stream} state={state} connected={connected}/>
      <RecordingControls state={state} action={action}/>
      {live && devicesPanel}
      <Notice text={notice}/>
    </main>, pip.document.body)}
  </>;
}

const root = document.body.appendChild(document.createElement("div"));
createRoot(root).render(<Remote/>);
