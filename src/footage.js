// A person's own video or photo, as the background of a race or workout film. It is read on their device and never leaves it.
// The preview plays a video in a hidden <video>, and the film's clock follows that. Saving reads the exact frames instead.
import { Input, BlobSource, ALL_FORMATS, CanvasSink, EncodedPacketSink, EncodedAudioPacketSource, AudioSampleSink, AudioSampleSource, canEncodeAudio } from '../vendor/mediabunny.min.js';

const W = 1080, H = 1920;
export const SHORTEST = 6; // seconds: less than this leaves no time for the numbers

/** Opens a photo. Throws PHOTO_UNREADABLE. Only the picture is kept, cropped to fill the film, so nothing else in the file (like its location) is. */
export async function openPhoto(file) {
  const url = URL.createObjectURL(file), img = new Image(); img.src = url;
  try {
    await img.decode(); const w = img.naturalWidth, h = img.naturalHeight, k = Math.max(W / w, H / h) * 1.1, c = document.createElement('canvas'), x = c.getContext('2d', { alpha: false }); // a little larger than the film, to stay sharp as it moves in
    c.width = Math.round(W * 1.1); c.height = Math.round(H * 1.1); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(img, (c.width - w * k) / 2, (c.height - h * k) / 2, w * k, h * k);
    return { name: file.name, paint(ctx, zoom = 1) { ctx.drawImage(c, W * (1 - zoom) / 2, H * (1 - zoom) / 2, W * zoom, H * zoom); } };
  } catch { throw new Error('PHOTO_UNREADABLE'); } finally { URL.revokeObjectURL(url); }
}

/** How long the film can be: as chosen, or as much of the clip as is left after its starting point. Cuts fall on half-seconds. */
export const clipLength = (chosen, duration, start = 0) => Math.min(chosen, Math.floor((duration - start) * 2 + 1e-6) / 2);

/** Opens a clip. Throws CLIP_UNREADABLE or CLIP_SHORT. */
export async function openFootage(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS }), url = URL.createObjectURL(file), video = document.createElement('video');
  const close = () => { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url); input.dispose(); };
  try {
    const track = await input.getPrimaryVideoTrack(); if (!track || !await track.canDecode()) throw new Error('CLIP_UNREADABLE');
    const duration = await track.computeDuration(); if (duration < SHORTEST) throw new Error('CLIP_SHORT');
    const audio = await input.getPrimaryAudioTrack().catch(() => null), codec = audio && await audio.getCodec();
    // Most clips hold AAC sound, which goes into the MP4 as it is. Anything else has to be converted, if the browser can.
    const silent = !audio ? 'This video has no sound.' : codec === 'aac' || await audio.canDecode() && await canEncodeAudio('aac') ? '' : 'This browser can\'t save this video\'s sound. An up-to-date Chrome or Safari might.';
    Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: url, className: 'sr' }); video.setAttribute('aria-hidden', 'true'); video.tabIndex = -1; document.body.append(video);
    await new Promise((ok, no) => { const t = setTimeout(no, 20000); video.onloadeddata = () => { clearTimeout(t); ok(); }; video.onerror = () => { clearTimeout(t); no(); }; video.load(); });
    await video.play().then(() => video.pause(), () => {}); // iPhones show nothing until a video has played once
    return footage({ file, track, audio, codec, duration, silent, video, close });
  } catch (e) { close(); throw /^CLIP_/.test(e?.message) ? e : new Error('CLIP_UNREADABLE'); }
}

function footage({ file, track, audio, codec, duration, silent, video, close }) {
  const spare = document.createElement('canvas'), keep = spare.getContext('2d', { alpha: false }); spare.width = W / 2; spare.height = H / 2;
  let want = null;
  const cover = (ctx, from, w, h, zoom = 1) => {
    const fw = from.videoWidth || from.width, fh = from.videoHeight || from.height, k = Math.max(w / fw, h / fh) * zoom; ctx.drawImage(from, (w - fw * k) / 2, (h - fh * k) / 2, fw * k, fh * k);
  };
  const clip = {
    name: file.name, duration, silent, start: 0, still: null, onframe: null,
    /** Where the film is, going by the clip. */
    get time() { return Math.max(0, (want ?? video.currentTime) - clip.start); },
    /** Fills the picture with the current frame. Between frames, the last one stays up. */
    paint(ctx, zoom) {
      if (clip.still) return cover(ctx, clip.still, W, H, zoom);
      if (video.readyState >= 2) { cover(ctx, video, W, H, zoom); cover(keep, video, spare.width, spare.height); } else cover(ctx, spare, W, H, zoom);
    },
    seek(t) { const to = Math.min(duration - .01, clip.start + t); if (Math.abs(video.currentTime - to) < .005 && want == null) return; want = to; if (!video.seeking) video.currentTime = to; },
    /** Browsers may refuse to start sound by themselves. The picture then plays without it until the next press of Play. */
    play(t, sound) { clip.seek(t); video.muted = !sound || !!silent; video.play().catch(e => { if (e.name === 'NotAllowedError') { video.muted = true; video.play().catch(() => {}); } }); },
    pause() { video.pause(); },
    sound(on) { video.muted = !on || !!silent; },
    /** The exact frame for each time in the film, in order. */
    async *frames(times) {
      const sink = new CanvasSink(track, { width: W, height: H, fit: 'cover', poolSize: 2 });
      for await (const f of sink.canvasesAtTimestamps(times.map(t => clip.start + t + .004))) yield f?.canvas ?? null; // the nudge stops rounding from picking the frame before
    },
    /** Adds the clip's sound to a film being saved. Call before output.start(), then run what it returns. Nothing else from the clip is copied, so its location isn't either. */
    addSound(output, seconds) {
      const from = clip.start, to = from + seconds, copy = codec === 'aac', source = copy ? new EncodedAudioPacketSource('aac') : new AudioSampleSource({ codec: 'aac', bitrate: 192_000 });
      output.addAudioTrack(source);
      return async stopped => {
        if (copy) {
          const sink = new EncodedPacketSink(audio), meta = { decoderConfig: await audio.getDecoderConfig() };
          for (let p = await sink.getPacket(from) ?? await sink.getFirstPacket(); p && p.timestamp < to && !stopped(); p = await sink.getNextPacket(p)) if (p.timestamp >= from) await source.add(p.clone({ timestamp: p.timestamp - from }), meta);
        } else for await (const s of new AudioSampleSink(audio).samples(from, to)) { if (stopped()) { s.close(); break; } if (s.timestamp >= from) { s.setTimestamp(s.timestamp - from); await source.add(s); } s.close(); }
        source.close();
      };
    },
    dispose: close,
  };
  video.addEventListener('seeked', () => { if (want != null && Math.abs(video.currentTime - want) > .02) { video.currentTime = want; return; } want = null; clip.onframe?.(); });
  return clip;
}
