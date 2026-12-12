import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const UNICODE_TO_LATEX = {
  'α': '\\alpha ',
  'β': '\\beta ',
  'γ': '\\gamma ',
  'δ': '\\delta ',
  'ε': '\\epsilon ',
  'ζ': '\\zeta ',
  'η': '\\eta ',
  'θ': '\\theta ',
  'ι': '\\iota ',
  'κ': '\\kappa ',
  'λ': '\\lambda ',
  'μ': '\\mu ',
  'ν': '\\nu ',
  'ξ': '\\xi ',
  'π': '\\pi ',
  'ρ': '\\rho ',
  'σ': '\\sigma ',
  'τ': '\\tau ',
  'υ': '\\upsilon ',
  'φ': '\\phi ',
  'χ': '\\chi ',
  'ψ': '\\psi ',
  'ω': '\\omega ',
  'Γ': '\\Gamma ',
  'Δ': '\\Delta ',
  'Θ': '\\Theta ',
  'Λ': '\\Lambda ',
  'Ξ': '\\Xi ',
  'Π': '\\Pi ',
  'Σ': '\\Sigma ',
  'Φ': '\\Phi ',
  'Ψ': '\\Psi ',
  'Ω': '\\Omega ',
  '∞': '\\infty ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '≠': '\\neq ',
  '≈': '\\approx ',
  '≡': '\\equiv ',
  '±': '\\pm ',
  '∓': '\\mp ',
  '×': '\\times ',
  '÷': '\\div ',
  '·': '\\cdot ',
  '∈': '\\in ',
  '∉': '\\notin ',
  '⊂': '\\subset ',
  '⊆': '\\subseteq ',
  '⊃': '\\supset ',
  '⊇': '\\supseteq ',
  '∪': '\\cup ',
  '∩': '\\cap ',
  '∅': '\\emptyset ',
  '→': '\\to ',
  '←': '\\leftarrow ',
  '⇒': '\\Rightarrow ',
  '⇐': '\\Leftarrow ',
  '⇔': '\\Leftrightarrow ',
  '∀': '\\forall ',
  '∃': '\\exists ',
  '∂': '\\partial ',
  '∇': '\\nabla ',
  '°': '^\\circ ',
  '−': '-',
};

function replaceUnicodeMath(str, wrapInMath = false) {
  if (!str) return '';
  let out = str;
  for (const [sym, latex] of Object.entries(UNICODE_TO_LATEX)) {
    if (out.includes(sym)) {
      out = out.split(sym).join(wrapInMath ? `$${latex.trim()}$` : latex);
    }
  }
  return out;
}

function getLocalName(node) {
  return node?.localName || (node?.nodeName ? node.nodeName.split(':').pop() : '');
}

function findDirectChild(node, localName) {
  if (!node?.childNodes) return null;
  for (let i = 0; i < node.childNodes.length; i++) {
    if (getLocalName(node.childNodes[i]) === localName) {
      return node.childNodes[i];
    }
  }
  return null;
}

function findDirectChildren(node, localName) {
  const list = [];
  if (!node?.childNodes) return list;
  for (let i = 0; i < node.childNodes.length; i++) {
    if (getLocalName(node.childNodes[i]) === localName) {
      list.push(node.childNodes[i]);
    }
  }
  return list;
}

function getXmlAttr(node, attrLocalName) {
  if (!node?.attributes) return '';
  for (let i = 0; i < node.attributes.length; i++) {
    const attr = node.attributes[i];
    if (attr.localName === attrLocalName || attr.name.split(':').pop() === attrLocalName) {
      return attr.value;
    }
  }
  return '';
}

const KNOWN_MATH_FUNCS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'lcm', 'mod',
]);

function ommlChildrenToLatex(node) {
  if (!node?.childNodes) return '';
  let out = '';
  for (let i = 0; i < node.childNodes.length; i++) {
    out += ommlToLatex(node.childNodes[i]);
  }
  return out;
}

function ommlToLatex(node) {
  if (!node) return '';
  if (node.nodeType === 3) return replaceUnicodeMath(node.nodeValue || '', false);

  const name = getLocalName(node);

  switch (name) {
    case 'oMathPara':
    case 'oMath':
    case 'e':
    case 'num':
    case 'den':
    case 'sub':
    case 'sup':
    case 'deg':
    case 'lim':
    case 'fName':
      return ommlChildrenToLatex(node);

    case 'r': {
      // Math run
      const tNode = findDirectChild(node, 't');
      if (tNode) return replaceUnicodeMath(tNode.textContent || '', false);
      return ommlChildrenToLatex(node);
    }

    case 't':
      return replaceUnicodeMath(node.textContent || '', false);

    case 'f': {
      const num = ommlToLatex(findDirectChild(node, 'num')).trim();
      const den = ommlToLatex(findDirectChild(node, 'den')).trim();
      return `\\frac{${num}}{${den}}`;
    }

    case 'sSup': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const sup = ommlToLatex(findDirectChild(node, 'sup')).trim();
      return `{${base}}^{${sup}}`;
    }

    case 'sSub': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const sub = ommlToLatex(findDirectChild(node, 'sub')).trim();
      return `{${base}}_{${sub}}`;
    }

    case 'sSubSup': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const sub = ommlToLatex(findDirectChild(node, 'sub')).trim();
      const sup = ommlToLatex(findDirectChild(node, 'sup')).trim();
      return `{${base}}_{${sub}}^{${sup}}`;
    }

    case 'sPre': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const sub = ommlToLatex(findDirectChild(node, 'sub')).trim();
      const sup = ommlToLatex(findDirectChild(node, 'sup')).trim();
      return `{}_{${sub}}^{${sup}}{${base}}`;
    }

    case 'rad': {
      const deg = ommlToLatex(findDirectChild(node, 'deg')).trim();
      const expr = ommlToLatex(findDirectChild(node, 'e')).trim();
      return deg ? `\\sqrt[${deg}]{${expr}}` : `\\sqrt{${expr}}`;
    }

    case 'nary': {
      const naryPr = findDirectChild(node, 'naryPr');
      const chrNode = naryPr ? findDirectChild(naryPr, 'chr') : null;
      const chr = getXmlAttr(chrNode, 'val') || '∫';
      const opMap = {
        '∫': '\\int',
        '∬': '\\iint',
        '∭': '\\iiint',
        '∮': '\\oint',
        '∑': '\\sum',
        '∏': '\\prod',
        '⋃': '\\bigcup',
        '⋂': '\\bigcap',
      };
      const op = opMap[chr] || '\\int';
      const sub = ommlToLatex(findDirectChild(node, 'sub')).trim();
      const sup = ommlToLatex(findDirectChild(node, 'sup')).trim();
      const expr = ommlToLatex(findDirectChild(node, 'e')).trim();
      const subStr = sub ? `_{${sub}}` : '';
      const supStr = sup ? `^{${sup}}` : '';
      return `${op}${subStr}${supStr} ${expr}`;
    }

    case 'd': {
      const dPr = findDirectChild(node, 'dPr');
      const begNode = dPr ? findDirectChild(dPr, 'begChr') : null;
      const endNode = dPr ? findDirectChild(dPr, 'endChr') : null;
      const sepNode = dPr ? findDirectChild(dPr, 'sepChr') : null;
      const begRaw = begNode ? getXmlAttr(begNode, 'val') : '(';
      const endRaw = endNode ? getXmlAttr(endNode, 'val') : ')';
      const sepRaw = sepNode ? getXmlAttr(sepNode, 'val') : '|';
      const escapeDelim = (d) => {
        if (!d) return '.';
        if (d === '{' || d === '}') return `\\${d}`;
        return d;
      };
      const elements = findDirectChildren(node, 'e').map((el) => ommlToLatex(el).trim());
      return `\\left${escapeDelim(begRaw)}${elements.join(sepRaw || ',')}\\right${escapeDelim(endRaw)}`;
    }

    case 'm': {
      const rows = findDirectChildren(node, 'mr').map((mr) =>
        findDirectChildren(mr, 'e')
          .map((cell) => ommlToLatex(cell).trim())
          .join(' & ')
      );
      return `\\begin{pmatrix}${rows.join(' \\\\ ')}\\end{pmatrix}`;
    }

    case 'func': {
      const rawName = ommlToLatex(findDirectChild(node, 'fName')).trim();
      const expr = ommlToLatex(findDirectChild(node, 'e')).trim();
      const fnName = KNOWN_MATH_FUNCS.has(rawName) ? `\\${rawName}` : rawName;
      return `${fnName} ${expr}`;
    }

    case 'limLow': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const lim = ommlToLatex(findDirectChild(node, 'lim')).trim();
      if (base === 'lim' || base === '\\lim') return `\\lim_{${lim}}`;
      return `\\underset{${lim}}{${base}}`;
    }

    case 'limUpp': {
      const base = ommlToLatex(findDirectChild(node, 'e')).trim();
      const lim = ommlToLatex(findDirectChild(node, 'lim')).trim();
      return `\\overset{${lim}}{${base}}`;
    }

    case 'bar': {
      const expr = ommlToLatex(findDirectChild(node, 'e')).trim();
      return `\\overline{${expr}}`;
    }

    case 'acc': {
      const accPr = findDirectChild(node, 'accPr');
      const chrNode = accPr ? findDirectChild(accPr, 'chr') : null;
      const chr = getXmlAttr(chrNode, 'val') || '\u0302';
      const expr = ommlToLatex(findDirectChild(node, 'e')).trim();
      const accMap = {
        '\u20d7': '\\vec',
        '\u0302': '\\hat',
        '\u0304': '\\bar',
        '\u0307': '\\dot',
        '\u0308': '\\ddot',
        '\u0303': '\\tilde',
      };
      const cmd = accMap[chr] || '\\hat';
      return `${cmd}{${expr}}`;
    }

    case 'eqArr': {
      const lines = findDirectChildren(node, 'e').map((el) => ommlToLatex(el).trim());
      return `\\begin{aligned}${lines.join(' \\\\ ')}\\end{aligned}`;
    }

    case 'box':
    case 'groupChr':
    case 'borderBox':
      return ommlToLatex(findDirectChild(node, 'e'));

    case 'rPr':
    case 'ctrlPr':
    case 'fPr':
    case 'radPr':
    case 'naryPr':
    case 'dPr':
    case 'mPr':
    case 'sSupPr':
    case 'sSubPr':
    case 'sSubSupPr':
    case 'funcPr':
    case 'barPr':
    case 'accPr':
      return '';

    default:
      return ommlChildrenToLatex(node);
  }
}

function extractWordRunText(runNode) {
  let text = '';
  let vertAlign = '';
  const rPr = findDirectChild(runNode, 'rPr');
  if (rPr) {
    const vaNode = findDirectChild(rPr, 'vertAlign');
    if (vaNode) vertAlign = getXmlAttr(vaNode, 'val');
  }

  for (let i = 0; i < runNode.childNodes.length; i++) {
    const child = runNode.childNodes[i];
    const name = getLocalName(child);
    if (name === 't' || name === 'delText') {
      text += child.textContent || '';
    } else if (name === 'tab') {
      text += ' ';
    } else if (name === 'br' || name === 'cr') {
      text += '\n';
    } else if (name === 'sym') {
      const charAttr = getXmlAttr(child, 'char');
      if (charAttr) {
        const code = parseInt(charAttr, 16);
        if (!Number.isNaN(code)) text += String.fromCharCode(code);
      }
    }
  }

  if (!text) return '';
  if (vertAlign === 'superscript') return `$^{${text}}$`;
  if (vertAlign === 'subscript') return `$_{${text}}$`;
  return replaceUnicodeMath(text, true);
}

function extractWordParagraphText(pNode) {
  let out = '';
  const walk = (node) => {
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      const name = getLocalName(child);
      if (name === 'r') {
        out += extractWordRunText(child);
      } else if (name === 'oMathPara') {
        const latex = ommlChildrenToLatex(child).trim();
        if (latex) out += ` $$${latex}$$ `;
      } else if (name === 'oMath') {
        const latex = ommlToLatex(child).trim();
        if (latex) out += ` $${latex}$ `;
      } else if (name === 'hyperlink' || name === 'ins' || name === 'smartTag' || name === 'sdt' || name === 'sdtContent') {
        walk(child);
      }
    }
  };
  walk(pNode);
  // Merge adjacent inline math blocks like `$^{2}$`? No, keep separate, just normalize spaces
  return out.replace(/[ \t]+/g, ' ').replace(/\$\s+\$/g, '$ $').trim();
}

export async function extractDocxText(file) {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid .docx file: word/document.xml not found.');
  }

  const xmlText = await docFile.async('text');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  const body = xmlDoc.getElementsByTagNameNS('*', 'body')[0] || xmlDoc.documentElement;

  const lines = [];
  for (let i = 0; i < body.childNodes.length; i++) {
    const child = body.childNodes[i];
    const name = getLocalName(child);
    if (name === 'p') {
      const line = extractWordParagraphText(child);
      if (line) lines.push(line);
    } else if (name === 'tbl') {
      const rows = findDirectChildren(child, 'tr');
      for (const tr of rows) {
        const cells = findDirectChildren(tr, 'tc');
        const cellTexts = cells
          .map((tc) =>
            findDirectChildren(tc, 'p')
              .map(extractWordParagraphText)
              .filter(Boolean)
              .join(' ')
          )
          .filter(Boolean);
        if (cellTexts.length > 0) {
          lines.push(cellTexts.join('   '));
        }
      }
    }
  }

  return lines.join('\n');
}

export async function extractPdfText(file) {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  const pageTexts = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    // Group text items into visual lines using Y-coordinate
    const linesMap = [];
    for (const item of content.items) {
      if (!item.str) continue;
      const x = item.transform?.[4] ?? 0;
      const y = item.transform?.[5] ?? 0;

      let line = linesMap.find((l) => Math.abs(l.y - y) <= 3);
      if (!line) {
        line = { y, items: [] };
        linesMap.push(line);
      }
      line.items.push({ x, width: item.width || 0, str: item.str });
    }

    // Top-to-bottom on page (higher Y is higher on PDF page)
    linesMap.sort((a, b) => b.y - a.y);

    const pageLines = linesMap
      .map((line) => {
        line.items.sort((a, b) => a.x - b.x);
        let text = '';
        let prevEnd = null;
        for (const it of line.items) {
          if (prevEnd !== null && it.x - prevEnd > 2 && !text.endsWith(' ') && !it.str.startsWith(' ')) {
            text += ' ';
          }
          text += it.str;
          prevEnd = it.x + it.width;
        }
        return replaceUnicodeMath(text.trim(), true);
      })
      .filter(Boolean);

    if (pageLines.length > 0) {
      pageTexts.push(pageLines.join('\n'));
    }
  }

  return pageTexts.join('\n\n');
}

export async function extractTextFromDocument(file) {
  if (!file) throw new Error('No file provided.');
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.docx')) {
    return extractDocxText(file);
  }
  if (lower.endsWith('.pdf')) {
    return extractPdfText(file);
  }
  if (lower.endsWith('.txt')) {
    return file.text();
  }
  throw new Error('Unsupported file format. Please upload a .docx or .pdf file.');
}

/**
 * Deterministically parses extracted text into structured MCQ question objects
 * without calling any AI API.
 */
export function parseQuestionsFromText(rawText = '') {
  const normalized = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();

  if (!normalized) return [];

  // Split blocks when a line starts with Q1., Q.1, Question 1, or 1. / 1)
  // Guard against splitting on option numbers like (1) or standalone 1. inside an option block.
  const lines = normalized.split('\n');
  const blocks = [];
  let current = null;

  const qStartRegex = /^(?:Q(?:uestion)?\.?\s*(\d{1,3})[.):\-\s]+|(\d{1,3})[.)]\s+)(.*)$/i;
  const optionLineStartRegex = /^(?:\(?[A-Da-d]\)|\(?[A-Da-d]\.)\s+/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (current) current.lines.push('');
      continue;
    }

    const qMatch = !optionLineStartRegex.test(line) ? line.match(qStartRegex) : null;
    const isLikelyQuestionStart =
      qMatch &&
      // Avoid treating "(1) ..." or "1) option" after question text as new question if options already started with (1)-(4)
      !(current && current.sawNumericOption && qMatch[2] && Number(qMatch[2]) <= 4);

    if (isLikelyQuestionStart) {
      if (current) blocks.push(current);
      const qNum = qMatch[1] || qMatch[2];
      current = {
        label: `Q${qNum}`,
        lines: qMatch[3] ? [qMatch[3].trim()] : [],
        sawNumericOption: false,
      };
    } else {
      if (!current) {
        current = { label: 'Q1', lines: [], sawNumericOption: false };
      }
      if (/^\([1-4]\)\s+/.test(line)) current.sawNumericOption = true;
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  return blocks
    .map((block, idx) => parseSingleQuestionBlock(block.lines.join('\n'), block.label || `Q${idx + 1}`))
    .filter((q) => q.questionText || q.options.some((o) => o.text));
}

function parseSingleQuestionBlock(blockText, label) {
  let working = blockText.trim();

  // 1. Extract Explanation / Solution tail if present
  let explanationText = '';
  const solMatch = working.match(/(?:^|\n)\s*(?:Explanation|Solution|Sol\.?|Hint)\s*[:\-]\s*([\s\S]+)$/i);
  if (solMatch) {
    explanationText = solMatch[1].trim();
    working = working.slice(0, solMatch.index).trim();
  }

  // 2. Extract Answer line if present (either before or inside solution)
  let correctIndex = 0;
  let foundAnswer = false;
  const ansRegex = /(?:^|\n)\s*(?:Correct\s+Answer|Answer|Ans\.?|Key)\s*[:\-]?\s*\(?([A-Da-d1-4])\)?(?:\s|$|\.)/i;
  const ansMatch = working.match(ansRegex) || explanationText.match(ansRegex);
  if (ansMatch) {
    const token = ansMatch[1].toUpperCase();
    const map = { A: 0, B: 1, C: 2, D: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
    if (map[token] !== undefined) {
      correctIndex = map[token];
      foundAnswer = true;
    }
    working = working.replace(ansRegex, '\n').trim();
  }

  // 3. Extract options A-D (or a-d) from working text
  // Supports inline `(A) ... (B) ...` and multi-line `(A) ...\n(B) ...` or `A) ...` or `A. ...`
  const optPattern = /(?:^|\s)\(?([A-Da-d])([.)])\s+/g;
  const matches = [];
  let m;
  while ((m = optPattern.exec(working)) !== null) {
    matches.push({
      letter: m[1].toUpperCase(),
      delim: m[2],
      matchStart: m.index,
      contentStart: m.index + m[0].length,
    });
  }

  // Find a sequential A, B, C, D chain among matches
  let chain = [];
  for (let i = 0; i < matches.length; i++) {
    if (matches[i].letter === 'A') {
      const candidate = [matches[i]];
      const expected = ['B', 'C', 'D'];
      let nextIdx = 0;
      for (let j = i + 1; j < matches.length && nextIdx < expected.length; j++) {
        if (matches[j].letter === expected[nextIdx]) {
          candidate.push(matches[j]);
          nextIdx++;
        }
      }
      if (candidate.length >= 2) {
        chain = candidate;
        break;
      }
    }
  }

  // Fallback: check for parenthesized numeric options (1) ... (2) ... (3) ... (4) ...
  if (chain.length < 2) {
    const numPattern = /(?:^|\s)\(([1-4])\)\s+/g;
    const numMatches = [];
    let nm;
    while ((nm = numPattern.exec(working)) !== null) {
      numMatches.push({
        num: nm[1],
        matchStart: nm.index,
        contentStart: nm.index + nm[0].length,
      });
    }
    for (let i = 0; i < numMatches.length; i++) {
      if (numMatches[i].num === '1') {
        const candidate = [numMatches[i]];
        const expected = ['2', '3', '4'];
        let nextIdx = 0;
        for (let j = i + 1; j < numMatches.length && nextIdx < expected.length; j++) {
          if (numMatches[j].num === expected[nextIdx]) {
            candidate.push(numMatches[j]);
            nextIdx++;
          }
        }
        if (candidate.length >= 2) {
          chain = candidate;
          break;
        }
      }
    }
  }

  let questionText = working;
  const optionTexts = ['', '', '', ''];

  if (chain.length >= 2) {
    questionText = working.slice(0, chain[0].matchStart).trim();
    for (let k = 0; k < chain.length && k < 4; k++) {
      const start = chain[k].contentStart;
      const end = k + 1 < chain.length ? chain[k + 1].matchStart : working.length;
      optionTexts[k] = working.slice(start, end).trim();
    }
  }

  const options = optionTexts.map((txt, idx) => ({
    text: txt,
    imageURL: '',
    isCorrect: foundAnswer ? idx === correctIndex : idx === 0,
  }));

  return {
    label,
    questionText,
    options,
    explanationText,
    foundAnswer,
  };
}
