import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError.js';
import DoctorProfile, { VERIFICATION_STATUS } from '../users/doctorProfile.model.js';
import { ROLES } from '../users/user.model.js';

const SORT_MAP = {
  rating_desc: { rating: -1, reviewCount: -1, _id: 1 },
  fee_asc: { fee: 1, rating: -1, _id: 1 },
  fee_desc: { fee: -1, rating: -1, _id: 1 },
  exp_desc: { yearsExp: -1, rating: -1, _id: 1 },
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatDoctorRecord = (doc, userName) => ({
  id: doc._id.toString(),
  userId: (doc.userId?._id || doc.userId).toString(),
  name: userName,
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
  avatar: doc.avatar,
  consultType: doc.consultType,
  isAvailable: doc.isAvailable,
  verificationStatus: doc.verificationStatus,
  timezone: doc.timezone,
  consultationDurationMinutes: doc.consultationDurationMinutes,
  bufferMinutes: doc.bufferMinutes,
});

export const discoverDoctors = async ({
  specialty,
  city,
  language,
  maxFee,
  minRating,
  available,
  consultType,
  search,
  sort,
  page,
  limit,
}) => {
  const profileMatch = {
    verificationStatus: VERIFICATION_STATUS.VERIFIED,
  };

  if (specialty && specialty !== 'All') {
    profileMatch.specialty = new RegExp(`^${escapeRegex(specialty)}$`, 'i');
  }
  if (city && city !== 'All') {
    profileMatch.city = new RegExp(`^${escapeRegex(city)}$`, 'i');
  }
  if (language && language !== 'All') {
    profileMatch.language = { $elemMatch: { $regex: new RegExp(`^${escapeRegex(language)}$`, 'i') } };
  }
  if (maxFee !== undefined) {
    profileMatch.fee = { $lte: maxFee };
  }
  if (minRating !== undefined) {
    profileMatch.rating = { $gte: minRating };
  }
  if (available !== undefined) {
    profileMatch.isAvailable = available;
  }
  if (consultType) {
    profileMatch.consultType = consultType;
  }

  const pipeline = [
    { $match: profileMatch },
    {
      $lookup: {
        from: 'users',
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $match: {
        'user.isActive': true,
        'user.role': ROLES.DOCTOR,
      },
    },
  ];

  if (search) {
    const searchRegex = new RegExp(escapeRegex(search), 'i');
    pipeline.push({
      $match: {
        $or: [
          { 'user.name': searchRegex },
          { specialty: searchRegex },
          { hospital: searchRegex },
          { city: searchRegex },
        ],
      },
    });
  }

  const sortStage = SORT_MAP[sort] || SORT_MAP.rating_desc;
  const skip = (page - 1) * limit;

  pipeline.push(
    { $sort: sortStage },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        meta: [{ $count: 'total' }],
      },
    },
  );

  const [aggregated] = await DoctorProfile.aggregate(pipeline);
  const items = aggregated?.items || [];
  const total = aggregated?.meta?.[0]?.total || 0;

  return {
    doctors: items.map((doc) => formatDoctorRecord(doc, doc.user.name)),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

export const getDoctorById = async (doctorId, requester = null) => {
  if (!mongoose.Types.ObjectId.isValid(doctorId)) {
    throw new ApiError(400, 'Invalid doctor ID format', 'INVALID_IDENTIFIER');
  }

  const doctorProfile = await DoctorProfile.findById(doctorId).populate('userId', 'name role isActive');
  if (!doctorProfile || !doctorProfile.userId || !doctorProfile.userId.isActive) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }

  const isOwner = requester && requester.id === doctorProfile.userId._id.toString();
  const isAdmin = requester && requester.role === ROLES.ADMIN;

  if (doctorProfile.verificationStatus !== VERIFICATION_STATUS.VERIFIED && !isOwner && !isAdmin) {
    throw new ApiError(404, 'Doctor not found', 'DOCTOR_NOT_FOUND');
  }

  return {
    doctor: formatDoctorRecord(doctorProfile, doctorProfile.userId.name),
  };
};
