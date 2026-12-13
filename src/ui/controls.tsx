import type { ReactNode } from "react";
import { DeviceKind, isLive, RecordingState, sendCommand } from "../recording/protocol";
import { useAction, useClock } from "./hooks";
import { requestDevice } from "./permissions";

const paths = {
  camera: <><rect x="2.5" y="6" width="13" height="12" rx="2" /><path d="m15.5 11 5-3v8l-5-3"/></>,
  mic: <><rect x="9" y="2.5" width="6" height="13" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6"/></>,
  pause: <><path d="M9 5v14m6-14v14" strokeWidth="3.5"/></>,
  play: <path d="m9 5 11 7-11 7z" fill="currentColor"/>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>,
  pip: <><rect x="2.5" y="5" width="19" height="14" rx="2"/><rect x="12" y="11" width="6.5" height="4.5" rx=".65" fill="currentColor"/></>,
  screen: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3m0 13v3m9.5-9.5h-3m-13 0h-3m16.2-6.7-2.1 2.1m-9.2 9.2-2.1 2.1m13.4 0-2.1-2.1M7.4 7.4 5.3 5.3"/><circle cx="12" cy="12" r="7"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  upload: <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>,
};

export function Icon({ name, off = false }: { name: keyof typeof paths; off?: boolean }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths[name]}
    {off && <path d="M3 3l18 18" strokeWidth="2.2"/>}
  </svg>;
}

export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true"><i /><i /></span>LooLite</span>;
}

export function Status({ state }: { state: RecordingState }) {
  const time = useClock(state);
  const label = { idle: "Ready", starting: "Starting", recording: "Recording", paused: "Paused", saving: "Saving" }[state.phase];
  return <div className={`status status-${state.phase}`}>
    <span className="status-dot" />{label}
    {isLive(state) && <span className="status-time" aria-label="Elapsed time">{time}</span>}
    {state.phase === "saving" && state.progress !== undefined && <span className="status-time">{state.progress}%</span>}
  </div>;
}

export function DeviceSelect({
  kind, value, devices, disabled, onChange,
}: {
  kind: DeviceKind; value: string; devices: MediaDeviceInfo[];
  disabled?: boolean; onChange: (value: string) => void;
}) {
  const label = kind === "camera" ? "Camera" : "Microphone";
  const input = kind === "camera" ? "videoinput" : "audioinput";
  const choices = devices.filter((device) => device.kind === input && device.deviceId && device.deviceId !== "default");
  return <label className="field">
    <span>{label}</span>
    <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      <option value="">System default</option>
      {value && value !== "default" && !choices.some((device) => device.deviceId === value) &&
        <option value={value}>Saved device</option>}
      {value === "default" && <option value="default">Default device</option>}
      {choices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${label} ${index + 1}`}</option>)}
    </select>
  </label>;
}

export function Toggle({ label, children, checked, onChange }: {
  label: string; children?: ReactNode; checked: boolean; onChange: (enabled: boolean) => void;
}) {
  return <label className="toggle-row">
    <span><strong>{label}</strong>{children && <small>{children}</small>}</span>
    <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)}/>
  </label>;
}

export function Notice({ text }: { text?: string }) {
  return text ? <p className="notice" role="status">{text}</p> : null;
}

export function RecordingControls({ state, action, popup = false }: {
  state: RecordingState; action: ReturnType<typeof useAction>; popup?: boolean;
}) {
  if (!isLive(state)) return null;
  const paused = state.phase === "paused";
  const enable = (kind: DeviceKind) => action.run(async () => {
    const enabled = !state[kind];
    if (enabled) await requestDevice(kind, popup);
    await sendCommand({ type: "enable", kind, enabled });
  });
  return <div className="transport">
    {state.mode === "screen" && <button className={`button ${state.camera ? "" : "button-off"}`} type="button" disabled={action.pending}
      aria-label={state.camera ? "Turn camera off" : "Turn camera on"}
      onClick={() => void enable("camera")}>
      <Icon name="camera" off={!state.camera}/><span>{state.camera ? "Camera on" : "Camera off"}</span>
    </button>}
    <button className={`button ${state.mic ? "" : "button-off"}`} type="button" disabled={action.pending}
      aria-label={state.mic ? "Mute microphone" : "Unmute microphone"}
      onClick={() => void enable("mic")}>
      <Icon name="mic" off={!state.mic}/><span>{state.mic ? "Mic on" : "Mic muted"}</span>
    </button>
    <button className="button" type="button" disabled={action.pending}
      onClick={() => void action.command({ type: paused ? "resume" : "pause" })}>
      <Icon name={paused ? "play" : "pause"}/><span>{paused ? "Resume" : "Pause"}</span>
    </button>
    <button className="button button-stop" type="button"
      onClick={() => void action.command({ type: "stop" })}>
      <Icon name="stop"/><span>Stop</span>
    </button>
  </div>;
}
