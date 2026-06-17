/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';

// Ensure data folders exist
const DATA_DIR = path.join(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_FILE = path.join(DATA_DIR, 'db.json');

// Interface for DB
interface DatabaseSchema {
  galleries: Record<string, {
    id: string;
    title: string;
    photographerName: string;
    clientName: string;
    createdAt: string;
  }>;
  photos: Record<string, any[]>; // Indexed by galleryId
  pins: Record<string, any[]>;      // Indexed by photoId
  activities: any[];                 // List of all ActivityLog
}

// Initial DB state
const initialDb: DatabaseSchema = {
  galleries: {},
  photos: {},
  pins: {},
  activities: [],
};

// Helper to read DB
function readDb(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Error reading db file, falling back to memory', err);
  }
  return initialDb;
}

// Helper to write DB
function writeDb(data: DatabaseSchema) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing to db file', err);
  }
}

// Initialize database file if not present
if (!fs.existsSync(DB_FILE)) {
  writeDb(initialDb);
}

const app = express();
const PORT = 3000;

// Increase limit to handle high-resolution encrypted Base64 image uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// --- API ROUTES ---

// 1. Create a dynamic gallery
app.post('/api/galleries', (req, res) => {
  const { title, photographerName, clientName } = req.body;
  if (!title) {
    return res.status(400).json({ error: 'Gallery title is required' });
  }

  const db = readDb();
  const id = Math.random().toString(36).substring(2, 11);
  const newGallery = {
    id,
    title,
    photographerName: photographerName || 'Photographer',
    clientName: clientName || 'Client',
    createdAt: new Date().toISOString(),
  };

  db.galleries[id] = newGallery;
  db.photos[id] = [];
  
  // Log activity
  const logId = Math.random().toString(36).substring(2, 11);
  db.activities.push({
    id: logId,
    galleryId: id,
    actor: 'Photographer',
    action: 'created_gallery',
    details: `Created gallery "${title}" for client "${clientName}"`,
    createdAt: new Date().toISOString(),
  });

  writeDb(db);
  res.json(newGallery);
});

// 2. Get specific gallery metadata
app.get('/api/galleries/:id', (req, res) => {
  const { id } = req.params;
  const db = readDb();
  const gallery = db.galleries[id];
  if (!gallery) {
    return res.status(404).json({ error: 'Gallery not found' });
  }
  res.json(gallery);
});

// 3. Upload encrypted photo
app.post('/api/galleries/:id/photos', (req, res) => {
  const { id: galleryId } = req.params;
  const { name, size, type, encryptedOriginal, encryptedThumbnail } = req.body;

  if (!encryptedOriginal || !encryptedThumbnail) {
    return res.status(400).json({ error: 'Missing encrypted image assets' });
  }

  const db = readDb();
  if (!db.galleries[galleryId]) {
    return res.status(404).json({ error: 'Gallery not found' });
  }

  // Generate unique file IDs for encrypted assets
  const thumbnailId = `${galleryId}_thumbnail_${Math.random().toString(36).substring(2, 11)}.enc`;
  const originalId = `${galleryId}_original_${Math.random().toString(36).substring(2, 11)}.enc`;

  // Write base64 data to individual files in the uploads folder
  try {
    fs.writeFileSync(path.join(UPLOADS_DIR, thumbnailId), encryptedThumbnail, 'utf-8');
    fs.writeFileSync(path.join(UPLOADS_DIR, originalId), encryptedOriginal, 'utf-8');
  } catch (err) {
    console.error('Failed to write encrypted files on disk', err);
    return res.status(500).json({ error: 'Failed to write encrypted assets on disk' });
  }

  // Create photo database representation
  const photoId = Math.random().toString(36).substring(2, 11);
  const newPhoto = {
    id: photoId,
    name: name || 'Photo',
    size: size || 0,
    type: type || 'image/jpeg',
    uploadedAt: new Date().toISOString(),
    status: 'pending',
    rating: 0,
    encryptedThumbnailId: thumbnailId,
    encryptedOriginalId: originalId,
  };

  db.photos[galleryId] = db.photos[galleryId] || [];
  db.photos[galleryId].push(newPhoto);
  db.pins[photoId] = [];

  // Log activity
  const logId = Math.random().toString(36).substring(2, 11);
  db.activities.push({
    id: logId,
    galleryId,
    actor: 'Photographer',
    action: 'uploaded_photo',
    details: `Uploaded photo "${name}" (${(size / (1024 * 1024)).toFixed(2)} MB)`,
    createdAt: new Date().toISOString(),
  });

  writeDb(db);
  res.json(newPhoto);
});

// 4. Get all photos for a gallery
app.get('/api/galleries/:id/photos', (req, res) => {
  const { id: galleryId } = req.params;
  const db = readDb();
  if (!db.galleries[galleryId]) {
    return res.status(404).json({ error: 'Gallery not found' });
  }
  const photos = db.photos[galleryId] || [];
  res.json(photos);
});

// 5. Download custom encrypted file asset (served as text/octet-stream encryption contents)
app.get('/api/uploads/:fileId', (req, res) => {
  const { fileId } = req.params;
  
  // Basic security check to prevent directory traversal
  if (fileId.includes('..') || fileId.includes('/') || fileId.includes('\\')) {
    return res.status(400).json({ error: 'Invalid asset reference' });
  }

  const filePath = path.join(UPLOADS_DIR, fileId);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Encrypted asset not found' });
  }

  try {
    const encryptedData = fs.readFileSync(filePath, 'utf-8');
    res.setHeader('Content-Type', 'text/plain');
    res.send(encryptedData);
  } catch (err) {
    console.error('Error serving asset', err);
    res.status(500).json({ error: 'Error reading encrypted asset' });
  }
});

// 6. Delete a photo
app.delete('/api/galleries/:galleryId/photos/:photoId', (req, res) => {
  const { galleryId, photoId } = req.params;
  const db = readDb();
  
  const photos = db.photos[galleryId] || [];
  const index = photos.findIndex(p => p.id === photoId);
  if (index === -1) {
    return res.status(404).json({ error: 'Photo not found' });
  }

  const [photo] = photos.splice(index, 1);
  
  // Delete physical files
  try {
    const thumbPath = path.join(UPLOADS_DIR, photo.encryptedThumbnailId);
    const origPath = path.join(UPLOADS_DIR, photo.encryptedOriginalId);
    if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    if (fs.existsSync(origPath)) fs.unlinkSync(origPath);
  } catch (err) {
    console.error('Error deleting static assets', err);
  }

  // Delete pins
  delete db.pins[photoId];

  // Log activity
  const logId = Math.random().toString(36).substring(2, 11);
  db.activities.push({
    id: logId,
    galleryId,
    actor: 'Photographer',
    action: 'deleted_photo',
    details: `Deleted photo "${photo.name}"`,
    createdAt: new Date().toISOString(),
  });

  writeDb(db);
  res.json({ success: true });
});

// 7. Add client feedback pin to a photo
app.post('/api/photos/:photoId/pins', (req, res) => {
  const { photoId } = req.params;
  const { x, y, comment, author, adjustments } = req.body;

  if (comment === undefined || author === undefined) {
    return res.status(400).json({ error: 'Comment and author are required' });
  }

  const db = readDb();
  db.pins[photoId] = db.pins[photoId] || [];

  const newPin = {
    id: Math.random().toString(36).substring(2, 11),
    photoId,
    x: x || 50,
    y: y || 50,
    comment,
    author,
    createdAt: new Date().toISOString(),
    adjustments: adjustments || { exposure: 0, contrast: 0, temperature: 0, crop: null },
    replies: [],
  };

  db.pins[photoId].push(newPin);

  // Find gallery ID for logging
  let targetGalleryId = '';
  for (const gid of Object.keys(db.photos)) {
    if (db.photos[gid].some(p => p.id === photoId)) {
      targetGalleryId = gid;
      break;
    }
  }

  if (targetGalleryId) {
    const logId = Math.random().toString(36).substring(2, 11);
    db.activities.push({
      id: logId,
      galleryId: targetGalleryId,
      actor: author,
      action: 'added_feedback',
      details: `Added feedback comment: "${comment.substring(0, 40)}${comment.length > 40 ? '...' : ''}"`,
      createdAt: new Date().toISOString(),
    });
  }

  writeDb(db);
  res.json(newPin);
});

// 8. Get all pins for a photo
app.get('/api/photos/:photoId/pins', (req, res) => {
  const { photoId } = req.params;
  const db = readDb();
  const pins = db.pins[photoId] || [];
  res.json(pins);
});

// 9. Update photo status (Approved, Retouch request, etc) and rating
app.post('/api/photos/:photoId/status', (req, res) => {
  const { photoId } = req.params;
  const { status, rating, actor } = req.body;

  const db = readDb();
  let foundPhoto: any = null;
  let targetGalleryId = '';

  for (const gid of Object.keys(db.photos)) {
    const photo = db.photos[gid].find(p => p.id === photoId);
    if (photo) {
      foundPhoto = photo;
      targetGalleryId = gid;
      break;
    }
  }

  if (!foundPhoto) {
    return res.status(404).json({ error: 'Photo not found' });
  }

  if (status !== undefined) foundPhoto.status = status;
  if (rating !== undefined) foundPhoto.rating = rating;

  // Log activity
  if (targetGalleryId) {
    const logId = Math.random().toString(36).substring(2, 11);
    const actionLabel = status === 'approved' ? 'approved_photo' : (status === 'retouch' ? 'requested_retouch' : 'rated_photo');
    const displayMsg = status 
      ? `Updated photo "${foundPhoto.name}" state to ${status.toUpperCase()}`
      : `Rated photo "${foundPhoto.name}" with ${rating} stars`;
    
    db.activities.push({
      id: logId,
      galleryId: targetGalleryId,
      actor: actor || 'Client',
      action: actionLabel,
      details: displayMsg,
      createdAt: new Date().toISOString(),
    });
  }

  writeDb(db);
  res.json(foundPhoto);
});

// 10. Reply to an existing feedback pin
app.post('/api/photos/:photoId/pins/:pinId/replies', (req, res) => {
  const { photoId, pinId } = req.params;
  const { comment, author } = req.body;

  if (!comment || !author) {
    return res.status(400).json({ error: 'Comment and author are required' });
  }

  const db = readDb();
  const pins = db.pins[photoId] || [];
  const pin = pins.find(p => p.id === pinId);

  if (!pin) {
    return res.status(404).json({ error: 'Pin not found' });
  }

  const newReply = {
    id: Math.random().toString(36).substring(2, 11),
    author,
    comment,
    createdAt: new Date().toISOString(),
  };

  pin.replies = pin.replies || [];
  pin.replies.push(newReply);

  // Find gallery ID for logging
  let targetGalleryId = '';
  for (const gid of Object.keys(db.photos)) {
    if (db.photos[gid].some(p => p.id === photoId)) {
      targetGalleryId = gid;
      break;
    }
  }

  if (targetGalleryId) {
    const logId = Math.random().toString(36).substring(2, 11);
    db.activities.push({
      id: logId,
      galleryId: targetGalleryId,
      actor: author,
      action: 'reply_added',
      details: `Replied to feedback thread: "${comment.substring(0, 40)}${comment.length > 40 ? '...' : ''}"`,
      createdAt: new Date().toISOString(),
    });
  }

  writeDb(db);
  res.json(newReply);
});

// 11. Delete feedback pin
app.delete('/api/photos/:photoId/pins/:pinId', (req, res) => {
  const { photoId, pinId } = req.params;
  const db = readDb();
  const pins = db.pins[photoId] || [];
  const index = pins.findIndex(p => p.id === pinId);
  if (index === -1) {
    return res.status(404).json({ error: 'Pin not found' });
  }

  pins.splice(index, 1);
  writeDb(db);
  res.json({ success: true });
});

// 12. Fetch activity log for a gallery
app.get('/api/galleries/:id/activity', (req, res) => {
  const { id } = req.params;
  const db = readDb();
  const list = db.activities.filter(a => a.galleryId === id);
  // Sort reverse chronological
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json(list);
});

// 13. Heartbeat health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date() });
});


// --- INTEGRATING VITE DEV SERVER OR STATIC BUILT FILES ---

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    // Support Express SPA routing
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
