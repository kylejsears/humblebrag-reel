// Saves the film as an MP4, frame by frame, on the person's own device.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } from '../vendor/mediabunny.min.js';
import { FILM } from './timeline.js';

const BITRATE = 16_000_000;

export async function pickCodec() {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of ['avc', 'hevc']) if (await canEncodeVideo(codec, { width: 1080, height: 1920, bitrate: BITRATE })) return codec;
  return null;
}

export async function saveVideo(canvas, film, { onProgress = () => {}, signal, seconds = FILM.length } = {}) {
  const codec = await pickCodec(); if (!codec) throw new Error('NO_ENCODER');
  const target = new BufferTarget(), output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(canvas, { codec, bitrate: BITRATE, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: FILM.fps });
  await output.start();
  const frames = Math.round(seconds * FILM.fps);
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { await output.cancel(); throw new Error('CANCELLED'); }
    film.draw(i / FILM.fps);
    await source.add(i / FILM.fps, 1 / FILM.fps);
    if (i % 5 === 0) { onProgress(i / frames); await new Promise(r => setTimeout(r)); }
  }
  await output.finalize(); onProgress(1);
  return new Blob([target.buffer], { type: 'video/mp4' });
}
