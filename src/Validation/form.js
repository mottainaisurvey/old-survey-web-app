import Joi from 'joi';

const formSchema = Joi.object({
  Name: Joi.string().required(),
  Link: Joi.string().required(),
  AssignedUsers: Joi.array().items(Joi.string()).optional(),
});

const formAssignUserSchema = Joi.object({
  userIds: Joi.array().required(),
});

export { formSchema, formAssignUserSchema };