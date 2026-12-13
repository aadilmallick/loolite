import {
  BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat,
  Output, QUALITY_LOW, WEBM, WebMOutputFormat,
} from "mediabunny";
import { ExportSettings } from "./protocol";

export async function convertMedia(
  source: Blob,
  settings: ExportSettings,
  onProgress?: (progress: number) => void,
) {
  const input = new Input({ source: new BlobSource(source), formats: [WEBM, MP4] });
  try {
    const target = new BufferTarget();
    const output = new Output({
      target,
      format: settings.format === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat(),
    });
    const compress = settings.compress;
    const budget = compress ? await compressionBudget(input, source.size) : undefined;
    const conversion = await Conversion.init({
      input,
      output,
      showWarnings: false,
      video: settings.format === "mp4"
        ? { codec: "avc", forceTranscode: compress, bitrate: budget?.video }
        : compress ? { codec: "vp9", forceTranscode: true, bitrate: budget?.video } : undefined,
      audio: settings.format === "mp4"
        ? { codec: "aac", forceTranscode: compress, quality: compress ? QUALITY_LOW : undefined }
        : compress ? { codec: "opus", forceTranscode: true, bitrate: budget?.audio } : undefined,
    });
    if (!conversion.isValid || conversion.discardedTracks.some(({ track }) => track.isAudioTrack() || track.isVideoTrack())) {
      throw new Error("Chrome could not encode all the tracks in the selected format.");
    }
    conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer?.byteLength) throw new Error("The export is empty.");
    const mime = await output.getMimeType();
    return new Blob([target.buffer], { type: mime });
  } finally {
    input.dispose();
  }
}

async function compressionBudget(input: Input, sourceSize: number) {
  const [duration, videoTracks, audioTracks] = await Promise.all([
    input.computeDuration(), input.getVideoTracks(), input.getAudioTracks(),
  ]);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("The source duration could not be determined.");
  const target = Math.floor(sourceSize * 8 * 0.7 / duration);
  const audioShare = target / Math.max(audioTracks.length, 1) * (videoTracks.length ? 0.16 : 1);
  const audio = Math.max(24_000, Math.min(96_000, Math.round(audioShare / 1000) * 1000));
  const video = Math.max(80_000, Math.floor((target - audio * audioTracks.length) / Math.max(videoTracks.length, 1)));
  return { video, audio };
}
