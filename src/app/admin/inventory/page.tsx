'use client';

import React, { useState, useEffect } from 'react';
import { Plus, Search, AlertTriangle, CheckCircle2, X, Trash2 } from 'lucide-react';
import { IInventory } from '@/types';
import { useInfiniteSlice } from '@/hooks/useInfiniteScroll';
import InfiniteScrollSentinel from '@/components/ui/InfiniteScrollSentinel';
import { ButtonLoader } from '@/components/ui/ButtonLoader';

export default function InventoryPage() {
  const [items, setItems] = useState<IInventory[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  const [newItem, setNewItem] = useState<{
    name: string;
    category: string;
    stockQty: number | '';
    minThreshold: number | '';
    unitPrice: number | '';
    supplier: string;
  }>({
    name: '',
    category: 'Hair Care',
    stockQty: 10,
    minThreshold: 5,
    unitPrice: 1200,
    supplier: 'L\'Oréal Professional',
  });

  useEffect(() => {
    async function loadInventory() {
      try {
        const res = await fetch('/api/inventory');
        const data = await res.json();
        if (data.success) setItems(data.data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadInventory();
  }, []);

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (newItem.stockQty === '' || newItem.unitPrice === '') {
      alert('Please enter stock quantity and unit price.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newItem,
          stockQty: Number(newItem.stockQty),
          minThreshold: newItem.minThreshold === '' ? 0 : Number(newItem.minThreshold),
          unitPrice: Number(newItem.unitPrice),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setItems([...items, data.data]);
        setShowModal(false);
        setNewItem({ name: '', category: 'Hair Care', stockQty: 10, minThreshold: 5, unitPrice: 1200, supplier: 'L\'Oréal Professional' });
      }
    } catch (err) {
      alert('Error creating inventory item');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteItem = async (item: IInventory) => {
    const id = String(item._id);
    if (deletingItemId) return;
    if (!window.confirm(`Delete stock item "${item.name}"? This cannot be undone.`)) return;
    setDeletingItemId(id);
    try {
      const res = await fetch(`/api/inventory?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setItems((prev) => prev.filter((it) => String(it._id) !== id));
      } else {
        alert(data.message || 'Failed to delete stock item');
      }
    } catch {
      alert('Error deleting stock item');
    } finally {
      setDeletingItemId(null);
    }
  };

  const filteredItems = items.filter(i =>
    i.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    i.supplier.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const {
    visibleItems,
    hasMore,
    loadMore,
    visibleCount,
    totalCount,
  } = useInfiniteSlice(filteredItems, 10, searchQuery);

  return (
    <div className="space-y-6">
      
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900">Inventory & Product Stock</h1>
          <p className="text-sm text-slate-600 font-medium mt-1">Track professional products, stock levels, suppliers, and reorder warnings.</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center justify-center space-x-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl shadow-md transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Add Stock Item</span>
        </button>
      </div>

      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
        <div className="relative w-full max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search stock item name or supplier..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-sky-500 outline-none font-medium"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-700">
            <thead className="bg-slate-50 text-slate-600 uppercase text-xs font-bold tracking-wider">
              <tr>
                <th className="px-6 py-3.5">Product Name</th>
                <th className="px-6 py-3.5">Category</th>
                <th className="px-6 py-3.5">Pack / Vol</th>
                <th className="px-6 py-3.5">In Stock Qty</th>
                <th className="px-6 py-3.5">Cost / Selling</th>
                <th className="px-6 py-3.5">Use Type</th>
                <th className="px-6 py-3.5">Status</th>
                <th className="px-6 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.map((item) => {
                const qty = Number(((item.stockQty ?? 0)).toFixed(2));
                const minLvl = item.minThreshold ?? 0;
                const isOut = qty <= 0;
                const isLow = qty > 0 && qty <= minLvl;
                return (
                  <tr key={item._id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-6 py-4 font-bold text-slate-900">
                      <div>{item.name}</div>
                      {item.sku ? <span className="text-[11px] font-mono text-slate-400">{item.sku}</span> : null}
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-700">{item.category}</td>
                    <td className="px-6 py-4 text-slate-600 font-medium">
                      {item.volume ? `${item.volume} ${item.unit || 'pcs'}` : '—'}
                    </td>
                    <td className="px-6 py-4 font-black text-slate-900">
                      {qty} {item.unit || 'Units'}
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-slate-900">₹{item.unitPrice}</div>
                      {item.costPrice !== undefined ? (
                        <div className="text-[11px] text-slate-500">
                          Cost: ₹{item.costPrice} {item.gstPercent ? `• GST ${item.gstPercent}%` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-6 py-4">
                      {item.internalUse ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          Internal Use
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                          Retail Sale
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {isOut ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 text-red-800">
                          <AlertTriangle className="w-3 h-3 mr-1 text-red-600" />
                          Out of Stock
                        </span>
                      ) : isLow ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                          <AlertTriangle className="w-3 h-3 mr-1 text-amber-600" />
                          Low Stock (Reorder)
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600" />
                          Sufficient
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <ButtonLoader
                        type="button"
                        isLoading={deletingItemId === String(item._id)}
                        loadingText="Deleting..."
                        onClick={() => handleDeleteItem(item)}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 hover:border-rose-300 rounded-lg text-xs font-bold space-x-1 cursor-pointer"
                        title="Delete Stock Item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </ButtonLoader>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <InfiniteScrollSentinel
          hasMore={hasMore}
          onLoadMore={loadMore}
          visibleCount={visibleCount}
          totalCount={totalCount}
          itemLabel="items"
        />
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-100 p-6 relative">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-base">Add Product to Inventory</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateItem} className="space-y-4 mt-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Item Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Olaplex No. 3 Hair Perfector"
                  value={newItem.name}
                  onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">In Stock Qty *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="10"
                    value={newItem.stockQty}
                    onChange={(e) => setNewItem({ ...newItem, stockQty: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unit Price (₹) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    placeholder="Enter price"
                    value={newItem.unitPrice}
                    onChange={(e) => setNewItem({ ...newItem, unitPrice: e.target.value === '' ? '' : Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Supplier Name</label>
                <input
                  type="text"
                  placeholder="Supplier or distributor"
                  value={newItem.supplier}
                  onChange={(e) => setNewItem({ ...newItem, supplier: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="pt-3 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-slate-600 font-semibold hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <ButtonLoader
                  type="submit"
                  isLoading={isSubmitting}
                  loadingText="Saving Item..."
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded-xl shadow-xs cursor-pointer"
                >
                  Save Stock Item
                </ButtonLoader>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
