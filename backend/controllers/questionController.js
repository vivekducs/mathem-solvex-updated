const mongoose = require('mongoose');
const NodeCache = require('node-cache');
const Question = require('../models/Question.js'); // Ensure this path is correct
const Counter = require('../models/Counter.js');
const { uploadImage, deleteUnusedImages, extractStorageUrlsFromHtml } = require('../utils/storageUtils.js');
const sanitizeRichHtml = require('../utils/sanitizeRichHtml.js');

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const collectQuestionAllImageUrls = (q) => {
    if (!q) return [];
    const optionImageUrls = (q.options || []).map((opt) => opt?.imageURL).filter(Boolean);
    const optionHtmlUrls = (q.options || []).flatMap((opt) => extractStorageUrlsFromHtml(opt?.text));
    return [
        q.questionImageURL,
        q.explanationImageURL,
        ...optionImageUrls,
        ...extractStorageUrlsFromHtml(q.questionText),
        ...extractStorageUrlsFromHtml(q.explanationText),
        ...optionHtmlUrls,
    ].filter(Boolean);
};


// Application-level in-memory cache
// Significantly reduces MongoDB load for high-traffic public endpoints.
const cache = new NodeCache({
  stdTTL: 300,           // default: 5 minutes
  checkperiod: 120,      // check for expired keys every 2 min
  useClones: false,      // return references for speed (we never mutate cache values)
});

// Cache key builders
const publicQuestionsKey = (q) => `pubQ:${JSON.stringify(q)}`;
const publicByIdKey      = (id) => `pubById:${id}`;
const relatedKey         = (id) => `related:${id}`;
const FILTER_KEY         = 'filterOptions';
const TOPICS_KEY         = 'topicsDirectory';

// Invalidate all public caches on any write
const bustCache = () => cache.flushAll();

// Helper for cache headers
const setCache = (res, seconds = 60, sMax = 300) => {
    res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${sMax}, stale-while-revalidate=600`);
};

// Helper for deleting old images from Cloudinary now imported from utils


/**
 * GET /api/questions (Admin/Protected)
 * Paginated list with advanced filters, search, and sorting.
 * Assumes `Question.paginate` is available from mongoose-paginate-v2.
 */
exports.getQuestions = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 10, // Default limit
            search = '',
            exam,
            subject,
            topic, // Added topic filter
            year,
            difficulty,
            qualityFilter,
            sortField = 'updatedAt', // Default sort field
            sortOrder = -1 // -1 for descending (latest first), 1 for ascending
        } = req.query;

        const andConditions = [];

        // Build search query (optimized for text index if available, otherwise regex)
        if (search) {
            const isNumericSearch = !isNaN(search) && search.trim() !== '';
            if (isNumericSearch) {
                andConditions.push({ questionNumber: parseInt(search, 10) });
            } else {
                const safeSearch = escapeRegex(search);
                andConditions.push({
                    $or: [
                        { questionText: { $regex: safeSearch, $options: 'i' } },
                        { subject: { $regex: safeSearch, $options: 'i' } },
                        { topic: { $regex: safeSearch, $options: 'i' } },
                        { 'options.text': { $regex: safeSearch, $options: 'i' } }, // Search within option texts
                    ],
                });
            }
        }

        // Add filters
        if (exam) andConditions.push({ exam });
        if (subject) andConditions.push({ subject: { $regex: escapeRegex(subject), $options: 'i' } });
        if (topic) andConditions.push({ topic: { $regex: escapeRegex(topic), $options: 'i' } });
        if (difficulty && ['Easy', 'Medium', 'Hard'].includes(difficulty)) {
            andConditions.push({ difficulty });
        }
        if (year) {
            const parsedYear = parseInt(year, 10);
            if (!Number.isNaN(parsedYear)) andConditions.push({ year: parsedYear });
        }

        // Content quality audit filters
        if (qualityFilter === 'missing_explanation') {
            andConditions.push({
                $and: [
                    { $or: [{ explanationText: { $exists: false } }, { explanationText: null }, { explanationText: '' }] },
                    { $or: [{ explanationImageURL: { $exists: false } }, { explanationImageURL: null }, { explanationImageURL: '' }] },
                ],
            });
        } else if (qualityFilter === 'missing_video') {
            andConditions.push({
                $or: [{ videoURL: { $exists: false } }, { videoURL: null }, { videoURL: '' }],
            });
        } else if (qualityFilter === 'missing_topic') {
            andConditions.push({
                $or: [{ topic: { $exists: false } }, { topic: null }, { topic: '' }],
            });
        }

        const query = andConditions.length > 0 ? { $and: andConditions } : {};

        const options = {
            page: parseInt(page),
            limit: parseInt(limit),
            sort: { [sortField]: parseInt(sortOrder) },
            lean: true, // Return plain JavaScript objects
        };

        const result = await Question.paginate(query, options);

        res.status(200).json({
            questions: result.docs,
            totalDocs: result.totalDocs,
            limit: result.limit,
            page: result.page,
            totalPages: result.totalPages,
            hasNextPage: result.hasNextPage,
            hasPrevPage: result.hasPrevPage,
            nextPage: result.nextPage,
            prevPage: result.prevPage,
        });

    } catch (error) {
        console.error('Error fetching questions:', error);
        res.status(500).json({ message: 'Server error while fetching questions.' });
    }
};

exports.getPublicQuestions = async (req, res) => {
    const hasCustomIds = Boolean(req.query.ids && String(req.query.ids).trim());
    // cache check (skip for per-user id lists to prevent cache bloat)
    const cacheKey = publicQuestionsKey(req.query);
    if (!hasCustomIds) {
        const hit = cache.get(cacheKey);
        if (hit) {
            setCache(res, 120, 600);
            return res.status(200).json(hit);
        }
    }
    try {
        const page = Math.max(parseInt(req.query.page || 1, 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(req.query.limit || 10, 10) || 10, 1), 300);

        const query = {};
        if (hasCustomIds) {
            const rawIds = String(req.query.ids)
                .split(',')
                .map((s) => s.trim())
                .filter((id) => mongoose.Types.ObjectId.isValid(id))
                .slice(0, 100);

            if (rawIds.length === 0) {
                return res.status(200).json({
                    questions: [],
                    totalDocs: 0,
                    limit,
                    page: 1,
                    totalPages: 1,
                    hasNextPage: false,
                    hasPrevPage: false,
                    nextPage: null,
                    prevPage: null,
                });
            }
            query._id = { $in: rawIds.map((id) => new mongoose.Types.ObjectId(id)) };
        }
        // Add your filter logic back in here, based on req.query
        // Example:
        if (req.query.exam) query.exam = req.query.exam;
        if (req.query.subject) query.subject = { $regex: escapeRegex(req.query.subject), $options: 'i' };
        if (req.query.topic) query.topic = { $regex: escapeRegex(req.query.topic), $options: 'i' };
        if (req.query.year) {
            const parsedYear = parseInt(req.query.year, 10);
            if (!Number.isNaN(parsedYear)) query.year = parsedYear;
        }
        if (req.query.search) {
            const safeSearch = escapeRegex(req.query.search);
            query.$or = [
                { questionText: { $regex: safeSearch, $options: 'i' } },
                { 'options.text': { $regex: safeSearch, $options: 'i' } },
                // Add questionNumber search if applicable
                ...(!isNaN(parseInt(req.query.search)) && parseInt(req.query.search).toString() === req.query.search
                    ? [{ questionNumber: parseInt(req.query.search) }]
                    : [])
            ];
        }


        // Use a robust sort, defaulting to latest by _id or createdAt
        let sortOptions = { _id: -1 }; // Default for public API
        // If you want client-side sort control (e.g., /questions/public?sort=questionNumber)
        if (req.query.sort) {
            if (req.query.sort === 'questionNumber') sortOptions = { questionNumber: 1, _id: 1 };
            else if (req.query.sort === '-questionNumber') sortOptions = { questionNumber: -1, _id: -1 };
            else if (req.query.sort === 'createdAt') sortOptions = { createdAt: 1, _id: 1 };
            else if (req.query.sort === '-createdAt') sortOptions = { createdAt: -1, _id: -1 };
        }


        let selectString = '-__v -updatedAt -explanationText -explanationImageURL -videoURL -correctOption';
        if (req.query.noOptions === 'true') {
            selectString += ' -options';
        }

        const options = {
            page: page,
            limit: limit,
            sort: sortOptions,
            select: selectString,
            lean: true,
        };

        const result = await Question.paginate(query, options);

        const payload = {
            questions: result.docs,
            totalDocs: result.totalDocs,
            limit: result.limit,
            page: result.page,
            totalPages: result.totalPages,
            hasNextPage: result.hasNextPage,
            hasPrevPage: result.hasPrevPage,
            nextPage: result.nextPage,
            prevPage: result.prevPage,
        };
        if (!hasCustomIds) {
            cache.set(cacheKey, payload, 300); // 5-min cache
            setCache(res, 120, 600);
        } else {
            res.set('Cache-Control', 'private, no-store');
        }
        res.status(200).json(payload);

    } catch (error) {
        console.error('Error fetching public questions:', error);
        res.status(500).json({ message: 'Server Error', error: error.message });
    }
};

/**
 * GET /api/questions/public/:id (Public)
 * Fetches a single question by ID for public view (without sensitive data).
 * (Added this for completeness, often needed for student view of a single question)
 */

exports.getPublicQuestionById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid question ID' });
    }

    // cache check
    const cacheKey = publicByIdKey(id);
    const hit = cache.get(cacheKey);
    if (hit) {
      setCache(res, 120, 600);
      return res.status(200).json(hit);
    }

    // Public projection: keep what the student page needs; hide only internal meta
    const projection = '-__v'; // keep createdAt/updatedAt for SEO; expose options + isCorrect, explanation & video

    const question = await Question.findById(id).select(projection).lean();
    if (!question) {
      return res.status(404).json({ message: 'Question not found' });
    }

    if (!Array.isArray(question.options)) question.options = [];

    cache.set(cacheKey, question, 600); // 10-min cache
    setCache(res, 120, 600);
    return res.status(200).json(question);
  } catch (error) {
    console.error('Error fetching public question by ID:', error);
    return res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * POST /api/questions (Admin/Protected)
 * Creates a new question with image uploads.
 */
exports.createQuestion = async (req, res) => {
    try {
        const { exam, subject, topic, year, questionText, options, explanationText, videoURL, difficulty } = req.body;
        let questionImageURL = '';
        let explanationImageURL = '';
        const parsedOptions = JSON.parse(options || '[]'); // Ensure options is parsed safely

        // Basic server-side validation (Mongoose schema will provide more detail)
        if (!exam || !subject || !topic || !questionText || parsedOptions.length === 0) {
            return res.status(400).json({ message: 'Missing required fields for question creation.' });
        }
        if (!parsedOptions.some(opt => opt.isCorrect)) {
            return res.status(400).json({ message: 'At least one option must be marked as correct.' });
        }
        if (parsedOptions.length < 2) {
             return res.status(400).json({ message: 'A question must have at least two options.' });
        }

        // Upload question image if provided
        // req.files structure from uploadMiddleware: { questionImage: [{ path: '...' }], explanationImage: [{ path: '...' }], ... }
        if (req.files && req.files.questionImage && req.files.questionImage.length > 0) {
            const result = await uploadImage(req.files.questionImage[0].path, 'maarula-questions');
            questionImageURL = result.secure_url;
        }

        // Upload explanation image if provided
        if (req.files && req.files.explanationImage && req.files.explanationImage.length > 0) {
            const result = await uploadImage(req.files.explanationImage[0].path, 'maarula-explanations');
            explanationImageURL = result.secure_url;
        }

        const sanitizedOptions = parsedOptions.map((opt) => ({
            ...opt,
            text: typeof opt?.text === 'string' ? sanitizeRichHtml(opt.text) : opt?.text,
        }));

        // Upload images for options if provided
        for (let i = 0; i < sanitizedOptions.length; i++) {
            const optionImageKey = `option_${i}_image`;
            if (req.files && req.files[optionImageKey] && req.files[optionImageKey].length > 0) {
                const result = await uploadImage(req.files[optionImageKey][0].path, 'maarula-options');
                sanitizedOptions[i].imageURL = result.secure_url;
            }
        }

        const newQuestion = new Question({
            // questionNumber will be set by the pre('save') hook in the Question model
            exam,
            subject,
            topic,
            year: year ? Number(year) : undefined,
            questionText: sanitizeRichHtml(questionText),
            questionImageURL,
            options: sanitizedOptions,
            explanationText: sanitizeRichHtml(explanationText),
            explanationImageURL,
            videoURL,
            difficulty: difficulty || 'Medium', // Use provided difficulty or default
        });

        await newQuestion.save(); // This triggers the pre('save') hook for questionNumber generation
        bustCache(); // invalidate public caches
        res.status(201).json(newQuestion);

    } catch (error) {
        console.error('Error creating question:', error);

        if (error.code === 11000 && error.keyPattern && error.keyPattern.questionNumber) {
            return res.status(409).json({ message: 'A unique question number could not be assigned. Please try again.', details: error.keyValue });
        }
        
        if (error.name === 'ValidationError') {
            const errors = Object.values(error.errors).map(err => err.message);
            return res.status(400).json({ message: 'Validation failed', errors: errors });
        }
        res.status(500).json({ message: 'Internal server error', error: error.message });
    }
};

// Admin/Protected: GET /api/questions/:id
exports.getQuestionById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid question ID' });
    }

    const question = await Question.findById(id).lean();
    if (!question) {
      return res.status(404).json({ message: 'Question not found' });
    }

    setCache(res, 120, 600);
    return res.status(200).json(question);
  } catch (error) {
    console.error('Error fetching question by ID:', error);
    return res.status(500).json({ message: 'Server Error' });
  }
};

/**
 * PUT /api/questions/:id (Admin/Protected)
 * Updates an existing question with image handling (upload new, delete old/clear).
 */
exports.updateQuestion = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid question ID' });
        }

        const {
            exam, subject, topic, year, questionText, options,
            explanationText, videoURL, difficulty,
            clearQuestionImage, clearExplanationImage,
            // clearOption_X_Image flags will be checked dynamically
        } = req.body;
        const parsedOptions = JSON.parse(options || '[]');

        // Fetch existing question
        const question = await Question.findById(id);
        if (!question) {
            return res.status(404).json({ message: 'Question not found.' });
        }

        const previousImageUrls = collectQuestionAllImageUrls(question);

        // --- Update scalar fields ---
        question.exam = exam;
        question.subject = subject;
        question.topic = topic;
        if (year) {
            question.year = Number(year);
        } else {
            question.year = undefined;
        }
        question.questionText = sanitizeRichHtml(questionText);
        question.explanationText = sanitizeRichHtml(explanationText);
        question.videoURL = videoURL;
        question.difficulty = difficulty || 'Medium';

        // --- Handle main question image ---
        if (req.files && req.files.questionImage && req.files.questionImage.length > 0) {
            const result = await uploadImage(req.files.questionImage[0].path, 'maarula-questions');
            question.questionImageURL = result.secure_url;
        } else if (clearQuestionImage === 'true') {
            question.questionImageURL = '';
        }

        // --- Handle explanation image ---
        if (req.files && req.files.explanationImage && req.files.explanationImage.length > 0) {
            const result = await uploadImage(req.files.explanationImage[0].path, 'maarula-explanations');
            question.explanationImageURL = result.secure_url;
        } else if (clearExplanationImage === 'true') {
            question.explanationImageURL = '';
        }

        // --- Handle options (including their images) ---
        const finalOptions = [];

        for (let i = 0; i < parsedOptions.length; i++) {
            const newOptionData = {
                ...parsedOptions[i],
                text: typeof parsedOptions[i]?.text === 'string' ? sanitizeRichHtml(parsedOptions[i].text) : parsedOptions[i]?.text,
            };
            const optionImageKey = `option_${i}_image`;

            if (req.files && req.files[optionImageKey] && req.files[optionImageKey].length > 0) {
                const result = await uploadImage(req.files[optionImageKey][0].path, 'maarula-options');
                newOptionData.imageURL = result.secure_url;
            } else if (req.body[`clearOption_${i}_Image`] === 'true') {
                newOptionData.imageURL = '';
            }

            finalOptions.push(newOptionData);
        }

        question.options = finalOptions;

        await question.save();

        // Delete any old/replaced/removed images (including rich-text HTML images) AFTER save succeeds
        const activeImageUrls = collectQuestionAllImageUrls(question);
        await deleteUnusedImages(previousImageUrls, activeImageUrls);

        bustCache(); // invalidate public caches
        res.status(200).json(question);

    } catch (error) {
        console.error('Error updating question:', error);
        if (error.name === 'ValidationError') {
            const errors = Object.values(error.errors).map(err => err.message);
            return res.status(400).json({ message: 'Validation failed', errors: errors });
        }
        res.status(500).json({ message: 'Internal server error', error: error.message });
    }
};

/**
 * DELETE /api/questions/:id (Admin/Protected)
 * Deletes a question and its associated images from Cloudinary.
 */
exports.deleteQuestion = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid question ID' });
        }
        const question = await Question.findById(id);

        if (!question) {
            return res.status(404).json({ message: 'Question not found.' });
        }

        const urlsToDelete = collectQuestionAllImageUrls(question);

        await Question.findByIdAndDelete(id);
        await deleteUnusedImages(urlsToDelete, []);
        bustCache(); // invalidate public caches
        res.status(200).json({ message: 'Question deleted successfully.' });

    } catch (error) {
        console.error('Error deleting question:', error);
        res.status(500).json({ message: 'Server Error' });
    }
};

/**
 * GET /api/questions/stats (Admin/Protected)
 * Gets dashboard statistics.
 */
exports.getQuestionStats = async (req, res) => {
    try {
        const [totalQuestions, subjects, exams] = await Promise.all([
            Question.estimatedDocumentCount(),
            Question.distinct('subject', { subject: { $ne: null, $ne: '' } }),
            Question.distinct('exam', { exam: { $ne: null, $ne: '' } })
        ]);
        setCache(res, 300, 900);
        res.status(200).json({
            totalQuestions,
            totalSubjects: subjects.length,
            totalExams: exams.length
        });
    } catch (error) {
        console.error('Error fetching question stats:', error);
        res.status(500).json({ message: 'Server Error while fetching stats' });
    }
};

/**
 * GET /api/questions/filters (Public/Admin)
 * Gets unique values for filter dropdowns.
 */
exports.getFilterOptions = async (req, res) => {
    try {
        // cache check
        const hit = cache.get(FILTER_KEY);
        if (hit) {
            setCache(res, 3600, 7200);
            return res.status(200).json(hit);
        }

        const [subjects, topics, exams, years] = await Promise.all([
            Question.distinct('subject', { subject: { $ne: null, $ne: '' } }),
            Question.distinct('topic', { topic: { $ne: null, $ne: '' } }),
            Question.distinct('exam', { exam: { $ne: null, $ne: '' } }),
            Question.distinct('year', { year: { $ne: null } })
        ]);

        const payload = {
            subjects: subjects.sort(),
            topics: topics.sort(),
            exams: exams.sort(),
            years: years.sort((a, b) => b - a)
        };
        cache.set(FILTER_KEY, payload, 3600); // 1-hour cache
        setCache(res, 3600, 7200);
        res.status(200).json(payload);
    } catch (error) {
        console.error('Error fetching filter options:', error);
        res.status(500).json({ message: 'Server Error' });
    }
};

/**
 * GET /api/questions/topics (Public)
 * Returns aggregated subject + topic counts for crawlable Topic Hub pages.
 */
exports.getTopicDirectory = async (req, res) => {
    try {
        const hit = cache.get(TOPICS_KEY);
        if (hit) {
            setCache(res, 3600, 7200);
            return res.status(200).json(hit);
        }

        const rows = await Question.aggregate([
            {
                $match: {
                    subject: { $exists: true, $nin: [null, ''] },
                    topic: { $exists: true, $nin: [null, ''] },
                },
            },
            {
                $group: {
                    _id: {
                        subject: '$subject',
                        topic: '$topic',
                    },
                    count: { $sum: 1 },
                    exams: { $addToSet: '$exam' },
                    latestYear: { $max: '$year' },
                },
            },
            { $sort: { count: -1, '_id.subject': 1, '_id.topic': 1 } },
            {
                $project: {
                    _id: 0,
                    subject: '$_id.subject',
                    topic: '$_id.topic',
                    count: 1,
                    exams: {
                        $filter: {
                            input: '$exams',
                            as: 'ex',
                            cond: { $and: [{ $ne: ['$$ex', null] }, { $ne: ['$$ex', ''] }] },
                        },
                    },
                    latestYear: 1,
                },
            },
        ]);

        const payload = { topics: rows };
        cache.set(TOPICS_KEY, payload, 3600);
        setCache(res, 3600, 7200);
        return res.status(200).json(payload);
    } catch (error) {
        console.error('Error building topic directory:', error);
        return res.status(500).json({ message: 'Server Error' });
    }
};

/**
 * POST /api/questions/bulk (Admin/Protected)
 * Bulk create validated questions from Word/PDF batch import.
 */
exports.bulkCreateQuestions = async (req, res) => {
    try {
        const { questions = [], defaults = {} } = req.body || {};
        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ message: 'Please provide at least one question to import.' });
        }

        const batchSlice = questions.slice(0, 100);
        const docsToInsert = [];
        const validationErrors = [];

        batchSlice.forEach((raw, idx) => {
            const exam = String(raw?.exam || defaults?.exam || '').trim();
            const subject = String(raw?.subject || defaults?.subject || '').trim();
            const topic = String(raw?.topic || defaults?.topic || '').trim();
            const questionType = String(raw?.questionType || defaults?.questionType || 'PYQ').trim() || 'PYQ';
            const difficulty = ['Easy', 'Medium', 'Hard'].includes(raw?.difficulty)
                ? raw.difficulty
                : (['Easy', 'Medium', 'Hard'].includes(defaults?.difficulty) ? defaults.difficulty : 'Medium');
            const parsedYear = raw?.year !== undefined && raw?.year !== ''
                ? Number(raw.year)
                : (defaults?.year ? Number(defaults.year) : undefined);

            const questionText = sanitizeRichHtml(String(raw?.questionText || '').trim());
            const explanationText = sanitizeRichHtml(String(raw?.explanationText || '').trim());
            const rawOpts = Array.isArray(raw?.options) ? raw.options : [];
            const sanitizedOptions = rawOpts
                .filter((opt) => (typeof opt?.text === 'string' && opt.text.trim()) || opt?.imageURL)
                .map((opt) => ({
                    text: typeof opt?.text === 'string' ? sanitizeRichHtml(opt.text.trim()) : '',
                    imageURL: opt?.imageURL ? String(opt.imageURL).trim() : '',
                    isCorrect: Boolean(opt?.isCorrect),
                }));

            if (!exam || !subject || !topic || !questionText) {
                validationErrors.push(`Item #${idx + 1}: missing exam, subject, topic, or question text.`);
                return;
            }
            if (sanitizedOptions.length < 2) {
                validationErrors.push(`Item #${idx + 1}: at least two options are required.`);
                return;
            }
            if (!sanitizedOptions.some((o) => o.isCorrect)) {
                validationErrors.push(`Item #${idx + 1}: mark at least one correct option.`);
                return;
            }

            docsToInsert.push({
                exam,
                subject,
                topic,
                questionType,
                year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
                questionText,
                options: sanitizedOptions,
                explanationText,
                difficulty,
            });
        });

        if (docsToInsert.length === 0) {
            return res.status(400).json({
                message: validationErrors[0] || 'No valid questions found in batch.',
                errors: validationErrors,
            });
        }

        // Reserve monotonic sequential questionNumber block atomically
        const counter = await Counter.findByIdAndUpdate(
            { _id: 'questionNumber' },
            { $inc: { seq: docsToInsert.length } },
            { new: true, upsert: true }
        );
        const startNum = (counter.seq || docsToInsert.length) - docsToInsert.length + 1;
        const numberedDocs = docsToInsert.map((doc, idx) => ({
            ...doc,
            questionNumber: startNum + idx,
        }));

        const inserted = await Question.insertMany(numberedDocs, { ordered: true });
        bustCache();

        return res.status(201).json({
            message: `Successfully imported ${inserted.length} question(s).`,
            insertedCount: inserted.length,
            questions: inserted,
            skippedErrors: validationErrors,
        });
    } catch (error) {
        console.error('Bulk create error:', error);
        return res.status(500).json({ message: 'Server error during batch import.', error: error.message });
    }
};

/**
 * PATCH /api/questions/bulk (Admin/Protected)
 * Bulk update whitelisted metadata fields on selected questions.
 */
exports.bulkUpdateQuestions = async (req, res) => {
    try {
        const { ids, updates = {} } = req.body || {};
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ message: 'Please select at least one question.' });
        }

        const validIds = ids
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .slice(0, 200)
            .map((id) => new mongoose.Types.ObjectId(id));

        if (validIds.length === 0) {
            return res.status(400).json({ message: 'No valid question IDs provided.' });
        }

        const setFields = {};
        if (typeof updates.exam === 'string' && updates.exam.trim()) {
            setFields.exam = updates.exam.trim();
        }
        if (typeof updates.subject === 'string' && updates.subject.trim()) {
            setFields.subject = updates.subject.trim();
        }
        if (typeof updates.topic === 'string' && updates.topic.trim()) {
            setFields.topic = updates.topic.trim();
        }
        if (updates.year !== undefined && updates.year !== '') {
            const parsedYear = parseInt(updates.year, 10);
            if (Number.isNaN(parsedYear) || parsedYear < 1900 || parsedYear > new Date().getFullYear()) {
                return res.status(400).json({ message: 'Invalid year in bulk update.' });
            }
            setFields.year = parsedYear;
        }
        if (updates.difficulty && ['Easy', 'Medium', 'Hard'].includes(updates.difficulty)) {
            setFields.difficulty = updates.difficulty;
        }

        if (Object.keys(setFields).length === 0) {
            return res.status(400).json({ message: 'No valid update fields specified.' });
        }

        const result = await Question.updateMany(
            { _id: { $in: validIds } },
            { $set: setFields }
        );

        bustCache();
        return res.status(200).json({
            message: `Updated ${result.modifiedCount || 0} questions.`,
            matchedCount: result.matchedCount || 0,
            modifiedCount: result.modifiedCount || 0,
        });
    } catch (error) {
        console.error('Bulk update error:', error);
        return res.status(500).json({ message: 'Server error during bulk update.' });
    }
};

/**
 * DELETE /api/questions/bulk (Admin/Protected)
 * Bulk delete selected questions and clean up their storage images.
 */
exports.bulkDeleteQuestions = async (req, res) => {
    try {
        const { ids } = req.body || {};
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ message: 'Please select at least one question.' });
        }

        const validIds = ids
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .slice(0, 100)
            .map((id) => new mongoose.Types.ObjectId(id));

        if (validIds.length === 0) {
            return res.status(400).json({ message: 'No valid question IDs provided.' });
        }

        const docs = await Question.find({ _id: { $in: validIds } }).lean();
        const urlsToDelete = docs.flatMap((doc) => collectQuestionAllImageUrls(doc));

        const result = await Question.deleteMany({ _id: { $in: validIds } });
        if (urlsToDelete.length > 0) {
            await deleteUnusedImages(urlsToDelete, []);
        }

        bustCache();
        return res.status(200).json({
            message: `Deleted ${result.deletedCount || 0} questions.`,
            deletedCount: result.deletedCount || 0,
        });
    } catch (error) {
        console.error('Bulk delete error:', error);
        return res.status(500).json({ message: 'Server error during bulk delete.' });
    }
};

/**
 * GET /api/questions/daily (Public)
 * Deterministic Question of the Day seeded by IST calendar date.
 */
exports.getDailyQuestion = async (req, res) => {
    try {
        const now = new Date();
        // IST calendar date YYYY-MM-DD (UTC+5:30)
        const ist = new Date(now.getTime() + 330 * 60 * 1000);
        const dateKey = ist.toISOString().slice(0, 10);
        const secondsElapsedToday =
            ist.getUTCHours() * 3600 + ist.getUTCMinutes() * 60 + ist.getUTCSeconds();
        const ttlUntilMidnight = Math.max(60, 86400 - secondsElapsedToday);
        const edgeMaxAge = Math.min(ttlUntilMidnight, 3600);
        const cacheKey = `dailyQ:${dateKey}`;

        const hit = cache.get(cacheKey);
        if (hit) {
            setCache(res, Math.min(edgeMaxAge, 900), edgeMaxAge);
            return res.status(200).json(hit);
        }

        const total = await Question.countDocuments({});
        if (total === 0) {
            return res.status(404).json({ message: 'No questions available' });
        }

        let hash = 0;
        for (let i = 0; i < dateKey.length; i++) {
            hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
        }
        const index = hash % total;

        const question = await Question.findOne({})
            .sort({ _id: 1 })
            .skip(index)
            .select('_id questionNumber exam subject topic year difficulty questionText questionImageURL options')
            .lean();

        if (!question) {
            return res.status(404).json({ message: 'Daily question not found' });
        }

        const payload = { dateKey, question };
        cache.set(cacheKey, payload, ttlUntilMidnight);
        setCache(res, Math.min(edgeMaxAge, 900), edgeMaxAge);
        return res.status(200).json(payload);
    } catch (error) {
        console.error('Error fetching daily question:', error);
        return res.status(500).json({ message: 'Server Error' });
    }
};

/**
 * GET /api/questions/:id/related (Public/Admin)
 * Gets related questions based on topic and exam.
 */
exports.getRelatedQuestions = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid question ID' });
        }

        // cache check
        const cacheKey = relatedKey(id);
        const hit = cache.get(cacheKey);
        if (hit) {
            setCache(res, 300, 900);
            return res.status(200).json(hit);
        }

        const original = await Question.findById(id, { topic: 1, exam: 1 }).lean();
        if (!original) return res.status(404).json({ message: 'Original question not found' });

        const related = await Question.find(
            { topic: original.topic, exam: original.exam, _id: { $ne: id } },
            { questionText: 1, exam: 1, subject: 1, topic: 1 }
        )
            .limit(5)
            .lean();

        cache.set(cacheKey, related, 600); // 10-min cache
        setCache(res, 300, 900);
        res.status(200).json(related);
    } catch (error) {
        console.error('Error fetching related questions:', error);
        res.status(500).json({ message: 'Server Error' });
    }
};