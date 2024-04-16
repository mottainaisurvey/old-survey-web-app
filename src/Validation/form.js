import Joi from 'joi';

const formSchema = Joi.object({
  Name: Joi.string().required(),
  ComericalSplitCode: Joi.string().required(),
  ResidintaialSplitCode: Joi.string().required(),
  AssignedUsers: Joi.array().items(Joi.string()).optional(),
});

const formAssignUserSchema = Joi.object({
  userIds: Joi.array().required(),
});

export { formSchema, formAssignUserSchema };