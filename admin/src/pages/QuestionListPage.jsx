import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api';
import styles from './QuestionListPage.module.css';
import MathPreview from '../components/MathPreview';
import toast from 'react-hot-toast';
import { PlusCircle, Edit, Trash2, ArrowUpDown, RefreshCw } from 'lucide-react';
import { useDebounce } from '../hooks/useDebounce';

const ITEMS_PER_PAGE = 15;

const QuestionListPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);

  // ── Dynamic filter options from backend ──
  const [filterOptions, setFilterOptions] = useState({
    exams: [],
    subjects: [],
    topics: [],
    years: [],
  });
  const [filtersLoading, setFiltersLoading] = useState(true);

  // ── Filters synced with URL params ──
  const [filters, setFilters] = useState({
    exam: searchParams.get('exam') || '',
    subject: searchParams.get('subject') || '',
    topic: searchParams.get('topic') || '',
    year: searchParams.get('year') || '',
    difficulty: searchParams.get('difficulty') || '',
    qualityFilter: searchParams.get('qualityFilter') || '',
  });
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkUpdates, setBulkUpdates] = useState({
    exam: '',
    subject: '',
    topic: '',
    year: '',
    difficulty: '',
  });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [currentPage, setCurrentPage] = useState(
    parseInt(searchParams.get('page')) || 1
  );
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [sortConfig, setSortConfig] = useState({
    key: searchParams.get('sortBy') || 'questionNumber',
    direction: searchParams.get('order') || 'desc',
  });
  const [pageInput, setPageInput] = useState('');

  const debouncedSearchTerm = useDebounce(searchTerm, 400);

  // ── Fetch filter options from backend on mount ──
  useEffect(() => {
    let alive = true;
    const fetchFilterOptions = async () => {
      try {
        setFiltersLoading(true);
        const res = await api.get('/questions/filters');
        if (alive) {
          setFilterOptions({
            exams: res.data.exams || [],
            subjects: res.data.subjects || [],
            topics: res.data.topics || [],
            years: res.data.years || [],
          });
        }
      } catch (err) {
        console.error('Error fetching filter options:', err);
      } finally {
        if (alive) setFiltersLoading(false);
      }
    };
    fetchFilterOptions();
    return () => { alive = false; };
  }, []);

  // ── Sync filters to URL search params ──
  useEffect(() => {
    const params = new URLSearchParams();
    if (filters.exam) params.set('exam', filters.exam);
    if (filters.subject) params.set('subject', filters.subject);
    if (filters.topic) params.set('topic', filters.topic);
    if (filters.year) params.set('year', filters.year);
    if (filters.difficulty) params.set('difficulty', filters.difficulty);
    if (filters.qualityFilter) params.set('qualityFilter', filters.qualityFilter);
    if (debouncedSearchTerm) params.set('search', debouncedSearchTerm);
    if (currentPage > 1) params.set('page', currentPage);
    if (sortConfig.key !== 'questionNumber') params.set('sortBy', sortConfig.key);
    if (sortConfig.direction !== 'desc') params.set('order', sortConfig.direction);
    setSearchParams(params, { replace: true });
  }, [filters, debouncedSearchTerm, currentPage, sortConfig, setSearchParams]);

  // ── Fetch questions ──
  const fetchQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: currentPage,
        limit: ITEMS_PER_PAGE,
        search: debouncedSearchTerm,
        exam: filters.exam,
        subject: filters.subject,
        topic: filters.topic,
        year: filters.year,
        difficulty: filters.difficulty,
        qualityFilter: filters.qualityFilter,
        sortField: sortConfig.key,
        sortOrder: sortConfig.direction === 'asc' ? 1 : -1,
      });

      const response = await api.get(`/questions?${params.toString()}`);
      setQuestions(response.data.questions || []);
      setSelectedIds([]);
      setTotalPages(response.data.totalPages || 1);
      setTotalCount(response.data.totalDocs || 0);
    } catch (error) {
      console.error('Error fetching questions:', error);
      toast.error('Could not load questions. Please check server connection.');
      setQuestions([]);
    } finally {
      setLoading(false);
    }
  }, [currentPage, filters, debouncedSearchTerm, sortConfig]);

  useEffect(() => {
    fetchQuestions();
  }, [fetchQuestions]);

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to permanently delete this question?')) {
      try {
        await api.delete(`/questions/${id}`);
        toast.success('Question deleted successfully!');
        fetchQuestions();
      } catch (error) {
        console.error('Error deleting question:', error);
        toast.error('Delete failed. Please try again.');
      }
    }
  };

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setCurrentPage(1);
    setSortConfig({ key, direction });
  };

  const handleFilterChange = (e) => {
    setCurrentPage(1);
    setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const resetFilters = () => {
    setFilters({ exam: '', subject: '', topic: '', year: '', difficulty: '', qualityFilter: '' });
    setSearchTerm('');
    setCurrentPage(1);
    setSortConfig({ key: 'questionNumber', direction: 'desc' });
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allOnPageSelected =
    questions.length > 0 && questions.every((q) => selectedIds.includes(q._id));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(questions.map((q) => q._id));
    }
  };

  const handleBulkUpdate = async () => {
    if (selectedIds.length === 0) return;
    const payload = {};
    if (bulkUpdates.exam.trim()) payload.exam = bulkUpdates.exam.trim();
    if (bulkUpdates.subject.trim()) payload.subject = bulkUpdates.subject.trim();
    if (bulkUpdates.topic.trim()) payload.topic = bulkUpdates.topic.trim();
    if (bulkUpdates.year) payload.year = bulkUpdates.year;
    if (bulkUpdates.difficulty) payload.difficulty = bulkUpdates.difficulty;

    if (Object.keys(payload).length === 0) {
      toast.error('Fill in at least one bulk field (Exam, Subject, Topic, Year, or Difficulty).');
      return;
    }

    setBulkBusy(true);
    try {
      const res = await api.patch('/questions/bulk', {
        ids: selectedIds,
        updates: payload,
      });
      toast.success(res.data?.message || `Updated ${selectedIds.length} questions.`);
      setBulkUpdates({ exam: '', subject: '', topic: '', year: '', difficulty: '' });
      setSelectedIds([]);
      fetchQuestions();
    } catch (error) {
      console.error('Bulk update error:', error);
      toast.error(error.response?.data?.message || 'Bulk update failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Permanently delete ${selectedIds.length} selected questions and their images?`)) {
      return;
    }
    setBulkBusy(true);
    try {
      const res = await api.delete('/questions/bulk', {
        data: { ids: selectedIds },
      });
      toast.success(res.data?.message || `Deleted ${selectedIds.length} questions.`);
      setSelectedIds([]);
      fetchQuestions();
    } catch (error) {
      console.error('Bulk delete error:', error);
      toast.error(error.response?.data?.message || 'Bulk delete failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const goToPage = () => {
    const page = Number(pageInput);
    if (!page || page < 1 || page > totalPages) {
      toast.error(`Page must be between 1 and ${totalPages}`);
      return;
    }
    setCurrentPage(page);
    setPageInput('');
  };

  const numColumns = 7;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1>Question Management</h1>
        <Link to="/admin/questions/add" className={styles.addBtn}>
          <PlusCircle size={20} />
          Add New Question
        </Link>
      </header>

      <div className={styles.card}>
        <div className={styles.filterControls}>
          <input
            type="text"
            value={searchTerm}
            placeholder="Search questions by text or Q.No..."
            className={styles.searchInput}
            onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
          />

          <select name="exam" value={filters.exam} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Exams</option>
            {filterOptions.exams.map((exam) => (
              <option key={exam} value={exam}>{exam}</option>
            ))}
          </select>

          <select name="subject" value={filters.subject} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Subjects</option>
            {filterOptions.subjects.map((subj) => (
              <option key={subj} value={subj}>{subj}</option>
            ))}
          </select>

          <select name="topic" value={filters.topic} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Topics</option>
            {filterOptions.topics.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <select name="year" value={filters.year} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Years</option>
            {filterOptions.years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <select name="difficulty" value={filters.difficulty} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Difficulty</option>
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>

          <select name="qualityFilter" value={filters.qualityFilter} onChange={handleFilterChange} className={styles.filterDropdown}>
            <option value="">All Content Quality</option>
            <option value="missing_explanation">Missing Explanation</option>
            <option value="missing_video">Missing Video URL</option>
            <option value="missing_topic">Missing Topic</option>
          </select>

          <button onClick={resetFilters} className={styles.clearBtn}>
            <RefreshCw size={14} />
            Clear
          </button>
        </div>

        {selectedIds.length > 0 && (
          <div className={styles.bulkBar} role="region" aria-label="Bulk Question Actions">
            <div className={styles.bulkCount}>
              <strong>{selectedIds.length}</strong> selected
            </div>
            <div className={styles.bulkFields}>
              <input
                type="text"
                placeholder="Set Exam"
                value={bulkUpdates.exam}
                onChange={(e) => setBulkUpdates((p) => ({ ...p, exam: e.target.value }))}
                className={styles.bulkInput}
                disabled={bulkBusy}
              />
              <input
                type="text"
                placeholder="Set Subject"
                value={bulkUpdates.subject}
                onChange={(e) => setBulkUpdates((p) => ({ ...p, subject: e.target.value }))}
                className={styles.bulkInput}
                disabled={bulkBusy}
              />
              <input
                type="text"
                placeholder="Set Topic"
                value={bulkUpdates.topic}
                onChange={(e) => setBulkUpdates((p) => ({ ...p, topic: e.target.value }))}
                className={styles.bulkInput}
                disabled={bulkBusy}
              />
              <input
                type="number"
                placeholder="Year"
                value={bulkUpdates.year}
                onChange={(e) => setBulkUpdates((p) => ({ ...p, year: e.target.value }))}
                className={styles.bulkInputSmall}
                disabled={bulkBusy}
              />
              <select
                value={bulkUpdates.difficulty}
                onChange={(e) => setBulkUpdates((p) => ({ ...p, difficulty: e.target.value }))}
                className={styles.bulkSelect}
                disabled={bulkBusy}
              >
                <option value="">Difficulty</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
            <div className={styles.bulkActions}>
              <button
                type="button"
                onClick={handleBulkUpdate}
                disabled={bulkBusy}
                className={styles.bulkApplyBtn}
              >
                {bulkBusy ? 'Applying...' : 'Apply Changes'}
              </button>
              <button
                type="button"
                onClick={handleBulkDelete}
                disabled={bulkBusy}
                className={styles.bulkDeleteBtn}
              >
                Delete Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={bulkBusy}
                className={styles.clearBtn}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <div className={styles.tableWrapper}>
          <p className={styles.countInfo}>
            Showing {questions.length} of {totalCount} total questions.
            {filtersLoading && ' (Loading filters...)'}
          </p>

          <table className={styles.questionsTable}>
            <thead>
              <tr>
                <th className={styles.checkboxCol}>
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllOnPage}
                    aria-label="Select all questions on page"
                  />
                </th>
                <th onClick={() => handleSort('questionNumber')}>
                  <div className={styles.sortableContent}>
                    Q. No. <ArrowUpDown size={14} />
                  </div>
                </th>
                <th onClick={() => handleSort('exam')}>
                  <div className={styles.sortableContent}>
                    Exam <ArrowUpDown size={14} />
                  </div>
                </th>
                <th onClick={() => handleSort('subject')}>
                  <div className={styles.sortableContent}>
                    Subject <ArrowUpDown size={14} />
                  </div>
                </th>
                <th onClick={() => handleSort('year')}>
                  <div className={styles.sortableContent}>
                    Year <ArrowUpDown size={14} />
                  </div>
                </th>
                <th>Question Preview</th>
                <th className={styles.actionsHeader}>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={numColumns} className={styles.loader}>Loading...</td>
                </tr>
              ) : questions.length > 0 ? (
                questions.map((question) => {
                  const hasSol = Boolean(question.explanationText?.trim() || question.explanationImageURL);
                  const hasVid = Boolean(question.videoURL?.trim());
                  return (
                    <tr key={question._id}>
                      <td className={styles.checkboxCol}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(question._id)}
                          onChange={() => toggleSelectOne(question._id)}
                          aria-label={`Select question ${question.questionNumber || question._id}`}
                        />
                      </td>
                      <td>{question.questionNumber}</td>
                      <td>{question.exam}</td>
                      <td>{question.subject}</td>
                      <td>{question.year}</td>
                      <td>
                        <div className={styles.questionPreview}>
                          <MathPreview latexString={question.questionText} />
                        </div>
                        <div className={styles.auditRow}>
                          {question.topic && <span className={styles.auditChip}>{question.topic}</span>}
                          {!hasSol && <span className={styles.auditWarn}>No Explanation</span>}
                          {!hasVid && <span className={styles.auditMuted}>No Video</span>}
                        </div>
                      </td>
                      <td className={styles.actionsCell}>
                      <Link
                        to={`/admin/questions/edit/${question._id}`}
                        className={`${styles.actionBtn} ${styles.editBtn}`}
                        title="Edit"
                      >
                        <Edit size={18} />
                      </Link>
                      <button
                        onClick={() => handleDelete(question._id)}
                        className={`${styles.actionBtn} ${styles.deleteBtn}`}
                        title="Delete"
                      >
                        <Trash2 size={18} />
                      </button>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={numColumns} className={styles.noResults}>
                    No questions found matching your criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className={styles.pagination}>
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
          >
            Previous
          </button>

          <span>Page {currentPage} of {totalPages}</span>

          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages || totalPages === 0}
          >
            Next
          </button>

          {/* Go to page */}
          <input
            type="number"
            placeholder="Go to page"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && goToPage()}
            style={{ width: '90px', marginLeft: '8px' }}
          />
          <button onClick={goToPage}>Go</button>
        </div>
      </div>
    </div>
  );
};

export default QuestionListPage;
