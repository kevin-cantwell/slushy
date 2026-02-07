/**
 * Undo/redo command stack with coalescing.
 */

import type { Command, EditorState } from '../types.js';

export class CommandStack {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private coalescingTimer: ReturnType<typeof setTimeout> | null = null;
  private coalescingCommand: Command | null = null;
  private coalescingType: string | null = null;

  /**
   * Execute a command and push it onto the undo stack.
   * Returns the new state.
   */
  execute(command: Command, state: EditorState): EditorState {
    const newState = command.apply(state);
    this.undoStack.push(command);
    this.redoStack = []; // Clear redo on new action
    return newState;
  }

  /**
   * Execute with coalescing — group rapid commands of the same type.
   */
  executeCoalesced(command: Command, state: EditorState, coalesceMs: number = 500): EditorState {
    // If same type as last coalescing command, merge
    if (this.coalescingType === command.type && this.undoStack.length > 0) {
      // Replace the last command
      this.undoStack[this.undoStack.length - 1] = command;
    } else {
      this.undoStack.push(command);
      this.redoStack = [];
    }

    this.coalescingType = command.type;

    // Reset coalescing timer
    if (this.coalescingTimer) clearTimeout(this.coalescingTimer);
    this.coalescingTimer = setTimeout(() => {
      this.coalescingType = null;
      this.coalescingTimer = null;
    }, coalesceMs);

    return command.apply(state);
  }

  undo(state: EditorState): EditorState {
    const command = this.undoStack.pop();
    if (!command) return state;

    // Stop coalescing
    this.coalescingType = null;
    if (this.coalescingTimer) {
      clearTimeout(this.coalescingTimer);
      this.coalescingTimer = null;
    }

    const newState = command.reverse(state);
    this.redoStack.push(command);
    return newState;
  }

  redo(state: EditorState): EditorState {
    const command = this.redoStack.pop();
    if (!command) return state;

    const newState = command.apply(state);
    this.undoStack.push(command);
    return newState;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.coalescingType = null;
    if (this.coalescingTimer) {
      clearTimeout(this.coalescingTimer);
      this.coalescingTimer = null;
    }
  }
}
