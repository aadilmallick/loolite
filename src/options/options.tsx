import { useState } from "react";
import { createRoot } from "react-dom/client";
import { downloadMedia } from "../recording/download";
import { ExportSettings, isLive, sendCommand, VideoFormat } from "../recording/protocol";
import { Brand, DeviceSelect, Icon, Notice, Status, Toggle } from "../ui/controls";
import { useAction, useDevices, useRecording, useSettings } from "../ui/hooks";
import { requestDevice } from "../ui/permissions";
import { Permissions } from "./Permissions";
import "../ui/recorder.css";

function Format({ value, onChange, disabled }: {
  value: VideoFormat; onChange: (format: VideoFormat) => void; disabled?: boolean;
}) {
  return <label className="field">
    <span>File format</span>
    <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as VideoFormat)}>
      <option value="webm">WebM</option>
      <option value="mp4">MP4</option>
    </select>
  </label>;
}

function Converter() {
  const action = useAction();
  const [file, setFile] = useState<File>();
  const [settings, setSettings] = useState<ExportSettings>({ format: "mp4", compress: true });
  const [progress, setProgress] = useState(0);

  function convert() {
    if (!file) return;
    void action.run(async () => {
      setProgress(0);
      const { convertMedia } = await import("../recording/export");
      const output = await convertMedia(file, settings, (ratio) => setProgress(Math.floor(ratio * 100)));
      downloadMedia(output, `${file.name.replace(/\.[^.]+$/, "")}-converted.${settings.format}`);
      const difference = Math.round(100 * (1 - output.size / file.size));
      action.setNotice(difference > 0 ? `Downloaded. The converted file is ${difference}% smaller.` : "Converted file downloaded.");
    });
  }

  return <section className="panel converter">
    <div className="panel-head"><h2>Convert a video</h2><span className="tag">On-device</span></div>
    <p className="muted">Convert existing MP4 and WebM files directly in Chrome.</p>
    <label className="file-field">
      <Icon name="upload"/><span>{file?.name || "Choose an MP4 or WebM file"}</span>
      <input type="file" accept=".mp4,.webm,video/mp4,video/webm" disabled={action.pending} onChange={(event) => {
        const next = event.target.files?.[0];
        if (!next) return;
        setFile(next);
        setSettings((current) => ({ ...current, format: next.name.toLowerCase().endsWith(".mp4") ? "webm" : "mp4" }));
        action.setNotice("");
      }}/>
    </label>
    <fieldset disabled={action.pending}>
      <Format value={settings.format} onChange={(format) => setSettings({ ...settings, format })}/>
      <Toggle label="Compress video" checked={settings.compress} onChange={(compress) => setSettings({ ...settings, compress })}/>
    </fieldset>
    <button className="button button-primary wide" type="button" disabled={!file || action.pending} onClick={convert}>
      {action.pending ? `Converting… ${progress}%` : "Convert and download"}<Icon name="arrow"/>
    </button>
    <Notice text={action.notice}/>
  </section>;
}

function Options() {
  const preferences = useSettings();
  const { settings } = preferences;
  const { state, ready } = useRecording();
  const { devices, refresh } = useDevices();
  const action = useAction();

  const start = (mode: "screen" | "audio") => action.run(async () => {
    if (mode === "screen" && settings.camera) await requestDevice("camera");
    if (mode === "audio" || settings.mic) await requestDevice("mic");
    await sendCommand({ type: "start", settings: { ...settings, mode } });
  });

  return <main className="shell settings-shell">
    <header className="topbar">
      <Brand/>
      <button className="button button-quiet" type="button" onClick={() => void action.command({ type: "remote" })}><Icon name="pip"/> Recording remote</button>
    </header>
    <section className="page-heading"><h1>Recorder settings</h1><p>Set up your inputs and choose how LooLite saves your recordings.</p></section>
    <div className="settings-grid">
      <section className="panel capture">
        <div className="panel-head"><h2>Capture setup</h2><Status state={state}/></div>
        <Permissions action={action} refresh={refresh}/>
        <fieldset disabled={!preferences.ready}>
          <div className="rule"/>
          <Toggle label="Include camera" checked={settings.camera} onChange={(value) => void action.run(() => preferences.set("camera", value))}/>
          <Toggle label="Include microphone" checked={settings.mic} onChange={(value) => void action.run(() => preferences.set("mic", value))}/>
          <div className="device-grid">
            <DeviceSelect kind="camera" value={settings.videoDeviceId} devices={devices} onChange={(value) => void action.run(() => preferences.set("videoDeviceId", value))}/>
            <DeviceSelect kind="mic" value={settings.audioDeviceId} devices={devices} onChange={(value) => void action.run(() => preferences.set("audioDeviceId", value))}/>
          </div>
          <Toggle label="Round camera frame" checked={settings.circle} onChange={(value) => void action.run(() => preferences.set("circle", value))}/>
        </fieldset>
        <div className="inline-actions">
          <button className="button button-primary" type="button" disabled={!ready || !preferences.ready || state.phase !== "idle" || action.pending}
            onClick={() => void start("screen")}><Icon name="screen"/> Record screen</button>
          <button className="button" type="button" disabled={!ready || !preferences.ready || state.phase !== "idle" || action.pending}
            onClick={() => void start("audio")}><Icon name="mic"/> Record audio</button>
          {isLive(state) && <button className="button button-stop" type="button" onClick={() => void action.command({ type: "stop" })}><Icon name="stop"/> Stop</button>}
        </div>
        <Notice text={action.notice || state.notice}/>
      </section>
      <section className="panel export">
        <h2>Recording export</h2>
        <fieldset disabled={!preferences.ready}>
          <Format value={settings.format} onChange={(format) => void action.run(() => preferences.set("format", format))}/>
          <Toggle label="Compress recordings" checked={settings.compress} onChange={(value) => void action.run(() => preferences.set("compress", value))}>
            Prioritize smaller files when encoding.
          </Toggle>
        </fieldset>
      </section>
      <Converter/>
    </div>
  </main>;
}

const root = document.body.appendChild(document.createElement("div"));
createRoot(root).render(<Options/>);
