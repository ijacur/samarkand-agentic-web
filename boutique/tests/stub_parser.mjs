import { StubElement } from "./stub_element.mjs";

/**
 * Lightweight HTML element tree builder used by StubDOMParser in Node tests so
 * bridge-actions.js can be tested against real index.html markup without a browser.
 */
class ParsedDocument {
  /**
   * Initialize a parsed HTML document from root elements and id index.
   *
   * :param head: Parsed <head> element.
   * :param body: Parsed <body> element.
   * :param byId: Map of element id -> StubElement.
   */
  constructor(head, body, byId) {
    this.head = head;
    this.body = body;
    this.byId = byId;
  }

  /**
   * Create a detached element inside the parsed document.
   *
   * :param tag: Tag name.
   * :return: StubElement instance.
   */
  createElement(tag) {
    return new StubElement(tag);
  }

  /**
   * Look up an element by id inside the parsed HTML.
   *
   * :param id: Element id without "#".
   * :return: Matching StubElement or null.
   */
  getElementById(id) {
    return this.byId.get(id) || null;
  }

  /**
   * Look up an element by "#id" selector inside the parsed HTML.
   *
   * :param selector: Selector string.
   * :return: Matching StubElement or null.
   */
  querySelector(selector) {
    if (/^#[\w-]+$/.test(selector)) {
      return this.getElementById(selector.slice(1));
    }
    return this.body.querySelector(selector) || this.head.querySelector(selector);
  }

  /**
   * Query matching elements inside body.
   *
   * :param selector: Tag selector.
   * :return: Array of matching StubElements.
   */
  querySelectorAll(selector) {
    return [...this.head.querySelectorAll(selector), ...this.body.querySelectorAll(selector)];
  }
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * Decode basic HTML entities in parsed text nodes and attributes.
 *
 * :param text: Raw HTML substring.
 * :return: Decoded string.
 */
function decodeEntities(text) {
  return String(text)
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&#39;", "'");
}

/**
 * Minimal DOMParser stand-in for Node unit tests of bridge-actions.js.
 */
export class StubDOMParser {
  /**
   * Parse an HTML string into a ParsedDocument with head, body, ids, textContent, and hrefs.
   *
   * :param html: Raw HTML string (or TrustedHTML wrapper stringifiable via String()).
   * :param mimeType: Expected "text/html".
   * :return: ParsedDocument instance.
   */
  parseFromString(html, mimeType) {
    if (mimeType !== "text/html") {
      throw new Error(`Unsupported MIME type: ${mimeType}`);
    }
    const source = String(html).replace(/<!--[\s\S]*?-->/g, "");
    const root = new StubElement("html");
    const head = new StubElement("head");
    const body = new StubElement("body");
    const byId = new Map();
    const stack = [root];
    let headRef = null;
    let bodyRef = null;

    const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|([^<]+)/g;
    for (const match of source.matchAll(tokenRe)) {
      const full = match[0];
      if (match[3] !== undefined) {
        const text = decodeEntities(match[3]);
        const current = stack[stack.length - 1];
        current.children.push(text);
        for (const ancestor of stack) {
          ancestor.textContent += text;
        }
        continue;
      }
      const tag = match[1].toLowerCase();
      if (full.startsWith("</")) {
        for (let idx = stack.length - 1; idx > 0; idx -= 1) {
          if (stack[idx].tag === tag) {
            stack.length = idx;
            break;
          }
        }
        continue;
      }
      if (tag === "html") {
        continue;
      }
      const el = new StubElement(tag);
      const attrsText = match[2] || "";
      for (const attrMatch of attrsText.matchAll(ATTR_RE)) {
        const name = attrMatch[1].toLowerCase();
        const rawVal = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
        const val = decodeEntities(rawVal);
        el.setAttribute(name, val);
        if (name === "id") {
          byId.set(val, el);
        } else if (name === "hidden") {
          el.hidden = true;
        } else if (name === "href") {
          el.href = val;
        }
      }
      if (tag === "head") {
        headRef = el;
      } else if (tag === "body") {
        bodyRef = el;
      }
      stack[stack.length - 1].appendChild(el);
      const selfClosing = full.endsWith("/>") || VOID_TAGS.has(tag);
      if (!selfClosing) {
        stack.push(el);
      }
    }

    return new ParsedDocument(headRef || head, bodyRef || body, byId);
  }
}
