import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db';
import Store from '@/lib/models/Store';
import User from '@/lib/models/User';
import Staff from '@/lib/models/Staff';
import Service from '@/lib/models/Service';
import Product from '@/lib/models/Product';
import PaymentMode from '@/lib/models/PaymentMode';
import ClinicSetting from '@/lib/models/ClinicSetting';
import Customer from '@/lib/models/Customer';
import Invoice from '@/lib/models/Invoice';
import Visit from '@/lib/models/Visit';
import Appointment from '@/lib/models/Appointment';
import PackageMaster from '@/lib/models/PackageMaster';
import CustomerPackage from '@/lib/models/CustomerPackage';
import BalancePayment from '@/lib/models/BalancePayment';
import {
  IStore,
  IStaff,
  IService,
  IProduct,
  IPaymentMode,
  IClinicSettings,
  ICustomer,
  IInvoice,
  IBalancePayment,
  IUser,
  IVisit,
  IAppointment,
  IPackageMaster,
  ICustomerPackage,
} from '@/types';

import { getStoreAliases, canonicalStoreCode } from '@/lib/storeHelpers';
import { calculateLineItem, getInvoiceBalance, round2 } from '@/lib/billingCalculations';
import { deleteFromR2, deleteMultipleFromR2 } from '@/lib/r2';
export { getStoreAliases, canonicalStoreCode };

// Helper for consistent local calendar dates (YYYY-MM-DD) avoiding UTC offset skew
export function getLocalDateString(d: Date = new Date()): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function getCalendarDayBounds(
  ymd?: string,
  tzOffsetMinutes?: number
): { start: Date; end: Date } | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd.trim())) return null;
  const [y, m, d] = ymd.trim().split('-').map(Number);
  if (typeof tzOffsetMinutes === 'number' && !Number.isNaN(tzOffsetMinutes)) {
    const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) + tzOffsetMinutes * 60000;
    const endMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) + tzOffsetMinutes * 60000;
    return { start: new Date(startMs), end: new Date(endMs) };
  }
  return {
    start: new Date(y, m - 1, d, 0, 0, 0, 0),
    end: new Date(y, m - 1, d, 23, 59, 59, 999),
  };
}

export function isSamePatientIdentity(
  visit: { patientId?: string; patientName?: string; patientPhone?: string },
  target: { patientId?: string; patientName?: string; patientPhone?: string }
): boolean {
  const normId = (s?: string) => String(s || '').trim().toUpperCase();
  const normName = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normPhone = (s?: string) => {
    const d = String(s || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
  };

  const vId = normId(visit.patientId);
  const tId = normId(target.patientId);
  const vPhone = normPhone(visit.patientPhone);
  const tPhone = normPhone(target.patientPhone);
  const vName = normName(visit.patientName);
  const tName = normName(target.patientName);

  if (tId && vId && vId === tId) {
    if (vPhone && tPhone && vPhone !== tPhone) {
      return Boolean(vName && tName && vName === tName);
    }
    if (!vPhone && !tPhone && vName && tName) {
      return vName === tName;
    }
    return true;
  }

  if (tPhone && vPhone && vPhone === tPhone) {
    if (vName && tName) return vName === tName;
    return !tId;
  }

  return false;
}

class ClinicService {
  // In-memory initial seed state with 5 rich dummy data records for all entities
  private stores: IStore[] = [
    {
      _id: 'store-thn',
      name: 'Nila Clinic - Theni Main Branch',
      code: 'NILA-TH',
      address: '42, Theni Main Road, Theni, Tamil Nadu - 625531',
      phone: '+91 98450 11223',
      email: 'theni@nilaclinic.com',
      gstin: '33ABCDE1234F1Z5',
      workingHours: { open: '09:00 AM', close: '08:00 PM', weeklyOff: 'Sunday' },
      invoicePrefix: 'NILA-TH-',
      nextInvoiceNumber: 1004,
      isActive: true,
      createdAt: new Date(Date.now() - 86400000 * 30).toISOString(),
    },
  ];

  private users: IUser[] = [
    {
      _id: 'user-admin-1',
      email: 'admin@nilaclinic.com',
      password: 'admin',
      name: 'Mohan Raj (Administrator)',
      role: 'admin',
      phone: '+91 98450 00001',
      assignedStoreIds: ['NILA-TH', 'THN'],
      primaryStoreId: 'NILA-TH',
      isActive: true,
    },
    {
      _id: 'user-doc-1',
      email: 'doctor.theni@nilaclinic.com',
      password: 'doctor',
      name: 'Dr. Anitha Ramachandran',
      role: 'doctor',
      phone: '+91 98450 22334',
      assignedStoreIds: ['NILA-TH', 'THN'],
      primaryStoreId: 'NILA-TH',
      specialization: 'Senior Dermatologist & Aesthetician',
      isActive: true,
    },
    {
      _id: 'user-staff-1',
      email: 'staff.theni@nilaclinic.com',
      password: 'staff',
      name: 'Pooja Sharma',
      role: 'staff',
      phone: '+91 98450 55667',
      assignedStoreIds: ['NILA-TH', 'THN'],
      primaryStoreId: 'NILA-TH',
      isActive: true,
    },
  ];

  private staff: IStaff[] = [
    {
      _id: 'staff-1',
      name: 'Dr. Anitha Ramachandran',
      mobile: '+91 98450 22334',
      email: 'doctor.theni@nilaclinic.com',
      designation: 'Doctor',
      stores: ['NILA-TH'],
      calendarColour: '#0284c7',
      showInAppointmentCalendar: true,
      hasLogin: true,
      loginRole: 'Doctor',
      isActive: true,
    },
    {
      _id: 'staff-4',
      name: 'Pooja Sharma',
      mobile: '+91 98450 55667',
      email: 'staff.theni@nilaclinic.com',
      designation: 'Front desk',
      stores: ['NILA-TH'],
      calendarColour: '#6366f1',
      showInAppointmentCalendar: false,
      hasLogin: true,
      loginRole: 'Staff',
      isActive: true,
    },
    {
      _id: 'staff-6',
      name: 'Sujatha P.',
      mobile: '+91 98450 88990',
      designation: 'Therapist',
      stores: ['NILA-TH'],
      calendarColour: '#f59e0b',
      showInAppointmentCalendar: true,
      hasLogin: false,
      isActive: true,
    },
  ];

  private services: IService[] = [
    {
      _id: 'svc-1',
      name: 'Hydra Facial & Glowing Treatment',
      category: 'Skin Care',
      duration: 45,
      price: 2499,
      gstPercent: 18,
      availableStores: ['ALL'],
      description: 'Deep pore vacuum cleansing, exfoliation, and hydration infusion.',
      isActive: true,
    },
    {
      _id: 'svc-2',
      name: 'Q-Switch Laser Carbon Peel',
      category: 'Skin Care',
      duration: 30,
      price: 3500,
      gstPercent: 18,
      availableStores: ['ALL'],
      description: 'Instant porcelain skin glow and pore tightening with medical Q-Switch laser.',
      isActive: true,
    },
    {
      _id: 'svc-3',
      name: 'Laser Hair Reduction (Full Face)',
      category: 'Laser & Hair',
      duration: 30,
      price: 2999,
      gstPercent: 18,
      availableStores: ['ALL'],
      description: 'US-FDA approved painless triple-wavelength diode laser.',
      isActive: true,
    },
    {
      _id: 'svc-4',
      name: 'Advanced Keratin Scalp Therapy',
      category: 'Hair Care',
      duration: 60,
      price: 3200,
      gstPercent: 18,
      availableStores: ['ALL'],
      description: 'Intense peptide nourishment to eliminate hair thinning and scalp dryness.',
      isActive: true,
    },
    {
      _id: 'svc-5',
      name: 'Doctor Consultation Fee',
      category: 'Consultation',
      duration: 15,
      price: 500,
      gstPercent: 0,
      availableStores: ['ALL'],
      description: 'Direct consultation and skin/hair analysis with consulting dermatologist.',
      isActive: true,
    },
    {
      _id: 'svc-6',
      name: 'Anti-Pigmentation Glycolic Peel',
      category: 'Skin Care',
      duration: 30,
      price: 1800,
      gstPercent: 18,
      availableStores: ['ALL'],
      description: 'Medical chemical peel treatment targeting melasma, tan, and dark spots.',
      isActive: true,
    },
  ];

  private products: IProduct[] = [
    {
      _id: 'prod-1',
      name: 'Nila Sunscreen Broad Spectrum SPF 50+',
      category: 'Sun Protection',
      sku: 'SKU-SUN-50',
      price: 650,
      gstPercent: 18,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'prod-2',
      name: 'Niacinamide 10% Clarifying Serum (30ml)',
      category: 'Serums',
      sku: 'SKU-SRM-NIA',
      price: 890,
      gstPercent: 18,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'prod-3',
      name: 'Hair Growth Peptide Follicle Spray',
      category: 'Hair Care',
      sku: 'SKU-HAIR-PEP',
      price: 1250,
      gstPercent: 18,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'prod-4',
      name: 'Salicylic 2% Exfoliating Cleanser',
      category: 'Cleansers',
      sku: 'SKU-CLN-SAL',
      price: 499,
      gstPercent: 18,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'prod-5',
      name: 'Vitamin C 20% Collagen Booster Drops',
      category: 'Serums',
      sku: 'SKU-DRP-VITC',
      price: 1150,
      gstPercent: 18,
      availableStores: ['ALL'],
      isActive: true,
    },
  ];

  private packages: IPackageMaster[] = [
    {
      _id: 'pkg-1',
      name: 'Skin Brightening Laser Pack (6 Sittings)',
      type: 'Fixed',
      services: [
        {
          serviceId: 'svc-2',
          serviceName: 'Q-Switch Laser Carbon Peel',
          count: 6,
          valuePerSitting: 2500,
        },
      ],
      totalSittings: 6,
      price: 15000,
      valuePerSitting: 2500,
      validityDays: 180,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'pkg-2',
      name: 'Hydra Glow & Hair Revive Combo (4 Sittings)',
      type: 'Fixed',
      services: [
        {
          serviceId: 'svc-1',
          serviceName: 'Hydra Facial & Glowing Treatment',
          count: 2,
          valuePerSitting: 2000,
        },
        {
          serviceId: 'svc-4',
          serviceName: 'Advanced Keratin Scalp Therapy',
          count: 2,
          valuePerSitting: 2500,
        },
      ],
      totalSittings: 4,
      price: 9000,
      valuePerSitting: 2250,
      validityDays: 120,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'pkg-3',
      name: 'Full Face Painless Laser Hair Reduction (8 Sittings)',
      type: 'Fixed',
      services: [
        {
          serviceId: 'svc-3',
          serviceName: 'Laser Hair Reduction (Full Face)',
          count: 8,
          valuePerSitting: 2250,
        },
      ],
      totalSittings: 8,
      price: 18000,
      valuePerSitting: 2250,
      validityDays: 365,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'pkg-4',
      name: 'Hair Regrowth Peptide Protocol (6 Sittings)',
      type: 'Fixed',
      services: [
        {
          serviceId: 'svc-4',
          serviceName: 'Advanced Keratin Scalp Therapy',
          count: 6,
          valuePerSitting: 2416,
        },
      ],
      totalSittings: 6,
      price: 14500,
      valuePerSitting: 2416,
      validityDays: 180,
      availableStores: ['ALL'],
      isActive: true,
    },
    {
      _id: 'pkg-5',
      name: 'Custom Aesthetic Protocol (On-demand)',
      type: 'On-demand',
      services: [
        {
          serviceId: 'svc-1',
          serviceName: 'Hydra Facial & Glowing Treatment',
          count: 3,
          valuePerSitting: 2000,
        },
        {
          serviceId: 'svc-3',
          serviceName: 'Laser Hair Reduction (Full Face)',
          count: 3,
          valuePerSitting: 2500,
        },
      ],
      totalSittings: 6,
      price: 13500,
      valuePerSitting: 2250,
      validityDays: 365,
      availableStores: ['ALL'],
      isActive: true,
    },
  ];

  private customerPackages: ICustomerPackage[] = [
    {
      _id: 'cpkg-1',
      customerId: 'CID-1001',
      packageId: 'pkg-1',
      packageName: 'Skin Brightening Laser Pack (6 Sittings)',
      storeSold: 'NILA-TH',
      purchaseInvoiceNo: 'NILA-TH-1000',
      servicesRemaining: [
        {
          serviceName: 'Q-Switch Laser Carbon Peel',
          totalCount: 6,
          usedCount: 2,
          remainingCount: 4,
        },
      ],
      totalSittings: 6,
      usedSittings: 2,
      remainingSittings: 4,
      validityExpiryDate: new Date(Date.now() + 86400000 * 120).toISOString().split('T')[0],
      status: 'Active',
      adjustmentHistory: [],
    },
    {
      _id: 'cpkg-2',
      customerId: 'CID-1002',
      packageId: 'pkg-2',
      packageName: 'Hydra Glow & Hair Revive Combo (4 Sittings)',
      storeSold: 'NILA-TH',
      purchaseInvoiceNo: 'NILA-TH-0998',
      servicesRemaining: [
        {
          serviceName: 'Hydra Facial & Glowing Treatment',
          totalCount: 2,
          usedCount: 1,
          remainingCount: 1,
        },
        {
          serviceName: 'Advanced Keratin Scalp Therapy',
          totalCount: 2,
          usedCount: 0,
          remainingCount: 2,
        },
      ],
      totalSittings: 4,
      usedSittings: 1,
      remainingSittings: 3,
      validityExpiryDate: new Date(Date.now() + 86400000 * 90).toISOString().split('T')[0],
      status: 'Active',
      adjustmentHistory: [],
    },
    {
      _id: 'cpkg-3',
      customerId: 'CID-1003',
      packageId: 'pkg-3',
      packageName: 'Full Face Painless Laser Hair Reduction (8 Sittings)',
      storeSold: 'NILA-MD',
      purchaseInvoiceNo: 'NILA-MD-0995',
      servicesRemaining: [
        {
          serviceName: 'Laser Hair Reduction (Full Face)',
          totalCount: 8,
          usedCount: 2,
          remainingCount: 6,
        },
      ],
      totalSittings: 8,
      usedSittings: 2,
      remainingSittings: 6,
      validityExpiryDate: new Date(Date.now() + 86400000 * 280).toISOString().split('T')[0],
      status: 'Active',
      adjustmentHistory: [],
    },
    {
      _id: 'cpkg-4',
      customerId: 'CID-1004',
      packageId: 'pkg-4',
      packageName: 'Hair Regrowth Peptide Protocol (6 Sittings)',
      storeSold: 'NILA-CH',
      purchaseInvoiceNo: 'NILA-CH-0990',
      servicesRemaining: [
        {
          serviceName: 'Advanced Keratin Scalp Therapy',
          totalCount: 6,
          usedCount: 1,
          remainingCount: 5,
        },
      ],
      totalSittings: 6,
      usedSittings: 1,
      remainingSittings: 5,
      validityExpiryDate: new Date(Date.now() + 86400000 * 150).toISOString().split('T')[0],
      status: 'Active',
      adjustmentHistory: [],
    },
    {
      _id: 'cpkg-5',
      customerId: 'CID-1005',
      packageId: 'pkg-5',
      packageName: 'Custom Aesthetic Protocol (On-demand)',
      storeSold: 'NILA-CB',
      purchaseInvoiceNo: 'NILA-CB-0985',
      servicesRemaining: [
        {
          serviceName: 'Hydra Facial & Glowing Treatment',
          totalCount: 3,
          usedCount: 1,
          remainingCount: 2,
        },
        {
          serviceName: 'Laser Hair Reduction (Full Face)',
          totalCount: 3,
          usedCount: 1,
          remainingCount: 2,
        },
      ],
      totalSittings: 6,
      usedSittings: 2,
      remainingSittings: 4,
      validityExpiryDate: new Date(Date.now() + 86400000 * 200).toISOString().split('T')[0],
      status: 'Active',
      adjustmentHistory: [],
    },
  ];

  private paymentModes: IPaymentMode[] = [
    { _id: 'pm-1', name: 'Cash', type: 'cash', displayOrder: 1, isActive: true },
    { _id: 'pm-2', name: 'Card', type: 'non-cash', displayOrder: 2, isActive: true },
    { _id: 'pm-3', name: 'UPI', type: 'non-cash', displayOrder: 3, isActive: true },
    { _id: 'pm-4', name: 'NEFT', type: 'non-cash', displayOrder: 4, isActive: true },
    { _id: 'pm-5', name: 'Bajaj Health EMI', type: 'non-cash', displayOrder: 5, isActive: true },
    { _id: 'pm-6', name: 'EMI', type: 'non-cash', displayOrder: 6, isActive: true },
  ];

  private clinicSettings: IClinicSettings = {
    clinicName: 'Nila Clinic - Skin & Hair Care',
    logoUrl: '/logo.png',
    address: '42, Theni Main Road, Theni, Tamil Nadu - 625531',
    phone: '+91 98450 11223',
    email: 'contact@nilaclinic.com',
    gstin: '33ABCDE1234F1Z5',
    billFooter: 'Thank you for choosing Nila Clinic! We care for your skin and hair health.',
    printSize: '80mm',
    gstOnBills: false, // Default off in BRD v3.0
    gstConfig: {
      mode: 'CGST_SGST',
      defaultRate: 5,
      cgstRate: 2.5,
      sgstRate: 2.5,
      igstRate: 5,
    },
    maxStaffDiscountPercent: 100,
    staffCanEditPrice: false,
    backDatedBillingRoles: ['admin'],
    slotInterval: 15,
    packageUseInOtherStores: true,
    sharingOfCaseNotes: true,
    staffCanExport: true,
    endOfDayEmail: {
      enabled: true,
      recipients: ['chandhirasekar76@gmail.com'],
      sendTime: '21:30',
      format: 'combined',
      attachExcel: true,
    },
  };

  private customers: ICustomer[] = [
    {
      _id: 'cust-1001',
      customerId: 'CID-1001',
      name: 'Priya Sharma',
      mobile: '+91 98450 11223',
      gender: 'Female',
      dob: '1996-05-14',
      email: 'priya.s@gmail.com',
      area: 'Bazaar Street, Theni',
      allergyNotes: 'None',
      skinHairNotes: 'Grade 2 comedonal acne, oily T-zone',
      firstStoreId: 'NILA-TH',
      visits: 4,
      totalSpent: 19500,
      createdAt: new Date(Date.now() - 86400000 * 30).toISOString(),
    },
    // {
    //   _id: 'cust-1002',
    //   customerId: 'CID-1002',
    //   name: 'Deepa Lakshmi',
    //   mobile: '+91 98765 88990',
    //   gender: 'Female',
    //   dob: '1990-11-22',
    //   email: 'deepa.l@gmail.com',
    //   area: 'Annanagar, Theni',
    //   allergyNotes: 'Sensitive to fragrance and paraben',
    //   skinHairNotes: 'Scalp dryness, diffuse hair thinning',
    //   firstStoreId: 'NILA-TH',
    //   visits: 2,
    //   totalSpent: 4400,
    //   createdAt: new Date(Date.now() - 86400000 * 20).toISOString(),
    // },
    {
      _id: 'cust-1003',
      customerId: 'CID-1003',
      name: 'Sangeetha Mohan',
      mobile: '+91 94431 55667',
      gender: 'Female',
      dob: '1993-02-18',
      email: 'sangeetha.m@yahoo.com',
      area: 'West Veli St, Madurai',
      allergyNotes: 'Penicillin allergy noted',
      skinHairNotes: 'Cheek hyperpigmentation, epidermal melasma',
      firstStoreId: 'NILA-MD',
      visits: 3,
      totalSpent: 11499,
      createdAt: new Date(Date.now() - 86400000 * 15).toISOString(),
    },
    {
      _id: 'cust-1004',
      customerId: 'CID-1004',
      name: 'Karthik Subramanian',
      mobile: '+91 98401 22334',
      gender: 'Male',
      dob: '1988-08-09',
      email: 'karthik.sub@outlook.com',
      area: 'Nungambakkam, Chennai',
      allergyNotes: 'None',
      skinHairNotes: 'Folliculitis barbae, beard line shaping',
      firstStoreId: 'NILA-CH',
      visits: 2,
      totalSpent: 5998,
      createdAt: new Date(Date.now() - 86400000 * 12).toISOString(),
    },
    {
      _id: 'cust-1005',
      customerId: 'CID-1005',
      name: 'Meena Kumari',
      mobile: '+91 97890 44556',
      gender: 'Female',
      dob: '1985-03-27',
      email: 'meena.k@gmail.com',
      area: 'RS Puram, Coimbatore',
      allergyNotes: 'Sulfa drugs allergy',
      skinHairNotes: 'Premature fine lines and skin dehydration',
      firstStoreId: 'NILA-CB',
      visits: 1,
      totalSpent: 500,
      createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
    },
  ];

  private appointments: IAppointment[] = [];

  private visits: IVisit[] = [];

  private invoices: IInvoice[] = [
    {
      _id: 'inv-1',
      invoiceNo: 'NILA-TH-1001',
      storeId: 'NILA-TH',
      customerId: 'CID-1005',
      customerName: 'Meena Kumari',
      customerMobile: '+91 97890 44556',
      customerPhone: '+91 97890 44556',
      date: new Date().toISOString().split('T')[0],
      items: [
        {
          type: 'service',
          itemId: 'svc-5',
          name: 'Doctor Consultation (Dr. Anitha Ramachandran)',
          staffName: 'Dr. Anitha Ramachandran',
          quantity: 1,
          price: 500,
          discountPercent: 0,
          total: 500,
        },
      ],
      subtotal: 500,
      rowDiscountTotal: 0,
      billDiscountType: 'value',
      billDiscountValue: 0,
      discount: 0,
      tax: 0,
      grandTotal: 500,
      payableAmount: 500,
      payments: [{ mode: 'UPI', amount: 500, type: 'non-cash' }],
      paidAmount: 500,
      changeAmount: 0,
      paymentMethod: 'UPI',
      remarks: 'First skin consultation with senior dermatologist',
      status: 'Paid',
      staffName: 'Pooja Sharma',
      visitId: 'VIS-1005',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      paidAt: new Date(Date.now() - 3500000).toISOString(),
    },
    {
      _id: 'inv-2',
      invoiceNo: 'NILA-TH-1002',
      storeId: 'NILA-TH',
      customerId: 'CID-1001',
      customerName: 'Priya Sharma',
      customerMobile: '+91 98450 11223',
      customerPhone: '+91 98450 11223',
      date: new Date().toISOString().split('T')[0],
      items: [
        {
          type: 'package',
          itemId: 'pkg-1',
          name: 'Skin Brightening Laser Pack (6 Sittings)',
          staffName: 'Pooja Sharma',
          quantity: 1,
          price: 15000,
          discountPercent: 0,
          total: 15000,
        },
      ],
      subtotal: 15000,
      rowDiscountTotal: 0,
      billDiscountType: 'value',
      billDiscountValue: 0,
      discount: 0,
      tax: 0,
      grandTotal: 15000,
      payableAmount: 15000,
      payments: [
        { mode: 'Cash', amount: 5000, type: 'cash' },
        { mode: 'Card', amount: 10000, type: 'non-cash' },
      ],
      paidAmount: 15000,
      changeAmount: 0,
      paymentMethod: 'Split (Cash+Card)',
      remarks: 'Package sale with split payment: ₹5000 Cash + ₹10000 Card',
      status: 'Paid',
      staffName: 'Pooja Sharma',
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      paidAt: new Date(Date.now() - 7100000).toISOString(),
    },
    {
      _id: 'inv-3',
      invoiceNo: 'NILA-TH-1003',
      storeId: 'NILA-TH',
      customerId: 'CID-1002',
      customerName: 'Deepa Lakshmi',
      customerMobile: '+91 98765 88990',
      customerPhone: '+91 98765 88990',
      date: new Date().toISOString().split('T')[0],
      items: [
        {
          type: 'product',
          itemId: 'prod-1',
          name: 'Nila Sunscreen Broad Spectrum SPF 50+',
          staffName: 'Pooja Sharma',
          quantity: 1,
          price: 650,
          discountPercent: 0,
          total: 650,
        },
        {
          type: 'product',
          itemId: 'prod-2',
          name: 'Niacinamide 10% Clarifying Serum (30ml)',
          staffName: 'Pooja Sharma',
          quantity: 1,
          price: 890,
          discountPercent: 0,
          total: 890,
        },
      ],
      subtotal: 1540,
      rowDiscountTotal: 0,
      billDiscountType: 'value',
      billDiscountValue: 0,
      discount: 0,
      tax: 0,
      grandTotal: 1540,
      payableAmount: 1540,
      payments: [{ mode: 'Cash', amount: 1540, type: 'cash' }],
      paidAmount: 1540,
      changeAmount: 460, // Tendered 2000, returned 460
      paymentMethod: 'Cash',
      remarks: 'Cash tendered ₹2000, change returned ₹460',
      status: 'Paid',
      staffName: 'Pooja Sharma',
      createdAt: new Date(Date.now() - 10800000).toISOString(),
      paidAt: new Date(Date.now() - 10700000).toISOString(),
    },
    {
      _id: 'inv-4',
      invoiceNo: 'NILA-MD-1001',
      storeId: 'NILA-MD',
      customerId: 'CID-1003',
      customerName: 'Sangeetha Mohan',
      customerMobile: '+91 94431 55667',
      customerPhone: '+91 94431 55667',
      date: new Date().toISOString().split('T')[0],
      items: [
        {
          type: 'service',
          itemId: 'svc-1',
          name: 'Hydra Facial & Glowing Treatment',
          staffName: 'Dr. Rajesh Varma',
          quantity: 1,
          price: 2499,
          discountPercent: 0,
          total: 2499,
        },
      ],
      subtotal: 2499,
      rowDiscountTotal: 0,
      discount: 0,
      tax: 0,
      grandTotal: 2499,
      payableAmount: 2499,
      payments: [],
      paidAmount: 0,
      changeAmount: 0,
      paymentMethod: 'Unpaid',
      remarks: 'Generated upon doctor consultation, awaiting cashier collection',
      status: 'Unpaid',
      staffName: 'Kavitha Sundar',
      visitId: 'VIS-1003',
      createdAt: new Date().toISOString(),
    },
    {
      _id: 'inv-5',
      invoiceNo: 'NILA-CH-1001',
      storeId: 'NILA-CH',
      customerId: 'CID-1004',
      customerName: 'Karthik Subramanian',
      customerMobile: '+91 98401 22334',
      customerPhone: '+91 98401 22334',
      date: new Date().toISOString().split('T')[0],
      items: [
        {
          type: 'service',
          itemId: 'svc-3',
          name: 'Laser Hair Reduction (Full Face)',
          staffName: 'Dr. Priya Dharshini',
          quantity: 1,
          price: 2999,
          discountPercent: 0,
          total: 2999,
        },
      ],
      subtotal: 2999,
      rowDiscountTotal: 0,
      discount: 0,
      tax: 0,
      grandTotal: 2999,
      payableAmount: 2999,
      payments: [{ mode: 'UPI', amount: 2999, type: 'non-cash' }],
      paidAmount: 2999,
      changeAmount: 0,
      paymentMethod: 'UPI',
      remarks: 'Direct UPI payment QR code scan',
      status: 'Paid',
      staffName: 'Dr. Priya Dharshini',
      createdAt: new Date(Date.now() - 14400000).toISOString(),
      paidAt: new Date(Date.now() - 14300000).toISOString(),
    },
  ];

  private balancePayments: IBalancePayment[] = [];

  // ================= STORES (M1) =================
  async getStores(): Promise<IStore[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        // Ensure default Theni store exists if database has 0 stores
        const count = await (Store as any).countDocuments();
        if (count === 0 && this.stores.length > 0) {
          const { _id, ...theniData } = this.stores[0];
          await (Store as any).create(theniData);
        }

        const docs = await (Store as any)
          .find({ isActive: { $ne: false } })
          .select('name code address phone email gstin workingHours invoicePrefix nextInvoiceNumber isActive')
          .sort({ createdAt: 1 })
          .lean();
        if (docs && docs.length > 0) {
          const mapped = docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
          this.stores = mapped;
          return mapped;
        }
        return this.stores;
      }
    } catch (e) { }
    return this.stores;
  }

  async getStoreByCode(code: string): Promise<IStore | null> {
    const stores = await this.getStores();
    return stores.find(s => s.code.toUpperCase() === code.toUpperCase()) || null;
  }

  async createStore(data: Partial<IStore>): Promise<IStore> {
    const code = (data.code || 'NILA-NEW').toUpperCase().trim();
    const invoicePrefix = data.invoicePrefix || `${code}-`;
    const newStore: IStore = {
      _id: `store-${code.toLowerCase()}-${Date.now()}`,
      name: data.name || `Nila Clinic - ${code}`,
      code,
      address: data.address || '',
      phone: data.phone || '',
      email: data.email || '',
      gstin: data.gstin || '33ABCDE1234F1Z5',
      workingHours: data.workingHours || { open: '09:00 AM', close: '08:00 PM', weeklyOff: 'Sunday' },
      invoicePrefix,
      nextInvoiceNumber: 1001,
      isActive: data.isActive !== false,
      createdAt: new Date().toISOString(),
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...storeData } = newStore;
        const doc = await (Store as any).create(storeData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        const existingIdx = this.stores.findIndex(s => s.code.toUpperCase() === code);
        if (existingIdx !== -1) {
          this.stores[existingIdx] = saved;
        } else {
          this.stores.push(saved);
        }
        return saved;
      }
    } catch (e) {
      console.error('Error creating store in MongoDB:', e);
      throw e;
    }

    this.stores.push(newStore);
    return newStore;
  }

  async updateStore(code: string, updates: Partial<IStore>): Promise<IStore | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (Store as any).findOneAndUpdate({ code: code.toUpperCase() }, updates, { new: true }).lean();
        if (doc) {
          const idx = this.stores.findIndex(s => s.code.toUpperCase() === code.toUpperCase());
          if (idx !== -1) this.stores[idx] = { ...this.stores[idx], ...updates };
          return doc as any;
        }
      }
    } catch (e) { }

    const idx = this.stores.findIndex(s => s.code.toUpperCase() === code.toUpperCase());
    if (idx !== -1) {
      this.stores[idx] = { ...this.stores[idx], ...updates };
      return this.stores[idx];
    }
    return null;
  }

  async deleteStore(code: string): Promise<boolean> {
    const upperCode = code.toUpperCase().trim();
    let found = false;
    try {
      const db = await connectToDatabase();
      if (db) {
        const res = await (Store as any).deleteOne({ code: upperCode });
        if (res.deletedCount > 0) found = true;
      }
    } catch (e) {
      console.error('Error deleting store in MongoDB:', e);
    }
    const before = this.stores.length;
    this.stores = this.stores.filter(s => s.code.toUpperCase() !== upperCode);
    if (this.stores.length < before) found = true;
    return found;
  }

  async getNextInvoiceNumber(storeCode: string): Promise<string> {
    const targetCode = storeCode.toUpperCase();
    let store = await this.getStoreByCode(targetCode);
    if (!store) {
      store = this.stores[0];
    }

    const prefix = store.invoicePrefix || `${store.code}-`;
    let seq = store.nextInvoiceNumber || 1001;

    // Check MongoDB for the true highest invoice sequence number for this store prefix
    try {
      const db = await connectToDatabase();
      if (db) {
        const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const docs = await (Invoice as any).find(
          { invoiceNo: new RegExp(`^${escapedPrefix}\\d+`) },
          { invoiceNo: 1 }
        ).lean();

        let maxDbSeq = 0;
        for (const doc of docs) {
          const numPart = parseInt((doc.invoiceNo || '').replace(prefix, ''), 10);
          if (!isNaN(numPart) && numPart > maxDbSeq) {
            maxDbSeq = numPart;
          }
        }

        if (maxDbSeq >= seq) {
          seq = maxDbSeq + 1;
        }
      }
    } catch (e) {
      console.error('Error finding max invoice sequence from DB:', e);
    }

    const invoiceNo = `${prefix}${seq}`;
    await this.updateStore(store.code, { nextInvoiceNumber: seq + 1 });
    return invoiceNo;
  }

  // ================= USERS & ROLES (M1 & M2) =================
  async getUsers(storeCode?: string): Promise<IUser[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = {};
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode);
          query.$or = [
            { assignedStoreIds: { $in: aliases } },
            { primaryStoreId: { $in: aliases } },
            { assignedStoreIds: 'ALL' },
            { assignedStoreIds: { $size: 0 } },
            { assignedStoreIds: { $exists: false } }
          ];
        }
        const docs = await (User as any).find(query).sort({ name: 1 }).lean();
        if (docs) {
          return docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
        }
        return [];
      }
    } catch (e) { }

    if (!storeCode || storeCode === 'ALL') return this.users;
    const aliases = getStoreAliases(storeCode).map(a => a.toUpperCase());
    return this.users.filter(u =>
      !u.assignedStoreIds ||
      u.assignedStoreIds.length === 0 ||
      u.assignedStoreIds.includes('ALL') ||
      u.assignedStoreIds.some(s => aliases.includes(s.toUpperCase()))
    );
  }

  async getUserByEmail(email: string): Promise<IUser | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (User as any).findOne({ email: email.toLowerCase().trim() }).lean();
        if (doc) return { ...doc, _id: doc._id?.toString() } as any;
      }
    } catch (e) { }

    return this.users.find(u => u.email.toLowerCase() === email.toLowerCase().trim()) || null;
  }

  async createUser(data: Partial<IUser>): Promise<IUser> {
    const nowIso = new Date().toISOString();
    const newUser: IUser = {
      _id: `user-${Date.now()}`,
      email: (data.email || '').toLowerCase().trim(),
      password: data.password || 'Clinic@123',
      name: data.name || 'User',
      role: data.role || 'staff',
      phone: data.phone || '',
      image: data.image || '',
      qualification: data.qualification || '',
      experience: data.experience || '',
      regNo: data.regNo || '',
      focus: data.focus || '',
      assignedStoreIds: data.assignedStoreIds || ['NILA-TH'],
      primaryStoreId: data.primaryStoreId || data.assignedStoreIds?.[0] || 'NILA-TH',
      specialization: data.specialization,
      isFavorite: Boolean(data.isFavorite),
      isActive: data.isActive !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...userData } = newUser;
        const doc = await (User as any).create({ ...userData, username: userData.email });
        const saved = doc.toObject();
        saved._id = saved._id.toString();

        // If the user is a doctor or staff, automatically sync/ensure corresponding Staff record exists
        if (saved.role === 'doctor' || saved.role === 'staff') {
          try {
            const existingStaff = await (Staff as any).findOne({
              $or: [
                { email: saved.email.toLowerCase() },
                { name: saved.name }
              ]
            });
            if (!existingStaff) {
              await (Staff as any).create({
                name: saved.name,
                mobile: saved.phone || '+91 98450 00000',
                email: saved.email,
                designation: saved.role === 'doctor' ? 'Doctor' : 'Front desk',
                stores: saved.assignedStoreIds || ['NILA-TH'],
                workingHours: { start: '09:00 AM', end: '08:00 PM' },
                calendarColour: saved.role === 'doctor' ? '#0284c7' : '#059669',
                showInAppointmentCalendar: true,
                hasLogin: true,
                loginRole: saved.role === 'doctor' ? 'Doctor' : 'Staff',
                isFavorite: Boolean(saved.isFavorite),
                isActive: saved.isActive !== false,
              });
            } else if (saved.isFavorite !== undefined) {
              await (Staff as any).updateOne(
                { _id: existingStaff._id },
                { $set: { isFavorite: Boolean(saved.isFavorite) } }
              );
            }
          } catch (stErr) {
            console.error('Error auto-syncing staff record:', stErr);
          }
        }

        this.users.push(saved);
        return saved;
      }
    } catch (e) {
      console.error('Error creating user in MongoDB:', e);
      throw e;
    }

    this.users.push(newUser);
    return newUser;
  }

  async updateUser(id: string, updates: Partial<IUser>): Promise<IUser | null> {
    const cleanUpdates = { ...updates, updatedAt: new Date().toISOString() };
    try {
      const db = await connectToDatabase();
      if (db) {
        const existingUser = updates.image !== undefined
          ? await (User as any).findById(id).select('image').lean()
          : null;
        const doc = await (User as any).findByIdAndUpdate(id, { $set: updates }, { new: true }).lean();
        if (doc) {
          if (existingUser?.image && updates.image !== undefined && existingUser.image !== updates.image) {
            await deleteFromR2(existingUser.image).catch((err) => console.warn('Failed to remove old user R2 image:', err));
          }
          doc._id = String(doc._id);
          const idx = this.users.findIndex(u => u._id === id);
          if (idx !== -1) this.users[idx] = { ...this.users[idx], ...cleanUpdates };

          // Sync isActive / isFavorite / image status with Staff collection if updated
          const staffSyncSet: Record<string, any> = {};
          if (updates.isActive !== undefined) staffSyncSet.isActive = updates.isActive;
          if (updates.isFavorite !== undefined) staffSyncSet.isFavorite = Boolean(updates.isFavorite);
          if (updates.image !== undefined) staffSyncSet.image = updates.image;
          if (Object.keys(staffSyncSet).length > 0) {
            await (Staff as any).updateMany(
              {
                $or: [
                  ...(doc.email ? [{ email: doc.email.toLowerCase() }] : []),
                  ...(doc.name ? [{ name: { $regex: new RegExp(`^${doc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }] : []),
                ],
              },
              { $set: staffSyncSet }
            );
          }
          return doc as any;
        }

        // If id came from a Staff-only Doctor surfaced in /api/users, update Staff & any linked User
        if (mongoose.isValidObjectId(id)) {
          const existingStaff = updates.image !== undefined
            ? await (Staff as any).findById(id).select('image').lean()
            : null;
          const staffDoc = await (Staff as any).findByIdAndUpdate(id, { $set: updates }, { new: true }).lean();
          if (staffDoc) {
            if (existingStaff?.image && updates.image !== undefined && existingStaff.image !== updates.image) {
              await deleteFromR2(existingStaff.image).catch((err) => console.warn('Failed to remove old staff R2 image:', err));
            }
            staffDoc._id = String(staffDoc._id);
            const userSyncSet: Record<string, any> = {};
            if (updates.isActive !== undefined) userSyncSet.isActive = updates.isActive;
            if (updates.isFavorite !== undefined) userSyncSet.isFavorite = Boolean(updates.isFavorite);
            if (Object.keys(userSyncSet).length > 0) {
              await (User as any).updateMany(
                {
                  $or: [
                    ...(staffDoc.email ? [{ email: staffDoc.email.toLowerCase() }] : []),
                    ...(staffDoc.name ? [{ name: { $regex: new RegExp(`^${staffDoc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }] : []),
                  ],
                },
                { $set: userSyncSet }
              );
            }
            return {
              ...staffDoc,
              role: staffDoc.designation === 'Doctor' ? 'doctor' : 'staff',
              assignedStoreIds: staffDoc.stores || [],
            } as any;
          }
        }
      }
    } catch (e) { }

    const idx = this.users.findIndex(u => u._id === id || u.email === id);
    if (idx !== -1) {
      this.users[idx] = { ...this.users[idx], ...cleanUpdates };
      return this.users[idx];
    }
    return null;
  }

  // ================= STAFF MASTER (M2) =================
  async getStaff(storeCode?: string): Promise<IStaff[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = {};
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode);
          query.$or = [
            { stores: { $in: aliases } },
            { stores: 'ALL' },
            { stores: { $size: 0 } },
            { stores: { $exists: false } }
          ];
        }
        const docs = await (Staff as any).find(query).sort({ name: 1 }).lean();
        const staffList: IStaff[] = docs ? docs.map((d: any) => ({ ...d, _id: d._id?.toString() })) : [];

        // Also ensure Doctors from User collection are included in staff if not already present
        const docQuery: any = { role: 'doctor' };
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode);
          docQuery.$or = [
            { assignedStoreIds: { $in: aliases } },
            { primaryStoreId: { $in: aliases } },
            { assignedStoreIds: 'ALL' },
            { assignedStoreIds: { $size: 0 } },
            { assignedStoreIds: { $exists: false } }
          ];
        }
        const docUsers = await (User as any).find(docQuery).lean();
        if (docUsers && docUsers.length > 0) {
          for (const du of docUsers) {
            const duName = (du.name || '').trim().toLowerCase();
            const duEmail = (du.email || '').trim().toLowerCase();
            const matchedStaff = staffList.find(s =>
              (s.email && duEmail && s.email.trim().toLowerCase() === duEmail) ||
              (s.name && duName && s.name.trim().toLowerCase() === duName)
            );
            if (matchedStaff) {
              if (du.isActive === false) {
                matchedStaff.isActive = false;
              }
              if (du.isFavorite !== undefined && matchedStaff.isFavorite === undefined) {
                matchedStaff.isFavorite = Boolean(du.isFavorite);
              }
            } else {
              staffList.push({
                _id: String(du._id),
                name: du.name || 'Doctor',
                mobile: du.phone || '+91 98450 00000',
                email: du.email,
                designation: 'Doctor',
                stores: du.assignedStoreIds?.length ? du.assignedStoreIds : (storeCode && storeCode !== 'ALL' ? [storeCode] : ['NILA-TH']),
                workingHours: { start: '09:00 AM', end: '08:00 PM' },
                calendarColour: '#0284c7',
                showInAppointmentCalendar: true,
                hasLogin: true,
                loginRole: 'Doctor',
                isFavorite: Boolean(du.isFavorite),
                isActive: du.isActive !== false,
                updatedAt: du.updatedAt,
                createdAt: du.createdAt,
              } as any);
            }
          }
        }

        return staffList;
      }
    } catch (e) { }

    if (!storeCode || storeCode === 'ALL') return this.staff;
    const aliases = getStoreAliases(storeCode).map(s => s.toUpperCase());
    return this.staff.filter(st =>
      !st.stores ||
      st.stores.length === 0 ||
      st.stores.includes('ALL') ||
      st.stores.some(s => aliases.includes(s.toUpperCase()))
    );
  }

  /**
   * Shared single source of truth for active doctors belonging to a store.
   * Cross-checks both User and Staff collections so a doctor deactivated in either
   * collection is never returned in Dashboard, Calendar, Assign Doctor, or POS.
   */
  async getActiveDoctors(storeCode?: string): Promise<IUser[]> {
    const [allUsers, allStaff] = await Promise.all([
      this.getUsers('ALL'),
      this.getStaff('ALL'),
    ]);

    const inactiveEmails = new Set<string>();
    const inactiveNames = new Set<string>();

    for (const u of allUsers) {
      if (u.isActive === false) {
        if (u.email) inactiveEmails.add(u.email.trim().toLowerCase());
        if (u.name) inactiveNames.add(u.name.trim().toLowerCase());
      }
    }
    for (const s of allStaff) {
      if (s.isActive === false) {
        if (s.email) inactiveEmails.add(s.email.trim().toLowerCase());
        if (s.name) inactiveNames.add(s.name.trim().toLowerCase());
      }
    }

    const aliases = storeCode && storeCode !== 'ALL'
      ? new Set(getStoreAliases(storeCode).map(a => a.toUpperCase()))
      : null;

    const matchesStore = (storeIds?: string[], primaryStore?: string): boolean => {
      if (!aliases) return true;
      const list = (storeIds || []).map(s => s.toUpperCase()).filter(Boolean);
      if (list.includes('ALL')) return true;
      if (list.some(s => aliases.has(s))) return true;
      if (primaryStore && aliases.has(primaryStore.toUpperCase())) return true;
      return false;
    };

    const isDoctorDeactivated = (name?: string, email?: string) => {
      const e = (email || '').trim().toLowerCase();
      const n = (name || '').trim().toLowerCase();
      return (e && inactiveEmails.has(e)) || (n && inactiveNames.has(n));
    };

    const activeDoctors: IUser[] = [];
    const seenKeys = new Set<string>();

    for (const u of allUsers) {
      if (u.role !== 'doctor' || u.isActive === false) continue;
      if (isDoctorDeactivated(u.name, u.email)) continue;
      if (!matchesStore(u.assignedStoreIds, u.primaryStoreId)) continue;

      const key = (u.email || u.name || u._id || '').trim().toLowerCase();
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        activeDoctors.push(u);
      }
    }

    for (const s of allStaff) {
      const isDoc =
        s.designation === 'Doctor' ||
        (s.loginRole && s.loginRole.toLowerCase() === 'doctor');
      if (!isDoc || s.isActive === false) continue;
      if (isDoctorDeactivated(s.name, s.email)) continue;
      if (!matchesStore(s.stores)) continue;

      const emailKey = (s.email || '').trim().toLowerCase();
      const nameKey = (s.name || '').trim().toLowerCase();
      if ((emailKey && seenKeys.has(emailKey)) || (nameKey && seenKeys.has(nameKey))) continue;
      if (activeDoctors.some(d => d.name.trim().toLowerCase() === nameKey)) continue;

      seenKeys.add(emailKey || nameKey || String(s._id));
      activeDoctors.push({
        _id: String(s._id),
        name: s.name,
        email: s.email || '',
        role: 'doctor',
        phone: s.mobile || '',
        image: s.image || '',
        assignedStoreIds: s.stores || ['NILA-TH'],
        primaryStoreId: s.stores?.[0] || 'NILA-TH',
        isActive: true,
        specialization: 'Consulting Doctor',
      });
    }

    return activeDoctors;
  }

  async createStaff(data: Partial<IStaff>): Promise<IStaff> {
    const newStaff: IStaff = {
      _id: `staff-${Date.now()}`,
      name: data.name || 'Staff Member',
      mobile: data.mobile || '',
      email: data.email || '',
      designation: data.designation || 'Therapist',
      stores: data.stores || ['NILA-TH'],
      workingHours: data.workingHours || { start: '09:00 AM', end: '08:00 PM' },
      calendarColour: data.calendarColour || '#0284c7',
      showInAppointmentCalendar: data.showInAppointmentCalendar !== false,
      hasLogin: data.hasLogin || false,
      loginRole: data.loginRole || 'Staff',
      isActive: data.isActive !== false,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...staffData } = newStaff;
        const doc = await (Staff as any).create(staffData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();

        // If staff has login enabled or is a doctor, ensure a corresponding User account exists
        if (saved.hasLogin || saved.designation === 'Doctor') {
          try {
            const role = saved.designation === 'Doctor' ? 'doctor' : (saved.loginRole?.toLowerCase() === 'admin' ? 'admin' : 'staff');
            const email = (saved.email || `staff.${saved.name.toLowerCase().replace(/[^a-z0-9]/g, '')}@nilaclinic.com`).toLowerCase();
            const existingUser = await (User as any).findOne({ email });
            if (!existingUser) {
              await (User as any).create({
                name: saved.name,
                email,
                username: email,
                password: (data as any).password || (role === 'doctor' ? 'doctor' : 'staff'),
                role,
                phone: saved.mobile,
                assignedStoreIds: saved.stores,
                primaryStoreId: saved.stores?.[0] || 'NILA-TH',
                specialization: saved.designation === 'Doctor' ? 'Consultant Doctor' : undefined,
                isActive: saved.isActive !== false,
              });
            }
          } catch (uErr) {
            console.error('Error auto-syncing User for staff:', uErr);
          }
        }

        this.staff.push(saved);
        return saved;
      }
    } catch (e) {
      console.error('Error creating staff in MongoDB:', e);
      throw e;
    }

    this.staff.push(newStaff);
    return newStaff;
  }

  async updateStaff(id: string, updates: Partial<IStaff>): Promise<IStaff | null> {
    const cleanUpdates = { ...updates, updatedAt: new Date().toISOString() };
    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (Staff as any).findByIdAndUpdate(id, { $set: updates }, { new: true }).lean();
        if (doc) {
          doc._id = String(doc._id);
          const idx = this.staff.findIndex(s => s._id === id);
          if (idx !== -1) this.staff[idx] = { ...this.staff[idx], ...cleanUpdates };

          // Sync isActive / isFavorite status with User collection if updated
          const userSyncSet: Record<string, any> = {};
          if (updates.isActive !== undefined) userSyncSet.isActive = updates.isActive;
          if (updates.isFavorite !== undefined) userSyncSet.isFavorite = Boolean(updates.isFavorite);
          if (Object.keys(userSyncSet).length > 0) {
            await (User as any).updateMany(
              {
                $or: [
                  ...(doc.email ? [{ email: doc.email.toLowerCase() }] : []),
                  ...(doc.name ? [{ name: { $regex: new RegExp(`^${doc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }] : []),
                ],
              },
              { $set: userSyncSet }
            );
          }
          return doc as any;
        }

        // If id belongs to a Doctor from User collection surfaced via Staff Master, update User too
        if (mongoose.isValidObjectId(id)) {
          const userDoc = await (User as any).findByIdAndUpdate(id, { $set: updates }, { new: true }).lean();
          if (userDoc) {
            userDoc._id = String(userDoc._id);
            return userDoc as any;
          }
        }
      }
    } catch (e) { }

    const idx = this.staff.findIndex(s => s._id === id);
    if (idx !== -1) {
      this.staff[idx] = { ...this.staff[idx], ...cleanUpdates };
      return this.staff[idx];
    }
    return null;
  }

  async deleteUser(id: string): Promise<{ deleted: boolean; name?: string }> {
    let deletedName = '';
    let foundAny = false;
    const imagesToDelete: Array<string | undefined> = [];
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const userQuery = isValidOid
          ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] }
          : { $or: [{ email: id.toLowerCase() }, { username: id.toLowerCase() }] };

        const userDoc = await (User as any).findOne(userQuery).lean();
        if (userDoc) {
          if (userDoc.role === 'admin') {
            throw new Error('Administrator accounts cannot be deleted.');
          }
          foundAny = true;
          deletedName = userDoc.name || '';
          if (userDoc.image) imagesToDelete.push(userDoc.image);
          await (User as any).deleteOne({ _id: userDoc._id });

          // Also remove matching Staff entry (by email or exact name) without touching consultations/invoices
          const staffMatchOr: any[] = [];
          if (userDoc.email) staffMatchOr.push({ email: userDoc.email.toLowerCase() });
          if (userDoc.name) {
            staffMatchOr.push({
              name: { $regex: new RegExp(`^${userDoc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
            });
          }
          if (staffMatchOr.length > 0) {
            await (Staff as any).deleteMany({ $or: staffMatchOr, loginRole: { $ne: 'Admin' } });
          }
        } else if (isValidOid) {
          // If id came from a Staff-only record surfaced via /api/users, delete that Staff & any linked non-admin User
          const staffDoc = await (Staff as any).findOne({ $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] }).lean();
          if (staffDoc) {
            if (staffDoc.loginRole === 'Admin' || staffDoc.designation === 'Admin') {
              throw new Error('Administrator accounts cannot be deleted.');
            }
            foundAny = true;
            deletedName = staffDoc.name || '';
            if (staffDoc.image) imagesToDelete.push(staffDoc.image);
            await (Staff as any).deleteOne({ _id: staffDoc._id });
            const userMatchOr: any[] = [];
            if (staffDoc.email) userMatchOr.push({ email: staffDoc.email.toLowerCase() });
            if (staffDoc.name) {
              userMatchOr.push({
                name: { $regex: new RegExp(`^${staffDoc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
              });
            }
            if (userMatchOr.length > 0) {
              await (User as any).deleteMany({ $or: userMatchOr, role: { $ne: 'admin' } });
            }
          }
        }

        if (!foundAny) {
          // Check in-memory fallback before throwing not found
          const memUser = this.users.find(u => u._id === id || u.email === id);
          if (!memUser) {
            throw new Error('User not found');
          }
        }
      }
    } catch (e) {
      console.error('Error deleting user:', e);
      throw e;
    }

    const memIdx = this.users.findIndex(u => u._id === id || u.email === id);
    if (memIdx !== -1) {
      if (this.users[memIdx].role === 'admin') {
        throw new Error('Administrator accounts cannot be deleted.');
      }
      deletedName = deletedName || this.users[memIdx].name;
      const emailLow = (this.users[memIdx].email || '').toLowerCase();
      const nameLow = (this.users[memIdx].name || '').toLowerCase();
      this.users.splice(memIdx, 1);
      this.staff = this.staff.filter(
        s => (s.email || '').toLowerCase() !== emailLow && (s.name || '').toLowerCase() !== nameLow
      );
      foundAny = true;
    }

    if (imagesToDelete.length > 0) {
      await deleteMultipleFromR2(imagesToDelete);
    }

    return { deleted: foundAny, name: deletedName };
  }

  async deleteStaff(id: string): Promise<boolean> {
    let found = false;
    const imagesToDelete: Array<string | undefined> = [];
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] } : { _id: id };
        const staffDoc = await (Staff as any).findOne(query).lean();
        if (staffDoc) {
          if (staffDoc.loginRole === 'Admin' || staffDoc.designation === 'Admin') {
            throw new Error('Admin role users cannot be deleted');
          }
          found = true;
          if (staffDoc.image) imagesToDelete.push(staffDoc.image);
          await (Staff as any).deleteOne({ _id: staffDoc._id });
          const userMatchOr: any[] = [];
          if (staffDoc.email) userMatchOr.push({ email: staffDoc.email.toLowerCase() });
          if (staffDoc.name) {
            userMatchOr.push({
              name: { $regex: new RegExp(`^${staffDoc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
            });
          }
          if (userMatchOr.length > 0) {
            await (User as any).deleteMany({ $or: userMatchOr, role: { $ne: 'admin' } });
          }
        } else if (isValidOid) {
          // Staff list merges doctors from User collection whose _id is a User._id
          const userDoc = await (User as any).findOne({ $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] }).lean();
          if (userDoc) {
            if (userDoc.role === 'admin') {
              throw new Error('Admin role users cannot be deleted');
            }
            found = true;
            if (userDoc.image) imagesToDelete.push(userDoc.image);
            await (User as any).deleteOne({ _id: userDoc._id });
            const staffMatchOr: any[] = [];
            if (userDoc.email) staffMatchOr.push({ email: userDoc.email.toLowerCase() });
            if (userDoc.name) {
              staffMatchOr.push({
                name: { $regex: new RegExp(`^${userDoc.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
              });
            }
            if (staffMatchOr.length > 0) {
              await (Staff as any).deleteMany({ $or: staffMatchOr, loginRole: { $ne: 'Admin' } });
            }
          }
        }
      }
    } catch (e) {
      console.error('Error deleting staff:', e);
      throw e;
    }

    const prevStaffLen = this.staff.length;
    this.staff = this.staff.filter(s => s._id !== id);
    const prevUserLen = this.users.length;
    this.users = this.users.filter(u => !(u._id === id && u.role !== 'admin'));
    if (this.staff.length < prevStaffLen || this.users.length < prevUserLen) {
      found = true;
    }
    if (!found) {
      throw new Error('Staff member not found');
    }
    if (imagesToDelete.length > 0) {
      await deleteMultipleFromR2(imagesToDelete);
    }
    return true;
  }

  private async getMasterCatalogPaginated<T extends { _id?: any; category?: string; availableStores?: string[]; isActive?: boolean }>(
    model: any,
    fallbackList: T[],
    selectFields: string,
    searchFields: string[],
    options: { storeCode?: string; search?: string; category?: string; page?: number; limit?: number }
  ): Promise<{ items: T[]; total: number; totalAll: number; categories: string[]; hasMore: boolean }> {
    const limit = Math.min(Math.max(1, options.limit ?? 20), 100);
    const page = Math.max(1, options.page ?? 1);
    const skip = (page - 1) * limit;
    const storeCode = options.storeCode;
    const trimmedSearch = (options.search || '').trim();
    const category = (options.category || '').trim();

    try {
      const db = await connectToDatabase();
      if (db) {
        const storeQuery: any = { isActive: true };
        if (storeCode && storeCode !== 'ALL') {
          storeQuery.availableStores = { $in: ['ALL', storeCode.toUpperCase()] };
        }

        const filterQuery: any = { ...storeQuery };
        if (category && category.toLowerCase() !== 'all') {
          const escapedCat = category.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          filterQuery.category = { $regex: `^${escapedCat}$`, $options: 'i' };
        }
        if (trimmedSearch) {
          const escaped = trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          filterQuery.$or = searchFields.map((field) => ({
            [field]: { $regex: escaped, $options: 'i' },
          }));
        }

        const [docs, total, totalAll, rawCategories] = await Promise.all([
          model
            .find(filterQuery)
            .select(selectFields)
            .sort({ category: 1, name: 1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          model.countDocuments(filterQuery),
          model.countDocuments(storeQuery),
          model.distinct('category', storeQuery),
        ]);

        const items = (docs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
        const categories = ((rawCategories || []) as string[])
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b));

        return {
          items,
          total,
          totalAll,
          categories,
          hasMore: skip + items.length < total,
        };
      }
    } catch (e) {
      console.error('Error in getMasterCatalogPaginated:', e);
    }

    const storeFiltered = fallbackList.filter((item) => {
      if (item.isActive === false) return false;
      if (!storeCode || storeCode === 'ALL') return true;
      return item.availableStores?.includes('ALL') || item.availableStores?.includes(storeCode.toUpperCase());
    });

    const categories = Array.from(new Set(storeFiltered.map((i) => i.category).filter(Boolean) as string[]))
      .sort((a, b) => a.localeCompare(b));

    const filtered = storeFiltered.filter((item: any) => {
      const matchesCat =
        !category ||
        category.toLowerCase() === 'all' ||
        String(item.category || '').toLowerCase() === category.toLowerCase();
      if (!matchesCat) return false;
      if (!trimmedSearch) return true;
      const q = trimmedSearch.toLowerCase();
      return searchFields.some((f) => String(item[f] || '').toLowerCase().includes(q));
    });

    const sorted = [...filtered].sort((a: any, b: any) => {
      const catCmp = String(a.category || '').localeCompare(String(b.category || ''));
      return catCmp !== 0 ? catCmp : String(a.name || '').localeCompare(String(b.name || ''));
    });
    const items = sorted.slice(skip, skip + limit);

    return {
      items,
      total: sorted.length,
      totalAll: storeFiltered.length,
      categories,
      hasMore: skip + items.length < sorted.length,
    };
  }

  async getServicesPaginated(options: { storeCode?: string; search?: string; category?: string; page?: number; limit?: number }) {
    return this.getMasterCatalogPaginated<IService>(
      Service as any,
      this.services,
      'name category duration price gstPercent availableStores description isActive image isFavorite',
      ['name', 'description', 'category'],
      options
    );
  }

  // ================= SERVICES & PRODUCTS MASTERS (M2) =================
  async getServices(storeCode?: string): Promise<IService[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const docs = await (Service as any)
          .find({ isActive: true })
          .select('name category duration price gstPercent availableStores description isActive image isFavorite')
          .sort({ category: 1, name: 1 })
          .lean();
        if (docs && docs.length > 0) {
          const mapped = docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
          if (!storeCode || storeCode === 'ALL') return mapped;
          return mapped.filter((s: any) =>
            s.availableStores?.includes('ALL') || s.availableStores?.includes(storeCode.toUpperCase())
          );
        }
      }
    } catch (e) { }

    if (!storeCode || storeCode === 'ALL') return this.services;
    return this.services.filter(s =>
      s.availableStores.includes('ALL') || s.availableStores.includes(storeCode.toUpperCase())
    );
  }

  async createService(data: Partial<IService>): Promise<IService> {
    const newService: IService = {
      _id: `svc-${Date.now()}`,
      name: data.name || 'Treatment',
      category: data.category || 'Skin Care',
      duration: data.duration ?? 30,
      price: data.price ?? 1000,
      gstPercent: data.gstPercent ?? 18,
      availableStores: data.availableStores || ['ALL'],
      description: data.description || '',
      image: data.image || '',
      isFavorite: Boolean(data.isFavorite),
      isActive: true,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...svcData } = newService;
        const doc = await (Service as any).create(svcData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.services.push(saved);
        return saved;
      }
    } catch (e) {
      console.error('Error creating service in MongoDB:', e);
    }

    this.services.push(newService);
    return newService;
  }

  async updateService(id: string, updates: Partial<IService>): Promise<IService | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(id);
        const query = isValidOid ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] } : { _id: id };
        const existingDoc = updates.image !== undefined
          ? await (Service as any).findOne(query).select('image').lean()
          : null;
        const cleanUpdates = { ...updates };
        delete (cleanUpdates as any)._id;
        delete (cleanUpdates as any).id;

        const doc = await (Service as any).findOneAndUpdate(
          query,
          { $set: cleanUpdates },
          { new: true }
        ).lean();

        if (doc) {
          if (existingDoc?.image && updates.image !== undefined && existingDoc.image !== updates.image) {
            await deleteFromR2(existingDoc.image).catch((err) => console.warn('Failed to remove old service R2 image:', err));
          }
          const saved = { ...doc, _id: doc._id?.toString() };
          const idx = this.services.findIndex(s => s._id === id || s._id === saved._id);
          if (idx !== -1) {
            this.services[idx] = { ...this.services[idx], ...saved };
          }
          return saved as any;
        }
      }
    } catch (e) {
      console.error('Error updating service in MongoDB:', e);
    }

    const idx = this.services.findIndex(s => s._id === id);
    if (idx !== -1) {
      this.services[idx] = { ...this.services[idx], ...updates };
      return this.services[idx];
    }
    return null;
  }

  private async deleteDocById(model: any, id: string, memoryList: any[]): Promise<boolean> {
    let found = false;
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(id);
        const query = isValidOid ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] } : { _id: id };
        const res = await model.deleteOne(query);
        if (res.deletedCount > 0) found = true;
      }
    } catch (e) {
      console.error('Error deleting document in MongoDB:', e);
    }
    const idx = memoryList.findIndex((item) => String(item._id) === String(id));
    if (idx !== -1) {
      memoryList.splice(idx, 1);
      found = true;
    }
    return found;
  }

  async deleteService(id: string): Promise<boolean> {
    let oldImageUrl: string | undefined;
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(id);
        const query = isValidOid ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] } : { _id: id };
        const svcDoc = await (Service as any).findOne(query).select('image').lean();
        oldImageUrl = svcDoc?.image;
      }
    } catch { }
    const deleted = await this.deleteDocById(Service as any, id, this.services);
    if (deleted && oldImageUrl) {
      await deleteFromR2(oldImageUrl).catch((err) => console.warn('Failed to delete service R2 image:', err));
    }
    return deleted;
  }

  async getProductsPaginated(options: { storeCode?: string; search?: string; category?: string; page?: number; limit?: number }) {
    return this.getMasterCatalogPaginated<IProduct>(
      Product as any,
      this.products,
      'name category sku volume unit costPrice price gstPercent stockQuantity minLevel internalUse hsnCode availableStores isActive',
      ['name', 'sku', 'category'],
      options
    );
  }

  async getProducts(storeCode?: string): Promise<IProduct[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const docs = await (Product as any)
          .find({ isActive: true })
          .select('name category sku volume unit costPrice price gstPercent stockQuantity minLevel internalUse hsnCode availableStores isActive')
          .sort({ category: 1, name: 1 })
          .lean();
        if (docs && docs.length > 0) {
          const mapped = docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
          if (!storeCode || storeCode === 'ALL') return mapped;
          return mapped.filter((p: any) =>
            p.availableStores?.includes('ALL') || p.availableStores?.includes(storeCode.toUpperCase())
          );
        }
      }
    } catch (e) { }

    if (!storeCode || storeCode === 'ALL') return this.products;
    return this.products.filter(p =>
      p.availableStores.includes('ALL') || p.availableStores.includes(storeCode.toUpperCase())
    );
  }

  async createProduct(data: Partial<IProduct>): Promise<IProduct> {
    const newProd: IProduct = {
      _id: `prod-${Date.now()}`,
      name: data.name || 'Product',
      category: data.category || 'Skincare',
      sku: data.sku || '',
      volume: data.volume ?? 0,
      unit: data.unit || 'pcs',
      costPrice: data.costPrice ?? 0,
      price: data.price ?? 500,
      gstPercent: data.gstPercent ?? 18,
      stockQuantity: data.stockQuantity ?? 0,
      minLevel: data.minLevel ?? 0,
      internalUse: Boolean(data.internalUse),
      hsnCode: data.hsnCode || '',
      availableStores: data.availableStores || ['ALL'],
      isActive: true,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...prodData } = newProd;
        const doc = await (Product as any).create(prodData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.products.push(saved);
        return saved;
      }
    } catch (e) {
      console.error('Error creating product in MongoDB:', e);
    }

    this.products.push(newProd);
    return newProd;
  }

  async updateProduct(id: string, updates: Partial<IProduct>): Promise<IProduct | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(id);
        const query = isValidOid ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }] } : { _id: id };
        const cleanUpdates = { ...updates };
        delete (cleanUpdates as any)._id;
        delete (cleanUpdates as any).id;

        const doc = await (Product as any).findOneAndUpdate(
          query,
          { $set: cleanUpdates },
          { new: true }
        ).lean();

        if (doc) {
          const saved = { ...doc, _id: doc._id?.toString() };
          const idx = this.products.findIndex(p => p._id === id || p._id === saved._id);
          if (idx !== -1) {
            this.products[idx] = { ...this.products[idx], ...saved };
          }
          return saved as any;
        }
      }
    } catch (e) {
      console.error('Error updating product in MongoDB:', e);
    }

    const idx = this.products.findIndex(p => p._id === id);
    if (idx !== -1) {
      this.products[idx] = { ...this.products[idx], ...updates };
      return this.products[idx];
    }
    return null;
  }

  async deleteProduct(id: string): Promise<boolean> {
    return this.deleteDocById(Product as any, id, this.products);
  }

  // ================= PAYMENT MODES MASTER (M2) =================
  async getPaymentModes(): Promise<IPaymentMode[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const docs = await (PaymentMode as any).find({ isActive: true }).sort({ displayOrder: 1 }).lean();
        if (docs && docs.length > 0) {
          const hasEmi = docs.some((d: any) => String(d.name || '').trim().toLowerCase() === 'emi');
          if (!hasEmi) {
            return [
              ...(docs as any),
              { _id: 'pm-6', name: 'EMI', type: 'non-cash', displayOrder: docs.length + 1, isActive: true },
            ];
          }
          return docs as any;
        }
      }
    } catch (e) { }
    return this.paymentModes;
  }

  async createPaymentMode(data: Partial<IPaymentMode>): Promise<IPaymentMode> {
    const newMode: IPaymentMode = {
      _id: `pm-${Date.now()}`,
      name: data.name || 'Custom Mode',
      type: data.type || 'non-cash',
      displayOrder: data.displayOrder || this.paymentModes.length + 1,
      isActive: true,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...pmData } = newMode;
        const doc = await (PaymentMode as any).create(pmData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.paymentModes.push(saved);
        return saved;
      }
    } catch (e) {
      console.error('Error creating payment mode in MongoDB:', e);
    }

    this.paymentModes.push(newMode);
    return newMode;
  }

  // ================= CLINIC SETTINGS MASTER (M2) =================
  private sanitizeSettings(raw: any): IClinicSettings {
    const mergedEndOfDay = {
      ...this.clinicSettings.endOfDayEmail,
      ...(raw?.endOfDayEmail || {}),
    };
    const mergedGstConfig = {
      ...this.clinicSettings.gstConfig,
      ...(raw?.gstConfig || {}),
    };
    const hasDbPass = Boolean((mergedEndOfDay.smtpPass || '').trim());
    const hasEnvPass = Boolean((process.env.SMTP_PASS || process.env.EMAIL_PASS || '').trim());
    const { smtpPass: _secretPass, ...safeEndOfDay } = mergedEndOfDay;
    return {
      ...this.clinicSettings,
      ...(raw || {}),
      _id: raw?._id?.toString(),
      gstConfig: mergedGstConfig,
      endOfDayEmail: {
        ...safeEndOfDay,
        smtpUser: safeEndOfDay.smtpUser || (process.env.SMTP_USER || process.env.EMAIL_USER || '').trim(),
        hasSmtpPass: hasDbPass || hasEnvPass,
      },
    } as IClinicSettings;
  }

  async getSettingsWithSecrets(): Promise<IClinicSettings> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (ClinicSetting as any)
          .findOne({ clinicName: { $exists: true } })
          .sort({ updatedAt: -1 })
          .lean();
        if (doc) {
          return {
            ...this.clinicSettings,
            ...doc,
            _id: doc._id?.toString(),
            endOfDayEmail: {
              ...this.clinicSettings.endOfDayEmail,
              ...(doc.endOfDayEmail || {}),
            },
          } as any;
        }
      }
    } catch (e) { }
    return this.clinicSettings;
  }

  async getSettings(): Promise<IClinicSettings> {
    const full = await this.getSettingsWithSecrets();
    return this.sanitizeSettings(full);
  }

  async updateSettings(updates: Partial<IClinicSettings>): Promise<IClinicSettings> {
    const { _id, __v, ...safeUpdates } = (updates || {}) as any;
    safeUpdates.updatedAt = new Date();

    // Preserve stored smtpPass unless a new non-empty value is explicitly provided
    if (safeUpdates.endOfDayEmail) {
      const current = await this.getSettingsWithSecrets();
      const { hasSmtpPass: _ignoredFlag, ...incomingEmail } = safeUpdates.endOfDayEmail;
      const incomingPass = typeof incomingEmail.smtpPass === 'string' ? incomingEmail.smtpPass.trim() : '';
      safeUpdates.endOfDayEmail = {
        ...current.endOfDayEmail,
        ...incomingEmail,
        smtpPass: incomingPass || current.endOfDayEmail?.smtpPass || '',
      };
    }

    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (ClinicSetting as any)
          .findOneAndUpdate(
            { clinicName: { $exists: true } },
            { $set: safeUpdates },
            { new: true, upsert: true, setDefaultsOnInsert: true }
          )
          .lean();
        if (doc) {
          this.clinicSettings = { ...this.clinicSettings, ...safeUpdates };
          return this.sanitizeSettings(doc);
        }
      }
    } catch (e) {
      console.error('updateSettings error:', e);
    }

    this.clinicSettings = { ...this.clinicSettings, ...safeUpdates };
    return this.sanitizeSettings(this.clinicSettings);
  }

  // ================= CUSTOMERS MASTER (M3 - Shared across stores) =================
  private buildCustomerQuery(
    storeCode?: string,
    search?: string,
    dateYMD?: string,
    tzOffsetMinutes?: number
  ): any {
    const query: any = {};
    const trimmed = (search || '').trim();
    if (storeCode && storeCode !== 'ALL' && !trimmed) {
      const aliases = getStoreAliases(storeCode);
      query.$or = [
        { firstStoreId: { $in: aliases } },
        { storeId: { $in: aliases } },
      ];
    }
    if (trimmed) {
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const orConditions: any[] = [
        { name: { $regex: escaped, $options: 'i' } },
        { mobile: { $regex: escaped, $options: 'i' } },
        { phone: { $regex: escaped, $options: 'i' } },
        { customerId: { $regex: escaped, $options: 'i' } },
        { patientId: { $regex: escaped, $options: 'i' } },
      ];
      const digits = trimmed.replace(/[^0-9]/g, '');
      if (digits.length >= 3) {
        const targetDigits = digits.length > 10 ? digits.slice(-10) : digits;
        const flexDigits = targetDigits.split('').join('[\\s\\-()]*');
        orConditions.push(
          { mobile: { $regex: flexDigits } },
          { phone: { $regex: flexDigits } }
        );
      }
      query.$or = orConditions;
    }
    const dayBounds = getCalendarDayBounds(dateYMD, tzOffsetMinutes);
    if (dayBounds) {
      query.createdAt = { $gte: dayBounds.start, $lte: dayBounds.end };
    }
    return query;
  }

  private matchesCustomerInMemory(c: ICustomer, search: string): boolean {
    const trimmed = search.trim();
    const q = trimmed.toLowerCase();
    const digits = trimmed.replace(/[^0-9]/g, '');
    const targetDigits = digits.length > 10 ? digits.slice(-10) : digits;
    const cMobileDigits = (c.mobile || '').replace(/[^0-9]/g, '');
    const cPhoneDigits = ((c as any).phone || '').replace(/[^0-9]/g, '');

    return (
      c.name.toLowerCase().includes(q) ||
      (c.mobile || '').toLowerCase().includes(q) ||
      ((c as any).phone || '').toLowerCase().includes(q) ||
      (c.customerId || '').toLowerCase().includes(q) ||
      ((c as any).patientId || '').toLowerCase().includes(q) ||
      (targetDigits.length >= 3 && (cMobileDigits.includes(targetDigits) || cPhoneDigits.includes(targetDigits)))
    );
  }

  async getCustomers(
    storeCode?: string,
    search?: string,
    options?: { limit?: number; page?: number; skip?: number; dateYMD?: string; tzOffsetMinutes?: number }
  ): Promise<ICustomer[]> {
    const limit = options?.limit ?? 25;
    const page = options?.page ?? 1;
    const skip = options?.skip ?? (page - 1) * limit;
    const trimmedSearch = (search || '').trim();

    try {
      const db = await connectToDatabase();
      if (db) {
        const query = this.buildCustomerQuery(
          storeCode,
          trimmedSearch,
          options?.dateYMD,
          options?.tzOffsetMinutes
        );
        const docs = await (Customer as any)
          .find(query)
          .select('customerId patientId name mobile phone gender age dob email area address allergyNotes skinHairNotes notes firstStoreId storeId visits totalSpent createdAt')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean();

        if (docs && docs.length > 0) {
          // Live aggregate visits and spending from Invoice and Visit collections (BUG-10)
          const customerIds = docs.map((d: any) => d.customerId || d.patientId || d._id?.toString()).filter(Boolean);
          const customerPhones = docs.map((d: any) => d.mobile || d.phone).filter(Boolean);

          const [invoiceStats, visitStats] = await Promise.all([
            (Invoice as any).aggregate([
              {
                $match: {
                  status: 'Paid',
                  $or: [
                    { customerId: { $in: customerIds } },
                    { customerMobile: { $in: customerPhones } },
                    { customerPhone: { $in: customerPhones } },
                  ],
                },
              },
              {
                $group: {
                  _id: { $ifNull: ['$customerId', '$customerMobile'] },
                  spent: { $sum: '$grandTotal' },
                  paidBills: { $sum: 1 },
                },
              },
            ]).catch(() => []),
            (Visit as any).aggregate([
              {
                $match: {
                  $or: [
                    { patientId: { $in: customerIds } },
                    { patientPhone: { $in: customerPhones } },
                  ],
                },
              },
              {
                $group: {
                  _id: { $ifNull: ['$patientId', '$patientPhone'] },
                  visitCount: { $sum: 1 },
                },
              },
            ]).catch(() => []),
          ]);

          const statsMap: Record<string, { spent: number; bills: number; visits: number }> = {};
          for (const s of (invoiceStats || [])) {
            if (s && s._id) {
              statsMap[s._id] = { spent: s.spent || 0, bills: s.paidBills || 0, visits: s.paidBills || 0 };
            }
          }
          for (const v of (visitStats || [])) {
            if (v && v._id) {
              if (!statsMap[v._id]) {
                statsMap[v._id] = { spent: 0, bills: 0, visits: v.visitCount || 0 };
              } else {
                statsMap[v._id].visits = Math.max(statsMap[v._id].visits, v.visitCount || 0);
              }
            }
          }

          return docs.map((d: any) => {
            const cid = d.customerId || d.patientId || d._id?.toString();
            const phone = d.mobile || d.phone || '';
            const stat = statsMap[cid] || statsMap[phone] || { spent: 0, visits: 0 };
            const computedVisits = Math.max(d.visits || 0, stat.visits || 0);
            const computedSpent = Math.max(d.totalSpent || 0, stat.spent || 0);

            return {
              ...d,
              _id: d._id?.toString(),
              customerId: cid,
              patientId: cid,
              phone,
              mobile: phone,
              storeId: d.storeId || d.firstStoreId || 'NILA-TH',
              firstStoreId: d.firstStoreId || d.storeId || 'NILA-TH',
              visits: computedVisits,
              totalSpent: computedSpent,
            };
          });
        }

        // When connected to MongoDB, return empty array rather than leaking in-memory fallback
        return [];
      }
    } catch (e) {
      console.error('Error in getCustomers:', e);
    }

    let res = this.customers;
    if (storeCode && storeCode !== 'ALL' && !trimmedSearch) {
      const aliases = getStoreAliases(storeCode).map(a => a.toUpperCase());
      res = res.filter(c =>
        aliases.includes((c.firstStoreId || '').toUpperCase()) ||
        aliases.includes(((c as any).storeId || '').toUpperCase())
      );
    }
    if (trimmedSearch) {
      res = res.filter(c => this.matchesCustomerInMemory(c, trimmedSearch));
    }
    const dayBounds = getCalendarDayBounds(options?.dateYMD, options?.tzOffsetMinutes);
    if (dayBounds) {
      res = res.filter((c) => {
        if (!c.createdAt) return false;
        const ms = new Date(c.createdAt).getTime();
        return !Number.isNaN(ms) && ms >= dayBounds.start.getTime() && ms <= dayBounds.end.getTime();
      });
    }
    return res.slice(skip, skip + limit).map(c => ({
      ...c,
      patientId: c.customerId || (c as any).patientId || c._id,
      phone: c.mobile || (c as any).phone || '',
      storeId: c.firstStoreId || (c as any).storeId || 'NILA-TH',
    }));
  }

  async countCustomers(
    storeCode?: string,
    search?: string,
    options?: { dateYMD?: string; tzOffsetMinutes?: number }
  ): Promise<number> {
    const trimmedSearch = (search || '').trim();
    try {
      const db = await connectToDatabase();
      if (db) {
        const query = this.buildCustomerQuery(
          storeCode,
          trimmedSearch,
          options?.dateYMD,
          options?.tzOffsetMinutes
        );
        return await (Customer as any).countDocuments(query);
      }
    } catch (e) { }

    let res = this.customers;
    if (storeCode && storeCode !== 'ALL' && !trimmedSearch) {
      const aliases = getStoreAliases(storeCode).map(a => a.toUpperCase());
      res = res.filter(c =>
        aliases.includes((c.firstStoreId || '').toUpperCase()) ||
        aliases.includes(((c as any).storeId || '').toUpperCase())
      );
    }
    if (trimmedSearch) {
      res = res.filter(c => this.matchesCustomerInMemory(c, trimmedSearch));
    }
    const dayBounds = getCalendarDayBounds(options?.dateYMD, options?.tzOffsetMinutes);
    if (dayBounds) {
      res = res.filter((c) => {
        if (!c.createdAt) return false;
        const ms = new Date(c.createdAt).getTime();
        return !Number.isNaN(ms) && ms >= dayBounds.start.getTime() && ms <= dayBounds.end.getTime();
      });
    }
    return res.length;
  }

  async searchCustomerByMobile(mobileNumber: string): Promise<ICustomer[]> {
    const cleanNumber = mobileNumber.replace(/[^0-9]/g, '');
    if (!cleanNumber) return [];

    const last10 = cleanNumber.length >= 10 ? cleanNumber.slice(-10) : cleanNumber;

    try {
      const db = await connectToDatabase();
      if (db) {
        const docs = await (Customer as any)
          .find({
            $or: [
              { mobile: { $regex: last10 } },
              { phone: { $regex: last10 } },
            ],
          })
          .select('customerId patientId name mobile phone gender area address firstStoreId storeId totalSpent visits createdAt')
          .limit(10)
          .lean();

        if (docs && docs.length > 0) {
          return docs.map((d: any) => ({
            ...d,
            _id: d._id?.toString(),
            customerId: d.customerId || d.patientId || d._id?.toString(),
            patientId: d.customerId || d.patientId || d._id?.toString(),
            phone: d.mobile || d.phone || '',
          }));
        }
      }
    } catch (e) {
      console.error('Error in searchCustomerByMobile:', e);
    }

    return this.customers
      .filter(c => (c.mobile || '').replace(/[^0-9]/g, '').includes(last10))
      .slice(0, 10);
  }

  async checkDuplicateCustomer(name: string, mobile: string): Promise<boolean> {
    const cleanMobile = mobile.replace(/[^0-9]/g, '');
    const cleanName = name.trim().toLowerCase();
    const last10 = cleanMobile.slice(-10);

    try {
      const db = await connectToDatabase();
      if (db) {
        const found = await (Customer as any)
          .findOne({
            $and: [
              { $or: [{ mobile: { $regex: last10 } }, { phone: { $regex: last10 } }] },
              { name: { $regex: `^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
            ],
          })
          .select('_id')
          .lean();

        return !!found;
      }
    } catch (e) {
      console.error('Error in checkDuplicateCustomer:', e);
    }

    return this.customers.some(
      m =>
        m.name.trim().toLowerCase() === cleanName &&
        (m.mobile || '').replace(/[^0-9]/g, '').slice(-10) === last10
    );
  }

  async generateNextCustomerId(): Promise<string> {
    let maxNum = 1000;
    const trackCid = (raw?: string) => {
      const id = String(raw || '');
      const match = id.match(/^CID-(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    };

    // Check in-memory customers & visits so deleted patient IDs are never reused
    for (const c of this.customers) {
      trackCid(c.customerId || (c as any).patientId);
    }
    for (const v of this.visits) {
      trackCid(v.patientId);
    }

    // Query MongoDB across Customer, Visit, Invoice, and Appointment so deleted patient IDs stay retired
    try {
      const db = await connectToDatabase();
      if (db) {
        const cidRegex = { $regex: '^CID-\\d+$', $options: 'i' };
        const [custDocs, visitDocs, invDocs, apptDocs] = await Promise.all([
          (Customer as any)
            .find({ $or: [{ customerId: cidRegex }, { patientId: cidRegex }] })
            .select('customerId patientId')
            .lean(),
          (Visit as any).find({ patientId: cidRegex }).select('patientId').lean(),
          (Invoice as any).find({ customerId: cidRegex }).select('customerId').lean(),
          (Appointment as any).find({ customerId: cidRegex }).select('customerId').lean(),
        ]);

        for (const d of custDocs || []) {
          trackCid(d.customerId);
          trackCid(d.patientId);
        }
        for (const v of visitDocs || []) trackCid(v.patientId);
        for (const i of invDocs || []) trackCid(i.customerId);
        for (const a of apptDocs || []) trackCid(a.customerId);
      }
    } catch (e) {
      console.error('Error querying max customerId in MongoDB:', e);
    }

    return `CID-${maxNum + 1}`;
  }

  async createCustomer(data: Partial<ICustomer>): Promise<ICustomer> {
    const cid = data.customerId || (await this.generateNextCustomerId());
    const mob = (data.mobile || (data as any).phone || '').trim();
    const rawStore = data.firstStoreId || (data as any).storeId || 'NILA-TH';
    const cleanStore = canonicalStoreCode(rawStore);

    const newCust: any = {
      customerId: cid,
      patientId: cid,
      name: (data.name || 'New Customer').trim(),
      mobile: mob,
      phone: mob,
      gender: data.gender || 'Female',
      age: data.age !== undefined && data.age !== null && !isNaN(Number(data.age)) ? Number(data.age) : undefined,
      dob: data.dob || '',
      email: (data.email || '').trim().toLowerCase(),
      area: (data.area || (data as any).address || '').trim(),
      address: (data.area || (data as any).address || '').trim(),
      allergyNotes: (data.allergyNotes || '').trim(),
      skinHairNotes: (data.skinHairNotes || '').trim(),
      notes: (data.notes || data.skinHairNotes || '').trim(),
      firstStoreId: cleanStore,
      storeId: cleanStore,
      visits: data.visits || 0,
      totalSpent: data.totalSpent || 0,
      createdAt: new Date().toISOString(),
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        let doc: any = null;
        let currentCid = cid;

        // Try up to 5 times to avoid duplicate CID key collisions
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            const { _id, ...custData } = {
              ...newCust,
              customerId: currentCid,
              patientId: currentCid,
            };
            doc = await (Customer as any).create(custData);
            break;
          } catch (createErr: any) {
            if (createErr.code === 11000 && (createErr.keyPattern?.customerId || createErr.message?.includes('customerId'))) {
              const currentNum = parseInt(currentCid.replace(/^CID-/i, ''), 10) || 1000;
              currentCid = `CID-${currentNum + 1}`;
              continue;
            }
            throw createErr;
          }
        }

        if (doc) {
          const saved = doc.toObject();
          saved._id = saved._id.toString();
          saved.patientId = saved.customerId;
          saved.phone = saved.mobile;
          saved.storeId = saved.firstStoreId;
          this.customers.unshift(saved);
          return saved;
        }
      }
    } catch (e) {
      console.error('Error creating customer in MongoDB:', e);
    }

    const fallback: ICustomer = {
      _id: `cust-${Date.now()}`,
      ...newCust,
    };
    this.customers.unshift(fallback);
    return fallback;
  }

  // Compatibility aliases for legacy patient endpoints
  async getPatients(storeCode?: string, search?: string) {
    const customers = await this.getCustomers(storeCode, search);
    return customers.map(c => ({
      ...c,
      patientId: c.customerId || (c as any).patientId || c._id,
      phone: c.mobile || (c as any).phone || '',
      storeId: c.firstStoreId || (c as any).storeId || 'NILA-TH',
    }));
  }

  async checkDuplicatePatientPhone(phone: string, storeCode?: string) {
    const res = await this.searchCustomerByMobile(phone);
    return res.length > 0 ? res[0] : null;
  }

  async createPatient(data: any) {
    return this.createCustomer({
      ...data,
      mobile: data.mobile || data.phone,
      phone: data.phone || data.mobile,
      firstStoreId: data.firstStoreId || data.storeId || 'NILA-TH',
      storeId: data.firstStoreId || data.storeId || 'NILA-TH',
    });
  }

  async deleteCustomer(
    id: string,
    options?: { purgeAll?: boolean; requesterRole?: string }
  ): Promise<{
    deleted: boolean;
    name?: string;
    customerId?: string;
    deletedCounts?: { visits: number; invoices: number; appointments: number; packages: number };
  }> {
    let targetName = '';
    let targetCid = '';
    let targetOidStr = '';
    let foundAny = false;
    const deletedCounts = { visits: 0, invoices: 0, appointments: 0, packages: 0 };
    const wantPurgeAll = Boolean(options?.purgeAll);
    const isAdmin = String(options?.requesterRole || '').toLowerCase() === 'admin';

    if (wantPurgeAll && !isAdmin) {
      throw new Error('Unauthorized: Only Admin can permanently delete all linked invoices and clinical records.');
    }

    const allowPurgeAll = wantPurgeAll && isAdmin;

    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid
          ? { $or: [{ _id: id }, { _id: new mongoose.Types.ObjectId(id) }, { customerId: id }, { patientId: id }] }
          : { $or: [{ customerId: id }, { patientId: id }] };

        const custDoc = await (Customer as any).findOne(query).lean();
        if (custDoc) {
          targetName = custDoc.name || 'Patient';
          targetOidStr = String(custDoc._id);
          targetCid = custDoc.customerId || (custDoc as any).patientId || targetOidStr;
          const idRefs = Array.from(new Set([targetCid, targetOidStr, (custDoc as any).patientId].filter(Boolean)));

          if (!allowPurgeAll) {
            // Protect financial audit trail for non-full deletes
            const paidInvoice = await (Invoice as any)
              .findOne({ customerId: { $in: idRefs }, status: 'Paid' })
              .select('invoiceNo')
              .lean();
            if (paidInvoice) {
              throw new Error(
                `Cannot delete "${targetName}" because paid invoice (${paidInvoice.invoiceNo}) exists. Admin can use "Delete All (Incl. Invoices)" to remove all linked records.`
              );
            }
          }

          foundAny = true;

          if (allowPurgeAll) {
            // Collect any R2 clinical images attached to visits before deleting DB records
            const visitsToPurge = await (Visit as any)
              .find({ patientId: { $in: idRefs } })
              .select('clinicalImages prescriptionImage')
              .lean();
            const imageUrls = (visitsToPurge || []).flatMap((v: any) => {
              const urls: string[] = [];
              if (Array.isArray(v.clinicalImages)) {
                for (const img of v.clinicalImages) {
                  if (img?.url) urls.push(img.url);
                }
              }
              if (v.prescriptionImage) urls.push(v.prescriptionImage);
              return urls;
            });
            if (imageUrls.length > 0) {
              await deleteMultipleFromR2(imageUrls).catch((err) =>
                console.warn('Non-blocking R2 cleanup failure during admin full patient delete:', err)
              );
            }

            const [visDel, invDel, apptDel, pkgDel] = await Promise.all([
              (Visit as any).deleteMany({ patientId: { $in: idRefs } }),
              (Invoice as any).deleteMany({ customerId: { $in: idRefs } }),
              (Appointment as any).deleteMany({ customerId: { $in: idRefs } }),
              (CustomerPackage as any).deleteMany({ customerId: { $in: idRefs } }),
            ]);
            deletedCounts.visits = visDel?.deletedCount || 0;
            deletedCounts.invoices = invDel?.deletedCount || 0;
            deletedCounts.appointments = apptDel?.deletedCount || 0;
            deletedCounts.packages = pkgDel?.deletedCount || 0;
          } else {
            // Clean up active/waiting (non-completed) queue entries for this deleted entry without erasing Done clinical history
            const visDel = await (Visit as any).deleteMany({
              patientId: { $in: idRefs },
              status: { $ne: 'Done' },
            });
            deletedCounts.visits = visDel?.deletedCount || 0;
          }

          await (Customer as any).deleteOne({ _id: custDoc._id });
        }
      }
    } catch (e: any) {
      if (e?.message?.includes('Cannot delete') || e?.message?.includes('Unauthorized')) {
        throw e;
      }
      console.error('deleteCustomer DB error:', e);
    }

    // Sync in-memory arrays (offline fallback + cache consistency)
    const memIdx = this.customers.findIndex(
      (c) => String(c._id) === String(id) || c.customerId === id || (c as any).patientId === id
    );
    if (memIdx !== -1) {
      const memCust = this.customers[memIdx];
      const cidToCheck = targetCid || memCust.customerId;
      if (!allowPurgeAll) {
        const hasPaidMemInv = this.invoices.some((inv) => inv.customerId === cidToCheck && inv.status === 'Paid');
        if (hasPaidMemInv) {
          throw new Error(`Cannot delete "${memCust.name}" because paid billing records exist.`);
        }
      }
      targetName = targetName || memCust.name;
      targetCid = targetCid || cidToCheck;
      this.customers.splice(memIdx, 1);
      foundAny = true;
    }

    const memRefs = new Set([targetCid, targetOidStr, id].filter(Boolean));
    if (memRefs.size > 0) {
      if (allowPurgeAll) {
        this.visits = this.visits.filter((v) => !memRefs.has(v.patientId));
        this.invoices = this.invoices.filter((inv) => !memRefs.has(inv.customerId || ''));
        this.appointments = this.appointments.filter((a) => !memRefs.has(a.customerId || ''));
        this.customerPackages = this.customerPackages.filter((cp) => !memRefs.has(cp.customerId));
      } else if (targetCid) {
        this.visits = this.visits.filter((v) => !(v.patientId === targetCid && v.status !== 'Done'));
      }
    }

    if (!foundAny) {
      throw new Error('Patient record not found');
    }

    return { deleted: true, name: targetName, customerId: targetCid, deletedCounts };
  }

  async deletePatient(id: string, options?: { purgeAll?: boolean; requesterRole?: string }) {
    return this.deleteCustomer(id, options);
  }

  // ================= PACKAGES MASTER & SITTINGS (M4 - Phase 2) =================
  async getPackages(storeCode?: string): Promise<IPackageMaster[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = { isActive: true };
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode);
          query.$or = [{ availableStores: 'ALL' }, { availableStores: { $in: aliases } }];
        }
        const docs = await (PackageMaster as any).find(query).sort({ price: 1 }).lean();
        return (docs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
      }
    } catch (e) {
      console.error('Error fetching packages from MongoDB:', e);
    }

    if (!storeCode || storeCode === 'ALL') return this.packages.filter(p => p.isActive);
    const aliases = getStoreAliases(storeCode).map(a => a.toUpperCase());
    return this.packages.filter(
      p => p.isActive && (p.availableStores.includes('ALL') || p.availableStores.some(s => aliases.includes(s.toUpperCase())))
    );
  }

  async getPackageById(id: string): Promise<IPackageMaster | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        if (!mongoose.isValidObjectId(id)) return null;
        const doc = await (PackageMaster as any).findById(id).lean();
        return doc ? ({ ...doc, _id: doc._id?.toString() } as any) : null;
      }
    } catch (e) { }
    return this.packages.find(p => p._id === id) || null;
  }

  async createPackage(data: Partial<IPackageMaster>): Promise<IPackageMaster> {
    const totalSittings = data.totalSittings || (data.services || []).reduce((acc, s) => acc + (s.count || 0), 0) || 1;
    const price = data.price || 0;
    const valuePerSitting = data.valuePerSitting || Math.round(price / totalSittings);

    const newPkg: IPackageMaster = {
      _id: `pkg-${Date.now()}`,
      name: data.name || 'Treatment Package',
      type: data.type || 'Fixed',
      services: data.services || [],
      products: data.products || [],
      totalSittings,
      price,
      valuePerSitting,
      validityDays: data.validityDays || 180,
      availableStores: data.availableStores && data.availableStores.length > 0 ? data.availableStores : ['ALL'],
      isActive: true,
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...pkgData } = newPkg;
        const doc = await (PackageMaster as any).create(pkgData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        return saved;
      }
    } catch (e) {
      console.error('Failed to persist package in MongoDB:', e);
    }

    this.packages.push(newPkg);
    return newPkg;
  }

  async updatePackage(id: string, updates: Partial<IPackageMaster>): Promise<IPackageMaster | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        if (!mongoose.isValidObjectId(id)) return null;
        const doc = await (PackageMaster as any).findByIdAndUpdate(id, updates, { new: true }).lean();
        return doc ? ({ ...doc, _id: doc._id?.toString() } as any) : null;
      }
    } catch (e) { }

    const idx = this.packages.findIndex(p => p._id === id);
    if (idx !== -1) {
      this.packages[idx] = { ...this.packages[idx], ...updates };
      return this.packages[idx];
    }
    return null;
  }

  async deletePackage(id: string): Promise<boolean> {
    return this.deleteDocById(PackageMaster as any, id, this.packages);
  }

  // ================= CUSTOMER PACKAGES & REDEMPTIONS (M4 - Phase 2) =================
  async getCustomerPackages(customerId: string): Promise<ICustomerPackage[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const docs = await (CustomerPackage as any).find({ customerId }).sort({ createdAt: -1 }).lean();
        return (docs || []) as any;
      }
    } catch (e) { }

    return this.customerPackages.filter(cp => cp.customerId === customerId);
  }

  async sellCustomerPackage(data: {
    customerId: string;
    packageId: string;
    storeSold: string;
    invoiceNo: string;
  }): Promise<ICustomerPackage | null> {
    const pkg = await this.getPackageById(data.packageId);
    if (!pkg) return null;

    const expiryDate = new Date(Date.now() + (pkg.validityDays || 180) * 86400000).toISOString().split('T')[0];
    const servicesRemaining = (pkg.services || []).map(s => ({
      serviceName: s.serviceName,
      totalCount: s.count,
      usedCount: 0,
      remainingCount: s.count,
    }));

    const newCustPkg: ICustomerPackage = {
      _id: `cpkg-${Date.now()}`,
      customerId: data.customerId,
      packageId: data.packageId,
      packageName: pkg.name,
      storeSold: data.storeSold.toUpperCase(),
      purchaseInvoiceNo: data.invoiceNo,
      servicesRemaining,
      totalSittings: pkg.totalSittings,
      usedSittings: 0,
      remainingSittings: pkg.totalSittings,
      validityExpiryDate: expiryDate,
      status: 'Active',
      adjustmentHistory: [],
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...custPkgData } = newCustPkg;
        const doc = await (CustomerPackage as any).create(custPkgData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.customerPackages.unshift(saved);
        return saved;
      }
    } catch (e) {
      console.error('Failed to persist customer package in MongoDB:', e);
    }

    this.customerPackages.unshift(newCustPkg);
    return newCustPkg;
  }

  async redeemPackageSitting(
    customerPackageId: string,
    serviceName: string,
    redeemStore: string
  ): Promise<{ success: boolean; message: string; package?: ICustomerPackage }> {
    const settings = await this.getSettings();
    let pkg: ICustomerPackage | undefined;

    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (CustomerPackage as any).findById(customerPackageId);
        if (doc) pkg = doc.toObject();
      }
    } catch (e) { }

    if (!pkg) {
      pkg = this.customerPackages.find(cp => cp._id === customerPackageId);
    }

    if (!pkg) {
      return { success: false, message: 'Customer package not found' };
    }

    if (pkg.status !== 'Active') {
      return { success: false, message: `Package is currently ${pkg.status}` };
    }

    if (pkg.remainingSittings <= 0) {
      return { success: false, message: 'No remaining sittings available in this package' };
    }

    // Cross-store check (BRD rule: packageUseInOtherStores)
    if (!settings.packageUseInOtherStores && pkg.storeSold.toUpperCase() !== redeemStore.toUpperCase()) {
      return {
        success: false,
        message: `Package was purchased at ${pkg.storeSold} and cannot be redeemed at ${redeemStore} per clinic policy.`,
      };
    }

    // Deduct sitting
    pkg.usedSittings = (pkg.usedSittings || 0) + 1;
    pkg.remainingSittings = pkg.totalSittings - pkg.usedSittings;
    if (pkg.remainingSittings <= 0) {
      pkg.status = 'Completed';
    }

    // Deduct specific service if found
    if (pkg.servicesRemaining && pkg.servicesRemaining.length > 0) {
      const cleanTarget = (serviceName || '')
        .replace(/\s*\(From Package:.*$/i, '')
        .replace(/\)$/, '')
        .trim()
        .toLowerCase();

      // 1. Exact match (trimmed, case-insensitive)
      let sItem = pkg.servicesRemaining.find(
        s => s.serviceName.trim().toLowerCase() === cleanTarget && s.remainingCount > 0
      );

      // 2. Substring match
      if (!sItem && cleanTarget) {
        sItem = pkg.servicesRemaining.find(
          s => (cleanTarget.includes(s.serviceName.toLowerCase()) || s.serviceName.toLowerCase().includes(cleanTarget)) && s.remainingCount > 0
        );
      }

      // 3. Fallback: if only 1 service in package has remaining balance, use it
      if (!sItem) {
        const remainingList = pkg.servicesRemaining.filter(s => s.remainingCount > 0);
        if (remainingList.length === 1) {
          sItem = remainingList[0];
        }
      }

      if (sItem) {
        sItem.usedCount = (sItem.usedCount || 0) + 1;
        sItem.remainingCount = Math.max(0, sItem.remainingCount - 1);
      }
    }

    try {
      const db = await connectToDatabase();
      if (db) {
        await (CustomerPackage as any).findByIdAndUpdate(
          customerPackageId,
          {
            $set: {
              usedSittings: pkg.usedSittings,
              remainingSittings: pkg.remainingSittings,
              status: pkg.status,
              servicesRemaining: pkg.servicesRemaining,
            }
          },
          { new: true }
        );
      }
    } catch (e) {
      console.error('Error updating CustomerPackage in DB:', e);
    }

    const idx = this.customerPackages.findIndex(cp => cp._id === customerPackageId);
    if (idx !== -1) {
      this.customerPackages[idx] = pkg;
    }

    return {
      success: true,
      message: `Sitting deducted. ${pkg.remainingSittings} sittings remaining.`,
      package: pkg,
    };
  }

  async adjustCustomerPackage(
    customerPackageId: string,
    deltaSittings: number,
    newExpiryDate?: string,
    reason: string = 'Admin Manual Adjustment',
    byUser: string = 'Admin'
  ): Promise<ICustomerPackage | null> {
    let pkg = this.customerPackages.find(cp => cp._id === customerPackageId);
    if (!pkg) return null;

    pkg.totalSittings += deltaSittings;
    pkg.remainingSittings = pkg.totalSittings - pkg.usedSittings;
    if (pkg.remainingSittings > 0 && pkg.status === 'Completed') {
      pkg.status = 'Active';
    }
    if (newExpiryDate) {
      pkg.validityExpiryDate = newExpiryDate;
    }
    pkg.adjustmentHistory = pkg.adjustmentHistory || [];
    pkg.adjustmentHistory.push({
      action: deltaSittings >= 0 ? `Added ${deltaSittings} sittings` : `Deducted ${Math.abs(deltaSittings)} sittings`,
      reason,
      date: new Date().toISOString(),
      byUser,
    });

    try {
      const db = await connectToDatabase();
      if (db) {
        await (CustomerPackage as any).findByIdAndUpdate(customerPackageId, pkg);
      }
    } catch (e) { }

    return pkg;
  }

  // ================= APPOINTMENTS & CALENDAR (M6 - Phase 2) =================
  async getAppointments(storeCode?: string, date?: string, staffId?: string): Promise<IAppointment[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        // Enforce clean state by removing mock dummy appointments from database
        await (Appointment as any).deleteMany({
          $or: [
            { appointmentId: { $in: ['APP-1001', 'APP-1002', 'APP-1003', 'APP-1004', 'APP-1005'] } },
            { customerName: { $in: ['Priya Sharma', 'Deepa Lakshmi', 'Sangeetha Mohan', 'Karthik Subramanian', 'Meena Kumari'] } },
            { isDummyData: true },
          ],
        });

        const query: any = {};
        if (storeCode && storeCode !== 'ALL') {
          query.storeId = { $in: getStoreAliases(storeCode) };
        }
        if (date) query.date = date;
        if (staffId && staffId !== 'ALL') {
          query.$or = [{ staffId }, { doctorId: staffId }, { staffName: staffId }, { stylistName: staffId }];
        }
        const docs = await (Appointment as any).find(query).sort({ startTime: 1, createdAt: -1 }).lean();
        if (docs && docs.length > 0) {
          return docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
        }
        return [];
      }
    } catch (e) { }

    let res = this.appointments;
    if (storeCode && storeCode !== 'ALL') {
      res = res.filter(
        a =>
          a.storeId.toUpperCase() === storeCode.toUpperCase() ||
          a.storeId.toUpperCase() === storeCode.replace('NILA-', '')
      );
    }
    if (date) {
      res = res.filter(a => a.date === date);
    }
    if (staffId && staffId !== 'ALL') {
      res = res.filter(
        a =>
          a.staffId === staffId ||
          a.doctorId === staffId ||
          a.staffName === staffId ||
          a.stylistName === staffId
      );
    }
    return res;
  }

  async checkDoubleBooking(
    date: string,
    startTime: string,
    durationMins: number,
    staffNameOrId: string,
    excludeId?: string
  ): Promise<{ hasConflict: boolean; conflictingAppt?: IAppointment }> {
    const appts = await this.getAppointments('ALL', date);
    const parseTime = (t: string) => {
      const parts = t.trim().match(/(\d+):(\d+)\s*(AM|PM)?/i);
      if (!parts) return 0;
      let h = parseInt(parts[1], 10);
      const m = parseInt(parts[2], 10);
      const ampm = (parts[3] || '').toUpperCase();
      if (ampm === 'PM' && h < 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    };

    const targetStart = parseTime(startTime);
    const targetEnd = targetStart + durationMins;

    for (const a of appts) {
      if (excludeId && (a._id === excludeId || a.appointmentId === excludeId)) continue;
      if (a.status === 'Cancelled' || a.status === 'Completed' || a.status === 'No-show') continue;

      const matchesStaff =
        a.staffId === staffNameOrId ||
        a.doctorId === staffNameOrId ||
        a.staffName?.toLowerCase() === staffNameOrId.toLowerCase() ||
        a.stylistName?.toLowerCase() === staffNameOrId.toLowerCase();

      if (matchesStaff) {
        const apptStart = parseTime(a.startTime || a.time || '10:00 AM');
        const apptEnd = apptStart + (a.durationMins || 30);
        // Overlap condition
        if (Math.max(targetStart, apptStart) < Math.min(targetEnd, apptEnd)) {
          return { hasConflict: true, conflictingAppt: a };
        }
      }
    }
    return { hasConflict: false };
  }

  async createAppointment(data: Partial<IAppointment>): Promise<IAppointment> {
    const apptUnique = data.appointmentId || `APP-${Date.now().toString().slice(-6)}`;
    const newAppt: IAppointment = {
      _id: `appt-${Date.now()}`,
      appointmentId: apptUnique,
      customerId: data.customerId,
      customerName: data.customerName || 'Client',
      customerPhone: data.customerPhone || '',
      serviceName: data.serviceName || 'Consultation',
      serviceId: data.serviceId,
      staffName: data.staffName || data.doctorName || data.stylistName || 'Specialist',
      staffId: data.staffId,
      doctorId: data.doctorId,
      doctorName: data.doctorName,
      stylistName: data.staffName || data.doctorName || data.stylistName,
      storeId: (data.storeId || 'NILA-TH').toUpperCase(),
      date: data.date || new Date().toISOString().split('T')[0],
      startTime: data.startTime || data.time || '10:00 AM',
      durationMins: data.durationMins || 15,
      status: data.status || 'Booked',
      cancelReason: data.cancelReason,
      notes: data.notes || '',
      amount: data.amount || 0,
      createdAt: new Date().toISOString(),
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...apptData } = newAppt;
        const doc = await (Appointment as any).create(apptData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.appointments.unshift(saved);
        return saved;
      }
    } catch (e) {
      console.error('Failed to persist appointment in MongoDB:', e);
    }

    this.appointments.unshift(newAppt);
    return newAppt;
  }

  async updateAppointment(id: string, updates: Partial<IAppointment>): Promise<IAppointment | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid ? { $or: [{ _id: id }, { appointmentId: id }] } : { appointmentId: id };
        const doc = await (Appointment as any).findOneAndUpdate(query, { $set: updates }, { new: true }).lean();
        if (doc) {
          doc._id = doc._id?.toString();
          const idx = this.appointments.findIndex(a => a._id === id || a.appointmentId === id);
          if (idx !== -1) this.appointments[idx] = { ...this.appointments[idx], ...doc };
          return doc as any;
        }
      }
    } catch (e) { }

    const idx = this.appointments.findIndex(a => a._id === id || a.appointmentId === id);
    if (idx !== -1) {
      this.appointments[idx] = { ...this.appointments[idx], ...updates };
      return this.appointments[idx];
    }
    return null;
  }

  async deleteAppointment(id: string): Promise<boolean> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        await (Appointment as any).deleteMany({
          $or: [
            ...(isValidOid ? [{ _id: id }] : []),
            { appointmentId: id },
          ],
        });
      }
    } catch (e) { }
    this.appointments = this.appointments.filter(a => a._id !== id && a.appointmentId !== id);
    return true;
  }

  async clearAllAppointments(): Promise<boolean> {
    try {
      const db = await connectToDatabase();
      if (db) {
        await (Appointment as any).deleteMany({});
        await (Visit as any).deleteMany({});
      }
    } catch (e) { }
    this.appointments = [];
    this.visits = [];
    return true;
  }

  // Appointment Check-in (Pushes patient to Doctor's Consultation Queue)
  async checkInAppointment(appointmentId: string): Promise<{ appointment: IAppointment; visit?: IVisit }> {
    const appt = await this.updateAppointment(appointmentId, { status: 'Arrived' });
    if (!appt) throw new Error('Appointment not found');

    let visit: IVisit | undefined;
    // If the appointment is with a doctor or consultation service, push to Visit queue
    const isDoctor = appt.doctorId || (appt.serviceName && appt.serviceName.toLowerCase().includes('consultation'));
    if (isDoctor) {
      visit = await this.createVisit({
        patientId: appt.customerId || `cust-${Date.now()}`,
        patientName: appt.customerName,
        patientPhone: appt.customerPhone,
        storeId: appt.storeId,
        doctorId: appt.doctorId || 'user-doc-1',
        doctorName: appt.doctorName || appt.staffName || 'Dr. Anitha Ramachandran',
        status: 'Waiting',
      });
    }

    return { appointment: appt, visit };
  }

  // ================= DOCTOR CLINICAL PANEL & VISITS (M7 - Phase 2) =================
  async getVisits(
    storeCode?: string,
    doctorId?: string,
    status?: string,
    options?: {
      todayYMD?: string;
      tzOffsetMinutes?: number;
      unbilledOnly?: boolean;
      unreadOnly?: boolean;
      summaryOnly?: boolean;
      limit?: number;
    }
  ): Promise<IVisit[]> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = {};
        const andClauses: any[] = [];
        if (storeCode && storeCode !== 'ALL') {
          query.storeId = { $in: getStoreAliases(storeCode) };
        }
        if (doctorId) {
          const docIdTrim = String(doctorId).trim();
          const docIds = [docIdTrim];
          const docNames: string[] = [];

          // Fast-path known doctor aliases without extra DB roundtrip
          if (docIdTrim === 'user-doc-1' || docIdTrim.toLowerCase().includes('anitha')) {
            docIds.push('user-doc-1', '6afaf14cb00b4600f4042892', '6afaf14db00b4600f4042897', '6b0296ec8be796595c91e0b2');
            docNames.push('Dr. Anitha Ramachandran', 'Anitha R.', 'Anitha');
          } else if (docIdTrim === 'user-doc-2' || docIdTrim.toLowerCase().includes('rajesh')) {
            docIds.push('user-doc-2');
            docNames.push('Dr. Rajesh Varma', 'Rajesh Varma', 'Rajesh');
          } else if (docIdTrim === 'user-doc-3' || docIdTrim.toLowerCase().includes('priya')) {
            docIds.push('user-doc-3');
            docNames.push('Dr. Priya Dharshini', 'Priya Dharshini', 'Priya');
          } else {
            try {
              const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(docIdTrim) : false;
              const [docUser, docStaff] = await Promise.all([
                (User as any).findOne({
                  $or: [
                    ...(isValidOid ? [{ _id: docIdTrim }] : []),
                    { email: docIdTrim },
                    { name: docIdTrim },
                    { username: docIdTrim },
                  ],
                }).select('_id email name').lean(),
                (Staff as any).findOne({
                  $or: [
                    ...(isValidOid ? [{ _id: docIdTrim }] : []),
                    { email: docIdTrim },
                    { name: docIdTrim },
                    { mobile: docIdTrim },
                  ],
                }).select('_id email name').lean(),
              ]);

              if (docUser) {
                if (docUser._id) docIds.push(docUser._id.toString());
                if (docUser.email) docIds.push(docUser.email);
                if (docUser.name) docNames.push(docUser.name);
              }
              if (docStaff) {
                if (docStaff._id) docIds.push(docStaff._id.toString());
                if (docStaff.email) docIds.push(docStaff.email);
                if (docStaff.name) docNames.push(docStaff.name);
              }
            } catch (_) {}
          }

          if (docNames.length === 0 && !mongoose.isValidObjectId(docIdTrim)) {
            docNames.push(docIdTrim);
          }
          const expandedNames = [...new Set(docNames.flatMap(n => {
            const stripped = n.replace(/^Dr\.\s*/i, '').trim();
            return [n, stripped, `Dr. ${stripped}`];
          }))];

          const nameQueries = expandedNames.flatMap(n => [
            { doctorName: { $regex: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
            { doctorId: { $regex: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } }
          ]);

          andClauses.push({
            $or: [
              { doctorId: { $in: docIds } },
              ...nameQueries,
            ],
          });
        }
        if (status) query.status = status;
        if (options?.unreadOnly) {
          query.isReadByDoctor = { $ne: true };
        }
        if (options?.unbilledOnly) {
          andClauses.push({
            $or: [{ billId: { $exists: false } }, { billId: null }, { billId: '' }],
          });
        }
        const dayBounds = getCalendarDayBounds(options?.todayYMD, options?.tzOffsetMinutes);
        if (dayBounds) {
          andClauses.push({
            $or: [
              { consultedAt: { $gte: dayBounds.start, $lte: dayBounds.end } },
              { consultedAt: { $exists: false }, createdAt: { $gte: dayBounds.start, $lte: dayBounds.end } },
              { consultedAt: null, createdAt: { $gte: dayBounds.start, $lte: dayBounds.end } },
              { consultedAt: '', createdAt: { $gte: dayBounds.start, $lte: dayBounds.end } },
            ],
          });
        }
        if (andClauses.length === 1) {
          query.$or = andClauses[0].$or;
        } else if (andClauses.length > 1) {
          query.$and = andClauses;
        }

        let dbQuery = (Visit as any).find(query).sort({ consultedAt: -1, createdAt: -1 });
        if (options?.summaryOnly) {
          dbQuery = dbQuery.select(
            'visitId consultationNumber patientId patientName patientPhone storeId doctorId doctorName status caseNotes prescriptionText prescribedProducts isReadByDoctor billId createdAt consultedAt'
          );
        }
        if (options?.limit && options.limit > 0) {
          dbQuery = dbQuery.limit(options.limit);
        }
        const docs = await dbQuery.lean();
        if (docs && docs.length > 0) {
          return docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
        }
        return [];
      }
    } catch (e) {
      console.error('getVisits error:', e);
    }

    let res = this.visits;
    if (storeCode && storeCode !== 'ALL') {
      res = res.filter(
        v =>
          v.storeId.toUpperCase() === storeCode.toUpperCase() ||
          v.storeId.toUpperCase() === storeCode.replace('NILA-', '')
      );
    }
    if (doctorId) {
      const docIdTrim = String(doctorId).toLowerCase().replace(/^dr\.\s*/i, '').trim();
      res = res.filter(v =>
        v.doctorId === doctorId ||
        (v.doctorName && v.doctorName.toLowerCase().replace(/^dr\.\s*/i, '').trim() === docIdTrim) ||
        (v.doctorId && v.doctorId.toLowerCase().replace(/^dr\.\s*/i, '').trim() === docIdTrim) ||
        (v.doctorName && v.doctorName.toLowerCase().includes(docIdTrim))
      );
    }
    if (status) {
      res = res.filter(v => v.status === status);
    }
    const dayBounds = getCalendarDayBounds(options?.todayYMD, options?.tzOffsetMinutes);
    if (dayBounds) {
      res = res.filter((v) => {
        const ts = v.consultedAt || v.createdAt;
        if (!ts) return false;
        const ms = new Date(ts).getTime();
        return !Number.isNaN(ms) && ms >= dayBounds.start.getTime() && ms <= dayBounds.end.getTime();
      });
    }
    return res;
  }

  async getVisitById(id: string): Promise<IVisit | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid ? { $or: [{ _id: id }, { visitId: id }] } : { visitId: id };
        const doc = await (Visit as any).findOne(query).lean();
        if (doc) return { ...doc, _id: doc._id?.toString() };
      }
    } catch (e) {}
    return this.visits.find(v => v._id === id || v.visitId === id) || null;
  }

  async createVisit(data: Partial<IVisit>): Promise<IVisit> {
    const visitUnique = data.visitId || `VIS-${Date.now().toString().slice(-6)}`;
    const patientId = data.patientId || `CID-${Date.now()}`;
    const patientPhone = data.patientPhone || '';

    // CR-04: Compute sequential consultationNumber (1, 2, 3...) strictly for this patient identity
    let nextConsultationNum = 1;
    const targetIdentity = { patientId, patientName: data.patientName, patientPhone };
    try {
      const db = await connectToDatabase();
      if (db) {
        const matchOr: any[] = [{ patientId }];
        if (patientPhone) matchOr.push({ patientPhone });
        const rawVisits = await (Visit as any)
          .find({ $or: matchOr })
          .select('patientId patientName patientPhone consultationNumber createdAt')
          .sort({ createdAt: 1 })
          .lean();
        const existingVisits = (rawVisits || []).filter((v: any) => isSamePatientIdentity(v, targetIdentity));
        if (existingVisits.length > 0) {
          nextConsultationNum = existingVisits.length + 1;
        }
      } else {
        const existingMem = this.visits.filter((v) => isSamePatientIdentity(v, targetIdentity));
        if (existingMem.length > 0) {
          nextConsultationNum = existingMem.length + 1;
        }
      }
    } catch (e) {
      console.error('Error computing consultationNumber:', e);
    }

    const newVisit: IVisit = {
      _id: `vis-${Date.now()}`,
      visitId: visitUnique,
      consultationNumber: data.consultationNumber || nextConsultationNum,
      patientId,
      patientName: data.patientName || 'Patient',
      patientPhone,
      storeId: (data.storeId || 'NILA-TH').toUpperCase(),
      doctorId: data.doctorId || 'user-doc-1',
      doctorName: data.doctorName || 'Dr. Anitha Ramachandran',
      status: data.status || 'Waiting',
      caseNotes: data.caseNotes || '',
      prescriptionText: data.prescriptionText || '',
      patientReview: data.patientReview || '',
      prescriptionImage: data.prescriptionImage || '',
      clinicalImages: data.clinicalImages || [],
      prescriptionHistory: [],
      isReadByDoctor: false,
      createdAt: new Date().toISOString(),
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...visitData } = newVisit;
        const doc = await (Visit as any).create(visitData);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.visits.unshift(saved);
        return saved;
      }
    } catch (e) {
      console.error('Failed to persist visit in MongoDB:', e);
    }

    this.visits.unshift(newVisit);
    return newVisit;
  }

  async updateVisit(id: string, updates: Partial<IVisit>): Promise<IVisit | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid ? { $or: [{ _id: id }, { visitId: id }] } : { visitId: id };
        const doc = await (Visit as any).findOneAndUpdate(
          query,
          updates,
          { new: true }
        ).lean();
        if (doc) {
          doc._id = doc._id?.toString();
          const idx = this.visits.findIndex(v => v._id === id || v.visitId === id);
          if (idx !== -1) this.visits[idx] = { ...this.visits[idx], ...doc };
          return doc as any;
        }
      }
    } catch (e) { }

    const idx = this.visits.findIndex(v => v._id === id || v.visitId === id);
    if (idx !== -1) {
      this.visits[idx] = { ...this.visits[idx], ...updates };
      return this.visits[idx];
    }
    return null;
  }

  async deleteVisit(id: string): Promise<{ deleted: boolean; patientName?: string }> {
    let found = false;
    let patientName = '';
    const imagesToDelete: Array<string | undefined> = [];
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId ? mongoose.isValidObjectId(id) : false;
        const query = isValidOid ? { $or: [{ _id: id }, { visitId: id }] } : { visitId: id };
        const visitDoc = await (Visit as any).findOne(query).lean();
        if (visitDoc) {
          if (visitDoc.status === 'Done' || visitDoc.billId) {
            throw new Error('Completed or billed consultation entries cannot be deleted from queue.');
          }
          patientName = visitDoc.patientName || '';
          if (visitDoc.prescriptionImage) imagesToDelete.push(visitDoc.prescriptionImage);
          if (Array.isArray(visitDoc.clinicalImages)) {
            for (const img of visitDoc.clinicalImages) {
              if (img?.url) imagesToDelete.push(img.url);
            }
          }
          await (Visit as any).deleteOne({ _id: visitDoc._id });
          found = true;
        }
      }
    } catch (e: any) {
      if (e?.message?.includes('cannot be deleted')) throw e;
      console.error('deleteVisit DB error:', e);
    }

    const memIdx = this.visits.findIndex((v) => String(v._id) === String(id) || v.visitId === id);
    if (memIdx !== -1) {
      const memVisit = this.visits[memIdx];
      if (memVisit.status === 'Done' || memVisit.billId) {
        throw new Error('Completed or billed consultation entries cannot be deleted from queue.');
      }
      patientName = patientName || memVisit.patientName;
      if (memVisit.prescriptionImage) imagesToDelete.push(memVisit.prescriptionImage);
      if (Array.isArray(memVisit.clinicalImages)) {
        for (const img of memVisit.clinicalImages) {
          if (img?.url) imagesToDelete.push(img.url);
        }
      }
      this.visits.splice(memIdx, 1);
      found = true;
    }

    if (!found) {
      throw new Error('Queue entry not found');
    }

    if (imagesToDelete.length > 0) {
      await deleteMultipleFromR2(imagesToDelete);
    }

    return { deleted: true, patientName };
  }

  // Consultation completion workflow:
  // Auto-creates an UNPAID bill in Quick Sale POS with Doctor Consultation Fee (FR-18, BR-02, NFR-06, BUG-01)
  async autoCreateBillForVisit(visitId: string, consultationFee: number = 0): Promise<IInvoice | null> {
    const visits = await this.getVisits();
    const visit = visits.find(v => v._id === visitId || v.visitId === visitId);
    if (!visit) return null;

    if (visit.billId) {
      // Never Twice Rule (NFR-06): Consultation bills are created only once per visit
      const existing = await this.getInvoiceById(visit.billId);
      if (existing) return existing;
    }

    const targetStore = visit.storeId.toUpperCase();
    const invoiceNo = await this.getNextInvoiceNumber(targetStore);

    const items = [
      {
        type: 'service' as const,
        itemId: 'svc-5',
        name: `Doctor Consultation (${visit.doctorName})`,
        staffName: visit.doctorName,
        quantity: 1,
        price: consultationFee,
        discountPercent: 0,
        total: consultationFee,
      },
    ];

    const newBill = await this.createQuickSaleInvoice({
      invoiceNo,
      storeId: targetStore,
      customerId: visit.patientId,
      customerName: visit.patientName,
      customerMobile: visit.patientPhone,
      customerPhone: visit.patientPhone,
      date: getLocalDateString(),
      items,
      subtotal: consultationFee,
      discount: 0,
      tax: 0,
      grandTotal: consultationFee,
      payableAmount: consultationFee,
      payments: [],
      paidAmount: 0,
      changeAmount: 0,
      paymentMethod: 'Unpaid',
      status: 'Unpaid',
      staffName: visit.doctorName,
      visitId: visit.visitId,
      remarks: `Consultation with ${visit.doctorName}. Case notes recorded.`,
    });

    await this.updateVisit(visit.visitId, { billId: newBill.invoiceNo, status: 'Done' });

    // Also update any matching appointment for this patient/date to Completed
    const today = new Date().toISOString().split('T')[0];
    const appts = await this.getAppointments(targetStore, today);
    const matchingAppt = appts.find(
      a => a.customerPhone === visit.patientPhone || a.customerName === visit.patientName
    );
    if (matchingAppt) {
      await this.updateAppointment(matchingAppt._id || matchingAppt.appointmentId!, { status: 'Completed' });
    }

    return newBill;
  }

  // ================= QUICK SALE & INVOICING (M5) =================
  async getInvoices(
    storeCode?: string,
    status?: string,
    options?: { limit?: number; page?: number; skip?: number; selectFields?: string }
  ): Promise<IInvoice[]> {
    const limit = options?.limit ?? 50;
    const page = options?.page ?? 1;
    const skip = options?.skip ?? (page - 1) * limit;

    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = {};
        if (storeCode && storeCode !== 'ALL') {
          query.storeId = { $in: getStoreAliases(storeCode) };
        }
        if (status) query.status = status;

        const projection = options?.selectFields || 'invoiceNo storeId customerId customerName customerMobile customerPhone date items subtotal discount tax gstEnabled gstMode gstRate taxableAmount cgstRate cgstAmount sgstRate sgstAmount igstRate igstAmount grandTotal payableAmount paidAmount balanceAmount payments changeAmount tipAmount tipStaffName rowDiscountTotal billDiscountType billDiscountValue paymentMethod status staffName visitId remarks createdAt paidAt';

        const docs = await (Invoice as any)
          .find(query)
          .select(projection)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean();

        if (docs) {
          return docs.map((d: any) => ({ ...d, _id: d._id?.toString() }));
        }
        return [];
      }
    } catch (e) { }

    let res = this.invoices;
    if (storeCode && storeCode !== 'ALL') {
      res = res.filter(
        inv =>
          inv.storeId.toUpperCase() === storeCode.toUpperCase() ||
          inv.storeId.toUpperCase() === storeCode.replace('NILA-', '')
      );
    }
    if (status) {
      res = res.filter(inv => inv.status === status);
    }
    return res.slice(skip, skip + limit);
  }

  // Customer Bill & Visit Activity summary across all branches (POS Bill Activity modal + stats strip)
  async getCustomerActivity(customerId?: string, mobile?: string): Promise<{
    totalVisits: number;
    lastVisitDate: string | null;
    totalRevenue: number;
    unpaidTotal: number;
    invoices: IInvoice[];
    visits: IVisit[];
  }> {
    const cleanCid = (customerId || '').trim();
    const digits = (mobile || '').replace(/[^0-9]/g, '');
    const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

    let invDocs: IInvoice[] = [];
    let visitDocs: IVisit[] = [];
    let custRecord: ICustomer | null = null;

    try {
      const db = await connectToDatabase();
      if (db) {
        const invOr: any[] = [];
        const visitOr: any[] = [];
        const custOr: any[] = [];

        if (cleanCid) {
          invOr.push({ customerId: cleanCid });
          visitOr.push({ patientId: cleanCid });
          custOr.push({ customerId: cleanCid }, { patientId: cleanCid });
          if (mongoose.isValidObjectId && mongoose.isValidObjectId(cleanCid)) {
            custOr.push({ _id: cleanCid });
          }
        }
        if (last10.length >= 5) {
          invOr.push({ customerMobile: { $regex: last10 } }, { customerPhone: { $regex: last10 } });
          visitOr.push({ patientPhone: { $regex: last10 } });
          custOr.push({ mobile: { $regex: last10 } }, { phone: { $regex: last10 } });
        }

        if (invOr.length > 0) {
          const [rawInv, rawVis, rawCust] = await Promise.all([
            (Invoice as any)
              .find({ $or: invOr, status: { $ne: 'Cancelled' } })
              .sort({ createdAt: -1 })
              .lean(),
            (Visit as any)
              .find({ $or: visitOr })
              .select('visitId consultationNumber patientId patientName patientPhone storeId doctorId doctorName status caseNotes billId createdAt consultedAt')
              .sort({ createdAt: -1 })
              .lean(),
            custOr.length > 0 ? (Customer as any).findOne({ $or: custOr }).lean() : Promise.resolve(null),
          ]);
          invDocs = (rawInv || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
          visitDocs = (rawVis || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
          custRecord = rawCust ? ({ ...rawCust, _id: rawCust._id?.toString() } as any) : null;
        }
      } else {
        throw new Error('offline');
      }
    } catch {
      const matchPhone = (p?: string) => {
        if (!last10 || !p) return false;
        return p.replace(/[^0-9]/g, '').includes(last10);
      };
      invDocs = this.invoices
        .filter(
          (inv) =>
            inv.status !== 'Cancelled' &&
            ((cleanCid && inv.customerId === cleanCid) ||
              matchPhone(inv.customerMobile) ||
              matchPhone(inv.customerPhone))
        )
        .sort((a, b) => new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime());

      visitDocs = this.visits
        .filter((v) => (cleanCid && v.patientId === cleanCid) || matchPhone(v.patientPhone))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      custRecord =
        this.customers.find(
          (c) => (cleanCid && (c.customerId === cleanCid || c._id === cleanCid)) || matchPhone(c.mobile)
        ) || null;
    }

    const paidInvoices = invDocs.filter((inv) => inv.status === 'Paid' && !inv.isDeleted);
    const unpaidInvoices = invDocs.filter((inv) => !inv.isDeleted && getInvoiceBalance(inv) > 0);

    const totalRevenue = paidInvoices.reduce(
      (sum, inv) => sum + Number(inv.payableAmount ?? inv.grandTotal ?? inv.paidAmount ?? 0),
      0
    );
    const unpaidTotal = round2(
      invDocs.reduce((sum, inv) => sum + getInvoiceBalance(inv), 0)
    );

    // Distinct visit count combining consultation visits and standalone paid POS bills
    const distinctKeys = new Set<string>();
    for (const v of visitDocs) {
      distinctKeys.add(`v:${v.visitId || v._id}`);
    }
    for (const inv of paidInvoices) {
      if (inv.visitId && distinctKeys.has(`v:${inv.visitId}`)) continue;
      distinctKeys.add(`b:${inv.invoiceNo || inv._id}`);
    }
    const totalVisits = Math.max(distinctKeys.size, Number(custRecord?.visits || 0));

    // Latest visit timestamp across invoices & consultations
    const dateCandidates: number[] = [];
    for (const inv of invDocs) {
      const t = new Date(inv.paidAt || inv.createdAt || inv.date).getTime();
      if (!Number.isNaN(t)) dateCandidates.push(t);
    }
    for (const v of visitDocs) {
      const t = new Date(v.consultedAt || v.createdAt).getTime();
      if (!Number.isNaN(t)) dateCandidates.push(t);
    }
    const lastVisitDate =
      dateCandidates.length > 0 ? new Date(Math.max(...dateCandidates)).toISOString() : null;

    return {
      totalVisits,
      lastVisitDate,
      totalRevenue,
      unpaidTotal,
      invoices: invDocs,
      visits: visitDocs,
    };
  }

  // High-performance MongoDB Aggregation Pipeline for Dashboard Analytics
  async getReportAggregates(storeCode?: string, dateRange: string = 'today', customDate?: string) {
    const now = new Date();
    const todayStr = getLocalDateString(now);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

    try {
      const db = await connectToDatabase();
      if (db) {
        let invoiceMatch: any;
        let visitMatch: any;

        if (customDate) {
          const [y, m, d] = customDate.split('-').map(Number);
          const selectedDayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
          const selectedDayEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
          invoiceMatch = {
            $or: [
              { date: customDate },
              { createdAt: { $gte: selectedDayStart, $lte: selectedDayEnd } },
            ],
          };
          visitMatch = {
            $or: [
              { date: customDate },
              { createdAt: { $gte: selectedDayStart, $lte: selectedDayEnd } },
            ],
          };
        } else if (dateRange === 'today') {
          invoiceMatch = {
            $or: [
              { date: todayStr },
              { createdAt: { $gte: startOfToday, $lte: endOfToday } },
            ],
          };
          visitMatch = {
            $or: [
              { date: todayStr },
              { createdAt: { $gte: startOfToday, $lte: endOfToday } },
            ],
          };
        } else if (dateRange === 'week') {
          const weekStartStr = getLocalDateString(startOfWeek);
          invoiceMatch = {
            $or: [
              { date: { $gte: weekStartStr } },
              { createdAt: { $gte: startOfWeek } },
            ],
          };
          visitMatch = {
            $or: [
              { date: { $gte: weekStartStr } },
              { createdAt: { $gte: startOfWeek } },
            ],
          };
        } else if (dateRange === 'month') {
          const monthStartStr = getLocalDateString(startOfMonth);
          invoiceMatch = {
            $or: [
              { date: { $gte: monthStartStr } },
              { createdAt: { $gte: startOfMonth } },
            ],
          };
          visitMatch = {
            $or: [
              { date: { $gte: monthStartStr } },
              { createdAt: { $gte: startOfMonth } },
            ],
          };
        } else {
          invoiceMatch = {};
          visitMatch = {};
        }

        if (storeCode && storeCode !== 'ALL') {
          invoiceMatch.storeId = { $in: [storeCode.toUpperCase(), storeCode.replace('NILA-', '')] };
          visitMatch.storeId = { $in: [storeCode.toUpperCase(), storeCode.replace('NILA-', '')] };
        }

        const [invoiceAgg, visitAgg, allStores, allUsers] = await Promise.all([
          (Invoice as any).aggregate([
            { $match: invoiceMatch },
            {
              $facet: {
                totals: [
                  {
                    $group: {
                      _id: null,
                      totalBills: { $sum: 1 },
                      paidRevenue: {
                        $sum: { $cond: [{ $eq: ['$status', 'Paid'] }, '$grandTotal', 0] },
                      },
                      pendingPayments: {
                        $sum: { $cond: [{ $eq: ['$status', 'Unpaid'] }, '$grandTotal', 0] },
                      },
                      paidCount: {
                        $sum: { $cond: [{ $eq: ['$status', 'Paid'] }, 1, 0] },
                      },
                      unpaidCount: {
                        $sum: { $cond: [{ $eq: ['$status', 'Unpaid'] }, 1, 0] },
                      },
                    },
                  },
                ],
                byPaymentMode: [
                  { $match: { status: 'Paid' } },
                  {
                    $group: {
                      _id: '$paymentMethod',
                      amount: { $sum: '$grandTotal' },
                      count: { $sum: 1 },
                    },
                  },
                ],
                byStaff: [
                  { $match: { status: 'Paid' } },
                  {
                    $group: {
                      _id: '$staffName',
                      revenueCollected: { $sum: '$grandTotal' },
                      billsProcessed: { $sum: 1 },
                    },
                  },
                ],
                byStore: [
                  { $match: { status: 'Paid' } },
                  {
                    $group: {
                      _id: '$storeId',
                      revenue: { $sum: '$grandTotal' },
                      invoices: { $sum: 1 },
                    },
                  },
                ],
              },
            },
          ]),
          (Visit as any).aggregate([
            { $match: visitMatch },
            {
              $facet: {
                totalVisits: [{ $count: 'count' }],
                byDoctor: [
                  {
                    $group: {
                      _id: '$doctorName',
                      visits: { $sum: 1 },
                      completed: {
                        $sum: { $cond: [{ $eq: ['$status', 'Done'] }, 1, 0] },
                      },
                    },
                  },
                ],
                byStore: [
                  {
                    $group: {
                      _id: '$storeId',
                      patients: { $sum: 1 },
                    },
                  },
                ],
              },
            },
          ]),
          this.getStores(),
          this.getUsers(),
        ]);

        const invFacets = invoiceAgg?.[0] || {};
        const visFacets = visitAgg?.[0] || {};
        const totals = invFacets.totals?.[0] || {
          totalBills: 0,
          paidRevenue: 0,
          pendingPayments: 0,
          paidCount: 0,
          unpaidCount: 0,
        };

        const paymentModeTotals: Record<string, { amount: number; count: number }> = {
          Cash: { amount: 0, count: 0 },
          Card: { amount: 0, count: 0 },
          UPI: { amount: 0, count: 0 },
          EMI: { amount: 0, count: 0 },
        };
        (invFacets.byPaymentMode || []).forEach((pm: any) => {
          const rawMode = String(pm._id || 'Cash').trim();
          const lower = rawMode.toLowerCase();
          const mode = lower.includes('emi') ? 'EMI' : rawMode;
          if (!paymentModeTotals[mode]) {
            paymentModeTotals[mode] = { amount: 0, count: 0 };
          }
          paymentModeTotals[mode].amount += pm.amount || 0;
          paymentModeTotals[mode].count += pm.count || 0;
        });

        const staffCounts: Record<string, { name: string; billsProcessed: number; revenueCollected: number }> = {};
        (invFacets.byStaff || []).forEach((st: any) => {
          const name = st._id || 'Staff';
          staffCounts[name] = {
            name,
            billsProcessed: st.billsProcessed || 0,
            revenueCollected: st.revenueCollected || 0,
          };
        });

        const doctorCounts: Record<string, { name: string; visits: number; completed: number }> = {};
        const doctors = allUsers.filter(u => u.role === 'doctor');
        doctors.forEach(doc => {
          doctorCounts[doc.name] = { name: doc.name, visits: 0, completed: 0 };
        });
        (visFacets.byDoctor || []).forEach((doc: any) => {
          const name = doc._id || 'Doctor';
          doctorCounts[name] = {
            name,
            visits: doc.visits || 0,
            completed: doc.completed || 0,
          };
        });

        const storeBreakdown: Record<string, { storeId: string; name: string; revenue: number; invoices: number; patients: number }> = {};
        allStores.forEach(st => {
          const code = st.code.toUpperCase();
          storeBreakdown[code] = {
            storeId: code,
            name: st.name.replace('Nila Clinic - ', ''),
            revenue: 0,
            invoices: 0,
            patients: 0,
          };
        });
        (invFacets.byStore || []).forEach((s: any) => {
          const code = String(s._id || '').toUpperCase();
          if (storeBreakdown[code]) {
            storeBreakdown[code].revenue = s.revenue || 0;
            storeBreakdown[code].invoices = s.invoices || 0;
          }
        });
        (visFacets.byStore || []).forEach((s: any) => {
          const code = String(s._id || '').toUpperCase();
          if (storeBreakdown[code]) {
            storeBreakdown[code].patients = s.patients || 0;
          }
        });

        return {
          totalRevenue: totals.paidRevenue || 0,
          pendingPayments: totals.pendingPayments || 0,
          totalBillsCount: totals.totalBills || 0,
          totalPatientsCount: visFacets.totalVisits?.[0]?.count || 0,
          paidBillsCount: totals.paidCount || 0,
          unpaidBillsCount: totals.unpaidCount || 0,
          paymentModeTotals,
          doctorCounts,
          staffCounts,
          storeBreakdown,
        };
      }
    } catch (e) {
      console.error('Error in getReportAggregates, falling back to memory compute:', e);
    }

    return null;
  }

  async getInvoiceById(invoiceNoOrId: string): Promise<IInvoice | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(invoiceNoOrId);
        const query = isValidOid
          ? { $or: [{ invoiceNo: invoiceNoOrId }, { _id: invoiceNoOrId }] }
          : { invoiceNo: invoiceNoOrId };
        const doc = await (Invoice as any).findOne(query).lean();
        if (doc) return { ...doc, _id: doc._id?.toString() } as any;
      }
    } catch (e) {
      console.error('getInvoiceById error:', e);
    }

    return this.invoices.find(i => i.invoiceNo === invoiceNoOrId || i._id === invoiceNoOrId) || null;
  }

  async updateInvoice(invoiceId: string, updates: Partial<IInvoice>): Promise<IInvoice | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(invoiceId);
        const query = isValidOid
          ? { $or: [{ invoiceNo: invoiceId }, { _id: invoiceId }] }
          : { invoiceNo: invoiceId };

        // If marking as Paid, ensure payments breakdown and paidAt are properly set
        if (updates.status === 'Paid') {
          if (!updates.paidAt) updates.paidAt = new Date().toISOString();
          if (updates.paidAmount === undefined) {
            const existing = await (Invoice as any).findOne(query).lean();
            if (existing) {
              updates.paidAmount = existing.payableAmount || existing.grandTotal || 0;
            }
          }
          if (!updates.payments || updates.payments.length === 0) {
            updates.payments = [
              {
                mode: updates.paymentMethod || 'Cash',
                amount: updates.paidAmount || 0,
                type: (updates.paymentMethod || 'Cash') === 'Cash' ? 'cash' : 'non-cash',
              }
            ];
          }
        }

        const doc = await (Invoice as any).findOneAndUpdate(
          query,
          { $set: updates },
          { new: true }
        ).lean();

        if (doc) {
          const saved = { ...doc, _id: doc._id?.toString() };
          const idx = this.invoices.findIndex(i => i._id === invoiceId || i.invoiceNo === invoiceId);
          if (idx !== -1) this.invoices[idx] = { ...this.invoices[idx], ...updates };

          // Complete linked visit
          if (doc.status === 'Paid' && doc.visitId) {
            try {
              await (Visit as any).findOneAndUpdate(
                { visitId: doc.visitId },
                { $set: { status: 'Done', billId: doc.invoiceNo } }
              );
            } catch (_) {}
          }

          // Update customer visit stats
          if (doc.status === 'Paid' && doc.customerId && updates.status === 'Paid') {
            try {
              await (Customer as any).findOneAndUpdate(
                { $or: [{ customerId: doc.customerId }, { _id: doc.customerId }] },
                { $inc: { visits: 1, totalSpent: doc.grandTotal || 0 } }
              );
            } catch (_) {}
          }

          return saved as any;
        }
      }
    } catch (e) {
      console.error('updateInvoice error:', e);
    }

    const idx = this.invoices.findIndex(i => i._id === invoiceId || i.invoiceNo === invoiceId);
    if (idx !== -1) {
      this.invoices[idx] = { ...this.invoices[idx], ...updates };
      return this.invoices[idx];
    }
    return null;
  }

  async createQuickSaleInvoice(data: Partial<IInvoice>): Promise<IInvoice> {
    const targetStore = (data.storeId || 'NILA-TH').toUpperCase();
    const invoiceNo = data.invoiceNo || (await this.getNextInvoiceNumber(targetStore));

    const newInv: IInvoice = {
      _id: `inv-${Date.now()}`,
      invoiceNo,
      storeId: targetStore,
      customerId: data.customerId,
      customerName: data.customerName || 'Walk-in Client',
      customerMobile: data.customerMobile || data.customerPhone || '',
      customerPhone: data.customerMobile || data.customerPhone || '',
      date: data.date || getLocalDateString(),
      items: data.items || [],
      subtotal: data.subtotal || 0,
      rowDiscountTotal: data.rowDiscountTotal || 0,
      billDiscountType: data.billDiscountType,
      billDiscountValue: data.billDiscountValue || 0,
      discount: data.discount || 0,
      tax: data.tax || 0,
      gstEnabled: Boolean(data.gstEnabled),
      gstMode: data.gstMode,
      gstRate: data.gstRate ?? 0,
      taxableAmount: data.taxableAmount ?? 0,
      cgstRate: data.cgstRate ?? 0,
      cgstAmount: data.cgstAmount ?? 0,
      sgstRate: data.sgstRate ?? 0,
      sgstAmount: data.sgstAmount ?? 0,
      igstRate: data.igstRate ?? 0,
      igstAmount: data.igstAmount ?? 0,
      grandTotal: data.grandTotal || 0,
      tipAmount: data.tipAmount || 0,
      tipStaffName: data.tipStaffName || '',
      payableAmount: data.payableAmount || data.grandTotal || 0,
      payments: data.payments || [],
      paidAmount: data.status === 'Paid' ? (data.paidAmount ?? data.payableAmount ?? data.grandTotal ?? 0) : (data.paidAmount ?? 0),
      balanceAmount: data.balanceAmount ?? 0,
      changeAmount: data.changeAmount || 0,
      paymentMethod: data.paymentMethod || 'Cash',
      remarks: data.remarks || '',
      status: data.status || 'Paid',
      staffName: data.staffName || 'Staff',
      staffId: data.staffId,
      visitId: data.visitId,
      createdAt: new Date().toISOString(),
      paidAt: data.status === 'Paid' ? new Date().toISOString() : undefined,
    };

    // Update customer stats if customer exists
    if (data.customerId) {
      const custIdx = this.customers.findIndex(
        c => c.customerId === data.customerId || c._id === data.customerId
      );
      if (custIdx !== -1) {
        this.customers[custIdx].visits = (this.customers[custIdx].visits || 0) + 1;
        this.customers[custIdx].totalSpent = (this.customers[custIdx].totalSpent || 0) + (newInv.grandTotal || 0);
      }
    }

    // Process any package sales inside items
    if (newInv.status === 'Paid' && data.customerId) {
      for (const item of newInv.items) {
        if (item.type === 'package' && item.itemId) {
          await this.sellCustomerPackage({
            customerId: data.customerId,
            packageId: item.itemId,
            storeSold: targetStore,
            invoiceNo: newInv.invoiceNo,
          });
        }
      }
    }

    // Process package sitting redemptions inside items (FR-36)
    if (newInv.status === 'Paid') {
      for (const item of newInv.items) {
        if (item.isFromPackage && item.packageId) {
          const rawServiceName = item.packageServiceName || item.name.replace(/\s*\(From Package:.*$/i, '').trim();
          await this.redeemPackageSitting(item.packageId, rawServiceName, targetStore);
        }
      }
    }

    try {
      const db = await connectToDatabase();
      if (db) {
        const { _id, ...invData } = newInv;
        let doc: any;
        try {
          doc = await (Invoice as any).create(invData);
        } catch (createErr: any) {
          // If invoice sequence collision occurs (E11000 duplicate key), auto-heal sequence and retry
          if (createErr?.code === 11000 || createErr?.message?.includes('duplicate key error')) {
            console.warn(`Duplicate invoice ${newInv.invoiceNo} encountered. Regenerating next sequence...`);
            const freshInvoiceNo = await this.getNextInvoiceNumber(targetStore);
            newInv.invoiceNo = freshInvoiceNo;
            invData.invoiceNo = freshInvoiceNo;
            doc = await (Invoice as any).create(invData);
          } else {
            throw createErr;
          }
        }

        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.invoices.unshift(saved);

        // Update customer totalSpent and visits in MongoDB
        if (data.customerId) {
          try {
            await (Customer as any).findOneAndUpdate(
              { $or: [{ customerId: data.customerId }, { _id: data.customerId }] },
              { $inc: { visits: 1, totalSpent: newInv.grandTotal || 0 } }
            );
          } catch (custErr) {
            console.error('Error updating customer visits in DB:', custErr);
          }
        }

        return saved;
      }
    } catch (e) {
      console.error('Failed to persist invoice in MongoDB:', e);
    }

    this.invoices.unshift(newInv);
    return newInv;
  }

  async cancelInvoice(id: string, reason: string): Promise<IInvoice | null> {
    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(id);
        const query = isValidOid
          ? { $or: [{ _id: id }, { invoiceNo: id }] }
          : { invoiceNo: id };
        const doc = await (Invoice as any).findOneAndUpdate(
          query,
          { $set: { status: 'Cancelled', cancellationReason: reason } },
          { new: true }
        ).lean();
        if (doc) return { ...doc, _id: doc._id?.toString() } as any;
      }
    } catch (e) {
      console.error('cancelInvoice error:', e);
    }

    const idx = this.invoices.findIndex(i => i._id === id || i.invoiceNo === id);
    if (idx !== -1) {
      this.invoices[idx].status = 'Cancelled';
      this.invoices[idx].cancellationReason = reason;
      return this.invoices[idx];
    }
    return null;
  }

  // ================= SALES ACTIVITY (Change 1) =================
  async getSalesActivity(options: {
    storeCode?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<IInvoice[]> {
    const today = getLocalDateString();
    const fromDate = (options.fromDate || today).trim();
    const toDate = (options.toDate || fromDate).trim();
    const storeCode = options.storeCode;

    const resolveYMD = (inv: any): string => {
      if (inv.date && /^\d{4}-\d{2}-\d{2}$/.test(String(inv.date).trim())) {
        return String(inv.date).trim();
      }
      if (!inv.createdAt) return '';
      const d = new Date(inv.createdAt);
      return Number.isNaN(d.getTime()) ? '' : getLocalDateString(d);
    };

    let all: IInvoice[] = [];
    try {
      const db = await connectToDatabase();
      if (db) {
        const query: any = {
          isDeleted: { $ne: true },
          status: { $ne: 'Cancelled' },
        };
        if (storeCode && storeCode !== 'ALL') {
          query.storeId = { $in: getStoreAliases(storeCode) };
        }
        const docs = await (Invoice as any)
          .find(query)
          .sort({ createdAt: -1 })
          .limit(5000)
          .lean();
        all = (docs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
      } else {
        throw new Error('offline');
      }
    } catch {
      all = this.invoices.filter((inv) => {
        if (inv.isDeleted || inv.status === 'Cancelled') return false;
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode).map((a) => a.toUpperCase());
          return aliases.includes((inv.storeId || '').toUpperCase());
        }
        return true;
      });
    }

    return all.filter((inv) => {
      const ymd = resolveYMD(inv);
      if (!ymd) return false;
      return ymd >= fromDate && ymd <= toDate;
    });
  }

  async editSale(
    invoiceIdOrNo: string,
    payload: {
      items?: any[];
      billDiscountType?: 'value' | 'percent';
      billDiscountValue?: number;
      tax?: number;
      paidAmount?: number;
      paymentMethod?: string;
      payments?: Array<{ mode: string; amount: number; type?: 'cash' | 'non-cash' }>;
      remarks?: string;
      reason?: string;
    },
    editedBy: string
  ): Promise<IInvoice | null> {
    const existing = await this.getInvoiceById(invoiceIdOrNo);
    if (!existing || existing.isDeleted || existing.status === 'Cancelled') {
      return null;
    }

    const rawItems = Array.isArray(payload.items) && payload.items.length > 0 ? payload.items : existing.items || [];
    const sanitizedItems: any[] = [];
    for (const item of rawItems) {
      const calc = calculateLineItem(item, 100);
      if (calc.error) {
        throw new Error(`${calc.error} (Item: "${item.name}")`);
      }
      const { discountInputMode: _mode, ...restItem } = item;
      sanitizedItems.push({
        ...restItem,
        quantity: calc.quantity,
        price: calc.price,
        discountPercent: calc.discountPercent,
        discountAmount: calc.discountAmount,
        total: calc.total,
      });
    }

    const computedRowDiscountTotal = round2(
      sanitizedItems.reduce((sum, it) => sum + (Number(it.discountAmount) || 0), 0)
    );
    const computedSubtotal = round2(
      Math.max(0, sanitizedItems.reduce((sum, it) => sum + (Number(it.total) || 0), 0))
    );

    const bDiscType = payload.billDiscountType ?? existing.billDiscountType;
    const bDiscVal =
      payload.billDiscountValue !== undefined ? Number(payload.billDiscountValue) || 0 : Number(existing.billDiscountValue) || 0;
    if (bDiscVal < 0) {
      throw new Error('Bill discount cannot be negative.');
    }

    let computedDiscount = 0;
    if (bDiscType === 'percent') {
      if (bDiscVal > 100) throw new Error('Bill discount percentage cannot exceed 100%.');
      computedDiscount = round2((computedSubtotal * bDiscVal) / 100);
    } else if (bDiscType === 'value') {
      computedDiscount = round2(Math.min(computedSubtotal, bDiscVal));
    } else {
      computedDiscount = round2(Math.min(computedSubtotal, Math.max(0, Number(existing.discount) || 0)));
    }

    const taxableBase = round2(Math.max(0, computedSubtotal - computedDiscount));
    let computedTax = Number(existing.tax) || 0;
    if (payload.tax !== undefined) {
      computedTax = round2(Math.max(0, Number(payload.tax) || 0));
    } else if ((existing.tax || 0) > 0 && (existing.subtotal || 0) > 0) {
      const prevTaxable = Math.max(1, (existing.subtotal || 0) - (existing.discount || 0));
      const effectiveRate = (existing.tax || 0) / prevTaxable;
      computedTax = round2(taxableBase * effectiveRate);
    }

    const computedGrandTotal = round2(Math.max(0, taxableBase + computedTax));
    const safeTip = Math.max(0, Number(existing.tipAmount) || 0);
    const computedPayable = round2(Math.max(0, computedGrandTotal + safeTip));

    const nextPayments = Array.isArray(payload.payments) ? payload.payments : existing.payments || [];
    const nextPaidAmount =
      payload.paidAmount !== undefined
        ? round2(Math.max(0, Number(payload.paidAmount) || 0))
        : existing.paidAmount !== undefined
          ? round2(Math.min(computedPayable, Math.max(0, Number(existing.paidAmount) || 0)))
          : computedPayable;

    const auditEntry = {
      editedAt: new Date().toISOString(),
      editedBy,
      reason: payload.reason || 'Edited via Sales Activity',
      previousGrandTotal: existing.grandTotal || 0,
      newGrandTotal: computedGrandTotal,
      previousPaidAmount: existing.paidAmount || 0,
      newPaidAmount: nextPaidAmount,
    };

    const nextBalance = round2(Math.max(0, computedPayable - nextPaidAmount));
    const nextStatus = nextPaidAmount <= 0 && computedPayable > 0 ? 'Unpaid' : 'Paid';
    const updates: any = {
      items: sanitizedItems,
      subtotal: computedSubtotal,
      rowDiscountTotal: computedRowDiscountTotal,
      billDiscountType: bDiscType,
      billDiscountValue: bDiscVal,
      discount: computedDiscount,
      tax: computedTax,
      grandTotal: computedGrandTotal,
      payableAmount: computedPayable,
      paidAmount: nextPaidAmount,
      balanceAmount: nextBalance,
      payments: nextPayments,
      paymentMethod: payload.paymentMethod || nextPayments?.[0]?.mode || existing.paymentMethod || 'Cash',
      remarks: payload.remarks !== undefined ? payload.remarks : existing.remarks,
      status: nextStatus,
      editHistory: [...(existing.editHistory || []), auditEntry],
    };

    const deltaGrandTotal = round2(computedGrandTotal - (existing.grandTotal || 0));

    try {
      const db = await connectToDatabase();
      if (db) {
        const isValidOid = mongoose.isValidObjectId(invoiceIdOrNo);
        const query = isValidOid
          ? { $or: [{ _id: invoiceIdOrNo }, { invoiceNo: invoiceIdOrNo }] }
          : { invoiceNo: invoiceIdOrNo };

        const doc = await (Invoice as any).findOneAndUpdate(query, { $set: updates }, { new: true }).lean();
        if (doc) {
          if (existing.customerId && deltaGrandTotal !== 0) {
            await (Customer as any).findOneAndUpdate(
              { $or: [{ customerId: existing.customerId }, { _id: existing.customerId }] },
              { $inc: { totalSpent: deltaGrandTotal } }
            ).catch(() => {});
          }
          const saved = { ...doc, _id: doc._id?.toString() };
          const idx = this.invoices.findIndex((i) => i._id === saved._id || i.invoiceNo === saved.invoiceNo);
          if (idx !== -1) this.invoices[idx] = saved;
          return saved as IInvoice;
        }
      }
    } catch (e) {
      console.error('editSale DB error:', e);
      throw e;
    }

    const idx = this.invoices.findIndex((i) => i._id === invoiceIdOrNo || i.invoiceNo === invoiceIdOrNo);
    if (idx !== -1) {
      this.invoices[idx] = { ...this.invoices[idx], ...updates };
      return this.invoices[idx];
    }
    return null;
  }

  async softDeleteSale(
    invoiceIdOrNo: string,
    deletedBy: string,
    reason: string = 'Deleted from Sales Activity'
  ): Promise<IInvoice | null> {
    const existing = await this.getInvoiceById(invoiceIdOrNo);
    if (!existing || existing.isDeleted || existing.status === 'Cancelled') {
      return null;
    }

    const deletedAt = new Date().toISOString();
    const updates = {
      status: 'Cancelled' as const,
      isDeleted: true,
      deletedAt,
      deletedBy,
      cancellationReason: reason,
    };

    // Reverse package sittings redeemed on this invoice & mark packages sold by this invoice expired/reversed
    for (const item of existing.items || []) {
      if (item.isFromPackage && item.packageId) {
        try {
          const db = await connectToDatabase();
          if (db) {
            const pkgDoc: any = await (CustomerPackage as any).findById(item.packageId);
            if (pkgDoc) {
              pkgDoc.usedSittings = Math.max(0, (pkgDoc.usedSittings || 0) - 1);
              pkgDoc.remainingSittings = Math.min(pkgDoc.totalSittings || 0, pkgDoc.totalSittings - pkgDoc.usedSittings);
              if (pkgDoc.remainingSittings > 0 && pkgDoc.status === 'Completed') {
                pkgDoc.status = 'Active';
              }
              const targetSvc = (item.packageServiceName || item.name || '')
                .replace(/\s*\(From Package:.*$/i, '')
                .trim()
                .toLowerCase();
              const svcRow = (pkgDoc.servicesRemaining || []).find(
                (s: any) => s.serviceName?.trim().toLowerCase() === targetSvc
              );
              if (svcRow && svcRow.usedCount > 0) {
                svcRow.usedCount -= 1;
                svcRow.remainingCount = Math.min(svcRow.totalCount, svcRow.remainingCount + 1);
              }
              pkgDoc.adjustmentHistory = pkgDoc.adjustmentHistory || [];
              pkgDoc.adjustmentHistory.push({
                action: 'Restored 1 sitting (Sale Deleted)',
                reason: `${existing.invoiceNo}: ${reason}`,
                date: deletedAt,
                byUser: deletedBy,
              });
              await pkgDoc.save();
            }
          }
        } catch (pkgErr) {
          console.error('Error restoring package sitting on softDeleteSale:', pkgErr);
        }
      }
    }

    try {
      const db = await connectToDatabase();
      if (db) {
        // Mark any customer package sold directly by this invoice as Expired with audit trail
        await (CustomerPackage as any).updateMany(
          { purchaseInvoiceNo: existing.invoiceNo },
          {
            $set: { status: 'Expired' },
            $push: {
              adjustmentHistory: {
                action: 'Reversed (Sale Deleted)',
                reason: `${existing.invoiceNo}: ${reason}`,
                date: deletedAt,
                byUser: deletedBy,
              },
            },
          }
        ).catch(() => {});

        const isValidOid = mongoose.isValidObjectId(invoiceIdOrNo);
        const query = isValidOid
          ? { $or: [{ _id: invoiceIdOrNo }, { invoiceNo: invoiceIdOrNo }] }
          : { invoiceNo: invoiceIdOrNo };

        const doc = await (Invoice as any).findOneAndUpdate(query, { $set: updates }, { new: true }).lean();
        if (doc) {
          // Reverse customer visits & totalSpent safely (never delete customer)
          if (existing.customerId && existing.status === 'Paid') {
            const custDoc: any = await (Customer as any).findOne({
              $or: [{ customerId: existing.customerId }, { _id: existing.customerId }],
            });
            if (custDoc) {
              custDoc.visits = Math.max(0, (custDoc.visits || 0) - 1);
              custDoc.totalSpent = round2(Math.max(0, (custDoc.totalSpent || 0) - (existing.grandTotal || 0)));
              await custDoc.save();
            }
          }
          const saved = { ...doc, _id: doc._id?.toString() };
          const idx = this.invoices.findIndex((i) => i._id === saved._id || i.invoiceNo === saved.invoiceNo);
          if (idx !== -1) this.invoices[idx] = { ...this.invoices[idx], ...updates };
          return saved as IInvoice;
        }
      }
    } catch (e) {
      console.error('softDeleteSale DB error:', e);
      throw e;
    }

    const idx = this.invoices.findIndex((i) => i._id === invoiceIdOrNo || i.invoiceNo === invoiceIdOrNo);
    if (idx !== -1) {
      this.invoices[idx] = { ...this.invoices[idx], ...updates };
      return this.invoices[idx];
    }
    return null;
  }

  // ================= CLIENT BALANCE PAYABLE (Change 2) =================
  async getClientOutstandingBalance(customerId?: string, mobile?: string): Promise<{
    totalBalance: number;
    invoices: Array<IInvoice & { outstanding: number }>;
  }> {
    const cleanCid = (customerId || '').trim();
    const digits = (mobile || '').replace(/[^0-9]/g, '');
    const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

    if (!cleanCid && last10.length < 5) {
      return { totalBalance: 0, invoices: [] };
    }

    let invDocs: IInvoice[] = [];
    try {
      const db = await connectToDatabase();
      if (db) {
        const orClauses: any[] = [];
        if (cleanCid) orClauses.push({ customerId: cleanCid });
        if (last10.length >= 5) {
          orClauses.push({ customerMobile: { $regex: last10 } }, { customerPhone: { $regex: last10 } });
        }
        const docs = await (Invoice as any)
          .find({
            $or: orClauses,
            isDeleted: { $ne: true },
            status: { $ne: 'Cancelled' },
          })
          .sort({ date: 1, createdAt: 1 })
          .lean();
        invDocs = (docs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
      } else {
        throw new Error('offline');
      }
    } catch {
      const matchPhone = (p?: string) => Boolean(last10 && p && p.replace(/[^0-9]/g, '').includes(last10));
      invDocs = this.invoices
        .filter(
          (inv) =>
            !inv.isDeleted &&
            inv.status !== 'Cancelled' &&
            ((cleanCid && inv.customerId === cleanCid) ||
              matchPhone(inv.customerMobile) ||
              matchPhone(inv.customerPhone))
        )
        .sort((a, b) => new Date(a.createdAt || a.date).getTime() - new Date(b.createdAt || b.date).getTime());
    }

    const owingInvoices = invDocs
      .map((inv) => ({ ...inv, outstanding: getInvoiceBalance(inv) }))
      .filter((inv) => inv.outstanding > 0);

    const totalBalance = round2(owingInvoices.reduce((s, inv) => s + inv.outstanding, 0));
    return { totalBalance, invoices: owingInvoices };
  }

  async collectClientBalance(data: {
    storeId: string;
    customerId?: string;
    customerName: string;
    customerMobile: string;
    amount: number;
    paymentMode: string;
    date?: string;
    paidAt?: string;
    collectedBy: string;
    collectedByRole?: string;
    notes?: string;
  }): Promise<{ payment: IBalancePayment; remainingBalance: number }> {
    const amount = round2(Number(data.amount) || 0);
    if (amount <= 0) {
      throw new Error('Balance payment amount must be greater than ₹0.');
    }

    const { totalBalance, invoices: owingInvoices } = await this.getClientOutstandingBalance(
      data.customerId,
      data.customerMobile
    );

    if (totalBalance <= 0 || owingInvoices.length === 0) {
      throw new Error('This client has no outstanding balance to collect.');
    }
    if (amount > totalBalance + 0.01) {
      throw new Error(
        `Amount ₹${amount.toLocaleString('en-IN')} exceeds client's outstanding balance (₹${totalBalance.toLocaleString('en-IN')}).`
      );
    }

    // Allocate oldest balance first (FIFO) without altering original sale items or totals
    let remainingToAllocate = Math.min(amount, totalBalance);
    const allocations: Array<{
      invoiceNo: string;
      invoiceId?: string;
      amountSettled: number;
      previousBalance: number;
      newBalance: number;
    }> = [];

    for (const inv of owingInvoices) {
      if (remainingToAllocate <= 0) break;
      const settle = round2(Math.min(remainingToAllocate, inv.outstanding));
      if (settle <= 0) continue;
      const prevPaid = round2(Number(inv.paidAmount ?? 0));
      const newPaid = round2(prevPaid + settle);
      const newBalance = round2(Math.max(0, inv.outstanding - settle));

      allocations.push({
        invoiceNo: inv.invoiceNo,
        invoiceId: inv._id ? String(inv._id) : undefined,
        amountSettled: settle,
        previousBalance: inv.outstanding,
        newBalance,
      });

      remainingToAllocate = round2(remainingToAllocate - settle);

      try {
        const db = await connectToDatabase();
        if (db) {
          const query = inv._id && mongoose.isValidObjectId(inv._id)
            ? { _id: inv._id }
            : { invoiceNo: inv.invoiceNo };
          await (Invoice as any).findOneAndUpdate(query, {
            $set: {
              paidAmount: newPaid,
              balanceAmount: newBalance,
            },
          });
        }
      } catch (err) {
        console.error('Failed to update invoice balance in DB:', err);
      }

      const memIdx = this.invoices.findIndex((m) => m.invoiceNo === inv.invoiceNo || m._id === inv._id);
      if (memIdx !== -1) {
        this.invoices[memIdx].paidAmount = newPaid;
        this.invoices[memIdx].balanceAmount = newBalance;
      }
    }

    const now = new Date();
    const dateStr = data.date || getLocalDateString(now);
    const paidAtStr = data.paidAt || now.toISOString();
    const receiptNo = `BAL-${(data.storeId || 'NILA').toUpperCase()}-${Date.now().toString().slice(-6)}`;

    const paymentRecord: IBalancePayment = {
      receiptNo,
      storeId: (data.storeId || 'NILA-TH').toUpperCase(),
      customerId: data.customerId,
      customerName: data.customerName || 'Client',
      customerMobile: data.customerMobile || '',
      amount,
      paymentMode: data.paymentMode || 'Cash',
      date: dateStr,
      paidAt: paidAtStr,
      collectedBy: data.collectedBy || 'Staff',
      collectedByRole: data.collectedByRole || 'staff',
      notes: data.notes || '',
      allocations,
      createdAt: now.toISOString(),
    };

    try {
      const db = await connectToDatabase();
      if (db) {
        const doc = await (BalancePayment as any).create(paymentRecord);
        const saved = doc.toObject();
        saved._id = saved._id.toString();
        this.balancePayments.unshift(saved);
        return {
          payment: saved,
          remainingBalance: round2(Math.max(0, totalBalance - amount)),
        };
      }
    } catch (err) {
      console.error('Error saving BalancePayment in MongoDB:', err);
      throw err;
    }

    const fallback = { ...paymentRecord, _id: `bal-${Date.now()}` };
    this.balancePayments.unshift(fallback);
    return {
      payment: fallback,
      remainingBalance: round2(Math.max(0, totalBalance - amount)),
    };
  }

  async getSalesActivityBalanceSummary(options: {
    storeCode?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<{
    totalOutstandingBalance: number;
    balanceCollectedInRange: number;
    owingClients: Array<{ customerId?: string; name: string; mobile: string; balance: number }>;
    balancePaymentsInRange: IBalancePayment[];
  }> {
    const today = getLocalDateString();
    const fromDate = (options.fromDate || today).trim();
    const toDate = (options.toDate || fromDate).trim();
    const storeCode = options.storeCode;

    let allInvoices: IInvoice[] = [];
    let allPayments: IBalancePayment[] = [];

    try {
      const db = await connectToDatabase();
      if (db) {
        const invQuery: any = { isDeleted: { $ne: true }, status: { $ne: 'Cancelled' } };
        const payQuery: any = { date: { $gte: fromDate, $lte: toDate } };
        if (storeCode && storeCode !== 'ALL') {
          const aliases = getStoreAliases(storeCode);
          invQuery.storeId = { $in: aliases };
          payQuery.storeId = { $in: aliases };
        }
        const [invDocs, payDocs] = await Promise.all([
          (Invoice as any)
            .find(invQuery)
            .select('invoiceNo storeId customerId customerName customerMobile customerPhone payableAmount grandTotal paidAmount balanceAmount status isDeleted')
            .lean(),
          (BalancePayment as any).find(payQuery).sort({ paidAt: -1, createdAt: -1 }).lean(),
        ]);
        allInvoices = (invDocs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
        allPayments = (payDocs || []).map((d: any) => ({ ...d, _id: d._id?.toString() }));
      } else {
        throw new Error('offline');
      }
    } catch {
      const aliases = storeCode && storeCode !== 'ALL' ? getStoreAliases(storeCode).map((a) => a.toUpperCase()) : null;
      allInvoices = this.invoices.filter((inv) => {
        if (inv.isDeleted || inv.status === 'Cancelled') return false;
        if (aliases) return aliases.includes((inv.storeId || '').toUpperCase());
        return true;
      });
      allPayments = this.balancePayments.filter((p) => {
        if (aliases && !aliases.includes((p.storeId || '').toUpperCase())) return false;
        return p.date >= fromDate && p.date <= toDate;
      });
    }

    // Group unpaid balances per client (shared customerId or normalized 10-digit mobile)
    const clientMap = new Map<string, { customerId?: string; name: string; mobile: string; balance: number }>();
    let totalOutstandingBalance = 0;

    for (const inv of allInvoices) {
      const bal = getInvoiceBalance(inv);
      if (bal <= 0) continue;
      totalOutstandingBalance = round2(totalOutstandingBalance + bal);
      const mob = inv.customerMobile || inv.customerPhone || '';
      const digits = mob.replace(/[^0-9]/g, '').slice(-10);
      const key = inv.customerId ? `cid:${inv.customerId}` : digits ? `mob:${digits}` : `name:${inv.customerName}`;
      const existing = clientMap.get(key);
      if (existing) {
        existing.balance = round2(existing.balance + bal);
      } else {
        clientMap.set(key, {
          customerId: inv.customerId,
          name: inv.customerName || 'Client',
          mobile: mob || '-',
          balance: bal,
        });
      }
    }

    const owingClients = Array.from(clientMap.values()).sort((a, b) => b.balance - a.balance);
    const balanceCollectedInRange = round2(
      allPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );

    return {
      totalOutstandingBalance,
      balanceCollectedInRange,
      owingClients,
      balancePaymentsInRange: allPayments,
    };
  }
}

// Global Singleton Instance
declare global {
  var globalClinicService: ClinicService | undefined;
}

const clinicService = global.globalClinicService || new ClinicService();
if (process.env.NODE_ENV !== 'production') {
  // Re-bind prototype on HMR so newly added methods are immediately available on the cached singleton
  Object.setPrototypeOf(clinicService, ClinicService.prototype);
  global.globalClinicService = clinicService;
}

export default clinicService;
