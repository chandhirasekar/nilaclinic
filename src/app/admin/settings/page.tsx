'use client';

import React, { useState, useEffect } from 'react';
import {
  Save,
  Building2,
  Receipt,
  CreditCard,
  ShieldCheck,
  Mail,
  Sliders,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import { useSWRConfig } from 'swr';
import { IClinicSettings, IPaymentMode } from '@/types';
import { useClinic } from '@/context/ClinicContext';
import { ButtonLoader } from '@/components/ui/ButtonLoader';

export default function SettingsMasterPage() {
  const { user } = useClinic();
  const { mutate } = useSWRConfig();
  const [settings, setSettings] = useState<IClinicSettings | null>(null);
  const [paymentModes, setPaymentModes] = useState<IPaymentMode[]>([]);
  const [loading, setLoading] = useState(true);
  const [newModeName, setNewModeName] = useState('');
  const [newModeType, setNewModeType] = useState<'cash' | 'non-cash'>('non-cash');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isAddingMode, setIsAddingMode] = useState(false);
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [editSmtpPass, setEditSmtpPass] = useState(false);
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [emailStatus, setEmailStatus] = useState<{
    ok: boolean;
    message: string;
    requiresSmtpConfig?: boolean;
  } | null>(null);
  const isAdmin = user?.role === 'admin';

  const loadSettingsAndModes = async () => {
    setLoading(true);
    try {
      const [setRes, pmRes] = await Promise.all([
        fetch('/api/masters/settings'),
        fetch('/api/masters/payment-modes'),
      ]);
      const setData = await setRes.json();
      const pmData = await pmRes.json();
      if (setData.success) setSettings(setData.data);
      if (pmData.success) setPaymentModes(pmData.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettingsAndModes();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || isSavingSettings) return;

    setIsSavingSettings(true);
    try {
      const payload: IClinicSettings = {
        ...settings,
        endOfDayEmail: {
          ...settings.endOfDayEmail,
          ...(isAdmin && editSmtpPass && smtpPassInput.trim()
            ? { smtpPass: smtpPassInput.trim() }
            : {}),
        },
      };
      const res = await fetch('/api/masters/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(user?.role ? { 'x-user-role': user.role } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        if (data.data) setSettings(data.data);
        setEditSmtpPass(false);
        setSmtpPassInput('');
        mutate('/api/masters/settings');
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 2500);
      } else {
        alert(data.message || 'Failed to save settings');
      }
    } catch (err) {
      alert('Failed to save settings');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleAddPaymentMode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModeName.trim() || isAddingMode) return;

    setIsAddingMode(true);
    try {
      const res = await fetch('/api/masters/payment-modes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newModeName.trim(),
          type: newModeType,
          displayOrder: paymentModes.length + 1,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewModeName('');
        mutate('/api/masters/payment-modes');
        await loadSettingsAndModes();
      } else {
        alert(data.message || 'Failed to add payment mode');
      }
    } catch (err) {
      alert('Failed to add payment mode');
    } finally {
      setIsAddingMode(false);
    }
  };

  if (loading || !settings) {
    return <div className="p-8 text-center text-xs text-slate-400">Loading Clinic Masters & Settings...</div>;
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Clinic Settings & System Rules</h1>
          <p className="text-sm text-slate-500 mt-1 font-medium">
            Payment modes, receipt formatting, staff discount thresholds, and cross-store clinic policies.
          </p>
        </div>

        {saveSuccess && (
          <div className="flex items-center space-x-1.5 px-3.5 py-2 bg-emerald-50 text-emerald-800 rounded-xl text-sm font-bold border border-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Settings updated successfully!</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Section 1: Business Profile & Billing Formats (FR-14) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center space-x-2 text-emerald-700 font-black border-b border-slate-100 pb-3 text-base">
            <Building2 className="w-5 h-5" />
            <span>Clinic Identity & Bill Format Settings</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Clinic Name</label>
              <input
                type="text"
                value={settings.clinicName}
                onChange={(e) => setSettings({ ...settings, clinicName: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Official GSTIN Number</label>
              <input
                type="text"
                value={settings.gstin}
                onChange={(e) => setSettings({ ...settings, gstin: e.target.value.toUpperCase() })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none uppercase font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Headquarters Address</label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Primary Bill Print Format</label>
              <select
                value={settings.printSize}
                onChange={(e) => setSettings({ ...settings, printSize: e.target.value as any })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none cursor-pointer"
              >
                <option value="80mm">80 mm Thermal POS Receipt</option>
                <option value="A4">A4 Full Sheet Formal Invoice</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-800 mb-1">Bill Footer Message</label>
              <input
                type="text"
                value={settings.billFooter}
                onChange={(e) => setSettings({ ...settings, billFooter: e.target.value })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Clinical & Billing Rules (FR-15 & FR-16) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center space-x-2 text-sky-700 font-black border-b border-slate-100 pb-3 text-base">
            <Sliders className="w-5 h-5" />
            <span>Clinical Rules & Cross-Store Settings</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Maximum Staff Discount Allowed (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={settings.maxStaffDiscountPercent}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maxStaffDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
              />
              <span className="text-xs text-slate-500 mt-0.5 block font-medium">Allowed range: 0% – 100%.</span>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">Appointment Slot Interval (Mins)</label>
              <input
                type="number"
                value={settings.slotInterval}
                onChange={(e) => setSettings({ ...settings, slotInterval: Number(e.target.value) })}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-sky-500 outline-none"
              />
              <span className="text-xs text-slate-500 mt-0.5 block font-medium">Default: 15 minutes.</span>
            </div>

            {/* Checkbox Toggles */}
            <div className="sm:col-span-2 space-y-3 pt-2">
              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.gstOnBills}
                  onChange={(e) => setSettings({ ...settings, gstOnBills: e.target.checked })}
                  className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Enable GST breakdown calculation on Bills (Off by default in BRD v3.0)
                </span>
              </label>

              {settings.gstOnBills && (
                <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">GST Tax Mode</label>
                    <select
                      value={settings.gstConfig?.mode || 'CGST_SGST'}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          gstConfig: {
                            mode: e.target.value as 'CGST_SGST' | 'IGST',
                            defaultRate: settings.gstConfig?.defaultRate ?? 5,
                            cgstRate: settings.gstConfig?.cgstRate ?? 2.5,
                            sgstRate: settings.gstConfig?.sgstRate ?? 2.5,
                            igstRate: settings.gstConfig?.igstRate ?? 5,
                          },
                        })
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-semibold"
                    >
                      <option value="CGST_SGST">CGST + SGST (Intra-State)</option>
                      <option value="IGST">IGST (Inter-State)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">Total GST Rate (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={settings.gstConfig?.defaultRate ?? 5}
                      onChange={(e) => {
                        const rate = Math.max(0, Number(e.target.value) || 0);
                        const half = Math.round((rate / 2) * 100) / 100;
                        setSettings({
                          ...settings,
                          gstConfig: {
                            mode: settings.gstConfig?.mode || 'CGST_SGST',
                            defaultRate: rate,
                            cgstRate: half,
                            sgstRate: half,
                            igstRate: rate,
                          },
                        });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold"
                    />
                  </div>

                  {(settings.gstConfig?.mode || 'CGST_SGST') === 'CGST_SGST' ? (
                    <>
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">CGST Rate (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={settings.gstConfig?.cgstRate ?? 2.5}
                          onChange={(e) => {
                            const cgst = Math.max(0, Number(e.target.value) || 0);
                            const sgst = settings.gstConfig?.sgstRate ?? 2.5;
                            setSettings({
                              ...settings,
                              gstConfig: {
                                mode: 'CGST_SGST',
                                defaultRate: Math.round((cgst + sgst) * 100) / 100,
                                cgstRate: cgst,
                                sgstRate: sgst,
                                igstRate: Math.round((cgst + sgst) * 100) / 100,
                              },
                            });
                          }}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">SGST Rate (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={settings.gstConfig?.sgstRate ?? 2.5}
                          onChange={(e) => {
                            const sgst = Math.max(0, Number(e.target.value) || 0);
                            const cgst = settings.gstConfig?.cgstRate ?? 2.5;
                            setSettings({
                              ...settings,
                              gstConfig: {
                                mode: 'CGST_SGST',
                                defaultRate: Math.round((cgst + sgst) * 100) / 100,
                                cgstRate: cgst,
                                sgstRate: sgst,
                                igstRate: Math.round((cgst + sgst) * 100) / 100,
                              },
                            });
                          }}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">IGST Rate (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        value={settings.gstConfig?.igstRate ?? 5}
                        onChange={(e) => {
                          const igst = Math.max(0, Number(e.target.value) || 0);
                          setSettings({
                            ...settings,
                            gstConfig: {
                              mode: 'IGST',
                              defaultRate: igst,
                              cgstRate: Math.round((igst / 2) * 100) / 100,
                              sgstRate: Math.round((igst / 2) * 100) / 100,
                              igstRate: igst,
                            },
                          });
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-bold"
                      />
                    </div>
                  )}
                </div>
              )}

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.staffCanEditPrice}
                  onChange={(e) => setSettings({ ...settings, staffCanEditPrice: e.target.checked })}
                  className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Allow Staff to manually edit item price in Quick Sale
                </span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.packageUseInOtherStores}
                  onChange={(e) => setSettings({ ...settings, packageUseInOtherStores: e.target.checked })}
                  className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Allow packages bought at Store A to be redeemed at Store B (Cross-Store packages)
                </span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.sharingOfCaseNotes}
                  onChange={(e) => setSettings({ ...settings, sharingOfCaseNotes: e.target.checked })}
                  className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Share clinical case notes between doctors across different clinic stores
                </span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.staffCanExport}
                  onChange={(e) => setSettings({ ...settings, staffCanExport: e.target.checked })}
                  className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Allow Staff role to export reports to Excel / CSV (Module 9 Permission Rule)
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Section 2.5: End-of-Day Sales Email Settings (Module 10 / FR-94 to FR-100) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center space-x-2 text-indigo-700 font-black text-base">
              <Mail className="w-5 h-5" />
              <span>End-of-Day Executive Sales Email (Module 10)</span>
            </div>
            <span className="text-xs text-slate-500 font-mono font-medium">Automated Cron Dispatch</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="sm:col-span-2">
              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.endOfDayEmail?.enabled || false}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      endOfDayEmail: {
                        ...(settings.endOfDayEmail || {
                          recipients: ['admin@nilaclinic.com'],
                          sendTime: '21:30',
                          format: 'combined',
                          attachExcel: true,
                        }),
                        enabled: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                />
                <span className="text-sm font-semibold text-slate-800">
                  Enable Daily Automated Sales Email to Clinic Owners / Management
                </span>
              </label>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">Recipients (Comma-separated)</label>
              <input
                type="text"
                placeholder="chandhirasekar76@gmail.com"
                value={(settings.endOfDayEmail?.recipients || []).join(', ')}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    endOfDayEmail: {
                      ...(settings.endOfDayEmail || {
                        enabled: false,
                        sendTime: '21:30',
                        format: 'combined',
                        attachExcel: true,
                      }),
                      recipients: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                    },
                  })
                }
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-800 mb-1">Send Time (IST)</label>
                <input
                  type="time"
                  value={settings.endOfDayEmail?.sendTime || '21:30'}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      endOfDayEmail: {
                        ...(settings.endOfDayEmail || {
                          enabled: false,
                          recipients: ['admin@nilaclinic.com'],
                          format: 'combined',
                          attachExcel: true,
                        }),
                        sendTime: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">Report Format</label>
                <select
                  value={settings.endOfDayEmail?.format || 'combined'}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      endOfDayEmail: {
                        ...(settings.endOfDayEmail || {
                          enabled: false,
                          recipients: ['admin@nilaclinic.com'],
                          sendTime: '21:30',
                          attachExcel: true,
                        }),
                        format: e.target.value as any,
                      },
                    })
                  }
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
                >
                  <option value="combined">All Stores Combined</option>
                  <option value="per-store">Separate per Store</option>
                </select>
              </div>
            </div>

            {/* Admin-only SMTP_PASS with Edit Checkbox & Star Mask */}
            <div className="sm:col-span-2 pt-1">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center space-x-2">
                  <label className="block font-bold text-slate-800">SMTP_PASS (Gmail App Password)</label>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      settings.endOfDayEmail?.hasSmtpPass
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {settings.endOfDayEmail?.hasSmtpPass ? 'Configured' : 'Not Configured'}
                  </span>
                </div>

                {isAdmin ? (
                  <label className="flex items-center space-x-1.5 text-xs font-bold text-indigo-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editSmtpPass}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setEditSmtpPass(checked);
                        if (!checked) setSmtpPassInput('');
                      }}
                      className="h-3.5 w-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                    />
                    <span>Edit</span>
                  </label>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-400">Admin Only</span>
                )}
              </div>

              {isAdmin && editSmtpPass ? (
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Enter 16-char Gmail App Password"
                  value={smtpPassInput}
                  onChange={(e) => setSmtpPassInput(e.target.value)}
                  className="w-full px-3.5 py-2 bg-white border border-indigo-300 rounded-xl text-sm font-mono font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              ) : (
                <input
                  type="text"
                  readOnly
                  disabled
                  value={settings.endOfDayEmail?.hasSmtpPass ? '****************' : 'Not configured'}
                  className="w-full px-3.5 py-2 bg-slate-100 border border-slate-200 rounded-xl text-sm font-mono font-bold tracking-widest text-slate-500 cursor-not-allowed"
                />
              )}
            </div>
          </div>

          <div className="pt-2 space-y-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600 font-medium">
                Covers gross sales, discounts, net collections, payment mode split, bills count, and appointments.
              </span>
              <ButtonLoader
                type="button"
                isLoading={isSendingTestEmail}
                loadingText="Sending Test Email..."
                onClick={async () => {
                  if (isSendingTestEmail) return;
                  setIsSendingTestEmail(true);
                  setEmailStatus(null);
                  try {
                    const activeRecipients =
                      settings.endOfDayEmail?.recipients && settings.endOfDayEmail.recipients.length > 0
                        ? settings.endOfDayEmail.recipients
                        : ['chandhirasekar76@gmail.com'];
                    const res = await fetch('/api/reports/daily-email', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        isTest: true,
                        recipients: activeRecipients,
                        ...(isAdmin && editSmtpPass && smtpPassInput.trim()
                          ? { smtpPass: smtpPassInput.trim() }
                          : {}),
                      }),
                    });
                    const d = await res.json();
                    if (d.success) {
                      setEmailStatus({
                        ok: true,
                        message: `Sent to ${d.recipients?.join(', ')} (Net Sales: ₹${d.summary?.totalNetSales ?? 0}, Bills: ${d.summary?.totalBills ?? 0})`,
                      });
                    } else {
                      setEmailStatus({
                        ok: false,
                        requiresSmtpConfig: Boolean(d.requiresSmtpConfig),
                        message: d.message || 'Error triggering test email',
                      });
                    }
                  } catch (err) {
                    setEmailStatus({ ok: false, message: 'Failed to trigger test email request.' });
                  } finally {
                    setIsSendingTestEmail(false);
                  }
                }}
                className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-xl text-xs sm:text-sm border border-indigo-200 cursor-pointer whitespace-nowrap"
              >
                Send Test Email Now
              </ButtonLoader>
            </div>
            {emailStatus && (
              <div
                className={`p-3 rounded-xl text-xs font-medium border ${
                  emailStatus.ok
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                <div>{emailStatus.message}</div>
                {emailStatus.requiresSmtpConfig && (
                  <div className="mt-1 font-mono text-[11px] text-amber-800">
                    Add SMTP_USER=chandhirasekar76@gmail.com and SMTP_PASS=&lt;16-char Gmail App Password&gt; in .env.local to deliver live emails.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Payment Modes Master (FR-13) */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center space-x-2 text-purple-700 font-black border-b border-slate-100 pb-3 text-base">
            <CreditCard className="w-5 h-5" />
            <span>Payment Modes Master</span>
          </div>

          <p className="text-sm text-slate-600 font-medium">
            Only cash mode gives change; non-cash modes never give change. Custom payment modes can be added.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {paymentModes.map((pm) => (
              <div key={pm.name} className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-900">{pm.name}</span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${pm.type === 'cash' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                    {pm.type}
                  </span>
                </div>
                <span className="text-xs text-slate-500 font-medium mt-1 block">
                  {pm.type === 'cash' ? 'Gives Cash Change' : 'No Change'}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-2 flex items-center space-x-2">
            <input
              type="text"
              placeholder="New payment mode (e.g. Bajaj Finserv)"
              value={newModeName}
              onChange={(e) => setNewModeName(e.target.value)}
              className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-purple-500 outline-none w-64"
            />
            <select
              value={newModeType}
              onChange={(e) => setNewModeType(e.target.value as any)}
              className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium"
            >
              <option value="non-cash">Non-Cash</option>
              <option value="cash">Cash</option>
            </select>
            <ButtonLoader
              type="button"
              isLoading={isAddingMode}
              loadingText="Adding..."
              onClick={handleAddPaymentMode}
              className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer"
            >
              Add Mode
            </ButtonLoader>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex justify-end pt-2">
          <ButtonLoader
            type="submit"
            isLoading={isSavingSettings}
            loadingText="Saving Settings..."
            className="space-x-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm sm:text-base rounded-xl shadow-md cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Save All Configuration &amp; Rules</span>
          </ButtonLoader>
        </div>
      </form>
    </div>
  );
}
