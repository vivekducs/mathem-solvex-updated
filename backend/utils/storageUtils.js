const s3Client = require('../config/s3');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');

const BUCKET_NAME = process.env.S3_BUCKET_NAME;
const PUBLIC_DOMAIN = (process.env.S3_PUBLIC_DOMAIN || '').replace(/\/+$/, '');

// Helper to generate a unique, URL-safe key
const generateKey = (folder, filename) => {
    const timestamp = Date.now();
    const safeFilename = (filename || 'image')
        .replace(/[^a-zA-Z0-9._-]/g, '-')
        .replace(/-+/g, '-');
    return `${folder}/${timestamp}-${safeFilename}`;
};

const uploadImage = async (filePath, folder) => {
    try {
        const fileContent = await fs.promises.readFile(filePath);
        const filename = filePath.split('/').pop().split('\\').pop(); // Handle windows & unix paths
        const key = generateKey(folder, filename);
        
        // Basic MIME type detection based on extension
        const lowerPath = filePath.toLowerCase();
        let contentType = 'image/jpeg';
        if (lowerPath.endsWith('.png')) contentType = 'image/png';
        else if (lowerPath.endsWith('.gif')) contentType = 'image/gif';
        else if (lowerPath.endsWith('.webp')) contentType = 'image/webp';
        else if (lowerPath.endsWith('.svg')) contentType = 'image/svg+xml';
        
        const params = {
            Bucket: BUCKET_NAME,
            Key: key,
            Body: fileContent,
            ContentType: contentType,
        };
        
        await s3Client.send(new PutObjectCommand(params));
        
        // Return public URL
        const secureUrl = `${PUBLIC_DOMAIN}/${key}`;
        return { secure_url: secureUrl };
    } catch (error) {
        console.error('Failed to upload image to S3:', error);
        throw error;
    } finally {
        if (filePath) {
            await fs.promises.unlink(filePath).catch(() => {});
        }
    }
};

const extractObjectKey = (url) => {
    if (!url || typeof url !== 'string' || !PUBLIC_DOMAIN) return null;
    try {
        const parsed = new URL(url.trim());
        const domainUrl = new URL(PUBLIC_DOMAIN);
        if (parsed.origin !== domainUrl.origin) return null;

        const basePath = domainUrl.pathname.replace(/\/+$/, '');
        let pathname = parsed.pathname;
        if (basePath && pathname.startsWith(basePath)) {
            pathname = pathname.slice(basePath.length);
        }
        const key = decodeURIComponent(pathname).replace(/^\/+/, '');
        return key || null;
    } catch (e) {
        return null;
    }
};

const deleteImage = async (url) => {
    const key = extractObjectKey(url);
    if (!key) return;
    try {
        await s3Client.send(new DeleteObjectCommand({
            Bucket: BUCKET_NAME,
            Key: key
        }));
        console.log(`Deleted S3 image: ${key}`);
    } catch (error) {
        console.error(`Failed to delete S3 image ${key}:`, error);
    }
};

const extractStorageUrlsFromHtml = (html) => {
    if (!html || typeof html !== 'string' || !PUBLIC_DOMAIN) return [];
    const urls = new Set();
    const domainRegex = PUBLIC_DOMAIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`src=["'](${domainRegex}/[^"']+)["']`, 'gi');
    let match;
    while ((match = regex.exec(html)) !== null) {
        urls.add(match[1]);
    }
    return Array.from(urls);
};

const deleteUnusedImages = async (oldUrls = [], activeUrls = []) => {
    const activeSet = new Set(activeUrls.filter(Boolean));
    const uniqueOld = [...new Set(oldUrls.filter(Boolean))];
    for (const url of uniqueOld) {
        if (!activeSet.has(url)) {
            await deleteImage(url);
        }
    }
};

module.exports = {
    extractObjectKey,
    deleteImage,
    deleteUnusedImages,
    uploadImage,
    extractStorageUrlsFromHtml
};
