/**
 * PTY lifecycle management.
 * Gracefully handles missing node-pty (optional dependency).
 */

let nodePty: any = null;
try {
  // Dynamic require — node-pty is optional
  const mod = 'node-pty';
  nodePty = await import(mod).catch(() => null);
} catch {
  // node-pty not available
}

export function isPtyAvailable(): boolean {
  return nodePty !== null;
}

export interface PtyInstance {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(callback: (data: string) => void): void;
  onExit(callback: (exitCode: number) => void): void;
}

export function spawnPty(
  command: string,
  cols: number,
  rows: number,
): PtyInstance | null {
  if (!nodePty) return null;

  const shell = command || process.env.SHELL || 'bash';

  // Split simple commands (e.g., "python3 script.py")
  const parts = shell.split(/\s+/);
  const cmd = parts[0];
  const cmdArgs = parts.slice(1);

  try {
    const pty = nodePty.spawn(cmd, cmdArgs, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.cwd(),
      env: process.env as Record<string, string>,
    });

    return {
      write(data: string) { pty.write(data); },
      resize(c: number, r: number) { pty.resize(c, r); },
      kill() {
        try {
          pty.kill('SIGHUP');
          setTimeout(() => {
            try { pty.kill('SIGKILL'); } catch {}
          }, 2000);
        } catch {}
      },
      onData(callback: (data: string) => void) { pty.onData(callback); },
      onExit(callback: (exitCode: number) => void) {
        pty.onExit(({ exitCode }: { exitCode: number }) => callback(exitCode));
      },
    };
  } catch {
    return null;
  }
}
