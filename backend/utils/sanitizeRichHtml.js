const sanitizeHtml = require('sanitize-html');

/**
 * Sanitizes rich-text HTML (posts, questions, explanations, options) while
 * preserving TipTap formatting, YouTube embeds, images, tables, and LaTeX math
 * expressions (including raw `$x < 5$` inequalities).
 */
const MATH_REGEX = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^\n$]+?\$)/g;
const DANGEROUS_IN_MATH_REGEX = /<\s*\/?\s*(script|iframe|object|embed|svg|style|img|link|meta|form)\b|on[a-z]+\s*=|javascript:/gi;

const ALLOWED_TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  'img', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'span', 'div', 'u', 's', 'mark', 'sub', 'sup',
  'iframe', 'figure', 'figcaption',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col',
  'pre', 'code', 'hr', 'br', 'input', 'label',
];

const ALLOWED_ATTRIBUTES = {
  ...sanitizeHtml.defaults.allowedAttributes,
  '*': ['class', 'style'],
  a: ['href', 'name', 'target', 'rel'],
  img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'decoding'],
  span: ['class', 'style', 'data-latex'],
  div: ['class', 'style', 'data-latex', 'data-meta-category'],
  iframe: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'title', 'loading'],
  th: ['colspan', 'rowspan', 'scope', 'style'],
  td: ['colspan', 'rowspan', 'style'],
  ul: ['data-type', 'class'],
  li: ['data-type', 'data-checked', 'class'],
  input: ['type', 'checked', 'disabled'],
};

function sanitizeRichHtml(input) {
  if (typeof input !== 'string' || !input) return input;

  // Protect raw LaTeX delimiters so `<` / `>` math inequalities are not escaped to `&lt;`/`&gt;`
  const mathPlaceholders = [];
  const protectedInput = input.replace(MATH_REGEX, (match) => {
    const cleanedMath = match.replace(DANGEROUS_IN_MATH_REGEX, '');
    const token = `__MATH_PROTECTED_${mathPlaceholders.length}__`;
    mathPlaceholders.push(cleanedMath);
    return token;
  });

  const sanitized = sanitizeHtml(protectedInput, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data'],
    },
    allowedIframeHostnames: [
      'www.youtube.com',
      'youtube.com',
      'www.youtube-nocookie.com',
      'player.vimeo.com',
    ],
    allowProtocolRelative: false,
  });

  return sanitized.replace(/__MATH_PROTECTED_(\d+)__/g, (_, idx) => {
    return mathPlaceholders[Number(idx)] ?? '';
  });
}

module.exports = sanitizeRichHtml;
