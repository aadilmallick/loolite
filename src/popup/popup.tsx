import { createRoot } from "react-dom/client";
import { Brand, DeviceSelect, Icon, Notice, RecordingControls, Status, Toggle } from "../ui/controls";
import { useAction, useDevices, useRecording, useSettings } from "../ui/hooks";
import { requestDevice } from "../ui/permissions";
import { isLive, sendCommand } from "../recording/protocol";
import "../ui/recorder.css";

function Popup() {
  const { state, ready } = useRecording();
  const preferences = useSettings();
  const { settings } = preferences;
  const { devices } = useDevices();
  const action = useAction();
  const live = isLive(state);
  const idle = state.phase === "idle";
  const selecting = !idle && live;
  const camera = selecting ? state.camera : settings.camera;
  const mic = selecting ? state.mic : settings.mic;

  const start = () => action.run(async () => {
    if (settings.camera) await requestDevice("camera", true);
    if (settings.mic) await requestDevice("mic", true);
    await sendCommand({ type: "start", settings: { ...settings, mode: "screen" } });
  });

  const overlay = (visible: boolean) => action.run(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined || !/^https?:/.test(tab.url || "")) throw new Error("Open a regular web page to use the page overlay.");
    await sendCommand({ type: "overlay", visible, tabId: tab.id });
  });

  return <main className="popup-shell">
    <header className="topbar">
      <Brand/>
      <button aria-label="Settings" title="Settings" type="button" className="button button-quiet icon-button"
        onClick={() => void action.run(() => chrome.runtime.openOptionsPage())}><Icon name="settings"/></button>
    </header>
    <div className="popup-heading"><h1>Screen recorder</h1><Status state={state}/></div>
    {ready && preferences.ready && idle && <>
      <section className="popup-inputs" aria-label="Capture inputs">
        <Toggle label="Camera" checked={camera} onChange={(value) => void action.run(() => preferences.set("camera", value))}/>
        {camera && <DeviceSelect kind="camera" devices={devices} value={settings.videoDeviceId}
          onChange={(deviceId) => void action.run(() => preferences.set("videoDeviceId", deviceId))}/>}
        <Toggle label="Microphone" checked={mic} onChange={(value) => void action.run(() => preferences.set("mic", value))}/>
        {mic && <DeviceSelect kind="mic" devices={devices} value={settings.audioDeviceId}
          onChange={(deviceId) => void action.run(() => preferences.set("audioDeviceId", deviceId))}/>}
      </section>
      <button type="button" className="button button-primary wide" disabled={action.pending} onClick={() => void start()}>
        <Icon name="screen"/> Start recording
      </button>
      <div className="popup-meta">{settings.format.toUpperCase()}{settings.compress ? " · Compressed" : ""}</div>
    </>}
    {live && <>
      <RecordingControls state={state} action={action} popup/>
      <div className="device-grid">
        {state.mode === "screen" && <DeviceSelect kind="camera" devices={devices} value={state.videoDeviceId}
          disabled={action.pending} onChange={(deviceId) => void action.command({ type: "select", kind: "camera", deviceId })}/>}
        <DeviceSelect kind="mic" devices={devices} value={state.audioDeviceId}
          disabled={action.pending} onChange={(deviceId) => void action.command({ type: "select", kind: "mic", deviceId })}/>
      </div>
      <button type="button" className="button wide" onClick={() => void action.command({ type: "remote" })}>
        <Icon name="pip"/> Open recording remote
      </button>
      {state.mode === "screen" && <details className="overlay-options">
        <summary>Web page overlay</summary>
        <div className="inline-actions">
          <button type="button" className="button button-small" disabled={!state.camera || action.pending}
            onClick={() => void overlay(true)}>Show camera</button>
          <button type="button" className="button button-small" disabled={action.pending}
            onClick={() => void overlay(false)}>Hide camera</button>
        </div>
      </details>}
    </>}
    {!idle && !live && <p className="muted">{state.phase === "saving" ? "Preparing your download…" : "Waiting for capture to start…"}</p>}
    <Notice text={action.notice || state.notice}/>
  </main>;
}

const root = document.body.appendChild(document.createElement("div"));
createRoot(root).render(<Popup/>);
