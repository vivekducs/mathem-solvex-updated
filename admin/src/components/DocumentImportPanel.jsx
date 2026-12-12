import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FileUp, FileText, ChevronDown, ChevronUp, CheckCircle2, ArrowRight, RefreshCw } from 'lucide-react';
import { extractTextFromDocument, parseQuestionsFromText } from '../utils/documentExtractor';
import styles from './DocumentImportPanel.module.css';

const DocumentImportPanel = ({ onApplyQuestion }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [parsedQuestions, setParsedQuestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExtracting(true);
    setFileName(file.name);
    try {
      const text = await extractTextFromDocument(file);
      setRawText(text);
      const questions = parseQuestionsFromText(text);
      setParsedQuestions(questions);
      setActiveIndex(0);
      if (questions.length > 0) {
        toast.success(`Extracted ${questions.length} question(s) from ${file.name}`);
      } else {
        toast.error('Text extracted, but no structured questions were detected. You can edit the text below and re-parse.');
      }
    } catch (err) {
      console.error('Document extraction error:', err);
      toast.error(err.message || 'Failed to read document.');
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const handleReparse = () => {
    const questions = parseQuestionsFromText(rawText);
    setParsedQuestions(questions);
    setActiveIndex(0);
    if (questions.length > 0) {
      toast.success(`Parsed ${questions.length} question(s).`);
    } else {
      toast.error('No questions matched. Ensure questions use Q1./1. and options use (A)-(D) or A)-D).');
    }
  };

  const applySelected = (idx = activeIndex) => {
    const item = parsedQuestions[idx];
    if (!item) return;
    onApplyQuestion(item);
    toast.success(`Loaded ${item.label || `Question ${idx + 1}`} into editor!`);
  };

  const applyNext = () => {
    if (parsedQuestions.length === 0) return;
    const nextIdx = (activeIndex + 1) % parsedQuestions.length;
    setActiveIndex(nextIdx);
    applySelected(nextIdx);
  };

  return (
    <div className={styles.wrapper}>
      <button
        type="button"
        className={styles.toggleHeader}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
      >
        <div className={styles.headerLeft}>
          <FileText size={18} />
          <div>
            <strong>Import from Word (.docx) or PDF (No AI)</strong>
            <span>Extracts text, Word equations (LaTeX), options A–D, and answers locally</span>
          </div>
        </div>
        {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {isOpen && (
        <div className={styles.body}>
          <div className={styles.uploadRow}>
            <label className={styles.uploadBtn}>
              <FileUp size={16} />
              <span>{extracting ? 'Extracting…' : 'Upload .docx or .pdf'}</span>
              <input
                type="file"
                accept=".docx,.pdf,.txt"
                onChange={handleFileUpload}
                disabled={extracting}
                hidden
              />
            </label>
            {fileName && <span className={styles.fileChip}>{fileName}</span>}
          </div>

          <div className={styles.rawSection}>
            <div className={styles.rawHeader}>
              <label htmlFor="doc-raw-text">Extracted / Pasted Text (editable before parsing)</label>
              <button
                type="button"
                className={styles.reparseBtn}
                onClick={handleReparse}
                disabled={!rawText.trim()}
              >
                <RefreshCw size={14} /> Parse Text
              </button>
            </div>
            <textarea
              id="doc-raw-text"
              rows={5}
              className={styles.rawTextarea}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Upload a .docx/.pdf or paste text like:\nQ1. Find $\\int x^2 dx$:\n(A) $x^3/3 + C$  (B) $2x$  (C) $x^2$  (D) $0$\nAnswer: A'}
            />
          </div>

          {parsedQuestions.length > 0 && (
            <div className={styles.parsedBox}>
              <div className={styles.parsedHeader}>
                <span>
                  Detected <strong>{parsedQuestions.length}</strong> question(s)
                </span>
                <div className={styles.parsedNav}>
                  <select
                    value={activeIndex}
                    onChange={(e) => setActiveIndex(Number(e.target.value))}
                    className={styles.questionSelect}
                    aria-label="Select extracted question"
                  >
                    {parsedQuestions.map((q, idx) => (
                      <option key={idx} value={idx}>
                        {q.label}: {(q.questionText || '').slice(0, 55)}…
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={styles.applyBtn}
                    onClick={() => applySelected(activeIndex)}
                  >
                    <CheckCircle2 size={15} /> Load into Form
                  </button>
                  {parsedQuestions.length > 1 && (
                    <button
                      type="button"
                      className={styles.nextBtn}
                      onClick={applyNext}
                      title="Advance to next extracted question and load it"
                    >
                      Next <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </div>

              {parsedQuestions[activeIndex] && (
                <div className={styles.previewSummary}>
                  <p>
                    <strong>Question:</strong> {parsedQuestions[activeIndex].questionText || '(empty)'}
                  </p>
                  <div className={styles.optSummaryGrid}>
                    {parsedQuestions[activeIndex].options.map((opt, idx) => (
                      <div
                        key={idx}
                        className={`${styles.optSummaryItem} ${opt.isCorrect ? styles.optCorrect : ''}`}
                      >
                        <strong>{String.fromCharCode(65 + idx)}:</strong> {opt.text || '—'}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DocumentImportPanel;
