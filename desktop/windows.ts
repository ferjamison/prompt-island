import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { app } from 'electron';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export class WindowsInput {
  private child: ChildProcessWithoutNullStreams | null = null;
  private serial = 0;
  private readonly pending = new Map<number, (value: unknown) => void>();

  private allowForeground?: (processId: number) => number;
  private positionWindow?: (handle: bigint, after: bigint, x: number, y: number, width: number, height: number, flags: number) => boolean;

  async initialize() {
    const { load } = await import('koffi');
    this.allowForeground = load('user32.dll').func('int32_t __stdcall AllowSetForegroundWindow(uint32_t processId)');
    this.positionWindow = load('user32.dll').func('bool __stdcall SetWindowPos(uintptr_t hwnd, intptr_t after, int32_t x, int32_t y, int32_t width, int32_t height, uint32_t flags)');
  }

  keepOnTop(handle: Buffer) {
    const value = handle.length >= 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
    // HWND_TOPMOST; retain size, location and the user's current foreground app.
    return this.positionWindow?.(value, -1n, 0, 0, 0, 0, 0x13) ?? false;
  }

  allowTargetActivation() {
    return this.child?.pid ? Boolean(this.allowForeground?.(this.child.pid)) : false;
  }

  async request(action: 'selection' | 'capture' | 'insert' | 'clear', body?: string): Promise<unknown> {
    const child = this.child ?? this.start();
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        child.kill();
        reject(new Error('Windows input check timed out.'));
      }, 3500);
      this.pending.set(id, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      child.stdin.write(`${JSON.stringify({ id, action, body })}\n`, (error) => {
        if (error && this.pending.delete(id)) {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  private start() {
    const directory = app.isPackaged ? join(process.resourcesPath, 'windows') : join(__dirname, '../windows');
    const child = spawn(join(directory, 'PromptIsland.Windows.exe'), [], { windowsHide: true });
    this.child = child;
    child.stderr.resume();
    createInterface({ input: child.stdout }).on('line', (line: string) => {
      try {
        const { id, value } = JSON.parse(line);
        const receive = this.pending.get(id);
        this.pending.delete(id);
        receive?.(value);
      } catch {
        child.kill();
      }
    });
    const close = () => {
      if (this.child !== child) return;
      this.child = null;
      for (const finish of this.pending.values()) finish(undefined);
      this.pending.clear();
    };
    child.on('error', close);
    child.on('close', close);
    child.stdin.on('error', close);
    return child;
  }

  dispose() { this.child?.kill(); }
}
