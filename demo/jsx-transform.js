/**
 * Minimal JSX -> JS compiler with customizable factory name
 *
 * Input:
 *   <div className="foo">
 *     <h1>{title}</h1>
 *     Hello
 *   </div>
 *
 * Output (factory: "d"):
 *   d("div", {
 *     className: "foo"
 *   },
 *     d("h1", null, title),
 *     "Hello"
 *   )
 *
 * The factory can be customized via:
 * 1. The `factory` parameter (highest priority).
 *    - a string: used as the JSX element factory; fragment falls back to
 *      `${factory}.fragment(...)` for backward compatibility
 *    - an object: { jsx: "<factory>", jsxFrag: "<fragment>" }
 * 2. A JSX pragma comment in source.
 *
 * Supported pragmas:
 *   /** @jsx <factory> - JSX element factory (dotted path allowed)
 *   /** @jsxRuntime <mode> - JSX runtime mode (e.g. "classic"); stripped, no behavior change
 *   /** @jsxFrag <fragment> - Fragment factory (dotted path allowed)
 *
 * Parameter takes precedence over pragma; pragma is used if
 * parameter is omitted.
 *
 * Defaults: jsx = "document.createElement", jsxFrag = "document.createDocumentFragment"
 *
 * @param {string} source - JSX source code
 * @param {string|{jsx?: string, jsxFrag?: string}} [factory] - Override factory name(s)
 * @returns {string} - Transformed JavaScript source
 */
export default function compileJSX(source, factory) {
  let i = 0;

  // -------------------------------------------------
  // Resolve JSX configuration.
  // Priority: explicit parameter > pragma > default
  // -------------------------------------------------
  const DEFAULTS = {
    jsx: "document.createElement",
    jsxFrag: "document.createDocumentFragment"
  };

  let jsxFactory = null;
  let jsxFragFactory = null;
  let jsxRuntime = "classic";

  // Resolve from parameter
  if (typeof factory === "object" && factory !== null) {
    jsxFactory = factory.jsx ?? null;
    jsxFragFactory = factory.jsxFrag ?? null;
  } else if (typeof factory === "string") {
    jsxFactory = factory;
    jsxFragFactory = null; // will fall back to ${jsx}.fragment()
  }

  // Resolve from pragmas
  const pragmaRegex = /(?:\r?\n)?[ \t]*\/\*\*?\s*@(jsx|jsxRuntime|jsxFrag)\s+([^\*]*?)\*\/[ \t]*/g;

  let pragmaMatch;
  while ((pragmaMatch = pragmaRegex.exec(source)) !== null) {
    const [, type, value] = pragmaMatch;
    const trimmed = value.trim();

    if (type === "jsx" && !jsxFactory) {
      jsxFactory = trimmed;
    } else if (type === "jsxRuntime") {
      jsxRuntime = trimmed;
    } else if (type === "jsxFrag" && !jsxFragFactory) {
      jsxFragFactory = trimmed;
    }
  }

  // Apply defaults
  if (!jsxFactory) {
    jsxFactory = DEFAULTS.jsx;
  }
  if (!jsxFragFactory) {
    jsxFragFactory = typeof factory === "string"
      ? `${jsxFactory}.fragment`
      : DEFAULTS.jsxFrag;
  }

  // Strip all pragma comments so they don't leak into output
  source = source.replace(
    /(?:\r?\n)?[ \t]*\/\*\*?\s*@(jsx|jsxRuntime|jsxFrag)\s+[^\*]*?\*\/[ \t]*/g,
    ""
  );

  function error(message) {
    throw new SyntaxError(`${message} at position ${i}`);
  }

  function skipWhitespace() {
    while (i < source.length && /\s/.test(source[i])) {
      i++;
    }
  }

  function skipTrivia() {
    while (i < source.length) {
      skipWhitespace();

      if (source.startsWith("//", i)) {
        i += 2;

        while (i < source.length && source[i] !== "\n") {
          i++;
        }

        continue;
      }

      if (source.startsWith("/*", i)) {
        i += 2;

        const end = source.indexOf("*/", i);

        if (end === -1) {
          error("Unterminated comment");
        }

        i = end + 2;

        continue;
      }

      break;
    }
  }

  function readIdentifier() {
    const start = i;

    while (
      i < source.length &&
      /[A-Za-z0-9_$:.-]/.test(source[i])
    ) {
      i++;
    }

    if (start === i) {
      error("Expected identifier");
    }

    return source.slice(start, i);
  }

  function readQuotedString() {
    const quote = source[i++];

    let value = "";

    while (i < source.length) {
      const char = source[i++];

      if (char === "\\") {
        value += char;

        if (i < source.length) {
          value += source[i++];
        }

        continue;
      }

      if (char === quote) {
        return JSON.stringify(value);
      }

      value += char;
    }

    error("Unclosed string");
  }

  /**
   * Read {...}
   *
   * Contoh:
   *
   * {title}
   * {count()}
   * {{ color: "red" }}
   * {() => setCount(count() + 1)}
   */
  function readExpression() {
    if (source[i] !== "{") {
      error("Expected {");
    }

    i++;

    const start = i;
    let depth = 1;

    let quote = null;
    let template = false;

    while (i < source.length) {
      const char = source[i];

      // String
      if (quote) {
        if (char === "\\") {
          i += 2;
          continue;
        }

        if (char === quote) {
          quote = null;
        }

        i++;
        continue;
      }

      // Template literal
      if (template) {
        if (char === "\\") {
          i += 2;
          continue;
        }

        if (char === "`") {
          template = false;
          i++;
          continue;
        }

        i++;
        continue;
      }

      if (char === '"' || char === "'") {
        quote = char;
        i++;
        continue;
      }

      if (char === "`") {
        template = true;
        i++;
        continue;
      }

      if (char === "{") {
        depth++;
      }

      if (char === "}") {
        depth--;

        if (depth === 0) {
          const expression = source.slice(start, i).trim();

          i++;

          // JSX may appear inside a JavaScript expression, for example in
          // either branch of a conditional expression. Transform that nested
          // source with the same factory before inserting it into the output.
          return compileJSX(expression, factory);
        }
      }

      i++;
    }

    error("Unclosed expression");
  }

  function readAttributeValue() {
    skipWhitespace();

    if (source[i] === '"' || source[i] === "'") {
      return readQuotedString();
    }

    if (source[i] === "{") {
      return readExpression();
    }

    // JSX boolean attribute
    return "true";
  }

  function readAttributes() {
    const attributes = [];

    while (i < source.length) {
      skipTrivia();

      // End of opening tag
      if (source.startsWith("/>", i)) {
        i += 2;

        return {
          attributes,
          selfClosing: true
        };
      }

      if (source[i] === ">") {
        i++;

        return {
          attributes,
          selfClosing: false
        };
      }

      // Spread:
      // {...props}
      if (source[i] === "{" && /^\{\s*\.\.\./.test(source.slice(i))) {
        const expression = readExpression();

        attributes.push({
          spread: expression.replace(/^\.\.\./, "").trim()
        });

        continue;
      }

      const name = readIdentifier();

      skipWhitespace();

      let value = "true";

      if (source[i] === "=") {
        i++;
        value = readAttributeValue();
      }

      attributes.push({
        name,
        value
      });
    }

    error("Unclosed opening tag");
  }

  function buildProps(attributes) {
    if (!attributes.length) {
      return "null";
    }

    const parts = [];

    for (const attr of attributes) {
      if (attr.spread) {
        parts.push(`...(${attr.spread})`);
        continue;
      }

      parts.push(
        `${JSON.stringify(attr.name)}: ${attr.value}`
      );
    }

    return `{ ${parts.join(", ")} }`;
  }

  function normalizeText(text) {
    // Simple JSX whitespace normalization
    return text
      .replace(/\r\n/g, "\n")
      .replace(/\n\s+/g, " ")
      .replace(/\s+\n/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseElement() {
    if (source[i] !== "<") {
      error("Expected <");
    }

    i++;

    // Fragment <>
    if (source[i] === ">") {
      i++;

      const children = parseChildren(null);

      return `${jsxFragFactory}(${children.join(", ")})`;
    }

    const tag = readIdentifier();

    const tagRef = /^[A-Z]/.test(tag)
      ? tag
      : JSON.stringify(tag);

    const { attributes, selfClosing } =
      readAttributes();

    const props = buildProps(attributes);

    if (selfClosing) {
      return `${jsxFactory}(${tagRef}, ${props})`;
    }

    const children = parseChildren(tag);

    const args = [
      tagRef,
      props,
      ...children
    ];

    return `${jsxFactory}(${args.join(", ")})`;
  }

  function parseChildren(parentTag) {
    const children = [];

    while (i < source.length) {
      // Closing tag
      if (source.startsWith("</", i)) {
        i += 2;

        // Fragment closing tag: </>
        if (source[i] === ">") {
          i++;
          return children;
        }

        const closingTag = readIdentifier();

        skipWhitespace();

        if (source[i] !== ">") {
          error("Expected >");
        }

        i++;

        if (
          parentTag &&
          closingTag !== parentTag
        ) {
          error(
            `Expected </${parentTag}> but found </${closingTag}>`
          );
        }

        return children;
      }

      // Nested JSX
      if (source[i] === "<") {
        children.push(parseElement());
        continue;
      }

      // Expression
      if (source[i] === "{") {
        const expression = readExpression();

        if (expression.trim()) {
          children.push(expression);
        }

        continue;
      }

      // Text
      const start = i;

      while (
        i < source.length &&
        source[i] !== "<" &&
        source[i] !== "{"
      ) {
        i++;
      }

      const text = normalizeText(
        source.slice(start, i)
      );

      if (text) {
        children.push(JSON.stringify(text));
      }
    }

    if (parentTag) {
      error(`Missing </${parentTag}>`);
    }

    return children;
  }

  /**
   * Find JSX inside normal JavaScript.
   *
   * Contoh:
   *
   * return (
   *   <div>Hello</div>
   * );
   */
  function transformJS() {
    let output = "";
    let cursor = 0;

    while (cursor < source.length) {
      const char = source[cursor];

      // Skip comments
      if (source.startsWith("//", cursor)) {
        let end = cursor + 2;

        while (end < source.length && source[end] !== "\n") {
          end++;
        }

        output += source.slice(cursor, end);
        cursor = end;
        continue;
      }

      if (source.startsWith("/*", cursor)) {
        const close = source.indexOf("*/", cursor + 2);
        const end = close === -1 ? source.length : close + 2;

        output += source.slice(cursor, end);
        cursor = end;
        continue;
      }

      // Skip strings
      if (
        char === '"' ||
        char === "'" ||
        char === "`"
      ) {
        const quote = char;
        let end = cursor + 1;

        while (end < source.length) {
          if (source[end] === "\\") {
            end += 2;
            continue;
          }

          if (source[end] === quote) {
            end++;
            break;
          }

          end++;
        }

        output += source.slice(cursor, end);
        cursor = end;
        continue;
      }

      // Potential JSX
      if (
        char === "<" &&
        (
          /[A-Za-z]/.test(source[cursor + 1]) ||
          source[cursor + 1] === ">"
        )
      ) {
        i = cursor;

        const jsx = parseElement();

        output += jsx;

        cursor = i;
        continue;
      }

      output += char;
      cursor++;
    }

    return output;
  }

  return transformJS();
}