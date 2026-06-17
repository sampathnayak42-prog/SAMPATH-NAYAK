/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Generates a high-entropy symmetric master key using AES-GCM 256
 */
export async function generateGalleryKey(): Promise<CryptoKey> {
  return await window.crypto.subtle.generateKey(
    {
      name: 'AES-GCM',
      length: 256,
    },
    true, // extractable
    ['encrypt', 'decrypt']
  );
}

/**
 * Exports a CryptoKey to a web-safe Base64 string for URL hash sharing
 */
export async function exportKeyToHashString(key: CryptoKey): Promise<string> {
  const exported = await window.crypto.subtle.exportKey('raw', key);
  return arrayBufferToBase64(exported);
}

/**
 * Imports a CryptoKey from a web-safe Base64 string obtained from the URL hash
 */
export async function importKeyFromHashString(base64Str: string): Promise<CryptoKey> {
  const buffer = base64ToUint8Array(base64Str);
  return await window.crypto.subtle.importKey(
    'raw',
    buffer,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a binary Blob using AES-GCM with a randomized 12-byte initialization vector (IV)
 */
export async function encryptBlob(blob: Blob, key: CryptoKey): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const iv = window.crypto.getRandomValues(new Uint8Array(12));

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv,
    },
    key,
    arrayBuffer
  );

  // Combine IV and Ciphertext into a single buffer
  const combinedBuffer = new Uint8Array(iv.length + encryptedBuffer.byteLength);
  combinedBuffer.set(iv, 0);
  combinedBuffer.set(new Uint8Array(encryptedBuffer), iv.length);

  return arrayBufferToBase64(combinedBuffer.buffer);
}

/**
 * Decrypts an encrypted Base64 string back into a standard Blob representation
 */
export async function decryptBlob(encryptedBase64: string, mimeType: string, key: CryptoKey): Promise<Blob> {
  const combinedBuffer = base64ToUint8Array(encryptedBase64);
  
  // Extract IV (first 12 bytes)
  const iv = combinedBuffer.slice(0, 12);
  // Extract ciphertext
  const ciphertext = combinedBuffer.slice(12);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv,
    },
    key,
    ciphertext
  );

  return new Blob([decryptedBuffer], { type: mimeType });
}

/**
 * Performance-optimized, stack-safe ArrayBuffer to Base64 encoder using chunking
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 8192; // chunk size to prevent call stack overflow
  for (let i = 0; i < bytes.length; i += chunk) {
    const arr = Array.from(bytes.subarray(i, i + chunk));
    binary += String.fromCharCode.apply(null, arr as number[]);
  }
  return window.btoa(binary);
}

/**
 * Stack-safe Base64 to Uint8Array decoder
 */
function base64ToUint8Array(base64Str: string): Uint8Array {
  const binaryString = window.atob(base64Str);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * High-performance client-side image resizer for generating thumbnails
 */
export function generateThumbnail(file: File, maxWidth = 480, maxHeight = 360): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Maintain aspect ratio
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D context not available'));
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Canvas compress failed'));
            }
          },
          'image/jpeg',
          0.82 // high-quality optimized JPEG compression
        );
      };
      img.onerror = () => reject(new Error('Image parser failed'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(file);
  });
}
