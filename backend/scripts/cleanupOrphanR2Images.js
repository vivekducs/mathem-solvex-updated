const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const { ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const s3Client = require('../config/s3');
const Question = require('../models/Question');
const Post = require('../models/Post');
const { extractObjectKey, extractStorageUrlsFromHtml } = require('../utils/storageUtils');

const BUCKET_NAME = process.env.S3_BUCKET_NAME;
const SHOULD_DELETE = process.argv.includes('--delete');
const hoursArg = process.argv.find((a) => a.startsWith('--hours='));
const MIN_AGE_HOURS = hoursArg ? Math.max(0, Number(hoursArg.split('=')[1]) || 24) : 24;

const collectReferencedKeys = async () => {
  const keys = new Set();

  const addUrl = (url) => {
    const key = extractObjectKey(url);
    if (key) keys.add(key);
  };

  const questions = await Question.find(
    {},
    'questionImageURL explanationImageURL questionText explanationText options',
    { lean: true }
  );

  for (const q of questions) {
    addUrl(q.questionImageURL);
    addUrl(q.explanationImageURL);
    extractStorageUrlsFromHtml(q.questionText).forEach(addUrl);
    extractStorageUrlsFromHtml(q.explanationText).forEach(addUrl);
    for (const opt of q.options || []) {
      addUrl(opt?.imageURL);
      extractStorageUrlsFromHtml(opt?.text).forEach(addUrl);
    }
  }

  const posts = await Post.find({}, 'featuredImage content', { lean: true });
  for (const p of posts) {
    addUrl(p.featuredImage);
    extractStorageUrlsFromHtml(p.content).forEach(addUrl);
  }

  return keys;
};

const listBucketObjects = async () => {
  const objects = [];
  let continuationToken;

  do {
    const res = await s3Client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET_NAME,
        ContinuationToken: continuationToken,
      })
    );
    if (Array.isArray(res.Contents)) {
      objects.push(...res.Contents);
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  return objects;
};

const run = async () => {
  if (!BUCKET_NAME || !process.env.S3_PUBLIC_DOMAIN) {
    console.error('S3_BUCKET_NAME and S3_PUBLIC_DOMAIN must be set in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB.');

  const referencedKeys = await collectReferencedKeys();
  console.log(`Referenced R2 keys in MongoDB: ${referencedKeys.size}`);

  const allObjects = await listBucketObjects();
  console.log(`Total objects in bucket "${BUCKET_NAME}": ${allObjects.length}`);

  const cutoffMs = Date.now() - MIN_AGE_HOURS * 60 * 60 * 1000;
  const orphanKeys = allObjects
    .filter((obj) => {
      if (!obj.Key || referencedKeys.has(obj.Key)) return false;
      if (obj.LastModified && obj.LastModified.getTime() > cutoffMs) return false;
      return true;
    })
    .map((obj) => obj.Key);

  console.log(`Orphaned objects older than ${MIN_AGE_HOURS}h: ${orphanKeys.length}`);

  if (orphanKeys.length === 0) {
    await mongoose.connection.close();
    return;
  }

  if (!SHOULD_DELETE) {
    console.log('Dry run only (pass --delete to remove these keys):');
    orphanKeys.slice(0, 50).forEach((k) => console.log('  -', k));
    if (orphanKeys.length > 50) {
      console.log(`  ... and ${orphanKeys.length - 50} more`);
    }
    await mongoose.connection.close();
    return;
  }

  // Delete in S3 batches of up to 1000 keys
  for (let i = 0; i < orphanKeys.length; i += 1000) {
    const batch = orphanKeys.slice(i, i + 1000);
    await s3Client.send(
      new DeleteObjectsCommand({
        Bucket: BUCKET_NAME,
        Delete: { Objects: batch.map((Key) => ({ Key })) },
      })
    );
    console.log(`Deleted batch of ${batch.length} orphaned objects.`);
  }

  await mongoose.connection.close();
  console.log('Orphan cleanup complete.');
};

run().catch(async (err) => {
  console.error('Cleanup error:', err);
  await mongoose.connection.close().catch(() => {});
  process.exit(1);
});
