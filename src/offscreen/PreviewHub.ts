import { gatherDescription } from "../recording/preview";
import { previewPort, PreviewMessage, remotePath } from "../recording/protocol";

interface Client {
  tabId?: number;
  close(): void;
  update(track: MediaStreamTrack | undefined): void;
}

export class PreviewHub {
  private clients = new Set<Client>();
  private authorizedTabs = new Map<number, string>();
  private track?: MediaStreamTrack;

  constructor() {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === previewPort) this.attach(port);
    });
  }

  authorize(tabId: number, token: string | null) {
    for (const client of this.clients) {
      if (client.tabId === tabId) client.close();
    }
    if (token) this.authorizedTabs.set(tabId, token);
    else this.authorizedTabs.delete(tabId);
  }

  clearOverlays() {
    for (const tabId of this.authorizedTabs.keys()) this.authorize(tabId, null);
  }

  setTrack(track?: MediaStreamTrack) {
    this.track = track;
    for (const client of this.clients) client.update(track);
  }

  private attach(port: chrome.runtime.Port) {
    const sender = port.sender;
    const isRemote = sender?.id === chrome.runtime.id && sender.frameId === 0 &&
      sender.url === chrome.runtime.getURL(remotePath);
    const overlay = sender?.id === chrome.runtime.id &&
      sender.url?.startsWith(chrome.runtime.getURL("video.html") + "#") &&
      sender.tab?.id !== undefined && sender.frameId !== 0;
    if (!isRemote && !overlay) {
      port.disconnect();
      return;
    }

    const tabId = overlay ? sender?.tab?.id : undefined;
    let token: string | undefined;
    let peer: RTCPeerConnection | undefined;
    let transceiver: RTCRtpTransceiver | undefined;
    let closed = false;
    let camera = this.track;
    let replacing = Promise.resolve();
    const client: Client = {
      tabId,
      close: () => {
        if (closed) return;
        closed = true;
        this.clients.delete(client);
        peer?.close();
        port.disconnect();
      },
      update: (track) => {
        camera = track;
        if (closed || !transceiver) return;
        replacing = replacing.then(async () => {
          if (closed) return;
          await transceiver!.sender.replaceTrack(track ?? null);
          if (!closed) port.postMessage({ type: "state", camera: !!track } satisfies PreviewMessage);
        }).catch(() => client.close());
      },
    };

    this.clients.add(client);
    port.onDisconnect.addListener(client.close);
    port.onMessage.addListener((message: PreviewMessage) => {
      if (message.type === "token" && !peer) token = message.token;
      if (message.type !== "description" || peer) return;
      if (!isRemote && (!token || tabId === undefined || token !== this.authorizedTabs.get(tabId))) {
        client.close();
        return;
      }
      const connection = new RTCPeerConnection({ iceServers: [] });
      peer = connection;
      connection.addEventListener("connectionstatechange", () => {
        if (connection.connectionState === "failed") client.close();
      });
      void (async () => {
        await connection.setRemoteDescription(message.description);
        const sending = connection.getTransceivers()[0];
        sending.direction = "sendonly";
        transceiver = sending;
        client.update(camera);
        await replacing;
        await connection.setLocalDescription(await connection.createAnswer());
        const description = await gatherDescription(connection);
        if (!closed) port.postMessage({ type: "description", description } satisfies PreviewMessage);
      })().catch(() => client.close());
    });
  }
}
