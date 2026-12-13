const cameraWorld = globalThis as typeof globalThis & { loolitePreviewToken?: string };
const token = cameraWorld.loolitePreviewToken;
delete cameraWorld.loolitePreviewToken;

if (token) void mountCamera(token);

async function mountCamera(token: string) {
  document.querySelector("[data-loolite-camera]")?.remove();
  const stored = await chrome.storage.sync.get({ circle: true, size: 200 });
  const host = document.createElement("div");
  host.dataset.looliteCamera = "";
  host.style.cssText = "all:initial;position:fixed;right:24px;bottom:24px;z-index:2147483647;visibility:hidden";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    .bubble {
      box-sizing: border-box; position: relative; padding: 4px; cursor: grab; touch-action: none;
      border-radius: ${stored.circle ? "50%" : "18px"};
      width: min(var(--size), calc(100vw - 24px)); aspect-ratio: ${stored.circle ? "1" : "16 / 9"};
      background: conic-gradient(from 10deg, #ac96fe, #d884ed, #fa8c9e, #aab5fd, #ac96fe);
      box-shadow: 0 8px 32px #23184255;
    }
    .bubble:active { cursor: grabbing; }
    iframe { width: 100%; height: 100%; border: 0; display: block; border-radius: inherit; pointer-events: none; }
  `;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.title = "Drag to move. Double-click to resize.";
  let size = Math.min(600, Math.max(150, Number(stored.size) || 200));
  bubble.style.setProperty("--size", `${size}px`);
  const frame = document.createElement("iframe");
  frame.title = "LooLite camera preview";
  frame.allow = "autoplay";
  const frameUrl = chrome.runtime.getURL("video.html");
  frame.src = `${frameUrl}#${encodeURIComponent(token)}`;
  bubble.append(frame);
  shadow.append(style, bubble);
  document.documentElement.append(host);

  const listeners = new AbortController();
  const observer = new MutationObserver(() => {
    if (!host.isConnected) {
      listeners.abort();
      observer.disconnect();
    }
  });
  observer.observe(document.documentElement, { childList: true });
  window.addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow || event.origin !== frameUrl.slice(0, frameUrl.lastIndexOf("/"))) return;
    if (event.data?.type === "loolite:overlay-visibility") {
      host.style.visibility = event.data.visible === true ? "visible" : "hidden";
    }
  }, { signal: listeners.signal });

  let drag: { pointer: number; dx: number; dy: number } | undefined;
  function place(left: number, top: number) {
    const { width, height } = bubble.getBoundingClientRect();
    host.style.right = host.style.bottom = "auto";
    host.style.left = `${Math.max(0, Math.min(left, innerWidth - width))}px`;
    host.style.top = `${Math.max(0, Math.min(top, innerHeight - height))}px`;
  }
  bubble.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const { left, top } = bubble.getBoundingClientRect();
    drag = { pointer: event.pointerId, dx: event.clientX - left, dy: event.clientY - top };
    bubble.setPointerCapture(event.pointerId);
  });
  bubble.addEventListener("pointermove", (event) => {
    if (drag?.pointer === event.pointerId) place(event.clientX - drag.dx, event.clientY - drag.dy);
  });
  bubble.addEventListener("lostpointercapture", () => { drag = undefined; });
  bubble.addEventListener("dblclick", () => {
    size = size >= Math.min(600, innerWidth - 100) ? 150 : size + 50;
    bubble.style.setProperty("--size", `${size}px`);
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
    void chrome.storage.sync.set({ size }).catch(console.error);
  });
  window.addEventListener("resize", () => {
    if (host.style.left) place(host.offsetLeft, host.offsetTop);
  }, { signal: listeners.signal });
}
