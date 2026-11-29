import bcrypt from 'bcrypt';
import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../modules/users/doctorProfile.model.js';
import User, { ROLES } from '../modules/users/user.model.js';

const SAMPLE_DOCTORS = [
  {
    name: 'Dr. Priya Sharma',
    email: 'priya.sharma@medisync.health',
    specialty: 'Cardiology',
    city: 'Mumbai',
    language: ['English', 'Hindi', 'Marathi'],
    fee: 800,
    rating: 4.9,
    reviewCount: 312,
    bio: 'Dr. Priya Sharma is a leading cardiologist with over 18 years of experience in interventional cardiology. She specialises in complex coronary interventions and heart failure management.',
    yearsExp: 18,
    education: 'MBBS, MD (Cardiology) – AIIMS New Delhi; Fellowship – Cleveland Clinic, USA',
    hospital: 'Kokilaben Dhirubhai Ambani Hospital, Mumbai',
    consultType: ['Video', 'Audio', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-MH-40129',
  },
  {
    name: 'Dr. Arjun Mehta',
    email: 'arjun.mehta@medisync.health',
    specialty: 'Dermatology',
    city: 'Delhi',
    language: ['English', 'Hindi'],
    fee: 600,
    rating: 4.7,
    reviewCount: 198,
    bio: 'Dr. Arjun Mehta is a renowned dermatologist specialising in cosmetic dermatology and skin disorders. He has extensive experience in laser treatments and skin cancer screening.',
    yearsExp: 12,
    education: 'MBBS, MD (Dermatology) – Maulana Azad Medical College, Delhi',
    hospital: 'Sir Ganga Ram Hospital, Delhi',
    consultType: ['Video', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-DL-38921',
  },
  {
    name: 'Dr. Sneha Iyer',
    email: 'sneha.iyer@medisync.health',
    specialty: 'Pediatrics',
    city: 'Bangalore',
    language: ['English', 'Kannada', 'Tamil'],
    fee: 500,
    rating: 4.8,
    reviewCount: 427,
    bio: 'Dr. Sneha Iyer is a dedicated paediatrician with expertise in neonatal care and childhood developmental disorders. She is known for her compassionate approach with young patients.',
    yearsExp: 15,
    education: "MBBS, MD (Pediatrics) – St. John's Medical College, Bangalore",
    hospital: 'Manipal Hospital, Bangalore',
    consultType: ['Video', 'Audio', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-KA-51204',
  },
  {
    name: 'Dr. Rajiv Nair',
    email: 'rajiv.nair@medisync.health',
    specialty: 'Orthopedics',
    city: 'Chennai',
    language: ['English', 'Tamil', 'Malayalam'],
    fee: 750,
    rating: 4.6,
    reviewCount: 154,
    bio: 'Dr. Rajiv Nair is an orthopedic surgeon specialising in joint replacement surgeries and sports injuries. He has performed over 2,000 successful knee and hip replacement surgeries.',
    yearsExp: 20,
    education: 'MBBS, MS (Orthopedics) – Madras Medical College; Fellowship – Royal College of Surgeons, Edinburgh',
    hospital: 'Apollo Hospital, Chennai',
    consultType: ['Video'],
    isAvailable: false,
    licenseNumber: 'MCI-TN-29410',
  },
  {
    name: 'Dr. Kavita Reddy',
    email: 'kavita.reddy@medisync.health',
    specialty: 'Gynecology',
    city: 'Hyderabad',
    language: ['English', 'Telugu', 'Hindi'],
    fee: 650,
    rating: 4.9,
    reviewCount: 503,
    bio: 'Dr. Kavita Reddy is a highly experienced gynaecologist and obstetrician specialising in high-risk pregnancies and minimally invasive surgeries.',
    yearsExp: 22,
    education: 'MBBS, MD (OB-GYN) – Osmania Medical College, Hyderabad',
    hospital: 'KIMS Hospital, Hyderabad',
    consultType: ['Video', 'Audio', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-TS-19843',
  },
  {
    name: 'Dr. Anil Kapoor',
    email: 'anil.kapoor@medisync.health',
    specialty: 'Neurology',
    city: 'Mumbai',
    language: ['English', 'Hindi', 'Gujarati'],
    fee: 900,
    rating: 4.8,
    reviewCount: 267,
    bio: 'Dr. Anil Kapoor is a distinguished neurologist with expertise in epilepsy, stroke management, and movement disorders. He leads the neurology department at a premier Mumbai hospital.',
    yearsExp: 25,
    education: 'MBBS, DM (Neurology) – KEM Hospital, Mumbai; Fellowship – Johns Hopkins University',
    hospital: 'Lilavati Hospital, Mumbai',
    consultType: ['Video', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-MH-15730',
  },
  {
    name: 'Dr. Meera Pillai',
    email: 'meera.pillai@medisync.health',
    specialty: 'Psychiatry',
    city: 'Kochi',
    language: ['English', 'Malayalam', 'Hindi'],
    fee: 700,
    rating: 4.9,
    reviewCount: 389,
    bio: 'Dr. Meera Pillai is a compassionate psychiatrist specialising in mood disorders, anxiety, and cognitive behavioural therapy. She offers a safe, non-judgmental space for mental health care.',
    yearsExp: 16,
    education: 'MBBS, MD (Psychiatry) – Medical College, Trivandrum',
    hospital: 'Amrita Institute of Medical Sciences, Kochi',
    consultType: ['Video', 'Audio', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-KL-33491',
  },
  {
    name: 'Dr. Suresh Babu',
    email: 'suresh.babu@medisync.health',
    specialty: 'General Medicine',
    city: 'Pune',
    language: ['English', 'Hindi', 'Marathi'],
    fee: 400,
    rating: 4.5,
    reviewCount: 621,
    bio: 'Dr. Suresh Babu is a trusted general physician with broad experience in managing chronic conditions, lifestyle diseases, and preventive care for the whole family.',
    yearsExp: 14,
    education: 'MBBS, MD (Internal Medicine) – BJ Medical College, Pune',
    hospital: 'Ruby Hall Clinic, Pune',
    consultType: ['Video', 'Audio', 'Chat'],
    isAvailable: true,
    licenseNumber: 'MCI-MH-47218',
  },
];

const runSeed = async () => {
  await connectDB(env.mongodbUri);

  try {
    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;
    const adminName = process.env.ADMIN_NAME || 'MediSync Admin';

    let adminUser = null;
    if (adminEmail && adminPassword) {
      adminUser = await User.findOne({ email: adminEmail.toLowerCase() });
      if (!adminUser) {
        const passwordHash = await bcrypt.hash(adminPassword, env.bcryptSaltRounds);
        adminUser = await User.create({
          name: adminName,
          email: adminEmail.toLowerCase(),
          passwordHash,
          role: ROLES.ADMIN,
          isEmailVerified: true,
        });
        console.log(`Seeded admin account: ${adminUser.email}`);
      }
    } else {
      console.log('Skipping admin seed (set ADMIN_EMAIL and ADMIN_PASSWORD in .env to seed an admin)');
    }

    const demoDoctorPassword = process.env.DEMO_DOCTOR_PASSWORD || 'DoctorSeed#2026';
    const doctorPasswordHash = await bcrypt.hash(demoDoctorPassword, env.bcryptSaltRounds);

    for (const doc of SAMPLE_DOCTORS) {
      let user = await User.findOne({ email: doc.email });
      if (!user) {
        user = await User.create({
          name: doc.name,
          email: doc.email,
          passwordHash: doctorPasswordHash,
          role: ROLES.DOCTOR,
          isEmailVerified: true,
        });
      }

      const existingProfile = await DoctorProfile.findOne({ userId: user._id });
      if (!existingProfile) {
        await DoctorProfile.create({
          userId: user._id,
          specialty: doc.specialty,
          city: doc.city,
          language: doc.language,
          fee: doc.fee,
          rating: doc.rating,
          reviewCount: doc.reviewCount,
          bio: doc.bio,
          yearsExp: doc.yearsExp,
          education: doc.education,
          hospital: doc.hospital,
          consultType: doc.consultType,
          isAvailable: doc.isAvailable,
          licenseNumber: doc.licenseNumber,
          verificationStatus: VERIFICATION_STATUS.VERIFIED,
          verifiedBy: adminUser?._id || null,
          verifiedAt: new Date(),
        });
      }
    }

    console.log(`Seed completed (${SAMPLE_DOCTORS.length} sample doctors verified).`);
  } finally {
    await disconnectDB();
  }
};

runSeed().catch((err) => {
  console.error(`Seed failed: ${err.message}`);
  process.exit(1);
});
