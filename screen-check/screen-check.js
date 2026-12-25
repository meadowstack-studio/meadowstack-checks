/*
 * Screen check: lists what is hard to read, hit or follow on the page it runs in.
 *
 * In the browser: open your page, paste this whole file into the console and press Enter.
 *   screenCheck.outline(2)       frames the elements of finding 2, screenCheck.clear() takes the frames away
 *   copy(screenCheck.prompt())   puts the findings on the clipboard as a task for your coding agent
 * In a terminal or a test: see README.md.
 *
 * It sends nothing and loads nothing. It measures the page at the width of the window, in the colours it shows now.
 */
(() => {
  const RULES = {
    contrast: "Faint text",
    "small-text": "Text under 12px",
    "type-scale": "Text size off your scale",
    "cut-text": "Cut text with no way to read the rest",
    "table-numbers": "Numbers in a table that do not line up",
    "sticky-head": "Long table that loses its header",
    "table-scroll": "Table that scrolls sideways on a wide screen",
    overflow: "Page wider than the window",
    "row-heights": "Field and button of different heights in one row",
    "nested-radius": "Corner that does not follow its frame",
    "touch-target": "Control too small for a finger",
    "target-size": "Control too small for a pointer",
    "no-name": "Control with no name",
    "label-in-name": "Name that leaves out the visible text",
    "hidden-focus": "Focus on something invisible",
    "heading-order": "Skipped heading level",
    "one-h1": "Page without one main heading",
    "landmark-unique": "Landmarks with the same name",
    "reduced-motion": "Movement that ignores reduced motion",
  };

  const CONTROLS =
    'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="option"], [role="combobox"], [role="slider"]';
  const FIELDS =
    'input:not([type="checkbox"], [type="radio"], [type="range"], [type="hidden"], [type="file"], [type="color"], [type="submit"], [type="button"]), select, textarea';
  const DISABLED = ':disabled, [aria-disabled="true"], [data-disabled]';

  // Reading the page ---------------------------------------------------------------------------------------------

  const all = (selector, inside = document.body) => [...inside.querySelectorAll(selector)];
  const px = (value) => Number.parseFloat(value) || 0;
  const flat = (text, length = 40) => {
    const one = (text ?? "").trim().replace(/\s+/g, " ");
    return one.length > length ? `${one.slice(0, length - 1)}…` : one;
  };
  const parents = function* (element) {
    for (let at = element; at; at = at.parentElement) yield at;
  };

  let styles = new Map();
  const styleOf = (element) => {
    if (!styles.has(element)) styles.set(element, getComputedStyle(element));
    return styles.get(element);
  };
  const opacityOf = (element) => [...parents(element)].reduce((value, at) => value * Number(styleOf(at).opacity), 1);
  /** Text for screen readers only: a box of one pixel, or one that is clipped away. */
  const forReadersOnly = (element) =>
    [...parents(element)].some((at) => {
      const { width, height } = at.getBoundingClientRect();
      const { position, clip, clipPath } = styleOf(at);
      return (
        (position === "absolute" && width <= 1 && height <= 1) ||
        clipPath === "inset(50%)" ||
        clip === "rect(0px, 0px, 0px, 0px)"
      );
    });
  const isVisible = (element) => {
    const { width, height } = element.getBoundingClientRect();
    if (width < 1 || height < 1 || !element.checkVisibility({ visibilityProperty: true })) return false;
    return !forReadersOnly(element) && opacityOf(element) > 0.05;
  };
  const isHeard = (element) =>
    !element.closest('[aria-hidden="true"], [inert]') && element.checkVisibility({ visibilityProperty: true });

  const textOfIds = (ids) =>
    ids
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
  const labelOf = (control) =>
    control.closest("label") ?? (control.id ? document.querySelector(`label[for="${CSS.escape(control.id)}"]`) : null);
  /** The name a screen reader says, near enough for a list of findings. */
  const nameOf = (element) => {
    const given = element.getAttribute("aria-labelledby");
    const pictures = all("img[alt], svg[aria-label], [role=img][aria-label], svg title", element);
    return (
      (given && textOfIds(given)) ||
      element.getAttribute("aria-label")?.trim() ||
      (element.matches("input, select, textarea") ? labelOf(element)?.textContent : element.textContent)?.trim() ||
      pictures
        .map((picture) => picture.getAttribute("alt") ?? picture.getAttribute("aria-label") ?? picture.textContent)
        .join(" ")
        .trim() ||
      element.getAttribute("title")?.trim() ||
      (element.matches('input[type="submit"], input[type="button"], input[type="reset"]')
        ? element.value || element.type
        : "") ||
      ""
    );
  };
  /** A short path to the element: its id, or up to three steps with two classes each. */
  const selectorOf = (element) => {
    const steps = [];
    for (const at of parents(element)) {
      if (at === document.body || steps.length === 3) break;
      const tag = at.tagName.toLowerCase();
      if (/^[A-Za-z][\w-]*$/.test(at.id)) return [`${tag}#${at.id}`, ...steps].join(" > ");
      const classes = [...at.classList].filter((name) => /^[A-Za-z][\w-]*$/.test(name)).slice(0, 2);
      steps.unshift([tag, ...classes].join("."));
    }
    return steps.join(" > ");
  };

  // Colours through a canvas of one pixel, so oklch(), color-mix() and names all come out as red, green and blue.
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", {
    willReadFrequently: true,
  });
  const colours = new Map();
  const readColour = (colour) => {
    if (!colours.has(colour)) {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      colours.set(colour, [r, g, b, a / 255]);
    }
    return colours.get(colour);
  };
  const over = ([r, g, b, a = 1], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
  const hex = (colour) =>
    `#${colour.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  const luminance = (colour) => {
    const [r, g, b] = colour.map((part) =>
      part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** The contrast ratio of WCAG 2, from 1 to 21. */
  const ratio = (one, two) => {
    const [dark, light] = [luminance(one), luminance(two)].sort((a, b) => a - b);
    return (light + 0.05) / (dark + 0.05);
  };
  /** The nearest colour that reaches the ratio: darker on a light background, lighter on a dark one. */
  const strongEnough = (colour, back, need) => {
    const goal = ratio([0, 0, 0], back) > ratio([255, 255, 255], back) ? 0 : 255;
    for (let step = 1; step <= 100; step += 1) {
      const next = colour.map((part) => Math.round(part + ((goal - part) * step) / 100));
      if (ratio(next, back) >= need) return `${hex(next)} reaches ${ratio(next, back).toFixed(1)}:1`;
    }
    return "";
  };

  // The rules ----------------------------------------------------------------------------------------------------

  /**
   * @param {{ skip?: string[], scale?: number[] }} [options] rules to leave out; the text sizes your design allows
   * @returns {{ findings: Finding[], texts: number, unread: number, width: number }}
   *   unread: texts on a picture or a gradient, whose contrast has to be judged by eye
   *
   * @typedef {{ rule: string, title: string, found: string, needs: string, change: string, count: number,
   *   where: { selector: string, text: string }[] }} Finding
   */
  function run({ skip = [], scale = [] } = {}) {
    styles = new Map();
    // A phone zooms out to fit a page that is too wide, and innerWidth grows with it. Media queries keep the real width.
    const width = matchMedia(`(min-width: ${innerWidth}px)`).matches
      ? innerWidth
      : document.documentElement.clientWidth;
    const groups = new Map();
    const elementsOf = new Map();
    /** Findings of one kind are one line with a count: twelve grey labels are one mistake, made in one place. */
    const add = (rule, element, { found, needs, change, text = "", key = found }) => {
      if (skip.includes(rule)) return;
      const id = `${rule} ${key}`;
      if (!groups.has(id)) {
        groups.set(id, { rule, title: RULES[rule], found, needs, change, count: 0, where: [] });
        elementsOf.set(groups.get(id), []);
      }
      const finding = groups.get(id);
      finding.count += 1;
      if (!element) return;
      elementsOf.get(finding).push(element);
      if (finding.where.length < 3)
        finding.where.push({ selector: selectorOf(element), text: flat(text || nameOf(element)) });
    };

    const pictures = all("img, video, canvas, picture").filter(isVisible);
    /** What the text really sits on: every see-through layer down to the first solid one. */
    const backOf = (element) => {
      const layers = [];
      let picture = false;
      let solid = document.documentElement;
      for (const at of parents(element)) {
        const { backgroundColor, backgroundImage } = styleOf(at);
        if (backgroundImage !== "none") picture = true;
        const layer = readColour(backgroundColor);
        if (layer[3] > 0) layers.push(layer);
        if (layer[3] > 0.999) {
          solid = at;
          break;
        }
      }
      // A picture beside the text in the page's code can still lie under it.
      const box = element.getBoundingClientRect();
      const under = pictures.some((one) => {
        if (one === element || element.contains(one) || !solid.contains(one)) return false;
        const other = one.getBoundingClientRect();
        const w = Math.min(box.right, other.right) - Math.max(box.left, other.left);
        const h = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
        return w > box.width / 2 && h > box.height / 2;
      });
      const colour = layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255]);
      return { colour, picture: picture || under };
    };

    let texts = 0;
    let unread = 0;
    const readText = (element, colour, text, { sizes = true } = {}) => {
      const style = styleOf(element);
      const size = Math.round(px(style.fontSize) * 2) / 2;
      texts += 1;
      if (sizes && size < 12 && text.length > 3 && !element.closest("kbd"))
        add("small-text", element, {
          found: `${size}px`,
          needs: "12px or more",
          change:
            "Raise the size in the text class or token these texts share. Keep smaller sizes for initials and short counts.",
          text,
        });
      if (sizes && scale.length && !scale.includes(size)) {
        const near = [scale.findLast((step) => step < size), scale.find((step) => step > size)].filter(Boolean);
        add("type-scale", element, {
          found: `${size}px`,
          needs: `${near.join("px or ")}px`,
          change: "Use the nearest step of your scale through its token or class.",
          text,
        });
      }
      if (element.closest(DISABLED)) return;
      const paint = readColour(colour);
      // Fully see-through on purpose: the hint of a search field that opens on focus.
      if (paint[3] < 0.05) return;
      const back = backOf(element);
      if (back.picture) {
        unread += 1;
        return;
      }
      const shown = over([...paint.slice(0, 3), paint[3] * opacityOf(element)], back.colour);
      const large = size >= 24 || (size >= 18.5 && Number(style.fontWeight) >= 700);
      const need = large ? 3 : 4.5;
      const value = ratio(shown, back.colour);
      // Rounded down: 4.49 is not 4.5.
      if (value >= need) return;
      add("contrast", element, {
        found: `${hex(shown)} on ${hex(back.colour)} at ${size}px is ${(Math.floor(value * 100) / 100).toFixed(2)}:1`,
        needs: `${need}:1`,
        change: `Change the colour in the token or variable these texts share. ${strongEnough(shown, back.colour, need)}.`,
        text,
      });
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement;
      if (!walker.currentNode.nodeValue.trim() || seen.has(element)) continue;
      seen.add(element);
      if (element.closest("script, style, noscript, template, option, [inert]") || !isVisible(element)) continue;
      const style = styleOf(element);
      readText(element, element instanceof SVGElement ? style.fill : style.color, flat(element.textContent));
    }
    for (const field of all(FIELDS).filter(isVisible)) {
      if (field.value) readText(field, styleOf(field).color, flat(field.value), { sizes: field.tagName !== "SELECT" });
      else if (field.placeholder)
        readText(field, getComputedStyle(field, "::placeholder").color, flat(field.placeholder));
    }

    // Cut text: a tooltip, a title or a description has to hold the rest.
    for (const element of all("*")) {
      const { textOverflow, webkitLineClamp } = styleOf(element);
      const line = textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1;
      const lines =
        !["none", "", undefined].includes(webkitLineClamp) && element.scrollHeight > element.clientHeight + 1;
      if ((!line && !lines) || !element.textContent.trim() || !isVisible(element)) continue;
      const whole = element.textContent.trim();
      const tooltip = element.closest(
        "[title], [aria-describedby], [data-state], [data-tooltip], [data-tooltip-id], [data-tip]",
      );
      const named = element.closest("[aria-label]")?.getAttribute("aria-label").includes(whole);
      if (tooltip || named || element.querySelector("[title]")) continue;
      add("cut-text", element, {
        found: "the end is cut off and nothing shows it",
        needs: "the whole text on hover, on focus and on a tap",
        change: "Show the whole text in a tooltip when it is really cut. When every row is cut, widen the column.",
        text: whole,
      });
    }

    // Tables
    const quantity = /^[−+-]?\s?(?:[$€£¥]|[A-Z]{3}\s)?\s?\d[\d\s.,'’]*\s?(?:%|‰|[\p{L}²³$€£]{1,4}\.?)?$/u;
    const noQuantity = /^\d{1,2}\.\s?\d{1,2}\.|^\+?\d{3}(\s\d{3}){2,}$|[:/]/;
    const code = /^(#|id|nr|no|number|code|sku|ref|order|invoice|phone|tel|zip|postcode|year|account)\b/i;
    const evenFigures = (element) => {
      const { font, fontVariantNumeric, fontFeatureSettings } = styleOf(element);
      if (/tabular/.test(fontVariantNumeric) || /tnum/.test(fontFeatureSettings)) return true;
      context.font = font;
      return Math.abs(context.measureText("1111").width - context.measureText("0000").width) < 0.1;
    };
    for (const table of all("table").filter(isVisible)) {
      const heads = all("thead th, thead td", table).filter((cell) => cell.closest("table") === table);
      const rows = [...table.tBodies]
        .flatMap((body) => [...body.rows])
        .filter((row) => !row.querySelector('th[scope="col"]'));
      const columns = Math.max(0, ...rows.map((row) => row.cells.length));
      for (let index = 0; index < columns; index += 1) {
        const cells = rows
          .filter((row) => row.cells.length === columns)
          .map((row) => row.cells[index])
          .filter((cell) => /[\p{L}\d]/u.test(cell.textContent) && isVisible(cell));
        const values = cells.map((cell) => flat(cell.textContent));
        const head = flat(heads.length === columns ? heads[index].textContent : "", 30);
        const same = values.every((value) => /^\d{4,}$/.test(value) && value.length === values[0].length);
        if (
          cells.length < 3 ||
          code.test(head) ||
          same ||
          !values.every((value) => quantity.test(value) && !noQuantity.test(value))
        )
          continue;
        const left = cells.filter((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          const { direction, paddingRight, borderRightWidth } = styleOf(cell);
          const edge = cell.getBoundingClientRect().right - px(paddingRight) - px(borderRightWidth);
          return direction === "ltr" && edge - range.getBoundingClientRect().right > 3;
        });
        const uneven = cells.filter((cell) => !evenFigures(cell));
        const wrong = [
          left.length && "not aligned to the right",
          uneven.length && "figures of different widths",
        ].filter(Boolean);
        if (wrong.length)
          add("table-numbers", left[0] ?? uneven[0], {
            found: `column ${head ? `“${head}”` : index + 1}: ${wrong.join(", ")}`,
            needs: "right-aligned, with figures of one width",
            change: "Give the column text-align: right and font-variant-numeric: tabular-nums, its header as well.",
          });
      }
      const head = heads.find(isVisible);
      const stays = head && [...parents(head)].some((at) => table.contains(at) && styleOf(at).position === "sticky");
      if (head && rows.length > 20 && !stays)
        add("sticky-head", table, {
          found: `${rows.length} rows and the header scrolls away`,
          needs: "a header that stays from 21 rows",
          change: "Set position: sticky and top: 0 on the header cells, with a solid background.",
          text: heads.map((cell) => cell.textContent.trim()).join(", "),
        });
      const box = [...parents(table.parentElement)].find((at) => /auto|scroll/.test(styleOf(at).overflowX));
      const beyond = box
        ? Math.round(table.getBoundingClientRect().right - box.getBoundingClientRect().left - box.clientWidth)
        : 0;
      if (width >= 1024 && beyond > 1)
        add("table-scroll", table, {
          found: `${beyond}px of the table are out of view at ${width}px`,
          needs: "every column in view",
          change: "Hide the least important columns or fold two values into one cell.",
          text: heads.map((cell) => cell.textContent.trim()).join(", "),
        });
    }

    // Layout
    const page = document.scrollingElement;
    if (page.scrollWidth > width + 1) {
      const clipped = (element) =>
        [...parents(element.parentElement)].some(
          (at) => at !== document.body && at !== page && styleOf(at).overflowX !== "visible",
        );
      const out = all("*").filter(
        (element) => element.getBoundingClientRect().right > width + 1 && isVisible(element) && !clipped(element),
      );
      add("overflow", out.at(-1), {
        found: `the page is ${page.scrollWidth}px wide in a window of ${width}px`,
        needs: "no scrolling sideways",
        change: out.at(-1)?.closest("table")
          ? "Let the table scroll in a box of its own (overflow-x: auto), or show its rows as cards on a phone."
          : "Let the element wrap or shrink: min-width: 0 on flex and grid children, max-width: 100% on pictures.",
        text: out.at(-1) && flat(out.at(-1).textContent),
      });
    }
    const inRow = all(`${FIELDS}, button`).filter(
      (control) =>
        isVisible(control) &&
        control.tagName !== "TEXTAREA" &&
        control.getAttribute("role") !== "switch" &&
        !control.parentElement.closest('[role="radiogroup"], [role="tablist"], [role="group"]'),
    );
    for (const field of inRow.filter((control) => control.matches(FIELDS))) {
      const a = field.getBoundingClientRect();
      // A button inside the field's own border belongs to the field.
      const frame = [...parents(field.parentElement)]
        .slice(0, 3)
        .find((at) => px(styleOf(at).borderTopWidth) > 0 || styleOf(at).boxShadow !== "none");
      const beside = inRow.find((other) => {
        const b = other.getBoundingClientRect();
        const gap = Math.max(b.left - a.right, a.left - b.right);
        const shared = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return (
          other !== field &&
          gap >= 0 &&
          gap <= 16 &&
          shared > Math.min(a.height, b.height) / 2 &&
          Math.abs(a.height - b.height) > 1 &&
          !frame?.contains(other)
        );
      });
      if (!beside) continue;
      const [one, two] = [a.height, beside.getBoundingClientRect().height].map(Math.round);
      add("row-heights", field, {
        found: `${one}px and ${two}px side by side`,
        needs: "one height",
        change: "Set the height of fields and buttons from one shared token.",
        text: `${nameOf(field) || field.placeholder || "field"} and ${nameOf(beside)}`,
        key: [one, two].sort().join(),
      });
    }
    for (const image of all("img, video").filter(isVisible)) {
      const inner = image.getBoundingClientRect();
      const radius = px(styleOf(image).borderTopLeftRadius);
      const frame = [...parents(image.parentElement)].slice(0, 4).find((at) => {
        const { borderTopLeftRadius, backgroundColor, borderTopWidth, boxShadow } = styleOf(at);
        return (
          px(borderTopLeftRadius) > 0 &&
          (readColour(backgroundColor)[3] > 0 || px(borderTopWidth) > 0 || boxShadow !== "none")
        );
      });
      if (!frame || radius >= Math.min(inner.width, inner.height) / 2 - 1) continue;
      const outer = frame.getBoundingClientRect();
      const corner = px(styleOf(frame).borderTopLeftRadius);
      const inset = Math.max(inner.left - outer.left, inner.top - outer.top);
      const round = corner >= Math.min(outer.width, outer.height) / 2 - 1;
      const cut = inset <= px(styleOf(frame).borderTopWidth) + 0.5 && styleOf(frame).overflow !== "visible";
      if (round || cut || inset < 0 || inset >= corner || Math.abs(radius - (corner - inset)) <= 1.5) continue;
      add("nested-radius", image, {
        found: `radius ${radius}px, ${Math.round(inset)}px inside a frame of ${corner}px`,
        needs: `${Math.round(corner - inset)}px`,
        change: "Inner radius is the outer radius minus the gap between them.",
        text: image.alt || "picture",
      });
    }

    // Controls
    const controls = all(CONTROLS).filter(
      (control) => isVisible(control) && !control.matches(DISABLED) && !control.parentElement.closest(CONTROLS),
    );
    const isInText = (control) =>
      control.tagName === "A" &&
      styleOf(control).display === "inline" &&
      control.parentElement.textContent.trim() !== control.textContent.trim();
    /** What a finger or a pointer hits: the control, its label, and an area drawn around it with ::before or ::after. */
    const reachOf = (control) => {
      const label = labelOf(control);
      const hit = [control, ...(label && isVisible(label) ? [label] : [])];
      const boxes = hit.map((element) => element.getBoundingClientRect());
      for (const element of hit)
        for (const pseudo of ["::before", "::after"]) {
          const style = getComputedStyle(element, pseudo);
          if (style.content !== "none" && style.position === "absolute")
            boxes.push({ width: px(style.width), height: px(style.height) });
        }
      return { width: Math.max(...boxes.map((box) => box.width)), height: Math.max(...boxes.map((box) => box.height)) };
    };
    const small = (control, side) => {
      const reach = reachOf(control);
      return reach.width < side - 0.5 || reach.height < side - 0.5 ? reach : null;
    };
    const centre = (element) => {
      const { left, top, width: w, height: h } = element.getBoundingClientRect();
      return [left + w / 2, top + h / 2];
    };
    /** WCAG 2.5.8 lets a small target pass when a circle of 24px around it touches no other target. */
    const hasRoom = (control) => {
      const [x, y] = centre(control);
      return controls.every((other) => {
        if (other === control || other.contains(control)) return true;
        const box = other.getBoundingClientRect();
        const [X, Y] = centre(other);
        const away = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
        return away >= 12 && (!small(other, 24) || Math.hypot(X - x, Y - y) >= 24);
      });
    };
    for (const control of controls.filter((one) => !isInText(one))) {
      const phone = width < 640;
      const reach = small(control, phone ? 44 : 24);
      if (!reach || (!phone && hasRoom(control))) continue;
      const role =
        control.getAttribute("role") ??
        (control.matches(FIELDS)
          ? "field"
          : ({ A: "link", INPUT: control.type }[control.tagName] ?? control.tagName.toLowerCase()));
      add(phone ? "touch-target" : "target-size", control, {
        found: `${role} of ${Math.round(reach.width)} × ${Math.round(reach.height)}px`,
        needs: phone ? "44 × 44px on a phone" : "24 × 24px, or 24px of room around it",
        change:
          "Enlarge the area that reacts, not the picture: min-height and min-width, or an absolute ::before around the control.",
        key: role,
      });
    }
    for (const control of controls) {
      const field = control.matches(FIELDS);
      if (nameOf(control) || !isHeard(control)) continue;
      add("no-name", control, {
        found: field ? "a field without a label" : "a control without a word",
        needs: "a name for people who hear the page",
        change: field
          ? "Add a label that belongs to the field. A placeholder is not one."
          : "Add an aria-label that says what it does.",
        text: control.placeholder,
      });
    }
    const plain = (text) =>
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    for (const control of controls.filter(
      (one) => one.matches("[aria-label], [aria-labelledby]") && !one.matches(FIELDS),
    )) {
      const words = [];
      const nodes = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) {
        const holder = nodes.currentNode.parentElement;
        const block = [...parents(holder)].find((at) => at === control || styleOf(at).display !== "inline");
        if (!holder.closest('kbd, [aria-hidden="true"]') && isVisible(holder))
          words.push([block, nodes.currentNode.nodeValue]);
      }
      // A card with several lines: its first line is what a person would say to reach it.
      const shown = plain(
        words
          .filter(([block]) => block === words[0][0])
          .map(([, text]) => text)
          .join(" "),
      );
      if (shown && !plain(nameOf(control)).includes(shown))
        add("label-in-name", control, {
          found: `shows “${flat(shown)}”, is called “${flat(nameOf(control))}”`,
          needs: "the visible words in the name",
          change: "Start the aria-label with the visible words, or remove it.",
        });
    }

    // Structure
    const headings = all('h1, h2, h3, h4, h5, h6, [role="heading"]').filter(isHeard);
    const levelOf = (heading) => Number(heading.getAttribute("aria-level") ?? heading.tagName.slice(1)) || 2;
    headings.forEach((heading, index) => {
      const before = index ? levelOf(headings[index - 1]) : 1;
      if (levelOf(heading) > before + 1)
        add("heading-order", heading, {
          found: `h${levelOf(heading)} right after h${before}`,
          needs: `h${before + 1} at most`,
          change: "Change the level and keep the look with a class.",
          text: heading.textContent,
        });
    });
    const main = headings.filter((heading) => levelOf(heading) === 1);
    if (main.length !== 1)
      add("one-h1", main[1], {
        found: main.length ? `${main.length} headings of level 1` : "no heading of level 1",
        needs: "one, saying where the person is",
        change: main.length ? "Keep the page's title as h1 and move the others down." : "Make the page's title an h1.",
      });
    const landmarks = new Map();
    for (const element of all('nav, aside, [role="navigation"], [role="complementary"], main, [role="main"]').filter(
      isHeard,
    )) {
      const role =
        element.getAttribute("role") ?? { NAV: "navigation", ASIDE: "complementary", MAIN: "main" }[element.tagName];
      const given = element.getAttribute("aria-labelledby");
      const key = `${role} ${(given ? textOfIds(given) : element.getAttribute("aria-label")) ?? ""}`.trim();
      landmarks.set(key, [...(landmarks.get(key) ?? []), element]);
    }
    for (const [key, same] of landmarks)
      if (same.length > 1)
        add("landmark-unique", same[1], {
          found: `${same.length} × ${key}`,
          needs: "a different name for each",
          change: "Give each an aria-label that says what it holds.",
          text: same[1].textContent,
        });

    // Focus and motion change the page for a moment, so they come last.
    if (!skip.includes("hidden-focus")) hiddenFocus(add);
    if (!skip.includes("reduced-motion")) reducedMotion(add);

    const findings = [...groups.values()].sort(
      (a, b) => Object.keys(RULES).indexOf(a.rule) - Object.keys(RULES).indexOf(b.rule),
    );
    elements = findings.map((finding) => elementsOf.get(finding));
    last = { findings, texts, unread, width };
    return last;
  }

  /** Something with no opacity may take focus only if focus shows it. */
  function hiddenFocus(add) {
    const still = new CSSStyleSheet();
    still.replaceSync("*, *::before, *::after { transition: none !important; animation: none !important; }");
    const before = document.activeElement;
    const candidates = all('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]').filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.matches(":disabled") &&
        !element.closest("[inert]") &&
        element.getBoundingClientRect().width > 0 &&
        element.checkVisibility({ visibilityProperty: true }) &&
        opacityOf(element) < 0.05 &&
        // A real checkbox under a drawn one is fine: the drawn one shows the focus.
        !element.matches('input[type="checkbox"], input[type="radio"], input[type="file"]'),
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
    for (const element of candidates) {
      element.focus({ preventScroll: true });
      const opacity = [...parents(element)].reduce((value, at) => value * Number(getComputedStyle(at).opacity), 1);
      if (document.activeElement === element && opacity < 0.05)
        add("hidden-focus", element, {
          found: "takes the focus and stays invisible",
          needs: "visible while it has the focus",
          change: "Show it on :focus-visible, or on :focus-within of the row that hides it, next to the :hover rule.",
        });
    }
    if (candidates.length) document.activeElement?.blur?.();
    if (candidates.length) before?.focus?.({ preventScroll: true });
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== still);
  }

  /** Answers every media query on reduced motion with "reduce", looks for movement, and puts the queries back. */
  function reducedMotion(add) {
    const swapped = [];
    let hiddenSheets = 0;
    const swap = (media) => {
      const text = media?.mediaText ?? "";
      const next = text
        .replace(/\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/gi, "(max-width: 0px)")
        .replace(/\(\s*prefers-reduced-motion\s*(:\s*reduce\s*)?\)/gi, "(min-width: 0px)");
      if (next === text) return;
      swapped.push([media, text]);
      media.mediaText = next;
    };
    const visit = (sheet) => {
      swap(sheet.media);
      try {
        for (const rule of sheet.cssRules) {
          if (rule.styleSheet) visit(rule.styleSheet);
          else if (rule.cssRules) visit(rule);
        }
      } catch {
        // A stylesheet from another address cannot be read.
        hiddenSheets += 1;
      }
    };
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) visit(sheet);
    const moves = /^(transform|translate|scale|rotate|top|right|bottom|left|width|height|margin|inset)/;
    const milliseconds = (value) =>
      Math.max(...value.split(",").map((part) => (part.includes("ms") ? px(part) : px(part) * 1000)));
    try {
      if (hiddenSheets && !matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      for (const element of all("*")) {
        if (!element.checkVisibility({ visibilityProperty: true }) || !element.getBoundingClientRect().width) continue;
        const style = getComputedStyle(element);
        const moving = element.getAnimations().find((animation) => {
          const frames = "animationName" in animation ? animation.effect.getKeyframes() : [];
          return frames.some((frame) => Object.keys(frame).some((name) => moves.test(name)));
        });
        const properties = style.transitionProperty.split(",").map((name) => name.trim());
        const slides = properties.every((name) => moves.test(name)) && milliseconds(style.transitionDuration) > 120;
        const runs = moving && milliseconds(style.animationDuration) > 120;
        if (!slides && !runs) continue;
        add("reduced-motion", element, {
          found: runs
            ? `the animation ${moving.animationName} still runs`
            : `${properties.join(" and ")} still moves for ${milliseconds(style.transitionDuration)}ms`,
          needs: "no movement when the person asked for less",
          change: "Under @media (prefers-reduced-motion: reduce) set it to none, where it is defined.",
        });
      }
    } finally {
      for (const [media, text] of swapped.reverse()) media.mediaText = text;
    }
  }

  // What to do with the findings ------------------------------------------------------------------------------------

  let last = null;
  let elements = [];
  const line = ({ title, found, needs, count }) =>
    `${title}${count > 1 ? ` (${count}×)` : ""}: ${found}. Needs ${needs}.`;
  const example = ({ where }) => (where[0] ? `${where[0].text ? `“${where[0].text}”, ` : ""}${where[0].selector}` : "");

  function print({ findings, texts, unread, width } = last ?? run()) {
    console.log(
      `Screen check at ${width}px: ${findings.length || "no"} finding${findings.length === 1 ? "" : "s"}, ${texts} texts read.`,
    );
    findings.forEach((finding, index) => {
      console.log(
        `${index + 1}. ${line(finding)}\n   ${[example(finding), finding.change].filter(Boolean).join("\n   ")}`,
      );
    });
    if (unread) console.log(`${unread} texts sit on a picture or a gradient. Judge their contrast by eye.`);
  }

  /** The findings as a task for a coding agent. */
  function prompt({ findings, width } = last ?? run()) {
    return [
      `Fix these findings on the screen ${document.title ? `“${document.title}” ` : ""}(${location.pathname}, window ${width}px wide).`,
      "Change shared styles, tokens or components, so that every place follows. Do not change what the screen does.",
      "",
      ...findings.map(
        (finding) => `- ${line(finding)} ${finding.change} Example: ${example(finding) || "the whole page"}`,
      ),
    ].join("\n");
  }

  function clear() {
    document.querySelector("[data-screen-check]")?.remove();
  }

  /** Draws a frame around the elements of one finding, or of all of them. */
  function outline(number) {
    clear();
    const layer = document.createElement("div");
    layer.dataset.screenCheck = "";
    layer.style.cssText = "position: absolute; inset: 0 auto auto 0; z-index: 2147483647; pointer-events: none;";
    elements.forEach((list, index) => {
      if (number && index + 1 !== number) return;
      for (const element of list) {
        const { left, top, width, height } = element.getBoundingClientRect();
        const frame = document.createElement("div");
        frame.style.cssText = `position: absolute; left: ${left + scrollX - 3}px; top: ${top + scrollY - 3}px; width: ${width + 6}px; height: ${height + 6}px; box-sizing: border-box; border: 2px solid #D92D20; border-radius: 4px;`;
        layer.append(frame);
      }
    });
    document.body.append(layer);
    elements[(number || 1) - 1]?.[0]?.scrollIntoView({ block: "center" });
  }

  globalThis.screenCheck = { rules: RULES, run, print, prompt, outline, clear };
  if (!globalThis.screenCheckQuiet) print(run());
})();
