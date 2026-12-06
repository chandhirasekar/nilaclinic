'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Stethoscope,
  Clock,
  CheckCircle2,
  Upload,
  ArrowRight,
  Phone,
  Check,
  X,
  Plus,
  Trash2,
  Users,
  Search,
  Camera,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Edit3,
  History,
  MessageSquareText,
  Images,
  Save,
  Loader2,
  Package,
  Calendar,
} from 'lucide-react';
import { IVisit, ICustomer, IClinicalImage, IProduct, IPrescribedProduct } from '@/types';
import { useClinic } from '@/context/ClinicContext';
import { useInfiniteSlice } from '@/hooks/useInfiniteScroll';
import InfiniteScrollSentinel from '@/components/ui/InfiniteScrollSentinel';
import { ButtonLoader } from '@/components/ui/ButtonLoader';

interface IPrescriptionRow {
  productId?: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

function getLocalTodayYMD(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export default function DoctorPanelPage() {
  const { user, selectedStore, refreshDoctorAlerts, isInitialized } = useClinic();
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayYMD());
  const todayYMD = getLocalTodayYMD();
  const [visits, setVisits] = useState<IVisit[]>([]);
  const [selectedVisit, setSelectedVisit] = useState<IVisit | null>(null);
  const [patientConsultations, setPatientConsultations] = useState<IVisit[]>([]);
  const [patientProfile, setPatientProfile] = useState<ICustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingConsultations, setLoadingConsultations] = useState(false);

  // Queue filters & search (CR-01)
  const [queueFilter, setQueueFilter] = useState<'active' | 'done' | 'all'>('active');
  const [patientSearch, setPatientSearch] = useState('');

  // Clinical Consultation Form
  const [chiefComplaints, setChiefComplaints] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [prescriptionRows, setPrescriptionRows] = useState<IPrescriptionRow[]>([
    { medicineName: '', dosage: '', frequency: '1-0-1', duration: '5 days', instructions: 'After food' },
  ]);
  const [prescriptionNotes, setPrescriptionNotes] = useState('');
  const [followUpAdvice, setFollowUpAdvice] = useState('');
  const [patientReview, setPatientReview] = useState('');
  const [visitImages, setVisitImages] = useState<IClinicalImage[]>([]);

  // Upload & Camera State (CR-02)
  const [imageUploading, setImageUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedImageSizeKB, setUploadedImageSizeKB] = useState<number | null>(null);
  const [fileError, setFileError] = useState('');
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedDataUrl, setCapturedDataUrl] = useState<string>('');
  const [cameraReady, setCameraReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Post-completion edit & submit states (CR-03)
  const [isEditingCompleted, setIsEditingCompleted] = useState(false);
  const [showAuditHistory, setShowAuditHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [removingImageIdx, setRemovingImageIdx] = useState<number | null>(null);
  const [completedSuccess, setCompletedSuccess] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; label: string } | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<IProduct[]>([]);
  const [activeMedSuggestIdx, setActiveMedSuggestIdx] = useState<number | null>(null);
  const [highlightedSuggestIdx, setHighlightedSuggestIdx] = useState<number>(0);
  const [sharingOfCaseNotes, setSharingOfCaseNotes] = useState<boolean>(true);

  const isFetchingVisitsRef = useRef(false);
  const latestRequestIdRef = useRef(0);

  const canEditCompleted = user?.role === 'doctor' || user?.role === 'admin';

  // Poll doctor visits cleanly without overlapping requests
  const fetchVisits = async (dateVal: string = selectedDate, force: boolean = false) => {
    if (!isInitialized || (!force && isFetchingVisitsRef.current)) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    isFetchingVisitsRef.current = true;
    const currentReqId = ++latestRequestIdRef.current;

    try {
      const doctorId = user?.role === 'doctor' ? user._id || user.email : undefined;
      const tzOffset = new Date().getTimezoneOffset();
      const dateParams = dateVal ? `&date=${encodeURIComponent(dateVal)}&tzOffset=${tzOffset}` : '';
      const url = doctorId
        ? `/api/visits?storeCode=${selectedStore}&doctorId=${encodeURIComponent(doctorId)}${dateParams}`
        : `/api/visits?storeCode=${selectedStore}${dateParams}`;

      const res = await fetch(url);
      const data = await res.json();
      if (currentReqId === latestRequestIdRef.current && data.success) {
        setVisits(data.data || []);
      }
    } catch (err) {
      console.error('fetchVisits error:', err);
    } finally {
      if (currentReqId === latestRequestIdRef.current) {
        isFetchingVisitsRef.current = false;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!isInitialized) return;
    fetchVisits(selectedDate, true);
    const interval = setInterval(() => fetchVisits(selectedDate), 25000);
    const handleVisibility = () => {
      if (!document.hidden) fetchVisits(selectedDate);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [selectedStore, user?._id, user?.role, isInitialized, selectedDate]);

  useEffect(() => {
    if (!isInitialized) return;
    fetch(`/api/masters/products?storeCode=${selectedStore}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          setCatalogProducts(data.data);
        }
      })
      .catch(() => {});
  }, [selectedStore, isInitialized]);

  useEffect(() => {
    fetch('/api/masters/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.data) {
          setSharingOfCaseNotes(data.data.sharingOfCaseNotes !== false);
        }
      })
      .catch(() => {});
  }, []);

  // Stop camera stream cleanly on unmount or close
  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    if (showCameraModal && !capturedDataUrl && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [showCameraModal, capturedDataUrl, cameraReady]);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  // Populate form state from a specific consultation Visit record (CR-04)
  const populateFormFromVisit = (visit: IVisit) => {
    let loadedDiag = '';
    let loadedFindings = visit.caseNotes || '';
    if (loadedFindings.includes('DIAGNOSIS:')) {
      const matchDiag = loadedFindings.match(/DIAGNOSIS:\s*([^\n]+)/i);
      if (matchDiag) loadedDiag = matchDiag[1].trim();
      if (loadedFindings.includes('CLINICAL FINDINGS:')) {
        const parts = loadedFindings.split(/CLINICAL FINDINGS:\s*/i);
        loadedFindings = parts[1]?.trim() || '';
      } else {
        loadedFindings = loadedFindings.replace(/DIAGNOSIS:\s*[^\n]+/i, '').trim();
      }
    }
    setDiagnosis(loadedDiag);
    setChiefComplaints(loadedFindings);

    const loadedMeds: IPrescriptionRow[] = [];
    let loadedNotes = '';
    let loadedFollowUp = '';
    const pText = visit.prescriptionText || '';

    if (Array.isArray(visit.prescribedProducts) && visit.prescribedProducts.length > 0) {
      for (const item of visit.prescribedProducts) {
        if (!item?.productName?.trim()) continue;
        loadedMeds.push({
          productId: item.productId,
          medicineName: item.productName.trim(),
          dosage: item.dosage || '',
          frequency: item.frequency || '1-0-1',
          duration: item.duration || '5 days',
          instructions: item.instructions || 'After food',
        });
      }
    } else if (pText.includes('MEDICATIONS:')) {
      const medsSection = pText.split(/SPECIAL INSTRUCTIONS:|FOLLOW-UP & LIFESTYLE:/i)[0];
      const lines = medsSection.replace('MEDICATIONS:', '').trim().split('\n');
      for (const line of lines) {
        const match = line.match(/^\d+\.\s*([^\[]+)\[(.*?)\]\s*[—-]\s*(.*?)\s+for\s+(.*?)\s*\((.*?)\)/);
        if (match) {
          loadedMeds.push({
            medicineName: match[1].trim(),
            dosage: match[2].trim(),
            frequency: match[3].trim(),
            duration: match[4].trim(),
            instructions: match[5].trim(),
          });
        }
      }
    }
    if (pText.includes('SPECIAL INSTRUCTIONS:')) {
      const afterSpecial = pText.split(/SPECIAL INSTRUCTIONS:\s*/i)[1];
      loadedNotes = afterSpecial ? afterSpecial.split(/FOLLOW-UP & LIFESTYLE:/i)[0].trim() : '';
    }
    if (pText.includes('FOLLOW-UP & LIFESTYLE:')) {
      loadedFollowUp = pText.split(/FOLLOW-UP & LIFESTYLE:\s*/i)[1]?.trim() || '';
    }

    setPrescriptionRows(
      loadedMeds.length > 0
        ? loadedMeds
        : [{ medicineName: '', dosage: '', frequency: '1-0-1', duration: '5 days', instructions: 'After food' }]
    );
    setPrescriptionNotes(loadedNotes);
    setFollowUpAdvice(loadedFollowUp);
    setPatientReview(visit.patientReview || '');

    const imgs: IClinicalImage[] =
      visit.clinicalImages && visit.clinicalImages.length > 0
        ? visit.clinicalImages
        : visit.prescriptionImage
          ? [{ url: visit.prescriptionImage, uploadedAt: visit.consultedAt || visit.createdAt }]
          : [];
    setVisitImages(imgs);
    setImageUploading(false);
    setUploadProgress(0);
    setUploadedImageSizeKB(null);
    setFileError('');
    setIsEditingCompleted(false);
    setShowAuditHistory(false);
  };

  // Switch between numbered consultations 1, 2, 3... (CR-04)
  const handleSelectConsultation = (targetVisit: IVisit) => {
    setSelectedVisit(targetVisit);
    setCompletedSuccess('');
    populateFormFromVisit(targetVisit);
  };

  // Open patient from queue and load full numbered consultation history
  const handleOpenPatient = async (visit: IVisit) => {
    setSelectedVisit(visit);
    setCompletedSuccess('');
    populateFormFromVisit(visit);
    setLoadingConsultations(true);

    try {
      const historyStoreScope = sharingOfCaseNotes ? 'ALL' : selectedStore;
      const [custRes, patientVisitsRes] = await Promise.all([
        fetch(`/api/customers?search=${encodeURIComponent(visit.patientId || visit.patientPhone || visit.patientName)}`),
        fetch(
          `/api/visits?storeCode=${historyStoreScope}&patientId=${encodeURIComponent(visit.patientId)}&patientPhone=${encodeURIComponent(visit.patientPhone || '')}&patientName=${encodeURIComponent(visit.patientName || '')}`
        ),
      ]);

      const custData = await custRes.json();
      if (custData.success && custData.data?.length > 0) {
        const listCust: ICustomer[] = custData.data;
        const exactCust =
          listCust.find((c) => c.customerId === visit.patientId || (c as any).patientId === visit.patientId) ||
          listCust.find((c) => c.name?.trim().toLowerCase() === visit.patientName?.trim().toLowerCase()) ||
          listCust[0];
        setPatientProfile(exactCust || null);
      } else {
        setPatientProfile(null);
      }

      const pvData = await patientVisitsRes.json();
      if (pvData.success && Array.isArray(pvData.data) && pvData.data.length > 0) {
        const list: IVisit[] = pvData.data;
        setPatientConsultations(list);
        const matched = list.find(
          (item) => item._id === visit._id || item.visitId === visit.visitId
        );
        if (matched) {
          setSelectedVisit(matched);
          populateFormFromVisit(matched);
        }
      } else {
        setPatientConsultations([{ ...visit, consultationNumber: visit.consultationNumber || 1 }]);
      }
    } catch {
      setPatientConsultations([{ ...visit, consultationNumber: visit.consultationNumber || 1 }]);
    } finally {
      setLoadingConsultations(false);
    }

    // Mark 'In consultation' only when opening a Waiting visit
    if (visit.status === 'Waiting') {
      try {
        const res = await fetch('/api/visits', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            visitId: visit._id || visit.visitId,
            status: 'In consultation',
          }),
        });
        const data = await res.json();
        if (data.success && data.data) {
          const updatedVisit = data.data;
          setSelectedVisit((prev) =>
            prev && (prev._id === updatedVisit._id || prev.visitId === updatedVisit.visitId)
              ? { ...prev, status: 'In consultation' }
              : prev
          );
          setPatientConsultations((prev) =>
            prev.map((c) =>
              c._id === updatedVisit._id || c.visitId === updatedVisit.visitId
                ? { ...c, status: 'In consultation' }
                : c
            )
          );
          fetchVisits();
          refreshDoctorAlerts();
        }
      } catch { }
    }
  };

  // Compress image (file or captured canvas) to JPEG Blob <= 2MB
  const compressImageElementToBlob = (img: HTMLImageElement | HTMLVideoElement, srcW: number, srcH: number): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const maxDim = 1200;
      let width = srcW;
      let height = srcH;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Image compression failed'));
            return;
          }
          if (blob.size > 1.5 * 1024 * 1024) {
            canvas.toBlob(
              (smaller) => {
                if (!smaller) reject(new Error('Image compression failed'));
                else resolve(smaller);
              },
              'image/jpeg',
              0.6
            );
          } else {
            resolve(blob);
          }
        },
        'image/jpeg',
        0.78
      );
    });
  };

  const compressFileToBlob = (file: File): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Invalid or corrupted image file'));
      };
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        compressImageElementToBlob(img, img.width, img.height).then(resolve).catch(reject);
      };
      img.src = objectUrl;
    });
  };

  const uploadCompressedBlob = async (compressedBlob: Blob, label?: string) => {
    if (!selectedVisit) return;
    if (compressedBlob.size > 2 * 1024 * 1024) {
      setFileError('Compressed image still exceeds 2MB limit. Please use a smaller photo.');
      return;
    }

    setImageUploading(true);
    setUploadProgress(15);
    setUploadedImageSizeKB(Math.max(1, Math.round(compressedBlob.size / 1024)));

    try {
      const formData = new FormData();
      formData.append('folder', 'visits');
      formData.append('file', new File([compressedBlob], `clinical-${Date.now()}.jpg`, { type: 'image/jpeg' }));

      const uploadedToR2: { success: boolean; url: string; key: string } = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload');
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = Math.min(85, Math.max(15, Math.round((evt.loaded / evt.total) * 70) + 15));
            setUploadProgress(pct);
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300 && parsed.success && parsed.url) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.message || parsed.error || 'Image upload failed'));
            }
          } catch {
            reject(new Error('Unexpected server response during image upload'));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading image'));
        xhr.send(formData);
      });

      setUploadProgress(92);

      const attachRes = await fetch('/api/visits/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitId: String(selectedVisit._id || selectedVisit.visitId),
          prescriptionImage: uploadedToR2.url,
          key: uploadedToR2.key,
          label,
        }),
      });
      const result = await attachRes.json();
      if (!attachRes.ok || !result.success) {
        throw new Error(result.message || 'Failed to save uploaded image to visit');
      }

      const updatedImages: IClinicalImage[] = result.clinicalImages || [
        ...visitImages,
        { url: uploadedToR2.url, uploadedAt: new Date().toISOString(), label },
      ];
      setVisitImages(updatedImages);
      setUploadProgress(100);

      // Sync into selectedVisit and patientConsultations so cumulative gallery updates immediately
      setSelectedVisit((prev) =>
        prev ? { ...prev, prescriptionImage: updatedImages[0]?.url || '', clinicalImages: updatedImages } : prev
      );
      setPatientConsultations((prev) =>
        prev.map((c) =>
          c._id === selectedVisit._id || c.visitId === selectedVisit.visitId
            ? { ...c, prescriptionImage: updatedImages[0]?.url || '', clinicalImages: updatedImages }
            : c
        )
      );
    } catch (err: any) {
      setFileError(err?.message || 'Failed to compress or upload image.');
    } finally {
      setImageUploading(false);
    }
  };

  // File upload handler (fallback + multi-photo support)
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError('');
    const file = e.target.files?.[0];
    if (!file || !selectedVisit) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setFileError('Invalid file type. Only JPEG, PNG, or WebP images are accepted.');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError('Image size exceeds 5MB limit. Please choose a smaller file.');
      e.target.value = '';
      return;
    }

    try {
      const blob = await compressFileToBlob(file);
      await uploadCompressedBlob(blob, `Consultation ${selectedVisit.consultationNumber || 1}`);
    } catch (err: any) {
      setFileError(err?.message || 'Failed to process image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemoveImage = async (idx: number) => {
    if (!selectedVisit || removingImageIdx !== null) return;
    setFileError('');
    setRemovingImageIdx(idx);
    const previous = [...visitImages];
    const nextLocal = visitImages.filter((_, i) => i !== idx);
    setVisitImages(nextLocal);

    try {
      const res = await fetch(
        `/api/visits/upload?visitId=${encodeURIComponent(String(selectedVisit._id || selectedVisit.visitId))}&index=${idx}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (data.success) {
        const synced: IClinicalImage[] = data.clinicalImages || nextLocal;
        setVisitImages(synced);
        setSelectedVisit((prev) =>
          prev ? { ...prev, prescriptionImage: synced[0]?.url || '', clinicalImages: synced } : prev
        );
        setPatientConsultations((prev) =>
          prev.map((c) =>
            c._id === selectedVisit._id || c.visitId === selectedVisit.visitId
              ? { ...c, prescriptionImage: synced[0]?.url || '', clinicalImages: synced }
              : c
          )
        );
      } else {
        setVisitImages(previous);
        setFileError(data.message || 'Failed to remove image');
      }
    } catch {
      setVisitImages(previous);
      setFileError('Failed to remove image');
    } finally {
      setRemovingImageIdx(null);
    }
  };

  const clearCapturedPreview = () => {
    setCapturedDataUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
  };

  // CR-02: Camera handlers
  const handleOpenCamera = async () => {
    setCameraError('');
    clearCapturedPreview();
    setShowCameraModal(true);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API is unavailable in this browser/context. Please use Browse File to attach a photo.');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraReady(true);
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera access was denied. Existing attachments are preserved — please allow camera permission or use Browse File below.'
          : 'Unable to access camera device. Existing attachments are preserved — please use Browse File below.'
      );
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const previewUrl = URL.createObjectURL(blob);
        setCapturedDataUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return previewUrl;
        });
      },
      'image/jpeg',
      0.9
    );
  };

  const handleUseCapturedPhoto = async () => {
    if (!capturedDataUrl || !selectedVisit) return;
    stopCameraStream();
    setShowCameraModal(false);

    try {
      const img = new Image();
      const blob: Blob = await new Promise((resolve, reject) => {
        img.onload = () => {
          compressImageElementToBlob(img, img.width, img.height).then(resolve).catch(reject);
        };
        img.onerror = () => reject(new Error('Failed to process captured photo'));
        img.src = capturedDataUrl;
      });
      await uploadCompressedBlob(blob, `Camera Scan (Consultation ${selectedVisit.consultationNumber || 1})`);
    } catch (err: any) {
      setFileError(err?.message || 'Failed to upload captured photo');
    } finally {
      clearCapturedPreview();
    }
  };

  const handleCancelCamera = () => {
    stopCameraStream();
    clearCapturedPreview();
    setCameraError('');
    setShowCameraModal(false);
  };

  const getProductSuggestions = (query: string): IProduct[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const matches = catalogProducts.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q)
    );
    matches.sort((a, b) => {
      const aInternal = a.internalUse ? 1 : 0;
      const bInternal = b.internalUse ? 1 : 0;
      if (aInternal !== bInternal) return aInternal - bInternal;
      const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.name.localeCompare(b.name);
    });
    return matches.slice(0, 12);
  };

  const handleSelectProductSuggestion = (rowIndex: number, prod: IProduct) => {
    const updated = [...prescriptionRows];
    updated[rowIndex].productId = prod._id ? String(prod._id) : undefined;
    updated[rowIndex].medicineName = prod.name;
    if (!updated[rowIndex].dosage.trim() && prod.volume && prod.volume > 0) {
      updated[rowIndex].dosage = `${prod.volume} ${prod.unit || ''}`.trim();
    }
    setPrescriptionRows(updated);
    setActiveMedSuggestIdx(null);
    setHighlightedSuggestIdx(0);
  };

  // Structured prescription row handlers
  const handleAddMedicineRow = () => {
    setPrescriptionRows([
      ...prescriptionRows,
      { medicineName: '', dosage: '', frequency: '1-0-1', duration: '5 days', instructions: 'After food' },
    ]);
  };

  const handleUpdateMedicineRow = (index: number, field: keyof IPrescriptionRow, val: string) => {
    const updated = [...prescriptionRows];
    updated[index][field] = val;
    if (field === 'medicineName') {
      const normalized = val.trim().toLowerCase();
      const exact = catalogProducts.find((p) => p.name.trim().toLowerCase() === normalized);
      updated[index].productId = exact?._id ? String(exact._id) : undefined;
    }
    setPrescriptionRows(updated);
  };

  const handleRemoveMedicineRow = (index: number) => {
    if (prescriptionRows.length === 1) return;
    setPrescriptionRows(prescriptionRows.filter((_, idx) => idx !== index));
  };

  // Submit new completion OR save authorized post-completion prescription edit (CR-03 & CR-04)
  const handleSubmitConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    if (imageUploading) {
      setFileError('Please wait for the prescription image upload to finish.');
      return;
    }

    const isCompletedEdit = selectedVisit.status === 'Done';
    if (isCompletedEdit && (!isEditingCompleted || !canEditCompleted)) {
      return;
    }

    setSubmitting(true);

    const nonEmptyRows = prescriptionRows.filter((r) => r.medicineName.trim() !== '');
    const prescribedProducts: IPrescribedProduct[] = nonEmptyRows.map((r) => {
      const nameTrimmed = r.medicineName.trim();
      const matched =
        (r.productId && catalogProducts.find((p) => String(p._id) === String(r.productId))) ||
        catalogProducts.find((p) => p.name.trim().toLowerCase() === nameTrimmed.toLowerCase());
      return {
        productId: matched?._id ? String(matched._id) : r.productId,
        productName: matched ? matched.name : nameTrimmed,
        dosage: r.dosage.trim(),
        frequency: r.frequency.trim(),
        duration: r.duration.trim(),
        instructions: r.instructions.trim(),
        quantity: 1,
      };
    });

    const structuredMedsText = nonEmptyRows
      .map(
        (r, idx) =>
          `${idx + 1}. ${r.medicineName.trim()} [${r.dosage}] — ${r.frequency} for ${r.duration} (${r.instructions})`
      )
      .join('\n');

    const fullPrescription = [
      structuredMedsText ? `MEDICATIONS:\n${structuredMedsText}` : '',
      prescriptionNotes.trim() ? `SPECIAL INSTRUCTIONS:\n${prescriptionNotes.trim()}` : '',
      followUpAdvice.trim() ? `FOLLOW-UP & LIFESTYLE:\n${followUpAdvice.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const fullCaseNotes = [
      diagnosis.trim() ? `DIAGNOSIS: ${diagnosis.trim()}` : '',
      chiefComplaints.trim() ? `CLINICAL FINDINGS:\n${chiefComplaints.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const payload: Record<string, any> = {
        visitId: selectedVisit._id || selectedVisit.visitId,
        caseNotes: fullCaseNotes,
        prescriptionText: fullPrescription,
        prescribedProducts,
        patientReview: patientReview.trim(),
        clinicalImages: visitImages,
      };

      if (isCompletedEdit) {
        payload.action = 'edit-prescription';
        payload.editorName = user?.name || 'Authorized User';
        payload.editorRole = user?.role;
        payload.editorStoreIds = user?.assignedStoreIds || [];
      } else {
        payload.status = 'Done';
      }

      const res = await fetch('/api/visits', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(user?.role ? { 'x-user-role': user.role } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success && data.data) {
        const savedVisit: IVisit = {
          ...data.data,
          consultationNumber: selectedVisit.consultationNumber || data.data.consultationNumber,
        };
        setSelectedVisit(savedVisit);
        setPatientConsultations((prev) =>
          prev.map((c) =>
            c._id === savedVisit._id || c.visitId === savedVisit.visitId ? savedVisit : c
          )
        );
        setIsEditingCompleted(false);
        setCompletedSuccess(
          isCompletedEdit
            ? `Prescription changes saved for Consultation #${savedVisit.consultationNumber || 1} (audit trail updated, no duplicate billing created).`
            : `Consultation #${savedVisit.consultationNumber || 1} marked Done! Queued for Reception POS billing.`
        );
        fetchVisits();
        refreshDoctorAlerts();
      } else {
        alert(data.message || 'Error saving consultation');
      }
    } catch {
      alert('Failed to submit consultation');
    } finally {
      setSubmitting(false);
    }
  };

  // Queue counts & filtering (CR-01)
  const waitingVisits = visits.filter((v) => v.status === 'Waiting');
  const inConsultVisits = visits.filter((v) => v.status === 'In consultation');
  const activeVisits = visits.filter((v) => v.status === 'Waiting' || v.status === 'In consultation');
  const doneVisits = visits.filter((v) => v.status === 'Done');
  const uniquePatientsCount = new Set(
    visits.map((v) => v.patientId || v.patientPhone || v.patientName)
  ).size;

  const baseDisplayedVisits =
    queueFilter === 'active'
      ? activeVisits
      : queueFilter === 'done'
        ? doneVisits
        : visits;

  const searchLower = patientSearch.trim().toLowerCase();
  const displayedVisits = searchLower
    ? baseDisplayedVisits.filter(
      (v) =>
        v.patientName.toLowerCase().includes(searchLower) ||
        (v.patientPhone || '').toLowerCase().includes(searchLower) ||
        (v.patientId || '').toLowerCase().includes(searchLower) ||
        (v.visitId || '').toLowerCase().includes(searchLower)
    )
    : baseDisplayedVisits;

  const queueScrollRef = useRef<HTMLDivElement | null>(null);
  const {
    visibleItems: visibleDisplayedVisits,
    hasMore: hasMoreVisits,
    loadMore: loadMoreVisits,
    visibleCount: visibleVisitsCount,
    totalCount: totalVisitsCount,
  } = useInfiniteSlice(displayedVisits, 10, `${selectedStore}|${queueFilter}|${patientSearch}|${selectedDate}`);

  const isCompletedVisit = selectedVisit?.status === 'Done';
  const isReadOnly = Boolean(isCompletedVisit && !isEditingCompleted);

  // Numbered consultation selector state (CR-04)
  const selectedIndex = patientConsultations.findIndex(
    (c) => c._id === selectedVisit?._id || c.visitId === selectedVisit?.visitId
  );
  const activeConsultationNumber =
    selectedVisit?.consultationNumber || (selectedIndex >= 0 ? selectedIndex + 1 : 1);

  // Cumulative clinical photo gallery: visits 1 through currently selected consultation in chronological order (CR-04)
  const cumulativeGalleryPhotos = React.useMemo(() => {
    if (!selectedVisit || patientConsultations.length === 0) return [];
    const maxIdx = selectedIndex >= 0 ? selectedIndex : patientConsultations.length - 1;
    const relevantVisits = patientConsultations.slice(0, maxIdx + 1);
    const items: { url: string; visitNumber: number; dateLabel: string; caption?: string }[] = [];

    relevantVisits.forEach((v, idx) => {
      const num = v.consultationNumber || idx + 1;
      const dateLabel = new Date(v.consultedAt || v.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const imgs =
        v._id === selectedVisit._id || v.visitId === selectedVisit.visitId
          ? visitImages
          : v.clinicalImages && v.clinicalImages.length > 0
            ? v.clinicalImages
            : v.prescriptionImage
              ? [{ url: v.prescriptionImage, uploadedAt: v.createdAt }]
              : [];

      imgs.forEach((img) => {
        if (img.url) {
          items.push({
            url: img.url,
            visitNumber: num,
            dateLabel,
            caption: img.label,
          });
        }
      });
    });

    return items;
  }, [patientConsultations, selectedVisit, selectedIndex, visitImages]);

  if (!isInitialized || (loading && visits.length === 0)) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 bg-slate-200 rounded-2xl w-full" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 bg-slate-200 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-96 bg-slate-200 rounded-2xl" />
          <div className="lg:col-span-7 h-96 bg-slate-200 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* CR-01: Premium Teal-and-White Doctor Clinical Workspace Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-[#08535b] border border-teal-900/15 shadow-sm min-h-[104px] flex items-center">
        <img
          src="/images/doctor-workspace-banner.jpg"
          alt="Clinical Workspace Desk"
          className="absolute inset-0 w-full h-full object-cover object-[85%_68%] pointer-events-none select-none"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(6,78,86,0.98) 0%, rgba(10,99,109,0.94) 38%, rgba(13,115,123,0.68) 58%, rgba(255,255,255,0.06) 82%, rgba(255,255,255,0) 100%)',
          }}
        />
        <div className="relative z-10 w-full px-6 py-5 sm:px-7 sm:py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center space-x-4 max-w-2xl">
            <div className="w-12 h-12 rounded-xl bg-white/15 backdrop-blur-xs border border-white/20 flex items-center justify-center shrink-0 shadow-xs">
              <Stethoscope className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-[22px] font-bold tracking-tight text-white leading-snug">
                Doctor Clinical Workspace
              </h1>
              <p className="text-xs sm:text-[13px] text-teal-50/90 font-normal mt-0.5">
                Manage consultations, case notes, prescriptions, and patient history efficiently.
              </p>
            </div>
          </div>

          {/* Date Picker (Defaults to exact Today only) */}
          <div className="flex flex-wrap items-center gap-1.5 bg-white/95 backdrop-blur-sm border border-teal-100/80 rounded-xl px-3 py-2 shadow-sm self-start md:self-auto">
            <Calendar className="w-4 h-4 text-[#0d6e75] shrink-0" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-xs sm:text-sm font-bold text-slate-800 outline-none cursor-pointer"
              title="Filter Doctor Queue & KPIs by Date (Defaults to Today)"
            />
            {selectedDate !== todayYMD && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayYMD)}
                className="px-2 py-1 text-[11px] font-bold bg-teal-50 text-[#0d6e75] hover:bg-teal-100 border border-teal-200/70 rounded-lg transition cursor-pointer"
              >
                Today
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedDate(selectedDate ? '' : todayYMD)}
              className={`px-2 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                selectedDate === ''
                  ? 'bg-[#08535b] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
              title={selectedDate === '' ? 'Switch back to Today only' : 'Show all dates'}
            >
              All Dates
            </button>
          </div>
        </div>
      </div>

      {/* CR-01: Top 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-white via-white to-[#eef7f7] rounded-2xl border border-slate-200/80 px-5 py-4 shadow-2xs flex items-center space-x-3.5">
          <div className="w-11 h-11 rounded-full bg-teal-50 text-[#0d6e75] flex items-center justify-center shrink-0 border border-teal-100">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-slate-600 block">Total Patients</span>
            <span className="text-2xl font-extrabold text-slate-900 leading-tight">{uniquePatientsCount}</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-white via-white to-[#fff9ef] rounded-2xl border border-slate-200/80 px-5 py-4 shadow-2xs flex items-center space-x-3.5">
          <div className="w-11 h-11 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-slate-600 block">Waiting</span>
            <span className="text-2xl font-extrabold text-amber-600 leading-tight">{waitingVisits.length}</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-white via-white to-[#f0f7fd] rounded-2xl border border-slate-200/80 px-5 py-4 shadow-2xs flex items-center space-x-3.5">
          <div className="w-11 h-11 rounded-full bg-sky-50 text-[#0b698b] flex items-center justify-center shrink-0 border border-sky-100">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-slate-600 block">In Consultation</span>
            <span className="text-2xl font-extrabold text-[#0b698b] leading-tight">{inConsultVisits.length}</span>
          </div>
        </div>

        <div className="bg-gradient-to-br from-white via-white to-[#eefaf4] rounded-2xl border border-slate-200/80 px-5 py-4 shadow-2xs flex items-center space-x-3.5">
          <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-slate-600 block">Completed</span>
            <span className="text-2xl font-extrabold text-emerald-600 leading-tight">{doneVisits.length}</span>
          </div>
        </div>
      </div>

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Patients Queue */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-base flex items-center space-x-2">
                <span>
                  {selectedDate === todayYMD
                    ? "Today's Queue"
                    : selectedDate
                      ? `Queue (${selectedDate})`
                      : 'Patients Queue'}
                </span>
                <span className="bg-teal-50 text-[#0d6e75] border border-teal-200/70 px-2.5 py-0.5 rounded-full text-xs font-bold">
                  {displayedVisits.length}
                </span>
              </h3>
              <span className="text-xs text-slate-500 font-medium">
                Store: {selectedStore}
                {selectedDate ? ` · ${selectedDate === todayYMD ? 'Today Only' : selectedDate}` : ' · All Dates'}
              </span>
            </div>

            {/* Filter Tabs */}
            <div className="flex items-center space-x-1 p-1 bg-slate-100/80 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => setQueueFilter('active')}
                className={`flex-1 py-1.5 px-2.5 rounded-lg transition-all text-center flex items-center justify-center space-x-1.5 cursor-pointer ${queueFilter === 'active'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/70 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <span>Waiting ({activeVisits.length})</span>
                {activeVisits.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
              </button>
              <button
                type="button"
                onClick={() => setQueueFilter('done')}
                className={`flex-1 py-1.5 px-2.5 rounded-lg transition-all text-center flex items-center justify-center space-x-1.5 cursor-pointer ${queueFilter === 'done'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/70 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <span>Completed ({doneVisits.length})</span>
                {doneVisits.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
              </button>
              <button
                type="button"
                onClick={() => setQueueFilter('all')}
                className={`py-1.5 px-3 rounded-lg transition-all text-center cursor-pointer ${queueFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/70 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <span>All ({visits.length})</span>
              </button>
            </div>

            {/* Patient Search Input (CR-01) */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                placeholder="Search patient by name, phone or CID..."
                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-[#0d6e75] focus:ring-2 focus:ring-[#0d6e75]/15 outline-none transition"
              />
              {patientSearch && (
                <button
                  type="button"
                  onClick={() => setPatientSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {displayedVisits.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-sm">
                {patientSearch
                  ? `No patients matching "${patientSearch}".`
                  : selectedDate
                    ? queueFilter === 'active'
                      ? `No patients waiting for consultation on ${selectedDate} in [${selectedStore}].`
                      : queueFilter === 'done'
                        ? `No consultations completed on ${selectedDate} in [${selectedStore}].`
                        : `No patient consultations found on ${selectedDate} in [${selectedStore}].`
                    : queueFilter === 'active'
                      ? `No patients currently waiting for consultation in store [${selectedStore}].`
                      : queueFilter === 'done'
                        ? `No consultations completed yet for store [${selectedStore}].`
                        : `No patient consultations found for store [${selectedStore}].`}
              </div>
            ) : (
              <div ref={queueScrollRef} className="space-y-3 max-h-[calc(100vh-310px)] overflow-y-auto pr-1">
                {visibleDisplayedVisits.map((v) => {
                  const isSelected = selectedVisit?._id === v._id || selectedVisit?.visitId === v.visitId;
                  return (
                    <div
                      key={v._id || v.visitId}
                      onClick={() => handleOpenPatient(v)}
                      className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col space-y-2.5 ${isSelected
                          ? 'border-[#0d6e75] bg-[#f3fafa] shadow-2xs ring-1 ring-[#0d6e75]/20'
                          : 'border-slate-200/90 hover:border-teal-300 bg-white'
                        }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-full font-bold text-sm flex items-center justify-center shrink-0 ${isSelected ? 'bg-[#0d6e75] text-white' : 'bg-[#2c4a52] text-white'
                              }`}
                          >
                            {v.patientName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-900 text-sm truncate">{v.patientName}</h4>
                            <span className="text-[11px] text-slate-500 font-mono font-medium block truncate">
                              {v.patientId}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center space-x-1.5 shrink-0">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${v.status === 'Waiting'
                                ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                                : v.status === 'In consultation'
                                  ? 'bg-sky-50 text-sky-700 border-sky-200/80'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                              }`}
                          >
                            {v.status === 'Done' ? 'Completed' : v.status}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-100 font-medium">
                        <span className="flex items-center text-slate-500">
                          <Phone className="w-3.5 h-3.5 mr-1.5 text-slate-400" />
                          {v.patientPhone || '-'}
                        </span>
                        <span className="text-[#0d6e75] font-bold flex items-center text-xs">
                          <span>
                            {isSelected
                              ? v.status === 'Done'
                                ? 'Reviewing Notes'
                                : 'Consulting Now'
                              : v.status === 'Done'
                                ? 'View Notes & Rx'
                                : 'Open Case'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 ml-1" />
                        </span>
                      </div>
                    </div>
                  );
                })}
                <InfiniteScrollSentinel
                  hasMore={hasMoreVisits}
                  onLoadMore={loadMoreVisits}
                  visibleCount={visibleVisitsCount}
                  totalCount={totalVisitsCount}
                  rootRef={queueScrollRef}
                  itemLabel="patients"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Single Consultation Workspace (CR-01..CR-04) */}
        <div className="lg:col-span-7">
          {!selectedVisit ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center text-slate-400 space-y-3 min-h-[420px] flex flex-col items-center justify-center shadow-2xs">
              <div className="w-14 h-14 rounded-2xl bg-[#eef7f7] text-[#0d6e75] flex items-center justify-center border border-teal-100">
                <Stethoscope className="w-7 h-7" />
              </div>
              <h3 className="font-bold text-slate-800 text-base">Select a Patient to Begin Consultation</h3>
              <p className="text-xs max-w-sm text-slate-500 leading-relaxed">
                Click any patient from the queue to view numbered consultation history, write prescriptions, capture clinical photos, and complete the visit.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-5">
              {/* Patient Header Card */}
              <div className="bg-[#f8fbfb] border border-slate-200/80 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap justify-between items-start gap-3">
                  <div className="flex items-center space-x-3">
                    <div className="w-11 h-11 rounded-full bg-[#0d6e75] text-white font-bold text-base flex items-center justify-center shrink-0">
                      {selectedVisit.patientName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900">{selectedVisit.patientName}</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Phone: <span className="font-mono text-slate-700">{selectedVisit.patientPhone || '-'}</span> • CID:{' '}
                        <span className="font-mono font-semibold text-slate-800">{selectedVisit.patientId}</span> • Store:{' '}
                        <span className="font-semibold text-slate-700">{selectedVisit.storeId}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-semibold px-3 py-1 rounded-full border ${selectedVisit.status === 'Done'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                          : selectedVisit.status === 'Waiting'
                            ? 'bg-amber-50 text-amber-700 border-amber-200/80'
                            : 'bg-sky-50 text-sky-700 border-sky-200/80'
                        }`}
                    >
                      {selectedVisit.status}
                    </span>

                    {/* CR-03: Explicit Edit Prescription button on completed consultations for Doctor / Admin */}
                    {isCompletedVisit && canEditCompleted && !isEditingCompleted && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingCompleted(true);
                          setCompletedSuccess('');
                        }}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#0d6e75] hover:bg-[#09585e] text-white text-xs font-semibold rounded-lg shadow-2xs transition cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Prescription</span>
                      </button>
                    )}
                  </div>
                </div>

                {patientProfile && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2.5 border-t border-slate-200/80 text-xs">
                    <div>
                      <span className="font-semibold text-slate-600 block">Allergy Notes:</span>
                      <span className="text-amber-700 font-medium">
                        {patientProfile.allergyNotes || 'No known drug allergies reported'}
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-600 block">Skin &amp; Hair Profile:</span>
                      <span className="text-slate-700">{patientProfile.skinHairNotes || 'Normal / Unspecified'}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* CR-04: Consultation Number Selector (1, 2, 3...) with Previous/Next */}
              <div className="bg-[#f8fbfb] border border-slate-200/80 rounded-xl px-4 py-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold text-slate-800">Consultation Records</span>
                    <span className="text-[11px] font-semibold text-[#0d6e75] bg-white px-2.5 py-0.5 rounded-full border border-teal-200/80">
                      Consultation #{activeConsultationNumber} of {Math.max(1, patientConsultations.length)}
                    </span>
                  </div>

                  <span className="text-[11px] text-slate-500 font-medium">
                    {new Date(selectedVisit.consultedAt || selectedVisit.createdAt).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    {selectedIndex === patientConsultations.length - 1 ? ' • Latest Visit' : ' • Prior Visit'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={loadingConsultations || selectedIndex <= 0}
                    onClick={() => {
                      if (selectedIndex > 0) handleSelectConsultation(patientConsultations[selectedIndex - 1]);
                    }}
                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Previous</span>
                  </button>

                  {patientConsultations.map((c, idx) => {
                    const num = c.consultationNumber || idx + 1;
                    const isCurrentSel = c._id === selectedVisit._id || c.visitId === selectedVisit.visitId;
                    const isLatest = idx === patientConsultations.length - 1;
                    return (
                      <button
                        key={c._id || c.visitId || num}
                        type="button"
                        onClick={() => handleSelectConsultation(c)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center space-x-1 ${isCurrentSel
                            ? 'bg-[#0d6e75] text-white shadow-2xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-teal-400'
                          }`}
                        title={`Consultation ${num} (${c.status})`}
                      >
                        <span>{num}</span>
                        {isLatest && c.status !== 'Done' && (
                          <span className={`w-1.5 h-1.5 rounded-full ${isCurrentSel ? 'bg-amber-300' : 'bg-amber-500'}`} />
                        )}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={loadingConsultations || selectedIndex < 0 || selectedIndex >= patientConsultations.length - 1}
                    onClick={() => {
                      if (selectedIndex >= 0 && selectedIndex < patientConsultations.length - 1) {
                        handleSelectConsultation(patientConsultations[selectedIndex + 1]);
                      }
                    }}
                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Edit audit banner (CR-03) */}
              {selectedVisit.prescriptionHistory && selectedVisit.prescriptionHistory.length > 0 && (
                <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-900 flex items-center space-x-1.5">
                      <History className="w-3.5 h-3.5 text-amber-700" />
                      <span>
                        Prescription edited after completion ({selectedVisit.prescriptionHistory.length} revision
                        {selectedVisit.prescriptionHistory.length > 1 ? 's' : ''})
                        {selectedVisit.lastEditedBy ? ` • Last by ${selectedVisit.lastEditedBy}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAuditHistory(!showAuditHistory)}
                      className="text-amber-800 font-semibold underline cursor-pointer"
                    >
                      {showAuditHistory ? 'Hide Audit' : 'View Audit'}
                    </button>
                  </div>
                  {showAuditHistory && (
                    <div className="space-y-1.5 pt-1 border-t border-amber-200/70 max-h-32 overflow-y-auto">
                      {selectedVisit.prescriptionHistory.map((h, i) => (
                        <div key={i} className="bg-white p-2 rounded-lg border border-amber-100 text-[11px] text-slate-700">
                          <div className="font-semibold text-slate-900">
                            {h.editedBy} ({h.editedByRole}) • {new Date(h.editedAt).toLocaleString('en-IN')}
                          </div>
                          <div>Changed: {h.changedFields.join(', ')}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {completedSuccess && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center space-x-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span className="font-semibold">{completedSuccess}</span>
                </div>
              )}

              {/* Consultation Form */}
              <form onSubmit={handleSubmitConsultation} className="space-y-4 text-xs">
                {/* 1. Clinical Diagnosis */}
                <div>
                  <label className="block font-semibold text-slate-800 mb-1.5">
                    Dermatological / Trichological Diagnosis *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isReadOnly}
                    placeholder="e.g. Acne Vulgaris Grade II, Androgenetic Alopecia Grade 3, Melasma..."
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl focus:border-[#0d6e75] focus:ring-2 focus:ring-[#0d6e75]/15 outline-none text-xs font-medium text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:cursor-not-allowed transition"
                  />
                </div>

                {/* 2. Clinical Observations & Procedure Notes */}
                <div>
                  <label className="block font-semibold text-slate-800 mb-1.5 flex items-center justify-between">
                    <span>Clinical Observations &amp; Procedure Notes *</span>
                    <span className="text-[11px] text-slate-400 font-normal">
                      Saved to Consultation #{activeConsultationNumber}
                    </span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    disabled={isReadOnly}
                    placeholder="Enter examination findings, Wood's lamp / dermatoscope results, procedure instructions..."
                    value={chiefComplaints}
                    onChange={(e) => setChiefComplaints(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl focus:border-[#0d6e75] focus:ring-2 focus:ring-[#0d6e75]/15 outline-none text-xs text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:cursor-not-allowed transition"
                  />
                </div>

                {/* 3. Structured Prescription Builder */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex justify-between items-center">
                    <label className="font-semibold text-slate-800 block">Medications &amp; Prescriptions</label>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={handleAddMedicineRow}
                        className="text-[#0d6e75] hover:text-[#084e54] font-semibold flex items-center space-x-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Medicine</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      <div className="col-span-4">Medicine Name</div>
                      <div className="col-span-2">Dosage</div>
                      <div className="col-span-2">Frequency</div>
                      <div className="col-span-2">Duration</div>
                      <div className="col-span-2">Instructions</div>
                    </div>
                    {prescriptionRows.map((row, idx) => {
                      const suggestions =
                        !isReadOnly && activeMedSuggestIdx === idx ? getProductSuggestions(row.medicineName) : [];
                      return (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-[#f8fbfb] p-2.5 rounded-xl border border-slate-200/80 items-center"
                      >
                        <div className="sm:col-span-4 relative">
                          <label className="sm:hidden block text-[10px] font-semibold text-slate-500 mb-0.5">Medicine Name</label>
                          <input
                            type="text"
                            disabled={isReadOnly}
                            placeholder="Type product / medicine name..."
                            value={row.medicineName}
                            onFocus={() => {
                              setActiveMedSuggestIdx(idx);
                              setHighlightedSuggestIdx(0);
                            }}
                            onBlur={() => {
                              setTimeout(() => {
                                setActiveMedSuggestIdx((prev) => (prev === idx ? null : prev));
                              }, 150);
                            }}
                            onChange={(e) => {
                              handleUpdateMedicineRow(idx, 'medicineName', e.target.value);
                              setActiveMedSuggestIdx(idx);
                              setHighlightedSuggestIdx(0);
                            }}
                            onKeyDown={(e) => {
                              if (suggestions.length === 0) return;
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                setHighlightedSuggestIdx((prev) => (prev + 1) % suggestions.length);
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setHighlightedSuggestIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
                              } else if (e.key === 'Enter' && activeMedSuggestIdx === idx) {
                                e.preventDefault();
                                handleSelectProductSuggestion(idx, suggestions[highlightedSuggestIdx] || suggestions[0]);
                              } else if (e.key === 'Escape') {
                                setActiveMedSuggestIdx(null);
                              }
                            }}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs disabled:bg-slate-100 focus:border-[#0d6e75] focus:ring-1 focus:ring-[#0d6e75]/30 outline-none"
                          />
                          {suggestions.length > 0 && (
                            <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                              {suggestions.map((prod, sIdx) => (
                                <button
                                  key={String(prod._id || prod.name)}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectProductSuggestion(idx, prod);
                                  }}
                                  className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                                    sIdx === highlightedSuggestIdx ? 'bg-teal-50 text-[#0d6e75]' : 'hover:bg-slate-50 text-slate-800'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold truncate flex items-center gap-1.5">
                                      <Package className="w-3 h-3 text-[#0d6e75] shrink-0" />
                                      <span className="truncate">{prod.name}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 truncate pl-4">
                                      {prod.category}
                                      {prod.volume ? ` • ${prod.volume} ${prod.unit || ''}` : ''}
                                      {prod.stockQuantity !== undefined ? ` • Stock: ${Number(prod.stockQuantity.toFixed(2))}` : ''}
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <label className="sm:hidden block text-[10px] font-semibold text-slate-500 mb-0.5">Dosage</label>
                          <input
                            type="text"
                            disabled={isReadOnly}
                            placeholder="e.g. 500mg"
                            value={row.dosage}
                            onChange={(e) => handleUpdateMedicineRow(idx, 'dosage', e.target.value)}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs disabled:bg-slate-100 focus:border-[#0d6e75] focus:ring-1 focus:ring-[#0d6e75]/30 outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="sm:hidden block text-[10px] font-semibold text-slate-500 mb-0.5">Frequency</label>
                          <select
                            disabled={isReadOnly}
                            value={row.frequency}
                            onChange={(e) => handleUpdateMedicineRow(idx, 'frequency', e.target.value)}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs disabled:bg-slate-100 focus:border-[#0d6e75] focus:ring-1 focus:ring-[#0d6e75]/30 outline-none"
                          >
                            <option value="1-0-1">1-0-1 (Twice)</option>
                            <option value="1-0-0">1-0-0 (Morning)</option>
                            <option value="0-0-1">0-0-1 (Night)</option>
                            <option value="1-1-1">1-1-1 (Thrice)</option>
                            <option value="SOS">SOS (As needed)</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="sm:hidden block text-[10px] font-semibold text-slate-500 mb-0.5">Duration</label>
                          <input
                            type="text"
                            disabled={isReadOnly}
                            placeholder="e.g. 5 Days"
                            value={row.duration}
                            onChange={(e) => handleUpdateMedicineRow(idx, 'duration', e.target.value)}
                            className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs disabled:bg-slate-100 focus:border-[#0d6e75] focus:ring-1 focus:ring-[#0d6e75]/30 outline-none"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-1.5">
                          <div className="flex-1">
                            <label className="sm:hidden block text-[10px] font-semibold text-slate-500 mb-0.5">Instructions</label>
                            <input
                              type="text"
                              disabled={isReadOnly}
                              placeholder="e.g. After food"
                              value={row.instructions}
                              onChange={(e) => handleUpdateMedicineRow(idx, 'instructions', e.target.value)}
                              className="w-full p-2 bg-white border border-slate-200 rounded-lg text-xs disabled:bg-slate-100 focus:border-[#0d6e75] focus:ring-1 focus:ring-[#0d6e75]/30 outline-none"
                            />
                          </div>
                          {!isReadOnly && prescriptionRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMedicineRow(idx)}
                              className="text-slate-400 hover:text-rose-500 p-2 rounded-lg hover:bg-rose-50 transition self-end sm:self-center cursor-pointer"
                              title="Delete Row"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>

                  <textarea
                    rows={2}
                    disabled={isReadOnly}
                    placeholder="Additional dietary advice, sunscreen application guidelines, skincare routine..."
                    value={prescriptionNotes}
                    onChange={(e) => setPrescriptionNotes(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#0d6e75] focus:ring-2 focus:ring-[#0d6e75]/15 disabled:bg-slate-100 disabled:cursor-not-allowed transition"
                  />
                </div>

                {/* CR-04: Multiline Patient Review text box */}
                <div className="pt-2 border-t border-slate-100">
                  <label className="block font-semibold text-slate-800 mb-1.5 flex items-center space-x-1.5">
                    <MessageSquareText className="w-3.5 h-3.5 text-[#0d6e75]" />
                    <span>Patient Review (Feedback, Improvements &amp; Concerns)</span>
                  </label>
                  <textarea
                    rows={2}
                    disabled={isReadOnly}
                    placeholder="Record patient feedback, observed treatment improvements, concerns, and satisfaction for this consultation..."
                    value={patientReview}
                    onChange={(e) => setPatientReview(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl focus:border-[#0d6e75] focus:ring-2 focus:ring-[#0d6e75]/15 outline-none text-xs text-slate-800 placeholder:text-slate-400 disabled:bg-slate-100 disabled:cursor-not-allowed transition"
                  />
                </div>

                {/* CR-02 & CR-04: Handwritten Prescription Scan / Clinical Photos + Open Camera */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-semibold text-slate-800">
                      Handwritten Prescription Scan or Clinical Photo (Optional)
                    </label>
                    {!isReadOnly && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleOpenCamera}
                          disabled={imageUploading}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#0d6e75] hover:bg-[#09585e] text-white rounded-lg text-xs font-semibold shadow-2xs transition cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Open Camera</span>
                        </button>
                        <label className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold cursor-pointer transition">
                          <Upload className="w-3.5 h-3.5 text-slate-500" />
                          <span>Browse File</span>
                          <input
                            type="file"
                            accept="image/png, image/jpeg, image/webp"
                            onChange={handleImageUpload}
                            disabled={imageUploading}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="border border-dashed border-slate-300 rounded-xl p-4 bg-[#f8fbfb]">
                    {imageUploading && (
                      <div className="space-y-2 py-2 max-w-xs mx-auto text-center">
                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#0d6e75] rounded-full transition-all duration-200"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="text-[11px] font-semibold text-[#0d6e75]">
                          Compressing &amp; uploading image... {uploadProgress}%
                        </p>
                      </div>
                    )}

                    {visitImages.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-3">
                          {visitImages.map((img, idx) => (
                            <div key={idx} className="relative group">
                              <img
                                src={img.url}
                                alt={img.label || `Clinical Attachment ${idx + 1}`}
                                onClick={() =>
                                  setLightboxImage({
                                    url: img.url,
                                    label: `Consultation #${activeConsultationNumber} • Photo ${idx + 1}`,
                                  })
                                }
                                className="h-28 w-28 rounded-lg shadow-2xs border border-slate-200 object-cover cursor-pointer hover:opacity-90 transition"
                              />
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  disabled={removingImageIdx !== null}
                                  onClick={() => handleRemoveImage(idx)}
                                  className="absolute -top-2 -right-2 bg-rose-600 hover:bg-rose-700 text-white rounded-full p-1 shadow cursor-pointer disabled:opacity-60"
                                  title="Remove photo"
                                >
                                  {removingImageIdx === idx ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <X className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        <p className="text-[10px] text-[#0d6e75] font-semibold">
                          {visitImages.length} photo(s) attached to Consultation #{activeConsultationNumber}
                          {uploadedImageSizeKB ? ` (latest ${uploadedImageSizeKB} KB)` : ''}.
                        </p>
                      </div>
                    ) : !imageUploading ? (
                      <div className="text-center py-2">
                        {isReadOnly ? (
                          <p className="text-slate-400 text-xs italic">No clinical images attached to this consultation</p>
                        ) : (
                          <p className="text-slate-500 text-xs">
                            Use <strong>Open Camera</strong> to capture a prescription/clinical photo or <strong>Browse File</strong> (JPEG, PNG, WebP, max 5MB).
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>
                  {fileError && <p className="text-rose-600 text-[11px] font-semibold">{fileError}</p>}
                </div>

                {/* CR-04: Cumulative Clinical Photo Gallery (Chronological Visit 1 -> Visit N) */}
                <div className="pt-2 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 flex items-center space-x-1.5">
                      <Images className="w-4 h-4 text-[#0d6e75]" />
                      <span>
                        Cumulative Clinical Photo Gallery (Consultations 1 – {activeConsultationNumber})
                      </span>
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {cumulativeGalleryPhotos.length} photo(s)
                    </span>
                  </div>

                  {cumulativeGalleryPhotos.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[#f8fbfb] border border-slate-200/80 text-center text-xs text-slate-400">
                      No clinical photos recorded across consultations 1 through {activeConsultationNumber} yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {cumulativeGalleryPhotos.map((item, idx) => (
                        <div
                          key={idx}
                          onClick={() =>
                            setLightboxImage({
                              url: item.url,
                              label: `Consultation ${item.visitNumber} • ${item.dateLabel}`,
                            })
                          }
                          className="bg-white rounded-xl border border-slate-200 overflow-hidden cursor-pointer hover:border-[#0d6e75] transition group"
                        >
                          <div className="h-24 w-full bg-slate-100 overflow-hidden">
                            <img
                              src={item.url}
                              alt={`Consultation ${item.visitNumber}`}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </div>
                          <div className="p-1.5 text-[10px] font-semibold text-slate-700 truncate bg-white border-t border-slate-100">
                            Visit {item.visitNumber} • {item.dateLabel}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bottom Action Bar */}
                <div className="sticky bottom-0 z-20 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 mt-4 bg-white/95 backdrop-blur-md px-5 sm:px-6 py-3.5 rounded-b-2xl border-t border-slate-200/80 shadow-[0_-4px_12px_rgba(0,0,0,0.03)] flex flex-wrap items-center justify-between gap-3">
                  {isCompletedVisit && isEditingCompleted ? (
                    <>
                      <span className="text-[11px] text-amber-800 font-semibold">
                        Editing completed Consultation #{activeConsultationNumber} — audit history will be preserved.
                      </span>
                      <div className="flex items-center space-x-2 ml-auto">
                        <button
                          type="button"
                          onClick={() => populateFormFromVisit(selectedVisit)}
                          disabled={submitting}
                          className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                        <ButtonLoader
                          type="submit"
                          isLoading={submitting}
                          loadingText="Saving Changes..."
                          disabled={imageUploading}
                          className="px-5 py-2 bg-[#0d6e75] hover:bg-[#09585e] text-white font-semibold text-xs rounded-xl shadow-2xs space-x-1.5 cursor-pointer"
                        >
                          <Save className="w-4 h-4" />
                          <span>Save Prescription Changes</span>
                        </ButtonLoader>
                      </div>
                    </>
                  ) : isReadOnly ? (
                    <div className="w-full flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center space-x-2 text-emerald-800 bg-emerald-50 px-3 py-2 rounded-xl border border-emerald-200/80 font-semibold text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Consultation #{activeConsultationNumber} Completed</span>
                      </div>
                      <span className="text-xs text-slate-500 font-medium">
                        {selectedVisit.billId ? `Billed at POS: ${selectedVisit.billId}` : 'Ready / Awaiting settlement at POS'}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0d6e75]" />
                        Rule BR-03: Consultation #{activeConsultationNumber} queues for Reception POS billing upon submit.
                      </div>
                      <ButtonLoader
                        type="submit"
                        isLoading={submitting}
                        loadingText="Saving consultation..."
                        disabled={imageUploading}
                        className="px-6 py-2.5 bg-[#0d6e75] hover:bg-[#09585e] text-white font-semibold text-xs rounded-xl shadow-2xs space-x-2 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {imageUploading
                            ? `Uploading image (${uploadProgress}%)...`
                            : 'Complete Consultation & Queue for Billing'}
                        </span>
                      </ButtonLoader>
                    </>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* CR-02: Camera Capture Modal */}
      {showCameraModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <Camera className="w-4 h-4 text-[#0d6e75]" />
                <h3 className="font-bold text-slate-900 text-sm">Capture Prescription / Clinical Photo</h3>
              </div>
              <button
                type="button"
                onClick={handleCancelCamera}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {cameraError ? (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-2">
                  <p className="font-bold">Camera Unavailable</p>
                  <p>{cameraError}</p>
                </div>
              ) : capturedDataUrl ? (
                <div className="rounded-xl overflow-hidden bg-slate-900 border border-slate-200 flex items-center justify-center max-h-80">
                  <img src={capturedDataUrl} alt="Captured Preview" className="max-h-80 object-contain" />
                </div>
              ) : (
                <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-200 relative aspect-video flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {!cameraReady && (
                    <span className="absolute text-xs text-slate-300 font-semibold">Requesting camera access...</span>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleCancelCamera}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                {!cameraError && !capturedDataUrl && (
                  <button
                    type="button"
                    disabled={!cameraReady}
                    onClick={handleCaptureFrame}
                    className="px-4 py-2 rounded-xl bg-[#0d6e75] hover:bg-[#09585e] text-white text-xs font-semibold flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Capture</span>
                  </button>
                )}
                {capturedDataUrl && (
                  <>
                    <button
                      type="button"
                      onClick={clearCapturedPreview}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center space-x-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retake</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleUseCapturedPhoto}
                      className="px-4 py-2 rounded-xl bg-[#0d6e75] hover:bg-[#09585e] text-white text-xs font-semibold flex items-center space-x-1.5 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Use Photo</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Preview */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800">{lightboxImage.label}</span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex items-center justify-center max-h-[75vh]">
              <img src={lightboxImage.url} alt={lightboxImage.label} className="max-h-[68vh] object-contain rounded-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
