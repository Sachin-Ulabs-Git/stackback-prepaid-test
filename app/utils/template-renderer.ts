/**
 * Simple template rendering engine for portal templates
 * Supports:
 * - Variable substitution: {{variable}} or {{object.property}}
 * - Loops: {{#each array}}...{{/each}}
 * - Conditionals: {{#if condition}}...{{/if}}
 * - Else: {{#if condition}}...{{else}}...{{/if}}
 */

export function renderTemplate(template: string, data: any): string {
  let result = template;

  // Process loops first ({{#each array}}...{{/each}})
  result = processLoops(result, data);

  // Process conditionals ({{#if condition}}...{{/if}})
  result = processConditionals(result, data);

  // Process simple variable substitution ({{variable}})
  result = processVariables(result, data);

  return result;
}

/**
 * Process {{#each array}}...{{/each}} loops
 * Handles nested loops by counting opening/closing tags
 */
function processLoops(template: string, data: any): string {
  let result = template;
  let match;
  const loopStartRegex = /\{\{#each\s+(\w+)\}\}/;

  // Process loops from innermost to outermost by finding matches
  while ((match = loopStartRegex.exec(result)) !== null) {
    const arrayName = match[1];
    const startPos = match.index;
    const startTagEnd = startPos + match[0].length;

    // Find matching closing tag by counting nested loops
    let depth = 1;
    let pos = startTagEnd;
    let endPos = -1;

    while (pos < result.length && depth > 0) {
      const remainingText = result.substring(pos);
      const nextOpen = remainingText.search(/\{\{#each\s+\w+\}\}/);
      const nextClose = remainingText.search(/\{\{\/each\}\}/);

      if (nextClose === -1) {
        console.error(`Template error: Unclosed {{#each ${arrayName}}}`);
        break;
      }

      if (nextOpen !== -1 && nextOpen < nextClose) {
        // Found nested opening tag
        depth++;
        pos += nextOpen + remainingText.match(/\{\{#each\s+\w+\}\}/)![0].length;
      } else {
        // Found closing tag
        depth--;
        if (depth === 0) {
          endPos = pos + nextClose;
        } else {
          pos += nextClose + '{{/each}}'.length;
        }
      }
    }

    if (endPos === -1) {
      console.error(`Template error: Could not find closing {{/each}} for ${arrayName}`);
      break;
    }

    // Extract loop body
    const loopBody = result.substring(startTagEnd, endPos);
    const fullMatch = result.substring(startPos, endPos + '{{/each}}'.length);

    // Process the loop
    const array = getNestedValue(data, arrayName);

    if (!Array.isArray(array)) {
      console.warn(`Template warning: ${arrayName} is not an array`);
      result = result.replace(fullMatch, '');
      continue;
    }

    const rendered = array.map((item, index) => {
      const loopContext = {
        ...data,
        this: item,
        index: index,
        first: index === 0,
        last: index === array.length - 1,
        ...(typeof item === 'object' ? item : { value: item })
      };

      // Recursively process the loop body
      let processed = loopBody;
      processed = processLoops(processed, loopContext);
      processed = processConditionals(processed, loopContext);
      processed = processVariables(processed, loopContext);
      return processed;
    }).join('');

    result = result.replace(fullMatch, rendered);
  }

  return result;
}

/**
 * Process {{#if condition}}...{{/if}} conditionals
 */
function processConditionals(template: string, data: any): string {
  const conditionalRegex = /\{\{#if\s+([\w.]+)\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;

  return template.replace(conditionalRegex, (match, condition, trueBlock, falseBlock) => {
    const value = getNestedValue(data, condition);
    const isTruthy = Boolean(value);

    if (isTruthy) {
      return trueBlock;
    } else if (falseBlock) {
      return falseBlock;
    }

    return '';
  });
}

/**
 * Process {{variable}} or {{object.property}} variable substitution
 */
function processVariables(template: string, data: any): string {
  const variableRegex = /\{\{([\w.]+)\}\}/g;

  return template.replace(variableRegex, (match, path) => {
    const value = getNestedValue(data, path);

    // Handle different value types
    if (value === null || value === undefined) {
      return '';
    }

    if (typeof value === 'object') {
      // Don't render objects as [object Object]
      return JSON.stringify(value);
    }

    return String(value);
  });
}

/**
 * Get nested value from object using dot notation
 * Example: getNestedValue({customer: {name: 'John'}}, 'customer.name') => 'John'
 */
function getNestedValue(obj: any, path: string): any {
  if (!path) return obj;

  const parts = path.split('.');
  let current = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }
    current = current[part];
  }

  return current;
}

/**
 * Helper function to escape HTML special characters
 */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };

  return text.replace(/[&<>"']/g, (char) => map[char] || char);
}

/**
 * Helper to safely render user-provided content
 */
export function renderSafe(template: string, data: any): string {
  // Escape all string values in data to prevent XSS
  const safeData = deepEscapeStrings(data);
  return renderTemplate(template, safeData);
}

function deepEscapeStrings(obj: any): any {
  if (typeof obj === 'string') {
    return escapeHtml(obj);
  }

  if (Array.isArray(obj)) {
    return obj.map(deepEscapeStrings);
  }

  if (obj && typeof obj === 'object') {
    const escaped: any = {};
    for (const [key, value] of Object.entries(obj)) {
      escaped[key] = deepEscapeStrings(value);
    }
    return escaped;
  }

  return obj;
}
