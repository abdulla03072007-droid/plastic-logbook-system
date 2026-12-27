/**
 * audio-processor.js
 * AudioWorklet processor running in a dedicated audio thread.
 * Captures raw PCM16 from the microphone and sends to the main thread.
 * Place this file in /public/ so it can be loaded via AudioWorklet.addModule().
 */

class MicrophoneCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._chunkSamples = 2400; // 150ms at 16kHz → send every 150ms
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;

    // Accumulate float32 samples
    for (let i = 0; i < channel.length; i++) {
      this._buffer.push(channel[i]);
    }

    // When we have enough samples, convert to PCM16 and post to main thread
    while (this._buffer.length >= this._chunkSamples) {
      const chunk = this._buffer.splice(0, this._chunkSamples);
      const pcm16 = this._floatToPCM16(chunk);
      this.port.postMessage(pcm16, [pcm16.buffer]);
    }
    return true;
  }

  /** Convert Float32Array [-1, 1] to Int16Array (PCM16) */
  _floatToPCM16(floatSamples) {
    const pcm = new Int16Array(floatSamples.length);
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return pcm;
  }
}

registerProcessor("microphone-capture", MicrophoneCaptureProcessor);
