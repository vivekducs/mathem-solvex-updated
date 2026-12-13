import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  FileUp,
  FileText,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Layers,
  UploadCloud,
} from 'lucide-react';
import api from '../api';
import { extractTextFromDocument, parseQuestionsFromText } from '../utils/documentExtractor';
import styles from './DocumentImportPanel.module.css';

const normalizeBatchItem = (q, defaultMetadata) => ({
  ...q,
  topic: q.topic || defaultMetadata?.topic || '',
  difficulty: q.difficulty || defaultMetadata?.difficulty || 'Medium',
  selected: true,
});

const isItemReady = (item, batchMeta) => {
  const hasExam = Boolean((item.exam || batchMeta.exam || '').trim());
  const hasSubject = Boolean((item.subject || batchMeta.subject || '').trim());
  const hasTopic = Boolean((item.topic || batchMeta.topic || '').trim());
  const hasText = Boolean((item.questionText || '').trim());
  const validOpts = Array.isArray(item.options)
    ? item.options.filter((o) => Boolean((o?.text || '').trim()))
    : [];
  const hasCorrect = validOpts.some((o) => o.isCorrect);
  return hasExam && hasSubject && hasTopic && hasText && validOpts.length >= 2 && hasCorrect;
};

const DocumentImportPanel = ({ onApplyQuestion, defaultMetadata = {} }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [parsedQuestions, setParsedQuestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [showBatchReview, setShowBatchReview] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchMeta, setBatchMeta] = useState({
    exam: defaultMetadata.exam || '',
    subject: defaultMetadata.subject || '',
    topic: defaultMetadata.topic || '',
    year: defaultMetadata.year || new Date().getFullYear(),
    difficulty: defaultMetadata.difficulty || 'Medium',
    questionType: defaultMetadata.questionType || 'PYQ',
  });

  useEffect(() => {
    setBatchMeta((prev) => ({
      exam: prev.exam || defaultMetadata.exam || '',
      subject: prev.subject || defaultMetadata.subject || '',
      topic: prev.topic || defaultMetadata.topic || '',
      year: prev.year || defaultMetadata.year || new Date().getFullYear(),
      difficulty: prev.difficulty || defaultMetadata.difficulty || 'Medium',
      questionType: prev.questionType || defaultMetadata.questionType || 'PYQ',
    }));
  }, [defaultMetadata]);

  const setQueueFromParsed = (questions) => {
    const normalized = questions.map((q) => normalizeBatchItem(q, batchMeta));
    setParsedQuestions(normalized);
    setActiveIndex(0);
    if (normalized.length > 1) {
      setShowBatchReview(true);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExtracting(true);
    setFileName(file.name);
    try {
      const text = await extractTextFromDocument(file);
      setRawText(text);
      const questions = parseQuestionsFromText(text);
      setQueueFromParsed(questions);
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
    setQueueFromParsed(questions);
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

  const updateBatchItem = (idx, updater) => {
    setParsedQuestions((prev) =>
      prev.map((item, i) => (i === idx ? updater(item) : item))
    );
  };

  const selectedReadyCount = parsedQuestions.filter(
    (q) => q.selected && isItemReady(q, batchMeta)
  ).length;

  const handleBatchSave = async () => {
    const selectedItems = parsedQuestions.filter((q) => q.selected);
    if (selectedItems.length === 0) {
      toast.error('Select at least one question to save.');
      return;
    }

    const readyItems = selectedItems.filter((q) => isItemReady(q, batchMeta));
    if (readyItems.length === 0) {
      toast.error('Selected questions need Exam, Subject, Topic, Question Text, >= 2 options, and a marked Correct Answer.');
      return;
    }

    setBatchSaving(true);
    try {
      const res = await api.post('/questions/bulk', {
        defaults: batchMeta,
        questions: readyItems.map((item) => ({
          questionText: item.questionText,
          explanationText: item.explanationText,
          options: item.options,
          topic: item.topic || batchMeta.topic,
          difficulty: item.difficulty || batchMeta.difficulty,
        })),
      });

      const insertedCount = res.data?.insertedCount || readyItems.length;
      toast.success(res.data?.message || `Imported ${insertedCount} question(s)!`);

      const readySet = new Set(readyItems);
      setParsedQuestions((prev) => prev.filter((item) => !readySet.has(item)));
      setActiveIndex(0);
    } catch (err) {
      console.error('Batch save error:', err);
      toast.error(err.response?.data?.message || 'Batch import failed.');
    } finally {
      setBatchSaving(false);
    }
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
            <span>Extracts text, Word equations (LaTeX), options A–D, and supports batch review &amp; save</span>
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
                        {q.label || `Q${idx + 1}`}: {(q.questionText || '').slice(0, 55)}…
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
                  <button
                    type="button"
                    className={`${styles.nextBtn} ${showBatchReview ? styles.batchToggleActive : ''}`}
                    onClick={() => setShowBatchReview((v) => !v)}
                  >
                    <Layers size={14} /> {showBatchReview ? 'Hide Batch Queue' : 'Batch Review All'}
                  </button>
                </div>
              </div>

              {!showBatchReview && parsedQuestions[activeIndex] && (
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

              {showBatchReview && (
                <div className={styles.batchSection}>
                  <div className={styles.batchDefaultsRow}>
                    <input
                      type="text"
                      placeholder="Exam (e.g. NIMCET)"
                      value={batchMeta.exam}
                      onChange={(e) => setBatchMeta((p) => ({ ...p, exam: e.target.value }))}
                      className={styles.batchInput}
                    />
                    <input
                      type="text"
                      placeholder="Subject (e.g. Mathematics)"
                      value={batchMeta.subject}
                      onChange={(e) => setBatchMeta((p) => ({ ...p, subject: e.target.value }))}
                      className={styles.batchInput}
                    />
                    <input
                      type="text"
                      placeholder="Default Topic"
                      value={batchMeta.topic}
                      onChange={(e) => setBatchMeta((p) => ({ ...p, topic: e.target.value }))}
                      className={styles.batchInput}
                    />
                    <input
                      type="number"
                      placeholder="Year"
                      value={batchMeta.year}
                      onChange={(e) => setBatchMeta((p) => ({ ...p, year: e.target.value }))}
                      className={styles.batchYearInput}
                    />
                    <button
                      type="button"
                      onClick={handleBatchSave}
                      disabled={batchSaving || selectedReadyCount === 0}
                      className={styles.batchSaveBtn}
                    >
                      <UploadCloud size={15} />
                      {batchSaving
                        ? 'Importing...'
                        : `Save Selected (${selectedReadyCount})`}
                    </button>
                  </div>

                  <div className={styles.batchList}>
                    {parsedQuestions.map((item, idx) => {
                      const ready = isItemReady(item, batchMeta);
                      return (
                        <div key={idx} className={styles.batchItemCard}>
                          <div className={styles.batchItemTop}>
                            <label className={styles.batchCheckLabel}>
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={(e) =>
                                  updateBatchItem(idx, (cur) => ({ ...cur, selected: e.target.checked }))
                                }
                              />
                              <strong>{item.label || `Question ${idx + 1}`}</strong>
                            </label>
                            <div className={styles.batchItemMeta}>
                              <input
                                type="text"
                                placeholder={batchMeta.topic ? `Topic (${batchMeta.topic})` : 'Topic required'}
                                value={item.topic || ''}
                                onChange={(e) =>
                                  updateBatchItem(idx, (cur) => ({ ...cur, topic: e.target.value }))
                                }
                                className={styles.batchTopicInput}
                              />
                              <span className={ready ? styles.statusReady : styles.statusNeedsFix}>
                                {ready ? 'Ready' : 'Needs Answer / Topic'}
                              </span>
                            </div>
                          </div>

                          <textarea
                            rows={2}
                            value={item.questionText || ''}
                            onChange={(e) =>
                              updateBatchItem(idx, (cur) => ({ ...cur, questionText: e.target.value }))
                            }
                            className={styles.batchTextarea}
                          />

                          <div className={styles.batchOptionsGrid}>
                            {(item.options || []).map((opt, optIdx) => (
                              <div
                                key={optIdx}
                                className={`${styles.batchOptBox} ${opt.isCorrect ? styles.optCorrect : ''}`}
                              >
                                <button
                                  type="button"
                                  className={styles.batchOptRadio}
                                  onClick={() =>
                                    updateBatchItem(idx, (cur) => ({
                                      ...cur,
                                      options: cur.options.map((o, j) => ({
                                        ...o,
                                        isCorrect: j === optIdx,
                                      })),
                                    }))
                                  }
                                  title="Mark as correct option"
                                >
                                  {String.fromCharCode(65 + optIdx)}
                                </button>
                                <input
                                  type="text"
                                  value={opt.text || ''}
                                  onChange={(e) =>
                                    updateBatchItem(idx, (cur) => ({
                                      ...cur,
                                      options: cur.options.map((o, j) =>
                                        j === optIdx ? { ...o, text: e.target.value } : o
                                      ),
                                    }))
                                  }
                                  className={styles.batchOptInput}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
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
