import { previewPort, PreviewMessage } from "./protocol";

// The peers are local to Chrome. No STUN or TURN server is configured.
export async function gatherDescription(peer: RTCPeerConnection) {
  if (peer.iceGatheringState !== "complete") {
    await new Promise<void>((resolve) => {
      const check = () => {
        if (peer.iceGatheringState === "complete") finish();
      };
      const finish = () => {
        clearTimeout(timeout);
        peer.removeEventListener("icegatheringstatechange", check);
        resolve();
      };
      const timeout = setTimeout(finish, 3000);
      peer.addEventListener("icegatheringstatechange", check);
      check();
    });
  }
  if (!peer.localDescription) throw new Error("Camera preview has no local description.");
  return peer.localDescription.toJSON();
}

export function connectPreview({
  token, onStream, onCamera, onConnection,
}: {
  token?: string;
  onStream: (stream: MediaStream | null) => void;
  onCamera?: (camera: boolean) => void;
  onConnection?: (ok: boolean) => void;
}) {
  let closed = false;
  let release: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 300;

  function connect() {
    if (closed) return;
    const port = chrome.runtime.connect({ name: previewPort });
    const peer = new RTCPeerConnection({ iceServers: [] });
    let ended = false;
    const timeout = setTimeout(disconnect, 10_000);
    release = disconnect;

    function disconnect() {
      if (ended) return;
      ended = true;
      clearTimeout(timeout);
      port.disconnect();
      peer.close();
      if (!closed) {
        onStream(null);
        onConnection?.(false);
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 5000);
      }
    }

    port.onDisconnect.addListener(() => {
      // Reading lastError keeps a closed recorder from producing a console error.
      void chrome.runtime.lastError;
      disconnect();
    });
    port.onMessage.addListener((message: PreviewMessage) => {
      if (message.type === "state") onCamera?.(message.camera);
      if (message.type === "description") void peer.setRemoteDescription(message.description).catch(disconnect);
    });
    peer.addEventListener("track", ({ track }) => {
      onStream(new MediaStream([track]));
    });
    peer.addEventListener("connectionstatechange", () => {
      if (peer.connectionState === "connected") {
        clearTimeout(timeout);
        delay = 300;
        onConnection?.(true);
      } else if (peer.connectionState === "failed") disconnect();
    });
    peer.addTransceiver("video", { direction: "recvonly" });
    void (async () => {
      await peer.setLocalDescription(await peer.createOffer());
      const description = await gatherDescription(peer);
      if (ended) return;
      if (token) port.postMessage({ type: "token", token } satisfies PreviewMessage);
      port.postMessage({ type: "description", description } satisfies PreviewMessage);
    })().catch(disconnect);
  }

  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    release?.();
  };
}
