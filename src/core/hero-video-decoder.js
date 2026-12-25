/*
  Аппаратный WebCodecs-плеер фонового MP4 на <canvas> (VideoDecoder + Apple VideoToolbox).
  Обходит блокировку FigFilePlayer в iOS standalone PWA (SafariViewService),
  проигрывая оригинальный hero-flower.mp4 (24 fps, 813 КБ) без потери качества.
*/
import { parseMp4VideoTrack } from './mp4-demux.js';

const MAX_BUFFERED_FRAMES = 8;

export class HeroVideoCanvasPlayer {
  constructor(canvas, url, { onFallback } = {}) {
    this._canvas = canvas;
    this._url = url;
    this._onFallback = typeof onFallback === 'function' ? onFallback : () => {};
    this._ctx = canvas ? canvas.getContext('2d', { alpha: false, desynchronized: true }) : null;
    this._destroyed = false;
    this._decoder = null;
    this._bytes = null;
    this._track = null;
    this._readyQueue = [];
    this._sampleIdx = 0;
    this._loopOffsetUs = 0;
    this._clockStartPerfMs = null;
    this._clockBasePtsUs = 0;
    this._rafId = 0;
    this._paused = false;

    this._onVisibilityChange = () => {
      if (this._destroyed) return;
      if (document.hidden) {
        this._paused = true;
        if (this._rafId) {
          cancelAnimationFrame(this._rafId);
          this._rafId = 0;
        }
      } else {
        this._paused = false;
        this._clockStartPerfMs = null;
        this._scheduleTick();
      }
    };
  }

  static isSupported() {
    return typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
  }

  async start() {
    if (this._destroyed) return;
    if (!this._canvas || !this._ctx || !HeroVideoCanvasPlayer.isSupported()) {
      this._triggerFallback();
      return;
    }

    try {
      const res = await fetch(this._url, { credentials: 'same-origin' });
      if (!res.ok || this._destroyed) {
        this._triggerFallback();
        return;
      }
      const buffer = await res.arrayBuffer();
      if (this._destroyed) return;

      const bytes = new Uint8Array(buffer);
      const track = parseMp4VideoTrack(bytes);
      if (!track.samples.length) {
        this._triggerFallback();
        return;
      }

      const config = {
        codec: track.codec,
        codedWidth: track.width,
        codedHeight: track.height,
        description: track.description,
        hardwareAcceleration: 'prefer-hardware',
        optimizeForLatency: false,
      };
      const support = await VideoDecoder.isConfigSupported(config);
      if (!support?.supported || this._destroyed) {
        this._triggerFallback();
        return;
      }

      this._bytes = bytes;
      this._track = track;
      this._canvas.width = track.width;
      this._canvas.height = track.height;

      this._decoder = new VideoDecoder({
        output: (frame) => this._onFrameDecoded(frame),
        error: () => this._triggerFallback(),
      });
      this._decoder.configure(config);

      document.addEventListener('visibilitychange', this._onVisibilityChange);
      this._feedDecoder();
      this._scheduleTick();
    } catch {
      this._triggerFallback();
    }
  }

  _onFrameDecoded(frame) {
    if (this._destroyed) {
      frame.close();
      return;
    }
    this._readyQueue.push(frame);
    if (this._readyQueue.length > 1) {
      this._readyQueue.sort((a, b) => a.timestamp - b.timestamp);
    }
    while (this._readyQueue.length > MAX_BUFFERED_FRAMES + 4) {
      const stale = this._readyQueue.shift();
      stale?.close();
    }
  }

  _feedDecoder() {
    if (this._destroyed || !this._decoder || this._decoder.state !== 'configured' || !this._track) return;
    const { samples, durationUs } = this._track;
    while (
      this._decoder.decodeQueueSize + this._readyQueue.length < MAX_BUFFERED_FRAMES &&
      this._decoder.state === 'configured'
    ) {
      if (this._sampleIdx >= samples.length) {
        this._sampleIdx = 0;
        this._loopOffsetUs += durationUs;
      }
      const sample = samples[this._sampleIdx];
      const chunk = new EncodedVideoChunk({
        type: sample.isKey ? 'key' : 'delta',
        timestamp: this._loopOffsetUs + sample.ptsUs,
        duration: sample.durationUs,
        data: this._bytes.subarray(sample.offset, sample.offset + sample.size),
      });
      try {
        this._decoder.decode(chunk);
      } catch {
        this._triggerFallback();
        return;
      }
      this._sampleIdx += 1;
    }
  }

  _scheduleTick() {
    if (this._destroyed || this._paused || this._rafId) return;
    this._rafId = requestAnimationFrame((now) => {
      this._rafId = 0;
      this._tick(now);
    });
  }

  _tick(nowMs) {
    if (this._destroyed || this._paused) return;
    this._feedDecoder();

    if (this._readyQueue.length > 0) {
      if (this._clockStartPerfMs === null) {
        this._clockStartPerfMs = nowMs;
        this._clockBasePtsUs = this._readyQueue[0].timestamp;
      }
      const targetPtsUs = this._clockBasePtsUs + (nowMs - this._clockStartPerfMs) * 1000;

      // Если таймер сильно убежал (например, после сворачивания), мягко пересинхронизируем часы
      const headPtsUs = this._readyQueue[0].timestamp;
      if (targetPtsUs - headPtsUs > 500_000) {
        this._clockStartPerfMs = nowMs;
        this._clockBasePtsUs = headPtsUs;
      }

      let frameToDraw = null;
      while (this._readyQueue.length > 0 && this._readyQueue[0].timestamp <= targetPtsUs + 8_000) {
        if (frameToDraw) frameToDraw.close();
        frameToDraw = this._readyQueue.shift();
      }
      if (frameToDraw) {
        try {
          this._ctx.drawImage(frameToDraw, 0, 0, this._canvas.width, this._canvas.height);
        } finally {
          frameToDraw.close();
        }
      }
      this._feedDecoder();
    }

    this._scheduleTick();
  }

  _triggerFallback() {
    if (this._destroyed) return;
    const cb = this._onFallback;
    this.destroy();
    cb();
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    for (const frame of this._readyQueue) {
      try {
        frame.close();
      } catch {
        // ignore
      }
    }
    this._readyQueue = [];
    if (this._decoder) {
      try {
        if (this._decoder.state !== 'closed') {
          this._decoder.close();
        }
      } catch {
        // ignore
      }
      this._decoder = null;
    }
    this._bytes = null;
    this._track = null;
  }
}
