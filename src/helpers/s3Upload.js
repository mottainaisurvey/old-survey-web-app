import AWS from 'aws-sdk';
import fs from 'fs';
import path from 'path';

// Configure AWS S3
const s3 = new AWS.S3({
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    region: process.env.AWS_REGION || 'us-east-1'
});

const BUCKET_NAME = process.env.AWS_BUCKET_NAME || 'mottainai-photos';

/**
 * Upload a file to S3
 * @param {Object} file - Multer file object
 * @param {String} folder - S3 folder path (e.g., 'pickups')
 * @returns {Promise<String>} - S3 URL of uploaded file
 */
async function uploadToS3(file, folder = 'pickups') {
    try {
        // Check if AWS credentials are configured
        if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
            console.warn('[S3] AWS credentials not configured, skipping upload');
            return null;
        }

        // Generate unique filename
        const timestamp = Date.now();
        const randomString = Math.random().toString(36).substring(7);
        const fileExtension = path.extname(file.originalname);
        const fileName = `${folder}/${timestamp}-${randomString}${fileExtension}`;

        // Read file buffer
        const fileContent = fs.readFileSync(file.path);

        // Upload parameters
        const params = {
            Bucket: BUCKET_NAME,
            Key: fileName,
            Body: fileContent,
            ContentType: file.mimetype,
            ACL: 'public-read' // Make file publicly accessible
        };

        // Upload to S3
        const result = await s3.upload(params).promise();
        
        console.log(`[S3] File uploaded successfully: ${result.Location}`);
        
        // Delete local file after successful upload
        try {
            fs.unlinkSync(file.path);
        } catch (err) {
            console.warn(`[S3] Failed to delete local file: ${err.message}`);
        }

        return result.Location;
    } catch (error) {
        console.error('[S3] Upload failed:', error.message);
        throw error;
    }
}

/**
 * Delete a file from S3
 * @param {String} fileUrl - S3 URL of the file
 * @returns {Promise<Boolean>} - Success status
 */
async function deleteFromS3(fileUrl) {
    try {
        // Extract key from URL
        const url = new URL(fileUrl);
        const key = url.pathname.substring(1); // Remove leading slash

        const params = {
            Bucket: BUCKET_NAME,
            Key: key
        };

        await s3.deleteObject(params).promise();
        console.log(`[S3] File deleted successfully: ${key}`);
        return true;
    } catch (error) {
        console.error('[S3] Delete failed:', error.message);
        return false;
    }
}

/**
 * Save file locally as fallback when S3 is not configured
 * @param {Object} file - Multer file object
 * @param {String} folder - Local folder path
 * @returns {String} - Local file URL
 */
function saveLocally(file, folder = 'uploads/pickups') {
    try {
        // Create uploads directory if it doesn't exist
        const uploadsDir = path.join(__dirname, '..', folder);
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
        }

        // Generate unique filename
        const timestamp = Date.now();
        const randomString = Math.random().toString(36).substring(7);
        const fileExtension = path.extname(file.originalname);
        const fileName = `${timestamp}-${randomString}${fileExtension}`;
        const filePath = path.join(uploadsDir, fileName);

        // Move file to uploads directory
        fs.renameSync(file.path, filePath);

        // Return relative URL
        const fileUrl = `/${folder}/${fileName}`;
        console.log(`[Local] File saved locally: ${fileUrl}`);
        return fileUrl;
    } catch (error) {
        console.error('[Local] Save failed:', error.message);
        throw error;
    }
}

export {
    uploadToS3,
    deleteFromS3,
    saveLocally
};
