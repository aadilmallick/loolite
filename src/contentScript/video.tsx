import { connectPreview } from "../recording/preview";

const style = document.createElement("style");
style.textContent = "html,body{margin:0;width:100%;height:100%;overflow:hidden}video{display:block;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}";
document.head.append(style);
const video = document.createElement("video");
video.muted = true;
video.autoplay = true;
video.playsInline = true;
document.body.append(video);

if (window.parent !== window && location.hash.length > 1) {
  let camera = false;
  let playing = false;
  const visibility = () => {
    window.parent.postMessage({ type: "loolite:overlay-visibility", visible: camera && playing }, "*");
  };
  video.addEventListener("playing", () => { playing = true; visibility(); });
  const close = connectPreview({
    token: decodeURIComponent(location.hash.slice(1)),
    onCamera: (enabled) => {
      camera = enabled;
      visibility();
    },
    onStream: (stream) => {
      playing = false;
      video.srcObject = stream;
      visibility();
      if (stream) void video.play().catch(() => {});
    },
  });
  window.addEventListener("pagehide", close, { once: true });
}
