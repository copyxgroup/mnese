import type { AudioRecorderService } from './interfaces';

export class BrowserAudioRecorder implements AudioRecorderService {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private parts: BlobPart[] = [];
  async start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este navegador não permite gravação de áudio. Use um navegador atualizado e conceda acesso ao microfone.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.parts = [];
    const type = ['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
    this.recorder = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
    this.recorder.ondataavailable = event => { if (event.data.size) this.parts.push(event.data); };
    this.recorder.start(15000);
  }
  pause() { if (this.recorder?.state === 'recording') this.recorder.pause(); }
  resume() { if (this.recorder?.state === 'paused') this.recorder.resume(); }
  async stop() {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') return null;
    const blob = await new Promise<Blob>(resolve => {
      recorder.addEventListener('stop', () => resolve(new Blob(this.parts, { type: recorder.mimeType || 'audio/webm' })), { once: true });
      recorder.stop();
    });
    this.release();
    return blob;
  }
  cancel() { if (this.recorder?.state !== 'inactive') this.recorder?.stop(); this.parts = []; this.release(); }
  private release() { this.stream?.getTracks().forEach(track => track.stop()); this.stream = null; this.recorder = null; }
}
