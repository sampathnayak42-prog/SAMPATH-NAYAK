/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Camera, Shield, Users, ArrowRight, Lock, Sparkles, FolderLock } from 'lucide-react';
import { motion } from 'motion/react';
import { generateGalleryKey, exportKeyToHashString, encryptBlob, generateThumbnail } from '../lib/encryption';

interface WelcomeScreenProps {
  onGalleryLoaded: (galleryId: string, keyStr: string, isPhotographer: boolean) => void;
}

export default function WelcomeScreen({ onGalleryLoaded }: WelcomeScreenProps) {
  const [title, setTitle] = useState('');
  const [photographer, setPhotographer] = useState('');
  const [client, setClient] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [accessUrl, setAccessUrl] = useState('');
  const [errorError, setErrorError] = useState('');

  // Generates a mock picture inside JS and uploads it to show off E2EE immediately
  const createMockPhotoBlob = (theme: 'golden' | 'cyan' | 'monochrome', text: string): Promise<Blob> => {
    return new Promise((resolve) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Draw dramatic photographer backdrop
        let grad = ctx.createLinearGradient(0, 0, 1920, 1280);
        if (theme === 'golden') {
          grad.addColorStop(0, '#110c03');
          grad.addColorStop(0.5, '#4a2c00');
          grad.addColorStop(1, '#ff9000');
        } else if (theme === 'cyan') {
          grad.addColorStop(0, '#001a1a');
          grad.addColorStop(0.6, '#004d4d');
          grad.addColorStop(1, '#00ffff');
        } else {
          grad.addColorStop(0, '#111111');
          grad.addColorStop(0.5, '#333333');
          grad.addColorStop(1, '#cccccc');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 1920, 1280);

        // Abstract studio lighting shapes
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.beginPath();
        ctx.arc(960, 640, 400, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 15; i++) {
          ctx.beginPath();
          ctx.arc(960, 640, 100 + i * 50, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Draw professional typography
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.font = 'bold 72px "Inter", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(text, 960, 600);

        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.font = '36px "JetBrains Mono", monospace';
        ctx.fillText('[ SECURE ZERO-KNOWLEDGE PREVIEW ]', 960, 680);

        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.font = '24px "Inter", sans-serif';
        ctx.fillText('Resolution: 1920x1280 (High-Res Format) · End-to-End Encrypted', 960, 740);
      }
      canvas.toBlob((blob) => {
        resolve(blob || new Blob());
      }, 'image/jpeg', 0.9);
    });
  };

  const handleCreateGallery = async (presetDemo = false) => {
    setErrorError('');
    setIsLoading(true);
    try {
      const galleryTitle = presetDemo ? "Cinematic Sunset Series" : title;
      const photographerName = presetDemo ? "Elena Rostova" : photographer;
      const clientName = presetDemo ? "Vogue Editorial Team" : client;

      if (!galleryTitle.trim()) {
        setErrorError('Please enter a gallery title.');
        setIsLoading(false);
        return;
      }

      // Generate local symmetric key
      const key = await generateGalleryKey();
      const backupKeyStr = await exportKeyToHashString(key);

      // Save gallery on Express backend
      const res = await fetch('/api/galleries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: galleryTitle,
          photographerName: photographerName || 'Photographer',
          clientName: clientName || 'Client',
        }),
      });

      if (!res.ok) throw new Error('Failed to save gallery structure.');
      const galleryData = await res.json();

      // If presetDemo, generate, encrypt, and upload 3 E2EE high-res mock cards
      if (presetDemo) {
        const mockPhotos = [
          { theme: 'golden' as const, text: 'Golden Hour Silhouette', name: 'Golden_Hour_Model_01.jpg' },
          { theme: 'cyan' as const, text: 'Neon Noir Editorial', name: 'Cyberpunk_Look_04.jpg' },
          { theme: 'monochrome' as const, text: 'Minimalist Monolith Cover', name: 'Raw_Studio_Composition.jpg' },
        ];

        for (const photo of mockPhotos) {
          const rawBlob = await createMockPhotoBlob(photo.theme, photo.text);
          const thumbBlob = await generateThumbnail(new File([rawBlob], photo.name), 400, 300);

          // E2EE encrypt both blobs using the CryptoKey
          const encryptedOriginal = await encryptBlob(rawBlob, key);
          const encryptedThumbnail = await encryptBlob(thumbBlob, key);

          // Upload payload
          await fetch(`/api/galleries/${galleryData.id}/photos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: photo.name,
              size: rawBlob.size,
              type: 'image/jpeg',
              encryptedOriginal,
              encryptedThumbnail,
            }),
          });
        }
      }

      // Load gallery as Photographer
      onGalleryLoaded(galleryData.id, backupKeyStr, true);
    } catch (err: any) {
      console.error(err);
      setErrorError(err.message || 'System error during E2EE setup.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAccessGallery = () => {
    setErrorError('');
    if (!accessUrl) {
      setErrorError('Please provide a secure sharing link or key string.');
      return;
    }

    try {
      // Expecting standard link containing /gallery/[id]#[key_str] OR just a key_str if they are entering manually
      let urlStr = accessUrl.trim();
      let galleryId = '';
      let keyStr = '';

      if (urlStr.includes('#')) {
        const parts = urlStr.split('#');
        keyStr = parts[1];
        
        // Find gallery ID in url before hash
        const leftSide = parts[0];
        const match = leftSide.match(/\/gallery\/([a-zA-Z0-9_-]+)/);
        if (match) {
          galleryId = match[1];
        } else {
          // Fallback, see if is path segment
          const segments = leftSide.split('/');
          galleryId = segments[segments.length - 1];
        }
      } else if (urlStr.includes('/gallery/')) {
        // Shared URL but forgot hash
        setErrorError('Check shared URL. It is missing the decryption key suffix (#...).');
        return;
      } else {
        // User entered a raw string sequence - prompt them
        setErrorError('Please paste the complete sharing URL with the decryption key fragment.');
        return;
      }

      if (!galleryId || !keyStr) {
        setErrorError('Failed to parse a valid gallery identity and cryptographic key from input.');
        return;
      }

      onGalleryLoaded(galleryId, keyStr, false);
    } catch (e) {
      setErrorError('Failed to interpret link format. Try pasting the exact shared path.');
    }
  };

  return (
    <div id="welcome_screen" className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col justify-between font-sans">
      {/* Header */}
      <header id="welcome_header" className="max-w-7xl mx-auto w-full px-6 py-6 flex justify-between items-center border-b border-neutral-900">
        <div className="flex items-center space-x-2">
          <div className="p-2 bg-neutral-900 rounded-lg border border-neutral-800">
            <Camera className="w-5 h-5 text-amber-500" />
          </div>
          <span className="font-semibold tracking-tight text-lg">Secure Photo Portal</span>
        </div>
        <div className="flex items-center space-x-2 text-xs text-neutral-400 bg-neutral-900/60 px-3 py-1.5 rounded-full border border-neutral-800">
          <Shield className="w-3.5 h-3.5 text-emerald-500" />
          <span>Zero-Knowledge AES-GCM Encryption Active</span>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto w-full px-6 py-12 lg:py-20 flex-grow grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        {/* Left Side: Creative Pitch */}
        <div id="marketing_copy" className="lg:col-span-6 space-y-6 lg:pr-8">
          <div className="inline-flex items-center space-x-2 bg-amber-500/10 text-amber-400 px-3 py-1 rounded-full text-xs font-medium border border-amber-500/20">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Built for Elite Photography Studios</span>
          </div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-none">
            Secure client proofing, <span className="text-amber-500">fully encrypted.</span>
          </h1>
          <p className="text-neutral-400 text-base sm:text-lg max-w-xl leading-relaxed">
            Protect your editorial work, fashion series, and private client content. 
            Photos are encrypted in-browser before upload. Only the client holds the key to unlock high-res assets, provide feedback, and make visual edits.
          </p>

          {/* Quick Demo Segment */}
          <div className="pt-4 max-w-xl">
            <div className="p-4 bg-neutral-900/40 rounded-xl border border-neutral-800/80 space-y-4">
              <div className="flex items-start space-x-3">
                <div className="p-2 bg-amber-500/20 rounded-lg text-amber-400 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-neutral-200">Want to see how it works instantly?</h4>
                  <p className="text-xs text-neutral-400 mt-0.5">Explore the portal immediately with a pre-populated cinematic photography catalog encrypted client-side in seconds.</p>
                </div>
              </div>
              <button
                id="btn_demo_gallery"
                onClick={() => handleCreateGallery(true)}
                disabled={isLoading}
                className="w-full flex items-center justify-center space-x-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-black px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer select-none transition shadow-lg shadow-amber-500/10 disabled:opacity-50"
              >
                {isLoading ? (
                  <span>Generating Secure Demo Vault...</span>
                ) : (
                  <>
                    <span>Load Cinematic Demo Gallery</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right Side: Options Portal */}
        <div id="setup_options" className="lg:col-span-6 space-y-6">
          <div className="bg-neutral-900 rounded-2xl border border-neutral-800 p-6 sm:p-8 space-y-6">
            {/* Nav tabs for Create / Join */}
            <div className="grid grid-cols-2 gap-2 bg-neutral-950 p-1.5 rounded-xl border border-neutral-850">
              <button className="py-2.5 text-sm font-medium rounded-lg text-center bg-neutral-900 border border-neutral-800 text-white shadow shadow-black">
                Photographer Hub
              </button>
              <div className="py-2.5 text-sm font-medium rounded-lg text-center text-neutral-400 flex items-center justify-center space-x-2">
                <span>Client Lounge</span>
              </div>
            </div>

            {errorError && (
              <div className="p-3 bg-red-950/50 border border-red-500/30 rounded-xl text-red-400 text-xs text-center font-medium">
                {errorError}
              </div>
            )}

            {/* Split Panels: Create Section */}
            <div className="space-y-4">
              <div className="flex items-center space-x-2 font-semibold text-sm text-neutral-300">
                <FolderLock className="w-4 h-4 text-neutral-400" />
                <span>Create E2EE Portfolio Gallery</span>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label htmlFor="title" className="block text-[11px] font-medium text-neutral-400 uppercase tracking-wider mb-1.5">Gallery / Shoot Title</label>
                  <input
                    id="title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Autumn Fashion Editorial Vogue"
                    className="w-full bg-neutral-950/80 border border-neutral-800 rounded-lg px-3 py-2 text-sm text-white placeholder-neutral-600 focus:outline-none focus:border-amber-500/50"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="photographer" className="block text-[11px] font-medium text-neutral-400 uppercase tracking-wider mb-1.5">Photographer Name</label>
                    <input
                      id="photographer"
                      type="text"
                      value={photographer}
                      onChange={(e) => setPhotographer(e.target.value)}
                      placeholder="e.g. Elena Rostova"
                      className="w-full bg-neutral-950/80 border border-neutral-800 rounded-lg px-3 py-2 text-sm text-white placeholder-neutral-600 focus:outline-none focus:border-amber-500/50"
                    />
                  </div>
                  <div>
                    <label htmlFor="client" className="block text-[11px] font-medium text-neutral-400 uppercase tracking-wider mb-1.5">Client Identity</label>
                    <input
                      id="client"
                      type="text"
                      value={client}
                      onChange={(e) => setClient(e.target.value)}
                      placeholder="e.g. Vogue Editorial"
                      className="w-full bg-neutral-950/80 border border-neutral-800 rounded-lg px-3 py-2 text-sm text-white placeholder-neutral-600 focus:outline-none focus:border-amber-500/50"
                    />
                  </div>
                </div>
              </div>

              <button
                id="btn_create_gallery"
                onClick={() => handleCreateGallery(false)}
                disabled={isLoading}
                className="w-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 px-4 py-3 rounded-lg text-sm font-semibold flex items-center justify-center space-x-2 cursor-pointer transition disabled:opacity-50 mt-2"
              >
                {isLoading ? (
                  <span>Initializing Secure Key Exchange...</span>
                ) : (
                  <>
                    <span>Generate Secure E2EE Gallery</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>

            {/* Divider */}
            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-neutral-800/80"></span>
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-neutral-900 px-3 text-[10px] tracking-widest text-neutral-500 font-semibold uppercase">Or Join Shared Portfolio</span>
              </div>
            </div>

            {/* Access section */}
            <div className="space-y-4">
              <div className="flex items-center space-x-2 font-semibold text-sm text-neutral-300">
                <Users className="w-4 h-4 text-neutral-400" />
                <span>Secure Client Access Token</span>
              </div>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Paste the customized collaboration link provided by your photographer. 
                The URL fragment contains the zero-knowledge key necessary to decrypt high-res previews in your browser.
              </p>
              <div className="space-y-3">
                <input
                  id="access_url"
                  type="text"
                  value={accessUrl}
                  onChange={(e) => setAccessUrl(e.target.value)}
                  placeholder="Paste URL (e.g. https://.../gallery/xyz#keyspace)"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-3 py-2.5 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-emerald-500/40 font-mono"
                />
                <button
                  id="btn_access_gallery"
                  onClick={handleAccessGallery}
                  className="w-full bg-neutral-800 hover:bg-neutral-700 text-white px-4 py-3 rounded-lg text-sm font-semibold flex items-center justify-center space-x-2 cursor-pointer transition border border-neutral-700"
                >
                  <span>Open Client Proofing Lounge</span>
                  <Lock className="w-4 h-4 text-neutral-400" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer id="welcome_footer" className="max-w-7xl mx-auto w-full px-6 py-6 border-t border-neutral-900 text-center flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
        <div>
          <span>© 1933-2026 Professional Photographic Association. Zero-Knowledge Proofs in Application.</span>
        </div>
        <div className="flex items-center space-x-4">
          <span className="flex items-center"><Shield className="w-3.5 h-3.5 text-emerald-500 mr-1" /> End-to-End Encrypted</span>
          <span>·</span>
          <span>Web Crypto API Compliant</span>
        </div>
      </footer>
    </div>
  );
}
