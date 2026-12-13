import { useEffect, useState } from "react";
import { DeviceKind } from "../recording/protocol";
import { Icon } from "../ui/controls";
import { devicePermission, requestDevice } from "../ui/permissions";
import { useAction } from "../ui/hooks";

export function Permissions({ action, refresh }: { action: ReturnType<typeof useAction>; refresh: () => void }) {
  return <div className="permission-list">
    <Permission kind="camera" action={action} refresh={refresh}/>
    <Permission kind="mic" action={action} refresh={refresh}/>
  </div>;
}

function Permission({ kind, action, refresh }: {
  kind: DeviceKind; action: ReturnType<typeof useAction>; refresh: () => void;
}) {
  const [state, setState] = useState<PermissionState | null>(null);
  useEffect(() => {
    const listeners = new AbortController();
    void devicePermission(kind).then((permission) => {
      if (listeners.signal.aborted) return;
      const read = () => setState(permission.state);
      read();
      permission.addEventListener("change", read, { signal: listeners.signal });
    }).catch(console.error);
    return () => listeners.abort();
  }, [kind]);
  const label = kind === "camera" ? "Camera" : "Microphone";
  return <div className="permission-row">
    <span className="tile-icon"><Icon name={kind}/></span>
    <span><strong>{label}</strong><small>{state === "granted" ? "Access allowed" : state === "denied" ? "Blocked in Chrome" : "Permission required"}</small></span>
    {state !== "granted" && <button className="button button-small" type="button" disabled={action.pending || state === null}
      onClick={() => void action.run(async () => {
        await requestDevice(kind);
        setState((await devicePermission(kind)).state);
        refresh();
      })}>Allow {label.toLowerCase()}</button>}
  </div>;
}
