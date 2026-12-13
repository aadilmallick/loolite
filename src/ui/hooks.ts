import { useCallback, useEffect, useState } from "react";
import { appStorage, defaultSettings, readSettings } from "../background/controllers/storage";
import {
  BackgroundCommand, errorText, idleState, RecordingSettings, RecordingState, recordingStateKey, sendCommand,
} from "../recording/protocol";

export function useRecording() {
  const [state, setState] = useState<RecordingState>(idleState);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    let received = false;
    const changed: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "session" || !changes[recordingStateKey]) return;
      received = true;
      setState(changes[recordingStateKey].newValue ?? idleState);
    };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.session.get(recordingStateKey).then((stored) => {
      if (disposed) return;
      if (!received) setState(stored[recordingStateKey] ?? idleState);
      setReady(true);
    }).catch(console.error);
    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, []);
  return { state, ready };
}

export function useSettings() {
  const [settings, setSettings] = useState(defaultSettings);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let disposed = false;
    let modified = false;
    const listener = appStorage.onChanged(({ newValue }, key) => {
      modified = true;
      setSettings((previous) => ({ ...previous, [key]: newValue ?? defaultSettings[key] }));
    });
    void readSettings().then((value) => {
      if (disposed) return;
      if (!modified) setSettings(value);
      setReady(true);
    }).catch(console.error);
    return () => {
      disposed = true;
      chrome.storage.onChanged.removeListener(listener);
    };
  }, []);
  return {
    settings,
    ready,
    set: async <K extends keyof RecordingSettings>(key: K, value: RecordingSettings[K]) => {
      setSettings((previous) => ({ ...previous, [key]: value }));
      try {
        await appStorage.set(key, value);
      } catch (error) {
        const stored = await readSettings();
        setSettings((previous) => ({ ...previous, [key]: stored[key] }));
        throw error;
      }
    },
  };
}

export function useDevices() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const refresh = useCallback(() => {
    void navigator.mediaDevices.enumerateDevices().then(setDevices).catch(console.error);
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return { devices, refresh };
}

export function useAction() {
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setPending(true);
    setNotice("");
    try {
      await action();
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setPending(false);
    }
  };
  return { notice, setNotice, pending, run, command: (command: BackgroundCommand) => run(() => sendCommand(command)) };
}

export function useClock(state: RecordingState) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (state.runningSince === null) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [state.runningSince]);
  const total = Math.floor((state.elapsed + (state.runningSince === null ? 0 : Math.max(0, now - state.runningSince))) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, "0");
  const seconds = (total % 60).toString().padStart(2, "0");
  return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}
