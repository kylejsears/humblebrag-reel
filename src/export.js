// Saves the film as an MP4, frame by frame, on the person's own device.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from '../vendor/mediabunny.min.js';
import { FPS } from './timeline.js';

const BITRATE = 16_000_000;

export async function pickCodec() {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of ['avc', 'hevc']) if (await canEncodeVideo(codec, { width: 1080, height: 1920, bitrate: BITRATE })) return codec;
  return null;
}

export async function saveVideo(canvas, film, { onProgress = () => {}, signal, seconds = film.timeline.time.length } = {}) {
  const codec = await pickCodec(); if (!codec) throw new Error('NO_ENCODER');
  const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, { codec, bitrate: BITRATE, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const frames = Math.round(seconds * FPS);
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { await output.cancel(); throw new Error('CANCELLED'); }
    film.draw(i / FPS);
    await source.add(i / FPS, 1 / FPS);
    if (i % 5 === 0) { onProgress(i / frames); await new Promise(r => setTimeout(r)); }
  }
  await output.finalize(); onProgress(1);
  return new Blob([target.buffer], { type: 'video/mp4' });
}
