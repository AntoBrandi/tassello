// The XML of robots' descriptions and Collada meshes, read as a page's
// DOMParser does: as much of its documents as their loaders use

const TEXT = 3;
const ELEMENT = 1;
const DOCUMENT = 9;

export class XmlNode {
  readonly nodeType: number;
  readonly nodeName: string;
  parentNode: XmlNode | null = null;
  readonly childNodes: XmlNode[] = [];
  private readonly text: string;

  constructor(nodeType: number, nodeName: string, text = '') {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.text = text;
  }

  get textContent(): string {
    return this.nodeType === TEXT ? this.text : this.childNodes.map((node) => node.textContent).join('');
  }

  get children(): XmlElement[] {
    return this.childNodes.filter((node) => node instanceof XmlElement);
  }

  append(...nodes: XmlNode[]): void {
    for (const node of nodes) {
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  cloneNode(deep = false): XmlNode {
    return this.copied(new XmlNode(this.nodeType, this.nodeName, this.text), deep);
  }

  // '*' is not taken
  getElementsByTagName(name: string): XmlElement[] {
    return this.found((element) => element.nodeName === name);
  }

  // One element, with an attribute or its value: material[name], [id="a"]
  querySelectorAll(selector: string): XmlElement[] {
    const [, name, attribute, value] = /^([\w:.-]*)(?:\[([\w:.-]+)(?:="([^"]*)")?\])?$/.exec(selector) ?? [];
    if (!name && !attribute) {
      throw new Error(`Phones do not look for ${selector}`);
    }
    return this.found(
      (element) =>
        (!name || element.nodeName === name) &&
        (!attribute || (value === undefined ? element.hasAttribute(attribute) : element.getAttribute(attribute) === value)),
    );
  }

  querySelector(selector: string): XmlElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  protected copied<Node extends XmlNode>(copy: Node, deep: boolean): Node {
    if (deep) {
      copy.append(...this.childNodes.map((node) => node.cloneNode(true)));
    }
    return copy;
  }

  // In the document's order. Not by recursion: files may be nested deep.
  private found(wanted: (element: XmlElement) => boolean): XmlElement[] {
    const found: XmlElement[] = [];
    const left: XmlNode[] = [...this.childNodes].reverse();
    for (let node = left.pop(); node; node = left.pop()) {
      if (node instanceof XmlElement) {
        if (wanted(node)) {
          found.push(node);
        }
        for (let i = node.childNodes.length - 1; i >= 0; i--) {
          left.push(node.childNodes[i]);
        }
      }
    }
    return found;
  }
}

export class XmlElement extends XmlNode {
  private readonly attributes: Map<string, string>;

  constructor(nodeName: string, attributes: Map<string, string>) {
    super(ELEMENT, nodeName);
    this.attributes = attributes;
  }

  get tagName(): string {
    return this.nodeName;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  cloneNode(deep = false): XmlElement {
    return this.copied(new XmlElement(this.nodeName, this.attributes), deep);
  }
}

export class XmlDocument extends XmlNode {
  constructor() {
    super(DOCUMENT, '#document');
  }

  get documentElement(): XmlElement | null {
    return this.children[0] ?? null;
  }
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decoded(text: string): string {
  return text.includes('&')
    ? text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
        const code = hex ? parseInt(hex, 16) : decimal ? Number(decimal) : null;
        return code === null ? (ENTITIES[name] ?? whole) : code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      })
    : text;
}

function parse(text: string): XmlDocument {
  const document = new XmlDocument();
  let open: XmlNode = document;
  let at = 0;
  const fail = (what: string): never => {
    throw new Error(`line ${text.slice(0, at).split('\n').length}: ${what}`);
  };
  const past = (end: string, from: number, what: string): number => {
    const found = text.indexOf(end, from);
    return found === -1 ? fail(`${what} without an end`) : found + end.length;
  };
  const add = (value: string) => {
    if (open === document) {
      if (value.trim()) {
        fail('text outside of any element');
      }
    } else if (value) {
      open.append(new XmlNode(TEXT, '#text', value));
    }
  };
  const name = /[^\s<>/=]+/y;
  const attribute = /\s+([^\s<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  const tagEnd = /\s*(\/?)>/y;
  const read = (pattern: RegExp, from: number) => {
    pattern.lastIndex = from;
    return pattern.exec(text);
  };
  if (text.startsWith('\ufeff')) {
    at = 1;
  }
  while (at < text.length) {
    const tag = text.indexOf('<', at);
    if (tag !== at) {
      add(decoded(text.slice(at, tag === -1 ? text.length : tag)));
      if (tag === -1) {
        break;
      }
      at = tag;
    }
    if (text.startsWith('<!--', at)) {
      at = past('-->', at + 4, 'a comment');
    } else if (text.startsWith('<![CDATA[', at)) {
      const end = past(']]>', at, 'CDATA');
      add(text.slice(at + 9, end - 3));
      at = end;
    } else if (text.startsWith('<?', at)) {
      at = past('?>', at, 'an instruction');
    } else if (text.startsWith('<!', at)) {
      // A document type, whose entities are not read
      const [inner, end] = [text.indexOf('[', at), text.indexOf('>', at)];
      at = inner !== -1 && inner < end ? past(']', inner, 'a document type') : at;
      at = past('>', at, 'a document type');
    } else if (text.startsWith('</', at)) {
      const [ended] = read(name, at + 2) ?? fail('a tag without a name');
      if (open === document || ended !== open.nodeName) {
        fail(`</${ended}> ends ${open === document ? 'nothing' : `<${open.nodeName}>`}`);
      }
      open = open.parentNode!;
      at = past('>', at, `</${ended}`);
    } else {
      const [started] = read(name, at + 1) ?? fail('a < that starts no tag');
      const attributes = new Map<string, string>();
      let from = at + 1 + started.length;
      for (let found = read(attribute, from); found; found = read(attribute, from)) {
        attributes.set(found[1], decoded(found[2] ?? found[3]));
        from = attribute.lastIndex;
      }
      const [ended, empty] = read(tagEnd, from) ?? fail(`<${started}> is not well written`);
      const element = new XmlElement(started, attributes);
      open.append(element);
      if (!empty) {
        open = element;
      }
      at = from + ended.length;
    }
  }
  if (open !== document) {
    fail(`<${open.nodeName}> is not ended`);
  }
  if (!document.documentElement) {
    fail('no element');
  }
  return document;
}

export class XmlParser {
  // What is wrong is in the document, as on a page
  parseFromString(text: string): XmlDocument {
    try {
      return parse(text);
    } catch (e) {
      const document = new XmlDocument();
      const error = new XmlElement('parsererror', new Map());
      error.append(new XmlNode(TEXT, '#text', e instanceof Error ? e.message : String(e)));
      document.append(error);
      return document;
    }
  }
}
