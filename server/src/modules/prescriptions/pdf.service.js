import PDFDocument from 'pdfkit';

/**
 * Generate a prescription PDF buffer using PDFKit.
 */
export const generatePrescriptionPdfBuffer = (prescription) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(20).fillColor('#0F4C81').text('MediSync Telemedicine', { align: 'left' });
    doc.fontSize(10).fillColor('#555555').text('Digital Medical Prescription', { align: 'left' });
    doc.moveDown(0.5);
    doc
      .fontSize(9)
      .fillColor('#333333')
      .text(`Verification Code: ${prescription.verificationCode}`, { align: 'right' })
      .text(`Issued At: ${new Date(prescription.issuedAt).toISOString()}`, { align: 'right' });

    doc.moveTo(50, doc.y + 8).lineTo(545, doc.y + 8).strokeColor('#CCCCCC').stroke();
    doc.moveDown(1.2);

    // Doctor & Patient Details
    doc.fontSize(11).fillColor('#111111').text('Prescribing Physician', { underline: true });
    doc.fontSize(10).fillColor('#333333');
    doc.text(`Dr. ${prescription.doctor?.name || 'Physician'}`);
    if (prescription.doctor?.specialty) doc.text(`Specialty: ${prescription.doctor.specialty}`);
    if (prescription.doctor?.hospital) doc.text(`Hospital/Clinic: ${prescription.doctor.hospital}`);
    if (prescription.doctor?.licenseNumber) {
      doc.text(`License No: ${prescription.doctor.licenseNumber}`);
    }

    doc.moveDown(0.8);
    doc.fontSize(11).fillColor('#111111').text('Patient', { underline: true });
    doc.fontSize(10).fillColor('#333333').text(`Name: ${prescription.patient?.name || 'Patient'}`);

    doc.moveDown(1);
    doc.fontSize(11).fillColor('#111111').text('Diagnosis', { underline: true });
    doc.fontSize(10).fillColor('#333333').text(prescription.diagnosis || 'N/A');

    doc.moveDown(1);
    doc.fontSize(11).fillColor('#111111').text('Rx — Medications', { underline: true });
    doc.moveDown(0.4);

    (prescription.medications || []).forEach((med, index) => {
      doc
        .fontSize(10)
        .fillColor('#111111')
        .text(`${index + 1}. ${med.name} — ${med.dosage}`);
      doc
        .fontSize(9)
        .fillColor('#444444')
        .text(`   Frequency: ${med.frequency} | Duration: ${med.duration}`);
      if (med.instructions) {
        doc.text(`   Instructions: ${med.instructions}`);
      }
      doc.moveDown(0.4);
    });

    if (prescription.advice) {
      doc.moveDown(0.6);
      doc.fontSize(11).fillColor('#111111').text('Advice & Instructions', { underline: true });
      doc.fontSize(10).fillColor('#333333').text(prescription.advice);
    }

    if (prescription.followUpDate) {
      doc.moveDown(0.6);
      doc
        .fontSize(10)
        .fillColor('#333333')
        .text(`Follow-up Date: ${new Date(prescription.followUpDate).toISOString().slice(0, 10)}`);
    }

    doc.moveDown(2);
    doc
      .fontSize(8)
      .fillColor('#777777')
      .text(
        `Verify authenticity using code ${prescription.verificationCode} via MediSync Prescription Verification.`,
        { align: 'center' },
      );

    doc.end();
  });
};
