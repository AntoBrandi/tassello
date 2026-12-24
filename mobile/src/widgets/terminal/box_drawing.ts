// Lines, blocks and dots that programs draw with (tmux's borders, htop's bars,
// btop's graphs): the phones' fonts have none, and they must meet from one cell
// to the next

import type { Context2D } from '../../../../src/client/widgets/surface.ts';

// U+2500 to U+257F, from their names: of each, its arms up, right, down and
// left, 2 bits each: 0 none, 1 light, 2 heavy, 3 double
const ARMS =
  '112244881122448811224488142418280506090a506090a04142818254649458' +
  '98a468a84546854989864a8a15162526191a292a515261629192a1a255566566' +
  '95599996a55a69a66a9aa9aa1122448833cc341c3c070d0f70d0f043c1c374dc' +
  'fc47cdcf371d3f73d1f377ddff14054150000000014010040280200821481284';

const DOUBLE = 3;

// Broken lines: in so many parts
function dashes(code: number): number {
  const at = code - 0x2500;
  return at >= 0x04 && at <= 0x07 ? 3 : at >= 0x08 && at <= 0x0b ? 4 : at >= 0x4c && at <= 0x4f ? 2 : 1;
}

// The quarters filled by U+2596 to U+259F: upper left 1, upper right 2, lower
// left 4, lower right 8
const QUARTERS = [4, 8, 1, 13, 9, 7, 11, 2, 6, 14];

export function isDrawn(code: number): boolean {
  return (code >= 0x2500 && code <= 0x259f) || (code >= 0x2800 && code <= 0x28ff) || (code >= 0xe0b0 && code <= 0xe0b3);
}

// In a cell of whole pixels, in the context's fillStyle and strokeStyle
export function drawCharacter(context: Context2D, code: number, x: number, y: number, width: number, height: number): void {
  if (code >= 0xe0b0) {
    drawArrow(context, code, x, y, width, height);
  } else if (code >= 0x2800) {
    drawDots(context, code - 0x2800, x, y, width, height);
  } else if (code >= 0x2580) {
    drawBlock(context, code, x, y, width, height);
  } else if (code >= 0x256d && code <= 0x2573) {
    drawCurve(context, code, x, y, width, height);
  } else {
    drawLines(context, code, x, y, width, height);
  }
}

const lightOf = (width: number) => Math.max(1, Math.round(width / 8));

function drawLines(context: Context2D, code: number, x: number, y: number, width: number, height: number): void {
  const bits = parseInt(ARMS.slice((code - 0x2500) * 2, (code - 0x2500) * 2 + 2), 16);
  const [up, right, down, left] = [6, 4, 2, 0].map((shift) => (bits >> shift) & 3);
  const light = lightOf(width);
  const parts = dashes(code);
  // One arm, of those along an axis: from the middle to an end of the cell.
  // sides: the arms across it, before and after its line; opposite: the one it
  // goes on in.
  const arm = (weight: number, sides: [number, number], opposite: number, vertical: boolean, forward: boolean) => {
    if (weight === 0) {
      return;
    }
    const middle = Math.floor((vertical ? height : width) / 2);
    const across = Math.floor((vertical ? width : height) / 2);
    const end = forward ? (vertical ? height : width) : 0;
    const line = (offset: number, thickness: number, start: number) => {
      const from = forward ? middle + start : end;
      const to = forward ? end : middle - start + light;
      const at = across + offset - Math.floor((thickness - light) / 2);
      const length = (to - from) / parts;
      for (let part = 0; part < parts; part++) {
        const begin = from + part * length;
        const span = parts > 1 ? length * 0.6 : length;
        if (vertical) {
          context.fillRect(x + at, y + begin, thickness, span);
        } else {
          context.fillRect(x + begin, y + at, span, thickness);
        }
      }
    };
    const doubles = sides.filter((side) => side === DOUBLE).length;
    if (weight === DOUBLE) {
      // Each of its two lines turns where it meets the other arms': the inner
      // one sooner
      const start = (side: number, other: number) => (side === DOUBLE ? light : other === DOUBLE ? -light : 0);
      line(-light, light, start(sides[0], sides[1]));
      line(light, light, start(sides[1], sides[0]));
    } else {
      line(0, weight === 2 ? 3 * light : light, doubles === 2 ? (opposite ? 0 : light) : doubles === 1 ? -light : Math.max(...sides) === 2 ? -light : 0);
    }
  };
  arm(up, [left, right], down, true, false);
  arm(down, [left, right], up, true, true);
  arm(left, [up, down], right, false, false);
  arm(right, [up, down], left, false, true);
}

function drawCurve(context: Context2D, code: number, x: number, y: number, width: number, height: number): void {
  const light = lightOf(width);
  // Where drawLines has them
  const [cx, cy] = [x + Math.floor(width / 2) + light / 2, y + Math.floor(height / 2) + light / 2];
  context.lineWidth = light;
  context.lineCap = 'butt';
  context.beginPath();
  if (code >= 0x2571) {
    if (code !== 0x2572) {
      context.moveTo(x + width, y);
      context.lineTo(x, y + height);
    }
    if (code !== 0x2571) {
      context.moveTo(x, y);
      context.lineTo(x + width, y + height);
    }
  } else {
    // ╭ ╮ ╯ ╰, each turned as a clock's hands go
    const [right, down] = [code === 0x256d || code === 0x2570, code <= 0x256e];
    const radius = Math.floor(width / 2);
    const [sideways, upright] = [right ? x + width : x, down ? y + height : y];
    const from = { 0x256d: 1, 0x256e: 1.5, 0x256f: 0, 0x2570: 0.5 }[code]! * Math.PI;
    const turn = () => context.arc(cx + (right ? radius : -radius), cy + (down ? radius : -radius), radius, from, from + Math.PI / 2);
    if (right === down) {
      context.moveTo(cx, upright);
      turn();
      context.lineTo(sideways, cy);
    } else {
      context.moveTo(sideways, cy);
      turn();
      context.lineTo(cx, upright);
    }
  }
  context.stroke();
}

function drawBlock(context: Context2D, code: number, x: number, y: number, width: number, height: number): void {
  const at = code - 0x2580;
  const fill = (left: number, top: number, right: number, bottom: number) => {
    const [from, to] = [Math.round(left * width), Math.round(right * width)];
    const [start, end] = [Math.round(top * height), Math.round(bottom * height)];
    context.fillRect(x + from, y + start, to - from, end - start);
  };
  if (at === 0) {
    fill(0, 0, 1, 0.5);
  } else if (at <= 0x08) {
    fill(0, 1 - at / 8, 1, 1);
  } else if (at <= 0x0f) {
    fill(0, 0, (0x10 - at) / 8, 1);
  } else if (at === 0x10) {
    fill(0.5, 0, 1, 1);
  } else if (at <= 0x13) {
    // Shades: a quarter of its dots, half, three quarters
    const dot = lightOf(width);
    for (let row = 0; row * dot < height; row++) {
      for (let column = 0; column * dot < width; column++) {
        const [odd, even] = [(row + column) % 2 === 1, row % 2 === 0 && column % 4 === (row % 4 === 0 ? 0 : 2)];
        if (at === 0x11 ? even : at === 0x12 ? odd : !even) {
          const [left, top] = [column * dot, row * dot];
          context.fillRect(x + left, y + top, Math.min(dot, width - left), Math.min(dot, height - top));
        }
      }
    }
  } else if (at === 0x14) {
    fill(0, 0, 1, 1 / 8);
  } else if (at === 0x15) {
    fill(7 / 8, 0, 1, 1);
  } else {
    const quarters = QUARTERS[at - 0x16];
    for (const [bit, left, top] of [
      [1, 0, 0],
      [2, 0.5, 0],
      [4, 0, 0.5],
      [8, 0.5, 0.5],
    ]) {
      if (quarters & bit) {
        fill(left, top, left + 0.5, top + 0.5);
      }
    }
  }
}

// Braille: its dots by their bits, 3 of a column, 3 of the other, then the
// lowest of each
function drawDots(context: Context2D, bits: number, x: number, y: number, width: number, height: number): void {
  const size = Math.max(1, Math.round(width / 4));
  for (let dot = 0; dot < 8; dot++) {
    if (bits & (1 << dot)) {
      const column = dot < 6 ? Math.floor(dot / 3) : dot - 6;
      const row = dot < 6 ? dot % 3 : 3;
      context.fillRect(x + Math.round(width * (column + 0.5) * 0.5 - size / 2), y + Math.round(height * (row + 0.5) * 0.25 - size / 2), size, size);
    }
  }
}

// Powerline's, which prompts are made of
function drawArrow(context: Context2D, code: number, x: number, y: number, width: number, height: number): void {
  const left = code >= 0xe0b2;
  const [base, tip] = left ? [x + width, x] : [x, x + width];
  context.beginPath();
  context.moveTo(base, y);
  context.lineTo(tip, y + height / 2);
  context.lineTo(base, y + height);
  if (code % 2 === 0) {
    context.closePath();
    context.fill();
  } else {
    context.lineWidth = lightOf(width);
    context.stroke();
  }
}
