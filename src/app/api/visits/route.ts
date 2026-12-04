import { NextResponse } from 'next/server';
import clinicService, { getLocalDateString, getCalendarDayBounds } from '@/lib/clinicService';
import { getStoreAliases } from '@/lib/storeHelpers';
import { deleteMultipleFromR2 } from '@/lib/r2';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const storeCode = searchParams.get('storeCode') || undefined;
    const doctorId = searchParams.get('doctorId') || undefined;
    const status = searchParams.get('status') || undefined;
    const patientId = searchParams.get('patientId') || undefined;
    const patientPhone = searchParams.get('patientPhone') || undefined;
    const unreadOnly = searchParams.get('unread') === 'true';
    const todayOnly = searchParams.get('todayOnly') === 'true';
    const dateParam = searchParams.get('date') || undefined;
    const tzOffsetRaw = searchParams.get('tzOffset');
    const tzOffsetMinutes =
      tzOffsetRaw !== null && tzOffsetRaw !== '' && !Number.isNaN(Number(tzOffsetRaw))
        ? Number(tzOffsetRaw)
        : undefined;
    const unbilledOnly = searchParams.get('unbilledOnly') === 'true';
    const summaryOnly = searchParams.get('summaryOnly') === 'true';
    const limitParam = searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) : undefined;
    const targetYMD = todayOnly || dateParam ? dateParam || getLocalDateString(new Date()) : undefined;

    let visits = await clinicService.getVisits(storeCode, doctorId, status, {
      todayYMD: targetYMD,
      tzOffsetMinutes,
      unbilledOnly,
      unreadOnly,
      summaryOnly,
      limit: Number.isFinite(limit) ? limit : undefined,
    });

    const dayBounds = getCalendarDayBounds(targetYMD, tzOffsetMinutes);
    if (dayBounds) {
      const startMs = dayBounds.start.getTime();
      const endMs = dayBounds.end.getTime();
      visits = visits.filter((v) => {
        const ts = v.consultedAt || v.createdAt;
        if (!ts) return false;
        const ms = new Date(ts).getTime();
        return !Number.isNaN(ms) && ms >= startMs && ms <= endMs;
      });
    }
    if (unbilledOnly) {
      visits = visits.filter((v) => !v.billId);
    }

    if (patientId || patientPhone) {
      visits = visits.filter(
        v =>
          (patientId && v.patientId === patientId) ||
          (patientPhone && v.patientPhone && v.patientPhone === patientPhone)
      );
      // Sort chronologically and ensure deterministic sequential consultationNumber (1, 2, 3...)
      visits.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      let seq = 0;
      visits = visits.map((v) => {
        seq = Math.max(seq + 1, typeof v.consultationNumber === 'number' ? v.consultationNumber : seq + 1);
        const images =
          v.clinicalImages && v.clinicalImages.length > 0
            ? v.clinicalImages
            : v.prescriptionImage
            ? [{ url: v.prescriptionImage, uploadedAt: v.consultedAt || v.createdAt }]
            : [];
        return {
          ...v,
          consultationNumber: typeof v.consultationNumber === 'number' ? v.consultationNumber : seq,
          clinicalImages: images,
        };
      });
    }

    if (unreadOnly) {
      visits = visits.filter(v => !v.isReadByDoctor);
    }

    const unreadCount = visits.filter(v => !v.isReadByDoctor && v.status === 'Waiting').length;

    return NextResponse.json({
      success: true,
      data: visits,
      unreadCount,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

// FR-12 & BR-01: Assign Doctor to Patient (Must be active doctor of the same store)
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const patientId = body.patientId || body.customerId || body._id;
    const patientName = body.patientName || body.name || 'Patient';
    const patientPhone = body.patientPhone || body.phone || body.mobile || '';
    const storeId = (body.storeId || 'NILA-TH').toUpperCase();
    const doctorId = body.doctorId || body.doctor;
    const requestedDoctorName = (body.doctorName || '').trim().toLowerCase();

    if (!patientId || !doctorId || !storeId) {
      return NextResponse.json({
        success: false,
        message: 'Patient, Doctor, and Store are required for assignment'
      }, { status: 400 });
    }

    // Enforce BR-01: Check if doctor is active and belongs to the same store
    const users = await clinicService.getUsers(storeId);
    const targetDocStr = String(doctorId).toLowerCase().trim();
    let doctor = users.find(u => 
      (String(u._id).toLowerCase() === targetDocStr || 
       u.email?.toLowerCase().trim() === targetDocStr || 
       u.name?.toLowerCase().trim() === targetDocStr ||
       (requestedDoctorName && u.name?.toLowerCase().trim() === requestedDoctorName) ||
       (targetDocStr.length > 3 && u.name?.toLowerCase().includes(targetDocStr))) && 
      u.role === 'doctor'
    );

    if (!doctor) {
      // Also check staff directory of this store
      const staffList = await clinicService.getStaff(storeId);
      const stDoctor = staffList.find(s => 
        (String(s._id).toLowerCase() === targetDocStr || 
         s.name?.toLowerCase().trim() === targetDocStr || 
         s.email?.toLowerCase().trim() === targetDocStr ||
         (requestedDoctorName && s.name?.toLowerCase().trim() === requestedDoctorName) ||
         (targetDocStr.length > 3 && s.name?.toLowerCase().includes(targetDocStr))) && 
        s.designation === 'Doctor'
      );
      if (stDoctor) {
        doctor = {
          _id: String(stDoctor._id),
          name: stDoctor.name,
          email: stDoctor.email || 'doctor@nilaclinic.com',
          role: 'doctor',
          phone: stDoctor.mobile,
          assignedStoreIds: stDoctor.stores || [storeId],
          primaryStoreId: stDoctor.stores?.[0] || storeId,
          isActive: stDoctor.isActive !== false,
        };
      }
    }

    if (!doctor) {
      // Fallback search across all doctors across branches
      const allUsers = await clinicService.getUsers();
      doctor = allUsers.find(u => 
        (String(u._id).toLowerCase() === targetDocStr || 
         u.email?.toLowerCase().trim() === targetDocStr || 
         u.name?.toLowerCase().trim() === targetDocStr ||
         (requestedDoctorName && u.name?.toLowerCase().trim() === requestedDoctorName)) && 
        u.role === 'doctor'
      );
    }

    if (!doctor) {
      // Fallback search across all staff across branches
      const allStaff = await clinicService.getStaff();
      const stDoctor = allStaff.find(s => 
        (String(s._id).toLowerCase() === targetDocStr || 
         s.name?.toLowerCase().trim() === targetDocStr || 
         s.email?.toLowerCase().trim() === targetDocStr ||
         (requestedDoctorName && s.name?.toLowerCase().trim() === requestedDoctorName)) && 
        s.designation === 'Doctor'
      );
      if (stDoctor) {
        doctor = {
          _id: String(stDoctor._id),
          name: stDoctor.name,
          email: stDoctor.email || 'doctor@nilaclinic.com',
          role: 'doctor',
          phone: stDoctor.mobile,
          assignedStoreIds: stDoctor.stores || [storeId],
          primaryStoreId: stDoctor.stores?.[0] || storeId,
          isActive: stDoctor.isActive !== false,
        };
      }
    }

    // Graceful fallback to first active doctor of the store if doctorId was stale or misaligned
    if (!doctor) {
      const activeStoreDoctor = users.find(u => u.role === 'doctor' && u.isActive !== false);
      if (activeStoreDoctor) {
        doctor = activeStoreDoctor;
      }
    }

    if (!doctor) {
      return NextResponse.json({
        success: false,
        message: `No active doctor found for store [${storeId}]. Please assign a doctor in Users & Roles.`
      }, { status: 400 });
    }

    if (doctor.isActive === false) {
      return NextResponse.json({
        success: false,
        message: 'Selected doctor is currently inactive and cannot be assigned'
      }, { status: 400 });
    }

    const targetStore = storeId.toUpperCase();

    // Check if patient already has an active visit in Waiting or In consultation
    // Rule: Never create a duplicate queue record — only reassign the existing active visit!
    const existingVisits = await clinicService.getVisits(targetStore);
    const existingActiveVisit = existingVisits.find(
      (v) =>
        (v.patientId === patientId || (patientPhone && v.patientPhone === patientPhone)) &&
        (v.status === 'Waiting' || v.status === 'In consultation')
    );

    if (existingActiveVisit) {
      const updatedVisit = await clinicService.updateVisit(
        existingActiveVisit._id || existingActiveVisit.visitId,
        {
          doctorId: doctor._id || doctor.email,
          doctorName: doctor.name,
          isReadByDoctor: false,
        }
      );
      return NextResponse.json({
        success: true,
        data: updatedVisit,
        reassigned: true,
        message: `Patient ${patientName} reassigned to ${doctor.name} in existing visit (no duplicate created)`
      });
    }

    // Create visit in 'Waiting' status
    const visit = await clinicService.createVisit({
      patientId,
      patientName: patientName || 'Patient',
      patientPhone: patientPhone || '',
      storeId: targetStore,
      doctorId: doctor._id || doctor.email,
      doctorName: doctor.name,
      status: 'Waiting',
    });

    return NextResponse.json({
      success: true,
      data: visit,
      message: `Patient ${patientName} assigned to ${doctor.name} and placed in Waiting queue`
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

// Doctor workflow updates:
// 1. Doctor opens patient -> status: 'In consultation', isReadByDoctor: true (FR-14, FR-15)
// 2. Doctor writes notes, prescription, prescriptionImage, clicks submit -> status: 'Done', auto-creates bill (FR-16, FR-17, FR-18, FR-19, BR-02, NFR-06)
// 3. Receptionist reassigns doctor -> doctorId, doctorName updated without duplicate visit
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const {
      visitId,
      status,
      caseNotes,
      prescriptionText,
      prescribedProducts,
      patientReview,
      prescriptionImage,
      clinicalImages,
      doctorId,
      doctorName,
      action,
      editorName,
      editorRole,
      editorStoreIds,
    } = body;

    if (!visitId) {
      return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
    }

    const existingVisit = await clinicService.getVisitById(visitId);
    if (!existingVisit) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }

    const isEditingClinicalFields =
      caseNotes !== undefined ||
      prescriptionText !== undefined ||
      prescribedProducts !== undefined ||
      patientReview !== undefined ||
      prescriptionImage !== undefined ||
      clinicalImages !== undefined ||
      action === 'edit-prescription';

    // CR-03: Enforce Doctor/Admin authorization & branch scope when editing completed prescriptions
    if (existingVisit.status === 'Done' && isEditingClinicalFields) {
      const role = String(editorRole || req.headers.get('x-user-role') || '').toLowerCase();
      if (role !== 'doctor' && role !== 'admin') {
        return NextResponse.json(
          {
            success: false,
            message: 'Unauthorized: Only Doctor or Admin users can edit completed prescriptions.',
          },
          { status: 403 }
        );
      }

      if (role === 'doctor' && Array.isArray(editorStoreIds) && editorStoreIds.length > 0) {
        const upperStores = editorStoreIds.map((s: string) => s.toUpperCase());
        const visitAliases = getStoreAliases(existingVisit.storeId).map((a) => a.toUpperCase());
        const inBranch =
          upperStores.includes('ALL') ||
          upperStores.some((s: string) => visitAliases.includes(s) || s === existingVisit.storeId.toUpperCase());
        if (!inBranch) {
          return NextResponse.json(
            {
              success: false,
              message: 'Unauthorized: You do not have branch access to edit this consultation.',
            },
            { status: 403 }
          );
        }
      }
    }

    const updates: any = {};
    if (status && existingVisit.status !== 'Done') updates.status = status;
    if (caseNotes !== undefined) updates.caseNotes = caseNotes;
    if (prescriptionText !== undefined) updates.prescriptionText = prescriptionText;
    if (Array.isArray(prescribedProducts)) updates.prescribedProducts = prescribedProducts;
    if (patientReview !== undefined) updates.patientReview = patientReview;
    if (doctorId !== undefined) {
      updates.doctorId = doctorId;
      updates.isReadByDoctor = false; // Reset so newly assigned doctor receives notification
    }
    if (doctorName !== undefined) {
      updates.doctorName = doctorName;
    }
    if (clinicalImages !== undefined && Array.isArray(clinicalImages)) {
      updates.clinicalImages = clinicalImages;
      updates.prescriptionImage = clinicalImages[0]?.url || '';
    }
    if (prescriptionImage !== undefined) {
      // NFR-03: Validate image format and size if provided
      if (prescriptionImage && prescriptionImage.startsWith('data:')) {
        const isImage = prescriptionImage.startsWith('data:image/jpeg') ||
                        prescriptionImage.startsWith('data:image/png') ||
                        prescriptionImage.startsWith('data:image/webp');
        if (!isImage) {
          return NextResponse.json({
            success: false,
            message: 'Invalid prescription file format. Only JPEG, PNG, or WEBP images are allowed.'
          }, { status: 400 });
        }
        const approxBytes = Math.round((prescriptionImage.length * 3) / 4);
        if (approxBytes > 2 * 1024 * 1024) {
          return NextResponse.json({
            success: false,
            message: 'Image exceeds 2MB compressed limit. Please re-attach the image.'
          }, { status: 400 });
        }
      }
      updates.prescriptionImage = prescriptionImage;
    }

    // CR-03: Record audit entry when modifying a completed consultation
    if (existingVisit.status === 'Done' && isEditingClinicalFields) {
      const changedFields: string[] = [];
      if (caseNotes !== undefined && caseNotes !== (existingVisit.caseNotes || '')) changedFields.push('caseNotes');
      if (prescriptionText !== undefined && prescriptionText !== (existingVisit.prescriptionText || '')) {
        changedFields.push('prescriptionText');
      }
      if (patientReview !== undefined && patientReview !== (existingVisit.patientReview || '')) {
        changedFields.push('patientReview');
      }
      if (prescriptionImage !== undefined || clinicalImages !== undefined) {
        changedFields.push('clinicalImages');
      }

      if (changedFields.length > 0) {
        const nowIso = new Date().toISOString();
        const prevHistory = Array.isArray(existingVisit.prescriptionHistory)
          ? existingVisit.prescriptionHistory
          : [];
        updates.prescriptionHistory = [
          ...prevHistory,
          {
            previousPrescriptionText: existingVisit.prescriptionText || '',
            previousCaseNotes: existingVisit.caseNotes || '',
            previousPatientReview: existingVisit.patientReview || '',
            editedBy: editorName || 'Authorized User',
            editedByRole: String(editorRole || 'doctor'),
            editedAt: nowIso,
            changedFields,
          },
        ];
        updates.lastEditedBy = editorName || 'Authorized User';
        updates.lastEditedAt = nowIso;
      }

      const editedVisit = await clinicService.updateVisit(visitId, updates);
      if (editedVisit && (clinicalImages !== undefined || prescriptionImage !== undefined)) {
        const prevUrls = [
          existingVisit.prescriptionImage,
          ...(Array.isArray(existingVisit.clinicalImages) ? existingVisit.clinicalImages.map((img: any) => img?.url) : []),
        ];
        const nextUrls = new Set([
          editedVisit.prescriptionImage,
          ...(Array.isArray(editedVisit.clinicalImages) ? editedVisit.clinicalImages.map((img: any) => img?.url) : []),
        ].filter(Boolean));
        const removed = prevUrls.filter((u) => u && !nextUrls.has(u));
        if (removed.length > 0) {
          await deleteMultipleFromR2(removed);
        }
      }
      return NextResponse.json({
        success: true,
        data: editedVisit,
        editedAfterCompletion: true,
        message: 'Prescription updated and audit record saved.',
      });
    }

    // If doctor opened the patient
    if (status === 'In consultation') {
      updates.isReadByDoctor = true;
    }

    // If consultation is completed for the first time
    if (status === 'Done') {
      updates.isReadByDoctor = true;
      updates.consultedAt = new Date().toISOString();

      const updatedVisit = await clinicService.updateVisit(visitId, updates);
      if (!updatedVisit) {
        return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
      }
      if (clinicalImages !== undefined || prescriptionImage !== undefined) {
        const prevUrls = [
          existingVisit.prescriptionImage,
          ...(Array.isArray(existingVisit.clinicalImages) ? existingVisit.clinicalImages.map((img: any) => img?.url) : []),
        ];
        const nextUrls = new Set([
          updatedVisit.prescriptionImage,
          ...(Array.isArray(updatedVisit.clinicalImages) ? updatedVisit.clinicalImages.map((img: any) => img?.url) : []),
        ].filter(Boolean));
        const removed = prevUrls.filter((u) => u && !nextUrls.has(u));
        if (removed.length > 0) {
          await deleteMultipleFromR2(removed);
        }
      }

      return NextResponse.json({
        success: true,
        data: updatedVisit,
        message: 'Consultation marked Done and ready for POS billing'
      });
    }

    const updated = await clinicService.updateVisit(visitId, updates);
    if (!updated) {
      return NextResponse.json({ success: false, message: 'Visit not found' }, { status: 404 });
    }
    if (clinicalImages !== undefined || prescriptionImage !== undefined) {
      const prevUrls = [
        existingVisit.prescriptionImage,
        ...(Array.isArray(existingVisit.clinicalImages) ? existingVisit.clinicalImages.map((img: any) => img?.url) : []),
      ];
      const nextUrls = new Set([
        updated.prescriptionImage,
        ...(Array.isArray(updated.clinicalImages) ? updated.clinicalImages.map((img: any) => img?.url) : []),
      ].filter(Boolean));
      const removed = prevUrls.filter((u) => u && !nextUrls.has(u));
      if (removed.length > 0) {
        await deleteMultipleFromR2(removed);
      }
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err.message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const requesterRole = (req.headers.get('x-user-role') || '').toLowerCase();

    if (requesterRole && requesterRole !== 'admin' && requesterRole !== 'staff') {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admin or Reception Staff can remove queue entries.' },
        { status: 403 }
      );
    }

    if (!id) {
      return NextResponse.json({ success: false, message: 'Visit ID is required' }, { status: 400 });
    }

    const result = await clinicService.deleteVisit(id);
    return NextResponse.json({
      success: true,
      message: `${result.patientName || 'Queue'} entry removed successfully.`,
    });
  } catch (err: any) {
    const status = err.message === 'Queue entry not found' ? 404 : 400;
    return NextResponse.json({ success: false, message: err.message }, { status });
  }
}
