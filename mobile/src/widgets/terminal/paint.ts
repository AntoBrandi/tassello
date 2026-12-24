// The terminal's screen drawn on a surface: its cells' colours, its text a run
// at a time, the cursor, what is selected and its two handles

import type { IBufferCell } from '@xterm/headless';

import type { Context2D } from '../../../../src/client/widgets/surface.ts';
import { paletteOf, type TerminalColors } from '../../../../src/client/widgets/terminal/colours.ts';
import { fontHeight, textWidth } from '../../context2d.ts';
import { drawCharacter, isDrawn } from './box_drawing.ts';
import type { PhoneEmulator, Position } from './emulator.ts';

// Between the text and the sides of the screen, in the phone's units
export const PADDING = 6;
// Of what is dragged to select more
export const HANDLE = 9;

// Of a character, in pixels: rows are of whole ones, for what is drawn in them
// to meet
export interface CellSize {
  width: number;
  height: number;
  // From its top to the line it is written on
  line: number;
}

const fontOf = (pixels: number, bold: boolean) => `${bold ? 'bold ' : ''}${pixels}px monospace`;

export function cellOf(pixels: number): CellSize {
  const font = fontOf(pixels, false);
  const { above, below } = fontHeight(font);
  const height = Math.ceil(above + below);
  return { width: textWidth('0'.repeat(20), font) / 20, height, line: Math.round((height - below + above) / 2) };
}

export interface Look {
  // Of the text, in pixels
  size: number;
  cell: CellSize;
  colors: TerminalColors;
  handles: string;
  // It is typed in
  focused: boolean;
}

const palettes = new Map<TerminalColors, string[]>();
function paletteFor(colors: TerminalColors): string[] {
  let palette = palettes.get(colors);
  if (!palette) {
    palette = paletteOf(colors);
    palettes.set(colors, palette);
  }
  return palette;
}

const rgb = (value: number) => `#${value.toString(16).padStart(6, '0')}`;

// Text in one colour, not drawn yet
interface Run {
  text: string;
  column: number;
  color: string;
  bold: boolean;
}

export function paintTerminal(context: Context2D, emulator: PhoneEmulator, look: Look, width: number, height: number, ratio: number): void {
  const { size, cell, colors, focused } = look;
  const palette = paletteFor(colors);
  const { terminal, cols, rows, selected } = emulator;
  const { active } = terminal.buffer;
  const padding = PADDING * ratio;
  const [plain, bold] = [fontOf(size, false), fontOf(size, true)];
  const xOf = (column: number) => padding + Math.round(column * cell.width);
  const yOf = (row: number) => padding + row * cell.height;
  const thin = Math.max(1, Math.round(size / 14));

  context.fillStyle = colors.background;
  context.fillRect(0, 0, width, height);
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';

  const fill = (color: string, from: number, to: number, row: number) => {
    context.fillStyle = color;
    context.fillRect(xOf(from), yOf(row), xOf(to) - xOf(from), cell.height);
  };
  const write = ({ text, column, color, bold: heavy }: Run, row: number) => {
    context.font = heavy ? bold : plain;
    context.fillStyle = color;
    context.fillText(text, padding + column * cell.width, yOf(row) + cell.line);
  };
  // Drawn here, or of another font: in its cells
  const single = (text: string, column: number, cells: number, color: string, heavy: boolean, row: number) => {
    const code = text.codePointAt(0)!;
    const [x, y] = [xOf(column), yOf(row)];
    context.fillStyle = color;
    if (isDrawn(code)) {
      context.strokeStyle = color;
      drawCharacter(context, code, x, y, xOf(column + cells) - x, cell.height);
      return;
    }
    const room = cells * cell.width;
    const natural = textWidth(text, heavy ? bold : plain);
    const fitted = natural > room * 1.05 ? size * (room / natural) : size;
    const font = fontOf(Math.round(fitted * 2) / 2, heavy);
    context.font = font;
    context.fillText(text, padding + column * cell.width + Math.max(0, room - Math.min(natural, room)) / 2, y + cell.line);
  };
  const colorOf = (of: IBufferCell, front: boolean): string | null => {
    if (front ? of.isFgDefault() : of.isBgDefault()) {
      return null;
    }
    const value = front ? of.getFgColor() : of.getBgColor();
    if (front ? of.isFgRGB() : of.isBgRGB()) {
      return rgb(value);
    }
    return palette[front && value < 8 && of.isBold() ? value + 8 : value];
  };

  const reused = active.getNullCell();
  for (let row = 0; row < rows; row++) {
    const line = active.getLine(active.viewportY + row);
    if (!line) {
      continue;
    }
    let run = null as Run | null;
    let back = null as { color: string; from: number; to: number } | null;
    // Over the colours behind them
    const texts: (() => void)[] = [];
    const flush = () => {
      const ended = run;
      if (ended && ended.text.trimEnd()) {
        texts.push(() => write(ended, row));
      }
      run = null;
    };
    for (let column = 0; column < cols; column++) {
      const at = line.getCell(column, reused);
      const cells = at?.getWidth() ?? 0;
      if (!at || cells === 0) {
        continue;
      }
      const chars = at.getChars();
      let front = colors.foreground;
      let behind: string | null = null;
      let heavy = false;
      if (!at.isAttributeDefault()) {
        const [own, under] = [colorOf(at, true), colorOf(at, false)];
        const inverse = at.isInverse() !== 0;
        front = (inverse ? (under ?? colors.background) : own) ?? colors.foreground;
        behind = inverse ? (own ?? colors.foreground) : under;
        heavy = at.isBold() !== 0;
        if (at.isDim()) {
          front = `${front.slice(0, 7)}99`;
        }
        if (at.isUnderline() || at.isStrikethrough()) {
          const y = yOf(row) + (at.isUnderline() ? Math.min(cell.line + 2 * thin, cell.height - thin) : Math.round(cell.height / 2));
          texts.push(() => {
            context.fillStyle = front;
            context.fillRect(xOf(column), y, xOf(column + cells) - xOf(column), thin);
          });
        }
        if (at.isInvisible()) {
          front = behind ?? colors.background;
        }
      }
      if (behind !== back?.color || column !== back?.to) {
        if (back) {
          fill(back.color, back.from, back.to, row);
        }
        back = behind ? { color: behind, from: column, to: column } : null;
      }
      if (back) {
        back.to = column + cells;
      }
      const current: Run | null = run;
      if (chars === '' || chars === ' ') {
        if (current) {
          current.text += ' ';
        }
      } else if (cells === 1 && chars.length === 1 && chars.charCodeAt(0) < 0x250) {
        if (current && current.color === front && current.bold === heavy) {
          current.text += chars;
        } else {
          flush();
          run = { text: chars, column, color: front, bold: heavy };
        }
      } else {
        flush();
        texts.push(() => single(chars, column, cells, front, heavy, row));
      }
    }
    if (back) {
      fill(back.color, back.from, back.to, row);
    }
    flush();
    if (selected) {
      const at = active.viewportY + row;
      const from = at === selected.from.line ? selected.from.column : 0;
      const to = at === selected.to.line ? selected.to.column : cols;
      if (at >= selected.from.line && at <= selected.to.line && to > from) {
        fill(colors.selectionBackground, from, to, row);
      }
    }
    texts.forEach((draw) => draw());
  }

  const cursorRow = active.baseY + active.cursorY - active.viewportY;
  if (!emulator.cursorHidden && cursorRow < rows) {
    const column = Math.min(active.cursorX, cols - 1);
    const under = active.getLine(active.baseY + active.cursorY)?.getCell(column, reused);
    const cells = Math.max(1, under?.getWidth() ?? 1);
    if (focused) {
      const [chars, heavy] = [under?.getChars() ?? '', (under?.isBold() ?? 0) !== 0];
      fill(colors.cursor, column, column + cells, cursorRow);
      if (chars.trim()) {
        single(chars, column, cells, colors.cursorAccent, heavy, cursorRow);
      }
    } else {
      context.strokeStyle = colors.cursor;
      context.lineWidth = thin;
      context.beginPath();
      context.rect(xOf(column) + thin / 2, yOf(cursorRow) + thin / 2, xOf(column + cells) - xOf(column) - thin, cell.height - thin);
      context.stroke();
    }
  }

  if (selected) {
    context.fillStyle = look.handles;
    for (const { x, y } of handlesOf(selected, active.viewportY, rows, cell, ratio)) {
      context.beginPath();
      context.arc(x, y, HANDLE * ratio, 0, 2 * Math.PI);
      context.fill();
    }
  }
}

// Under each end of what is selected, if it is on the screen: in pixels
export function handlesOf(
  { from, to }: { from: Position; to: Position },
  top: number,
  rows: number,
  cell: CellSize,
  ratio: number,
): { end: 'from' | 'to'; x: number; y: number }[] {
  return ([['from', from] as const, ['to', to] as const])
    .filter(([, { line }]) => line >= top && line < top + rows)
    .map(([end, { line, column }]) => ({
      end,
      x: PADDING * ratio + column * cell.width,
      y: PADDING * ratio + (line - top + 1) * cell.height + HANDLE * ratio,
    }));
}
