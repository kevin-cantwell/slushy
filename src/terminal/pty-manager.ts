/**
 * PTY lifecycle management.
 * Uses node-pty when available, falls back to child_process.spawn.
 */

import { spawn as cpSpawn, type ChildProcess } from 'node:child_process';

let nodePty: any = null;
let ptyLoaded = false;

async function loadPty(): Promise<void> {
  if (ptyLoaded) return;
  ptyLoaded = true;
  try {
    nodePty = await import('node-pty');
  } catch {
    nodePty = null;
  }
}

// Kick off loading immediately
loadPty();

export function isPtyAvailable(): boolean {
  return nodePty !== null;
}

export interface PtyInstance {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(callback: (data: string) => void): void;
  onExit(callback: (exitCode: number) => void): void;
  isPty: boolean; // true = real PTY, false = child_process fallback
}

export async function ensurePtyLoaded(): Promise<void> {
  await loadPty();
}

export function spawnPty(
  command: string,
  cols: number,
  rows: number,
): PtyInstance | null {
  // Try node-pty first
  if (nodePty) {
    const instance = spawnNodePty(command, cols, rows);
    if (instance) return instance;
  }

  // Fallback to child_process
  return spawnChildProcess(command);
}

const LOGIN_SHELLS = new Set(['bash', 'zsh', 'sh', 'fish', 'ksh', 'tcsh', 'csh']);

function isShellCommand(command: string): boolean {
  const parts = command.trim().split(/\s+/);
  const base = parts[0].split('/').pop() || '';
  return parts.length === 1 && LOGIN_SHELLS.has(base);
}

/**
 * Resolve the command into a shell + args pair.
 * - Bare shell names (bash, zsh, etc.) → user's $SHELL -l (interactive login)
 * - Other commands → user's $SHELL -l -c "command" (inherits full env)
 */
function resolveCommand(command: string): { cmd: string; args: string[] } {
  const userShell = process.env.SHELL || '/bin/bash';

  if (!command || isShellCommand(command)) {
    // Interactive shell — use the user's shell as a login shell
    return { cmd: userShell, args: ['-l'] };
  }

  // Non-shell command — run it, then drop into an interactive shell
  return { cmd: userShell, args: ['-l', '-c', `${command}; exec ${userShell} -l`] };
}

function spawnNodePty(
  command: string,
  cols: number,
  rows: number,
): PtyInstance | null {
  const { cmd, args: cmdArgs } = resolveCommand(command);

  try {
    const spawnFn = nodePty.spawn || nodePty.default?.spawn;
    if (!spawnFn) return null;

    const pty = spawnFn(cmd, cmdArgs, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: process.cwd(),
      env: process.env as Record<string, string>,
    });

    return {
      isPty: true,
      write(data: string) { pty.write(data); },
      resize(c: number, r: number) {
        try { pty.resize(c, r); } catch {}
      },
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

function spawnChildProcess(command: string): PtyInstance | null {
  const { cmd, args: cmdArgs } = resolveCommand(command);

  try {
    const child: ChildProcess = cpSpawn(cmd, cmdArgs, {
      cwd: process.cwd(),
      env: process.env as Record<string, string>,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const dataCallbacks: ((data: string) => void)[] = [];
    const exitCallbacks: ((exitCode: number) => void)[] = [];

    child.stdout?.setEncoding('utf-8');
    child.stderr?.setEncoding('utf-8');
    child.stdout?.on('data', (data: string) => {
      for (const cb of dataCallbacks) cb(data);
    });
    child.stderr?.on('data', (data: string) => {
      for (const cb of dataCallbacks) cb(data);
    });
    child.on('exit', (code) => {
      for (const cb of exitCallbacks) cb(code ?? 1);
    });

    return {
      isPty: false,
      write(data: string) {
        try { child.stdin?.write(data); } catch {}
      },
      resize() { /* child_process doesn't support resize */ },
      kill() {
        try { child.kill('SIGTERM'); } catch {}
      },
      onData(callback: (data: string) => void) { dataCallbacks.push(callback); },
      onExit(callback: (exitCode: number) => void) { exitCallbacks.push(callback); },
    };
  } catch {
    return null;
  }
}
