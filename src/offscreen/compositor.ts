interface TrackProcessor {
  readable: ReadableStream<VideoFrame>;
}

interface GeneratedTrack extends MediaStreamTrack {
  writable: WritableStream<VideoFrame>;
}

// Chrome's insertable streams API keeps running when the recording tab is hidden.
const chromeVideo = globalThis as typeof globalThis & {
  MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack; maxBufferSize: number }) => TrackProcessor;
  MediaStreamTrackGenerator?: new (init: { kind: "video" }) => GeneratedTrack;
};

export function compositeCamera(screen: MediaStreamTrack, circle: boolean, onFailure: (error: unknown) => void) {
  const { MediaStreamTrackProcessor: Processor, MediaStreamTrackGenerator: Generator } = chromeVideo;
  if (!Processor || !Generator) return;
  const context2d = new OffscreenCanvas(2, 2).getContext("2d", { alpha: false });
  if (!context2d) return;
  const context = context2d;

  const track = new Generator({ kind: "video" });
  const writer = track.writable.getWriter();
  const display = new Processor({ track: screen, maxBufferSize: 1 }).readable.getReader();
  let camera: ReadableStreamDefaultReader<VideoFrame> | undefined;
  let screenFrame: VideoFrame | undefined;
  let cameraFrame: VideoFrame | undefined;
  let lastDraw = -Infinity;
  let closed = false;

  function draw() {
    const now = performance.now();
    if (closed || !screenFrame || now - lastDraw < 32 || (writer.desiredSize ?? 0) <= 0) return;
    lastDraw = now;
    const width = screenFrame.displayWidth;
    const height = screenFrame.displayHeight;
    if (context.canvas.width !== width) context.canvas.width = width;
    if (context.canvas.height !== height) context.canvas.height = height;
    context.drawImage(screenFrame, 0, 0, width, height);
    if (cameraFrame) {
      const size = Math.min(width * 0.23, height * 0.34);
      const boxHeight = circle ? size : size * 9 / 16;
      const inset = Math.max(8, height * 0.035);
      const x = width - size - inset;
      const y = height - boxHeight - inset;
      const scale = Math.max(size / cameraFrame.displayWidth, boxHeight / cameraFrame.displayHeight);
      const cameraWidth = cameraFrame.displayWidth * scale;
      const cameraHeight = cameraFrame.displayHeight * scale;
      context.save();
      context.beginPath();
      if (circle) context.arc(x + size / 2, y + size / 2, size / 2 - 1, 0, 2 * Math.PI);
      else context.roundRect(x, y, size, boxHeight, 8);
      context.clip();
      context.translate(x + size, y);
      context.scale(-1, 1);
      context.drawImage(cameraFrame, (size - cameraWidth) / 2, (boxHeight - cameraHeight) / 2, cameraWidth, cameraHeight);
      context.restore();
    }
    const frame = new VideoFrame(context.canvas, { timestamp: Math.round(now * 1000) });
    void writer.write(frame).catch((error: unknown) => {
      if (!closed) onFailure(error);
    }).finally(() => frame.close());
  }

  async function readDisplay() {
    while (!closed) {
      const { done, value } = await display.read();
      if (done) return;
      if (closed) {
        value.close();
        return;
      }
      screenFrame?.close();
      screenFrame = value;
      draw();
    }
  }
  void readDisplay().catch((error: unknown) => {
    if (!closed) onFailure(error);
  });

  return {
    track,
    setCamera(source?: MediaStreamTrack) {
      void camera?.cancel().catch(() => {});
      camera = undefined;
      cameraFrame?.close();
      cameraFrame = undefined;
      if (!source || closed) {
        draw();
        return;
      }
      const reader = new Processor({ track: source, maxBufferSize: 1 }).readable.getReader();
      camera = reader;
      void (async () => {
        while (!closed && camera === reader) {
          const { done, value } = await reader.read();
          if (done) return;
          if (closed || camera !== reader) {
            value.close();
            return;
          }
          cameraFrame?.close();
          cameraFrame = value;
          draw();
        }
      })().catch((error: unknown) => {
        if (!closed && camera === reader) onFailure(error);
      });
    },
    close() {
      closed = true;
      void display.cancel().catch(() => {});
      void camera?.cancel().catch(() => {});
      void writer.abort().catch(() => {});
      screenFrame?.close();
      cameraFrame?.close();
      track.stop();
    },
  };
}
