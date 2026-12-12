'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSWRConfig } from 'swr';
import { Plus, Search, Clock, Sparkles, Package, Tag, Building2, CheckCircle2, Edit2, X, Filter, Upload, Image as ImageIcon, Star, Trash2 } from 'lucide-react';
import { IService, IProduct } from '@/types';
import { useClinic } from '@/context/ClinicContext';
import { useDebounce } from '@/hooks/useDebounce';
import InfiniteScrollSentinel from '@/components/ui/InfiniteScrollSentinel';
import { ButtonLoader } from '@/components/ui/ButtonLoader';

const PAGE_SIZE = 20;

const toEditableNumber = (val?: number | string | null): number | '' => {
  if (val === undefined || val === null || val === '') return '';
  const num = Number(val);
  return Number.isNaN(num) || num === 0 ? '' : num;
};

const parseNumericInput = (raw: string): number | '' => {
  if (raw === '') return '';
  const num = Number(raw);
  return Number.isNaN(num) ? '' : num;
};

type ServiceFormState = Omit<IService, 'duration' | 'price' | 'gstPercent'> & {
  duration: number | '';
  price: number | '';
  gstPercent: number | '';
};

type ProductFormState = Omit<IProduct, 'costPrice' | 'price' | 'gstPercent' | 'volume' | 'stockQuantity'> & {
  costPrice?: number | '';
  price: number | '';
  gstPercent?: number | '';
  volume?: number | '';
  stockQuantity?: number | '';
};

export default function ServicesAndProductsMasterPage() {
  const { stores, selectedStore } = useClinic();
  const { mutate } = useSWRConfig();
  const [activeTab, setActiveTab] = useState<'services' | 'products'>('services');
  const [services, setServices] = useState<IService[]>([]);
  const [products, setProducts] = useState<IProduct[]>([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadingMoreServices, setLoadingMoreServices] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [servicePage, setServicePage] = useState(1);
  const [productPage, setProductPage] = useState(1);
  const [hasMoreServices, setHasMoreServices] = useState(false);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [totalServiceCount, setTotalServiceCount] = useState(0);
  const [totalProductCount, setTotalProductCount] = useState(0);
  const [totalServicesAll, setTotalServicesAll] = useState(0);
  const [totalProductsAll, setTotalProductsAll] = useState(0);
  const [rawServiceCategories, setRawServiceCategories] = useState<string[]>([]);
  const [rawProductCategories, setRawProductCategories] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 300);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingServiceImage, setUploadingServiceImage] = useState(false);
  const [deletingServiceId, setDeletingServiceId] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const latestServiceReqRef = useRef(0);
  const latestProductReqRef = useRef(0);

  // Service Modal State (Create)
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [newService, setNewService] = useState<{
    name: string;
    category: string;
    duration: number | '';
    price: number | '';
    gstPercent: number | '';
    availableStores: string[];
    description: string;
    image: string;
    isFavorite: boolean;
  }>({
    name: '',
    category: 'Skin Care',
    duration: 30,
    price: 1500,
    gstPercent: 18,
    availableStores: ['ALL'],
    description: '',
    image: '',
    isFavorite: false,
  });

  // Service Modal State (Edit)
  const [showEditServiceModal, setShowEditServiceModal] = useState(false);
  const [editingService, setEditingService] = useState<ServiceFormState | null>(null);

  // Product Modal State (Create)
  const [showProductModal, setShowProductModal] = useState(false);
  const [newProduct, setNewProduct] = useState<{
    name: string;
    category: string;
    sku: string;
    price: number | '';
    gstPercent: number | '';
    availableStores: string[];
  }>({
    name: '',
    category: 'Skincare',
    sku: '',
    price: 650,
    gstPercent: 18,
    availableStores: ['ALL'],
  });

  // Product Modal State (Edit)
  const [showEditProductModal, setShowEditProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductFormState | null>(null);

  const invalidateMasterCache = useCallback(
    (kind: 'services' | 'products') => {
      const prefix = kind === 'services' ? '/api/masters/services' : '/api/masters/products';
      mutate((key) => typeof key === 'string' && key.startsWith(prefix), undefined, { revalidate: true });
    },
    [mutate]
  );

  const loadServices = useCallback(
    async (targetPage = 1, append = false, overrides?: { search?: string; category?: string }) => {
      const reqId = ++latestServiceReqRef.current;
      if (append) setLoadingMoreServices(true);
      else setLoadingServices(true);

      try {
        const searchVal = overrides?.search ?? debouncedSearch;
        const catVal = overrides?.category ?? categoryFilter;
        const params = new URLSearchParams({
          storeCode: selectedStore,
          page: String(targetPage),
          limit: String(PAGE_SIZE),
        });
        if (searchVal.trim()) params.set('search', searchVal.trim());
        if (catVal && catVal !== 'All') params.set('category', catVal);

        const res = await fetch(`/api/masters/services?${params.toString()}`);
        const data = await res.json();
        if (reqId !== latestServiceReqRef.current) return;

        if (data.success) {
          const incoming: IService[] = data.data || [];
          setServices((prev) => {
            if (!append) return incoming;
            const seen = new Set(prev.map((s) => String(s._id)));
            return [...prev, ...incoming.filter((s) => !seen.has(String(s._id)))];
          });
          setServicePage(targetPage);
          setTotalServiceCount(data.pagination?.total ?? incoming.length);
          setTotalServicesAll(data.totalAll ?? data.pagination?.total ?? incoming.length);
          setHasMoreServices(Boolean(data.pagination?.hasMore));
          if (Array.isArray(data.categories)) {
            setRawServiceCategories(data.categories);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (reqId === latestServiceReqRef.current) {
          setLoadingServices(false);
          setLoadingMoreServices(false);
        }
      }
    },
    [selectedStore, debouncedSearch, categoryFilter]
  );

  const loadProducts = useCallback(
    async (targetPage = 1, append = false, overrides?: { search?: string; category?: string }) => {
      const reqId = ++latestProductReqRef.current;
      if (append) setLoadingMoreProducts(true);
      else setLoadingProducts(true);

      try {
        const searchVal = overrides?.search ?? debouncedSearch;
        const catVal = overrides?.category ?? categoryFilter;
        const params = new URLSearchParams({
          storeCode: selectedStore,
          page: String(targetPage),
          limit: String(PAGE_SIZE),
        });
        if (searchVal.trim()) params.set('search', searchVal.trim());
        if (catVal && catVal !== 'All') params.set('category', catVal);

        const res = await fetch(`/api/masters/products?${params.toString()}`);
        const data = await res.json();
        if (reqId !== latestProductReqRef.current) return;

        if (data.success) {
          const incoming: IProduct[] = data.data || [];
          setProducts((prev) => {
            if (!append) return incoming;
            const seen = new Set(prev.map((p) => String(p._id)));
            return [...prev, ...incoming.filter((p) => !seen.has(String(p._id)))];
          });
          setProductPage(targetPage);
          setTotalProductCount(data.pagination?.total ?? incoming.length);
          setTotalProductsAll(data.totalAll ?? data.pagination?.total ?? incoming.length);
          setHasMoreProducts(Boolean(data.pagination?.hasMore));
          if (Array.isArray(data.categories)) {
            setRawProductCategories(data.categories);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (reqId === latestProductReqRef.current) {
          setLoadingProducts(false);
          setLoadingMoreProducts(false);
        }
      }
    },
    [selectedStore, debouncedSearch, categoryFilter]
  );

  useEffect(() => {
    loadServices(1, false);
    loadProducts(1, false);
  }, [selectedStore, debouncedSearch, categoryFilter, loadServices, loadProducts]);

  const loadMoreServices = () => {
    if (loadingMoreServices || !hasMoreServices) return;
    loadServices(servicePage + 1, true);
  };

  const loadMoreProducts = () => {
    if (loadingMoreProducts || !hasMoreProducts) return;
    loadProducts(productPage + 1, true);
  };

  const compressImageToBlob = (file: File): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Invalid image file'));
      };
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to process image'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) reject(new Error('Failed to compress image'));
            else resolve(blob);
          },
          'image/jpeg',
          0.85
        );
      };
      img.src = objectUrl;
    });
  };

  const handleServiceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, isEdit: boolean) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('Photo must be less than 5MB');
      return;
    }

    setUploadingServiceImage(true);
    try {
      const blob = await compressImageToBlob(file);
      const formData = new FormData();
      formData.append('folder', 'services');
      formData.append('file', new File([blob], `service-${Date.now()}.jpg`, { type: 'image/jpeg' }));

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.url) {
        alert(data.message || data.error || 'Failed to upload photo');
        return;
      }

      if (isEdit && editingService) {
        setEditingService({ ...editingService, image: data.url });
      } else {
        setNewService((prev) => ({ ...prev, image: data.url }));
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to upload image');
    } finally {
      setUploadingServiceImage(false);
    }
  };

  const handleServiceStoreToggle = (storeCode: string, isEdit: boolean) => {
    if (isEdit && editingService) {
      const current = editingService.availableStores || ['ALL'];
      if (storeCode === 'ALL') {
        const next = current.includes('ALL') ? [stores[0]?.code || 'NILA-TH'] : ['ALL'];
        setEditingService({ ...editingService, availableStores: next });
        return;
      }
      let next = current.includes('ALL') ? stores.map(s => s.code) : [...current];
      if (next.includes(storeCode)) {
        next = next.filter(c => c !== storeCode);
      } else {
        next.push(storeCode);
      }
      if (next.length === 0 || next.length === stores.length) {
        next = ['ALL'];
      }
      setEditingService({ ...editingService, availableStores: next });
    } else {
      const current = newService.availableStores || ['ALL'];
      if (storeCode === 'ALL') {
        const next = current.includes('ALL') ? [stores[0]?.code || 'NILA-TH'] : ['ALL'];
        setNewService({ ...newService, availableStores: next });
        return;
      }
      let next = current.includes('ALL') ? stores.map(s => s.code) : [...current];
      if (next.includes(storeCode)) {
        next = next.filter(c => c !== storeCode);
      } else {
        next.push(storeCode);
      }
      if (next.length === 0 || next.length === stores.length) {
        next = ['ALL'];
      }
      setNewService({ ...newService, availableStores: next });
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newService.duration === '' || newService.price === '') {
      alert('Please enter duration and price.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/masters/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newService,
          duration: Number(newService.duration),
          price: Number(newService.price),
          gstPercent: newService.gstPercent === '' ? 0 : Number(newService.gstPercent),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowServiceModal(false);
        setNewService({
          name: '',
          category: 'Skin Care',
          duration: 30,
          price: 1500,
          gstPercent: 18,
          availableStores: ['ALL'],
          description: '',
          image: '',
          isFavorite: false,
        });
        await loadServices(1, false);
        invalidateMasterCache('services');
      } else {
        alert(data.message || 'Error adding treatment');
      }
    } catch (err) {
      alert('Error adding treatment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingService) return;
    if (editingService.duration === '' || editingService.price === '') {
      alert('Please enter duration and price.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/masters/services', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editingService,
          duration: Number(editingService.duration),
          price: Number(editingService.price),
          gstPercent: editingService.gstPercent === '' ? 0 : Number(editingService.gstPercent),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowEditServiceModal(false);
        setEditingService(null);
        await loadServices(1, false);
        invalidateMasterCache('services');
      } else {
        alert(data.message || 'Error updating treatment');
      }
    } catch (err) {
      alert('Failed to update treatment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newProduct.price === '') {
      alert('Please enter product price.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/masters/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newProduct,
          price: Number(newProduct.price),
          gstPercent: newProduct.gstPercent === '' ? 0 : Number(newProduct.gstPercent),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowProductModal(false);
        setNewProduct({ name: '', category: 'Skincare', sku: '', price: 650, gstPercent: 18, availableStores: ['ALL'] });
        await loadProducts(1, false);
        invalidateMasterCache('products');
      } else {
        alert(data.message || 'Error adding product');
      }
    } catch (err) {
      alert('Error adding product');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    if (editingProduct.price === '') {
      alert('Please enter selling price.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/masters/products', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editingProduct,
          costPrice: editingProduct.costPrice === '' || editingProduct.costPrice === undefined ? 0 : Number(editingProduct.costPrice),
          price: Number(editingProduct.price),
          gstPercent: editingProduct.gstPercent === '' || editingProduct.gstPercent === undefined ? 0 : Number(editingProduct.gstPercent),
          volume: editingProduct.volume === '' || editingProduct.volume === undefined ? 0 : Number(editingProduct.volume),
          stockQuantity: editingProduct.stockQuantity === '' || editingProduct.stockQuantity === undefined ? 0 : Number(editingProduct.stockQuantity),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowEditProductModal(false);
        setEditingProduct(null);
        await loadProducts(1, false);
        invalidateMasterCache('products');
      } else {
        alert(data.message || 'Error updating product');
      }
    } catch (err) {
      alert('Failed to update product');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteService = async (svc: IService) => {
    if (deletingServiceId) return;
    if (!window.confirm(`Delete treatment "${svc.name}"? This cannot be undone.`)) return;
    setDeletingServiceId(String(svc._id));
    try {
      const res = await fetch(`/api/masters/services?id=${encodeURIComponent(String(svc._id))}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        await loadServices(1, false);
        invalidateMasterCache('services');
      } else {
        alert(data.message || 'Failed to delete treatment');
      }
    } catch {
      alert('Failed to delete treatment');
    } finally {
      setDeletingServiceId(null);
    }
  };

  const handleDeleteProduct = async (prod: IProduct) => {
    if (deletingProductId) return;
    if (!window.confirm(`Delete product "${prod.name}"? This cannot be undone.`)) return;
    setDeletingProductId(String(prod._id));
    try {
      const res = await fetch(`/api/masters/products?id=${encodeURIComponent(String(prod._id))}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        await loadProducts(1, false);
        invalidateMasterCache('products');
      } else {
        alert(data.message || 'Failed to delete product');
      }
    } catch {
      alert('Failed to delete product');
    } finally {
      setDeletingProductId(null);
    }
  };

  const serviceCategories = ['All', ...rawServiceCategories];
  const productCategories = ['All', ...rawProductCategories];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Services & Products Masters</h1>
          <p className="text-sm text-slate-500 mt-1 font-medium">
            Clinical treatments and retail products with GST %, session durations, and clinic branch availability.
          </p>
        </div>

        {/* Action button */}
        {activeTab === 'services' ? (
          <button
            onClick={() => setShowServiceModal(true)}
            className="flex items-center space-x-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-md transition-all self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Treatment</span>
          </button>
        ) : (
          <button
            onClick={() => setShowProductModal(true)}
            className="flex items-center space-x-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl shadow-md transition-all self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Product</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => {
            setActiveTab('services');
            setCategoryFilter('All');
          }}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center space-x-2 ${
            activeTab === 'services'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>Services & Treatments ({totalServicesAll})</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('products');
            setCategoryFilter('All');
          }}
          className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center space-x-2 ${
            activeTab === 'products'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Retail Products ({totalProductsAll})</span>
        </button>
      </div>

      {/* Search Bar & Category Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={
                activeTab === 'services'
                  ? 'Search treatments by name, description, or category...'
                  : 'Search products by name, SKU, or category...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="text-xs font-semibold text-slate-500 self-end sm:self-auto">
            Showing {activeTab === 'services' ? services.length : products.length} of{' '}
            {activeTab === 'services' ? totalServiceCount : totalProductCount}{' '}
            {activeTab === 'services' ? 'treatments' : 'products'}
          </div>
        </div>

        {/* Quick Category Filters */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 text-xs">
          <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px] mr-1 flex items-center">
            <Filter className="w-3 h-3 mr-1" /> Category:
          </span>
          {(activeTab === 'services' ? serviceCategories : productCategories).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all text-xs ${
                categoryFilter.toLowerCase() === cat.toLowerCase()
                  ? activeTab === 'services'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-sky-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {activeTab === 'services' ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {services.map((svc) => (
            <div
              key={svc._id}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-shadow relative group"
            >
              <div>
                {svc.image && (
                  <div className="relative h-36 w-full rounded-xl overflow-hidden mb-3 bg-slate-100 border border-slate-200">
                    <img src={svc.image} alt={svc.name} className="w-full h-full object-cover" />
                    {svc.isFavorite && (
                      <span className="absolute top-2 right-2 bg-amber-500 text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full shadow-xs flex items-center gap-1">
                        <Star className="w-3 h-3 fill-white" /> Home Favorite
                      </span>
                    )}
                  </div>
                )}
                {!svc.image && svc.isFavorite && (
                  <div className="mb-2">
                    <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 border border-amber-200">
                      <Star className="w-3 h-3 fill-amber-500 text-amber-500" /> Home Favorite
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-md">
                    {svc.category}
                  </span>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-semibold text-slate-600 flex items-center">
                      <Clock className="w-3.5 h-3.5 mr-1 text-slate-500" />
                      {svc.duration} mins
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingService({
                          ...svc,
                          duration: toEditableNumber(svc.duration),
                          price: toEditableNumber(svc.price),
                          gstPercent: toEditableNumber(svc.gstPercent),
                        });
                        setShowEditServiceModal(true);
                      }}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 font-bold text-xs rounded-lg transition-all border border-slate-200 hover:border-emerald-300 cursor-pointer"
                      title="Edit Treatment Details"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <ButtonLoader
                      type="button"
                      isLoading={deletingServiceId === String(svc._id)}
                      loadingText="..."
                      onClick={() => handleDeleteService(svc)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 font-bold text-xs rounded-lg border border-slate-200 hover:border-rose-300 space-x-1 cursor-pointer"
                      title="Delete Treatment"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </ButtonLoader>
                  </div>
                </div>

                <h3 className="font-bold text-slate-900 text-base">{svc.name}</h3>
                <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">{svc.description}</p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <span className="text-lg font-black text-slate-900">₹{svc.price}</span>
                  <span className="text-xs font-medium text-slate-500 ml-1.5">+ {svc.gstPercent ?? 18}% GST</span>
                </div>
                <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-md">
                  {svc.availableStores.includes('ALL') ? 'All Stores' : svc.availableStores.join(', ')}
                </span>
              </div>
            </div>
          ))}

          {!loadingServices && services.length === 0 && (
            <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200 text-sm">
              {searchQuery ? `No treatments found matching "${searchQuery}"` : 'No treatments found'}
            </div>
          )}
          </div>
          <InfiniteScrollSentinel
            hasMore={hasMoreServices}
            onLoadMore={loadMoreServices}
            isLoading={loadingServices || loadingMoreServices}
            visibleCount={services.length}
            totalCount={totalServiceCount}
            itemLabel="treatments"
            pageSize={PAGE_SIZE}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {products.map((prod) => (
            <div
              key={prod._id}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between hover:shadow-md transition-shadow relative group"
            >
              <div>
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-800 bg-sky-50 px-2.5 py-1 rounded-md">
                      {prod.category}
                    </span>
                    {prod.internalUse && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                        Internal Use
                      </span>
                    )}
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    {prod.sku && <span className="text-xs font-mono font-medium text-slate-500">{prod.sku}</span>}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct({
                          ...prod,
                          costPrice: toEditableNumber(prod.costPrice),
                          price: toEditableNumber(prod.price),
                          gstPercent: toEditableNumber(prod.gstPercent),
                          volume: toEditableNumber(prod.volume),
                          stockQuantity: toEditableNumber(prod.stockQuantity),
                        });
                        setShowEditProductModal(true);
                      }}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 bg-slate-100 hover:bg-sky-50 text-slate-700 hover:text-sky-700 font-bold text-xs rounded-lg transition-all border border-slate-200 hover:border-sky-300 cursor-pointer"
                      title="Edit Product Details"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <ButtonLoader
                      type="button"
                      isLoading={deletingProductId === String(prod._id)}
                      loadingText="..."
                      onClick={() => handleDeleteProduct(prod)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 font-bold text-xs rounded-lg border border-slate-200 hover:border-rose-300 space-x-1 cursor-pointer"
                      title="Delete Product"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </ButtonLoader>
                  </div>
                </div>

                <h3 className="font-bold text-slate-900 text-base">{prod.name}</h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-medium mt-1.5">
                  {prod.volume ? (
                    <span>
                      Pack: <strong className="text-slate-700">{prod.volume} {prod.unit || 'pcs'}</strong>
                    </span>
                  ) : null}
                  {prod.costPrice !== undefined && prod.costPrice > 0 ? (
                    <span>
                      Cost: <strong className="text-slate-700">₹{prod.costPrice}</strong>
                    </span>
                  ) : null}
                  {prod.stockQuantity !== undefined ? (
                    <span>
                      Stock:{' '}
                      <strong className={prod.stockQuantity <= (prod.minLevel ?? 0) ? 'text-rose-600' : 'text-emerald-700'}>
                        {Number(prod.stockQuantity.toFixed(2))}
                      </strong>
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <span className="text-lg font-black text-slate-900">₹{prod.price}</span>
                  <span className="text-xs font-medium text-slate-500 ml-1.5">+ {prod.gstPercent ?? 0}% GST</span>
                </div>
                <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-md">
                  {prod.availableStores.includes('ALL') ? 'All Stores' : prod.availableStores.join(', ')}
                </span>
              </div>
            </div>
          ))}

          {!loadingProducts && products.length === 0 && (
            <div className="col-span-full py-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200 text-sm">
              {searchQuery ? `No products found matching "${searchQuery}"` : 'No products found'}
            </div>
          )}
          </div>
          <InfiniteScrollSentinel
            hasMore={hasMoreProducts}
            onLoadMore={loadMoreProducts}
            isLoading={loadingProducts || loadingMoreProducts}
            visibleCount={products.length}
            totalCount={totalProductCount}
            itemLabel="products"
            pageSize={PAGE_SIZE}
          />
        </>
      )}

      {/* Service Modal (Create) */}
      {showServiceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-100 p-5 sm:p-7 relative my-auto max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4 shrink-0">
              <div>
                <h3 className="font-black text-slate-900 text-lg">Add Treatment Service</h3>
                <p className="text-xs text-slate-500 font-medium">Add clinical treatment details, pricing, and branch availability.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowServiceModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateService} className="space-y-4 text-sm overflow-y-auto pr-1 grow">
              {/* Row 1: 3 Columns (Service Name 2 cols, Category 1 col) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Service Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Laser Hair Reduction (Full Face)"
                    value={newService.name}
                    onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <select
                    value={newService.category}
                    onChange={(e) => setNewService({ ...newService, category: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                  >
                    <option value="Skin Care">Skin Care</option>
                    <option value="Hair Care">Hair Care</option>
                    <option value="Hair & Scalp">Hair & Scalp</option>
                    <option value="Laser Treatments">Laser Treatments</option>
                    <option value="Chemical Peels">Chemical Peels</option>
                    <option value="Consultation">Consultation</option>
                  </select>
                </div>
              </div>

              {/* Row 2: 3 Columns (Duration, Price, GST %) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Duration (Mins) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="30"
                    value={newService.duration}
                    onChange={(e) => setNewService({ ...newService, duration: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="Enter price"
                    value={newService.price}
                    onChange={(e) => setNewService({ ...newService, price: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GST %</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="18"
                    value={newService.gstPercent}
                    onChange={(e) => setNewService({ ...newService, gstPercent: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>

              {/* Row 3: Description (2 cols) & Photo (1 col) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Description</label>
                  <textarea
                    placeholder="Clinical purpose, technology used, and procedure description..."
                    value={newService.description}
                    onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none h-20 resize-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Treatment Photo</label>
                  <div className="flex items-center space-x-3 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                    {newService.image ? (
                      <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0 group">
                        <img src={newService.image} alt="Preview" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setNewService({ ...newService, image: '' })}
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold transition-opacity"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="w-16 h-16 rounded-lg border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 shrink-0">
                        <Upload className="w-4 h-4 mb-0.5" />
                        <span className="text-[9px] font-semibold">No Image</span>
                      </div>
                    )}
                    <div className="grow">
                      <label className={`inline-block px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-lg border border-slate-300 transition-colors shadow-2xs ${uploadingServiceImage ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}>
                        <span>{uploadingServiceImage ? 'Uploading...' : newService.image ? 'Change' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/png, image/jpeg, image/webp"
                          disabled={uploadingServiceImage}
                          onChange={(e) => handleServiceImageUpload(e, false)}
                          className="hidden"
                        />
                      </label>
                      <p className="text-[10px] text-slate-500 mt-0.5">PNG, JPG, WebP.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Home Page Favorite Toggle */}
              <div className="flex items-center space-x-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl">
                <input
                  type="checkbox"
                  id="fav-new"
                  checked={Boolean(newService.isFavorite)}
                  onChange={(e) => setNewService({ ...newService, isFavorite: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                />
                <label htmlFor="fav-new" className="text-xs font-bold text-slate-800 cursor-pointer flex items-center gap-1.5 select-none">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500 shrink-0" />
                  <span>Show in Homepage Top 6 Favorite Treatments (Surfaces on home page)</span>
                </label>
              </div>

              {/* Store Availability in THREE COLUMNS */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-bold text-slate-700">
                    Store Availability * (Check branches offering this service)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleServiceStoreToggle('ALL', false)}
                    className="text-xs text-emerald-600 font-bold hover:underline"
                  >
                    {newService.availableStores?.includes('ALL') ? 'Select Specific Branches' : 'All Stores (Available Everywhere)'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                  {stores.map((st) => {
                    const checked = newService.availableStores?.includes('ALL') || newService.availableStores?.includes(st.code);
                    return (
                      <label
                        key={st.code}
                        className={`flex items-center space-x-2 p-2 rounded-lg border cursor-pointer select-none transition-all ${
                          checked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(checked)}
                          onChange={() => handleServiceStoreToggle(st.code, false)}
                          className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                        />
                        <span className="text-xs truncate" title={st.name}>
                          <strong className="text-emerald-700 mr-1">[{st.code}]</strong>
                          {st.name.replace('Nila Clinic - ', '').replace('Nila Clinic ', '')}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowServiceModal(false)}
                  className="px-4 py-2 text-slate-600 font-bold hover:bg-slate-100 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <ButtonLoader
                  type="submit"
                  isLoading={isSubmitting}
                  loadingText="Saving..."
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-xs cursor-pointer"
                >
                  Save Treatment
                </ButtonLoader>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Service Modal (Edit & Update) */}
      {showEditServiceModal && editingService && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-100 p-5 sm:p-7 relative my-auto max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4 shrink-0">
              <div>
                <h3 className="font-black text-slate-900 text-lg">Edit Treatment Service</h3>
                <p className="text-xs text-slate-500 font-medium">Modify pricing, category, duration, and clinic branch access.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEditServiceModal(false);
                  setEditingService(null);
                }}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateService} className="space-y-4 text-sm overflow-y-auto pr-1 grow">
              {/* Row 1: 3 Columns (Service Name 2 cols, Category 1 col) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Service Name *</label>
                  <input
                    type="text"
                    required
                    value={editingService.name}
                    onChange={(e) => setEditingService({ ...editingService, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <select
                    value={editingService.category}
                    onChange={(e) => setEditingService({ ...editingService, category: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
                  >
                    <option value="Skin Care">Skin Care</option>
                    <option value="Hair Care">Hair Care</option>
                    <option value="Hair & Scalp">Hair & Scalp</option>
                    <option value="Laser Treatments">Laser Treatments</option>
                    <option value="Chemical Peels">Chemical Peels</option>
                    <option value="Consultation">Consultation</option>
                  </select>
                </div>
              </div>

              {/* Row 2: 3 Columns (Duration, Price, GST %) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Duration (Mins) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="30"
                    value={editingService.duration}
                    onChange={(e) => setEditingService({ ...editingService, duration: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="Enter price"
                    value={editingService.price}
                    onChange={(e) => setEditingService({ ...editingService, price: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GST %</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="18"
                    value={editingService.gstPercent}
                    onChange={(e) => setEditingService({ ...editingService, gstPercent: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>

              {/* Row 3: Description (2 cols) & Photo (1 col) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Description</label>
                  <textarea
                    placeholder="Clinical purpose, technology used, and procedure description..."
                    value={editingService.description || ''}
                    onChange={(e) => setEditingService({ ...editingService, description: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none h-20 resize-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Treatment Photo</label>
                  <div className="flex items-center space-x-3 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                    {editingService.image ? (
                      <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-300 bg-white shrink-0 group">
                        <img src={editingService.image} alt="Treatment" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setEditingService({ ...editingService, image: '' })}
                          className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-bold transition-opacity"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="w-16 h-16 rounded-lg border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 shrink-0">
                        <Upload className="w-4 h-4 mb-0.5" />
                        <span className="text-[9px] font-semibold">No Image</span>
                      </div>
                    )}
                    <div className="grow">
                      <label className={`inline-block px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-lg border border-slate-300 transition-colors shadow-2xs ${uploadingServiceImage ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}>
                        <span>{uploadingServiceImage ? 'Uploading...' : editingService.image ? 'Change' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/png, image/jpeg, image/webp"
                          disabled={uploadingServiceImage}
                          onChange={(e) => handleServiceImageUpload(e, true)}
                          className="hidden"
                        />
                      </label>
                      <p className="text-[10px] text-slate-500 mt-0.5">PNG, JPG, WebP.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Home Page Favorite Toggle */}
              <div className="flex items-center space-x-2 p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl">
                <input
                  type="checkbox"
                  id="fav-edit"
                  checked={Boolean(editingService.isFavorite)}
                  onChange={(e) => setEditingService({ ...editingService, isFavorite: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                />
                <label htmlFor="fav-edit" className="text-xs font-bold text-slate-800 cursor-pointer flex items-center gap-1.5 select-none">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500 shrink-0" />
                  <span>Show in Homepage Top 6 Favorite Treatments (Surfaces on home page)</span>
                </label>
              </div>

              {/* Store Availability in THREE COLUMNS */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block font-bold text-slate-700">
                    Store Availability * (Check branches offering this service)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleServiceStoreToggle('ALL', true)}
                    className="text-xs text-emerald-600 font-bold hover:underline"
                  >
                    {editingService.availableStores?.includes('ALL') ? 'Select Specific Branches' : 'All Stores (Available Everywhere)'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                  {stores.map((st) => {
                    const checked = editingService.availableStores?.includes('ALL') || editingService.availableStores?.includes(st.code);
                    return (
                      <label
                        key={st.code}
                        className={`flex items-center space-x-2 p-2 rounded-lg border cursor-pointer select-none transition-all ${
                          checked
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(checked)}
                          onChange={() => handleServiceStoreToggle(st.code, true)}
                          className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                        />
                        <span className="text-xs truncate" title={st.name}>
                          <strong className="text-emerald-700 mr-1">[{st.code}]</strong>
                          {st.name.replace('Nila Clinic - ', '').replace('Nila Clinic ', '')}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditServiceModal(false);
                    setEditingService(null);
                  }}
                  className="px-4 py-2 text-slate-600 font-bold hover:bg-slate-100 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <ButtonLoader
                  type="submit"
                  isLoading={isSubmitting}
                  loadingText="Updating..."
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-xs space-x-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Update &amp; Save</span>
                </ButtonLoader>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Modal (Create) */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-100 p-6 relative">
            <h3 className="font-black text-slate-900 text-lg mb-1">Add Retail Product</h3>
            <p className="text-sm text-slate-600 mb-4 font-medium">Add product catalog entry for retail sale.</p>

            <form onSubmit={handleCreateProduct} className="space-y-3.5 text-sm">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Niacinamide Clarifying Serum"
                  value={newProduct.name}
                  onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Serums"
                    value={newProduct.category}
                    onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SKU (Optional)</label>
                  <input
                    type="text"
                    placeholder="SKU-XXX-01"
                    value={newProduct.sku}
                    onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="Enter price"
                    value={newProduct.price}
                    onChange={(e) => setNewProduct({ ...newProduct, price: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GST %</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="18"
                    value={newProduct.gstPercent}
                    onChange={(e) => setNewProduct({ ...newProduct, gstPercent: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 text-slate-600 font-bold hover:bg-slate-100 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <ButtonLoader
                  type="submit"
                  isLoading={isSubmitting}
                  loadingText="Saving..."
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl shadow-xs cursor-pointer"
                >
                  Save Product
                </ButtonLoader>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Modal (Edit & Update) */}
      {showEditProductModal && editingProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-100 p-6 relative">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="font-black text-slate-900 text-lg">Edit Retail Product</h3>
                <p className="text-xs text-slate-500 mt-0.5">Modify price, SKU, category, and store availability.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEditProductModal(false);
                  setEditingProduct(null);
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateProduct} className="space-y-3.5 text-sm">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.category}
                    onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SKU</label>
                  <input
                    type="text"
                    value={editingProduct.sku || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cost Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Enter cost"
                    value={editingProduct.costPrice ?? ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, costPrice: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Selling Price (₹) *</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    placeholder="Enter price"
                    value={editingProduct.price}
                    onChange={(e) => setEditingProduct({ ...editingProduct, price: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">GST %</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Enter GST %"
                    value={editingProduct.gstPercent ?? ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, gstPercent: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Volume</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Enter volume"
                    value={editingProduct.volume ?? ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, volume: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Unit</label>
                  <input
                    type="text"
                    value={editingProduct.unit || 'pcs'}
                    onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Stock on Hand</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Enter stock"
                    value={editingProduct.stockQuantity ?? ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, stockQuantity: parseNumericInput(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center space-x-2 p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(editingProduct.internalUse)}
                  onChange={(e) => setEditingProduct({ ...editingProduct, internalUse: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
                />
                <span className="text-xs font-bold text-slate-800">Internal Use Only (Clinic Consumable)</span>
              </label>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Store Availability</label>
                <select
                  value={editingProduct.availableStores?.includes('ALL') ? 'ALL' : editingProduct.availableStores?.[0] || 'ALL'}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      availableStores: e.target.value === 'ALL' ? ['ALL'] : [e.target.value],
                    })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer"
                >
                  <option value="ALL">All Stores</option>
                  {stores.map((st) => (
                    <option key={st.code} value={st.code}>
                      [{st.code}] {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditProductModal(false);
                    setEditingProduct(null);
                  }}
                  className="px-4 py-2 text-slate-600 font-bold hover:bg-slate-100 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <ButtonLoader
                  type="submit"
                  isLoading={isSubmitting}
                  loadingText="Updating..."
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl shadow-xs space-x-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Update &amp; Save</span>
                </ButtonLoader>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
