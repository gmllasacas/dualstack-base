import {
  UnprocessableEntityException,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import {
  ERROR_CODES,
  type ErrorDetail,
} from '../constants/error-codes.js';
import { I18nService } from '../i18n/i18n.service.js';

function flattenValidationErrors(
  errors: ValidationError[],
  i18n: I18nService,
  parentPath = '',
): ErrorDetail[] {
  const details: ErrorDetail[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.constraints) {
      for (const [constraintKey, rawMessage] of Object.entries(error.constraints)) {
        details.push({
          field,
          message: i18n.translateValidationConstraint(
            constraintKey,
            field,
            rawMessage,
          ),
        });
      }
    }

    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, i18n, field));
    }
  }

  return details;
}

/**
 * Creates the global ValidationPipe configured to match CONTRACT.md:
 * whitelists DTO properties, transforms payloads, and emits localized 422 VALIDATION_ERROR.
 */
export function createAppValidationPipe(
  i18n: I18nService = new I18nService(),
): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    errorHttpStatusCode: 422,
    exceptionFactory: (errors: ValidationError[]) => {
      const details = flattenValidationErrors(errors, i18n);
      return new UnprocessableEntityException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: i18n.translate('errors.validationFailed'),
        details,
      });
    },
  });
}
