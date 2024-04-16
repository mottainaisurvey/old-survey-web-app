import Joi from 'joi';

const formSubmissionSchema = Joi.object({
  supervisorId: Joi.string().required(),
  firstPhoto: Joi.string().required(),
  customerType: Joi.string().required(),
  binType: Joi.string().required(),
  wheelieBinType: Joi.string().optional(),
  wheeliePriceCustom: Joi.string().optional(),
  binQuantity: Joi.number().required(),
  buldingId: Joi.string().required(),
  pickUpDate: Joi.string().required(),
  secondPhoto: Joi.string().required(),
  incidentReport: Joi.string().optional(),
});

export default formSubmissionSchema;