import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import clinicService, { getLocalDateString } from '@/lib/clinicService';

const DEFAULT_REPORT_RECIPIENT = 'chandhirasekar76@gmail.com';

export async function GET(req: Request) {
  try {
    const settings = await clinicService.getSettings();
    return NextResponse.json({
      success: true,
      data: settings.endOfDayEmail,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

// FR-97 & FR-98: Trigger End-of-day sales email or Send Test Email
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const { isTest, testRecipient, recipients: overrideRecipients, smtpPass: overrideSmtpPass, smtpUser: overrideSmtpUser } = body;

    const [settings, stores, invoices, appointments] = await Promise.all([
      clinicService.getSettingsWithSecrets(),
      clinicService.getStores(),
      clinicService.getInvoices('ALL', undefined, { limit: 5000 }),
      clinicService.getAppointments('ALL'),
    ]);

    const todayStr = getLocalDateString(new Date());
    const todayInvoices = invoices.filter((inv) => {
      if (inv.date === todayStr) return true;
      if (!inv.createdAt) return false;
      const d = new Date(inv.createdAt);
      return !isNaN(d.getTime()) && getLocalDateString(d) === todayStr;
    });
    const todayAppointments = appointments.filter((a) => a.date === todayStr);

    const paidInvoices = todayInvoices.filter((i) => i.status === 'Paid');
    const totalGross = paidInvoices.reduce((sum, i) => sum + (i.subtotal || 0), 0);
    const totalDiscounts = paidInvoices.reduce((sum, i) => sum + (i.discount || 0), 0);
    const totalNetSales = paidInvoices.reduce((sum, i) => sum + (i.grandTotal || 0), 0);
    const totalBills = paidInvoices.length;

    // Payment modes breakdown
    const paymentBreakdown: Record<string, number> = {};
    paidInvoices.forEach((inv) => {
      if (inv.payments && inv.payments.length > 0) {
        inv.payments.forEach((p) => {
          paymentBreakdown[p.mode] = (paymentBreakdown[p.mode] || 0) + (Number(p.amount) || 0);
        });
      } else {
        const mode = inv.paymentMethod || 'Cash';
        paymentBreakdown[mode] = (paymentBreakdown[mode] || 0) + (inv.grandTotal || 0);
      }
    });

    // Store breakdown
    const storeSummaries = stores.map((s) => {
      const storeInvoices = paidInvoices.filter((i) => i.storeId.toUpperCase() === s.code.toUpperCase());
      const storeAppts = todayAppointments.filter((a) => a.storeId.toUpperCase() === s.code.toUpperCase());
      const storeNet = storeInvoices.reduce((sum, i) => sum + (i.grandTotal || 0), 0);
      return {
        storeName: s.name,
        storeCode: s.code,
        billsCount: storeInvoices.length,
        netSales: storeNet,
        appointmentsCount: storeAppts.length,
      };
    });

    const configuredRecipients =
      Array.isArray(overrideRecipients) && overrideRecipients.length > 0
        ? overrideRecipients
        : Array.isArray(settings.endOfDayEmail?.recipients) && settings.endOfDayEmail.recipients.length > 0
          ? settings.endOfDayEmail.recipients
          : [DEFAULT_REPORT_RECIPIENT];

    const emailRecipients =
      isTest && testRecipient
        ? [String(testRecipient).trim()]
        : configuredRecipients;

    // Mobile-responsive & horizontally scrollable HTML Email template
    const htmlEmail = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 10px; background: #f1f5f9; font-family: Arial, sans-serif;">
  <div style="font-family: Arial, sans-serif; width: 100%; max-width: 650px; margin: 0 auto; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
    <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color: #ffffff; padding: 20px 16px; text-align: center; border-radius: 12px 12px 0 0;">
      <h1 style="margin: 0; font-size: 19px; font-weight: bold; letter-spacing: 0.5px;">${settings.clinicName || 'Nila Clinic'}</h1>
      <p style="margin: 6px 0 0 0; font-size: 12px; color: #38bdf8;">End-of-Day Executive Sales Report — ${new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
    </div>

    <div style="padding: 16px;">
      <h2 style="font-size: 15px; margin: 0 0 12px 0; color: #0f172a; border-bottom: 2px solid #f1f5f9; padding-bottom: 8px;">
        Daily Performance Summary (All Stores)
      </h2>

      <div style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 20px;">
        <table style="width: 100%; border-collapse: separate; border-spacing: 6px; table-layout: fixed;">
          <tr>
            <td style="padding: 12px 8px; background: #f8fafc; border-radius: 8px; text-align: center; border: 1px solid #e2e8f0; width: 50%;">
              <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: bold; display: block;">Net Sales</span>
              <strong style="font-size: 18px; color: #059669;">₹${totalNetSales.toLocaleString('en-IN')}</strong>
            </td>
            <td style="padding: 12px 8px; background: #f8fafc; border-radius: 8px; text-align: center; border: 1px solid #e2e8f0; width: 50%;">
              <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: bold; display: block;">Bills Settled</span>
              <strong style="font-size: 18px; color: #0284c7;">${totalBills}</strong>
            </td>
          </tr>
          <tr>
            <td style="padding: 12px 8px; background: #f8fafc; border-radius: 8px; text-align: center; border: 1px solid #e2e8f0; width: 50%;">
              <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: bold; display: block;">Discounts</span>
              <strong style="font-size: 18px; color: #dc2626;">₹${totalDiscounts.toLocaleString('en-IN')}</strong>
            </td>
            <td style="padding: 12px 8px; background: #f8fafc; border-radius: 8px; text-align: center; border: 1px solid #e2e8f0; width: 50%;">
              <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: bold; display: block;">Appointments</span>
              <strong style="font-size: 18px; color: #7c3aed;">${todayAppointments.length}</strong>
            </td>
          </tr>
        </table>
      </div>

      <h3 style="font-size: 13px; margin: 0 0 10px 0; color: #0f172a;">Store-by-Store Collections</h3>
      <div style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; margin-bottom: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <table style="width: 100%; min-width: 460px; border-collapse: collapse; font-size: 12px;">
          <thead>
            <tr style="background: #f1f5f9; text-align: left; color: #475569;">
              <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">Store / Outlet</th>
              <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: center; white-space: nowrap;">Bills</th>
              <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: center; white-space: nowrap;">Appointments</th>
              <th style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; white-space: nowrap;">Net Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${storeSummaries.map((s) => `
              <tr>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;"><strong>${s.storeName}</strong> <span style="color:#64748b; font-size:10px;">(${s.storeCode})</span></td>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: center; white-space: nowrap;">${s.billsCount}</td>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: center; white-space: nowrap;">${s.appointmentsCount}</td>
                <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #059669; white-space: nowrap;">₹${s.netSales.toLocaleString('en-IN')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <h3 style="font-size: 13px; margin: 0 0 10px 0; color: #0f172a;">Collections by Payment Mode</h3>
      <div style="width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
        <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
          ${Object.keys(paymentBreakdown).length === 0 ? `
            <tr>
              <td colspan="2" style="padding: 8px 10px; color: #64748b; text-align: center;">No settled collections recorded today.</td>
            </tr>
          ` : Object.entries(paymentBreakdown).map(([mode, amt]) => `
            <tr>
              <td style="padding: 7px 10px; border-bottom: 1px solid #f1f5f9;"><strong>${mode}</strong></td>
              <td style="padding: 7px 10px; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: bold; white-space: nowrap;">₹${amt.toLocaleString('en-IN')}</td>
            </tr>
          `).join('')}
        </table>
      </div>
    </div>

    <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px; text-align: center; font-size: 11px; color: #64748b; border-radius: 0 0 12px 12px;">
      Generated automatically by Nila Clinic POS &amp; Hospital Information System • Tamil Nadu, India
    </div>
  </div>
</body>
</html>`;

    const summaryPayload = {
      totalNetSales,
      totalGross,
      totalBills,
      totalDiscounts,
      appointmentsCount: todayAppointments.length,
      storeSummaries,
      paymentBreakdown,
    };

    const smtpUser = (
      (isTest && overrideSmtpUser ? String(overrideSmtpUser) : '') ||
      settings.endOfDayEmail?.smtpUser ||
      process.env.SMTP_USER ||
      process.env.EMAIL_USER ||
      ''
    ).trim();
    const smtpPass = (
      (isTest && overrideSmtpPass ? String(overrideSmtpPass) : '') ||
      settings.endOfDayEmail?.smtpPass ||
      process.env.SMTP_PASS ||
      process.env.EMAIL_PASS ||
      ''
    ).trim();
    const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpPort = Number(process.env.SMTP_PORT || 465);

    if (!smtpUser || !smtpPass) {
      return NextResponse.json(
        {
          success: false,
          requiresSmtpConfig: true,
          message: `SMTP credentials (SMTP_USER and SMTP_PASS) are not configured in .env.local yet, so the email could not be sent to ${emailRecipients.join(', ')}.`,
          recipients: emailRecipients,
          htmlPreview: htmlEmail,
          summary: summaryPayload,
        },
        { status: 400 }
      );
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const subjectPrefix = isTest ? '[Test] ' : '';
    const info = await transporter.sendMail({
      from: `"${settings.clinicName || 'Nila Clinic'}" <${smtpUser}>`,
      to: emailRecipients.join(', '),
      subject: `${subjectPrefix}${settings.clinicName || 'Nila Clinic'} Daily Sales Report (${todayStr})`,
      html: htmlEmail,
    });

    return NextResponse.json({
      success: true,
      sentViaSmtp: true,
      messageId: info.messageId,
      message: isTest
        ? `Test sales report email sent via SMTP to ${emailRecipients.join(', ')}`
        : `Daily summary email sent via SMTP to ${emailRecipients.join(', ')}`,
      recipients: emailRecipients,
      htmlPreview: htmlEmail,
      summary: summaryPayload,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

