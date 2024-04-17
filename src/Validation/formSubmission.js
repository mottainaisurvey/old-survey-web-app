import Joi from 'joi';

const formSubmissionSchema = Joi.object({
  formId: Joi.string().required(),
  supervisorId: Joi.string().required(),
  firstPhoto: Joi.string().required(),
  customerType: Joi.string().required(),
  binType: Joi.string().required(),
  wheelieBinType: Joi.string().optional().empty(''),
  wheeliePriceCustom: Joi.string().optional(),
  binQuantity: Joi.number().required(),
  buildingId: Joi.string().required(),
  pickUpDate: Joi.string().required(),
  secondPhoto: Joi.string().required(),
  incidentReport: Joi.string().optional().empty(''),
});

export default formSubmissionSchema;