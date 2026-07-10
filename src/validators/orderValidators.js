const Joi = require('joi');

const createOrderSchema = Joi.object({
  description: Joi.string().trim().min(10).max(4000).required(),
  budget: Joi.string().trim().max(100).allow(''),
  deadline: Joi.string().trim().max(100).allow(''),
  references: Joi.string().trim().max(1000).allow(''),
  additional: Joi.string().trim().max(2000).allow('')
});

const progressSchema = Joi.number().integer().min(0).max(100).required();
const noteSchema = Joi.string().trim().min(2).max(2000).required();
const reviewSchema = Joi.string().trim().min(3).max(2000).required();

function parseDeadline(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date <= new Date()) {
    throw new Error('The deadline must be a valid future date, for example 2026-07-15 18:00.');
  }
  return date;
}

module.exports = { createOrderSchema, noteSchema, parseDeadline, progressSchema, reviewSchema };
