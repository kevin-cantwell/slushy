/**
 * Re-export slide commands from element.ts for organizational clarity.
 * Slide commands (AddSlide, DeleteSlide) are in element.ts since they share state patterns.
 */

export { AddSlideCommand, DeleteSlideCommand } from './element.js';
