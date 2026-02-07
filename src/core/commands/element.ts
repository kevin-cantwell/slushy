/**
 * Element manipulation commands: move, resize, delete, add, reorder.
 */

import type { Command, EditorState, Element, Slide } from '../../types.js';
import { updateSlide } from '../state.js';

// ─── Move Element ───

export class MoveElementCommand implements Command {
  type = 'move_element';

  constructor(
    private elementId: string,
    private slideIndex: number,
    private fromX: number,
    private fromY: number,
    private toX: number,
    private toY: number,
  ) {}

  apply(state: EditorState): EditorState {
    return this.moveTo(state, this.toX, this.toY);
  }

  reverse(state: EditorState): EditorState {
    return this.moveTo(state, this.fromX, this.fromY);
  }

  /**
   * For coalescing: update the "to" position.
   */
  updateTo(toX: number, toY: number): MoveElementCommand {
    return new MoveElementCommand(
      this.elementId,
      this.slideIndex,
      this.fromX,
      this.fromY,
      toX,
      toY,
    );
  }

  private moveTo(state: EditorState, x: number, y: number): EditorState {
    return updateSlide(state, this.slideIndex, slide => ({
      ...slide,
      elements: slide.elements.map(el =>
        el.id === this.elementId
          ? { ...el, x, y } as Element
          : el,
      ),
    }));
  }
}

// ─── Resize Element ───

export class ResizeElementCommand implements Command {
  type = 'resize_element';

  constructor(
    private elementId: string,
    private slideIndex: number,
    private fromX: number,
    private fromY: number,
    private fromW: number,
    private fromH: number,
    private toX: number,
    private toY: number,
    private toW: number,
    private toH: number,
  ) {}

  apply(state: EditorState): EditorState {
    return this.setGeometry(state, this.toX, this.toY, this.toW, this.toH);
  }

  reverse(state: EditorState): EditorState {
    return this.setGeometry(state, this.fromX, this.fromY, this.fromW, this.fromH);
  }

  private setGeometry(state: EditorState, x: number, y: number, w: number, h: number): EditorState {
    return updateSlide(state, this.slideIndex, slide => ({
      ...slide,
      elements: slide.elements.map(el =>
        el.id === this.elementId
          ? { ...el, x, y, width: w, height: h } as Element
          : el,
      ),
    }));
  }
}

// ─── Delete Element ───

export class DeleteElementCommand implements Command {
  type = 'delete_element';

  constructor(
    private elementId: string,
    private slideIndex: number,
    private element: Element,
    private index: number,
  ) {}

  apply(state: EditorState): EditorState {
    return updateSlide(state, this.slideIndex, slide => ({
      ...slide,
      elements: slide.elements.filter(el => el.id !== this.elementId),
    }));
  }

  reverse(state: EditorState): EditorState {
    return updateSlide(state, this.slideIndex, slide => {
      const elements = [...slide.elements];
      elements.splice(this.index, 0, this.element);
      return { ...slide, elements };
    });
  }
}

// ─── Add Element ───

export class AddElementCommand implements Command {
  type = 'add_element';

  constructor(
    private element: Element,
    private slideIndex: number,
  ) {}

  apply(state: EditorState): EditorState {
    return updateSlide(state, this.slideIndex, slide => ({
      ...slide,
      elements: [...slide.elements, this.element],
    }));
  }

  reverse(state: EditorState): EditorState {
    return updateSlide(state, this.slideIndex, slide => ({
      ...slide,
      elements: slide.elements.filter(el => el.id !== this.element.id),
    }));
  }
}

// ─── Reorder Element (z-order) ───

export class ReorderElementCommand implements Command {
  type = 'reorder_element';

  constructor(
    private elementId: string,
    private slideIndex: number,
    private fromIndex: number,
    private toIndex: number,
  ) {}

  apply(state: EditorState): EditorState {
    return this.reorder(state, this.fromIndex, this.toIndex);
  }

  reverse(state: EditorState): EditorState {
    return this.reorder(state, this.toIndex, this.fromIndex);
  }

  private reorder(state: EditorState, from: number, to: number): EditorState {
    return updateSlide(state, this.slideIndex, slide => {
      const elements = [...slide.elements];
      const [removed] = elements.splice(from, 1);
      elements.splice(to, 0, removed);
      return { ...slide, elements };
    });
  }
}

// ─── Add Slide ───

export class AddSlideCommand implements Command {
  type = 'add_slide';

  constructor(
    private afterIndex: number,
    private slide: Slide,
  ) {}

  apply(state: EditorState): EditorState {
    const slides = [...state.file.slides];
    slides.splice(this.afterIndex + 1, 0, this.slide);
    return {
      ...state,
      file: { ...state.file, slides },
      currentSlideIndex: this.afterIndex + 1,
      selection: null,
      dirty: true,
    };
  }

  reverse(state: EditorState): EditorState {
    const slides = [...state.file.slides];
    slides.splice(this.afterIndex + 1, 1);
    return {
      ...state,
      file: { ...state.file, slides },
      currentSlideIndex: Math.min(this.afterIndex, slides.length - 1),
      selection: null,
      dirty: true,
    };
  }
}

// ─── Delete Slide ───

export class DeleteSlideCommand implements Command {
  type = 'delete_slide';

  constructor(
    private slideIndex: number,
    private slide: Slide,
  ) {}

  apply(state: EditorState): EditorState {
    if (state.file.slides.length <= 1) return state; // Don't delete last slide
    const slides = [...state.file.slides];
    slides.splice(this.slideIndex, 1);
    return {
      ...state,
      file: { ...state.file, slides },
      currentSlideIndex: Math.min(this.slideIndex, slides.length - 1),
      selection: null,
      dirty: true,
    };
  }

  reverse(state: EditorState): EditorState {
    const slides = [...state.file.slides];
    slides.splice(this.slideIndex, 0, this.slide);
    return {
      ...state,
      file: { ...state.file, slides },
      currentSlideIndex: this.slideIndex,
      selection: null,
      dirty: true,
    };
  }
}
