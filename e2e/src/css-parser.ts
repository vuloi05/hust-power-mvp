export interface CssRuleEntry {
  selector: string;
  declarations: string;
}

function stripCssComments(css: string): string {
  let out = "";
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i] ?? "";
    const next = css[i + 1] ?? "";
    if (!inDouble && ch === "'" && css[i - 1] !== "\\") {
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (!inSingle && ch === '"' && css[i - 1] !== "\\") {
      inDouble = !inDouble;
      out += ch;
      continue;
    }
    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      const closeIdx = css.indexOf("*/", i + 2);
      if (closeIdx === -1) {
        break;
      }
      i = closeIdx + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function findMatchingBrace(text: string, openIndex: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    if (!inDouble && ch === "'" && text[i - 1] !== "\\") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"' && text[i - 1] !== "\\") {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) {
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function splitTopLevelCommaList(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? "";
    if (!inDouble && ch === "'" && input[i - 1] !== "\\") {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (!inSingle && ch === '"' && input[i - 1] !== "\\") {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "(") {
        parenDepth += 1;
      } else if (ch === ")" && parenDepth > 0) {
        parenDepth -= 1;
      } else if (ch === "[") {
        bracketDepth += 1;
      } else if (ch === "]" && bracketDepth > 0) {
        bracketDepth -= 1;
      } else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
        parts.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }

  parts.push(current.trim());
  return parts;
}

function splitTopLevelSelectors(selectorList: string): string[] {
  return splitTopLevelCommaList(selectorList).filter((part) => part.length > 0);
}

const DESKTOP_MIN_WIDTH_PX = 768;
const DESKTOP_STRICT_LOWER_PX = 767;
const PX_PER_EM = 16;

function toPixels(value: string, unit: string): number {
  const numeric = Number.parseFloat(value);
  if (!Number.isFinite(numeric)) {
    return Number.NaN;
  }
  const normalizedUnit = unit.toLowerCase();
  if (normalizedUnit === "em" || normalizedUnit === "rem") {
    return numeric * PX_PER_EM;
  }
  return numeric;
}

function isSingleDesktopBreakpointBranch(branch: string): boolean {
  const normalized = branch.trim();
  if (normalized.length === 0) {
    return false;
  }

  // Reject negated queries, intra-branch OR combinators, and any upper width bound
  // (such as tablet-only ranges) so desktop checks only pass for unbounded breakpoints >= 768px.
  if (/\b(?:not|or)\b/i.test(normalized)) {
    return false;
  }
  if (/\bmax-(?:device-)?width\s*:/i.test(normalized)) {
    return false;
  }
  if (/\b(?:device-)?width\s*<=?/i.test(normalized)) {
    return false;
  }
  if (/>=?\s*(?:device-)?width\b/i.test(normalized)) {
    return false;
  }

  for (const match of normalized.matchAll(
    /\bmin-(?:device-)?width\s*:\s*(\d+(?:\.\d+)?)\s*(px|em|rem)\b/gi,
  )) {
    const px = toPixels(match[1] ?? "", match[2] ?? "");
    if (px >= DESKTOP_MIN_WIDTH_PX) {
      return true;
    }
  }

  for (const match of normalized.matchAll(
    /\b(?:device-)?width\s*(>=|>)\s*(\d+(?:\.\d+)?)\s*(px|em|rem)\b/gi,
  )) {
    const op = match[1] ?? "";
    const px = toPixels(match[2] ?? "", match[3] ?? "");
    if (op === ">=" ? px >= DESKTOP_MIN_WIDTH_PX : px >= DESKTOP_STRICT_LOWER_PX) {
      return true;
    }
  }

  for (const match of normalized.matchAll(
    /(\d+(?:\.\d+)?)\s*(px|em|rem)\s*(<=|<)\s*(?:device-)?width\b/gi,
  )) {
    const px = toPixels(match[1] ?? "", match[2] ?? "");
    const op = match[3] ?? "";
    if (op === "<=" ? px >= DESKTOP_MIN_WIDTH_PX : px >= DESKTOP_STRICT_LOWER_PX) {
      return true;
    }
  }

  return false;
}

export function isDesktopBreakpointMediaPrelude(prelude: string): boolean {
  const normalized = prelude.trim();
  if (normalized.length === 0) {
    return false;
  }
  const branches = splitTopLevelCommaList(normalized);
  return branches.length > 0 && branches.every(isSingleDesktopBreakpointBranch);
}

export function extractMediaBlocks(
  css: string,
  conditionPattern: RegExp | ((prelude: string) => boolean),
): string[] {
  const cleaned = stripCssComments(css);
  const matchesCondition =
    typeof conditionPattern === "function"
      ? conditionPattern
      : (prelude: string) => conditionPattern.test(prelude);
  const blocks: string[] = [];
  let cursor = 0;

  while (cursor < cleaned.length) {
    const atIdx = cleaned.indexOf("@media", cursor);
    if (atIdx === -1) {
      break;
    }
    const prev = cleaned[atIdx - 1] ?? "";
    const next = cleaned[atIdx + 6] ?? "";
    if (/[A-Za-z0-9_-]/.test(prev) || /[A-Za-z0-9_-]/.test(next)) {
      cursor = atIdx + 6;
      continue;
    }
    const openBrace = cleaned.indexOf("{", atIdx);
    if (openBrace === -1) {
      break;
    }
    const closeBrace = findMatchingBrace(cleaned, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const prelude = cleaned.slice(atIdx + 6, openBrace).trim();
    const body = cleaned.slice(openBrace + 1, closeBrace);
    if (matchesCondition(prelude)) {
      blocks.push(body);
    }
    cursor = closeBrace + 1;
  }

  return blocks;
}

export function parseCssRules(cssBlock: string): CssRuleEntry[] {
  const cleaned = stripCssComments(cssBlock);
  const rules: CssRuleEntry[] = [];
  let cursor = 0;

  while (cursor < cleaned.length) {
    while (cursor < cleaned.length && /\s/.test(cleaned[cursor] ?? "")) {
      cursor += 1;
    }
    if (cursor >= cleaned.length) {
      break;
    }
    if (cleaned[cursor] === "@") {
      const openBrace = cleaned.indexOf("{", cursor);
      const semicolon = cleaned.indexOf(";", cursor);
      if (semicolon !== -1 && (openBrace === -1 || semicolon < openBrace)) {
        cursor = semicolon + 1;
        continue;
      }
      if (openBrace === -1) {
        break;
      }
      const closeBrace = findMatchingBrace(cleaned, openBrace);
      if (closeBrace === -1) {
        break;
      }
      cursor = closeBrace + 1;
      continue;
    }

    const openBrace = cleaned.indexOf("{", cursor);
    if (openBrace === -1) {
      break;
    }
    const closeBrace = findMatchingBrace(cleaned, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const selector = cleaned.slice(cursor, openBrace).trim();
    const declarations = cleaned.slice(openBrace + 1, closeBrace).trim();
    if (selector.length > 0) {
      rules.push({ selector, declarations });
    }
    cursor = closeBrace + 1;
  }

  return rules;
}

export function hasButtonNoUnderlineRule(css: string): boolean {
  const rules = parseCssRules(css);
  const buttonSelectorPattern = /(?:^|[\s>+~])(?:a)?\.pl-btn$/;
  const noUnderlinePattern = /text-decoration(?:-line)?\s*:\s*none\b/i;

  for (const rule of rules) {
    if (!noUnderlinePattern.test(rule.declarations)) {
      continue;
    }
    const selectors = splitTopLevelSelectors(rule.selector);
    if (selectors.some((sel) => buttonSelectorPattern.test(sel))) {
      return true;
    }
  }
  return false;
}

export function hasDesktopHiddenSelectorRule(css: string, className: string): boolean {
  const mediaBlocks = extractMediaBlocks(css, isDesktopBreakpointMediaPrelude);
  const escapedClass = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const selectorPattern = new RegExp(`(?:^|[\\s>+~])\\.${escapedClass}(?=$|[\\s.:#\\[>+~])`);
  const displayNonePattern = /display\s*:\s*none\b/i;

  for (const block of mediaBlocks) {
    const rules = parseCssRules(block);
    for (const rule of rules) {
      if (!displayNonePattern.test(rule.declarations)) {
        continue;
      }
      const selectors = splitTopLevelSelectors(rule.selector);
      if (selectors.some((sel) => selectorPattern.test(sel))) {
        return true;
      }
    }
  }
  return false;
}
