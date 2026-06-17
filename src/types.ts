/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Gallery {
  id: string;
  title: string;
  photographerName: string;
  clientName: string;
  createdAt: string;
}

export interface Photo {
  id: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
  status: 'pending' | 'approved' | 'retouch' | 'rejected';
  rating: number; // 0 to 5
  encryptedThumbnailId: string;
  encryptedOriginalId: string;
}

export interface AdjustmentSuggestion {
  exposure: number;     // -100 to 100 corresponding to visual offset
  contrast: number;     // -100 to 100
  temperature: number;  // -100 to 100 (blue to amber)
  crop: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
}

export interface CommentReply {
  id: string;
  author: string;
  comment: string;
  createdAt: string;
}

export interface Pin {
  id: string;
  photoId: string;
  x: number; // 0 to 100 (percentage coordinate of display)
  y: number; // 0 to 100 (percentage coordinate of display)
  comment: string;
  author: string;
  createdAt: string;
  adjustments: AdjustmentSuggestion;
  replies: CommentReply[];
}

export interface ActivityLog {
  id: string;
  galleryId: string;
  actor: string;
  action: string;
  details: string;
  createdAt: string;
}
