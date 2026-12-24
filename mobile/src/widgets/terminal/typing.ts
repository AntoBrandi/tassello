// What the phone's keyboard types, for the terminal: it edits the text of a
// field that is not seen, and each change of it becomes what a keyboard's keys
// send

// In the field, for there to be something to delete: a keyboard says nothing
// of an empty one
export const FILL = '.'.repeat(64);
const DELETE = '\x7f';
// Of the field: emptied, then
const LONGEST = 1024;

export class Typing {
  // The field's
  text = FILL;
  // As it was before it was emptied: a keyboard may type on it once more
  private before: string | null = null;

  // What a change of the field to that text sends
  change(next: string): string {
    const [sent, other] = [keysOf(this.text, next), this.before === null ? null : keysOf(this.before, next)];
    this.text = next;
    this.before = null;
    if (next.includes('\n') || next.length > LONGEST || next.length < FILL.length / 2) {
      this.empty();
    }
    return other !== null && other.length < sent.length ? other : sent;
  }

  // After a line, or when there is too much
  private empty(): void {
    if (this.text !== FILL) {
      this.before = this.text;
      this.text = FILL;
    }
  }
}

function keysOf(from: string, to: string): string {
  let same = 0;
  while (same < from.length && same < to.length && from[same] === to[same]) {
    same++;
  }
  // Not half a character
  if (same > 0 && /[\ud800-\udbff]/.test(from[same - 1])) {
    same--;
  }
  return DELETE.repeat([...from.slice(same)].length) + to.slice(same).replaceAll('\n', '\r');
}
