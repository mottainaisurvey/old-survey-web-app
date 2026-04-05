import mongoose from 'mongoose';

const operationalLotSchema = new mongoose.Schema({
  lotCode: {
    type: String,
    required: true
  },
  lotName: {
    type: String,
    required: true
  },
  paytWebhook: {
    type: String,
    required: true
  },
  monthlyWebhook: {
    type: String,
    required: true
  }
}, { _id: false });

const companySchema = new mongoose.Schema({
  companyId: {
    type: String,
    required: true,
    unique: true
  },
  companyName: {
    type: String,
    required: true
  },
  pin: {
    type: String,
    required: true,
    default: '000000'
  },
  companyType: {
    type: String,
    enum: ['independent', 'franchisor', 'franchisee'],
    default: 'independent'
  },
  parentCompanyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    default: null
  },
  canCherryPick: {
    type: Boolean,
    default: false
  },
  operationalLots: [operationalLotSchema],
  active: {
    type: Boolean,
    default: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

companySchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

export default mongoose.model('Company', companySchema);
