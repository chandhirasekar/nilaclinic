import { NextResponse } from 'next/server';
import clinicService from '@/lib/clinicService';
import { calculateGstBreakdown, calculateLineItem, round2 } from '@/lib/billingCalculations';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      storeId,
      customerId,
      customerName,
      customerMobile,
      customerPhone,
      date,
      items,
      subtotal,
      rowDiscountTotal,
      billDiscountType,
      billDiscountValue,
      discount,
      tax,
      grandTotal,
      tipAmount,
      tipStaffName,
      payableAmount,
      payments,
      paidAmount,
      allowPartialPayment,
      changeAmount,
      paymentMethod,
      remarks,
      staffName,
      staffRole,
      status,
      visitId,
      appointmentId,
    } = body;

    const settings = await clinicService.getSettings();

    // FR-55: Back-dated billing check
    const todayStr = new Date().toISOString().split('T')[0];
    if (date && date !== todayStr) {
      const allowedRoles = settings.backDatedBillingRoles.map(r => r.toLowerCase());
      const userRole = (staffRole || 'staff').toLowerCase();
      if (!allowedRoles.includes(userRole)) {
        return NextResponse.json({
          success: false,
          message: `Back-dated billing is restricted. Only ${settings.backDatedBillingRoles.join(', ')} can bill for past dates.`
        }, { status: 403 });
      }
    }

    const maxAllowedPct =
      String(staffRole || '').toLowerCase() === 'staff'
        ? Math.min(100, Math.max(0, Number(settings.maxStaffDiscountPercent ?? 100)))
        : 100;

    // CR-08 + Change 7: Compute line discount amount/percent, reject negative or > Qty*Price, prevent negative totals
    const sanitizedItems: any[] = [];
    for (const item of items || []) {
      const calc = calculateLineItem(item, maxAllowedPct);
      if (calc.error) {
        return NextResponse.json(
          {
            success: false,
            message: `${calc.error} (Item: "${item.name}")`,
          },
          { status: 400 }
        );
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
      sanitizedItems.reduce((sum: number, it: any) => sum + (Number(it.discountAmount) || 0), 0)
    );

    const computedSubtotal = round2(
      Math.max(
        0,
        sanitizedItems.reduce((sum: number, it: any) => sum + (Number(it.total) || 0), 0)
      )
    );

    const rawBillDiscVal = billDiscountValue !== undefined && billDiscountValue !== '' ? Number(billDiscountValue) : 0;
    if (isNaN(rawBillDiscVal) || rawBillDiscVal < 0) {
      return NextResponse.json(
        { success: false, message: 'Discount cannot be negative.' },
        { status: 400 }
      );
    }

    if (billDiscountType === 'percent' && rawBillDiscVal > maxAllowedPct) {
      return NextResponse.json(
        {
          success: false,
          message: `Invalid discount percentage (${rawBillDiscVal}%). Staff maximum discount is capped at ${maxAllowedPct}%.`,
        },
        { status: 400 }
      );
    }
    if (
      billDiscountType === 'value' &&
      maxAllowedPct < 100 &&
      computedSubtotal > 0 &&
      rawBillDiscVal > Math.round((computedSubtotal * maxAllowedPct) / 100)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: `Discount ₹${rawBillDiscVal} exceeds maximum allowed staff discount of ${maxAllowedPct}%.`,
        },
        { status: 400 }
      );
    }

    let computedBillDiscount = 0;
    if (billDiscountType === 'percent') {
      computedBillDiscount = Math.round((computedSubtotal * rawBillDiscVal) / 100);
    } else if (billDiscountType === 'value') {
      computedBillDiscount = Math.min(computedSubtotal, Math.round(rawBillDiscVal));
    } else {
      computedBillDiscount = Math.min(computedSubtotal, Math.max(0, Math.round(Number(discount) || 0)));
    }
    computedBillDiscount = Math.min(computedSubtotal, Math.max(0, computedBillDiscount));

    const gstResult = calculateGstBreakdown(
      sanitizedItems,
      computedBillDiscount,
      Boolean(settings.gstOnBills),
      settings.gstConfig
    );
    const computedTax = gstResult.tax;
    const itemsWithTax = gstResult.items;
    const computedGrandTotal = round2(Math.max(0, gstResult.taxableAmount + computedTax));
    const safeTipAmount = Math.max(0, Number(tipAmount) || 0);
    const computedPayableAmount = round2(Math.max(0, computedGrandTotal + safeTipAmount));

    // BUG-12: Reject checkout if any line item attending staff or tip staff is deactivated
    const allStaff = await clinicService.getStaff();
    const inactiveStaff = allStaff.filter((s) => s.isActive === false);
    if (inactiveStaff.length > 0) {
      const inactiveNames = new Set(inactiveStaff.map((s) => s.name.toLowerCase().trim()));
      const inactiveIds = new Set(inactiveStaff.map((s) => s._id?.toLowerCase().trim()));

      if (tipStaffName && inactiveNames.has(tipStaffName.toLowerCase().trim())) {
        return NextResponse.json({
          success: false,
          message: `Staff member "${tipStaffName}" is deactivated and cannot receive tips.`,
        }, { status: 400 });
      }

      for (const item of (items || [])) {
        const staffNameVal = (item.staffName || item.staff || '').toLowerCase().trim();
        const staffIdVal = (item.staffId || '').toLowerCase().trim();
        if ((staffNameVal && inactiveNames.has(staffNameVal)) || (staffIdVal && inactiveIds.has(staffIdVal))) {
          return NextResponse.json({
            success: false,
            message: `Attending staff member "${item.staffName || item.staff}" is deactivated. Please assign item "${item.name}" to an active staff member.`,
          }, { status: 400 });
        }
      }
    }

    // FR-46 + Change 2: Validate payments (supports full payment by default, or partial payment leaving balanceAmount)
    const targetPayable = computedPayableAmount;
    let finalPayments = payments || [];
    let finalPaidAmount = paidAmount !== undefined ? Math.max(0, Number(paidAmount) || 0) : targetPayable;
    let finalChangeAmount = Math.max(0, Number(changeAmount) || 0);
    let finalBalanceAmount = 0;

    if (allowPartialPayment) {
      const enteredSum = round2(finalPayments.reduce((acc: number, p: any) => acc + (Number(p.amount) || 0), 0));
      const candidatePaid = enteredSum > 0 ? enteredSum : round2(Math.max(0, Number(paidAmount) || 0));
      if (candidatePaid > targetPayable + 0.01) {
        return NextResponse.json(
          {
            success: false,
            message: `Paid amount (₹${candidatePaid}) cannot exceed payable amount (₹${targetPayable}) on a partial payment.`,
          },
          { status: 400 }
        );
      }
      finalPaidAmount = round2(Math.min(targetPayable, Math.max(0, candidatePaid)));
      finalBalanceAmount = round2(Math.max(0, targetPayable - finalPaidAmount));
      finalPayments = (finalPayments || []).filter((p: any) => Number(p.amount) > 0);
      if (finalPaidAmount > 0 && finalPayments.length === 0) {
        const mode = paymentMethod || 'Cash';
        finalPayments = [
          {
            mode,
            amount: finalPaidAmount,
            type: mode.toLowerCase() === 'cash' ? 'cash' : 'non-cash',
          },
        ];
      }
    } else if (!finalPayments || finalPayments.length === 0) {
      if (targetPayable > 0.5) {
        return NextResponse.json(
          {
            success: false,
            message: `Total payment modes sum (₹0) must equal the payable amount (₹${targetPayable}).`,
          },
          { status: 400 }
        );
      }
      finalPayments = [];
      finalPaidAmount = 0;
    } else if (finalPayments.length === 1) {
      const mode = finalPayments[0]?.mode || paymentMethod || 'Cash';
      const origAmt = Number(finalPayments[0]?.amount) || 0;
      const isCash = mode.toLowerCase() === 'cash';
      if (isCash && origAmt >= targetPayable - 0.5) {
        if (origAmt > targetPayable) {
          finalChangeAmount = round2(origAmt - targetPayable);
        }
        finalPayments =
          targetPayable > 0
            ? [
                {
                  mode,
                  amount: targetPayable,
                  type: finalPayments[0]?.type || 'cash',
                },
              ]
            : [];
        finalPaidAmount = targetPayable;
      } else if (Math.abs(origAmt - targetPayable) > 0.5) {
        return NextResponse.json(
          {
            success: false,
            message: `Total payment modes sum (₹${origAmt}) must equal the payable amount (₹${targetPayable}).`,
          },
          { status: 400 }
        );
      } else {
        finalPaidAmount = targetPayable;
      }
    } else {
      const totalPayments = finalPayments.reduce((acc: number, p: any) => acc + (Number(p.amount) || 0), 0);
      if (Math.abs(totalPayments - targetPayable) > 0.5) {
        return NextResponse.json({
          success: false,
          message: `Total payment modes sum (₹${totalPayments}) must equal the payable amount (₹${targetPayable}).`
        }, { status: 400 });
      }
    }

    const invoiceNo = body.invoiceNo;
    let invoice = null;

    if (invoiceNo) {
      const existing = await clinicService.getInvoiceById(invoiceNo);
      if (existing) {
        invoice = await clinicService.updateInvoice(invoiceNo, {
          storeId: (storeId || existing.storeId || 'NILA-TH').toUpperCase(),
          customerId: customerId || existing.customerId,
          customerName: customerName || existing.customerName,
          customerMobile: customerMobile || customerPhone || existing.customerMobile,
          date: date || todayStr,
          items: itemsWithTax.length > 0 ? itemsWithTax : existing.items,
          subtotal: computedSubtotal,
          rowDiscountTotal: computedRowDiscountTotal,
          billDiscountType,
          billDiscountValue: rawBillDiscVal,
          discount: computedBillDiscount,
          tax: computedTax,
          gstEnabled: gstResult.gstEnabled,
          gstMode: gstResult.gstMode,
          gstRate: gstResult.gstRate,
          taxableAmount: gstResult.taxableAmount,
          cgstRate: gstResult.cgstRate,
          cgstAmount: gstResult.cgstAmount,
          sgstRate: gstResult.sgstRate,
          sgstAmount: gstResult.sgstAmount,
          igstRate: gstResult.igstRate,
          igstAmount: gstResult.igstAmount,
          grandTotal: computedGrandTotal,
          tipAmount: safeTipAmount,
          tipStaffName: tipStaffName || '',
          payableAmount: targetPayable,
          payments: finalPayments,
          paidAmount: finalPaidAmount,
          balanceAmount: finalBalanceAmount,
          changeAmount: finalChangeAmount,
          paymentMethod: paymentMethod || (finalPayments?.[0]?.mode) || (finalPaidAmount === 0 && targetPayable > 0 ? 'Unpaid' : 'Cash'),
          remarks: remarks || existing.remarks || '',
          staffName: staffName || existing.staffName || 'Staff',
          status: allowPartialPayment && finalPaidAmount === 0 && targetPayable > 0 ? 'Unpaid' : 'Paid',
          paidAt: new Date().toISOString(),
          visitId: visitId || existing.visitId,
        });

        // If package items were sold or redeemed, process them
        const targetCustId = customerId || existing.customerId;
        for (const item of sanitizedItems) {
          if (item.type === 'package' && item.itemId && targetCustId) {
            await clinicService.sellCustomerPackage({
              customerId: targetCustId,
              packageId: item.itemId,
              storeSold: storeId || existing.storeId,
              invoiceNo: existing.invoiceNo,
            });
          }
          if (item.isFromPackage && item.packageId) {
            const rawServiceName = item.packageServiceName || item.name.replace(/\s*\(From Package:.*$/i, '').trim();
            await clinicService.redeemPackageSitting(item.packageId, rawServiceName, storeId || existing.storeId);
          }
        }
      }
    }

    if (!invoice) {
      invoice = await clinicService.createQuickSaleInvoice({
        storeId: (storeId || 'NILA-TH').toUpperCase(),
        customerId,
        customerName: customerName || 'Walk-in Client',
        customerMobile: customerMobile || customerPhone || '+91 90000 00000',
        date: date || todayStr,
        items: itemsWithTax,
        subtotal: computedSubtotal,
        rowDiscountTotal: computedRowDiscountTotal,
        billDiscountType,
        billDiscountValue: rawBillDiscVal,
        discount: computedBillDiscount,
        tax: computedTax,
        gstEnabled: gstResult.gstEnabled,
        gstMode: gstResult.gstMode,
        gstRate: gstResult.gstRate,
        taxableAmount: gstResult.taxableAmount,
        cgstRate: gstResult.cgstRate,
        cgstAmount: gstResult.cgstAmount,
        sgstRate: gstResult.sgstRate,
        sgstAmount: gstResult.sgstAmount,
        igstRate: gstResult.igstRate,
        igstAmount: gstResult.igstAmount,
        grandTotal: computedGrandTotal,
        tipAmount: safeTipAmount,
        tipStaffName: tipStaffName || '',
        payableAmount: targetPayable,
        payments: finalPayments,
        paidAmount: finalPaidAmount,
        balanceAmount: finalBalanceAmount,
        changeAmount: finalChangeAmount,
        paymentMethod: paymentMethod || (finalPayments?.[0]?.mode) || (finalPaidAmount === 0 && targetPayable > 0 ? 'Unpaid' : 'Cash'),
        remarks: remarks || '',
        staffName: staffName || 'Staff',
        status: allowPartialPayment && finalPaidAmount === 0 && targetPayable > 0 ? 'Unpaid' : (status || 'Paid'),
        visitId,
      });
    }

    // Link and complete visit when bill is settled
    if (invoice && invoice.status === 'Paid') {
      try {
        const targetVisitId = invoice.visitId || visitId;
        if (targetVisitId) {
          await clinicService.updateVisit(targetVisitId, {
            billId: invoice.invoiceNo,
            status: 'Done',
          });
        } else if (customerId || customerMobile || customerPhone) {
          const clientVisits = await clinicService.getVisits(storeId || 'NILA-TH');
          const activeVisit = clientVisits.find(
            (v) =>
              (v.patientId === customerId ||
                (customerMobile && v.patientPhone === customerMobile) ||
                (customerPhone && v.patientPhone === customerPhone)) &&
              (v.status === 'Waiting' || v.status === 'In consultation' || !v.billId)
          );
          if (activeVisit) {
            await clinicService.updateVisit(activeVisit.visitId, {
              billId: invoice.invoiceNo,
              status: 'Done',
            });
          }
        }
      } catch (err) {
        console.error('Error linking visit to invoice on POS checkout:', err);
      }

      // Sync matching appointment status to "Completed" and paymentStatus to "Paid" once POS payment is done
      try {
        const apptUpdates: any = {
          status: 'Completed',
          paymentStatus: 'Paid',
          invoiceNo: invoice.invoiceNo,
        };

        if (appointmentId) {
          await clinicService.updateAppointment(String(appointmentId), apptUpdates);
        } else {
          const normPhone = (val?: string) => (val || '').replace(/[^0-9]/g, '').slice(-10);
          const targetDigits = normPhone(customerMobile || customerPhone);
          const targetCustId = (customerId || invoice.customerId || '').trim();
          const targetName = (customerName || invoice.customerName || '').trim().toLowerCase();

          const checkDate = date || todayStr;
          const dateAppts = await clinicService.getAppointments(storeId || 'NILA-TH', checkDate);
          const fallbackAppts =
            dateAppts.length > 0 ? dateAppts : await clinicService.getAppointments(storeId || 'NILA-TH');

          const activeStatuses = new Set(['Booked', 'Scheduled', 'Confirmed', 'Arrived', 'In consultation', 'In Progress']);
          const matchingAppt = fallbackAppts.find((a) => {
            if (!activeStatuses.has(a.status)) return false;
            if (targetCustId && (a.customerId === targetCustId || (a as any).patientId === targetCustId)) {
              return true;
            }
            const apptDigits = normPhone(a.customerPhone);
            if (targetDigits.length >= 7 && apptDigits === targetDigits) {
              return true;
            }
            if (targetName && targetName !== 'walk-in client' && a.customerName?.trim().toLowerCase() === targetName) {
              return true;
            }
            return false;
          });

          if (matchingAppt) {
            await clinicService.updateAppointment(matchingAppt._id || (matchingAppt as any).appointmentId, apptUpdates);
          }
        }
      } catch (apptErr) {
        console.error('Error auto-updating appointment on POS billing:', apptErr);
      }
    }

    return NextResponse.json({ success: true, data: invoice });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}
