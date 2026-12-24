// Moves of the plane: a DOMMatrix as far as the widgets need one, which phones
// do not have. x' = a x + c y + e, y' = b x + d y + f; each step comes before
// those already there, as with a canvas's.

export interface Point {
  x: number;
  y: number;
}

export class Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;

  constructor(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) {
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.e = e;
    this.f = f;
  }

  multiply(m: Affine): Affine {
    const { a, b, c, d, e, f } = this;
    return new Affine(
      a * m.a + c * m.b,
      b * m.a + d * m.b,
      a * m.c + c * m.d,
      b * m.c + d * m.d,
      a * m.e + c * m.f + e,
      b * m.e + d * m.f + f,
    );
  }

  translate(x: number, y: number): Affine {
    return this.multiply(new Affine(1, 0, 0, 1, x, y));
  }

  scale(x: number, y: number): Affine {
    return this.multiply(new Affine(x, 0, 0, y));
  }

  // In radians, from x towards y
  rotate(angle: number): Affine {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return this.multiply(new Affine(cos, sin, -sin, cos));
  }

  inverse(): Affine {
    const { a, b, c, d, e, f } = this;
    const k = 1 / (a * d - b * c);
    return new Affine(d * k, -b * k, -c * k, a * k, (c * f - d * e) * k, (b * e - a * f) * k);
  }

  apply({ x, y }: Point): Point {
    return { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f };
  }
}
