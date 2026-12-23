'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CreditCard,
  Plus,
  Minus,
  Trash2,
  Printer,
  Search,
  X,
  User,
  Phone,
  Calendar,
  AlertCircle,
  Clock,
  Sparkles,
  Package,
  Receipt,
  UserCheck,
  CheckCircle2,
  RotateCcw,
  Loader2,
  RefreshCw,
  FileText,
  Eye,
} from 'lucide-react';
import {
  ICustomer,
  IService,
  IProduct,
  IStaff,
  IPaymentMode,
  IClinicSettings,
  IInvoice,
  IQuickSaleItem,
  IPaymentSplit,
  IPackageMaster,
  ICustomerPackage,
  IPrescribedProduct,
} from '@/types';
import { useClinic } from '@/context/ClinicContext';
import { useDebounce } from '@/hooks/useDebounce';
import { useMasterData } from '@/hooks/useMasterData';
import { ButtonLoader } from '@/components/ui/ButtonLoader';
import { PosGridSkeleton } from '@/components/ui/skeletons/PosGridSkeleton';
import PackageSchedulerModal from '@/components/admin/PackageSchedulerModal';
import ReceiptPrintView from '@/components/admin/ReceiptPrintView';
import { calculateGstBreakdown, calculateLineItem, getInvoiceBalance, round2 } from '@/lib/billingCalculations';

function QuickSalePOSContent() {
  const { user, selectedStore, stores, currentStoreObj } = useClinic();
  const searchParams = useSearchParams();
  const invoiceNoFromUrl = searchParams.get('invoiceNo');
  const apptIdFromUrl = searchParams.get('appointmentId');
  const mobileFromUrl = searchParams.get('mobile');
  const customerIdFromUrl = searchParams.get('customerId');
  const customerNameFromUrl = searchParams.get('customerName');
  const serviceNameFromUrl = searchParams.get('serviceName');
  const amountFromUrl = searchParams.get('amount');
  const staffNameFromUrl = searchParams.get('staffName');
  const [activeInvoiceNo, setActiveInvoiceNo] = useState<string | null>(null);
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null);

  // Masters from optimized client-side SWR Cache
  const {
    services,
    products,
    packages,
    staff: staffList,
    paymentModes,
    settings,
    invoices: recentBills,
    isLoading: isMasterLoading,
    refreshInvoices,
  } = useMasterData(selectedStore);

  // BUG-12: Filter active staff for line item attribution and tips
  const activeStaffList = useMemo(() => {
    return (staffList || []).filter((st) => st.isActive !== false);
  }, [staffList]);

  // Active Customer Lookup (FR-20, FR-21, FR-22)
  const [searchMobile, setSearchMobile] = useState('');
  const [matchingCustomers, setMatchingCustomers] = useState<ICustomer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<ICustomer | null>(null);
  const [customerPackages, setCustomerPackages] = useState<ICustomerPackage[]>([]);
  const [showInlineAddClient, setShowInlineAddClient] = useState(false);
  const [inlineClientName, setInlineClientName] = useState('');
  const [inlineClientGender, setInlineClientGender] = useState<'Female' | 'Male' | 'Other'>('Female');
  const [inlineClientEmail, setInlineClientEmail] = useState('');
  const [inlineClientArea, setInlineClientArea] = useState('');
  const [isAddingClient, setIsAddingClient] = useState(false);

  // Bill Information (FR-40)
  const [billDate, setBillDate] = useState(new Date().toISOString().split('T')[0]);
  const [items, setItems] = useState<IQuickSaleItem[]>([]);
  const [remarks, setRemarks] = useState('');

  // Modals for adding items
  const [showCatalogModal, setShowCatalogModal] = useState<'service' | 'product' | 'package' | null>(null);
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  const [includeInternalProducts, setIncludeInternalProducts] = useState(false);
  const [showRedeemPackageModal, setShowRedeemPackageModal] = useState(false);

  // Discounts (FR-45: value OR percent, one at a time)
  const [discountType, setDiscountType] = useState<'percent' | 'value'>('percent');
  const [discountValue, setDiscountValue] = useState<number>(0);

  // Tip (FR-48)
  const [tipAmount, setTipAmount] = useState<number>(0);
  const [tipStaffName, setTipStaffName] = useState<string>('');

  // Split Payments (FR-46) + Partial Payment / Balance Due (Change 2)
  const [payments, setPayments] = useState<Record<string, number>>({});
  const [cashTendered, setCashTendered] = useState<number>(0);
  const [allowPartialPayment, setAllowPartialPayment] = useState<boolean>(false);

  // Client Outstanding Balance & Collect Balance Modal (Change 2)
  const [clientBalanceInfo, setClientBalanceInfo] = useState<{
    totalBalance: number;
    invoices: Array<IInvoice & { outstanding: number }>;
  }>({ totalBalance: 0, invoices: [] });
  const [isLoadingBalance, setIsLoadingBalance] = useState(false);
  const [showCollectBalanceModal, setShowCollectBalanceModal] = useState(false);
  const [collectAmount, setCollectAmount] = useState<string>('');
  const [collectMode, setCollectMode] = useState<string>('Cash');
  const [collectDateTime, setCollectDateTime] = useState<string>('');
  const [collectNotes, setCollectNotes] = useState<string>('');
  const [collectError, setCollectError] = useState<string>('');
  const [isCollectingBalance, setIsCollectingBalance] = useState(false);

  // Print & Receipt Modal
  const [lastInvoice, setLastInvoice] = useState<IInvoice | null>(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptPrintFormat, setReceiptPrintFormat] = useState<'a4' | '80mm'>('a4');
  const [isProcessing, setIsProcessing] = useState(false);

  // Bill List Drawer (FR-53)
  const [showBillList, setShowBillList] = useState(false);
  const [recentBillFilter, setRecentBillFilter] = useState<'ALL' | 'services' | 'products' | 'packages'>('ALL');
  const [recentBillSearch, setRecentBillSearch] = useState('');
  const [schedulingPackage, setSchedulingPackage] = useState<ICustomerPackage | null>(null);

  // BUG-08: Recent Activity (Consultation Done Patients)
  const [recentConsultations, setRecentConsultations] = useState<any[]>([]);
  const [showRecentActivity, setShowRecentActivity] = useState(false);
  const [isLoadingRecent, setIsLoadingRecent] = useState(false);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);

  // Selected Customer Visit Stats & Bill Activity Modal
  const [customerActivity, setCustomerActivity] = useState<{
    totalVisits: number;
    lastVisitDate: string | null;
    totalRevenue: number;
    unpaidTotal: number;
    invoices: IInvoice[];
    visits: any[];
  } | null>(null);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [showBillActivityModal, setShowBillActivityModal] = useState(false);
  const [selectedActivityBill, setSelectedActivityBill] = useState<IInvoice | null>(null);
  const prefilledAppointmentKeyRef = React.useRef<string | null>(null);
  const isPaymentAutoSyncedRef = React.useRef<boolean>(true);
  const balanceAbortRef = React.useRef<AbortController | null>(null);
  const activityAbortRef = React.useRef<AbortController | null>(null);

  // Resolve prescribed products from structured visit metadata or prescriptionText against live product catalog
  const resolveVisitPrescribedProducts = (visit: any, catalogProducts: IProduct[]) => {
    const rawEntries: IPrescribedProduct[] = [];
    if (Array.isArray(visit?.prescribedProducts) && visit.prescribedProducts.length > 0) {
      for (const p of visit.prescribedProducts) {
        if (p?.productName?.trim()) rawEntries.push(p);
      }
    } else if (typeof visit?.prescriptionText === 'string' && visit.prescriptionText.includes('MEDICATIONS:')) {
      const medsSection = visit.prescriptionText.split(/SPECIAL INSTRUCTIONS:|FOLLOW-UP & LIFESTYLE:/i)[0];
      const lines = medsSection.replace('MEDICATIONS:', '').trim().split('\n');
      for (const line of lines) {
        const match = line.match(/^\d+\.\s*([^\[\n—-]+)/);
        if (match && match[1].trim()) {
          rawEntries.push({ productName: match[1].trim(), quantity: 1 });
        }
      }
    }

    return rawEntries.map((entry) => {
      const normName = entry.productName.replace(/\s+/g, ' ').trim().toLowerCase();
      const matchedProd =
        (entry.productId && catalogProducts.find((p) => String(p._id) === String(entry.productId))) ||
        catalogProducts.find((p) => p.name.replace(/\s+/g, ' ').trim().toLowerCase() === normName);
      const qty = Math.max(1, Number(entry.quantity || 1));
      const unitPrice = matchedProd ? Number(matchedProd.price || 0) : 0;
      return {
        productId: matchedProd ? String(matchedProd._id) : entry.productId,
        name: matchedProd ? matchedProd.name : entry.productName.trim(),
        dosage: entry.dosage,
        quantity: qty,
        price: unitPrice,
        total: unitPrice * qty,
        matched: Boolean(matchedProd),
        product: matchedProd,
      };
    });
  };

  // Load today's completed consultations awaiting billing (optimized query without image/history blobs)
  const loadRecentConsultations = () => {
    if (!selectedStore) return;
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const todayYMD = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    setIsLoadingRecent(true);
    fetch(
      `/api/visits?storeCode=${selectedStore}&status=Done&todayOnly=true&date=${todayYMD}&unbilledOnly=true&summaryOnly=true`
    )
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          setRecentConsultations(
            data.data.filter((v: any) => {
              if (v.billId) return false;
              const ts = v.consultedAt || v.createdAt;
              if (!ts) return false;
              const d = new Date(ts);
              if (isNaN(d.getTime())) return false;
              const localD = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
              return localD === todayYMD;
            })
          );
        }
      })
      .catch(() => { })
      .finally(() => setIsLoadingRecent(false));
  };

  useEffect(() => {
    loadRecentConsultations();
  }, [selectedStore]);

  // BR-03: Doctor restricted from seeing billing amounts or bills
  if (user && user.role === 'doctor') {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 p-6 rounded-2xl">
        <h3 className="font-bold text-sm">Doctor Access Restricted (Rule BR-03)</h3>
        <p className="text-xs mt-1">
          By clinical privacy rules, doctors cannot view clinic billing tickets, invoice amounts, or collections.
        </p>
      </div>
    );
  }

  // If navigated with ?invoiceNo=..., pre-populate the unpaid consultation bill
  useEffect(() => {
    if (invoiceNoFromUrl) {
      fetch(`/api/invoices?invoiceNo=${encodeURIComponent(invoiceNoFromUrl)}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.data) {
            const inv = data.data;
            if (inv.status === 'Paid') {
              alert(`Bill #${inv.invoiceNo} has already been settled as Paid.`);
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', '/admin/pos');
              }
              return;
            }
            setActiveInvoiceNo(inv.invoiceNo);
            if (inv.items && inv.items.length > 0) {
              setItems(inv.items);
            }
            if (inv.customerName || inv.customerMobile) {
              setSelectedCustomer({
                customerId: inv.customerId,
                name: inv.customerName,
                mobile: inv.customerMobile || inv.customerPhone,
                gender: 'Female',
              } as any);
              setSearchMobile(inv.customerMobile || inv.customerPhone || '');
            }
            if (inv.remarks) setRemarks(inv.remarks);
            if (inv.visitId) setSelectedVisitId(inv.visitId);
            const billTotal = inv.payableAmount || inv.grandTotal || 0;
            if (billTotal > 0) {
              isPaymentAutoSyncedRef.current = true;
              setPayments({ Cash: billTotal });
              setCashTendered(billTotal);
            }
          }
        })
        .catch(() => { });
    }
  }, [invoiceNoFromUrl]);

  // Pre-fill POS from Appointment Raise Sale / Bill POS URL params
  useEffect(() => {
    if (invoiceNoFromUrl) return;
    if (!apptIdFromUrl && !mobileFromUrl && !customerIdFromUrl) return;

    const urlKey = `${apptIdFromUrl || ''}|${mobileFromUrl || ''}|${customerIdFromUrl || ''}|${serviceNameFromUrl || ''}`;
    if (prefilledAppointmentKeyRef.current === urlKey && selectedCustomer) return;

    if (apptIdFromUrl) setSelectedAppointmentId(apptIdFromUrl);
    if (mobileFromUrl) setSearchMobile(mobileFromUrl);

    const resolveCustomerFromParams = async () => {
      try {
        let matched: ICustomer | null = null;
        if (mobileFromUrl) {
          const res = await fetch(`/api/customers?mobile=${encodeURIComponent(mobileFromUrl)}`);
          const data = await res.json();
          if (data.success && Array.isArray(data.data) && data.data.length > 0) {
            matched =
              (customerIdFromUrl &&
                data.data.find(
                  (c: ICustomer) => c.customerId === customerIdFromUrl || String(c._id) === customerIdFromUrl
                )) ||
              data.data[0];
          }
        }
        if (!matched && customerIdFromUrl) {
          const res = await fetch(`/api/customers?storeCode=ALL&search=${encodeURIComponent(customerIdFromUrl)}`);
          const data = await res.json();
          if (data.success && Array.isArray(data.data) && data.data.length > 0) {
            matched = data.data[0];
          }
        }
        if (matched) {
          setSelectedCustomer(matched);
          setMatchingCustomers([matched]);
          if (matched.mobile) setSearchMobile(matched.mobile);
        } else if (customerNameFromUrl || mobileFromUrl || customerIdFromUrl) {
          setSelectedCustomer({
            customerId: customerIdFromUrl || undefined,
            name: customerNameFromUrl || 'Walk-in Client',
            mobile: mobileFromUrl || '',
            gender: 'Female',
          } as any);
        }
      } catch { }
    };

    if (prefilledAppointmentKeyRef.current !== urlKey) {
      prefilledAppointmentKeyRef.current = urlKey;
      resolveCustomerFromParams();
    }
  }, [invoiceNoFromUrl, apptIdFromUrl, mobileFromUrl, customerIdFromUrl, customerNameFromUrl, serviceNameFromUrl]);

  // Populate booked service item once catalog is loaded when navigated via Raise Sale
  useEffect(() => {
    if (invoiceNoFromUrl || !serviceNameFromUrl || items.length > 0) return;
    if (services.length === 0 && staffList.length === 0) return;

    const svcQuery = serviceNameFromUrl.trim().toLowerCase();
    const matchedService =
      services.find((s) => s.name.trim().toLowerCase() === svcQuery) ||
      services.find((s) => s.name.trim().toLowerCase().includes(svcQuery) || svcQuery.includes(s.name.trim().toLowerCase()));

    const docQuery = (staffNameFromUrl || '').trim().toLowerCase();
    const matchedStaff =
      staffList.find((st) => st.name.trim().toLowerCase() === docQuery) ||
      activeStaffList[0] ||
      staffList[0];

    const parsedAmount = Number(amountFromUrl);
    const unitPrice =
      !isNaN(parsedAmount) && parsedAmount > 0
        ? parsedAmount
        : Number(matchedService?.price || 0);

    setItems([
      {
        type: 'service',
        itemId: matchedService?._id ? String(matchedService._id) : 'svc-5',
        name: matchedService?.name || serviceNameFromUrl,
        staffId: matchedStaff?._id,
        staffName: matchedStaff?.name || staffNameFromUrl || 'Attending Specialist',
        quantity: 1,
        price: unitPrice,
        discountPercent: 0,
        discountAmount: 0,
        total: unitPrice,
      },
    ]);
  }, [invoiceNoFromUrl, serviceNameFromUrl, amountFromUrl, staffNameFromUrl, services.length, staffList.length]);

  const loadCustomerActivity = (cust: ICustomer | null) => {
    if (activityAbortRef.current) {
      activityAbortRef.current.abort();
      activityAbortRef.current = null;
    }
    if (!cust) {
      setCustomerActivity(null);
      setSelectedActivityBill(null);
      setIsLoadingActivity(false);
      return;
    }
    const cid = cust.customerId || (cust._id ? String(cust._id) : '');
    const mob = cust.mobile || (cust as any).phone || '';
    if (!cid && !mob) {
      setCustomerActivity(null);
      setIsLoadingActivity(false);
      return;
    }

    const controller = new AbortController();
    activityAbortRef.current = controller;
    setIsLoadingActivity(true);
    fetch(
      `/api/invoices?activity=true&customerId=${encodeURIComponent(cid)}&mobile=${encodeURIComponent(mob)}`,
      { signal: controller.signal }
    )
      .then((res) => res.json())
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.success && data.data) {
          setCustomerActivity(data.data);
          setSelectedActivityBill((data.data.invoices || [])[0] || null);
        } else {
          setCustomerActivity(null);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setCustomerActivity(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingActivity(false);
      });
  };

  // Load client outstanding balance across branches (Change 2)
  const loadClientBalance = (cust?: ICustomer | null, rawMobile?: string) => {
    if (balanceAbortRef.current) {
      balanceAbortRef.current.abort();
      balanceAbortRef.current = null;
    }
    const cid = cust?.customerId || (cust?._id ? String(cust._id) : '');
    const mob = cust?.mobile || (cust as any)?.phone || rawMobile || '';
    const digits = mob.replace(/[^0-9]/g, '');
    if (!cid && digits.length < 5) {
      setClientBalanceInfo({ totalBalance: 0, invoices: [] });
      setIsLoadingBalance(false);
      return;
    }
    const controller = new AbortController();
    balanceAbortRef.current = controller;
    setIsLoadingBalance(true);
    const params = new URLSearchParams();
    if (cid) params.set('customerId', cid);
    if (mob) params.set('mobile', mob);
    fetch(`/api/balances?${params.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((json) => {
        if (controller.signal.aborted) return;
        if (json.success && json.data) {
          setClientBalanceInfo({
            totalBalance: Number(json.data.totalBalance || 0),
            invoices: json.data.invoices || [],
          });
        } else {
          setClientBalanceInfo({ totalBalance: 0, invoices: [] });
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setClientBalanceInfo({ totalBalance: 0, invoices: [] });
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingBalance(false);
      });
  };

  // Load customer packages & bill/visit activity & outstanding balance when selectedCustomer changes
  useEffect(() => {
    let cancelled = false;
    if (selectedCustomer) {
      fetch(`/api/packages/customer?customerId=${selectedCustomer.customerId || selectedCustomer._id}`)
        .then((res) => res.json())
        .then((data) => {
          if (cancelled) return;
          if (data.success) {
            setCustomerPackages(data.data || []);
          } else {
            setCustomerPackages([]);
          }
        })
        .catch(() => {
          if (!cancelled) setCustomerPackages([]);
        });
      loadCustomerActivity(selectedCustomer);
      loadClientBalance(selectedCustomer);
    } else {
      setCustomerPackages([]);
      setCustomerActivity(null);
      setSelectedActivityBill(null);
      setClientBalanceInfo({ totalBalance: 0, invoices: [] });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedCustomer]);

  // Also check outstanding balance as soon as a 10+ digit mobile number is typed (even before picking)
  const debouncedMobileForBalance = useDebounce(searchMobile, 300);
  useEffect(() => {
    if (selectedCustomer) return;
    const liveDigits = searchMobile.replace(/[^0-9]/g, '');
    const debouncedDigits = debouncedMobileForBalance.replace(/[^0-9]/g, '');
    if (liveDigits.length >= 10 && debouncedDigits.length >= 10) {
      loadClientBalance(null, debouncedMobileForBalance);
    } else {
      if (balanceAbortRef.current) {
        balanceAbortRef.current.abort();
        balanceAbortRef.current = null;
      }
      setIsLoadingBalance(false);
      setClientBalanceInfo({ totalBalance: 0, invoices: [] });
    }
  }, [debouncedMobileForBalance, searchMobile, selectedCustomer]);

  // 300ms Debounced mobile lookup (avoids firing API queries on every keystroke)
  const debouncedSearchMobile = useDebounce(searchMobile, 300);

  useEffect(() => {
    const mob = debouncedSearchMobile.trim();
    if (mob.length < 4) {
      setMatchingCustomers([]);
      return;
    }

    const controller = new AbortController();
    fetch(`/api/customers?mobile=${encodeURIComponent(mob)}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.success) {
          setMatchingCustomers(data.data || []);
          if (data.data.length === 1 && !selectedCustomer) {
            setSelectedCustomer(data.data[0]);
          }
        }
      })
      .catch(() => { });

    return () => {
      controller.abort();
    };
  }, [debouncedSearchMobile]);

  const handleMobileLookup = (mob: string) => {
    const hadLoadedCustomerOrBill = Boolean(selectedCustomer || selectedVisitId || activeInvoiceNo);
    if (hadLoadedCustomerOrBill) {
      handleReset(mob);
      setShowInlineAddClient(false);
      return;
    }
    setSearchMobile(mob);
    setShowInlineAddClient(false);
  };

  // Inline Add Client (FR-22)
  const handleInlineAddClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingClient) return;
    if (!inlineClientName.trim() || !searchMobile.trim()) {
      alert('Client Name and Mobile Number are required.');
      return;
    }

    setIsAddingClient(true);
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: inlineClientName.trim(),
          mobile: searchMobile.trim(),
          gender: inlineClientGender,
          email: inlineClientEmail,
          area: inlineClientArea,
          firstStoreId: selectedStore,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSelectedCustomer(data.data);
        setShowInlineAddClient(false);
        setMatchingCustomers([data.data]);
      } else {
        alert(data.message || 'Error creating client');
      }
    } catch (err) {
      alert('Failed to register client inline');
    } finally {
      setIsAddingClient(false);
    }
  };

  // Add Item to Bill (FR-42, FR-43)
  const addItemToBill = (item: IService | IProduct, type: 'service' | 'product') => {
    const defaultStaff = activeStaffList[0]?.name || staffList[0]?.name || 'Attending Specialist';
    const defaultStaffId = activeStaffList[0]?._id || staffList[0]?._id;

    const mins = type === 'service' ? Number((item as IService).duration) || 0 : 0;
    const durationLabel =
      mins > 0 ? (mins >= 60 && mins % 60 === 0 ? `${mins / 60} Hr` : `${mins} Mins`) : undefined;

    const newItem: IQuickSaleItem = {
      type,
      itemId: item._id,
      name: item.name,
      staffId: defaultStaffId,
      staffName: defaultStaff,
      quantity: 1,
      price: item.price,
      discountPercent: 0,
      discountAmount: 0,
      duration: durationLabel,
      total: item.price,
    };

    setItems((prev) => [...prev, newItem]);
    setShowCatalogModal(null);
  };

  // Sell Package in Quick Sale (FR-35)
  const addPackageToBill = (pkg: IPackageMaster) => {
    const defaultStaff = activeStaffList[0]?.name || staffList[0]?.name || 'Attending Specialist';
    const defaultStaffId = activeStaffList[0]?._id || staffList[0]?._id;

    const expiryYMD = pkg.validityDays
      ? new Date(Date.now() + pkg.validityDays * 86400000).toISOString().split('T')[0]
      : undefined;

    const newItem: IQuickSaleItem = {
      type: 'package',
      itemId: pkg._id,
      name: pkg.name,
      staffId: defaultStaffId,
      staffName: defaultStaff,
      quantity: 1,
      price: pkg.price,
      discountPercent: 0,
      discountAmount: 0,
      validityExpiryDate: expiryYMD,
      total: pkg.price,
    };

    setItems((prev) => [...prev, newItem]);
    setShowCatalogModal(null);
  };

  // Redeem Customer Package Sitting (FR-36: sitting added at ₹0 marked from package)
  const redeemSittingToBill = (custPkg: ICustomerPackage, serviceName: string) => {
    const defaultStaff = activeStaffList[0]?.name || staffList[0]?.name || 'Attending Specialist';
    const defaultStaffId = activeStaffList[0]?._id || staffList[0]?._id;

    const newItem: IQuickSaleItem = {
      type: 'package_use',
      itemId: custPkg.packageId,
      packageId: custPkg._id,
      name: `${serviceName} (From Package: ${custPkg.packageName})`,
      packageServiceName: serviceName,
      staffId: defaultStaffId,
      staffName: defaultStaff,
      quantity: 1,
      price: 0,
      discountPercent: 0,
      total: 0,
      isFromPackage: true,
    };

    setItems((prev) => [...prev, newItem]);
    setShowRedeemPackageModal(false);
  };

  const updateItemField = (index: number, field: keyof IQuickSaleItem, value: any) => {
    const updated = [...items];
    const current = { ...updated[index], [field]: value };

    if (field === 'discountPercent') {
      current.discountInputMode = 'percent';
    } else if (field === 'discountAmount') {
      current.discountInputMode = 'amount';
    }

    if (current.type === 'package_use' || current.isFromPackage) {
      current.quantity = Math.max(0, Number(current.quantity) || 0);
      current.price = Math.max(0, Number(current.price) || 0);
      current.discountPercent = 0;
      current.discountAmount = 0;
      current.total = 0;
      updated[index] = current;
      setItems(updated);
      return;
    }

    const calc = calculateLineItem(current, maxAllowedDiscountPct);
    current.quantity = calc.quantity;
    current.price = calc.price;

    if (field === 'discountAmount') {
      // Preserve raw typed invalid values (negative or > gross) so inline field error stays visible
      current.discountAmount = value === '' ? 0 : value;
      current.discountPercent = calc.discountPercent;
      current.total = calc.error ? round2(Math.max(0, calc.gross - Math.max(0, Number(value) || 0))) : calc.total;
    } else if (field === 'discountPercent') {
      current.discountPercent = value === '' ? 0 : value;
      current.discountAmount = calc.discountAmount;
      current.total = calc.total;
    } else {
      current.discountPercent = calc.discountPercent;
      current.discountAmount = calc.discountAmount;
      current.total = calc.total;
    }

    updated[index] = current;
    setItems(updated);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, idx) => idx !== index));
  };

  // calculations (Section 10 Calculation Rules + CR-08 + Clinic Settings Rules)
  const isStaffUser = user?.role === 'staff';
  const canEditCatalogPrice = !isStaffUser || Boolean(settings?.staffCanEditPrice);
  const maxAllowedDiscountPct = isStaffUser
    ? Math.min(100, Math.max(0, Number(settings?.maxStaffDiscountPercent ?? 100)))
    : 100;

  const subtotal = round2(Math.max(0, items.reduce((sum, it) => sum + (it.total || 0), 0)));
  const rowDiscountTotal = round2(items.reduce((sum, it) => sum + (Math.max(0, Number(it.discountAmount) || 0)), 0));

  const rowErrors = items.map((it) => calculateLineItem(it, maxAllowedDiscountPct).error);
  const invalidRowDiscount = rowErrors.some((err) => Boolean(err));

  // Bill discount (CR-08: 0% to maxAllowedDiscountPct inclusive, prevent negative totals)
  let billDiscountAmount = 0;
  const rawDiscountNum = Number(discountValue);
  const maxFlatDiscountAllowed =
    subtotal > 0 ? Math.round((subtotal * maxAllowedDiscountPct) / 100) : 0;
  const invalidBillDiscount =
    discountType === 'percent'
      ? isNaN(rawDiscountNum) || rawDiscountNum < 0 || rawDiscountNum > maxAllowedDiscountPct
      : isNaN(rawDiscountNum) ||
      rawDiscountNum < 0 ||
      (maxAllowedDiscountPct < 100 && rawDiscountNum > maxFlatDiscountAllowed);

  const safeDiscountVal = isNaN(rawDiscountNum) ? 0 : Math.max(0, rawDiscountNum);
  if (discountType === 'percent') {
    const clampedPct = Math.min(maxAllowedDiscountPct, safeDiscountVal);
    billDiscountAmount = Math.round((subtotal * clampedPct) / 100);
  } else {
    billDiscountAmount = Math.min(subtotal, safeDiscountVal);
  }
  if (billDiscountAmount > subtotal) billDiscountAmount = subtotal;

  // GST (if enabled in settings — configurable via settings.gstConfig, never hardcoded)
  const isGstOn = Boolean(settings?.gstOnBills);
  const gstBreakdown = calculateGstBreakdown(items, billDiscountAmount, isGstOn, settings?.gstConfig);
  const gstAmount = gstBreakdown.tax;

  const grandTotal = round2(Math.max(0, gstBreakdown.taxableAmount + gstAmount));
  const payableAmount = round2(Math.max(0, grandTotal + Math.max(0, Number(tipAmount) || 0)));

  // Payment splits calculation
  const cashRaw = Number(payments['Cash']) || 0;
  const nonCashTotal = Object.entries(payments)
    .filter(([m]) => m !== 'Cash')
    .reduce((acc, [_, v]) => acc + (Number(v) || 0), 0);

  // Cash needed to settle the remaining bill after non-cash payments (Card, UPI, NEFT)
  const cashNeeded = Math.max(0, payableAmount - nonCashTotal);

  // If the patient pays with a larger currency note (e.g. ₹2000 note for ₹1800 bill):
  // The amount applied to settle the bill is capped at cashNeeded.
  const isCashOverpaid = cashRaw > cashNeeded && cashNeeded > 0;
  const effectiveCashApplied = isCashOverpaid ? cashNeeded : cashRaw;

  // Total paid towards the bill and balance remaining
  const totalPaidAcrossModes = nonCashTotal + effectiveCashApplied;
  const balanceRemaining = payableAmount - totalPaidAcrossModes;

  // Auto-sync single payment mode when payableAmount changes (unless Partial Payment is enabled or user manually edited payment inputs)
  useEffect(() => {
    if (allowPartialPayment) return;
    if (payableAmount <= 0) {
      isPaymentAutoSyncedRef.current = true;
      setPayments((prev) => {
        const zeroed: Record<string, number> = {};
        Object.keys(prev).forEach((k) => {
          zeroed[k] = 0;
        });
        return zeroed;
      });
      return;
    }
    if (!isPaymentAutoSyncedRef.current) return;
    setPayments((prev) => {
      const activeEntries = Object.entries(prev).filter(([_, amt]) => Number(amt) > 0);
      if (activeEntries.length <= 1) {
        const activeMode = activeEntries[0]?.[0] || 'Cash';
        return {
          ...prev,
          [activeMode]: payableAmount,
        };
      }
      return prev;
    });
  }, [payableAmount, allowPartialPayment]);

  // Cash Tendered (the actual currency note / cash handed over by the patient):
  // If the user entered 2000 in Cash or in Cash Tendered, effectiveCashTendered is 2000.
  // If cash is e.g. 200 in split payment, defaults to 200 (so change is 0 unless a higher note is entered).
  const effectiveCashTendered = cashTendered > 0
    ? Math.max(cashTendered, cashRaw)
    : Math.max(cashRaw, effectiveCashApplied);

  // Change amount calculation (only cash gives change: Section 10)
  // Example: Bill ₹1,800, patient gives ₹2,000 note -> Change = ₹200.
  const changeAmount = (effectiveCashTendered > effectiveCashApplied && effectiveCashApplied > 0)
    ? effectiveCashTendered - effectiveCashApplied
    : 0;

  // Set single payment mode helper
  const setExactPaymentMode = (modeName: string) => {
    isPaymentAutoSyncedRef.current = true;
    const newPayments: Record<string, number> = {};
    paymentModes.forEach((pm) => {
      newPayments[pm.name] = pm.name === modeName ? payableAmount : 0;
    });
    setPayments(newPayments);
    if (modeName === 'Cash') {
      setCashTendered(payableAmount);
    } else {
      setCashTendered(0);
    }
  };

  // 1-Click Auto-Balance helper for split payments
  const handleAutoBalance = () => {
    const activeEntries = Object.entries(payments).filter(([_, amt]) => Number(amt) > 0);
    const primaryMode = activeEntries[0]?.[0] || 'Cash';
    if (activeEntries.length <= 1) {
      isPaymentAutoSyncedRef.current = true;
    }
    setPayments((prev) => ({
      ...prev,
      [primaryMode]: Math.max(0, (Number(prev[primaryMode]) || 0) + balanceRemaining),
    }));
  };

  // Save Bill (FR-50, FR-51)
  const handleSaveBill = async () => {
    if (items.length === 0) {
      alert('Billing ticket is empty. Please add services or products.');
      return;
    }

    // BUG-16: Enforce minimum quantity 1
    if (items.some((it) => (Number(it.quantity) || 0) <= 0)) {
      alert('All line items must have a minimum quantity of 1.');
      return;
    }

    // BUG-17: Block negative totals
    if (subtotal < 0 || payableAmount < 0) {
      alert('Payable amount cannot be negative.');
      return;
    }

    let finalPayments = { ...payments };

    if (invalidRowDiscount || invalidBillDiscount) {
      const firstRowErr = rowErrors.find(Boolean);
      alert(
        firstRowErr ||
          `Invalid discount. Discount percentage must be between 0% and ${maxAllowedDiscountPct}%, and discount values cannot be negative.`
      );
      return;
    }

    // Partial payment vs full payment validation (Change 2)
    if (allowPartialPayment) {
      const enteredTotal = round2(
        Object.values(finalPayments).reduce((sum, v) => sum + Math.max(0, Number(v) || 0), 0)
      );
      if (enteredTotal > payableAmount + 0.01) {
        alert(`Paid amount (₹${enteredTotal.toFixed(2)}) cannot exceed payable amount (₹${payableAmount.toFixed(2)}).`);
        return;
      }
      const dueAmount = round2(Math.max(0, payableAmount - enteredTotal));
      if (dueAmount > 0 && !selectedCustomer && !searchMobile.trim()) {
        alert('Please select a customer or enter a mobile number when leaving a balance due.');
        return;
      }
    } else {
      // Full payment: if cash was overpaid, cap cash applied to remaining balance needed
      if (isCashOverpaid && nonCashTotal <= payableAmount) {
        if (cashRaw > payableAmount && nonCashTotal === 0) {
          setCashTendered(cashRaw);
        }
        finalPayments['Cash'] = cashNeeded;
      }
      const splitTotal = round2(
        Object.values(finalPayments).reduce((sum, v) => sum + (Number(v) || 0), 0)
      );
      if (Math.abs(splitTotal - payableAmount) > 0.5) {
        const diff = round2(payableAmount - splitTotal);
        alert(
          diff > 0
            ? `Payment total (₹${splitTotal.toFixed(2)}) is less than payable amount (₹${payableAmount.toFixed(2)}). Remaining balance: ₹${diff.toFixed(2)}. Enable "Partial / Balance Due" or click Auto-Balance to adjust.`
            : `Payment total (₹${splitTotal.toFixed(2)}) exceeds payable amount (₹${payableAmount.toFixed(2)}) by ₹${Math.abs(diff).toFixed(2)}. Please adjust the payment amount.`
        );
        return;
      }
    }

    setIsProcessing(true);

    const paymentSplits: IPaymentSplit[] = Object.entries(finalPayments)
      .filter(([_, amt]) => Number(amt) > 0)
      .map(([mode, amt]) => {
        const pmObj = paymentModes.find((p) => p.name === mode);
        return {
          mode,
          amount: Number(amt),
          type: pmObj?.type || 'non-cash',
        };
      });

    const computedPaidNow = allowPartialPayment
      ? round2(paymentSplits.reduce((s, p) => s + (Number(p.amount) || 0), 0))
      : payableAmount;

    const payload = {
      invoiceNo: activeInvoiceNo || undefined,
      storeId: selectedStore,
      customerId: selectedCustomer?.customerId,
      customerName: selectedCustomer ? selectedCustomer.name : 'Walk-in Client',
      customerMobile: selectedCustomer ? selectedCustomer.mobile : searchMobile || '+91 90000 00000',
      date: billDate,
      items,
      subtotal,
      rowDiscountTotal,
      billDiscountType: discountType,
      billDiscountValue: discountValue,
      discount: billDiscountAmount,
      tax: gstAmount,
      grandTotal,
      tipAmount,
      tipStaffName,
      payableAmount,
      payments: paymentSplits,
      paidAmount: computedPaidNow,
      allowPartialPayment,
      changeAmount: allowPartialPayment ? 0 : changeAmount,
      remarks,
      staffName: user?.name || 'Front Desk Staff',
      staffRole: user?.role || 'staff',
      status: 'Paid',
      visitId: selectedVisitId || undefined,
      appointmentId: selectedAppointmentId || undefined,
    };

    try {
      const res = await fetch('/api/pos/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        setLastInvoice(data.data);
        setShowReceiptModal(true);
        // Clear screen and remove query params (FR-50)
        handleReset();
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', '/admin/pos');
        }
        refreshInvoices();
        loadRecentConsultations();
      } else {
        alert(data.message || 'Error completing checkout');
      }
    } catch (err) {
      alert('Failed to save bill');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = (nextSearchMobile = '') => {
    setActiveInvoiceNo(null);
    setSelectedVisitId(null);
    setSelectedAppointmentId(null);
    prefilledAppointmentKeyRef.current = null;
    setItems([]);
    setSelectedCustomer(null);
    setCustomerPackages([]);
    setCustomerActivity(null);
    setSelectedActivityBill(null);
    setShowBillActivityModal(false);
    setShowInlineAddClient(false);
    setSearchMobile(nextSearchMobile);
    setMatchingCustomers([]);
    setDiscountType('percent');
    setDiscountValue(0);
    setTipAmount(0);
    setTipStaffName('');
    setRemarks('');
    setCashTendered(0);
    setAllowPartialPayment(false);
    isPaymentAutoSyncedRef.current = true;
    if (balanceAbortRef.current) {
      balanceAbortRef.current.abort();
      balanceAbortRef.current = null;
    }
    if (activityAbortRef.current) {
      activityAbortRef.current.abort();
      activityAbortRef.current = null;
    }
    setIsLoadingBalance(false);
    setIsLoadingActivity(false);
    setClientBalanceInfo({ totalBalance: 0, invoices: [] });
    const initialMap: Record<string, number> = {};
    paymentModes.forEach((pm) => {
      initialMap[pm.name] = 0;
    });
    setPayments(initialMap);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/admin/pos');
    }
  };

  if (isMasterLoading && services.length === 0 && products.length === 0) {
    return (
      <div className="space-y-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <div className="h-5 bg-slate-200 rounded-md w-48 animate-pulse" />
            <div className="h-3 bg-slate-100 rounded w-72 animate-pulse" />
          </div>
          <div className="h-8 bg-slate-100 rounded-xl w-32 animate-pulse" />
        </div>
        <PosGridSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Quick Sale Header matching Figure 3 */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center space-x-2.5">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Quick Sale (POS Billing)</h1>
            <span className="text-xs font-mono font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-md">
              Store: [{selectedStore}] {currentStoreObj?.name ? currentStoreObj.name.replace('Nila Clinic - ', '') : selectedStore}
            </span>
          </div>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Collect customer details, add treatments/products, apply discounts, take split payments, and print receipts.
          </p>
        </div>

        <div className="flex items-center space-x-2.5 self-start sm:self-auto">
          {/* Bill Date */}
          <div className="flex items-center space-x-1.5 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 text-sm">
            <Calendar className="w-4 h-4 text-slate-500" />
            <input
              type="date"
              value={billDate}
              disabled={user?.role !== 'admin' && !settings?.backDatedBillingRoles?.includes(user?.role || '')}
              onChange={(e) => setBillDate(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 outline-none text-sm disabled:opacity-60"
            />
          </div>

          <button
            onClick={() => setShowBillList(!showBillList)}
            className="flex items-center space-x-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-sm font-bold hover:bg-slate-800 transition-all shadow-xs"
          >
            <Receipt className="w-4 h-4" />
            <span>Recent Bills ({recentBills.length})</span>
          </button>
        </div>
      </div>

      {/* Main Single-Page Quick Sale Layout (Figure 3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Customer, Items Grid, Add Items, Discounts, Split Payment, Remarks */}
        <div className="lg:col-span-8 space-y-4">
          {/* Collecting Payment for Doctor Consultation Bill Alert */}
          {activeInvoiceNo && (
            <div className="bg-amber-50 border border-amber-300 p-4 rounded-2xl flex items-center justify-between text-sm text-amber-950 shadow-xs">
              <div className="flex items-center space-x-2.5">
                <AlertCircle className="w-5 h-5 text-amber-700 shrink-0" />
                <span>
                  Collecting payment for Doctor Consultation Bill <strong>#{activeInvoiceNo}</strong> ({selectedCustomer?.name || 'Client'})
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleReset()}
                className="text-amber-900 underline hover:text-amber-950 font-bold ml-2 text-sm"
              >
                Cancel / New Ticket
              </button>
            </div>
          )}

          {/* 1. Customer Section (FR-20, FR-21, FR-22) */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="text-sm font-black text-slate-900 flex flex-wrap items-center justify-between gap-2">
              <span>1. Customer Details</span>
              {selectedCustomer && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center space-x-1.5 text-emerald-800 font-bold bg-emerald-50 px-2.5 py-0.5 rounded-md text-xs border border-emerald-200">
                    <span>✓ {selectedCustomer.name} {selectedCustomer.customerId ? `(${selectedCustomer.customerId})` : ''}</span>
                    <button
                      type="button"
                      onClick={() => handleReset()}
                      className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                      title="Change customer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (customerActivity?.invoices?.length && !selectedActivityBill) {
                        setSelectedActivityBill(customerActivity.invoices[0]);
                      }
                      setShowBillActivityModal(true);
                    }}
                    className="inline-flex items-center space-x-1 text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline px-2 py-0.5 rounded-md bg-blue-50/70 border border-blue-200/70 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Bill Activity</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-2.5">
              <div className="flex items-center w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm">
                <span className="font-bold text-slate-500 mr-2">+91</span>
                <input
                  type="text"
                  placeholder="Mobile number [search]..."
                  value={searchMobile}
                  onChange={(e) => handleMobileLookup(e.target.value)}
                  className="w-full bg-transparent outline-none font-semibold text-slate-800 text-sm"
                />
              </div>

              {/* Matching Customers Dropdown */}
              {matchingCustomers.length > 0 && !selectedCustomer && (
                <select
                  onChange={(e) => {
                    const cust = matchingCustomers.find((c) => c.customerId === e.target.value);
                    if (cust) setSelectedCustomer(cust);
                  }}
                  className="w-full sm:w-64 bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 font-semibold"
                >
                  <option value="">Select Matching Client...</option>
                  {matchingCustomers.map((c) => (
                    <option key={c.customerId} value={c.customerId}>
                      {c.name} ({c.customerId}) - {c.firstStoreId}
                    </option>
                  ))}
                </select>
              )}

              {/* Add Client inline button */}
              <button
                type="button"
                onClick={() => setShowInlineAddClient(!showInlineAddClient)}
                className="px-4 py-2 bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200 font-bold rounded-xl text-sm flex items-center space-x-1.5 whitespace-nowrap shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>Add Client</span>
              </button>

              {/* BUG-08: Recent Activity button for consultation-done patients */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showRecentActivity;
                    setShowRecentActivity(next);
                    if (next) loadRecentConsultations();
                  }}
                  className={`px-3.5 py-2 rounded-xl text-sm font-bold flex items-center space-x-1.5 whitespace-nowrap transition-all shadow-xs cursor-pointer ${recentConsultations.length > 0
                      ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
                    }`}
                  title="Load completed doctor consultations"
                >
                  {isLoadingRecent ? (
                    <Loader2 className="w-4 h-4 text-amber-700 animate-spin" />
                  ) : (
                    <Clock className="w-4 h-4 text-amber-700" />
                  )}
                  <span>Recent Activity</span>
                  {recentConsultations.length > 0 && (
                    <span className="bg-amber-600 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold ml-1">
                      {recentConsultations.length}
                    </span>
                  )}
                </button>

                {showRecentActivity && (
                  <div className="absolute left-0 mt-2 w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 p-3 z-30 space-y-2">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 text-xs font-bold text-slate-800">
                      <span>Today&apos;s Completed Consultations ({recentConsultations.length})</span>
                      <div className="flex items-center space-x-1.5">
                        <button
                          type="button"
                          onClick={loadRecentConsultations}
                          disabled={isLoadingRecent}
                          className="text-slate-400 hover:text-indigo-600 p-0.5 rounded"
                          title="Refresh completed consultations"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRecent ? 'animate-spin text-indigo-600' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowRecentActivity(false)}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isLoadingRecent && recentConsultations.length === 0 ? (
                      <div className="py-4 text-center text-slate-400 text-xs flex items-center justify-center space-x-2">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                        <span>Loading today&apos;s consultations...</span>
                      </div>
                    ) : recentConsultations.length === 0 ? (
                      <div className="py-4 text-center text-slate-400 text-xs">
                        No pending consultations waiting for billing.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-72 overflow-y-auto">
                        {recentConsultations.map((v) => {
                          const resolvedProducts = resolveVisitPrescribedProducts(v, products);
                          const rxTotal = resolvedProducts.reduce((sum, p) => sum + p.total, 0);

                          return (
                            <div
                              key={v._id || v.visitId}
                              onClick={() => {
                                setActiveInvoiceNo(null);
                                setSelectedCustomer({
                                  customerId: v.patientId,
                                  name: v.patientName,
                                  mobile: v.patientPhone,
                                  gender: 'Female',
                                } as any);
                                setSearchMobile(v.patientPhone || '');
                                setSelectedVisitId(v.visitId || v._id);
                                setDiscountValue(0);
                                setTipAmount(0);
                                setCashTendered(0);
                                isPaymentAutoSyncedRef.current = true;
                                const resetPayments: Record<string, number> = {};
                                paymentModes.forEach((pm) => {
                                  resetPayments[pm.name] = 0;
                                });
                                setPayments(resetPayments);

                                const docStaff = staffList.find(
                                  (st) =>
                                    st.name.toLowerCase().trim() === String(v.doctorName || '').toLowerCase().trim() ||
                                    String(st._id) === String(v.doctorId)
                                );
                                const defaultStaff = docStaff?.name || activeStaffList[0]?.name || v.doctorName || 'Doctor';
                                const defaultStaffId = docStaff?._id || activeStaffList[0]?._id;

                                // Add doctor consultation item with amount 0 (BUG-01) plus only this consultation's prescribed products
                                const consultItem: IQuickSaleItem = {
                                  type: 'service',
                                  itemId: 'svc-5',
                                  name: `Doctor Consultation (${v.doctorName || 'Doctor'})`,
                                  staffId: defaultStaffId,
                                  staffName: v.doctorName || defaultStaff,
                                  quantity: 1,
                                  price: 0,
                                  discountPercent: 0,
                                  total: 0,
                                };

                                const productItems: IQuickSaleItem[] = [];
                                for (const rp of resolvedProducts) {
                                  if (!rp.matched || !rp.product) continue;
                                  const prodId = String(rp.product._id);
                                  const existingIdx = productItems.findIndex((it) => String(it.itemId) === prodId);
                                  if (existingIdx !== -1) {
                                    productItems[existingIdx].quantity += rp.quantity;
                                    productItems[existingIdx].total =
                                      productItems[existingIdx].price * productItems[existingIdx].quantity;
                                  } else {
                                    productItems.push({
                                      type: 'product',
                                      itemId: prodId,
                                      name: rp.name,
                                      staffId: defaultStaffId,
                                      staffName: v.doctorName || defaultStaff,
                                      quantity: rp.quantity,
                                      price: rp.price,
                                      discountPercent: 0,
                                      total: rp.total,
                                    });
                                  }
                                }

                                setItems([consultItem, ...productItems]);
                                setShowRecentActivity(false);
                              }}
                              className="p-2.5 hover:bg-amber-50 rounded-xl border border-slate-100 cursor-pointer text-xs space-y-1.5 transition"
                            >
                              <div className="flex items-center justify-between font-bold text-slate-900">
                                <span>{v.patientName}</span>
                                <span className="text-amber-700 font-semibold text-[11px] bg-amber-100/80 px-2 py-0.5 rounded-full">
                                  Consultation Done
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-500">
                                <span>{v.patientPhone}</span>
                                <span>Dr. {v.doctorName}</span>
                              </div>
                              {resolvedProducts.length > 0 && (
                                <div className="pt-1.5 mt-1 border-t border-slate-100 space-y-1">
                                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                                    <span className="flex items-center space-x-1">
                                      <Package className="w-3 h-3" />
                                      <span>Prescribed Products ({resolvedProducts.length})</span>
                                    </span>
                                    {rxTotal > 0 && <span>₹{rxTotal.toLocaleString('en-IN')}</span>}
                                  </div>
                                  <div className="space-y-0.5">
                                    {resolvedProducts.map((rp, idx) => (
                                      <div
                                        key={`${rp.productId || rp.name}-${idx}`}
                                        className="flex items-center justify-between text-[11px] text-slate-700"
                                      >
                                        <span className="truncate pr-2">
                                          {rp.name}
                                          {rp.quantity > 1 ? ` × ${rp.quantity}` : ''}
                                        </span>
                                        <span className={rp.matched ? 'font-bold text-slate-900' : 'text-slate-400 italic'}>
                                          {rp.matched ? `₹${rp.total.toLocaleString('en-IN')}` : 'Not in catalog'}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Outstanding Balance Payable Alert (Change 2: visible before billing starts; hidden when empty) */}
            {(selectedCustomer || searchMobile.replace(/[^0-9]/g, '').length >= 10) &&
              (isLoadingBalance || clientBalanceInfo.totalBalance > 0) && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex items-start space-x-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-black text-rose-950">
                      {isLoadingBalance
                        ? 'Checking client balance...'
                        : `Outstanding Balance: ₹${clientBalanceInfo.totalBalance.toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`}
                    </div>
                    {!isLoadingBalance && clientBalanceInfo.invoices.length > 0 && (
                      <div className="text-xs text-rose-800 mt-0.5">
                        Due on {clientBalanceInfo.invoices.length}{' '}
                        {clientBalanceInfo.invoices.length === 1 ? 'bill' : 'bills'}:{' '}
                        {clientBalanceInfo.invoices
                          .map((inv) => `${inv.invoiceNo} (₹${inv.outstanding.toLocaleString('en-IN')})`)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                </div>
                {!isLoadingBalance && clientBalanceInfo.totalBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nowLocal = new Date();
                      const pad = (n: number) => n.toString().padStart(2, '0');
                      const dtLocal = `${nowLocal.getFullYear()}-${pad(nowLocal.getMonth() + 1)}-${pad(
                        nowLocal.getDate()
                      )}T${pad(nowLocal.getHours())}:${pad(nowLocal.getMinutes())}`;
                      setCollectAmount(String(clientBalanceInfo.totalBalance));
                      setCollectMode(paymentModes[0]?.name || 'Cash');
                      setCollectDateTime(dtLocal);
                      setCollectNotes('');
                      setCollectError('');
                      setShowCollectBalanceModal(true);
                    }}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs whitespace-nowrap cursor-pointer"
                  >
                    Collect Balance
                  </button>
                )}
              </div>
            )}

            {/* Inline Add Client Form (FR-22) */}
            {showInlineAddClient && (
              <form onSubmit={handleInlineAddClient} className="p-3 bg-sky-50/50 rounded-xl border border-sky-100 space-y-2 text-xs">
                <div className="font-bold text-sky-900 text-[11px]">Inline Client Registration (No separate page needed)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Full Name *"
                    value={inlineClientName}
                    onChange={(e) => setInlineClientName(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                  <select
                    value={inlineClientGender}
                    onChange={(e) => setInlineClientGender(e.target.value as any)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                  >
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    type="email"
                    placeholder="Email (Optional)"
                    value={inlineClientEmail}
                    onChange={(e) => setInlineClientEmail(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Area (Optional)"
                    value={inlineClientArea}
                    onChange={(e) => setInlineClientArea(e.target.value)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                </div>
                <div className="flex justify-end space-x-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowInlineAddClient(false)}
                    className="px-3 py-1 text-slate-500 hover:bg-slate-200 rounded-lg text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <ButtonLoader
                    type="submit"
                    isLoading={isAddingClient}
                    loadingText="Saving Client..."
                    className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold shadow-2xs cursor-pointer"
                  >
                    Save &amp; Continue Billing
                  </ButtonLoader>
                </div>
              </form>
            )}

            {/* Selected Customer Visit & Revenue Strip */}
            {selectedCustomer && (
              <div className="grid grid-cols-1 sm:grid-cols-2 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60 text-xs">
                <div className="p-3 text-center sm:border-r border-b sm:border-b-0 border-slate-200">
                  <div className="font-bold text-slate-800">
                    Total Visit - {isLoadingActivity ? '...' : (customerActivity?.totalVisits ?? selectedCustomer.visits ?? 0)}
                  </div>
                  <div className="text-slate-600 font-medium mt-0.5">
                    Last Visit -{' '}
                    {isLoadingActivity
                      ? '...'
                      : customerActivity?.lastVisitDate
                        ? new Date(customerActivity.lastVisitDate).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                        : 'First Visit'}
                  </div>
                </div>
                <div className="p-3 text-center flex flex-col justify-center">
                  <div className="font-black text-slate-900 text-sm">
                    ₹{isLoadingActivity ? '...' : (customerActivity?.totalRevenue ?? selectedCustomer.totalSpent ?? 0).toLocaleString('en-IN')}
                  </div>
                  <div className="text-slate-600 font-semibold mt-0.5">Total Revenue</div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Items Table & Rows (FR-42, FR-44) */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex items-center justify-between text-sm font-black text-slate-900 border-b border-slate-100 pb-2.5">
              <span>2. Line Items ({items.length})</span>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-md border ${canEditCatalogPrice
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : 'text-amber-700 bg-amber-50 border-amber-200'
                  }`}
              >
                {canEditCatalogPrice ? 'Prices editable per item' : 'Prices locked for Staff (Admin rule)'}
              </span>
            </div>

            {items.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-sm">
                No items added yet. Click <strong>Service</strong> or <strong>Product</strong> below to add.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-xs font-bold">
                    <tr>
                      <th className="px-3.5 py-2.5">Service / Product *</th>
                      <th className="px-3.5 py-2.5">Attending Staff *</th>
                      <th className="px-3.5 py-2.5 text-center w-16">Qty</th>
                      <th className="px-3.5 py-2.5 text-right w-24">Price (₹)</th>
                      <th className="px-3.5 py-2.5 text-center w-20">Disc %</th>
                      <th className="px-3.5 py-2.5 text-center w-24">Disc (₹)</th>
                      <th className="px-3.5 py-2.5 text-right w-24">Total (₹)</th>
                      <th className="px-2 py-2.5 text-center w-10">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">{it.name}</td>
                        <td className="px-3.5 py-2.5">
                          <select
                            value={it.staffName || ''}
                            onChange={(e) => updateItemField(idx, 'staffName', e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm text-slate-800 font-medium"
                          >
                            {activeStaffList.map((st) => (
                              <option key={st._id} value={st.name}>
                                {st.name} ({st.designation})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <input
                            type="number"
                            min="1"
                            placeholder="1"
                            value={it.quantity === 0 || it.quantity === undefined ? '' : it.quantity}
                            onChange={(e) =>
                              updateItemField(
                                idx,
                                'quantity',
                                e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0)
                              )
                            }
                            className="w-14 text-center bg-slate-50 border border-slate-200 rounded-lg py-1 font-bold text-sm"
                          />
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <input
                            type="number"
                            min="0"
                            disabled={
                              Boolean(it.isFromPackage) ||
                              (!canEditCatalogPrice && !it.name.includes('Doctor Consultation'))
                            }
                            value={it.price === 0 && !it.isFromPackage ? '' : it.price}
                            onChange={(e) => updateItemField(idx, 'price', Math.max(0, Number(e.target.value) || 0))}
                            onFocus={(e) => e.target.select()}
                            placeholder="0"
                            title={
                              it.isFromPackage
                                ? 'Package redemption sitting is ₹0'
                                : !canEditCatalogPrice && !it.name.includes('Doctor Consultation')
                                  ? 'Price editing for Staff is disabled in Clinic Settings'
                                  : 'Click to edit item price'
                            }
                            className="w-24 text-right bg-white border border-slate-300 hover:border-emerald-500 focus:border-emerald-500 rounded-lg py-1 px-2 font-bold text-sm text-slate-900 shadow-2xs focus:ring-2 focus:ring-emerald-500/20 outline-none disabled:opacity-60 disabled:bg-slate-100 transition-colors"
                          />
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          {it.type === 'package_use' || it.isFromPackage ? (
                            <span className="text-xs text-slate-400">0</span>
                          ) : (
                            <input
                              type="number"
                              min={0}
                              max={maxAllowedDiscountPct}
                              step="any"
                              aria-label={`Disc % for ${it.name}`}
                              placeholder="0"
                              value={it.discountPercent === 0 || it.discountPercent === undefined ? '' : it.discountPercent}
                              onChange={(e) => {
                                const raw = e.target.value === '' ? '' : parseFloat(e.target.value);
                                updateItemField(idx, 'discountPercent', raw === '' || isNaN(raw as number) ? '' : raw);
                              }}
                              onFocus={(e) => e.target.select()}
                              className={`w-16 text-center bg-slate-50 border rounded-lg py-1 text-sm font-semibold ${
                                rowErrors[idx]
                                  ? 'border-rose-500 bg-rose-50 text-rose-700'
                                  : 'border-slate-200'
                              }`}
                            />
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-center align-top">
                          {it.type === 'package_use' || it.isFromPackage ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <div className="flex flex-col items-center">
                              <input
                                type="number"
                                step="any"
                                aria-label={`Disc (₹) for ${it.name}`}
                                placeholder="0"
                                value={it.discountAmount === 0 || it.discountAmount === undefined ? '' : it.discountAmount}
                                onChange={(e) => {
                                  const raw = e.target.value === '' ? '' : parseFloat(e.target.value);
                                  updateItemField(idx, 'discountAmount', raw === '' || isNaN(raw as number) ? '' : raw);
                                }}
                                onFocus={(e) => e.target.select()}
                                className={`w-20 text-center bg-slate-50 border rounded-lg py-1 text-sm font-semibold ${
                                  rowErrors[idx]
                                    ? 'border-rose-500 bg-rose-50 text-rose-700'
                                    : 'border-slate-200'
                                }`}
                              />
                              {rowErrors[idx] && (
                                <span className="text-[10px] font-bold text-rose-600 mt-0.5 whitespace-nowrap">
                                  {rowErrors[idx]}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-black text-slate-900 text-sm">
                          ₹{Number(it.total || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Add Items Action Bar (Figure 3) */}
            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2.5 text-sm">
              <span className="font-bold text-slate-600 mr-1">Add items:</span>
              <button
                type="button"
                onClick={() => setShowCatalogModal('service')}
                className="px-3.5 py-2 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 border border-emerald-200 rounded-xl font-bold flex items-center space-x-1.5 shadow-2xs"
              >
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>Service</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCatalogModal('product')}
                className="px-3.5 py-2 bg-sky-50 text-sky-900 hover:bg-sky-100 border border-sky-200 rounded-xl font-bold flex items-center space-x-1.5 shadow-2xs"
              >
                <Package className="w-4 h-4 text-sky-600" />
                <span>Product</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCatalogModal('package')}
                className="px-3.5 py-2 bg-purple-50 text-purple-900 hover:bg-purple-100 border border-purple-200 rounded-xl font-bold flex items-center space-x-1.5 shadow-2xs"
              >
                <Package className="w-4 h-4 text-purple-600" />
                <span>Package</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!selectedCustomer) {
                    alert('Please search or select a customer first to check active package sittings.');
                    return;
                  }
                  setShowRedeemPackageModal(true);
                }}
                className="px-3.5 py-2 bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-200 rounded-xl font-bold flex items-center space-x-1.5 shadow-2xs"
              >
                <span>Use Customer Package</span>
                {customerPackages.length > 0 && (
                  <span className="bg-amber-600 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                    {customerPackages.reduce((acc, p) => acc + (p.remainingSittings || 0), 0)} left
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* 3. Discounts & Tips (FR-45, FR-48) */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {/* Bill Discount (by value OR by percent) */}
            <div className="space-y-2">
              <span className="font-black text-slate-900 block text-sm">3. Bill Discount (One at a time)</span>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setDiscountType('percent')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs ${discountType === 'percent' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                >
                  By % (Percent)
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountType('value')}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs ${discountType === 'value' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                >
                  By ₹ (Value)
                </button>
                <input
                  type="number"
                  min={0}
                  max={discountType === 'percent' ? maxAllowedDiscountPct : maxFlatDiscountAllowed}
                  step="any"
                  value={discountValue === 0 ? '' : discountValue}
                  placeholder={discountType === 'percent' ? `0 - ${maxAllowedDiscountPct}%` : 'e.g. ₹500'}
                  onChange={(e) => {
                    const val = e.target.value === '' ? 0 : Number(e.target.value);
                    if (discountType === 'percent') {
                      setDiscountValue(isNaN(val) ? 0 : val);
                    } else {
                      setDiscountValue(isNaN(val) ? 0 : Math.min(subtotal, val));
                    }
                  }}
                  className={`w-32 px-3 py-1.5 bg-slate-50 border rounded-lg font-bold text-sm ${invalidBillDiscount ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200'
                    }`}
                />
              </div>
              {invalidBillDiscount || invalidRowDiscount ? (
                <span className="text-xs text-rose-600 block font-bold">
                  Discount must be within 0% – {maxAllowedDiscountPct}% (Max ₹{maxFlatDiscountAllowed.toLocaleString('en-IN')}).
                </span>
              ) : (
                <span className="text-xs text-slate-500 block font-medium">
                  Allowed discount: <strong>0% – {maxAllowedDiscountPct}%</strong> (Max ₹{maxFlatDiscountAllowed.toLocaleString('en-IN')})
                </span>
              )}
            </div>

            {/* Optional Tip against Staff (FR-48) */}
            <div className="space-y-2">
              <span className="font-black text-slate-900 block text-sm">Add Tip (Optional)</span>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  placeholder="Tip Amount (₹)"
                  value={tipAmount || ''}
                  onChange={(e) => setTipAmount(Number(e.target.value))}
                  className="w-32 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold text-sm"
                />
                <select
                  value={tipStaffName}
                  onChange={(e) => setTipStaffName(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                >
                  <option value="">Attribute Tip to Staff...</option>
                  {activeStaffList.map((st) => (
                    <option key={st._id} value={st.name}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 4. Split Payment Mode (FR-46 + Change 2 Partial Payment) */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-black text-slate-900">
              <span>4. Mode of Payment (Split Allowed across modes)</span>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center space-x-1.5 text-xs font-bold text-slate-700 cursor-pointer select-none bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                  <input
                    type="checkbox"
                    checked={allowPartialPayment}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAllowPartialPayment(next);
                      if (!next && payableAmount > 0) {
                        setExactPaymentMode('Cash');
                      }
                    }}
                    className="h-3.5 w-3.5 text-rose-600 rounded border-slate-300"
                  />
                  <span>Partial / Balance Due</span>
                </label>
                <span className={`text-xs font-bold ${Math.abs(balanceRemaining) < 0.01 ? 'text-emerald-700' : allowPartialPayment ? 'text-rose-700' : 'text-amber-800'}`}>
                  {Math.abs(balanceRemaining) < 0.01
                    ? '✓ Balanced'
                    : allowPartialPayment
                      ? `Balance Due: ₹${Math.max(0, balanceRemaining).toFixed(2)}`
                      : `Balance Remaining: ₹${balanceRemaining.toFixed(2)}`}
                </span>
                {!allowPartialPayment && Math.abs(balanceRemaining) >= 0.01 && (
                  <button
                    type="button"
                    onClick={handleAutoBalance}
                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs"
                  >
                    Auto-Balance
                  </button>
                )}
              </div>
            </div>

            {/* Quick 1-click full payment buttons */}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs text-slate-500 font-bold uppercase mr-1">Pay All With:</span>
              {paymentModes.map((pm) => (
                <button
                  key={pm.name}
                  type="button"
                  onClick={() => setExactPaymentMode(pm.name)}
                  className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-bold text-xs"
                >
                  {pm.name}
                </button>
              ))}
            </div>

            {/* Mode and Amount Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              {paymentModes.map((pm) => (
                <div key={pm.name} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-sm">{pm.name}</span>
                    <span className="text-[10px] text-slate-500 uppercase font-semibold">{pm.type}</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={payments[pm.name] || ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const val = raw === '' ? 0 : Number(raw);
                      isPaymentAutoSyncedRef.current = false;
                      setPayments({
                        ...payments,
                        [pm.name]: isNaN(val) ? 0 : Math.max(0, val),
                      });
                      if (pm.name === 'Cash') {
                        setCashTendered(isNaN(val) ? 0 : Math.max(0, val));
                      }
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-black text-sm text-slate-900"
                  />
                </div>
              ))}
            </div>

            {/* Cash Tendered & Change (only cash gives change: Section 10) */}
            {(effectiveCashApplied > 0 || cashRaw > 0) && (
              <div className="p-4 bg-amber-50/90 rounded-xl border border-amber-200 space-y-2 text-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-amber-950 text-sm">Cash Tendered by Patient:</span>
                      <span className="text-xs bg-amber-100/90 text-amber-900 px-2 py-0.5 rounded font-bold border border-amber-200">
                        Currency Note given
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 font-medium">
                      Actual cash/note received (e.g. ₹2,000 note for ₹1,800 bill)
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      <input
                        type="number"
                        min="0"
                        value={cashTendered > 0 ? cashTendered : (cashRaw > 0 ? cashRaw : '')}
                        placeholder={`e.g. ₹${effectiveCashApplied}`}
                        onChange={(e) => setCashTendered(Number(e.target.value))}
                        className="w-32 px-3 py-1.5 bg-white border border-amber-300 rounded-lg font-black text-sm text-slate-900 shadow-xs focus:ring-1 focus:ring-amber-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setCashTendered(effectiveCashApplied)}
                        className="px-2.5 py-1.5 bg-white hover:bg-amber-100 border border-amber-200 rounded text-xs font-bold text-amber-900 shadow-xs"
                      >
                        Exact (₹{effectiveCashApplied})
                      </button>
                      {[500, 1000, 2000].map((note) => (
                        note >= effectiveCashApplied && (
                          <button
                            key={note}
                            type="button"
                            onClick={() => setCashTendered(note)}
                            className="px-2.5 py-1.5 bg-white hover:bg-amber-100 border border-amber-200 rounded text-xs font-bold text-amber-900 shadow-xs"
                          >
                            ₹{note} Note
                          </button>
                        )
                      ))}
                    </div>
                  </div>

                  <div className="text-right sm:border-l sm:border-amber-200/80 sm:pl-4">
                    <span className="text-xs text-amber-900 font-bold block">Cash Change to Return:</span>
                    <span className={`text-2xl font-black ${changeAmount > 0 ? 'text-emerald-700' : 'text-slate-800'}`}>
                      ₹{changeAmount.toFixed(2)}
                    </span>
                    {changeAmount > 0 && (
                      <span className="text-xs text-emerald-800 font-bold block mt-0.5">
                        (₹{effectiveCashTendered} received − ₹{effectiveCashApplied} bill)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Remarks */}
            <div>
              <input
                type="text"
                placeholder="Billing remarks / special notes..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none font-medium"
              />
            </div>
          </div>
        </div>

        {/* Right Column: Live Totals & Action Buttons (Figure 3) */}
        <div className="lg:col-span-4 sticky top-20 self-start bg-white rounded-2xl border border-slate-200/80 shadow-md p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3.5">
            <h3 className="font-black text-slate-900 text-base border-b border-slate-100 pb-2.5">
              Billing Summary & Totals
            </h3>

            <div className="space-y-2.5 text-sm text-slate-600">
              <div className="flex justify-between font-medium">
                <span>Subtotal</span>
                <span className="font-bold text-slate-900">₹{subtotal.toFixed(2)}</span>
              </div>

              {billDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Bill Discount ({discountType === 'percent' ? `${discountValue}%` : 'Flat'})</span>
                  <span className="font-bold">-₹{billDiscountAmount.toFixed(2)}</span>
                </div>
              )}

              {isGstOn && (
                <>
                  <div className="flex justify-between text-slate-600 font-medium">
                    <span>Net Taxable Amount</span>
                    <span>₹{gstBreakdown.taxableAmount.toFixed(2)}</span>
                  </div>
                  {gstBreakdown.gstMode === 'IGST' ? (
                    <div className="flex justify-between text-slate-600 font-medium">
                      <span>IGST ({gstBreakdown.igstRate}%)</span>
                      <span>₹{gstBreakdown.igstAmount.toFixed(2)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-600 font-medium">
                        <span>CGST ({gstBreakdown.cgstRate}%)</span>
                        <span>₹{gstBreakdown.cgstAmount.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 font-medium">
                        <span>SGST ({gstBreakdown.sgstRate}%)</span>
                        <span>₹{gstBreakdown.sgstAmount.toFixed(2)}</span>
                      </div>
                    </>
                  )}
                </>
              )}

              <div className="flex justify-between items-center text-sm font-bold text-slate-800 pt-2 border-t border-slate-200">
                <span>Grand Total</span>
                <span className="font-black text-slate-900">₹{grandTotal.toFixed(2)}</span>
              </div>

              {tipAmount > 0 && (
                <div className="flex justify-between text-indigo-700 text-sm font-medium">
                  <span>Staff Tip {tipStaffName ? `(${tipStaffName})` : ''}</span>
                  <span className="font-bold">+₹{tipAmount}</span>
                </div>
              )}

              <div className="flex justify-between items-center text-base font-black text-slate-900 pt-2.5 border-t border-slate-300">
                <span>Payable Amount</span>
                <span className="text-emerald-700 text-2xl font-black">₹{payableAmount.toFixed(2)}</span>
              </div>

              {allowPartialPayment && balanceRemaining > 0.01 && (
                <div className="flex justify-between items-center text-sm font-bold text-rose-700 pt-1">
                  <span>Balance Due After Payment</span>
                  <span>₹{balanceRemaining.toFixed(2)}</span>
                </div>
              )}

              {(effectiveCashApplied > 0 || cashRaw > 0) && (
                <div className="flex justify-between text-sm text-slate-600 pt-1 font-medium">
                  <span>Cash Change to Return</span>
                  <span className={`font-bold ${changeAmount > 0 ? 'text-emerald-700 font-black text-base' : 'text-slate-800'}`}>
                    ₹{changeAmount.toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons (Reset & Save + Print) */}
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <ButtonLoader
              type="button"
              onClick={handleSaveBill}
              isLoading={isProcessing}
              loadingText="Processing & Printing..."
              disabled={items.length === 0}
              className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-sm sm:text-base rounded-xl shadow-lg shadow-emerald-600/20 active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center space-x-2 cursor-pointer"
            >
              <Printer className="w-5 h-5 mr-1.5" />
              <span>Save + Print (₹{payableAmount.toFixed(2)})</span>
            </ButtonLoader>

            <button
              type="button"
              onClick={() => handleReset()}
              className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl flex items-center justify-center space-x-1.5 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset Screen</span>
            </button>
          </div>
        </div>
      </div>

      {/* Collect Outstanding Balance Modal (Change 2) */}
      {showCollectBalanceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (isCollectingBalance) return;
              const numAmt = round2(Number(collectAmount) || 0);
              if (numAmt <= 0) {
                setCollectError('Enter a payment amount greater than ₹0.');
                return;
              }
              if (numAmt > clientBalanceInfo.totalBalance + 0.01) {
                setCollectError(
                  `Amount cannot exceed outstanding balance (₹${clientBalanceInfo.totalBalance.toLocaleString('en-IN')}).`
                );
                return;
              }
              setCollectError('');
              setIsCollectingBalance(true);
              try {
                const dt = collectDateTime ? new Date(collectDateTime) : new Date();
                const datePart = collectDateTime
                  ? collectDateTime.split('T')[0]
                  : new Date().toISOString().split('T')[0];
                const res = await fetch('/api/balances', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    storeId: selectedStore,
                    customerId: selectedCustomer?.customerId,
                    customerName:
                      selectedCustomer?.name || clientBalanceInfo.invoices[0]?.customerName || 'Client',
                    customerMobile:
                      selectedCustomer?.mobile ||
                      searchMobile ||
                      clientBalanceInfo.invoices[0]?.customerMobile ||
                      '',
                    amount: numAmt,
                    paymentMode: collectMode,
                    date: datePart,
                    paidAt: isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString(),
                    collectedBy: user?.name || 'Staff',
                    collectedByRole: user?.role || 'staff',
                    notes: collectNotes,
                  }),
                });
                const json = await res.json();
                if (json.success) {
                  alert(json.message || 'Balance collected successfully.');
                  setShowCollectBalanceModal(false);
                  loadClientBalance(selectedCustomer, searchMobile);
                  if (selectedCustomer) loadCustomerActivity(selectedCustomer);
                  refreshInvoices();
                } else {
                  setCollectError(json.message || 'Failed to collect balance.');
                }
              } catch {
                setCollectError('Network error collecting balance.');
              } finally {
                setIsCollectingBalance(false);
              }
            }}
            className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-slate-900 text-base">Collect Client Balance</h3>
                <p className="text-xs text-slate-500">
                  {selectedCustomer?.name || clientBalanceInfo.invoices[0]?.customerName || 'Client'} • Outstanding:{' '}
                  <strong className="text-rose-700">
                    ₹{clientBalanceInfo.totalBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCollectBalanceModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount to Collect (₹) *</label>
                <input
                  type="number"
                  step="any"
                  min={0.01}
                  max={clientBalanceInfo.totalBalance}
                  value={collectAmount}
                  onChange={(e) => {
                    setCollectAmount(e.target.value);
                    setCollectError('');
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl font-black text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={collectMode}
                    onChange={(e) => setCollectMode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl font-semibold bg-white"
                  >
                    {paymentModes.map((pm) => (
                      <option key={pm.name} value={pm.name}>
                        {pm.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    value={collectDateTime}
                    onChange={(e) => setCollectDateTime(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-200 rounded-xl font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="Balance collection note..."
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-[11px] text-slate-600">
                <div className="font-bold text-slate-700 mb-1">Settles oldest bills first (FIFO):</div>
                {clientBalanceInfo.invoices.map((inv) => (
                  <div key={inv.invoiceNo} className="flex justify-between">
                    <span>
                      {inv.invoiceNo} ({inv.date})
                    </span>
                    <span className="font-bold">₹{inv.outstanding.toLocaleString('en-IN')}</span>
                  </div>
                ))}
                <div className="mt-1 pt-1 border-t border-slate-200 text-slate-500">
                  Recorded by: <strong>{user?.name || 'Staff'}</strong>
                </div>
              </div>

              {collectError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-bold">
                  {collectError}
                </div>
              )}
            </div>

            <div className="flex justify-end space-x-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCollectBalanceModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl"
              >
                Cancel
              </button>
              <ButtonLoader
                type="submit"
                isLoading={isCollectingBalance}
                loadingText="Recording..."
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Record Balance Payment
              </ButtonLoader>
            </div>
          </form>
        </div>
      )}

      {/* Catalog Modal (Add Service / Product / Package) */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-100 p-5 relative max-h-[85vh] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="font-bold text-slate-900 text-sm">
                  Select {showCatalogModal === 'service' ? 'Treatment Service' : showCatalogModal === 'product' ? 'Retail Product' : 'Treatment Package'} to Add
                </h3>
                <button
                  onClick={() => {
                    setShowCatalogModal(null);
                    setCatalogSearchQuery('');
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Search Bar */}
              <div className="mt-3 relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  placeholder={`Search ${showCatalogModal === 'service' ? 'treatments' : showCatalogModal === 'product' ? 'products by name or SKU' : 'packages'}...`}
                  value={catalogSearchQuery}
                  onChange={(e) => setCatalogSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
                />
                {catalogSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {showCatalogModal === 'product' && (
                <label className="mt-2 inline-flex items-center space-x-2 text-xs text-slate-600 font-semibold cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeInternalProducts}
                    onChange={(e) => setIncludeInternalProducts(e.target.checked)}
                    className="h-3.5 w-3.5 rounded text-sky-600 border-slate-300"
                  />
                  <span>Include internal-use clinic consumables</span>
                </label>
              )}

              <div className="space-y-2.5 mt-3 max-h-80 overflow-y-auto pr-1">
                {showCatalogModal === 'service' &&
                  services
                    .filter(
                      (s) =>
                        !catalogSearchQuery ||
                        s.name.toLowerCase().includes(catalogSearchQuery.toLowerCase()) ||
                        s.category.toLowerCase().includes(catalogSearchQuery.toLowerCase())
                    )
                    .map((s) => (
                      <div
                        key={s._id}
                        onClick={() => {
                          addItemToBill(s, 'service');
                          setCatalogSearchQuery('');
                        }}
                        className="p-3 bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 rounded-xl cursor-pointer transition-all flex items-center justify-between text-xs"
                      >
                        <div>
                          <h4 className="font-bold text-slate-900">{s.name}</h4>
                          <span className="text-[10px] text-slate-400">{s.category} • {s.duration} mins</span>
                        </div>
                        <span className="font-black text-slate-900 text-sm">₹{s.price}</span>
                      </div>
                    ))}

                {showCatalogModal === 'product' &&
                  products
                    .filter(
                      (p) =>
                        (includeInternalProducts || !p.internalUse) &&
                        (!catalogSearchQuery ||
                          p.name.toLowerCase().includes(catalogSearchQuery.toLowerCase()) ||
                          (p.sku || '').toLowerCase().includes(catalogSearchQuery.toLowerCase()) ||
                          p.category.toLowerCase().includes(catalogSearchQuery.toLowerCase()))
                    )
                    .map((p) => (
                      <div
                        key={p._id}
                        onClick={() => {
                          addItemToBill(p, 'product');
                          setCatalogSearchQuery('');
                        }}
                        className="p-3 bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 rounded-xl cursor-pointer transition-all flex items-center justify-between text-xs"
                      >
                        <div>
                          <h4 className="font-bold text-slate-900">{p.name}</h4>
                          <span className="text-[10px] text-slate-400">
                            {p.category}
                            {p.volume ? ` • ${p.volume} ${p.unit || 'pcs'}` : ''}
                            {p.sku ? ` • ${p.sku}` : ''}
                            {p.stockQuantity !== undefined ? ` • Stock: ${Number(p.stockQuantity.toFixed(2))}` : ''}
                          </span>
                        </div>
                        <span className="font-black text-slate-900 text-sm">₹{p.price}</span>
                      </div>
                    ))}

                {showCatalogModal === 'package' &&
                  packages
                    .filter(
                      (pkg) =>
                        !catalogSearchQuery ||
                        pkg.name.toLowerCase().includes(catalogSearchQuery.toLowerCase()) ||
                        (pkg.services || []).some((s) => s.serviceName.toLowerCase().includes(catalogSearchQuery.toLowerCase()))
                    )
                    .map((pkg) => (
                      <div
                        key={pkg._id}
                        onClick={() => {
                          addPackageToBill(pkg);
                          setCatalogSearchQuery('');
                        }}
                        className="p-3 bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-xl cursor-pointer transition-all flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="flex items-center space-x-1.5">
                            <h4 className="font-bold text-slate-900">{pkg.name}</h4>
                            <span className="text-[9px] bg-purple-100 text-purple-700 px-1.5 py-0.2 rounded font-semibold">{pkg.type}</span>
                          </div>
                          <span className="text-[10px] text-slate-400">
                            {pkg.totalSittings} sittings • Valid {pkg.validityDays} days
                          </span>
                        </div>
                        <span className="font-black text-purple-700 text-sm">₹{pkg.price}</span>
                      </div>
                    ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 text-right">
              <button
                type="button"
                onClick={() => {
                  setShowCatalogModal(null);
                  setCatalogSearchQuery('');
                }}
                className="px-4 py-1.5 bg-slate-100 text-slate-700 font-semibold rounded-xl text-xs hover:bg-slate-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Package Sittings Redemption Modal (FR-36) */}
      {showRedeemPackageModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-100 p-5 relative max-h-[85vh] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Redeem Client Package Sitting
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Client: <strong>{selectedCustomer?.name}</strong> ({selectedCustomer?.mobile})
                  </p>
                </div>
                <button onClick={() => setShowRedeemPackageModal(false)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 mt-3 max-h-96 overflow-y-auto pr-1">
                {customerPackages.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No active packages found for this client.
                  </div>
                ) : (
                  customerPackages.map((cp) => (
                    <div key={cp._id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-bold text-slate-900 text-xs">{cp.packageName}</h4>
                          <span className="text-[10px] text-slate-500">
                            Purchased at: {cp.storeSold} • Expires: {cp.validityExpiryDate}
                          </span>
                        </div>
                        <span className="bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full text-[10px] font-bold">
                          {cp.remainingSittings} of {cp.totalSittings} sittings left
                        </span>
                      </div>

                      <div className="pt-2 border-t border-slate-200/60">
                        <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block mb-1.5">
                          Click Treatment to Redeem (Added at ₹0):
                        </span>
                        <div className="space-y-1">
                          {cp.servicesRemaining.map((svc, sIdx) => (
                            <button
                              key={sIdx}
                              type="button"
                              disabled={svc.remainingCount <= 0 || cp.status !== 'Active'}
                              onClick={() => redeemSittingToBill(cp, svc.serviceName)}
                              className="w-full text-left p-2 bg-white hover:bg-emerald-50 hover:border-emerald-300 border border-slate-200 rounded-lg text-xs flex justify-between items-center transition disabled:opacity-40 disabled:hover:bg-white"
                            >
                              <span className="font-medium text-slate-800">{svc.serviceName}</span>
                              <span className="text-[11px] font-bold text-emerald-600">
                                {svc.remainingCount} remaining → Use Sitting
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 text-right">
              <button
                type="button"
                onClick={() => setShowRedeemPackageModal(false)}
                className="px-4 py-1.5 bg-slate-100 text-slate-700 font-semibold rounded-xl text-xs hover:bg-slate-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal (Change 4: New A4 format + switchable Legacy 80mm thermal) */}
      {showReceiptModal && lastInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:p-0 print:bg-white">
          <div
            className={`bg-white w-full ${
              receiptPrintFormat === 'a4' ? 'max-w-4xl' : 'max-w-sm'
            } rounded-2xl shadow-2xl p-6 relative my-auto max-h-[92vh] overflow-y-auto print:max-h-none print:overflow-visible print:shadow-none print:rounded-none print:p-0`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100 print:hidden">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setReceiptPrintFormat('a4')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    receiptPrintFormat === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  A4 Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptPrintFormat('80mm')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    receiptPrintFormat === '80mm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  80mm Thermal (Legacy)
                </button>
              </div>
              <button
                onClick={() => setShowReceiptModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ReceiptPrintView
              invoice={lastInvoice}
              store={stores.find((s) => s.code.toUpperCase() === (lastInvoice.storeId || '').toUpperCase()) || currentStoreObj}
              settings={settings}
              format={receiptPrintFormat}
            />

            <div className="mt-6 flex items-center justify-between space-x-3 print:hidden">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-xl flex items-center justify-center space-x-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Bill ({receiptPrintFormat === 'a4' ? 'A4' : '80mm'})</span>
              </button>
              <button
                onClick={() => setShowReceiptModal(false)}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            {/* If package sitting or sale was involved, prompt to set next sitting on calendar */}
            {lastInvoice && (lastInvoice.items || []).some((i) => i.type === 'package' || i.type === 'package_use' || i.isFromPackage) && (
              <div className="mt-3 p-3 bg-purple-50 border border-purple-200 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-purple-900 block">Package Sitting Processed (1 of {customerPackages[0]?.totalSittings || 4})</span>
                  <span className="text-[11px] text-purple-700">Remaining sessions can now be scheduled directly on the calendar.</span>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  {customerPackages.length > 0 && customerPackages[0].remainingSittings > 0 && (
                    <button
                      type="button"
                      onClick={() => setSchedulingPackage(customerPackages[0])}
                      className="px-3 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold rounded-lg text-xs flex items-center space-x-1 shadow-xs"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Schedule Remaining ({customerPackages[0].remainingSittings}) on Calendar</span>
                    </button>
                  )}
                  <Link
                    href={`/admin/appointments?customerId=${encodeURIComponent(lastInvoice.customerId || '')}&customerName=${encodeURIComponent(lastInvoice.customerName)}&customerPhone=${encodeURIComponent(lastInvoice.customerMobile || '')}`}
                    className="px-2.5 py-1.5 bg-white border border-purple-300 text-purple-800 hover:bg-purple-100 font-semibold rounded-lg text-xs"
                  >
                    Open Calendar →
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bill List Drawer (FR-53) */}
      {showBillList && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[460px] bg-white shadow-2xl border-l border-slate-200 p-5 flex flex-col justify-between">
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Recent POS Sales - [{selectedStore}]</h3>
                <p className="text-[11px] text-slate-400">Differentiated by Services, Products & Packages</p>
              </div>
              <button onClick={() => setShowBillList(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Box for Recent POS Sales */}
            <div className="relative mb-3">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search invoice, name, mobile, or item..."
                value={recentBillSearch}
                onChange={(e) => setRecentBillSearch(e.target.value)}
                className="w-full pl-8 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              {recentBillSearch && (
                <button
                  type="button"
                  onClick={() => setRecentBillSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Product / Service Filter Tabs (MioSalon POS Style) */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl mb-3 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRecentBillFilter('ALL')}
                className={`py-1.5 rounded-lg text-center transition-all ${recentBillFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                All ({recentBills.length})
              </button>
              <button
                type="button"
                onClick={() => setRecentBillFilter('services')}
                className={`py-1.5 rounded-lg text-center transition-all ${recentBillFilter === 'services' ? 'bg-white text-emerald-700 shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                Services
              </button>
              <button
                type="button"
                onClick={() => setRecentBillFilter('products')}
                className={`py-1.5 rounded-lg text-center transition-all ${recentBillFilter === 'products' ? 'bg-white text-sky-700 shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                Products
              </button>
              <button
                type="button"
                onClick={() => setRecentBillFilter('packages')}
                className={`py-1.5 rounded-lg text-center transition-all ${recentBillFilter === 'packages' ? 'bg-white text-purple-700 shadow-xs font-bold' : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                Packages
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto flex-1 pr-1">
              {(() => {
                const q = recentBillSearch.trim().toLowerCase();
                const filteredBills = recentBills
                  .filter((bill) => {
                    if (recentBillFilter === 'ALL') return true;
                    const hasServices = (bill.items || []).some(
                      (i) => i.type === 'service' || i.type === 'package_use' || !i.type
                    );
                    const hasProducts = (bill.items || []).some((i) => i.type === 'product');
                    const hasPackages = (bill.items || []).some((i) => i.type === 'package');
                    if (recentBillFilter === 'services') return hasServices;
                    if (recentBillFilter === 'products') return hasProducts;
                    if (recentBillFilter === 'packages') return hasPackages;
                    return true;
                  })
                  .filter((bill) => {
                    if (!q) return true;
                    const matchMeta =
                      (bill.invoiceNo || '').toLowerCase().includes(q) ||
                      (bill.customerName || '').toLowerCase().includes(q) ||
                      (bill.customerMobile || bill.customerPhone || '').toLowerCase().includes(q) ||
                      (bill.paymentMethod || '').toLowerCase().includes(q);
                    if (matchMeta) return true;
                    return (bill.items || []).some((it) => (it.name || '').toLowerCase().includes(q));
                  });

                if (filteredBills.length === 0) {
                  return (
                    <div className="p-8 text-center text-xs text-slate-400">
                      {recentBills.length === 0
                        ? 'No recent sales found for this store.'
                        : 'No bills match your search.'}
                    </div>
                  );
                }

                return filteredBills.map((bill) => {
                  const serviceItems = (bill.items || []).filter(
                    (i) => i.type === 'service' || i.type === 'package_use' || !i.type
                  );
                  const productItems = (bill.items || []).filter((i) => i.type === 'product');
                  const packageItems = (bill.items || []).filter((i) => i.type === 'package');
                  const billOutstanding = getInvoiceBalance(bill);

                  return (
                    <div key={bill._id || bill.invoiceNo} className="p-3.5 bg-slate-50 hover:bg-slate-100/80 rounded-xl border border-slate-200 text-xs space-y-2 transition-all">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-emerald-700 text-xs">{bill.invoiceNo}</span>
                        <span className="font-black text-slate-900 text-sm">₹{bill.payableAmount || bill.grandTotal}</span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 text-xs">{bill.customerName}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{bill.date}</span>
                      </div>

                      {/* Product vs Service Badges + Outstanding Badge when available */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {serviceItems.length > 0 && (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100/70 text-emerald-800 border border-emerald-200">
                            <Sparkles className="w-3 h-3 text-emerald-600" />
                            <span>Service ({serviceItems.length})</span>
                          </span>
                        )}
                        {productItems.length > 0 && (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-100/70 text-sky-800 border border-sky-200">
                            <Package className="w-3 h-3 text-sky-600" />
                            <span>Product ({productItems.length})</span>
                          </span>
                        )}
                        {packageItems.length > 0 && (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-100/70 text-purple-800 border border-purple-200">
                            <Package className="w-3 h-3 text-purple-600" />
                            <span>Package ({packageItems.length})</span>
                          </span>
                        )}
                        {billOutstanding > 0 && (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                            <AlertCircle className="w-3 h-3 text-rose-600" />
                            <span>
                              Outstanding: ₹{billOutstanding.toLocaleString('en-IN', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Detailed item names preview */}
                      <div className="bg-white p-2 rounded-lg border border-slate-200/60 space-y-1">
                        {(bill.items || []).map((it, idx) => (
                          <div key={idx} className="flex items-center justify-between text-[11px] text-slate-600">
                            <div className="flex items-center space-x-1.5 truncate pr-2">
                              <span
                                className={`text-[9px] uppercase font-bold px-1 py-0.2 rounded ${it.type === 'product'
                                  ? 'bg-sky-50 text-sky-700'
                                  : it.type === 'package'
                                    ? 'bg-purple-50 text-purple-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                  }`}
                              >
                                {it.type === 'product' ? 'Product' : it.type === 'package' ? 'Package' : 'Service'}
                              </span>
                              <span className="truncate">{it.name}</span>
                              <span className="text-slate-400">×{it.quantity}</span>
                            </div>
                            <span className="font-bold text-slate-800 shrink-0">₹{it.total}</span>
                          </div>
                        ))}
                      </div>

                      <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Paid via: <strong className="text-slate-700">{bill.paymentMethod || 'Split'}</strong>
                          {billOutstanding > 0 && bill.paidAmount !== undefined && (
                            <span className="ml-1.5 text-slate-500">
                              (Paid: ₹{Number(bill.paidAmount || 0).toLocaleString('en-IN')})
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setLastInvoice(bill);
                            setShowBillList(false);
                            setShowReceiptModal(true);
                          }}
                          className="px-2.5 py-1 bg-white border border-slate-300 text-slate-800 hover:bg-slate-200 font-bold rounded-lg text-[10px] transition"
                        >
                          Reprint Bill
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
      {/* Customer Bill Activity Modal (All customer bills + click View for full details) */}
      {showBillActivityModal && selectedCustomer && (
        <div
          onClick={() => setShowBillActivityModal(false)}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-white">
              <div>
                <h3 className="font-black text-slate-900 text-base">
                  Bill Activity — {selectedCustomer.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedCustomer.customerId || '-'} • {selectedCustomer.mobile || (selectedCustomer as any).phone || '-'} • Total Visits: <strong>{customerActivity?.totalVisits ?? 0}</strong> • Total Revenue: <strong>₹{(customerActivity?.totalRevenue ?? 0).toLocaleString('en-IN')}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBillActivityModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-hidden">
              {/* Left: All Customer Bills Table */}
              <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-slate-200 overflow-auto max-h-[68vh]">
                {isLoadingActivity ? (
                  <div className="p-10 text-center text-xs text-slate-500">Loading customer bill history...</div>
                ) : !customerActivity || customerActivity.invoices.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    No billing history recorded for this customer yet.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="px-3.5 py-2.5">Bill No:</th>
                        <th className="px-3.5 py-2.5">Branch</th>
                        <th className="px-3.5 py-2.5">Date</th>
                        <th className="px-3.5 py-2.5 text-right">Grand Total</th>
                        <th className="px-3.5 py-2.5 text-center">Status</th>
                        <th className="px-3.5 py-2.5 text-center">Bill Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {customerActivity.invoices.map((bill) => {
                        const isSelected =
                          selectedActivityBill?.invoiceNo === bill.invoiceNo ||
                          (selectedActivityBill?._id && selectedActivityBill._id === bill._id);
                        const branchObj = stores.find((s) => s.code === bill.storeId);
                        const formattedDate = new Date(bill.createdAt || bill.date).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        });
                        return (
                          <tr
                            key={bill._id || bill.invoiceNo}
                            onClick={() => setSelectedActivityBill(bill)}
                            className={`cursor-pointer transition-colors ${isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                              }`}
                          >
                            <td className="px-3.5 py-2.5 font-mono font-bold text-slate-900">
                              {bill.invoiceNo}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 truncate max-w-[140px]">
                              {branchObj ? branchObj.name.replace('Nila Clinic - ', '') : bill.storeId}
                            </td>
                            <td className="px-3.5 py-2.5 whitespace-nowrap">{formattedDate}</td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-slate-900">
                              ₹{Number(bill.payableAmount ?? bill.grandTotal ?? 0).toLocaleString('en-IN', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </td>
                            <td className="px-3.5 py-2.5 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${bill.status === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                  }`}
                              >
                                {bill.status}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedActivityBill(bill);
                                }}
                                className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer transition ${isSelected
                                    ? 'bg-blue-600 text-white shadow-2xs'
                                    : 'text-blue-600 hover:bg-blue-50'
                                  }`}
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Right: Selected Bill Details Panel */}
              <div className="lg:col-span-5 p-5 bg-slate-50/50 overflow-y-auto max-h-[68vh] space-y-4">
                <div className="font-black text-slate-900 text-sm border-b border-slate-200 pb-2">
                  Bill Details
                </div>

                {!selectedActivityBill ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    Click <strong>View</strong> on any bill to inspect services, products, and payment breakdown.
                  </div>
                ) : (
                  <div className="space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-slate-500">Bill No: </span>
                        <strong className="font-mono text-slate-900">{selectedActivityBill.invoiceNo}</strong>
                      </div>
                      <span className="text-slate-600">
                        {new Date(selectedActivityBill.createdAt || selectedActivityBill.date).toLocaleString('en-IN', {
                          weekday: 'short',
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <div>
                      <div className="font-bold text-slate-800 mb-2">Service / Item Details</div>
                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2">Service / Product</th>
                              <th className="px-3 py-2">Staff</th>
                              <th className="px-3 py-2 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(selectedActivityBill.items || []).length === 0 ? (
                              <tr>
                                <td colSpan={3} className="px-3 py-6 text-center text-slate-400">
                                  No items recorded for this bill
                                </td>
                              </tr>
                            ) : (
                              (selectedActivityBill.items || []).map((it, idx) => (
                                <tr key={idx}>
                                  <td className="px-3 py-2 font-semibold text-slate-800">
                                    <div>{it.name}</div>
                                    <span className="text-[10px] text-slate-400 uppercase">
                                      {it.type || 'service'} × {it.quantity}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">{it.staffName || '-'}</td>
                                  <td className="px-3 py-2 text-right font-bold text-slate-900">
                                    ₹{Number(it.total || 0).toLocaleString('en-IN')}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5">
                      <div className="flex justify-between text-slate-600">
                        <span>Payment Mode</span>
                        <strong className="text-slate-800">{selectedActivityBill.paymentMethod || 'Cash'}</strong>
                      </div>
                      {Number(selectedActivityBill.discount || 0) > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Discount</span>
                          <strong>-₹{Number(selectedActivityBill.discount).toLocaleString('en-IN')}</strong>
                        </div>
                      )}
                      {Number(selectedActivityBill.tax || 0) > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>Tax</span>
                          <span>₹{Number(selectedActivityBill.tax).toLocaleString('en-IN')}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-black text-slate-900 pt-1.5 border-t border-slate-100">
                        <span>Grand Total</span>
                        <span>
                          ₹{Number(selectedActivityBill.payableAmount ?? selectedActivityBill.grandTotal ?? 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      {selectedActivityBill.remarks && (
                        <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                          <strong>Notes:</strong> {selectedActivityBill.remarks}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      {selectedActivityBill.status === 'Unpaid' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveInvoiceNo(selectedActivityBill.invoiceNo);
                            if (selectedActivityBill.items?.length) setItems(selectedActivityBill.items);
                            if (selectedActivityBill.visitId) setSelectedVisitId(selectedActivityBill.visitId);
                            if (selectedActivityBill.remarks) setRemarks(selectedActivityBill.remarks);
                            const amt = selectedActivityBill.payableAmount || selectedActivityBill.grandTotal || 0;
                            if (amt > 0) {
                              setPayments({ Cash: amt });
                              setCashTendered(amt);
                            }
                            setShowBillActivityModal(false);
                          }}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-2xs cursor-pointer"
                        >
                          Load &amp; Collect Payment
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLastInvoice(selectedActivityBill);
                            setShowBillActivityModal(false);
                            setShowReceiptModal(true);
                          }}
                          className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs shadow-2xs cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Reprint Bill</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Session Calendar Scheduler Modal */}
      {schedulingPackage && (selectedCustomer || lastInvoice) && (
        <PackageSchedulerModal
          isOpen={Boolean(schedulingPackage)}
          onClose={() => setSchedulingPackage(null)}
          customer={{
            customerId: (selectedCustomer?.customerId || lastInvoice?.customerId) as any,
            name: selectedCustomer?.name || lastInvoice?.customerName || 'Client',
            mobile: selectedCustomer?.mobile || lastInvoice?.customerMobile || '',
          }}
          customerPackage={schedulingPackage}
          staffMembers={activeStaffList}
          storeId={selectedStore}
          onSuccess={() => {
            alert('Remaining sessions booked on Appointment Calendar!');
          }}
        />
      )}
    </div>
  );
}

export default function QuickSalePOSPage() {
  return (
    <Suspense fallback={<PosGridSkeleton />}>
      <QuickSalePOSContent />
    </Suspense>
  );
}
