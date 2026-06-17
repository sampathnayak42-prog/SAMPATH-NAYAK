/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Camera, 
  Shield, 
  Users, 
  Lock, 
  ArrowLeft, 
  Plus, 
  Trash2, 
  Download, 
  Check, 
  X, 
  MessageSquare, 
  Sliders, 
  Crop, 
  Activity, 
  Share2, 
  RefreshCw, 
  Star, 
  Send,
  Eye,
  AlertTriangle,
  Info
} from 'lucide-react';
import WelcomeScreen from './components/WelcomeScreen';
import { 
  decryptBlob, 
  encryptBlob, 
  generateThumbnail, 
  importKeyFromHashString 
} from './lib/encryption';
import { 
  Gallery, 
  Photo, 
  Pin, 
  ActivityLog, 
  AdjustmentSuggestion 
} from './types';

export default function App() {
  // Gallery state
  const [galleryId, setGalleryId] = useState<string | null>(null);
  const [cryptoKeyStr, setCryptoKeyStr] = useState<string | null>(null);
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [isPhotographer, setIsPhotographer] = useState(true);
  
  const [galleryMeta, setGalleryMeta] = useState<Gallery | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  // Selection states
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [selectedPin, setSelectedPin] = useState<Pin | null>(null);
  const [decryptedPreviews, setDecryptedPreviews] = useState<Record<string, string>>({}); // photoId -> Object URL
  const [originalDecrypted, setOriginalDecrypted] = useState<string | null>(null); // current full photo URL
  const [decryptingOriginalId, setDecryptingOriginalId] = useState<string | null>(null);

  // New feedback / pinpoint coordinates status
  const [showPlacementTip, setShowPlacementTip] = useState(true);
  const [isPinpointToolActive, setIsPinpointToolActive] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [authorName, setAuthorName] = useState('');
  
  // Active client-side interactive feedback preview sliders
  const [sliders, setSliders] = useState<AdjustmentSuggestion>({
    exposure: 0,
    contrast: 0,
    temperature: 0,
    crop: null
  });

  // Photo uploading flow states
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Thread replies
  const [replyInput, setReplyInput] = useState('');

  // Status / filter settings
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'retouch'>('all');
  const [notification, setNotification] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Parse URL hash for shared view on load
  useEffect(() => {
    const handleHashAndPath = () => {
      const path = window.location.pathname;
      const hash = window.location.hash;
      const match = path.match(/\/gallery\/([a-zA-Z0-9_-]+)/);
      if (match && hash) {
        const id = match[1];
        const key = hash.replace('#', '');
        onGalleryLoaded(id, key, false); // load client mode
      }
    };
    handleHashAndPath();
  }, []);

  // Set local identity based on user mode
  useEffect(() => {
    if (galleryMeta) {
      setAuthorName(isPhotographer ? galleryMeta.photographerName : galleryMeta.clientName);
    }
  }, [galleryMeta, isPhotographer]);

  // Load E2E cryptographic keys from hash string
  const onGalleryLoaded = async (id: string, keyStr: string, isPhotoUser: boolean) => {
    try {
      setGalleryId(id);
      setCryptoKeyStr(keyStr);
      setIsPhotographer(isPhotoUser);
      
      showBanner('success', 'Zero-knowledge secure handshake initiated');
      
      const key = await importKeyFromHashString(keyStr);
      setCryptoKey(key);

      // Fetch metadata from backend
      const res = await fetch(`/api/galleries/${id}`);
      if (!res.ok) {
        throw new Error('This gallery does not exist or has expired.');
      }
      const data = await res.json();
      setGalleryMeta(data);

      // Update native React location path without triggering complete reload
      const expectedPath = `/gallery/${id}`;
      if (window.location.pathname !== expectedPath) {
        window.history.pushState(null, '', `${expectedPath}#${keyStr}`);
      }

      // Load photographs list & audit logs
      fetchPhotosAndMetadata(id, key);
    } catch (err: any) {
      showBanner('error', err.message || 'Key parsing failed.');
      // Restart state
      setGalleryId(null);
      setCryptoKeyStr(null);
    }
  };

  // Fetch photos & decrypt thumbnails in real-time
  const fetchPhotosAndMetadata = async (targetId: string, activeKey: CryptoKey) => {
    try {
      const res = await fetch(`/api/galleries/${targetId}/photos`);
      if (!res.ok) return;
      const photosList: Photo[] = await res.json();
      setPhotos(photosList);

      // Decrypt thumbnails on-the-fly inside customer sandbox
      photosList.forEach(async (photo) => {
        if (!decryptedPreviews[photo.id]) {
          try {
            const assetRes = await fetch(`/api/uploads/${photo.encryptedThumbnailId}`);
            if (assetRes.ok) {
              const base64Encrypted = await assetRes.text();
              const decryptedBlob = await decryptBlob(base64Encrypted, 'image/jpeg', activeKey);
              const objectUrl = URL.createObjectURL(decryptedBlob);
              setDecryptedPreviews(prev => ({
                ...prev,
                [photo.id]: objectUrl
              }));
            }
          } catch (e) {
            console.error('Thumbnail decryption failed for id:', photo.id, e);
          }
        }
      });

      // Fetch activity logs
      const actRes = await fetch(`/api/galleries/${targetId}/activity`);
      if (actRes.ok) {
        const list = await actRes.json();
        setActivities(list);
      }
    } catch (err) {
      console.error('Fetch gallery details fell back', err);
    }
  };

  // Triggers background refresh with animation indicator
  const handleManualRefresh = () => {
    if (galleryId && cryptoKey) {
      fetchPhotosAndMetadata(galleryId, cryptoKey);
      if (selectedPhoto) {
        fetchPinsForPhoto(selectedPhoto.id);
      }
      showBanner('info', 'Secure assets refreshed and synchronized');
    }
  };

  // Fetch pinpoint comments for currently active photo
  const fetchPinsForPhoto = async (photoId: string) => {
    try {
      const res = await fetch(`/api/photos/${photoId}/pins`);
      if (res.ok) {
        const pinsList = await res.json();
        setPins(pinsList);
        
        // Select pin if same coordinates
        if (selectedPin) {
          const updated = pinsList.find((p: Pin) => p.id === selectedPin.id);
          setSelectedPin(updated || null);
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Select photo and decrypt high-resolution original asset
  const handlePhotoSelect = async (photo: Photo) => {
    setSelectedPhoto(photo);
    setSelectedPin(null);
    setOriginalDecrypted(null);
    setSliders({ exposure: 0, contrast: 0, temperature: 0, crop: null });
    
    if (!cryptoKey) return;
    
    setDecryptingOriginalId(photo.id);
    try {
      const res = await fetch(`/api/uploads/${photo.encryptedOriginalId}`);
      if (res.ok) {
        const base64Str = await res.text();
        const decryptedBlob = await decryptBlob(base64Str, photo.type, cryptoKey);
        const objectUrl = URL.createObjectURL(decryptedBlob);
        setOriginalDecrypted(objectUrl);
      } else {
        showBanner('error', 'Failed to retrieve encrypted high-resolution original');
      }
    } catch (err) {
      console.error('Original decryption fail', err);
      showBanner('error', 'Symmetric key mismatch or missing asset block.');
    } finally {
      setDecryptingOriginalId(null);
    }

    // Load pinpoint visual reviews
    fetchPinsForPhoto(photo.id);
  };

  // Trigger feedback pin adjustments on selected preview
  const applyPinSettings = (pin: Pin) => {
    setSelectedPin(pin);
    if (pin.adjustments) {
      setSliders(pin.adjustments);
    }
  };

  // Upload high-resolution original + thumbnail E2E encrypted in browser
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !galleryId || !cryptoKey) return;

    setIsUploading(true);
    setUploadProgress(10);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadProgress(25);

      try {
        // Step A: Client-side generating thumbnail
        const thumbnailBlob = await generateThumbnail(file, 480, 360);
        setUploadProgress(50);

        // Step B: Zero-knowledge Browser Encryption using symmetric key (AES-GCM 256)
        const encryptedOriginalBase64 = await encryptBlob(file, cryptoKey);
        setUploadProgress(75);
        const encryptedThumbnailBase64 = await encryptBlob(thumbnailBlob, cryptoKey);
        setUploadProgress(85);

        // Step C: Send ciphertext payloads securely to server
        const uploadResponse = await fetch(`/api/galleries/${galleryId}/photos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: file.name,
            size: file.size,
            type: file.type,
            encryptedOriginal: encryptedOriginalBase64,
            encryptedThumbnail: encryptedThumbnailBase64
          })
        });

        if (!uploadResponse.ok) {
          throw new Error('E2E cipher transit failed.');
        }

        const newPhoto: Photo = await uploadResponse.json();
        
        // Decrypt generated preview immediately to avoid blank display
        const thumbUrl = URL.createObjectURL(thumbnailBlob);
        setDecryptedPreviews(prev => ({ ...prev, [newPhoto.id]: thumbUrl }));

        showBanner('success', `Encrypted "${file.name}" uploaded successfully`);
      } catch (err: any) {
        showBanner('error', err.message || `Failed to process portfolio file: ${file.name}`);
      }
    }

    setUploadProgress(100);
    setTimeout(() => {
      setIsUploading(false);
      setUploadProgress(0);
      fetchPhotosAndMetadata(galleryId, cryptoKey);
    }, 400);
  };

  // Quick Client grading status change (Approved, Retouch, Revise rating)
  const updatePhotoGrade = async (targetPhotoId: string, changes: { status?: 'approved' | 'retouch' | 'pending'; rating?: number }) => {
    try {
      const res = await fetch(`/api/photos/${targetPhotoId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...changes,
          actor: authorName || (isPhotographer ? 'Photographer' : 'Client')
        })
      });

      if (res.ok) {
        const updatedPhoto = await res.json();
        
        // Update local list
        setPhotos(prev => prev.map(p => p.id === targetPhotoId ? { ...p, ...changes } : p));
        if (selectedPhoto && selectedPhoto.id === targetPhotoId) {
          setSelectedPhoto(prev => prev ? { ...prev, ...changes } : null);
        }

        showBanner('success', `Proofing feedback logged for metadata`);
        if (galleryId && cryptoKey) {
          fetchPhotosAndMetadata(galleryId, cryptoKey);
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Add precise feedback pinpoint coordinates to high-resolution asset canvas
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPinpointToolActive || !selectedPhoto) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const xFraction = ((e.clientX - rect.left) / rect.width) * 100;
    const yFraction = ((e.clientY - rect.top) / rect.height) * 100;

    // Create a temporary pin marker in UI
    const tempPin: Pin = {
      id: 'temp_pin',
      photoId: selectedPhoto.id,
      x: xFraction,
      y: yFraction,
      comment: '',
      author: authorName || 'Reviewer',
      createdAt: new Date().toISOString(),
      adjustments: { ...sliders },
      replies: []
    };

    setSelectedPin(tempPin);
    setIsPinpointToolActive(false); // consume tool click
  };

  // Save the pinned review annotation to backend database
  const savePinpointAnnotation = async () => {
    if (!selectedPhoto || !selectedPin || !commentInput.trim()) return;

    try {
      const payload = {
        x: selectedPin.x,
        y: selectedPin.y,
        comment: commentInput,
        author: authorName || (isPhotographer ? 'Photographer' : 'Client'),
        adjustments: sliders
      };

      const res = await fetch(`/api/photos/${selectedPhoto.id}/pins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const saved: Pin = await res.json();
        setCommentInput('');
        setSelectedPin(saved);
        fetchPinsForPhoto(selectedPhoto.id);
        if (galleryId && cryptoKey) {
          fetchPhotosAndMetadata(galleryId, cryptoKey);
        }
        showBanner('success', 'Visual pinpoint annotations saved');
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Send communication replies under highlighted annotation
  const submitReply = async () => {
    if (!selectedPhoto || !selectedPin || !replyInput.trim()) return;

    try {
      const res = await fetch(`/api/photos/${selectedPhoto.id}/pins/${selectedPin.id}/replies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comment: replyInput,
          author: authorName || (isPhotographer ? 'Photographer' : 'Client')
        })
      });

      if (res.ok) {
        setReplyInput('');
        fetchPinsForPhoto(selectedPhoto.id);
        showBanner('success', 'Review reply submitted successfully');
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Delete photography asset
  const deletePhoto = async (targetPhoto: Photo) => {
    if (!galleryId || !confirm(`Are you sure you want to permanently delete "${targetPhoto.name}" from this E2E vault?`)) return;

    try {
      const res = await fetch(`/api/galleries/${galleryId}/photos/${targetPhoto.id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showBanner('success', 'Photo removed from secure backend index');
        setSelectedPhoto(null);
        setSelectedPin(null);
        if (cryptoKey) fetchPhotosAndMetadata(galleryId, cryptoKey);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Download raw unencrypted file locally to desktop
  const triggerImageDownload = async (photo: Photo) => {
    if (!cryptoKey) return;
    try {
      showBanner('info', 'Downloading cipher block and decrypting on-the-fly...');
      const res = await fetch(`/api/uploads/${photo.encryptedOriginalId}`);
      if (res.ok) {
        const base64Str = await res.text();
        const decryptedBlob = await decryptBlob(base64Str, photo.type, cryptoKey);
        
        // Trigger generic browser save dialog
        const blobUrl = URL.createObjectURL(decryptedBlob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `E2EE_${photo.name}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);

        showBanner('success', `Decrypted high-res photo saved: ${photo.name}`);
      }
    } catch (err) {
      showBanner('error', 'Failed to decrypt high-resolution downloaded copy');
    }
  };

  // Helper banners
  const showBanner = (type: 'success' | 'info' | 'error', text: string) => {
    setNotification({ type, message: text });
    setTimeout(() => {
      setNotification(null);
    }, 4500);
  };

  // Copy E2E invite Link with key hash parameters
  const copyInviteLink = () => {
    if (!galleryId || !cryptoKeyStr) return;
    const inviteUrl = `${window.location.origin}/gallery/${galleryId}#${cryptoKeyStr}`;
    navigator.clipboard.writeText(inviteUrl);
    setIsCopied(true);
    showBanner('success', 'Client proofing invite link copied! Send securely to recipient.');
    setTimeout(() => {
      setIsCopied(false);
    }, 2500);
  };

  const filteredPhotos = photos.filter(p => {
    if (statusFilter === 'all') return true;
    return p.status === statusFilter;
  });

  // Calculate percentages
  const totalCount = photos.length;
  const approvedCount = photos.filter(p => p.status === 'approved').length;
  const retouchCount = photos.filter(p => p.status === 'retouch').length;
  const pendingCount = photos.filter(p => p.status === 'pending').length;
  const completionPercent = totalCount > 0 ? Math.round((approvedCount / totalCount) * 100) : 0;

  // Let's render the application!
  if (!galleryId || !cryptoKeyStr) {
    return <WelcomeScreen onGalleryLoaded={onGalleryLoaded} />;
  }

  return (
    <div id="full_application_viewport" className="flex flex-col h-screen w-full bg-[#0F0F12] text-slate-200 overflow-hidden font-sans">
      
      {/* Banner Notifications */}
      {notification && (
        <div 
          id="toast_notification" 
          className={`absolute top-4 left-1/2 -translate-x-1/2 z-50 flex items-center space-x-3 px-4 py-2.5 rounded-xl border shadow-2xl transition-all duration-300 animate-bounce ${
            notification.type === 'success' 
              ? 'bg-emerald-950/90 border-emerald-500/30 text-emerald-300' 
              : notification.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/30 text-rose-300'
              : 'bg-zinc-900/95 border-zinc-700 text-neutral-200'
          }`}
        >
          <div className={`w-2 h-2 rounded-full ${notification.type === 'success' ? 'bg-emerald-400' : notification.type === 'error' ? 'bg-rose-500' : 'bg-amber-400'}`} />
          <span className="text-xs font-semibold tracking-tight">{notification.message}</span>
        </div>
      )}

      {/* Dynamic Header Section */}
      <nav id="top_navbar" className="flex items-center justify-between px-6 py-3 border-b border-white/10 bg-[#16161D]">
        <div className="flex items-center gap-6">
          <button 
            id="back_to_lobby"
            onClick={() => {
              if (confirm('Leave this secure session? Be sure to copy the shared link if you want to access it again.')) {
                setGalleryId(null);
                setCryptoKeyStr(null);
                setGalleryMeta(null);
                setSelectedPhoto(null);
                setSelectedPin(null);
                window.location.hash = '';
                window.history.pushState(null, '', '/');
              }
            }}
            className="flex items-center gap-2 text-xs text-slate-400 hover:text-white transition-colors py-1.5 px-2.5 bg-white/5 rounded-lg border border-white/5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Lobby</span>
          </button>
          
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center font-bold text-white shadow shadow-black/80">
              {galleryMeta?.title.slice(0, 1).toUpperCase() || 'L'}
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-white block">
                {galleryMeta?.title || 'Celestial Editorial'}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                ID: {galleryId}
              </span>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></div>
            <span className="text-[9px] uppercase font-bold text-emerald-400 tracking-wider font-mono">Zero-Knowledge Key Active</span>
          </div>
        </div>

        {/* Action controllers */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 font-medium">Viewing as:</span>
            <div className="flex items-center bg-white/5 border border-white/10 px-2.5 py-1 rounded-lg">
              <span className="text-xs font-semibold text-indigo-400">{authorName}</span>
              <span className="ml-1.5 text-[9px] px-1 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 uppercase font-mono tracking-tighter">
                {isPhotographer ? 'Photographer' : 'Client Mode'}
              </span>
            </div>
          </div>

          {/* Sync status button */}
          <button 
            id="sync_refresh"
            onClick={handleManualRefresh}
            title="Refresh gallery contents"
            className="p-2 bg-[#121218] hover:bg-white/5 rounded-lg text-slate-400 hover:text-white border border-white/10 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button 
            id="btn_share_invite"
            onClick={copyInviteLink} 
            className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-all ${
              isCopied 
                ? 'bg-emerald-600 border-emerald-400 text-white' 
                : 'bg-indigo-600 hover:bg-indigo-500 border-indigo-500 text-white shadow shadow-indigo-600/20'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{isCopied ? 'Link Copied!' : 'Secure Share Link'}</span>
          </button>
        </div>
      </nav>

      <div className="flex flex-1 overflow-hidden">
        
        {/* LEFT SIDEBAR: Asset pipeline tracker */}
        <aside id="left_sidebar" className="w-64 border-r border-white/5 bg-[#121218] flex flex-col shrink-0">
          
          {/* Metadata information card */}
          <div className="p-4 border-b border-white/5">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2.5">Gallery Participants</p>
            <div className="space-y-1.5 text-xs text-slate-400 bg-black/30 p-2.5 rounded-xl border border-white/5">
              <div className="flex justify-between">
                <span>Photographer:</span>
                <span className="font-semibold text-slate-200">{galleryMeta?.photographerName}</span>
              </div>
              <div className="flex justify-between">
                <span>Client Liaison:</span>
                <span className="font-semibold text-slate-200">{galleryMeta?.clientName}</span>
              </div>
            </div>
          </div>

          {/* Proofing parameters */}
          <div className="p-4 border-b border-white/5">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Photographer Proofing</span>
              <span id="completion_badge" className="text-xs font-mono text-indigo-400 font-bold">{completionPercent}%</span>
            </div>
            
            <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden mt-1.5 mb-3">
              <div 
                className="h-full bg-gradient-to-r from-indigo-500 to-indigo-300 transition-all duration-500" 
                style={{ width: `${completionPercent}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-1 px-1">
              <div className="p-1 px-1.5 bg-white/5 rounded text-center border border-white/5">
                <p className="text-[8px] text-slate-500 font-semibold tracking-tight">APPROVED</p>
                <p className="text-xs font-bold text-emerald-400">{approvedCount}</p>
              </div>
              <div className="p-1 px-1.5 bg-white/5 rounded text-center border border-white/5">
                <p className="text-[8px] text-slate-500 font-semibold tracking-tight">RETOUCH</p>
                <p className="text-xs font-bold text-amber-400">{retouchCount}</p>
              </div>
              <div className="p-1 px-1.5 bg-white/5 rounded text-center border border-white/5">
                <p className="text-[8px] text-slate-500 font-semibold tracking-tight">PENDING</p>
                <p className="text-xs font-bold text-slate-400">{pendingCount}</p>
              </div>
            </div>
          </div>

          {/* Photos Navigation Segment / Tab Selector */}
          <div className="p-3 bg-black/20 flex gap-1 border-b border-white/5">
            <button 
              onClick={() => setStatusFilter('all')} 
              className={`flex-1 py-1 px-2.5 rounded text-[10px] uppercase tracking-wider font-bold text-center ${
                statusFilter === 'all' ? 'bg-[#16161D] text-white border border-white/10' : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              All ({photos.length})
            </button>
            <button 
              onClick={() => setStatusFilter('approved')} 
              className={`flex-1 py-1 px-1.5 rounded text-[10px] uppercase tracking-wider font-bold text-center ${
                statusFilter === 'approved' ? 'bg-emerald-900/30 text-emerald-400 border border-emerald-500/20' : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              Approved
            </button>
            <button 
              onClick={() => setStatusFilter('retouch')} 
              className={`flex-1 py-1 px-1.5 rounded text-[10px] uppercase tracking-wider font-bold text-center ${
                statusFilter === 'retouch' ? 'bg-amber-900/30 text-amber-400 border border-amber-500/20' : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              Retouch
            </button>
          </div>

          {/* Secure Photo Thumbnails List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin scrollbar-thumb-zinc-800">
            {filteredPhotos.length === 0 ? (
              <div className="text-center py-8 px-4 text-slate-600 space-y-2">
                <Camera className="w-8 h-8 mx-auto stroke-1" />
                <p className="text-xs font-semibold">No secure assets found</p>
                <span className="text-[10px] block leading-normal">
                  {statusFilter === 'all' 
                    ? 'Upload some high-resolution camera RAW edits below to start'
                    : `No photos match the selected "${statusFilter}" filter`}
                </span>
              </div>
            ) : (
              filteredPhotos.map((photo) => {
                const isSelected = selectedPhoto?.id === photo.id;
                const thumbUrl = decryptedPreviews[photo.id];

                return (
                  <div
                    key={photo.id}
                    onClick={() => handlePhotoSelect(photo)}
                    className={`group p-2 rounded-xl transition duration-200 cursor-pointer border relative ${
                      isSelected 
                        ? 'bg-[#16161D] border-indigo-500 text-white' 
                        : 'bg-[#121218] hover:bg-[#16161D]/50 border-white/5 hover:border-white/10 text-slate-400'
                    }`}
                  >
                    {/* Status corner flag */}
                    <div className="absolute top-3 left-3 z-10 flex gap-1">
                      {photo.status === 'approved' && (
                        <span className="p-0.5 px-1.5 bg-emerald-500 text-black font-extrabold text-[8px] tracking-widest rounded uppercase">
                          ✓ Apprv
                        </span>
                      )}
                      {photo.status === 'retouch' && (
                        <span className="p-0.5 px-1.5 bg-amber-500 text-black font-extrabold text-[8px] tracking-widest rounded uppercase">
                          ⚠ Modify
                        </span>
                      )}
                    </div>

                    <div className="aspect-[4/3] w-full bg-black/60 rounded-lg overflow-hidden border border-white/5 relative flex items-center justify-center">
                      {thumbUrl ? (
                        <img 
                          src={thumbUrl} 
                          alt={photo.name} 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center space-y-2">
                          <Lock className="w-5 h-5 text-neutral-600 animate-pulse" />
                          <span className="text-[8px] font-mono tracking-widest text-neutral-500 uppercase">DECRYPTING...</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-2 pl-0.5">
                      <div className="flex items-start justify-between">
                        <span className="text-xs font-medium truncate pr-2 text-slate-200 select-all block" title={photo.name}>
                          {photo.name}
                        </span>
                        {isPhotographer && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deletePhoto(photo);
                            }}
                            className="text-slate-600 hover:text-rose-400 p-0.5 rounded transition-colors hidden group-hover:block"
                            title="Delete Photo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between mt-1 text-[10px] text-slate-500">
                        <span>{(photo.size / (1024 * 1024)).toFixed(2)} MB</span>
                        {photo.rating > 0 && (
                          <div className="flex items-center text-amber-400">
                            <Star className="w-2.5 h-2.5 fill-current mr-0.5" />
                            <span className="font-mono">{photo.rating}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Photographer file-drop upload controller */}
          {isPhotographer && (
            <div className="p-3 border-t border-white/5 bg-[#0A0A0C]">
              <input
                id="photographer_upload_picker"
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                multiple
                accept="image/*"
                className="hidden"
              />

              {isUploading ? (
                <div className="bg-white/5 border border-white/5 rounded-xl p-3 space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-mono text-indigo-400">
                    <span className="flex items-center gap-1">
                      <RefreshCw className="w-3 h-3 animate-spin" /> In-Browser encrypting
                    </span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
                    <div 
                      className="bg-indigo-500 h-full transition-all duration-300"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="text-[9px] text-slate-500 leading-normal">
                    Transforming pixel arrays locally using Client Web Crypto AES.
                  </p>
                </div>
              ) : (
                <button
                  id="btn_upload_photo"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 p-3 bg-white/5 hover:bg-white/10 text-white rounded-xl text-xs font-semibold border border-white/10 transition-all cursor-pointer select-none"
                >
                  <Plus className="w-4 h-4 text-amber-500" />
                  <span>Upload High-Res (E2EE)</span>
                </button>
              )}
            </div>
          )}

        </aside>

        {/* CENTER VIEWPORT: High-Resolution Client Proofing Canvas */}
        <main className="flex-1 bg-[#0A0A0C] flex flex-col overflow-hidden relative">
          
          {selectedPhoto ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              
              {/* Header inside viewport describing dimensions */}
              <div className="p-3.5 bg-black/40 border-b border-white/5 flex justify-between items-center px-6">
                <div className="flex gap-2">
                  <span className="px-2 py-1 bg-neutral-900 rounded text-[9px] font-mono text-slate-300 border border-white/5">
                    {selectedPhoto.name}
                  </span>
                  <span className="px-2 py-1 bg-[#0F0F12] rounded text-[9px] font-mono text-slate-400 border border-white/5">
                    {selectedPhoto.type.toUpperCase()}
                  </span>
                  <span className="px-2 py-1 bg-emerald-500/10 rounded text-[9px] font-mono text-emerald-400 border border-emerald-500/20">
                    Symmetric Encrypted
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    id="btn_download_now"
                    onClick={() => triggerImageDownload(selectedPhoto)}
                    className="flex items-center gap-1 bg-white/5 hover:bg-white/10 px-2.5 py-1.5 rounded-lg border border-white/10 text-neutral-300 text-[11px] transition duration-200"
                    title="Download decrypted high-resolution original image onto your device"
                  >
                    <Download className="w-3.5 h-3.5 mr-0.5 text-indigo-400" />
                    <span>Download Decrypted Original</span>
                  </button>
                </div>
              </div>

              {/* Dynamic canvas stage */}
              <div className="flex-1 overflow-auto p-4 flex items-center justify-center relative bg-neural-grid scrollbar-thin">
                
                {decryptingOriginalId === selectedPhoto.id ? (
                  <div className="flex flex-col items-center justify-center space-y-4">
                    <div className="w-12 h-12 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                    <div className="text-center space-y-1">
                      <p className="text-sm font-semibold text-neutral-200">Retrieving E2EE Block...</p>
                      <p className="text-xs text-neutral-500 font-mono">Decrypting high-resolution photograph internally via AES-GCM 256</p>
                    </div>
                  </div>
                ) : originalDecrypted ? (
                  <div className="relative max-h-full max-w-full inline-block select-none shadow-2xl rounded-lg overflow-hidden border border-white/10">
                    
                    {/* Visual filter offsets applied client-side to simulate post-processing */}
                    <div 
                      className="relative overflow-hidden shrink-0 inline-block"
                      style={{
                        filter: `
                          brightness(${100 + sliders.exposure}%) 
                          contrast(${100 + sliders.contrast}%) 
                          hue-rotate(${sliders.temperature * 0.3}deg)
                        `
                      }}
                    >
                      <img 
                        id="canvas_photo_preview"
                        src={originalDecrypted} 
                        alt="High Res Original Decrypted" 
                        onClick={handleCanvasClick}
                        className={`max-h-[62vh] max-w-full object-contain rounded-lg ${isPinpointToolActive ? 'cursor-cell border-2 border-indigo-500/50' : 'cursor-default'}`}
                      />
                    </div>

                    {/* Annotation Pin overlays */}
                    {pins.map((pin) => {
                      const isHighlighted = selectedPin?.id === pin.id;
                      return (
                        <button
                          key={pin.id}
                          onClick={() => applyPinSettings(pin)}
                          className={`absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 flex items-center justify-center shadow-lg transition duration-200 hover:scale-110 ${
                            isHighlighted 
                              ? 'bg-amber-500 border-white text-black ring-4 ring-amber-500/40 z-20 scale-105' 
                              : 'bg-[#16161D] border-amber-500 text-amber-500 hover:bg-amber-500 hover:text-black z-10'
                          }`}
                          style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                          title={`Written by ${pin.author}: "${pin.comment}"`}
                        >
                          <span className="text-[10px] font-bold">●</span>
                        </button>
                      );
                    })}

                    {/* Placing Temporary New Pin Marker */}
                    {selectedPin && selectedPin.id === 'temp_pin' && (
                      <div
                        className="absolute w-7 h-7 bg-indigo-500 -translate-x-1/2 -translate-y-1/2 border-2 border-white rounded-full flex items-center justify-center text-white scale-110 shadow-xl ring-4 ring-indigo-500/40 animate-pulse z-30"
                        style={{ left: `${selectedPin.x}%`, top: `${selectedPin.y}%` }}
                      >
                        <span className="text-[12px] font-bold">?</span>
                      </div>
                    )}

                  </div>
                ) : (
                  <div className="text-center py-8">
                    <span className="text-xs text-red-400">Failed to render photograph original. Verify key hash parameters.</span>
                  </div>
                )}

              </div>

              {/* Dynamic Collaboration Tool Action Floating Belt */}
              <div className="p-3.5 bg-black/60 border-t border-white/5 flex justify-between items-center px-6">
                
                <div className="flex items-center gap-3">
                  {/* Pinpoint marking toggle */}
                  <button
                    id="btn_active_canvas_pin"
                    onClick={() => {
                      setIsPinpointToolActive(!isPinpointToolActive);
                      if (!isPinpointToolActive) {
                        showBanner('info', 'Click anywhere on the high-res photo preview to pin feedback annotations.');
                      }
                    }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border select-none transition ${
                      isPinpointToolActive 
                        ? 'bg-indigo-600 hover:bg-[#6366f1] text-white border-indigo-400 font-bold animate-pulse' 
                        : 'bg-white/5 hover:bg-white/10 text-neutral-300 border-white/10 hover:border-white/20'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4 text-indigo-400" />
                    <span>{isPinpointToolActive ? 'Listening for canvas clicks...' : 'Place Pinpoint Comment'}</span>
                  </button>

                  <div className="hidden md:flex items-center gap-1 text-[11px] text-slate-500">
                    <Info className="w-3.5 h-3.5 mr-0.5" />
                    <span>Point clicks show up as visual pins for clients + photographers.</span>
                  </div>
                </div>

                {/* Proofing controls for Client Mode */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 font-medium">Verify Proof quality:</span>
                  
                  <button
                    id="btn_status_approve"
                    onClick={() => updatePhotoGrade(selectedPhoto.id, { status: 'approved' })}
                    className={`p-2 px-3.5 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition ${
                      selectedPhoto.status === 'approved' 
                        ? 'bg-emerald-950/80 text-emerald-400 border-emerald-500/50' 
                        : 'bg-[#121218] hover:bg-white/5 text-slate-400 border-white/10 hover:border-white/20'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve proof</span>
                  </button>

                  <button
                    id="btn_status_retouch"
                    onClick={() => updatePhotoGrade(selectedPhoto.id, { status: 'retouch' })}
                    className={`p-2 px-3.5 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition ${
                      selectedPhoto.status === 'retouch' 
                        ? 'bg-amber-950/80 text-amber-400 border-amber-500/50' 
                        : 'bg-[#121218] hover:bg-white/5 text-slate-400 border-white/10 hover:border-white/20'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Request Retouch</span>
                  </button>
                </div>

              </div>

            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center items-center p-12 text-center bg-[#09090b]">
              <div className="max-w-md space-y-4">
                <div className="w-20 h-20 bg-neutral-900 rounded-full flex items-center justify-center mx-auto border border-white/10">
                  <Eye className="w-8 h-8 text-indigo-500" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">No proof highlighted</h3>
                  <p className="text-xs text-slate-500">
                    Select any decrypted preview snippet on the left panel to begin reviewing pinpoint annotations or tweaking interactive sliders.
                  </p>
                </div>
                
                <div className="p-4 bg-white/[0.02] rounded-xl border border-white/5 text-left text-xs text-slate-400 space-y-2">
                  <div className="flex items-center space-x-2 text-indigo-400 font-semibold mb-1">
                    <Shield className="w-4 h-4" />
                    <span>How End-to-End Encryption works:</span>
                  </div>
                  <p className="leading-snug">
                    When you upload high-res photos, they are encrypted immediately in memory prior to sending to the disk. 
                    The decryption keys never traverse or persist on our persistent server! High-resolution originals can only be assembled by clients with the specific URL hash key fragment.
                  </p>
                </div>
              </div>
            </div>
          )}

        </main>

        {/* RIGHT SIDEBAR: Live client feedback pins sidebar */}
        <aside id="right_sidebar" className="w-80 border-l border-white/5 bg-[#16161D] flex flex-col shrink-0 overflow-hidden">
          
          {selectedPhoto ? (
            <div className="flex flex-col h-full overflow-hidden">

              {/* Pin context feedback head */}
              <div className="p-4 border-b border-white/5 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider">Proof Annotations</h3>
                  <p className="text-[11px] text-slate-400">Total comments logged: <span className="text-indigo-400 font-mono font-bold">{pins.length}</span></p>
                </div>

                {/* Rating component */}
                <div className="flex items-center gap-1 bg-black/40 px-2 py-1 rounded-lg border border-white/5">
                  <span className="text-[9px] text-slate-400">Rating:</span>
                  <div className="flex">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        onClick={() => updatePhotoGrade(selectedPhoto.id, { rating: star })}
                        className="p-0.5 text-amber-500"
                        title={`Rate this proof ${star} stars`}
                      >
                        <Star className={`w-3.5 h-3.5 ${star <= selectedPhoto.rating ? 'fill-current' : 'text-slate-600'}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Adjustments simulation sidebar (Visual presets) */}
              <div className="p-4 border-b border-white/5 bg-[#121218]/50 space-y-3.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-indigo-400" /> Image Adjustments Request
                  </span>
                  {(sliders.exposure !== 0 || sliders.contrast !== 0 || sliders.temperature !== 0) && (
                    <button
                      onClick={() => setSliders({ exposure: 0, contrast: 0, temperature: 0, crop: null })}
                      className="text-[10px] text-indigo-400 hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Exposure Offset</span>
                      <span className="font-mono text-xs text-indigo-400">{sliders.exposure > 0 ? `+${sliders.exposure}` : sliders.exposure}%</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={sliders.exposure}
                      onChange={(e) => setSliders(prev => ({ ...prev, exposure: parseInt(e.target.value) }))}
                      className="w-full accent-indigo-500 cursor-ew-resize bg-slate-900 rounded"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Contrast Balance</span>
                      <span className="font-mono text-xs text-indigo-400">{sliders.contrast > 0 ? `+${sliders.contrast}` : sliders.contrast}%</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={sliders.contrast}
                      onChange={(e) => setSliders(prev => ({ ...prev, contrast: parseInt(e.target.value) }))}
                      className="w-full accent-indigo-500 cursor-ew-resize bg-slate-900 rounded"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Temperature Shift (Blue ⇄ Amber)</span>
                      <span className="font-mono text-xs text-indigo-400">{sliders.temperature > 0 ? `+${sliders.temperature}` : sliders.temperature}°</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={sliders.temperature}
                      onChange={(e) => setSliders(prev => ({ ...prev, temperature: parseInt(e.target.value) }))}
                      className="w-full accent-indigo-500 cursor-ew-resize bg-slate-900 rounded"
                    />
                  </div>
                </div>
              </div>

              {/* Pin Annotation list */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin scrollbar-thumb-zinc-800">
                
                {/* Temporary pending Pin annotation block */}
                {selectedPin && selectedPin.id === 'temp_pin' && (
                  <div className="p-3 bg-indigo-950/40 border border-indigo-400/30 rounded-xl space-y-3.5">
                    <div className="flex justify-between items-center">
                      <span className="text-[9px] font-extrabold text-indigo-400 uppercase tracking-wider">NEW CANVAS PINPOINT</span>
                      <span className="text-[9px] text-[#A5A5C7] font-mono">X: {selectedPin.x.toFixed(0)}% Y: {selectedPin.y.toFixed(0)}%</span>
                    </div>
                    
                    <p className="text-[10px] text-indigo-300 leading-snug">
                      Write your retouch instruction below. The current active visual slider values will save and bundle alongside this visual pinpoint:
                    </p>

                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={commentInput}
                        onChange={(e) => setCommentInput(e.target.value)}
                        placeholder="e.g. Bring highlights down in this segment, pull back exposure..."
                        className="w-full bg-[#0F0F12] border border-indigo-500/30 rounded-lg p-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-400 resize-none"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={savePinpointAnnotation}
                          className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-bold transition duration-200"
                        >
                          Save Pin Details
                        </button>
                        <button
                          onClick={() => setSelectedPin(null)}
                          className="px-3 py-1.5 bg-neutral-850 hover:bg-neutral-800 text-white rounded text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Database annotation list */}
                {pins.length === 0 && (!selectedPin || selectedPin.id !== 'temp_pin') ? (
                  <div className="text-center py-10 text-slate-500 space-y-2">
                    <MessageSquare className="w-8 h-8 mx-auto text-slate-600 stroke-1" />
                    <p className="text-xs font-semibold">No feedback annotations</p>
                    <p className="text-[10px] leading-relaxed">
                      Click <span className="font-bold text-indigo-400">Place Pinpoint Comment</span> below the image canvas, then tap anywhere on raw image file to attach visual correction feedback!
                    </p>
                  </div>
                ) : (
                  pins.map((pin) => {
                    const isHighlighted = selectedPin?.id === pin.id;
                    const hasModifications = pin.adjustments && (pin.adjustments.exposure !== 0 || pin.adjustments.contrast !== 0 || pin.adjustments.temperature !== 0);

                    return (
                      <div
                        key={pin.id}
                        onClick={() => applyPinSettings(pin)}
                        className={`p-3 rounded-xl border transition-all duration-200 cursor-pointer ${
                          isHighlighted 
                            ? 'bg-[#121218] border-indigo-500 text-white shadow shadow-black' 
                            : 'bg-white/5 border-white/5 hover:bg-white/10 text-slate-300'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-[10px] font-mono font-bold text-indigo-400">{pin.author}</span>
                          <span className="text-[8px] text-slate-500 font-mono">
                            {new Date(pin.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        <p className="text-xs leading-relaxed text-slate-200">
                          {pin.comment}
                        </p>

                        {/* Adjustments values indicator */}
                        {hasModifications && (
                          <div className="mt-2.5 p-2 bg-black/40 rounded-lg border border-white/5 space-y-1">
                            <span className="text-[8px] font-bold text-slate-500 block uppercase tracking-wider">Accompanied Visual Tweak:</span>
                            <div className="flex gap-2 text-[9px] font-mono text-amber-500">
                              {pin.adjustments.exposure !== 0 && <span>Exp: {pin.adjustments.exposure}%</span>}
                              {pin.adjustments.contrast !== 0 && <span>Contr: {pin.adjustments.contrast}%</span>}
                              {pin.adjustments.temperature !== 0 && <span>Temp: {pin.adjustments.temperature}°</span>}
                            </div>
                          </div>
                        )}

                        {/* Embedded Thread replies list */}
                        {pin.replies && pin.replies.length > 0 && (
                          <div className="mt-3 pl-3.5 border-l-2 border-indigo-500/20 space-y-2.5">
                            {pin.replies.map((reply) => (
                              <div key={reply.id} className="text-[11px] leading-relaxed">
                                <div className="flex justify-between text-[9px] text-slate-400 font-semibold mb-0.5">
                                  <span>{reply.author}</span>
                                  <span className="font-mono">{new Date(reply.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                                <p className="text-slate-300">{reply.comment}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Inline replying form if highlighted */}
                        {isHighlighted && !isPinpointToolActive && (
                          <div className="mt-3.5 pt-3 border-t border-white/5 whitespace-normal flex gap-1.5">
                            <input
                              type="text"
                              value={replyInput}
                              onChange={(e) => setReplyInput(e.target.value)}
                              placeholder="Type a team reply..."
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  submitReply();
                                }
                              }}
                              className="flex-1 bg-[#1A1A24] text-xs text-white border border-white/10 rounded px-2 py-1 focus:outline-none focus:border-indigo-500"
                            />
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                submitReply();
                              }}
                              className="p-1 px-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-bold transition duration-200"
                            >
                              <Send className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                      </div>
                    );
                  })
                )}

              </div>

            </div>
          ) : (
            <div className="h-full flex flex-col justify-between overflow-y-auto">
              
              {/* Activity feeds */}
              <div className="p-5 border-b border-white/5 bg-[#121218]/40">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-400" /> Gallery Audit Log
                </h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Active participants: {galleryMeta?.photographerName} + {galleryMeta?.clientName}
                </p>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 scrollbar-thin scrollbar-thumb-zinc-800">
                {activities.length === 0 ? (
                  <div className="text-center py-10 text-slate-600">
                    <span className="text-xs">No gallery operations logged yet</span>
                  </div>
                ) : (
                  activities.map((act) => (
                    <div key={act.id} className="p-2.5 bg-black/20 rounded-lg border border-white/5 space-y-1">
                      <div className="flex justify-between items-center text-[9px] text-slate-500">
                        <span className="font-semibold text-indigo-400">{act.actor}</span>
                        <span className="font-mono">{new Date(act.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <p className="text-xs text-slate-300 leading-snug">{act.details}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 border-t border-white/5 bg-black/40 text-center">
                <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-widest block">SECURE PROOFS AUDIT STREAM</span>
              </div>

            </div>
          )}

        </aside>

      </div>
    </div>
  );
}
