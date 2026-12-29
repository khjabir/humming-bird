/* Hands the microphone to the page in small blocks, each stamped with the audio clock. */
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inputs) { const x = inputs[0][0]; if (x) for (let i = 0; i < x.length; i++) { this.b[this.n++] = x[i]; if (this.n === 1024) { this.port.postMessage({ x: this.b, end: currentFrame + i + 1 }, [this.b.buffer]); this.b = new Float32Array(1024); this.n = 0; } } return true; }
}
registerProcessor('tap', Tap);
