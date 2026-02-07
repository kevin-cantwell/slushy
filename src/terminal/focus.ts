/**
 * Terminal box focus model for present mode.
 */

export interface TerminalFocusState {
  focusedElementId: string | null;
}

export function createFocusState(): TerminalFocusState {
  return { focusedElementId: null };
}

export function focusTerminal(state: TerminalFocusState, elementId: string): TerminalFocusState {
  return { focusedElementId: elementId };
}

export function unfocusTerminal(state: TerminalFocusState): TerminalFocusState {
  return { focusedElementId: null };
}

export function isFocused(state: TerminalFocusState, elementId: string): boolean {
  return state.focusedElementId === elementId;
}
